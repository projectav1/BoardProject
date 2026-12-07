import { listItemDisplayAttrs } from "../../lib/fairy-project.mjs";
import { instanceControllerBindings, isExportedController, readController, setInstanceController } from "./fairy-controller-data.mjs";
import { t } from "./fairy-i18n.mjs";
import { isTreeList, treeBranch, treeRows } from "./fairy-tree.mjs";

const itemsOf = (list) => list.children.filter(({ tag }) => tag === "item");
const propertiesOf = (row) => row.children.filter(({ tag }) => tag === "property");
const enabled = (value) => value === "true" || value === "1" || value === true;
const propertyIdentity = ({ target, propertyId }) => JSON.stringify([target, propertyId]);

export function readListItems(list) {
  return itemsOf(list).map(({ key, attrs, children }) => ({
    key,
    attrs: { ...attrs },
    properties: propertiesOf({ children }).map(({ key, attrs }) => ({ key, attrs: { ...attrs } })),
  }));
}

export function inheritedListItemProperties(row, template) {
  const known = new Set(row.properties.map(({ attrs }) => propertyIdentity(attrs)));
  const keys = new Set(row.properties.map(({ key }) => key));
  const inherited = [];
  let index = 0;
  for (const { tag, attrs: { target, propertyId } } of template.children) {
    const attrs = { target, propertyId };
    if (tag !== "customProperty" || !target || !["0", "1"].includes(propertyId) || known.has(propertyIdentity(attrs))) continue;
    known.add(propertyIdentity(attrs));
    let key;
    do { key = row.key + ":property-draft-" + index++; } while (keys.has(key));
    inherited.push({ key, attrs });
  }
  return inherited;
}

export function showListItemDraft(list, rows) {
  const old = new Map(itemsOf(list).map((row) => [row.key, row]));
  const children = rows.map(({ key, attrs, properties }) => {
    const overrides = new Map(properties.map((entry) => [entry.key, entry.attrs]));
    const source = old.get(key)?.children ?? [];
    const children = source.filter((entry) => entry.tag !== "property" || overrides.has(entry.key))
      .map((entry) => overrides.has(entry.key) ? { ...entry, attrs: { ...overrides.get(entry.key) } } : entry);
    for (const property of properties) {
      if (!source.some(({ key }) => key === property.key)) children.push({ tag: "property", key: property.key, attrs: { ...property.attrs }, children: [] });
    }
    return { tag: "item", key, attrs: { ...attrs }, children };
  });
  const first = list.children.findIndex(({ tag }) => tag === "item");
  if (first < 0) list.children.push(...children);
  else list.children = [...list.children.slice(0, first), ...children, ...list.children.slice(first).filter(({ tag }) => tag !== "item")];
}

function changedFields(key, source, desired) {
  return [...new Set([...Object.keys(source), ...Object.keys(desired)])].flatMap((attribute) => {
    const before = source[attribute] ?? null;
    const value = desired[attribute] ?? null;
    return before === value ? [] : [{ type: "set", key, attribute, value }];
  });
}

export function listItemOperations(list, rows, xmlTag) {
  const source = readListItems(list);
  const originals = new Map(source.map((row, order) => [row.key, { ...row, order }]));
  const retained = new Set(rows.map(({ key }) => key));
  const anchors = new Set();
  let last = -1;
  for (const row of rows) {
    const index = originals.get(row.key)?.order ?? -1;
    if (index > last) { anchors.add(row.key); last = index; }
  }
  const operations = source.filter(({ key }) => !retained.has(key)).map(({ key }) => ({ type: "remove", key }));
  for (const row of rows) {
    const original = originals.get(row.key);
    if (!original) continue;
    operations.push(...changedFields(row.key, original.attrs, row.attrs));
    const overrides = new Map(original.properties.map((entry) => [entry.key, entry.attrs]));
    const retainedProperties = new Set(row.properties.map(({ key }) => key));
    for (const key of overrides.keys()) if (!retainedProperties.has(key)) operations.push({ type: "remove", key });
    for (const { key, attrs } of row.properties) {
      if (overrides.has(key)) operations.push(...changedFields(key, overrides.get(key), attrs));
      else operations.push({ type: "insert", key: row.key, xml: xmlTag("property", attrs) });
    }
  }
  const index = list.children.findLastIndex(({ tag }) => tag === "item");
  let before = index < 0 ? null : list.children[index + 1]?.key ?? null;
  const additions = [];
  // Keep the anchors in source order so every insertion has a stationary source position.
  for (const row of rows.toReversed()) {
    if (anchors.has(row.key)) before = row.key;
    else if (originals.has(row.key)) additions.push({ type: "move", key: row.key, before });
    else additions.push({ type: "insert", key: list.key, before,
      xml: xmlTag("item", row.attrs, row.properties.map(({ attrs }) => xmlTag("property", attrs)).join("")) });
  }
  return [...operations, ...additions.reverse()];
}

export function openListItemsDialog({ list, activeKey, canEdit, element, button, resourceFor, thumbnail, pickResource, loadTemplate, library, submit }) {
  const rows = readListItems(list);
  const originalKeys = new Set(rows.map(({ key }) => key));
  const tree = isTreeList(list);
  const modal = element("dialog", "list-items-dialog");
  modal.setAttribute("aria-label", t("Liste öğeleri", "List items"));
  const header = element("header", "dialog-header");
  const title = element("h2", "", t("Liste öğeleri", "List items"));
  if (list.attrs.name) title.append(element("small", "list-items-owner", list.attrs.name));
  header.append(title, button(t("Kapat", "Close"), requestClose, "close", "icon"));

  const body = element("div", "list-items-body");
  const main = element("div", "list-items-main");
  const toolbar = element("div", "list-items-toolbar");
  const table = element("table", "list-items-table");
  const tableHead = element("thead");
  const columns = element("tr");
  const indexHeader = element("th", "list-item-index", t("Sıra", "Index"));
  indexHeader.scope = "col";
  columns.append(indexHeader);
  for (const label of [t("Kaynak", "Resource"), t("Başlık", "Title"), t("İkon", "Icon"), t("Ad", "Name")]) {
    const column = element("th", "", label);
    column.scope = "col";
    columns.append(column);
  }
  tableHead.append(columns);
  const recordList = element("tbody");
  table.append(tableHead, recordList);
  const scroller = element("div", "list-items-scroll");
  scroller.append(table);
  main.append(toolbar, scroller);

  const properties = element("aside", "list-item-properties");
  const propertiesLabel = t("Öğe özellikleri", "Item properties");
  properties.setAttribute("aria-label", propertiesLabel);
  const detail = element("div", "list-item-detail");
  detail.tabIndex = -1;
  properties.append(element("h3", "", propertiesLabel), detail);
  body.append(main, properties);

  const footer = element("footer", "list-items-footer");
  const flags = element("div", "list-items-options");
  const clearLabel = element("label", "list-items-clear", "");
  const clear = element("input");
  clear.type = "checkbox";
  clear.disabled = !canEdit;
  const originalAutoClear = list.attrs.autoClearItems ?? null;
  const originallyCleared = originalAutoClear?.trim().toLowerCase() === "true";
  clear.checked = originallyCleared;
  clearLabel.append(clear, element("span", "", t("Yayımlarken öğeleri temizle", "Clear items on publish")));
  clearLabel.title = t("Satırlar kaynakta kalır ve yerel önizlemede görünür.", "Rows remain in the source and in the local preview.");
  const detailActions = element("div", "dialog-actions");
  const feedback = element("p", "list-items-feedback");
  feedback.setAttribute("role", "status");
  const editingRegions = [header, body, flags, detailActions];
  const templateLabel = t("Liste şablonu", "List template");
  const templateCaption = element("span");
  const defaultPicker = button("", () => chooseResource(templateLabel, "defaultItem", defaultItem, (value) => {
    defaultItem = value;
    paintRows();
    paintDetails();
  }, defaultPicker), "image", "quiet");
  defaultPicker.append(templateCaption);
  defaultPicker.setAttribute("aria-label", templateLabel);
  defaultPicker.dataset.listItemChoice = "list-template";
  defaultPicker.disabled = !canEdit;
  flags.append(defaultPicker, clearLabel);
  footer.append(flags, feedback, detailActions);
  modal.append(header, body, footer);

  let selected = rows.some(({ key }) => key === activeKey) ? activeKey : rows[0]?.key;
  let defaultItem = list.attrs.defaultItem ?? null;
  let counter = 0;
  let detailVersion = 0;
  let submitting = false;
  let resourceVersion = 0;
  let cancelLibraryDrag;

  function requestClose() {
    if (!submitting) modal.close();
  }

  const nameLabel = t("Öğe adı", "Item name");
  const titleLabel = t("Öğe başlığı", "Item title");
  const iconLabel = t("Öğe ikonu", "Item icon");
  const resourceLabel = (value) => resourceFor(value)?.name ?? value;
  function focusChoice(key) {
    if (!key || !modal.open) return;
    const next = Array.from(modal.querySelectorAll("[data-list-item-choice]")).find((control) => control.dataset.listItemChoice === key);
    next?.focus({ preventScroll: true });
  }
  function chooseResource(title, field, value, set, opener) {
    if (submitting) return;
    const key = opener.dataset.listItemChoice;
    const version = resourceVersion;
    pickResource(title, field, value ?? "", (next) => {
      if (submitting || !modal.open || version !== resourceVersion) return;
      set(next || null);
      focusChoice(key);
    });
  }
  function field(label, input) {
    const wrap = element("label", "list-item-field");
    wrap.append(element("span", "", label), input);
    return wrap;
  }
  function inputFor(attribute, label, attrs, rows = 0, select) {
    const input = element(rows ? "textarea" : "input", "field-input");
    if (rows) {
      input.rows = rows;
      input.style.resize = rows === 1 ? "none" : "vertical";
    } else input.type = "text";
    input.setAttribute("aria-label", label);
    input.value = attrs[attribute] ?? "";
    input.disabled = !canEdit;
    if (select) input.addEventListener("focus", select);
    input.addEventListener("input", () => { attrs[attribute] = input.value; });
    return input;
  }
  function itemText(row, attribute, label, inline = false) {
    const input = inputFor(attribute, label, row.attrs, attribute === "title" ? inline ? 1 : 3 : 0,
      inline ? () => selectRow(row.key) : undefined);
    input.dataset.listItemText = attribute;
    input.addEventListener("input", () => {
      if (row.key !== selected) return;
      const scope = inline ? detail : recordList.querySelector(`[data-list-item-key="${CSS.escape(row.key)}"]`);
      const mirror = scope?.querySelector(`[data-list-item-text="${attribute}"]`);
      if (mirror) mirror.value = input.value;
    });
    return input;
  }
  function resourceControl(key, label, field, value, caption, set) {
    const control = button(caption, () => chooseResource(label, field, value, set, control), null, "quiet");
    control.dataset.listItemChoice = key;
    control.classList.add("list-item-resource");
    control.setAttribute("aria-label", label);
    control.title = value || caption;
    control.disabled = !canEdit;
    const resource = resourceFor(value);
    if (resource?.kind === "image") {
      control.dataset.preview = "";
      control.replaceChildren(thumbnail(resource), element("span", "list-item-resource-name", caption));
    }
    return control;
  }
  function setAsset(row, name, value) {
    if (value === null) delete row.attrs[name]; else row.attrs[name] = value;
    paintRows();
    paintDetails();
  }
  function itemIcon(row, inline = false) {
    return resourceControl(row.key + (inline ? "/icon" : "/detail-icon"), iconLabel, "icon", row.attrs.icon,
      resourceLabel(row.attrs.icon) || "—", (value) => setAsset(row, "icon", value));
  }
  function paintRows() {
    templateCaption.textContent = templateLabel + (defaultItem ? " · " + resourceLabel(defaultItem) : "");
    const branches = tree ? treeRows(rows) : [];
    recordList.replaceChildren(...rows.map((row, index) => {
      const entry = element("tr");
      entry.dataset.listItemKey = row.key;
      entry.style.setProperty("--item-level", branches[index]?.level || 0);
      entry.addEventListener("click", () => selectRow(row.key));
      const indexCell = element("th", "list-item-index");
      indexCell.scope = "row";
      const chooseRow = element("button", "button quiet list-item-index-button", String(index));
      chooseRow.type = "button";
      chooseRow.setAttribute("aria-label", t(`Öğe ${index + 1}`, `Item ${index + 1}`));
      indexCell.append(chooseRow);
      entry.append(indexCell);
      const url = row.attrs.url || defaultItem;
      const source = resourceControl(row.key + "/url", t("Öğe kaynağı", "Item resource"), "defaultItem", row.attrs.url, url ? resourceLabel(url) : t("Kaynak seç", "Choose resource"),
        (value) => setAsset(row, "url", value));
      if (!row.attrs.url && url) source.dataset.inherited = "";
      const cells = [source, itemText(row, "title", titleLabel, true), itemIcon(row, true), itemText(row, "name", nameLabel, true)];
      for (const control of cells) {
        const cell = element("td");
        if (control === source && library) cell.dataset.listItemResourceTarget = "";
        cell.append(control);
        entry.append(cell);
      }
      return entry;
    }));
    if (!rows.length) {
      const row = element("tr");
      const empty = element("td", "list-items-empty", t("Bu listede kayıtlı öğe yok.", "This list has no authored items."));
      empty.colSpan = 5;
      row.append(empty);
      recordList.append(row);
    }
    paintSelection();
  }
  function paintSelection() {
    for (const entry of recordList.children) {
      const control = entry.querySelector(".list-item-index-button");
      if (!control) continue;
      const active = entry.dataset.listItemKey === selected;
      entry.toggleAttribute("data-selected", active);
      control.tabIndex = active ? 0 : -1;
      control.setAttribute("aria-pressed", active);
    }
    const { row, previous, following } = neighbors();
    up.disabled = !canEdit || !previous;
    down.disabled = !canEdit || !following;
    remove.disabled = !canEdit || !row;
  }
  function selectRow(key) {
    if (key === selected) return;
    selected = key;
    paintSelection();
    paintDetails();
  }
  recordList.addEventListener("keydown", (event) => {
    if (!event.target.matches(".list-item-index-button") || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const index = event.target.closest("tr").sectionRowIndex;
    const next = event.key === "Home" ? 0 : event.key === "End" ? rows.length - 1
      : Math.max(0, Math.min(rows.length - 1, index + (event.key === "ArrowUp" ? -1 : 1)));
    selectRow(rows[next].key);
    recordList.children[next].querySelector(".list-item-index-button").focus();
  });
  function overridesFor(row, root) {
    const values = new Map(instanceControllerBindings({ tag: "item", attrs: row.attrs }, root));
    return root.children.filter(isExportedController).map(readController)
      .map(({ attrs, pages }) => {
        const pick = element("select", "field-input");
        pick.setAttribute("aria-label", attrs.alias || attrs.name);
        pick.disabled = !canEdit;
        const fallback = element("option", "", t("Şablon sayfası", "Template page"));
        fallback.value = "";
        pick.append(fallback);
        for (const { id, name } of pages) {
          const page = element("option", "", name || id);
          page.value = id;
          pick.append(page);
        }
        pick.value = values.get(attrs.name) ?? "";
        pick.addEventListener("change", () => {
          const next = setInstanceController(row.attrs.controllers, attrs.name, pick.value || null);
          if (next === null) delete row.attrs.controllers; else row.attrs.controllers = next;
        });
        return field(attrs.alias || attrs.name, pick);
      });
  }
  function propertyFields(row, properties, labels) {
    return properties.flatMap((entry) => {
      const { key, attrs } = entry;
      const label = labels?.get(propertyIdentity(attrs)) || attrs.target || t("Özel özellik", "Custom property");
      const inherited = !row.properties.includes(entry);
      const inheritedLabel = t("Şablon değeri", "Template value");
      let reset;
      const author = () => {
        if (!row.properties.includes(entry)) row.properties.push(entry);
        if (attrs.propertyId !== "1") control.placeholder = "";
        if (reset) reset.hidden = false;
      };
      const control = attrs.propertyId === "1" ? resourceControl(key + "/value", label, "icon", attrs.value,
        inherited ? inheritedLabel : resourceLabel(attrs.value) || "—", (value) => {
        attrs.value = value ?? "";
        author();
        paintDetails();
      }) : inputFor("value", label, attrs, attrs.propertyId === "0" ? 3 : 0);
      if (attrs.propertyId !== "1") {
        if (inherited) control.placeholder = inheritedLabel;
        control.addEventListener("input", author);
      }
      const valueField = field(label, control);
      if (!canEdit) return [valueField];
      const resetLabel = t("Şablon değerini kullan", "Use template value");
      reset = button(resetLabel, () => {
        row.properties = row.properties.filter((property) => property !== entry);
        paintDetails();
        detail.focus({ preventScroll: true });
      }, null, "quiet");
      reset.setAttribute("aria-label", `${label} · ${resetLabel}`);
      reset.hidden = inherited;
      return [valueField, reset];
    });
  }
  function paintDetails() {
    const version = ++detailVersion;
    detail.replaceChildren();
    const row = rows.find(({ key }) => key === selected);
    if (!row) return;
    const template = resourceFor(row.attrs.url || defaultItem);
    if (template) detail.append(element("p", "list-item-template", template.packageName + " / " + template.name));
    if (canEdit && row.attrs.url && defaultItem) detail.append(button(t("Liste şablonunu kullan", "Use list template"), () => {
      setAsset(row, "url", null);
      focusChoice(row.key + "/url");
    }, null, "quiet"));
    detail.append(field(nameLabel, itemText(row, "name", nameLabel)), field(titleLabel, itemText(row, "title", titleLabel)));
    const selectedTitle = t("Seçili başlık", "Selected title");
    const selectedIcon = t("Seçili ikon", "Selected icon");
    const titleField = field(selectedTitle, inputFor("selectedTitle", selectedTitle, row.attrs, 3));
    const iconField = field(selectedIcon,
      resourceControl(row.key + "/selectedIcon", selectedIcon, "icon", row.attrs.selectedIcon, resourceLabel(row.attrs.selectedIcon) || "—",
        (value) => setAsset(row, "selectedIcon", value)));
    detail.append(titleField, field(iconLabel, itemIcon(row)), iconField);
    let resetSelectedTitle;
    if (canEdit) {
      resetSelectedTitle = button(t("Şablonun seçili başlığını kullan", "Use template selected title"),
        () => setAsset(row, "selectedTitle", null), null, "quiet");
      detail.append(button(t("Şablon başlığını kullan", "Use template title"), () => setAsset(row, "title", null), null, "quiet"), resetSelectedTitle);
    }
    const showSelectedFields = (buttonItem) => {
      titleField.hidden = iconField.hidden = !buttonItem && row.attrs.selectedTitle === undefined && row.attrs.selectedIcon === undefined;
      if (resetSelectedTitle) resetSelectedTitle.hidden = !buttonItem && row.attrs.selectedTitle === undefined;
    };
    const hasTemplate = template?.kind === "component";
    showSelectedFields(!hasTemplate && template?.extension === "Button");
    if (tree) {
      const info = treeRows(rows).find(({ item }) => item === row);
      detail.append(element("p", "list-item-template", t("Düzey ", "Level ") + info.level));
      const folder = element("input");
      folder.type = "checkbox";
      folder.checked = info.folder;
      folder.disabled = !canEdit || info.children.length > 0;
      folder.addEventListener("change", () => { row.attrs.isFolder = String(folder.checked); paintRows(); });
      detail.append(field(t("Klasör", "Folder"), folder));
    }
    if (hasTemplate) Promise.resolve(loadTemplate(template)).then(({ root }) => {
      if (version !== detailVersion || !modal.open) return;
      showSelectedFields((root.attrs.extention || root.attrs.extension) === "Button");
      const labels = new Map(root.children.filter(({ tag }) => tag === "customProperty")
        .map(({ attrs }) => [propertyIdentity(attrs), attrs.label]));
      const properties = [...row.properties, ...inheritedListItemProperties(row, root)];
      detail.append(...propertyFields(row, properties, labels), ...overridesFor(row, root));
    }).catch(() => {
      if (version !== detailVersion || !modal.open) return;
      showSelectedFields(template.extension === "Button");
      detail.append(...propertyFields(row, row.properties));
    });
    else detail.append(...propertyFields(row, row.properties));
  }
  function neighbors() {
    const layout = tree ? treeRows(rows) : rows.map((item, order) => ({ item, order }));
    const row = layout.find(({ item }) => item.key === selected);
    const siblings = layout.filter((item) => item.parent === row?.parent);
    const order = siblings.indexOf(row);
    return { row, previous: siblings[order - 1], following: order < 0 ? undefined : siblings[order + 1], layout };
  }
  const extent = (layout, row) => tree ? treeBranch(layout, row).length : 1;
  function revealSelected(focus = false) {
    const entry = Array.from(recordList.children).find((row) => row.dataset.listItemKey === selected);
    entry?.scrollIntoView({ block: "nearest", inline: "nearest" });
    if (focus) entry?.querySelector("[data-list-item-text=title]")?.focus({ preventScroll: true });
  }
  function move(direction) {
    const { row, previous, following, layout } = neighbors();
    const neighbor = direction < 0 ? previous : following;
    if (!row || !neighbor) return;
    const moved = rows.splice(row.order, extent(layout, row));
    const index = direction < 0 ? neighbor.order : neighbor.order + extent(layout, neighbor) - moved.length;
    rows.splice(index, 0, ...moved);
    paintRows();
    revealSelected();
  }
  const add = button(t("Ekle", "Add"), () => {
    const { row, layout } = neighbors();
    let key;
    do { key = list.key + ":item-draft-" + ++counter; } while (rows.some((row) => row.key === key));
    const attrs = tree && row?.level ? { level: String(row.level) } : {};
    rows.splice(row ? row.order + extent(layout, row) : rows.length, 0, { key, attrs, properties: [] });
    selected = key;
    paintRows();
    paintDetails();
    revealSelected(true);
  }, "plus", "quiet");
  const up = button(t("Yukarı taşı", "Move up"), () => move(-1), "up", "icon");
  const down = button(t("Aşağı taşı", "Move down"), () => move(1), "down", "icon");
  const remove = button(t("Kaldır", "Remove"), () => {
    const { row, layout } = neighbors();
    if (!row) return;
    rows.splice(row.order, extent(layout, row));
    selected = rows[Math.min(row.order, rows.length - 1)]?.key;
    paintRows();
    paintDetails();
  }, "delete", "quiet");
  if (canEdit) toolbar.append(add, up, down, remove);

  function dockLibrary({ panel, render, resolve }) {
    const placeholder = element("div");
    placeholder.setAttribute("aria-hidden", "true");
    panel.replaceWith(placeholder);
    const dock = element("div", "list-items-library");
    const hint = element("p", "list-items-library-hint", t(
      "Bir bileşeni Kaynak hücresine sürükleyin veya seçili satır için kütüphaneden seçin.",
      "Drag a component to a Resource cell or choose one in the library for the selected row."));
    dock.append(panel, hint);
    body.prepend(dock);

    const type = "application/x-atolye-list-resource";
    const events = new AbortController();
    const options = { signal: events.signal };
    let drag, target;
    const sourceFrom = (event) => event.target.closest("[data-list-item-resource-source]");
    const targetFrom = (event) => event.target.closest("[data-list-item-resource-target]");
    function highlight(cell) {
      if (target === cell) return;
      target?.removeAttribute("data-list-item-drop");
      target = cell;
      target?.setAttribute("data-list-item-drop", "");
    }
    function endDrag() {
      drag = undefined;
      modal.removeAttribute("data-list-item-drag");
      highlight();
    }
    cancelLibraryDrag = endDrag;
    function assign(key, path) {
      const url = resolve(path);
      if (!url || submitting) return;
      const row = rows.find((item) => item.key === key);
      if (!row) {
        feedback.dataset.error = "";
        feedback.textContent = t("Önce bir öğe ekleyin.", "Add a list item first.");
        return;
      }
      selected = row.key;
      setAsset(row, "url", url);
      delete feedback.dataset.error;
      const name = resourceLabel(url);
      feedback.textContent = t(`Öğe kaynağı ${name} olarak ayarlandı.`, `Item resource set to ${name}.`);
      focusChoice(row.key + "/url");
    }
    panel.addEventListener("click", (event) => {
      const source = sourceFrom(event);
      if (source) assign(selected, source.dataset.listItemResourceSource);
    }, options);
    panel.addEventListener("dragstart", (event) => {
      const source = sourceFrom(event);
      const path = source?.dataset.listItemResourceSource;
      if (!path || !event.dataTransfer || submitting || !resolve(path)) { event.preventDefault(); return; }
      drag = { source, path };
      event.dataTransfer.effectAllowed = "copy";
      event.dataTransfer.setData(type, path);
      modal.setAttribute("data-list-item-drag", "");
    }, options);
    modal.addEventListener("dragover", (event) => {
      const transfer = event.dataTransfer;
      if (!transfer) return;
      event.preventDefault();
      const cell = drag && panel.contains(drag.source) && !submitting && transfer.types.includes(type) ? targetFrom(event) : null;
      transfer.dropEffect = cell ? "copy" : "none";
      highlight(cell);
    }, options);
    modal.addEventListener("dragleave", (event) => {
      if (target && !target.contains(event.relatedTarget)) highlight();
    }, options);
    modal.addEventListener("drop", (event) => {
      event.preventDefault();
      const cell = targetFrom(event);
      const path = event.dataTransfer?.getData(type);
      const valid = cell && drag && panel.contains(drag.source) && path === drag.path;
      endDrag();
      if (valid) assign(cell.closest("tr").dataset.listItemKey, path);
    }, options);
    modal.addEventListener("dragend", endDrag, options);
    return () => {
      events.abort();
      placeholder.replaceWith(panel);
      render();
    };
  }

  async function finish(save) {
    if (submitting) return;
    const missing = rows.find((row) => !row.attrs.url && !defaultItem && (!originalKeys.has(row.key) || list.attrs.defaultItem));
    if (missing) {
      selectRow(missing.key);
      feedback.dataset.error = "";
      feedback.textContent = t("Öğe için bir kaynak seç.", "Choose a resource for the item.");
      return;
    }
    submitting = true;
    resourceVersion++;
    cancelLibraryDrag?.();
    const focus = document.activeElement;
    for (const region of editingRegions) region.inert = true;
    body.setAttribute("aria-busy", "true");
    delete feedback.dataset.error;
    feedback.textContent = save ? t("Kaydediliyor…", "Saving…") : t("Uygulanıyor…", "Applying…");
    try {
      const autoClearItems = clear.checked === originallyCleared ? originalAutoClear : clear.checked ? "true" : null;
      await submit({ rows: rows.map((row) => ({ ...row, attrs: listItemDisplayAttrs(row.attrs) })), defaultItem, autoClearItems, save });
      delete feedback.dataset.error;
      if (save) modal.close();
      else feedback.textContent = t("Değişiklikler taslağa uygulandı.", "Changes applied to the draft.");
    } catch (failure) {
      feedback.dataset.error = "";
      feedback.textContent = failure.message;
    }
    finally {
      submitting = false;
      for (const region of editingRegions) region.inert = false;
      body.removeAttribute("aria-busy");
      if (modal.open && modal.contains(focus)) focus.focus({ preventScroll: true });
    }
  }
  detailActions.append(button(canEdit ? t("İptal", "Cancel") : t("Kapat", "Close"), requestClose, null, "quiet"));
  if (canEdit) detailActions.append(button(t("Uygula", "Apply"), () => finish(false), null, "quiet"),
    button(t("Kaydet", "Save"), () => finish(true), "save", "primary"));
  document.body.append(modal);
  paintRows();
  modal.showModal();
  const restoreLibrary = library && dockLibrary(library);
  modal.addEventListener("cancel", (event) => {
    if (submitting) event.preventDefault();
  });
  modal.addEventListener("close", () => {
    try { restoreLibrary?.(); }
    finally { modal.remove(); }
  }, { once: true });
  library?.render();
  paintDetails();
  return modal;
}

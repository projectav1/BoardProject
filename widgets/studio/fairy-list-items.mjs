import { t } from "./fairy-i18n.mjs";
import { isTreeList, treeBranch, treeRows } from "./fairy-tree.mjs";

const itemsOf = (list) => list.children.filter(({ tag }) => tag === "item");
const propertiesOf = (row) => row.children.filter(({ tag }) => tag === "property");
const enabled = (value) => value === "true" || value === "1" || value === true;

export function readListItems(list) {
  return itemsOf(list).map(({ key, attrs, children }) => ({
    key,
    attrs: { ...attrs },
    properties: propertiesOf({ children }).map(({ key, attrs }) => ({ key, attrs: { ...attrs } })),
  }));
}

export function showListItemDraft(list, rows) {
  const old = new Map(itemsOf(list).map((row) => [row.key, row]));
  const children = rows.map(({ key, attrs, properties }) => {
    const overrides = new Map(properties.map((entry) => [entry.key, entry.attrs]));
    return { tag: "item", key, attrs: { ...attrs }, children: (old.get(key)?.children ?? []).map((entry) =>
      overrides.has(entry.key) ? { ...entry, attrs: { ...overrides.get(entry.key) } } : entry) };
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
    for (const { key, attrs } of row.properties) operations.push(...changedFields(key, overrides.get(key) ?? {}, attrs));
  }
  const index = list.children.findLastIndex(({ tag }) => tag === "item");
  let before = index < 0 ? null : list.children[index + 1]?.key ?? null;
  const additions = [];
  // Keep the anchors in source order so every insertion has a stationary source position.
  for (const row of rows.toReversed()) {
    if (anchors.has(row.key)) before = row.key;
    else if (originals.has(row.key)) additions.push({ type: "move", key: row.key, before });
    else additions.push({ type: "insert", key: list.key, before, xml: xmlTag("item", row.attrs) });
  }
  return [...operations, ...additions.reverse()];
}

export function openListItemsDialog({ list, activeKey, canEdit, common, element, button, resourceFor, thumbnail, pickResource, loadTemplate, submit }) {
  const rows = readListItems(list);
  const originalKeys = new Set(rows.map(({ key }) => key));
  const tree = isTreeList(list);
  const modal = element("dialog", "list-items-dialog");
  modal.setAttribute("aria-label", t("Liste öğeleri", "List items"));
  const header = element("header", "dialog-header");
  const title = element("h2", "", t("Liste öğeleri", "List items"));
  if (list.attrs.name) title.append(element("small", "list-items-owner", list.attrs.name));
  header.append(title, button(t("Kapat", "Close"), () => modal.close(), "close", "icon"));

  const body = element("div", "list-items-body");
  const main = element("div", "list-items-main");
  const toolbar = element("div", "list-items-toolbar");
  const table = element("table", "list-items-table");
  const tableHead = element("thead");
  const columns = element("tr");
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
  const detail = element("div", "list-item-detail");
  properties.append(element("h3", "", t("Öğe özellikleri", "Item properties")), detail);
  body.append(main, properties);

  const footer = element("footer", "list-items-footer");
  const flags = element("div", "list-items-options");
  const clearLabel = element("label", "list-items-clear", "");
  const clear = element("input");
  clear.type = "checkbox";
  clear.disabled = !canEdit;
  clear.checked = enabled(list.attrs.autoClearItems ?? common?.listClearOnPublish);
  clearLabel.append(clear, element("span", "", t("Yayımlarken öğeleri temizle", "Clear items on publish")));
  clearLabel.title = t("Satırlar kaynakta kalır ve yerel önizlemede görünür.", "Rows remain in the source and in the local preview.");
  const detailActions = element("div", "dialog-actions");
  const feedback = element("p", "list-items-feedback");
  feedback.setAttribute("role", "status");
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
  let autoClearItems = list.attrs.autoClearItems ?? null;
  clear.addEventListener("change", () => { autoClearItems = String(clear.checked); });
  let counter = 0;
  let detailVersion = 0;
  let submitting = false;

  const resourceLabel = (value) => resourceFor(value)?.name ?? value;
  function focusChoice(key) {
    if (!key || !modal.open) return;
    const next = Array.from(modal.querySelectorAll("[data-list-item-choice]")).find((control) => control.dataset.listItemChoice === key);
    next?.focus({ preventScroll: true });
  }
  function chooseResource(title, field, value, set, opener) {
    const key = opener.dataset.listItemChoice;
    pickResource(title, field, value ?? "", (next) => {
      set(next || null);
      focusChoice(key);
    });
  }
  function field(label, input) {
    const wrap = element("label", "list-item-field");
    wrap.append(element("span", "", label), input);
    return wrap;
  }
  function inputFor(attribute, label, attrs, select) {
    const input = element("input", "field-input");
    input.type = "text";
    input.setAttribute("aria-label", label);
    input.value = attrs[attribute] ?? "";
    input.disabled = !canEdit;
    if (select) input.addEventListener("focus", select);
    input.addEventListener("input", () => { attrs[attribute] = input.value; });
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
  function paintRows() {
    templateCaption.textContent = templateLabel + (defaultItem ? " · " + resourceLabel(defaultItem) : "");
    const branches = tree ? treeRows(rows) : [];
    recordList.replaceChildren(...rows.map((row, index) => {
      const entry = element("tr");
      entry.dataset.listItemKey = row.key;
      entry.style.setProperty("--item-level", branches[index]?.level || 0);
      entry.addEventListener("click", () => selectRow(row.key));
      const select = () => selectRow(row.key);
      const url = row.attrs.url || defaultItem;
      const source = resourceControl(row.key + "/url", t("Öğe kaynağı", "Item resource"), "defaultItem", row.attrs.url, url ? resourceLabel(url) : t("Kaynak seç", "Choose resource"),
        (value) => setAsset(row, "url", value));
      if (!row.attrs.url && url) source.dataset.inherited = "";
      const icon = resourceControl(row.key + "/icon", t("Öğe ikonu", "Item icon"), "icon", row.attrs.icon,
        resourceLabel(row.attrs.icon) || "—", (value) => setAsset(row, "icon", value));
      const cells = [source, inputFor("title", t("Öğe başlığı", "Item title"), row.attrs, select), icon,
        inputFor("name", t("Öğe adı", "Item name"), row.attrs, select)];
      for (const control of cells) {
        const cell = element("td");
        cell.append(control);
        entry.append(cell);
      }
      return entry;
    }));
    if (!rows.length) {
      const row = element("tr");
      const empty = element("td", "list-items-empty", t("Bu listede kayıtlı öğe yok.", "This list has no authored items."));
      empty.colSpan = 4;
      row.append(empty);
      recordList.append(row);
    }
    paintSelection();
  }
  function paintSelection() {
    for (const entry of recordList.children) entry.toggleAttribute("data-selected", entry.dataset.listItemKey === selected);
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
  function overridesFor(row, root) {
    const attribute = row.attrs.controllers !== undefined || row.attrs.controller === undefined ? "controllers" : "controller";
    const parts = (row.attrs[attribute] ?? "").split(",");
    const values = new Map();
    for (let i = 0; i + 1 < parts.length; i += 2) values.set(parts[i], parts[i + 1]);
    return root.children.filter(({ tag, attrs }) => tag === "controller" && (enabled(attrs.exported) || values.has(attrs.name)))
      .map(({ attrs }) => {
        const pick = element("select", "field-input");
        pick.setAttribute("aria-label", attrs.alias || attrs.name);
        pick.disabled = !canEdit;
        const fallback = element("option", "", t("Şablon sayfası", "Template page"));
        fallback.value = "";
        pick.append(fallback);
        const pages = (attrs.pages ?? "").split(",");
        for (let i = 0; i + 1 < pages.length; i += 2) {
          const page = element("option", "", pages[i + 1] || pages[i]);
          page.value = pages[i];
          pick.append(page);
        }
        if (values.has(attrs.name) && !Array.from(pick.options).some(({ value }) => value === values.get(attrs.name))) {
          const old = element("option", "", values.get(attrs.name));
          old.value = values.get(attrs.name);
          pick.append(old);
        }
        pick.value = values.get(attrs.name) ?? "";
        pick.addEventListener("change", () => {
          const tokens = row.attrs[attribute]?.split(",") ?? [];
          const old = tokens.findIndex((token, index) => index % 2 === 0 && token === attrs.name);
          if (old >= 0) tokens.splice(old, 2, ...(pick.value === "" ? [] : [attrs.name, pick.value]));
          else if (pick.value !== "") tokens.push(attrs.name, pick.value);
          if (tokens.length) row.attrs[attribute] = tokens.join(","); else delete row.attrs[attribute];
        });
        return field(attrs.alias || attrs.name, pick);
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
    if (template?.extension === "Button" || row.attrs.selectedTitle !== undefined || row.attrs.selectedIcon !== undefined) {
      const titleLabel = t("Seçili başlık", "Selected title");
      const iconLabel = t("Seçili ikon", "Selected icon");
      detail.append(field(titleLabel, inputFor("selectedTitle", titleLabel, row.attrs)), field(iconLabel,
        resourceControl(row.key + "/selectedIcon", iconLabel, "icon", row.attrs.selectedIcon, resourceLabel(row.attrs.selectedIcon) || "—",
          (value) => setAsset(row, "selectedIcon", value))));
    }
    const resets = [["title", t("Şablon başlığını kullan", "Use template title")], ["selectedTitle", t("Şablonun seçili başlığını kullan", "Use template selected title")]];
    if (canEdit) for (const [attribute, label] of resets) {
      if (attribute === "selectedTitle" && template?.extension !== "Button" && row.attrs.selectedTitle === undefined) continue;
      detail.append(button(label, () => setAsset(row, attribute, null), null, "quiet"));
    }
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
    for (const { key, attrs } of row.properties) {
      const label = attrs.target || t("Özel özellik", "Custom property");
      const control = attrs.propertyId === "1" ? resourceControl(key + "/value", label, "icon", attrs.value, resourceLabel(attrs.value) || "—", (value) => {
        attrs.value = value ?? "";
        paintDetails();
      }) : inputFor("value", label, attrs);
      detail.append(field(label, control));
    }
    if (template?.kind === "component") Promise.resolve(loadTemplate(template)).then(({ root }) => {
      if (version === detailVersion && modal.open) detail.append(...overridesFor(row, root));
    }).catch(() => {});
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
    if (focus) entry?.querySelector("input")?.focus({ preventScroll: true });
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
    try {
      await submit({ rows, defaultItem, autoClearItems, save });
      delete feedback.dataset.error;
      if (save) modal.close();
      else feedback.textContent = t("Değişiklikler taslağa uygulandı.", "Changes applied to the draft.");
    } catch (failure) {
      feedback.dataset.error = "";
      feedback.textContent = failure.message;
    }
    finally { submitting = false; }
  }
  detailActions.append(button(canEdit ? t("İptal", "Cancel") : t("Kapat", "Close"), () => modal.close(), null, "quiet"));
  if (canEdit) detailActions.append(button(t("Uygula", "Apply"), () => finish(false), null, "quiet"),
    button(t("Kaydet", "Save"), () => finish(true), "save", "primary"));
  modal.addEventListener("close", () => modal.remove(), { once: true });
  document.body.append(modal);
  paintRows();
  modal.showModal();
  paintDetails();
  return modal;
}

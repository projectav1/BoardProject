import { nextControllerPageId } from "./fairy-controller-data.mjs";
import { t } from "./fairy-i18n.mjs";

const play = "play_transition";
const change = "change_page";
const actionTypes = () => [[play, t("Geçişi oynat", "Play transition")], [change, t("Sayfayı değiştir", "Switch page")]];
const actionProperties = { [play]: ["transition", "transitionName", "repeat", "playTimes", "delay", "stopOnExit"],
  [change]: ["objectId", "controller", "targetPage"] };
const buttonStates = ["up", "down", "over", "selectedOver", "disabled", "selectedDisabled"];
const isBooleanOn = (value) => value === "true" || value === "1";
const list = (value) => (value || "").split(",").filter(Boolean);
const pageLabel = ({ id, name }) => name ? `${name} · ${id}` : t(`Sayfa ${id}`, `Page ${id}`);
const clone = (data) => structuredClone(data);
let clipboard;
let clipboardOwner;
let pageClipboard;
let actionClipboard;
let fieldId = 0;

export function createControllerPanel({ model, canEdit = true, context = {}, element, options, field, section, button,
  onApply, onDelete, onCancel }) {
  const draft = clone(model);
  const reserved = new Set([...(context.reservedPageIds ?? []), ...draft.pages.map(({ id }) => id)]);
  const visitedHome = new Map();
  const targetCache = new Map();
  let pageId = draft.pages.some(({ id }) => id === draft.selectedId) ? draft.selectedId : draft.pages[0]?.id;
  let actionIndex = 0;
  let submitting = false;
  const form = element("form", "controller-panel");
  const issue = element("p", "error controller-issue");
  issue.setAttribute("role", "alert");
  issue.hidden = true;
  const notice = element("output", "muted controller-notice");
  notice.setAttribute("aria-live", "polite");
  notice.hidden = true;

  function tell(message = "", failed = false) {
    const target = failed ? issue : notice;
    const other = failed ? notice : issue;
    target.textContent = message;
    target.hidden = !message;
    other.hidden = true;
  }

  function set(record, key, value) {
    record[key] = value === "" || value === undefined ? null : value;
  }

  function addPage(index, copied = {}) {
    const id = nextControllerPageId([...reserved].map((id) => ({ id })));
    reserved.add(id);
    draft.pages.splice(index, 0, { id, name: copied.name ?? "", remark: copied.remark ?? "" });
    pageId = id;
    return id;
  }

  function selectField(label, choices, value, write, disabled = !canEdit) {
    const entries = value !== "" && !choices.some(([key]) => key === value)
      ? [...choices, [value, t(`Kaynak · ${value}`, `Source · ${value}`)]] : choices;
    const input = options(entries, value);
    input.disabled = disabled;
    input.addEventListener("change", () => { if (!input.disabled) write(input.value); });
    return field(label, input);
  }

  function textField(label, value, write, kind = "text", attributes = {}) {
    const input = element("input", "field-input");
    input.type = kind;
    input.value = value ?? "";
    input.readOnly = !canEdit;
    for (const [key, setting] of Object.entries(attributes)) input.setAttribute(key, setting);
    input.addEventListener("input", () => { if (canEdit && input.validity.valid) write(input.value); });
    return field(label, input);
  }

  function numberField(label, value, fallback, attributes, write) {
    const raw = value ?? fallback;
    const kind = /^-?(?:\d+\.?\d*|\.\d+)$/.test(raw) ? "number" : "text";
    return textField(label, raw, (next) => {
      if (next === "") write(null);
      else {
        const parsed = Number(next);
        if (/^-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(next) && Number.isFinite(parsed) &&
            parsed >= Number(attributes.min) && (attributes.step !== "1" || Number.isInteger(parsed))) write(String(parsed));
      }
    }, kind, attributes);
  }

  function toggle(label, value, write) {
    const input = element("input");
    input.type = "checkbox";
    input.checked = isBooleanOn(value);
    input.disabled = !canEdit;
    input.addEventListener("change", () => { if (!input.disabled) write(input.checked ? "true" : null); });
    const caption = element("label", "controller-toggle", label);
    caption.prepend(input);
    return caption;
  }

  function conditionalButtons(entries) {
    const group = element("div", "controller-list-actions");
    for (const [label, run, symbol, disabled] of entries) {
      const control = button(label, run, symbol, symbol ? "icon" : "quiet");
      control.disabled = Boolean(disabled);
      group.append(control);
    }
    return group;
  }

  function choiceList(name, rows, selected, choose) {
    const view = element("div", "controller-list");
    view.setAttribute("role", "group");
    view.setAttribute("aria-label", name);
    view.setAttribute("data-controller-list", "");
    for (const [key, label] of rows) {
      const control = button(label, () => {
        choose(key);
        render();
        const current = [...form.querySelectorAll("[data-controller-list]")].find((list) => list.getAttribute("aria-label") === name);
        current?.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
      }, null, "quiet");
      control.setAttribute("aria-pressed", String(key === selected));
      view.append(control);
    }
    if (!rows.length) view.append(element("p", "empty-note", t("Bu liste boş.", "This list is empty.")));
    return view;
  }

  function renderSettings() {
    const header = element("div", "controller-settings");
    const fields = element("div", "controller-header-fields");
    const name = textField(t("Ad", "Name"), draft.attrs.name, (value) => set(draft.attrs, "name", value), "text", { required: "" });
    const remark = textField(t("Açıklama", "Remark"), draft.attrs.alias, (value) => set(draft.attrs, "alias", value));
    const modes = [["default", t("İlk sayfa", "First page")], ["specific", t("Belirli sayfa", "Specific page")],
      ["branch", t("Dal adına göre", "By branch name")], ["variable", t("Değişkene göre", "By variable")]];
    const mode = draft.attrs.homePageType || "default";
    const home = element("div", "controller-home-fields");
    home.append(selectField(t("Yayın başlangıcı", "Published home page"), modes, mode, (value) => {
      visitedHome.set(mode, draft.attrs.homePage);
      set(draft.attrs, "homePageType", value === "default" ? null : value);
      set(draft.attrs, "homePage", visitedHome.get(value) ?? (value === "specific" ? draft.pages[0]?.id : null));
      render();
    }));
    if (mode === "specific") {
      const choice = selectField(t("Başlangıç sayfası", "Home page"), [["", t("Sayfa seç", "Choose page")],
        ...draft.pages.map((page) => [page.id, pageLabel(page)])], draft.attrs.homePage ?? "", (value) => set(draft.attrs, "homePage", value));
      choice.querySelector("select").setAttribute("data-controller-page-choices", "");
      home.append(choice);
    }
    if (mode === "variable") {
      const id = "controller-variable-" + ++fieldId;
      const suggestions = element("datalist");
      suggestions.id = id;
      for (const [value, label] of context.variables ?? []) suggestions.append(Object.assign(element("option", "", label), { value }));
      home.append(textField(t("Değişken adı", "Variable name"), draft.attrs.homePage, (value) => set(draft.attrs, "homePage", value), "text", { list: id }), suggestions);
    }
    if (mode === "branch") {
      home.append(element("p", "controller-hint", t("Etkin dalla aynı adı taşıyan sayfa kullanılır.", "The page with the same name as the active branch is used.")));
      const matches = (context.branches ?? []).filter(([value]) => draft.pages.some(({ name }) => name === value));
      if (matches.length) home.append(element("small", "muted", matches.map(([, label]) => label).join(" · ")));
    }
    fields.append(name, remark, home);
    const flags = element("div", "controller-flags");
    flags.append(
      toggle(t("Dışa aktar", "Export controller"), draft.attrs.exported, (value) => set(draft.attrs, "exported", value)),
      toggle(t("Radyo grubunun sırasını otomatik ayarla", "Auto-adjust radio group depth"), draft.attrs.autoRadioGroupDepth,
        (value) => set(draft.attrs, "autoRadioGroupDepth", value)),
    );
    const bar = element("div", "controller-header-bar");
    bar.append(flags);
    if (canEdit) bar.append(controllerCommands());
    header.append(fields, bar);
    return header;
  }

  function controllerCommands() {
    const commands = element("div", "controller-list-actions controller-commands");
    const command = (label, accessibleName, run, symbol) => {
      const control = button(label, run, symbol, "quiet");
      control.setAttribute("aria-label", accessibleName);
      control.title = accessibleName;
      commands.append(control);
      return control;
    };
    command(t("Kopyala", "Copy"), t("Controller’ı kopyala", "Copy controller"), () => {
      clipboard = clone(draft);
      clipboardOwner = model;
      render();
      tell(t("Controller kopyalandı.", "Controller copied."));
    });
    const paste = command(t("Yapıştır", "Paste"), t("Controller’a yapıştır", "Paste into controller"), pasteController);
    paste.disabled = !clipboard || clipboardOwner === model;
    if (onDelete) command(t("Sil", "Delete"), t("Controller’ı kaldır", "Remove controller"), () => {
      if (globalThis.confirm(t(`${draft.attrs.name} Controller’ı kaldırılsın mı?`, `Remove the ${draft.attrs.name} controller?`))) onDelete();
    }, "delete");
    return commands;
  }

  function shift(items, index, delta, keep) {
    const next = index + delta;
    if (!canEdit || index < 0 || next < 0 || next >= items.length) return;
    [items[index], items[next]] = [items[next], items[index]];
    keep(next);
    render();
  }

  function useButtonTemplate(count) {
    if (!canEdit || count < 2) return;
    draft.attrs.name = "button";
    if (!Object.hasOwn(model.attrs, "pages") && model.pages.length === 1 && draft.pages.length === 1 &&
        draft.pages[0].name === model.pages[0].name && !draft.pages[0].remark && !draft.actions.length) {
      draft.pages[0].name = "up";
    }
    for (const name of buttonStates.slice(0, count)) {
      if (!draft.pages.some((page) => page.name === name)) addPage(draft.pages.length, { name });
    }
    pageId = draft.pages.find(({ name }) => name === "up")?.id;
    if (!draft.selectedId) draft.selectedId = pageId ?? null;
    render();
  }

  function pageTable(pages) {
    const scroll = element("div", "controller-page-scroll");
    const table = element("table", "controller-page-table");
    table.setAttribute("aria-label", t("Controller sayfaları", "Controller pages"));
    const head = element("thead");
    const headings = element("tr");
    for (const [key, label] of [["index", t("Sıra", "Index")], ["name", t("Ad", "Name")], ["remark", t("Açıklama", "Remark")]]) {
      const cell = element("th", `controller-page-${key}`, label);
      cell.setAttribute("scope", "col");
      headings.append(cell);
    }
    head.append(headings);
    const body = element("tbody");
    const cells = new Map();
    const select = (id) => {
      if (id === pageId) return;
      pageId = id;
      render();
      form.querySelector('.controller-page-table [aria-pressed="true"]')?.focus({ preventScroll: true });
    };
    for (const [index, page] of pages.entries()) {
      const selected = page.id === pageId;
      const row = element("tr", selected ? "controller-page-current" : "");
      const order = element("th", "controller-page-index", String(index));
      order.setAttribute("scope", "row");
      order.title = t(`Sayfa kimliği · ${page.id}`, `Page ID · ${page.id}`);
      const nameCell = element("td", "controller-page-name");
      const name = button(page.name || t("Adsız sayfa", "Unnamed page"), () => select(page.id), null, "quiet");
      name.setAttribute("aria-pressed", String(selected));
      name.setAttribute("aria-label", pageLabel(page));
      name.title = pageLabel(page);
      name.addEventListener("keydown", (event) => {
        const destination = { ArrowUp: index - 1, ArrowDown: index + 1, Home: 0, End: pages.length - 1 }[event.key];
        if (!Number.isInteger(destination)) return;
        event.preventDefault();
        if (pages[destination]) select(pages[destination].id);
      });
      nameCell.append(name);
      const remark = element("td", "controller-page-remark", page.remark);
      remark.title = page.remark;
      row.append(order, nameCell, remark);
      row.addEventListener("click", (event) => { if (!event.target.closest?.("button")) select(page.id); });
      body.append(row);
      cells.set(page.id, { name, remark });
    }
    if (!pages.length) {
      const row = element("tr");
      const empty = element("td", "empty-note", t("Henüz sayfa yok.", "No pages yet."));
      empty.colSpan = 3;
      row.append(empty);
      body.append(row);
    }
    table.append(head, body);
    scroll.append(table);
    return { scroll, cells };
  }

  function renderPages() {
    const { pages } = draft;
    const index = pages.findIndex(({ id }) => id === pageId);
    const page = pages[index];
    const { scroll, cells } = pageTable(pages);
    const entries = [];
    if (canEdit) entries.push(conditionalButtons([
      [t("Sayfa ekle", "Add page"), () => { addPage(pages.length); render(); }, "plus"],
      [t("Önüne sayfa ekle", "Insert page before"), () => { addPage(index); render(); }, null, !page],
      [t("Yukarı taşı", "Move page up"), () => shift(pages, index, -1, () => {}), "up", index <= 0],
      [t("Aşağı taşı", "Move page down"), () => shift(pages, index, 1, () => {}), "down", !page || index === pages.length - 1],
      [t("Sayfayı kaldır", "Remove page"), () => {
        pages.splice(index, 1);
        pageId = pages[Math.min(index, pages.length - 1)]?.id;
        if (draft.selectedId === page.id) draft.selectedId = pageId ?? null;
        render();
      }, "delete", !page],
      [t("Sayfayı kopyala", "Copy page"), () => { pageClipboard = { ...page }; render(); tell(t("Sayfa kopyalandı.", "Page copied.")); }, null, !page],
      [t("Sayfayı yapıştır", "Paste page"), () => { addPage(page ? index + 1 : pages.length, pageClipboard); render(); }, null, !pageClipboard],
    ]));
    entries.push(scroll);
    if (page) {
      const details = element("div", "controller-page-fields");
      const cellsForPage = cells.get(page.id);
      details.append(
        textField(t("Sayfa adı", "Page name"), page.name, (value) => {
          page.name = value;
          const label = pageLabel(page);
          cellsForPage.name.textContent = value || t("Adsız sayfa", "Unnamed page");
          cellsForPage.name.title = label;
          cellsForPage.name.setAttribute("aria-label", label);
          for (const control of form.querySelectorAll("[data-controller-page-choices]")) {
            const option = [...control.options].find(({ value }) => value === page.id);
            if (option) option.textContent = label;
          }
          for (const text of form.querySelectorAll("[data-controller-page-label]")) {
            if (text.getAttribute("data-controller-page-label") === page.id) text.textContent = label;
          }
        }),
        textField(t("Sayfa açıklaması", "Page remark"), page.remark, (value) => {
          page.remark = value;
          cellsForPage.remark.textContent = value;
          cellsForPage.remark.title = value;
        }),
      );
      entries.push(details);
    }
    const settings = element("div", "controller-page-fields");
    const initial = selectField(t("Editor’da seçili sayfa", "Selected editor page"), [["", t("Seçili sayfa yok", "No selected page")],
      ...pages.map((entry) => [entry.id, pageLabel(entry)])], draft.selectedId ?? "", (value) => { draft.selectedId = value || null; });
    initial.querySelector("select").setAttribute("data-controller-page-choices", "");
    settings.append(initial);
    if (canEdit) {
      settings.append(selectField(t("Düğme şablonu", "Button template"), [["", t("Şablon seç", "Choose template")],
        ["2", t("İki durum · up, down", "Two states · up, down")], ["4", t("Dört durum · üzerine gelme dahil", "Four states · including hover")],
        ["6", t("Altı durum · devre dışı dahil", "Six states · including disabled")]], "", (value) => useButtonTemplate(Number(value))));
    }
    entries.push(settings);
    return section(t("Sayfalar", "Pages"), entries);
  }

  const actionLabel = (action) => actionTypes().find(([key]) => key === action.type)?.[1] ?? (action.type || t("Kaynak eylemi", "Source action"));
  const knownAction = (action) => action?.type === play || action?.type === change;

  function filterField(action, attribute, label) {
    const active = new Set(list(action[attribute]));
    const items = draft.pages.map((page) => [page.id, pageLabel(page)]);
    for (const id of active) if (!items.some(([key]) => key === id)) items.push([id, t(`Kaynak sayfa · ${id}`, `Source page · ${id}`)]);
    const group = element("fieldset", "controller-filter");
    group.append(element("legend", "", label));
    const scroll = element("div", "controller-filter-pages");
    for (const [id, name] of items) {
      const control = toggle("", active.has(id) ? "true" : null, (value) => {
        if (value) active.add(id); else active.delete(id);
        set(action, attribute, [...active].join(","));
      });
      const caption = element("span", "", name);
      caption.setAttribute("data-controller-page-label", id);
      control.append(caption);
      scroll.append(control);
    }
    group.append(scroll);
    return group;
  }

  function targetControllers(objectId) {
    if (!objectId) return { models: (context.controllers ?? []).filter((controller) => controller.key !== draft.key) };
    if (!targetCache.has(objectId) && context.loadControllers) {
      const result = { loading: true, models: [] };
      targetCache.set(objectId, result);
      Promise.resolve().then(() => context.loadControllers(objectId)).then((models) => {
        result.models = models ?? [];
      }).catch(() => { result.failed = true; }).finally(() => {
        result.loading = false;
        const active = draft.actions[actionIndex];
        if (form.isConnected && active?.type === change && active.objectId === objectId) render();
      });
    }
    return targetCache.get(objectId) ?? { models: [] };
  }

  function renderActionDetails(action) {
    if (!action) return [];
    if (!knownAction(action)) return Object.entries(action).filter(([key]) => key !== "key")
      .map(([key, value]) => element("p", "controller-source-value", `${key} · ${value}`));
    const filters = element("div", "controller-trigger-filters");
    filters.append(filterField(action, "fromPage", t("Önceki sayfalar", "From pages")), filterField(action, "toPage", t("Sonraki sayfalar", "To pages")));
    const controls = [selectField(t("Eylem türü", "Action type"), actionTypes(), action.type, (value) => {
      if (value === action.type) return;
      for (const attribute of actionProperties[action.type]) set(action, attribute, null);
      action.type = value;
      render();
    }),
      filters, element("small", "muted", t("Seçim boşsa tüm sayfalar eşleşir.", "An empty selection matches any page."))];
    if (action.type === play) {
      controls.push(selectField(t("Geçiş", "Transition"), [["", t("Geçiş seç", "Choose transition")], ...(context.transitions ?? [])],
        action.transition ?? action.transitionName ?? "", (value) => { set(action, "transition", value); set(action, "transitionName", null); }));
      controls.push(numberField(t("Tekrar sayısı · −1 döngü", "Repeat count · −1 loops"), action.repeat ?? action.playTimes, "1", { min: "-1", step: "1" },
        (value) => { set(action, "repeat", value); set(action, "playTimes", null); }));
      controls.push(numberField(t("Gecikme (sn)", "Delay (s)"), action.delay, "0", { min: "0", step: "any" }, (value) => set(action, "delay", value)));
      controls.push(toggle(t("Sayfadan çıkınca durdur", "Stop on page exit"), action.stopOnExit, (value) => set(action, "stopOnExit", value)));
    } else {
      controls.push(selectField(t("Hedef nesne", "Target object"), [["", t("Sahip bileşen", "Owner component")], ...(context.targets ?? [])],
        action.objectId ?? "", (value) => {
          set(action, "objectId", value); set(action, "controller", null); set(action, "targetPage", null); render();
        }));
      const result = targetControllers(action.objectId);
      const controllers = result.models.filter(({ attrs }) => attrs.name);
      const bound = controllers.find(({ attrs }) => attrs.name === action.controller);
      controls.push(selectField(t("Hedef Controller", "Target controller"), [["", t("Controller seç", "Choose controller")],
        ...controllers.map(({ attrs }) => [attrs.name, attrs.name])], action.controller ?? "", (value) => {
        set(action, "controller", value); set(action, "targetPage", null); render();
      }, !canEdit || result.loading));
      if (result.loading || result.failed) controls.push(element("p", "controller-hint", result.loading
        ? t("Hedef Controller’lar yükleniyor…", "Loading target controllers…") : t("Hedef Controller’lar yüklenemedi.", "Could not load target controllers.")));
      if (result.failed && canEdit) controls.push(button(t("Yeniden dene", "Retry"), () => { targetCache.delete(action.objectId); render(); }, null, "quiet"));
      controls.push(selectField(t("Hedef sayfa", "Target page"), [["", t("Sayfa seçilmedi", "No page selected")],
        ["~1", t("Aynı sayfa sırası", "Same page index")], ["~2", t("Aynı sayfa adı", "Same page name")],
        ...(bound?.pages ?? []).map((page) => [page.id, pageLabel(page)])], action.targetPage ?? "", (value) => set(action, "targetPage", value),
      !canEdit || result.loading || !action.controller));
    }
    return controls;
  }

  function mappedAction(source, sourceModel, idMap) {
    const action = { ...source };
    delete action.key;
    for (const attribute of ["fromPage", "toPage"]) if (action[attribute]) {
      action[attribute] = list(action[attribute]).map((id) => idMap.get(id) ?? id).join(",");
    }
    if (action.type === change && !action.objectId && action.controller === sourceModel.attrs.name) {
      action.controller = draft.attrs.name;
      if (idMap.has(action.targetPage)) action.targetPage = idMap.get(action.targetPage);
    }
    return action;
  }

  function renderActions() {
    const actions = draft.actions;
    const active = actions[actionIndex];
    const entries = [];
    if (canEdit) {
      const tools = element("div", "controller-action-tools");
      tools.append(selectField(t("Eylem ekle", "Add action"), [["", t("Eylem seç", "Choose action")], ...actionTypes()], "", (type) => {
        if (!type) return;
        actions.push({ type }); actionIndex = actions.length - 1; render();
      }));
      tools.append(conditionalButtons([
        [t("Yukarı taşı", "Move action up"), () => shift(actions, actionIndex, -1, (next) => { actionIndex = next; }), "up", actionIndex <= 0 || !knownAction(active)],
        [t("Aşağı taşı", "Move action down"), () => shift(actions, actionIndex, 1, (next) => { actionIndex = next; }), "down", actionIndex === actions.length - 1 || !knownAction(active)],
        [t("Eylemi kaldır", "Remove action"), () => { actions.splice(actionIndex, 1); actionIndex = Math.max(0, Math.min(actionIndex, actions.length - 1)); render(); }, "delete", !active],
        [t("Eylemi kopyala", "Copy action"), () => { actionClipboard = { action: clone(active), model: clone(draft), owner: model }; render(); tell(t("Eylem kopyalandı.", "Action copied.")); }, null, !knownAction(active)],
        [t("Eylemi yapıştır", "Paste action"), () => {
          const idMap = new Map();
          const used = new Set();
          for (const page of actionClipboard.model.pages) {
            const identical = actionClipboard.owner === model && draft.pages.find(({ id }) => id === page.id);
            const match = identical || draft.pages.find(({ id, name }) => name === page.name && !used.has(id));
            if (match) { idMap.set(page.id, match.id); used.add(match.id); }
          }
          actions.push(mappedAction(actionClipboard.action, actionClipboard.model, idMap));
          actionIndex = actions.length - 1;
          render();
        }, null, !actionClipboard],
      ]));
      entries.push(tools);
    }
    entries.push(choiceList(t("Controller eylemleri", "Controller actions"), actions.map((action, index) => {
      const target = action.type === play ? action.transition ?? action.transitionName : action.type === change ? action.controller : null;
      return [index, [actionLabel(action), target].filter(Boolean).join(" · ")];
    }), actionIndex, (index) => { actionIndex = index; }));
    if (active) {
      const detail = element("div", "controller-action-detail");
      detail.setAttribute("role", "group");
      detail.setAttribute("aria-label", t("Seçili eylem", "Selected action"));
      detail.append(element("h4", "", t("Seçili eylem", "Selected action")), ...renderActionDetails(active));
      entries.push(detail);
    }
    return section(t("Eylemler", "Actions"), entries);
  }

  function pasteController() {
    const idMap = new Map();
    const used = new Set();
    for (const page of clipboard.pages) {
      const match = draft.pages.find(({ id, name }) => !used.has(id) && name === page.name);
      const id = match?.id ?? addPage(draft.pages.length, page);
      used.add(id);
      idMap.set(page.id, id);
    }
    for (const attribute of ["alias", "exported", "autoRadioGroupDepth", "homePageType", "homePage"]) {
      set(draft.attrs, attribute, clipboard.attrs[attribute]);
    }
    if (clipboard.attrs.homePageType === "specific") set(draft.attrs, "homePage", idMap.get(clipboard.attrs.homePage));
    if (clipboard.selectedId && idMap.has(clipboard.selectedId)) draft.selectedId = idMap.get(clipboard.selectedId);
    draft.actions.push(...clipboard.actions.filter(knownAction).map((action) => mappedAction(action, clipboard, idMap)));
    render();
    if (clipboard.actions.some((action) => !knownAction(action))) tell(t("Sayfalar ve desteklenen eylemler yapıştırıldı.", "Pages and supported actions pasted."));
  }

  function render() {
    const footer = element("div", "dialog-actions controller-footer");
    footer.append(button(canEdit ? t("Vazgeç", "Cancel") : t("Kapat", "Close"), onCancel));
    if (canEdit) {
      const apply = button(t("Kaydet", "Save"), () => {}, "check", "primary");
      apply.type = "submit";
      apply.title = t("Controller’ı bileşen taslağına kaydet", "Save controller to component draft");
      apply.disabled = submitting;
      footer.append(apply);
    }
    const groups = element("div", "controller-workbench");
    groups.append(renderPages(), renderActions());
    form.replaceChildren(renderSettings(), groups, issue, notice, footer);
    queueMicrotask(() => {
      if (!groups.isConnected) return;
      for (const list of groups.querySelectorAll(".controller-list, .controller-page-scroll")) {
        const item = list.querySelector('[aria-pressed="true"]');
        if (!item) continue;
        const clip = list.getBoundingClientRect();
        const row = item.getBoundingClientRect();
        const above = list.querySelector("thead")?.getBoundingClientRect().height ?? 0;
        if (row.bottom > clip.bottom) list.scrollTop += row.bottom - clip.bottom;
        else if (row.top < clip.top + above) list.scrollTop -= clip.top + above - row.top;
      }
    });
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!canEdit || submitting || !form.reportValidity()) return;
    if (!draft.attrs.name?.trim() || draft.attrs.name.includes(",")) { tell(t("Controller için virgül içermeyen bir ad gir.", "Enter a controller name without commas."), true); return; }
    if (draft.pages.some(({ name }) => name.includes(","))) { tell(t("Sayfa adlarında virgül kullanma.", "Page names cannot contain commas."), true); return; }
    submitting = true;
    try {
      const result = await onApply(clone(draft));
      if (typeof result === "string") tell(result, true);
    } catch (error) {
      tell(error.message, true);
    } finally { submitting = false; }
  });

  render();
  return form;
}

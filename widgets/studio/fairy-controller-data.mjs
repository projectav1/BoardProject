export { controllerDependentPaths, dependentControllerPatch } from "./fairy-controller-references.mjs";

const actionTypes = new Set(["change_page", "play_transition"]);
const pageSelectors = new Set(["~1", "~2"]);
const actionFields = {
  change_page: ["objectId", "controller", "targetPage"],
  play_transition: ["transition", "transitionName", "repeat", "playTimes", "delay", "stopOnExit"],
};
const tokens = (value) => value ? String(value).split(",") : [];
const attrsOf = (node) => node?.attrs ?? {};
const childrenOf = (node) => node?.children ?? [];

export function isExportedController(node) {
  return node.tag === "controller" && [true, "true", "1"].includes(node.attrs.exported);
}

export function instanceControllerBindings(instance, template) {
  const attribute = instance?.tag === "component" ? "controller" : instance?.tag === "item" ? "controllers" : undefined;
  const data = attribute && tokens(instance.attrs[attribute]);
  if (!data?.length) return [];
  const exported = new Map(childrenOf(template).filter(isExportedController).map(({ attrs }) => [
    attrs.name, new Set(tokens(attrs.pages).filter((_, index) => index % 2 === 0)),
  ]));
  const bindings = [];
  for (let index = 0; index + 1 < data.length; index += 2) {
    const name = data[index], page = data[index + 1];
    if (page && exported.get(name)?.has(page)) bindings.push([name, page]);
  }
  return bindings;
}

export function setInstanceController(value, name, page) {
  const entries = tokens(value);
  const last = entries.findLastIndex((item, index) => index % 2 === 0 && item === name && index + 1 < entries.length);
  if (last < 0 && page === null) return value ?? null;
  const revised = [];
  const end = entries.length - entries.length % 2;
  for (let index = 0; index < end; index += 2) {
    if (entries[index] !== name) revised.push(entries[index], entries[index + 1]);
    else if (index === last && page !== null) revised.push(name, page);
  }
  if (last < 0 && page !== null) revised.push(name, page);
  if (end !== entries.length) revised.push(entries[end]);
  return revised.length ? revised.join(",") : null;
}

export function controllerHomePage(attrs, pages, branch, variables = {}) {
  if (attrs.homePageType === "specific") return pages.find(({ id }) => id === attrs.homePage)?.id ?? pages[0]?.id;
  const variable = attrs.homePageType === "variable" && attrs.homePage && Object.hasOwn(variables ?? {}, attrs.homePage)
    ? variables[attrs.homePage] : undefined;
  const name = attrs.homePageType === "branch" ? branch : variable == null ? undefined : String(variable);
  return (name && pages.find((page) => page.name === name)?.id) || pages[0]?.id;
}

export function readController(node) {
  const attrs = { ...attrsOf(node) };
  const children = childrenOf(node);
  const remarks = new Map(children.filter(({ tag }) => tag === "remark").map(({ attrs }) => [attrs.page, attrs.value]));
  const entries = tokens(attrs.pages);
  const pages = [];
  for (let index = 0; index < entries.length; index += 2) {
    const id = entries[index];
    pages.push({ id, name: entries[index + 1] ?? "", remark: remarks.get(id) ?? "" });
  }
  const home = controllerHomePage(attrs, pages);
  const index = attrs.selected === undefined || attrs.selected === "" ? NaN : Number(attrs.selected);
  const selectedId = index === -1 ? null : pages[index]?.id ?? home ?? null;
  const actions = children.filter(({ tag }) => tag === "action").map(({ key, attrs }) => ({ ...attrs, key }));
  return { key: node?.key, attrs, pages, actions, selectedId };
}

export function nextControllerPageId(pages) {
  let last = -1n;
  for (const { id } of pages) {
    if (/^\d+$/.test(id) && BigInt(id) > last) last = BigInt(id);
  }
  return String(last + 1n);
}

function mergeAttrs(original, patch) {
  const attrs = { ...original };
  for (const [name, value] of Object.entries(patch ?? {})) {
    if (value === null) delete attrs[name];
    else if (value !== undefined) {
      Object.defineProperty(attrs, name, { value: String(value), enumerable: true, writable: true, configurable: true });
    }
  }
  return attrs;
}

// Keep existing anchors and only relocate known elements within or between them.
function stableChildren(before, after, fixed) {
  const positions = new Map(before.map(({ key }, index) => [key, index]));
  const stable = new Set();
  let since = -1;
  let pending = [];
  function retain(until) {
    let next = until;
    for (let i = pending.length - 1; i >= 0; i--) {
      const [key, position] = pending[i];
      if (position > since && position < next) {
        stable.add(key);
        next = position;
      }
    }
    since = until;
    pending = [];
  }
  for (const child of after) {
    const position = positions.get(child.key);
    if (position === undefined) continue;
    if (fixed(before[position])) {
      retain(position);
      stable.add(child.key);
    } else pending.push([child.key, position]);
  }
  retain(before.length);
  return stable;
}

function updateActions(node, actions, report) {
  const previous = node.children.filter(({ tag }) => tag === "action");
  const byKey = new Map(previous.map((action) => [action.key, action]));
  const used = new Set();
  const reserved = new Set([...node.children.map(({ key }) => key), ...actions.map(({ key }) => key)]);
  let serial = 0;
  const revised = actions.map(({ key, ...patch }) => {
    if (key == null) {
      do { key = node.key + ":draft-action-" + serial++; } while (reserved.has(key));
    }
    if (typeof key !== "string" || !key.startsWith(node.key + ":") || used.has(key) ||
        node.children.some((child) => child.key === key && child.tag !== "action")) {
      report("error", "duplicate-action-key", { key });
    }
    used.add(key);
    const old = byKey.get(key);
    const attrs = mergeAttrs(attrsOf(old), patch);
    if (old && old.attrs.type !== attrs.type && actionTypes.has(old.attrs.type) && actionTypes.has(attrs.type)) {
      for (const field of actionFields[old.attrs.type]) delete attrs[field];
    }
    for (const [field, alias] of [["repeat", "playTimes"], ["transition", "transitionName"]]) {
      if (Object.hasOwn(patch, field) && patch[field] !== old?.attrs[field]) delete attrs[alias];
    }
    if ((!old || old.attrs.type !== attrs.type) && !actionTypes.has(attrs.type)) {
      report("error", "invalid-action-type", { key, value: attrs.type });
    }
    return { tag: "action", key, attrs, children: childrenOf(old) };
  });
  const fixed = (action) => !actionTypes.has(action.attrs.type);
  const previousFixed = previous.filter((action) => fixed(action) && used.has(action.key)).map(({ key }) => key);
  const revisedFixed = revised.filter((action) => byKey.has(action.key) && fixed(byKey.get(action.key))).map(({ key }) => key);
  if (previousFixed.some((key, index) => key !== revisedFixed[index])) {
    report("error", "unknown-action-order", { key: node.key });
    return;
  }
  const stable = stableChildren(previous, revised, fixed);
  const placed = new Map();
  let pending = [];
  for (const action of revised) {
    pending.push(action);
    if (stable.has(action.key)) {
      placed.set(action.key, pending);
      pending = [];
    }
  }
  node.children = node.children.flatMap((child) => child.tag === "action" ? placed.get(child.key) ?? [] : [child]).concat(pending);
}

function updatePages(node, previous, edit, report) {
  const pages = edit.pages ?? readController(node).pages;
  const ids = new Set();
  for (const { id, name } of pages) {
    if (typeof id !== "string" || !id || id.includes(",") || pageSelectors.has(id) ||
        typeof name !== "string" || name.includes(",") || ids.has(id)) {
      report("error", "invalid-page", { key: node.key, page: id });
    }
    ids.add(id);
  }
  const removed = new Set(previous.pages.map(({ id }) => id).filter((id) => !ids.has(id)));
  const initialOrder = previous.pages.map(({ id }) => id);
  const reordered = pages.length !== initialOrder.length || pages.some(({ id }, index) => id !== initialOrder[index]);
  const suppliedSelection = Object.hasOwn(edit, "selectedId");
  const explicitSelection = suppliedSelection && (edit.type === "insert" || edit.selectedId !== previous.selectedId);
  if (explicitSelection && edit.selectedId !== null && !ids.has(edit.selectedId) && !removed.has(edit.selectedId)) {
    report("error", "invalid-selected-page", { key: node.key, page: edit.selectedId });
  }
  if (node.attrs.homePageType === "specific") {
    if (removed.has(node.attrs.homePage)) {
      delete node.attrs.homePageType;
      delete node.attrs.homePage;
      report("warning", "home-page-removed", { key: node.key, controller: node.attrs.name });
    } else if (!ids.has(node.attrs.homePage) && (edit.type === "insert" ||
        node.attrs.homePage !== previous.attrs.homePage || node.attrs.homePageType !== previous.attrs.homePageType)) {
      report("error", "invalid-home-page", { key: node.key, page: node.attrs.homePage });
    }
  }
  if (edit.pages !== undefined) {
    const value = pages.flatMap(({ id, name }) => [id, name]).join(",");
    if (value !== (node.attrs.pages ?? "") || edit.type === "insert") node.attrs.pages = value;
    const byId = new Map(pages.map((page) => [page.id, page]));
    const written = new Set();
    node.children = node.children.filter(({ tag, attrs }) => tag !== "remark" || !removed.has(attrs.page));
    for (const child of node.children) {
      if (child.tag !== "remark" || written.has(child.attrs.page)) continue;
      const page = byId.get(child.attrs.page);
      if (page?.remark !== undefined && (child.attrs.value ?? "") !== page.remark) child.attrs.value = String(page.remark);
      written.add(child.attrs.page);
    }
    for (const { id, remark } of pages) {
      if (!remark || written.has(id)) continue;
      const key = node.key + ":draft-remark-" + encodeURIComponent(id);
      node.children.push({ tag: "remark", key, attrs: { page: id, value: String(remark) }, children: [] });
    }
  }
  if (explicitSelection || reordered) {
    const selected = suppliedSelection ? edit.selectedId : edit.type === "insert" ? readController(node).selectedId : previous.selectedId;
    let index = pages.findIndex(({ id }) => id === selected);
    if (removed.has(selected)) index = Math.min(initialOrder.indexOf(selected), pages.length - 1);
    const implicit = readController({ ...node, attrs: { ...node.attrs, selected: undefined } }).selectedId;
    if (explicitSelection || node.attrs.selected !== undefined || implicit !== (pages[index]?.id ?? null)) {
      node.attrs.selected = String(index);
    }
  }
  return removed;
}

function rewriteActions(controllers, affected, originals, display, report) {
  const names = new Map(controllers.map((node) => [node.attrs.name, new Set(readController(node).pages.map(({ id }) => id))]));
  const objects = new Set(display.filter(({ tag }) => tag === "component").map(({ attrs }) => attrs.id));
  for (const node of controllers) {
    const name = node.attrs.name;
    const previous = originals.get(node.key);
    const owner = affected.get(previous?.attrs.name);
    const oldActions = new Map(childrenOf(previous).filter(({ tag }) => tag === "action").map((action) => [action.key, action.attrs]));
    node.children = node.children.filter((action) => {
      if (action.tag !== "action" || !actionTypes.has(action.attrs.type)) return true;
      const a = action.attrs;
      const old = oldActions.get(action.key);
      const fail = (code, attribute) => report("error", code, { key: action.key, controller: name, attribute, value: a[attribute] });
      for (const attribute of ["fromPage", "toPage"]) {
        const pages = tokens(a[attribute]).filter(Boolean);
        const kept = pages.filter((id) => !owner?.removed.has(id));
        if (pages.length !== kept.length) {
          report("warning", "action-filter-page-removed", { key: action.key, controller: name, attribute });
          if (!kept.length) return false;
          a[attribute] = kept.join(",");
        }
        if (a[attribute] !== old?.[attribute] && kept.some((id) => !names.get(name).has(id))) fail("invalid-action-page", attribute);
      }
      if (a.type !== "change_page") return true;
      if (a.objectId) {
        if (a.objectId !== old?.objectId && !objects.has(a.objectId)) fail("invalid-action-object", "objectId");
        return true;
      }
      const explicit = !old || old.objectId || old.controller !== a.controller;
      const reference = explicit && names.has(a.controller) ? undefined : affected.get(a.controller);
      if (reference && (reference.name === null || reference.removed.has(a.targetPage))) {
        report("warning", "action-target-removed", { key: action.key, controller: name });
        return false;
      }
      if (reference) a.controller = reference.name;
      if ((explicit || (a.targetPage !== old?.targetPage)) && (
        !names.has(a.controller) || a.targetPage && !pageSelectors.has(a.targetPage) && !names.get(a.controller)?.has(a.targetPage)
      )) fail("invalid-action-target", "targetPage");
      return true;
    });
  }
}

function rewriteDisplay(display, affected, report) {
  for (const node of display) {
    for (const attribute of ["selectionController", "pageController"]) {
      const reference = affected.get(node.attrs[attribute]);
      if (reference?.name === null) delete node.attrs[attribute];
      else if (reference) node.attrs[attribute] = reference.name;
    }
    node.children = node.children.filter((child) => {
      if (child.tag !== "Button" && !child.tag.startsWith("gear")) return true;
      const a = child.attrs;
      const reference = affected.get(a.controller);
      if (!reference) return true;
      if (child.tag === "Button") {
        if (reference.name === null || reference.removed.has(a.page)) {
          delete a.controller;
          delete a.page;
          report("warning", "button-binding-removed", { key: child.key, controller: node.attrs.name });
        } else a.controller = reference.name;
        return true;
      }
      if (reference.name === null) return false;
      a.controller = reference.name;
      const pages = tokens(a.pages);
      if (pages.some((id) => reference.removed.has(id))) {
        a.pages = pages.filter((id) => !reference.removed.has(id)).join(",");
        if (a.values !== undefined) {
          a.values = a.values.split("|").filter((_, index) => !reference.removed.has(pages[index])).join("|");
        }
        if (!a.pages && ["gearDisplay", "gearDisplay2"].includes(child.tag)) {
          report("warning", "display-filter-emptied", { key: child.key, controller: a.controller });
        }
      }
      return true;
    });
  }
}

function xml(node) {
  const escape = (value) => String(value).replace(/[&<"\t\r\n]/g, (token) =>
    ({ "&": "&amp;", "<": "&lt;", '"': "&quot;", "\t": "&#9;", "\r": "&#13;", "\n": "&#10;" })[token]);
  const start = "<" + node.tag + Object.entries(node.attrs).map(([name, value]) => " " + name + '="' + escape(value) + '"').join("");
  return node.children.length ? start + ">" + node.children.map(xml).join("") + "</" + node.tag + ">" : start + "/>";
}

function operationsFor(previous, next, operations) {
  const fields = new Set([...Object.keys(previous.attrs), ...Object.keys(next.attrs)]);
  for (const attribute of fields) {
    const value = next.attrs[attribute] ?? null;
    if (value !== (previous.attrs[attribute] ?? null)) operations.push({ type: "set", key: next.key, attribute, value });
  }
  const byKey = new Map(previous.children.map((child) => [child.key, child]));
  const wanted = new Set(next.children.map(({ key }) => key));
  for (const old of previous.children) if (!wanted.has(old.key)) operations.push({ type: "remove", key: old.key });
  const fixed = (child) => child.tag !== "action" || !actionTypes.has(child.attrs.type);
  const stable = stableChildren(previous.children, next.children, fixed);
  const anchors = new Map();
  let before = null;
  for (let i = next.children.length - 1; i >= 0; i--) {
    const { key } = next.children[i];
    if (stable.has(key)) before = key;
    else anchors.set(key, before);
  }
  for (const child of next.children) {
    const { key } = child;
    const old = byKey.get(key);
    if (!old) {
      const before = anchors.get(key);
      operations.push({ type: "insert", key: next.key, xml: xml(child), ...(before ? { before } : {}) });
      continue;
    }
    if (!stable.has(key)) operations.push({ type: "move", key, before: anchors.get(key) });
    operationsFor(old, child, operations);
  }
}

export function controllerPatch(root, edits) {
  if (!edits?.length) return { root, operations: [], issues: [], referenceChanges: [] };
  const result = structuredClone(root);
  const issues = [];
  const report = (severity, code, details) => issues.push({ severity, code, ...details });
  const originals = new Map(root.children.filter(({ tag }) => tag === "controller").map((node) => [node.key, node]));
  const existing = new Map(result.children.filter(({ tag }) => tag === "controller").map((node) => [node.key, node]));
  const changed = new Set();
  const affected = new Map();
  for (const [index, edit] of edits.entries()) {
    const key = edit.key ?? result.key + ":draft-controller-" + index;
    const source = originals.get(key);
    if (changed.has(key) || !["insert", "update", "remove"].includes(edit.type) ||
        (edit.type === "insert" ? result.children.some((node) => node.key === key) : !source)) {
      report("error", "invalid-controller-edit", { key });
      continue;
    }
    changed.add(key);
    const previous = readController(source);
    const controller = previous.attrs.name;
    if (edit.type === "remove") {
      existing.delete(key);
      if (controller) affected.set(controller, { key, name: null, removed: new Set(previous.pages.map(({ id }) => id)) });
      continue;
    }
    const node = existing.get(key) ?? { tag: "controller", key, attrs: {}, children: [] };
    node.attrs = mergeAttrs(node.attrs, edit.attrs);
    const name = node.attrs.name;
    if (name !== previous.attrs.name && (!name?.trim() || name.includes(","))) report("error", "invalid-controller-name", { key, controller: name });
    const removed = updatePages(node, previous, edit, report);
    if (edit.actions !== undefined) updateActions(node, edit.actions, report);
    existing.set(key, node);
    if (source && controller && (controller !== name || removed.size)) affected.set(controller, { key, name, removed });
  }
  const used = new Map();
  for (const node of existing.values()) {
    const name = node.attrs.name;
    const old = used.get(name);
    if (old && (name !== originals.get(node.key)?.attrs.name || name !== originals.get(old.key)?.attrs.name)) {
      report("error", "duplicate-controller-name", { key: node.key, controller: name });
    }
    used.set(name, node);
  }
  const referenceChanges = [];
  for (const { attrs, key } of originals.values()) {
    const change = affected.get(attrs.name);
    if (!change) continue;
    if (change.key !== key) {
      report("error", "ambiguous-controller-reference", { key, controller: attrs.name });
      continue;
    }
    referenceChanges.push({ key, controller: attrs.name, name: change.name, removedPages: [...change.removed] });
  }
  if (issues.some(({ severity }) => severity === "error")) return { root, operations: [], issues, referenceChanges: [] };
  const retained = result.children.filter(({ tag, key }) => tag !== "controller" || existing.has(key));
  for (const [key, node] of existing) if (!originals.has(key)) retained.push(node);
  result.children = retained;
  const display = result.children.filter(({ tag }) => tag === "displayList").flatMap(childrenOf);
  rewriteActions([...existing.values()], affected, originals, display, report);
  rewriteDisplay(display, affected, report);
  if (issues.some(({ severity }) => severity === "error")) return { root, operations: [], issues, referenceChanges: [] };
  const operations = [];
  operationsFor(root, result, operations);
  return { root: result, operations, issues, referenceChanges };
}

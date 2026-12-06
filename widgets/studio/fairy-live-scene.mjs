const canvasFields = ["root", "options", "selection", "editing"];
export const livePanelNames = ["library", "hierarchy", "inspector", "states", "tabs"];
export const livePanelFields = [...livePanelNames, "scroll", "layout", "popup"];
export const liveSceneFields = [...canvasFields, "rootAttrs", "panels", ...livePanelFields];
export const liveXmlName = /^[:_\p{L}][:_\p{L}\p{M}\p{N}.\-\u00b7\u200c\u200d\u203f\u2040]{0,127}$/u;
const prototypeKeys = new Set(["__proto__", "constructor", "prototype"]);
const rootAttrLimit = 64;

export function createLiveSceneSnapshot() {
  let sourceRoot, rootJSON, rootSnapshot, fieldsJSON, snapshot;
  let sourcePanels, panelsJSON, panelSnapshot;
  return ({ root, panels, ...fields }) => {
    // Committed liveXml roots stay unchanged until the next preview render.
    const nextRootJSON = root === sourceRoot ? rootJSON : JSON.stringify(root);
    const nextPanelsJSON = panels === sourcePanels && Object.isFrozen(panels) ? panelsJSON : JSON.stringify(panels);
    const nextFieldsJSON = JSON.stringify(fields);
    sourceRoot = root;
    sourcePanels = panels;
    if (snapshot && nextRootJSON === rootJSON && nextPanelsJSON === panelsJSON && nextFieldsJSON === fieldsJSON) return snapshot;
    if (nextRootJSON !== rootJSON) rootSnapshot = nextRootJSON === undefined ? undefined : JSON.parse(nextRootJSON);
    if (nextPanelsJSON !== panelsJSON) panelSnapshot = nextPanelsJSON === undefined ? undefined : JSON.parse(nextPanelsJSON);
    rootJSON = nextRootJSON;
    panelsJSON = nextPanelsJSON;
    fieldsJSON = nextFieldsJSON;
    snapshot = { ...(rootJSON === undefined ? {} : { root: rootSnapshot }), ...JSON.parse(fieldsJSON),
      ...(panelsJSON === undefined ? {} : { panels: panelSnapshot }) };
    return snapshot;
  };
}

export function liveSceneField(scene, field) {
  if (canvasFields.includes(field)) return scene[field];
  if (field === "panels") return scene.panels !== undefined;
  return scene.panels?.[field] ?? null;
}

function rootAttrEdits(before, after) {
  const edits = [];
  function compare(left, right) {
    if (left === right) return true;
    if (left.key !== right.key || left.tag !== right.tag || left.children.length !== right.children.length) return false;
    const previousNames = Object.keys(left.attrs), names = Object.keys(right.attrs);
    const preserved = previousNames.filter(name => Object.hasOwn(right.attrs, name));
    const added = names.filter(name => !Object.hasOwn(left.attrs, name));
    if ([...preserved, ...added].some((name, index) => name !== names[index])) return false;
    for (const name of [...previousNames, ...added]) {
      const value = Object.hasOwn(right.attrs, name) ? right.attrs[name] : null;
      if (Object.hasOwn(left.attrs, name) && value === left.attrs[name]) continue;
      if (edits.length === rootAttrLimit) return false;
      edits.push([left.key, name, value]);
    }
    return left.children.every((child, index) => compare(child, right.children[index]));
  }
  return compare(before, after) ? edits : null;
}

function applyRootAttrs(root, edits) {
  if (!root || !Array.isArray(edits) || !edits.length || edits.length > rootAttrLimit) return;
  const byKey = new Map();
  for (const edit of edits) {
    if (!Array.isArray(edit) || edit.length !== 3) return;
    const [key, name, value] = edit;
    if (typeof key !== "string" || typeof name !== "string" || !liveXmlName.test(name) || prototypeKeys.has(name) ||
        value !== null && (typeof value !== "string" || value.length > 65536)) return;
    if (!byKey.has(key)) byKey.set(key, new Map());
    const attrs = byKey.get(key);
    if (attrs.has(name)) return;
    attrs.set(name, value);
  }
  function apply(node) {
    const edits = byKey.get(node.key);
    let attrs = node.attrs;
    if (edits) {
      attrs = { ...attrs };
      for (const [name, value] of edits) {
        if (value === null) delete attrs[name];
        else attrs[name] = value;
      }
      byKey.delete(node.key);
    }
    let children = node.children;
    for (let index = 0; index < node.children.length && byKey.size; index++) {
      const child = apply(node.children[index]);
      if (child === node.children[index]) continue;
      if (children === node.children) children = children.slice();
      children[index] = child;
    }
    return attrs === node.attrs && children === node.children ? node : { ...node, attrs, children };
  }
  const next = apply(root);
  if (!byKey.size) return next;
}

export function diffLiveScene(previous, scene, rootAttrs = false) {
  const changes = {};
  for (const field of liveSceneFields) {
    const before = liveSceneField(previous, field);
    const after = liveSceneField(scene, field);
    if (before === after) continue;
    if (rootAttrs && field === "root" && before && after) {
      const edits = rootAttrEdits(before, after);
      if (edits && (!edits.length || JSON.stringify(edits).length < JSON.stringify(after).length)) {
        if (edits.length) changes.rootAttrs = edits;
        continue;
      }
    }
    if (before && after && typeof before === "object" && typeof after === "object" &&
        JSON.stringify(before) === JSON.stringify(after)) continue;
    changes[field] = after;
  }
  return changes;
}

export function patchLiveScene(previous, changes) {
  const scene = { ...previous };
  for (const field of canvasFields) if (Object.hasOwn(changes, field)) scene[field] = changes[field];
  if (Object.hasOwn(changes, "rootAttrs")) {
    if (Object.hasOwn(changes, "root")) return;
    scene.root = applyRootAttrs(previous.root, changes.rootAttrs);
    if (!scene.root) return;
  }
  if (changes.panels === false) delete scene.panels;
  else if (changes.panels === true || previous.panels && livePanelFields.some(field => Object.hasOwn(changes, field))) {
    const panels = { ...previous.panels };
    for (const field of livePanelFields) {
      if (changes[field] === null) delete panels[field];
      else if (Object.hasOwn(changes, field)) panels[field] = changes[field];
    }
    scene.panels = panels;
  }
  return scene;
}

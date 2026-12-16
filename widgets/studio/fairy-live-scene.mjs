const canvasFields = ["root", "options", "selection", "editing"];
export const livePanelNames = ["library", "hierarchy", "inspector", "states", "tabs"];
export const livePanelFields = [...livePanelNames, "scroll", "layout", "popup", "popupScroll"];
export const liveObservationFields = ["scroll", "controllers", "buttons", "frames", "gears", "positions", "layouts", "safeLayouts",
  "loaderSizes", "fontSizes", "textAlpha", "orders", "buttonProperties", "movies", "skeletons"];
const sceneFields = [...canvasFields, "panels", ...livePanelFields];
export const liveSceneFields = [...sceneFields, "rootAttrs", "observationDelta", "templateAttrs"];
export const liveXmlName = /^[:_\p{L}][:_\p{L}\p{M}\p{N}.\-\u00b7\u200c\u200d\u203f\u2040]{0,127}$/u;
const prototypeKeys = new Set(["__proto__", "constructor", "prototype"]);
const rootAttrLimit = 64;
const snapshotRootLengths = new WeakMap();
const snapshotDraftLengths = new WeakMap();
const liveXmlNodes = new WeakMap();
const projectedXml = new WeakSet();
const projectedPanels = new WeakSet();

// Editor XML nodes are replaced on edit, so snapshots can share unchanged subtrees.
export function snapshotLiveXml(node) {
  let snapshot = liveXmlNodes.get(node);
  if (snapshot) return snapshot;
  const { tag, key, children } = node;
  const attrs = { ...node.attrs };
  const values = Object.values(attrs).every((value) => typeof value === "string") ? attrs : JSON.parse(JSON.stringify(attrs));
  snapshot = Object.freeze({ tag, key, attrs: Object.freeze(values), children: Object.freeze(children.map(snapshotLiveXml)) });
  liveXmlNodes.set(node, snapshot);
  projectedXml.add(snapshot);
  return snapshot;
}

function liveXmlLength(root) {
  let length = snapshotRootLengths.get(root);
  if (length === undefined) {
    if (!projectedXml.has(root)) return JSON.stringify(root).length;
    length = root.children.reduce((size, child) => size + liveXmlLength(child),
      JSON.stringify({ ...root, children: [] }).length + Math.max(root.children.length - 1, 0));
    snapshotRootLengths.set(root, length);
  }
  return length;
}

export function validLivePopupScroll(value) {
  return Array.isArray(value) && value.length === 2 && Number.isSafeInteger(value[0]) &&
    value[0] >= 0 && value[0] <= 999999 && Number.isFinite(value[1]) && value[1] >= 0 && value[1] < 1;
}

// The editor has already sanitized the markup and reuses a panel set until a
// value changes. Freeze its remaining fields so a scroll can share the HTML.
export function freezeLivePanels(panels) {
  if (panels.layout) Object.freeze(panels.layout);
  if (panels.popupScroll) Object.freeze(panels.popupScroll);
  if (panels.scroll) {
    for (const point of Object.values(panels.scroll)) Object.freeze(point);
    Object.freeze(panels.scroll);
  }
  projectedPanels.add(panels);
  return Object.freeze(panels);
}

export function isLatestSharedSample(action) {
  return action?.kind === "play-input" && typeof action.value === "string" ||
    action?.kind === "play-slider" && typeof action.value === "number" || action?.kind === "popup-scroll";
}

export function createLiveSceneSnapshot() {
  let sourceRoot, rootJSON, rootSnapshot, fieldsJSON, fieldSnapshot, snapshot;
  let sourcePanels, panelKey, panelSnapshot;
  let sourceDrafts, draftParts, draftSnapshot;
  return ({ root, panels, ...fields }, templateDrafts) => {
    let rootChanged = false;
    if (root !== sourceRoot) {
      const currentProjected = projectedXml.has(root);
      const previousProjected = projectedXml.has(rootSnapshot);
      if (currentProjected) {
        rootChanged = root !== rootSnapshot && (previousProjected
          ? !sameLiveXml(rootSnapshot, root)
          : rootSnapshot === undefined || JSON.stringify(root) !== rootJSON);
        if (rootChanged) rootSnapshot = root;
      } else {
        const nextRootJSON = JSON.stringify(root);
        rootChanged = nextRootJSON !== (previousProjected ? JSON.stringify(rootSnapshot) : rootJSON);
        if (rootChanged) {
          rootSnapshot = nextRootJSON === undefined ? undefined : JSON.parse(nextRootJSON);
          if (rootSnapshot && typeof rootSnapshot === "object") snapshotRootLengths.set(rootSnapshot, nextRootJSON.length);
        }
        rootJSON = nextRootJSON;
      }
    }
    const nextPanelKey = panels === sourcePanels && Object.isFrozen(panels) ? panelKey
      : projectedPanels.has(panels) ? panels : JSON.stringify(panels);
    // The renderer supplies committed draft XML separately from per-frame options.
    const sameDrafts = templateDrafts === sourceDrafts || templateDrafts && templateDrafts.length === sourceDrafts?.length &&
      templateDrafts.every((draft, index) => draft === sourceDrafts[index]);
    let draftsChanged = false;
    if (!sameDrafts) {
      const partsBySource = new Map(sourceDrafts?.map((draft, index) => [draft, draftParts[index]]));
      const nextParts = templateDrafts?.map((draft, index) => {
        const part = partsBySource.get(draft);
        if (part) return part;
        const json = JSON.stringify(draft) ?? "null";
        if (draftParts?.[index]?.json === json) return draftParts[index];
        return { json, value: JSON.parse(json) };
      });
      draftsChanged = nextParts?.length !== draftParts?.length || nextParts?.some((part, index) => part !== draftParts[index]);
      if (draftsChanged) {
        draftSnapshot = nextParts?.map(({ value }) => value);
        if (draftSnapshot) snapshotDraftLengths.set(draftSnapshot,
          nextParts.reduce((length, { json }) => length + json.length, 2 + Math.max(0, nextParts.length - 1)));
      }
      draftParts = nextParts;
    }
    const nextFieldsJSON = JSON.stringify(fields);
    sourceRoot = root;
    sourcePanels = panels;
    sourceDrafts = templateDrafts;
    if (snapshot && !rootChanged && nextPanelKey === panelKey && !draftsChanged && nextFieldsJSON === fieldsJSON) return snapshot;
    if (nextPanelKey !== panelKey) panelSnapshot = typeof nextPanelKey === "string" ? JSON.parse(nextPanelKey) : nextPanelKey;
    if (nextFieldsJSON !== fieldsJSON || draftsChanged) {
      fieldSnapshot = JSON.parse(nextFieldsJSON);
      if (draftSnapshot !== undefined) fieldSnapshot.options = { ...fieldSnapshot.options, templateDrafts: draftSnapshot };
    }
    panelKey = nextPanelKey;
    fieldsJSON = nextFieldsJSON;
    snapshot = { ...(rootSnapshot === undefined ? {} : { root: rootSnapshot }), ...fieldSnapshot,
      ...(panelSnapshot === undefined ? {} : { panels: panelSnapshot }) };
    return snapshot;
  };
}

export function liveSceneField(scene, field) {
  if (canvasFields.includes(field)) return scene[field];
  if (field === "panels") return scene.panels !== undefined;
  return scene.panels?.[field] ?? null;
}

export function sameLiveXml(before, after) {
  if (before === after) return true;
  if (before?.key === "0" && after?.key === "0" && before.attrs && after.attrs &&
      Array.isArray(before.children) && Array.isArray(after.children)) return rootAttrEdits(before, after, 0) !== null;
  return JSON.stringify(before) === JSON.stringify(after);
}

function rootAttrEdits(before, after, limit = rootAttrLimit) {
  const edits = [];
  function compare(left, right) {
    if (left === right) return true;
    if (left.key !== right.key || left.tag !== right.tag || left.children.length !== right.children.length) return false;
    const names = Object.keys(right.attrs);
    let index = 0;
    for (const name of Object.keys(left.attrs)) {
      const retained = Object.hasOwn(right.attrs, name);
      if (retained && names[index++] !== name) return false;
      const value = retained ? right.attrs[name] : null;
      if (value === left.attrs[name]) continue;
      if (edits.length === limit) return false;
      edits.push([left.key, name, value]);
    }
    for (; index < names.length; index++) {
      const name = names[index];
      if (edits.length === limit) return false;
      edits.push([left.key, name, right.attrs[name]]);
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

function sameLiveValue(before, after) {
  return before === after || Boolean(before && after && typeof before === "object" && typeof after === "object" &&
    JSON.stringify(before) === JSON.stringify(after));
}

function templateAttributeChanges(before, after) {
  if (!Array.isArray(before) || !Array.isArray(after) || before.length !== after.length) return;
  const patches = [];
  let remaining = rootAttrLimit;
  for (const [slot, entry] of after.entries()) {
    const prior = before[slot];
    if (prior === entry) continue;
    if (prior[0] !== entry[0] || prior[1] !== entry[1]) return;
    const edits = rootAttrEdits(prior[2], entry[2]);
    if (!edits || (remaining -= edits.length) < 0) return;
    if (edits.length) patches.push([slot, edits]);
  }
  if (!patches.length || JSON.stringify(patches).length < (snapshotDraftLengths.get(after) ?? JSON.stringify(after).length)) return patches;
}

function optionChanges(
  { observation: before, templateDrafts: beforeDrafts, ...beforeOptions },
  { observation: after, templateDrafts: afterDrafts, ...afterOptions },
  observationDelta, templateAttrs,
) {
  if (!sameLiveValue(beforeOptions, afterOptions)) return;
  const changes = {};
  if (beforeDrafts !== afterDrafts) {
    if (templateAttrs) {
      const edits = templateAttributeChanges(beforeDrafts, afterDrafts);
      if (!edits) return;
      if (edits.length) changes.templateAttrs = edits;
    } else if (!sameLiveValue(beforeDrafts, afterDrafts)) return;
  }
  if (before !== after) {
    if (observationDelta && before && after) {
      const edits = {};
      for (const field of new Set([...Object.keys(before), ...Object.keys(after)])) {
        if (sameLiveValue(before[field], after[field])) continue;
        if (!liveObservationFields.includes(field)) return;
        edits[field] = after[field] ?? null;
      }
      if (Object.keys(edits).length) changes.observationDelta = edits;
    } else if (!sameLiveValue(before, after)) return;
  }
  return changes;
}

export function diffLiveScene(previous, scene, rootAttrs = false, observationDelta = false, templateAttrs = false) {
  const changes = {};
  for (const field of sceneFields) {
    const before = liveSceneField(previous, field);
    const after = liveSceneField(scene, field);
    if (before === after) continue;
    if (rootAttrs && field === "root" && before && after) {
      const edits = rootAttrEdits(before, after);
      if (edits && (!edits.length || JSON.stringify(edits).length < liveXmlLength(after))) {
        if (edits.length) changes.rootAttrs = edits;
        continue;
      }
    }
    if ((observationDelta || templateAttrs) && field === "options" && before && after) {
      const edits = optionChanges(before, after, observationDelta, templateAttrs);
      if (edits) {
        Object.assign(changes, edits);
        continue;
      }
    }
    if (sameLiveValue(before, after)) continue;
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
  if (Object.hasOwn(changes, "observationDelta")) {
    const edits = changes.observationDelta;
    if (Object.hasOwn(changes, "options") || !previous.options?.observation ||
        !edits || typeof edits !== "object" || Array.isArray(edits) || !Object.keys(edits).length) return;
    const observation = { ...previous.options.observation };
    for (const [field, value] of Object.entries(edits)) {
      if (!liveObservationFields.includes(field)) return;
      if (value === null) delete observation[field];
      else if (Array.isArray(value)) observation[field] = value;
      else return;
    }
    scene.options = { ...previous.options, observation };
  }
  if (Object.hasOwn(changes, "templateAttrs")) {
    const patches = changes.templateAttrs;
    const before = previous.options?.templateDrafts;
    if (Object.hasOwn(changes, "options") || !Array.isArray(before) ||
        !Array.isArray(patches) || !patches.length || patches.length > rootAttrLimit) return;
    const templateDrafts = before.slice();
    let remaining = rootAttrLimit;
    for (const patch of patches) {
      if (!Array.isArray(patch) || patch.length !== 2) return;
      const [slot, edits] = patch;
      if (!Number.isInteger(slot) || slot < 0 || slot >= before.length || !Array.isArray(edits) ||
          (remaining -= edits.length) < 0) return;
      const entry = before[slot];
      if (!entry || templateDrafts[slot] !== entry) return;
      const root = applyRootAttrs(entry[2], edits);
      if (!root) return;
      templateDrafts[slot] = [entry[0], entry[1], root];
    }
    scene.options = { ...scene.options, templateDrafts };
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

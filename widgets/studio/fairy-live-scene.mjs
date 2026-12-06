const canvasFields = ["root", "options", "selection", "editing"];
export const livePanelNames = ["library", "hierarchy", "inspector", "states", "tabs"];
export const livePanelFields = [...livePanelNames, "scroll", "layout", "popup"];
export const liveSceneFields = [...canvasFields, "panels", ...livePanelFields];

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

export function diffLiveScene(previous, scene) {
  const changes = {};
  for (const field of liveSceneFields) {
    const before = liveSceneField(previous, field);
    const after = liveSceneField(scene, field);
    if (before === after) continue;
    if (before && after && typeof before === "object" && typeof after === "object" &&
        JSON.stringify(before) === JSON.stringify(after)) continue;
    changes[field] = after;
  }
  return changes;
}

export function patchLiveScene(previous, changes) {
  const scene = { ...previous };
  for (const field of canvasFields) if (Object.hasOwn(changes, field)) scene[field] = changes[field];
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

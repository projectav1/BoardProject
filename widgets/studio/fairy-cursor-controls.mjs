const groups = {
  topbar: ["projects", "screen-board", "revision", "settings", "versions", "save", "download"],
  tabs: ["library-toggle", "inspect-toggle", "component-back", "move-tool", "alignment-guides", "undo", "redo", "grid", "fit"],
  tools: ["canvas-mode", "play-mode", "device", "device-prev", "device-next", "branch", "safe-area", "preview-states", "transitions"],
  footer: ["zoom-out", "zoom-level", "zoom-in"],
};

const areas = new Map(Object.entries(groups).flatMap(([area, ids]) => ids.map(id => [id, area])));
export const toolbarCursorSelector = [...areas.keys()].map(id => "#" + id).join(", ");

export function toolbarCursorArea(key) {
  return typeof key === "string" && key.startsWith("control:") ? areas.get(key.slice(8)) : undefined;
}

export function validPanelPopupCursorKey(key) {
  return typeof key === "string" && /^popup:(?:view|edit)-[a-z0-9-]{1,70}:(?:0|[1-9]\d{0,5})$/.test(key);
}

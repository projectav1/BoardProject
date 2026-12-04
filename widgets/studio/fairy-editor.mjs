import {
  controllerKey, numericResizeEdits, previewControllerPage, previewObservation, previewViewport,
  readEditorControllerView, renderPreview, storeEditorControllerView,
} from "./fairy-preview.mjs";
import { createControlPanel, isControlGear } from "./fairy-control.mjs";
import { controllerDependentPaths, controllerPatch, dependentControllerPatch, readController } from "./fairy-controller-data.mjs";
import {
  colorFields, fieldChoices, fieldLabels, initialRangeValues, nativeExtensionDefault, nativeExtensionFields,
  nativeExtensionNumber, numericField, numericLiteral, patchSafeArea, propertyFields, safeAreaChoices, safeAreaData,
  sourceChoices, sourceColor, tupleFields,
} from "./fairy-fields.mjs";
import { alignmentGuides, arrangementEdits, arrangementTargets, measureGrid, movePositions, resizeAnchorDelta, resizeFromHandle, solveCanvasMove } from "./fairy-positions.mjs";
import { buildObjectHierarchy } from "./fairy-hierarchy.mjs";
import { listItemOperations, openListItemsDialog, readListItems, showListItemDraft } from "./fairy-list-items.mjs";
import { isTreeList, treeBranch, treeRows } from "./fairy-tree.mjs";
import { scrollMotionOptions } from "./fairy-scroll.mjs";
import { installMiddlePan } from "./fairy-viewport.mjs";
import { installCanvasNotes } from "./fairy-notes.mjs";
import { installCanvasPresence } from "./fairy-presence.mjs";
import { installFairyLivePanels } from "./fairy-live-panels.mjs";
import { installFairyLiveView } from "./fairy-live-view.mjs";
import { readTransition } from "./fairy-transition.mjs";
import { createTransitionStrip } from "./fairy-transition-strip.mjs";
import { initLanguage, locale, reloadLanguage, t } from "./fairy-i18n.mjs";

const $ = (id) => document.getElementById(id);
const icons = {
  back: '<path d="m14 5-7 7 7 7M7 12h13"/>',
  "chevron-right": '<path d="m9 5 7 7-7 7"/>',
  folder: '<path d="M3 7V5h7l2 2h9v12H3z"/>',
  package: '<path d="m12 3 9 5v8l-9 5-9-5V8zM3 8l9 5 9-5m-9 5v8M7.5 5.5l9 5"/>',
  file: '<path d="M6 3h8l4 4v14H6zM14 3v5h4"/>',
  component: '<path d="m12 3 9 9-9 9-9-9z"/><path d="m12 8 4 4-4 4-4-4z"/>',
  button: '<rect x="3" y="7" width="18" height="10" rx="3"/><path d="M8 12h8"/>',
  text: '<path d="M4 7V4h16v3M12 4v16m-4 0h8"/>',
  cursor: '<path d="m5 3 13 11-6 1 3 5-3 1-3-6-4 4z"/>',
  hand: '<path d="M8 12V7a1.5 1.5 0 0 1 3 0v4-6a1.5 1.5 0 0 1 3 0v6-4a1.5 1.5 0 0 1 3 0v5-2a1.5 1.5 0 0 1 3 0v5a6 6 0 0 1-6 6h-2c-2 0-3.5-1-4.5-2.6l-4-5.5a1.7 1.7 0 0 1 2.6-2.2L8 13"/>',
  "rich-text": '<path d="M5 18 9 5l4 13M6.5 13h5M16 8h4m-2-2v4M16 15h4m-2-2v4"/>',
  "input-text": '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M8 9v6m-2-6h4m-4 6h4m3 0h4"/>',
  shape: '<rect x="4" y="4" width="16" height="16" rx="2"/><circle cx="12" cy="12" r="3"/>',
  loader: '<rect x="3" y="6" width="18" height="14" rx="2"/><path d="M12 3v11m-3-3 3 3 3-3"/>',
  cube: '<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9zm0 9-8-4.5m8 4.5 8-4.5M12 12v9M8 5.25l8 4.5"/>',
  image: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8" cy="10" r="1.5"/><path d="m4 16 5-4 4 3 3-4 4 5"/>',
  list: '<path d="M9 5h11M9 12h11M9 19h11M4 5h.01M4 12h.01M4 19h.01"/>',
  group: '<path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5m4-7h8v8H8z"/>',
  ungroup: '<rect x="4" y="4" width="7" height="7" rx="1"/><rect x="13" y="13" width="7" height="7" rx="1"/><path d="m15 9 4-4M16 5h3v3M9 15l-4 4m0-3v3h3"/>',
  search: '<circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5 5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  download: '<path d="M12 3v12m-4-4 4 4 4-4M5 16v4h14v-4"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="m9 4-.6 2.1-2.1 1.2-2.1-.5L3 9l1.7 1.6v2.8L3 15l1.2 2.2 2.1-.5 2.1 1.2L9 20h6l.6-2.1 2.1-1.2 2.1.5L21 15l-1.7-1.6v-2.8L21 9l-1.2-2.2-2.1.5-2.1-1.2L15 4z"/>',
  history: '<path d="M3 4v5h5M3 9a9 9 0 1 1 1 8m8-10v5l3 2"/>',
  undo: '<path d="M8 5 4 9l4 4M4 9h9a5.5 5.5 0 0 1 0 11"/>',
  redo: '<path d="m16 5 4 4-4 4m4-4h-9a5.5 5.5 0 0 0 0 11"/>',
  grid: '<path d="M6 6h.01M12 6h.01M18 6h.01M6 12h.01M12 12h.01M18 12h.01M6 18h.01M12 18h.01M18 18h.01" stroke-width="2.6"/>',
  fit: '<path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5m4-7h8v8H8z"/>',
  toggle: '<rect x="3" y="7" width="18" height="10" rx="5"/><circle cx="15" cy="12" r="2.5"/>',
  play: '<path d="m8 5 12 7-12 7z"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="1"/>',
  "panel-left": '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M9 5v14"/>',
  "panel-right": '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M15 5v14"/>',
  move: '<path d="M12 3v18M3 12h18M9 6l3-3 3 3m-6 12 3 3 3-3M6 9l-3 3 3 3m12-6 3 3-3 3"/>',
  align: '<path d="M7 3v18M3 16h18"/><rect x="10" y="6" width="8" height="7" rx="1"/>',
  "align-left": '<path d="M4 3v18"/><rect x="7" y="6" width="12" height="4" rx="1"/><rect x="7" y="14" width="8" height="4" rx="1"/>',
  "align-center": '<path d="M12 3v18"/><rect x="5" y="6" width="14" height="4" rx="1"/><rect x="8" y="14" width="8" height="4" rx="1"/>',
  "align-right": '<path d="M20 3v18"/><rect x="5" y="6" width="12" height="4" rx="1"/><rect x="9" y="14" width="8" height="4" rx="1"/>',
  "align-top": '<path d="M3 4h18"/><rect x="6" y="7" width="4" height="12" rx="1"/><rect x="14" y="7" width="4" height="8" rx="1"/>',
  "align-middle": '<path d="M3 12h18"/><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="8" width="4" height="8" rx="1"/>',
  "align-bottom": '<path d="M3 20h18"/><rect x="6" y="5" width="4" height="12" rx="1"/><rect x="14" y="9" width="4" height="8" rx="1"/>',
  "match-width": '<path d="M5 3v18M19 3v18"/><rect x="5" y="5" width="14" height="4" rx="1"/><rect x="5" y="14" width="14" height="5" rx="1"/>',
  "match-height": '<path d="M3 5h18M3 19h18"/><rect x="5" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="5" height="14" rx="1"/>',
  "distribute-rows": '<path d="M4 4h16M4 20h16m-8-13v10m-3-7 3-3 3 3m-6 4 3 3 3-3"/>',
  "distribute-columns": '<path d="M4 4v16m16-16v16M7 12h10m-7-3-3 3 3 3m4-6 3 3-3 3"/>',
  "arrange-grid": '<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><rect x="14" y="14" width="6" height="6" rx="1"/>',
  eye: '<path d="M3 12c5-7 13-7 18 0-5 7-13 7-18 0Z"/><circle cx="12" cy="12" r="2.7"/>',
  hidden: '<path d="M4 4l16 16M3 12c6-8 12-8 18 0a18 18 0 0 1-3 3m-3 2c-4 1-8-1-12-5m6 0a3 3 0 0 1 3-3"/>',
  lock: '<rect x="6" y="10" width="12" height="10" rx="2"/><path d="M8 10V7a4 4 0 1 1 8 0v3"/>',
  unlock: '<rect x="6" y="10" width="12" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 7.6-1.7"/>',
  star: '<path d="m12 3 2.8 5.8 6.4.9-4.6 4.5 1.1 6.4-5.7-3-5.7 3 1.1-6.4-4.6-4.5 6.4-.9z"/>',
  up: '<path d="m6 15 6-6 6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  delete: '<path d="M4 6h16M9 6V3h6v3M7 6l1 14h8l1-14m-7 4v6m4-6v6"/>',
};

function element(tag, className, label) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (label !== undefined) node.textContent = label;
  return node;
}

function icon(name) {
  const node = element("span");
  node.setAttribute("aria-hidden", "true");
  node.innerHTML = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">' + (icons[name] || icons.file) + "</svg>";
  return node;
}

function button(label, action, iconName, kind = "secondary") {
  const node = element("button", kind === "icon" ? "icon-button" : "button " + kind);
  node.type = "button";
  if (iconName) node.append(icon(iconName));
  if (kind === "icon") {
    node.setAttribute("aria-label", label);
    node.title = label;
  } else node.append(document.createTextNode(label));
  node.addEventListener("click", action);
  return node;
}

const types = {
  frame: "Component", component: "Component", image: "Image", movieclip: "MovieClip", jta: "MovieClip", graph: "Graph",
  text: "Text", richtext: "RichText", inputtext: "InputText", loader: "Loader", loader3d: "Loader3D", loader3D: "Loader3D",
  list: "GList", tree: "GTree", group: "Group", controller: "Controller", relation: "Relation", transition: "Transition",
  displayList: "Display List", item: "Item", action: "Action", customProperty: "Custom Property", property: "Property",
  Button: "Button", Label: "Label", Slider: "Slider", ScrollBar: "ScrollBar", ProgressBar: "ProgressBar", ComboBox: "ComboBox",
};
const typeIcons = { Button: "button", Component: "component", Image: "image", MovieClip: "play", Loader: "image", Loader3D: "cube", Text: "text", RichText: "text", InputText: "text", GList: "list", GTree: "list", Group: "group", Controller: "toggle", Transition: "play" };
const paintReference = new Set(["icon", "selectedIcon", "url", "defaultItem", "dropdown", "font", "sound"]);
const typeLabels = {
  Component: t("Bileşen", "Component"), Image: t("Görsel", "Image"), MovieClip: t("Animasyon klibi", "Movie Clip"), Graph: t("Şekil", "Graph"),
  Text: t("Metin", "Text"), RichText: t("Zengin metin", "Rich Text"), InputText: t("Metin girişi", "Text Input"),
  Loader: t("Yükleyici", "Loader"), Loader3D: t("3B yükleyici", "3D Loader"), Group: t("Grup", "Group"),
  Relation: t("İlişki", "Relation"), Transition: t("Geçiş", "Transition"), "Display List": t("Görünüm listesi", "Display List"),
  Item: t("Öğe", "Item"), Action: t("Eylem", "Action"), "Custom Property": t("Özel özellik", "Custom Property"), Property: t("Özellik", "Property"),
  Button: t("Düğme", "Button"), Label: t("Etiket", "Label"), Slider: t("Sürgü", "Slider"), ScrollBar: t("Kaydırma çubuğu", "Scroll Bar"),
  ProgressBar: t("İlerleme çubuğu", "Progress Bar"), ComboBox: t("Açılır kutu", "Combo Box"), Font: t("Yazı tipi", "Font"), Sound: t("Ses", "Sound"),
  GTree: t("Ağaç listesi", "Tree list"), GTreeItem: t("Ağaç düğümü", "Tree node"),
};
const displayType = (type) => Object.hasOwn(typeLabels, type) ? typeLabels[type] : type;
const zoomPercent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 });

let workspace;
let catalog;
let current;
let historicalRevision = null;
let editorObjects = {};
let objectViews = new Map();
let activeKey = "0";
let selectedKeys = new Set([activeKey]);
let nativePublish = false;
let nativeLua = false;
let componentCache = new Map();
let draft = new Map();
let inserts = new Map();
let timeline;
let safeArea = { mode: "device", orientation: "", insets: [0, 0, 0, 0], show: true };
let testValues = {};
let pages = new Map();
let collapsed = new Set();
let undo = [], redo = [];
let draftUndo = [], draftRedo = [];
let numberEdit, numberCommit, numberFrame = 0, numberPreviewPending = false;
const invalidNumber = Symbol("invalid inspector number");
let busy = false, opening = false, previewFit = true, validation = false;
let retrySave = null;
let renderId = 0, openId = 0, zoom = 1, dimensions = [0, 0], diagnostics = [];
let editorOverflow = [0, 0, 0, 0];
let fieldSequence = 0, stripMode = "";
let statesSignature;
let controllerPreviewOwner, controllerPreviewTimer = 0;
let controllerChangeOwner, controllerChanges = [];
let controllerView = {};
let moveTool = true, canvasTool = "select", drag = null, previewResult;
let placementTool, placementPath, spacePan = false;
let parentComponents = [];
const openComponents = new Map();
const unsavedChanges = t("Kaydedilmemiş değişiklik", "Unsaved changes");
const previewInteractions = new Map();
const privatePlayFields = new Set();
let playSession = null;
const languageResumeKey = "atolye.fairy.languageResume";
let languageSwitching = false;
let playbackFrame = 0;
let previewRendering = false;
const playGestures = new Map();
const playGestureBlocksFrames = () => [...playGestures.values()].some(Boolean);
const livePlayPresses = new Map();
let nextLivePointer = 0x40000000;
const libraryKinds = { flat: "component", tree: "all" };
let libraryPane = "library", objectPane = "hierarchy";
let favoritesKey, favorites = new Set();
const expandedLibrary = new Set();
let revealedLibraryPath;
const isCanvasEdit = () => $("canvas-mode").value === "edit";
const transitionStrip = createTransitionStrip({
  element, options, button,
  setSample: (sample) => { timeline = sample; },
  draw: () => drawPreview({ motionFrame: true }),
});
const handToolActive = () => (canvasTool === "hand" || spacePan) && Boolean(current) && !busy && !opening && !playSession;
const canvasPan = installMiddlePan($("canvas-viewport"), () => $("scene").querySelector(":scope > svg"), () => {
  previewFit = false;
  canvasNotes.position();
  canvasPresence.position();
}, { leftDrag: handToolActive });
const canvasNotes = installCanvasNotes({
  viewport: $("canvas-viewport"), scene: $("scene"), request: api, showDialog: dialog, onLayout: applyZoom,
  context: () => current && workspace ? {
    key: workspace.id + "/" + current.path, url: apiPath("/notes", { path: current.path, rev: current.revision }),
    visible: isCanvasEdit(), readOnly: !editable(),
  } : null,
});
const canvasPresence = installCanvasPresence({
  viewport: $("canvas-viewport"), scene: $("scene"), request: api,
  context: () => workspace && historicalRevision === null && !$("workspace").hidden
    ? apiPath("/presence", { path: current?.path, rev: current?.revision ?? workspace.revision }) : null,
  followedCanvas: () => canvasLiveView.followedCanvas(),
  onRevision: (revision) => void refreshTeamRevision(revision),
  onLive: (activity) => canvasLiveView.update(activity),
  onInteraction: queueLiveInteraction,
});
const livePanels = installFairyLivePanels({
  document, canEdit: () => editable(),
  onPublish: queueLiveCanvas,
  onInteract: (action) => canvasLiveView.interact(action),
  onLayout: () => { updatePanelToggles(); canvasPresence.position(); },
});
const canvasLiveView = installFairyLiveView({
  viewport: $("canvas-viewport"), roster: $("active-people"),
  context: () => workspace && current && historicalRevision === null ? {
    workspaceId: workspace.id, path: current.path, revision: current.revision,
  } : null,
  watch: (id) => { canvasPresence.watchLive(id); queueLiveCanvas(); },
  panels: livePanels,
  sendInteraction: (id, action) => canvasPresence.interact(id, action),
  render: renderLiveCanvas,
  move: paintLiveGesture,
  onCanvasChange: () => canvasPresence.position(),
});
const actors = new URLSearchParams(location.search);
const actor = actors.get("user");
const role = actors.get("role");

function apiPath(part = "", query = {}) {
  const params = new URLSearchParams(Object.entries(query).filter(([, value]) => value !== undefined));
  return "/api/workspaces/" + encodeURIComponent(workspace.id) + part + (params.size ? "?" + params : "");
}

async function api(url, options = {}) {
  const headers = new Headers(options.headers);
  headers.set("Accept-Language", locale);
  if (actor) headers.set("X-Atolye-User", encodeURIComponent(actor));
  if (role === "viewer") headers.set("X-Atolye-Role", role);
  if (typeof options.body === "string") headers.set("Content-Type", "application/json");
  const response = await fetch(url, { cache: "no-store", ...options, headers });
  if (!response.ok) {
    const details = await response.json().catch(() => ({}));
    throw Object.assign(new Error(details.message || details.error || t(`İşlem başarısız (${response.status}).`, `Request failed (${response.status}).`)), { status: response.status, details });
  }
  return response;
}

async function json(url, body, method = "POST") {
  const response = await api(url, body === undefined ? {} : { method, body: JSON.stringify(body) });
  return response.json();
}

function status(message = "", error = false) {
  $("status").textContent = message;
  $("status").toggleAttribute("data-error", error);
}

function paintPlay() {
  const button = $("play-mode");
  const running = Boolean(playSession);
  button.setAttribute("aria-pressed", running);
  button.firstElementChild.replaceChildren(icon(running ? "stop" : "play").firstElementChild);
  $("play-mode-label").textContent = running ? t("Durdur", "Stop") : t("Oynat", "Play");
  $("canvas-viewport").classList.toggle("is-playing", running);
  $("canvas-viewport").removeAttribute("data-keyboard-focus");
  if (running) {
    const range = document.getSelection();
    if (range?.anchorNode && $("scene").contains(range.anchorNode)) range.removeAllRanges();
  }
}

function previewSound(session, { url, volume, name }) {
  if (session !== playSession || session.sounds.size >= 32) return;
  const player = new Audio(url);
  player.volume = Math.min(1, Math.max(0, volume));
  session.sounds.add(player);
  player.addEventListener("ended", () => session.sounds.delete(player), { once: true });
  player.play().catch(() => {
    if (session.sounds.delete(player) && session === playSession) {
      status(t("Ses oynatılamadı: ", "Could not play sound: ") + name, true);
    }
  });
}

function stopPreviewSounds() {
  const voices = [...playSession.sounds];
  playSession.sounds.clear();
  for (const player of voices) {
    player.pause();
    player.removeAttribute("src");
    player.load();
  }
}

function stopPlay() {
  if (!playSession) return;
  cancelAnimationFrame(playbackFrame);
  playbackFrame = 0;
  playGestures.clear();
  stopPreviewSounds();
  $("canvas-mode").value = playSession.mode;
  pages = playSession.pages;
  controllerChanges = [];
  playSession = null;
  for (const origin of livePlayPresses.keys()) releaseLivePlayPress(origin, true);
  previewInteractions.clear();
  privatePlayFields.clear();
  paintPlay();
}

function setBusy(on) {
  busy = on;
  for (const id of ["settings", "versions", "download"]) $(id).disabled = on;
  updateActions();
}

const hasDraft = () => draft.size > 0 || inserts.size > 0;
const tabHasDraft = (view) => Boolean(view && (view.draft.size || view.inserts.size));
const hasOpenDrafts = () => hasDraft() || numberEdit?.hasValue() || [...openComponents.values()].some(tabHasDraft);
const editable = () => role !== "viewer" && historicalRevision === null;
function updateCanvasTools() {
  const rail = $("canvas-rail");
  const unavailable = !current || busy || opening;
  const hand = handToolActive();
  const editing = editable() && isCanvasEdit();
  const selection = editing && !unavailable ? canvasSelection(current.root) : [];
  const drawable = new Set(previewResult?.elements.map(({ key }) => key));
  const count = selection.filter(({ key }) => drawable.has(key)).length;
  rail.hidden = !current || Boolean(playSession);
  $("canvas-create-tools").hidden = !editing;
  $("canvas-arrange-tools").hidden = !editing;
  if (!editing || current?.path !== placementPath) placementTool = undefined;
  for (const control of rail.querySelectorAll("button")) {
    const { canvasTool: tool, createTool, arrangeTool, groupTool } = control.dataset;
    const minimum = arrangeTool === "rows" || arrangeTool === "columns" ? 3 : arrangeTool === "grid" ? 2 : 1;
    control.disabled = unavailable || Boolean(arrangeTool && count < minimum) || groupTool === "group" && count < 2 ||
      groupTool === "ungroup" && !canvasGroupsToUngroup(current.root, selection).size;
    if (tool) control.setAttribute("aria-pressed", String(tool === "hand" ? hand : !hand && !placementTool));
    if (createTool) control.setAttribute("aria-pressed", String(createTool === placementTool));
  }
  const select = rail.querySelector('[data-canvas-tool="select"]');
  select.title = isCanvasEdit() ? t("Seçim", "Select") : t("İşaretçi", "Pointer");
  select.setAttribute("aria-label", select.title);
  $("canvas-viewport").classList.toggle("has-hand-tool", hand);
  $("canvas-viewport").classList.toggle("is-placing", Boolean(placementTool && !hand));
  if (!hand) canvasPan.cancel({ handOnly: true });
  paintResizeHandles();
}

function updateActions() {
  $("language").disabled = busy || opening || languageSwitching;
  $("save").disabled = busy || opening || !editable() || !hasDraft() && !numberEdit?.hasValue();
  $("undo").disabled = busy || opening || !current || !editable() || !draftUndo.length && (hasDraft() || !undo.length);
  $("redo").disabled = busy || opening || !current || !editable() || !draftRedo.length && (hasDraft() || !redo.length);
  $("new-component").disabled = busy || opening || !editable();
  $("add-node").disabled = !current || busy || opening || !editable() || !isCanvasEdit();
  $("play-mode").disabled = !current || busy || opening;
  $("move-tool").disabled = !current || busy || opening || !editable() || !isCanvasEdit();
  $("alignment-guides").disabled = $("move-tool").disabled;
  $("canvas-viewport").classList.toggle("is-moving", !busy && !opening && canvasTool === "select" && moveTool && editable() && isCanvasEdit());
  updateCanvasTools();
  $("component-back").disabled = busy || opening;
  $("revision").disabled = busy || historicalRevision === null;
  if (workspace) $("revision").textContent = historicalRevision === null ? "R" + workspace.revision : "R" + historicalRevision + t(" · Geçmiş", " · History");
  paintComponentTabs();
}

function dialog(title, contents, controllerPanel = false) {
  $("dialog").classList.toggle("controller-dialog", controllerPanel);
  $("dialog-title").textContent = title;
  $("dialog-body").replaceChildren(...contents);
  if (!$("dialog").open) $("dialog").showModal();
}

function options(values, value, name) {
  const node = element("select");
  if (name) node.setAttribute("aria-label", name);
  for (const [key, label] of values) {
    const item = element("option", "", label);
    item.value = key;
    node.append(item);
  }
  node.value = value ?? "";
  return node;
}

function nativeUrl(resource) {
  return resource ? "ui://" + resource.packageId + resource.id : "";
}

function resourceFromUrl(value, branch = $("branch").value) {
  if (!value?.startsWith?.("ui://")) return null;
  const address = value.slice(5);
  const matches = catalog.resources.filter((resource) => resource.packageId + resource.id === address ||
    resource.packageName + "/" + resource.name === address || resource.packageName + "/" + resource.name.replace(/\.[^.]+$/, "") === address);
  return matches.find((item) => item.branch === branch) || matches.find((item) => !item.branch) || null;
}

function currentResource() {
  return catalog?.resources.find((item) => item.path === current?.path) || null;
}

function componentName(path, resource = catalog?.resources.find((item) => item.path === path)) {
  return (resource?.name || path.split("/").at(-1)).replace(/\.xml$/i, "");
}

function referencedComponent(node) {
  const owner = currentResource();
  const id = node?.attrs?.src;
  if (!id || !owner) return null;
  const pkg = node.attrs.pkg || owner.packageId;
  return resourceFromUrl("ui://" + pkg + id, $("branch").value || owner.branch);
}

function typeOf(node) {
  if (node.tag === "text" && node.attrs.input === "true") return "InputText";
  if (isTreeList(node)) return "GTree";
  if (node.tag !== "component") return Object.hasOwn(types, node.tag) ? types[node.tag] : node.tag;
  return node.attrs.extention || node.attrs.extension || referencedComponent(node)?.extension || "Component";
}

function titleOf(node) {
  if (node.key === "0") return currentResource()?.name?.replace(/\.xml$/i, "") || t("Bileşen", "Component");
  if (node.tag === "item") {
    const parent = current?.root.children.find((entry) => entry.tag === "transition" && node.key.startsWith(entry.key + ":"));
    if (parent) {
      const caption = fieldChoices(node, "type", { parent })?.find(([value]) => value === node.attrs.type)?.[1];
      return (node.attrs.label || caption || node.attrs.type || t("Geçiş öğesi", "Transition item")) +
        t(" · Kare ", " · Frame ") + (node.attrs.time ?? "0");
    }
  }
  return node.attrs.name || (node.tag === "relation" ? node.attrs.sidePair : "") ||
    (node.tag === "item" ? node.attrs.title : "") || node.attrs.id || displayType(Object.hasOwn(types, node.tag) ? types[node.tag] : node.tag);
}

const child = (node, name) => node?.children.find((entry) => entry.tag === name);
function findNode(root, key) {
  if (root?.key === key) return root;
  for (const entry of root?.children || []) {
    if (!key.startsWith(entry.key + ":") && key !== entry.key) continue;
    const found = findNode(entry, key);
    if (found) return found;
  }
  return null;
}

const controllerEdits = (state = draft) => [...state.values()].filter((operation) => operation.type === "controller").map(({ edit }) => edit);
const removalEdits = (state = draft) => [...state.values()].filter(({ type }) => type === "remove");
const listItemDrafts = (state = draft) => [...state.values()].filter(({ type }) => type === "listItems");
const listDraftKey = (key) => "list-items:" + key;

function rootWithFields(adapters = true, temporary = []) {
  const root = structuredClone(current.root);
  for (const { key, rows } of listItemDrafts()) {
    const list = findNode(root, key);
    if (list) showListItemDraft(list, rows);
  }
  for (const { type, key, attribute, value } of draft.values()) {
    if (type !== "set") continue;
    const node = findNode(root, key);
    if (!node) continue;
    if (value === null) delete node.attrs[attribute];
    else node.attrs[attribute] = value;
  }
  if (adapters) for (const { key, tag, attrs } of inserts.values()) {
    const node = findNode(root, key);
    if (node && Object.keys(attrs).length) node.children.push({ key: key + ":draft", tag, attrs: { ...attrs }, children: [] });
  }
  for (const { key, attribute, value, adapter } of temporary) {
    const node = findNode(root, key);
    if (!node) continue;
    let target = node;
    if (adapter) {
      target = node.children.find(({ tag }) => tag === adapter);
      if (!target && value !== null) {
        target = { key: key + ":draft", tag: adapter, attrs: {}, children: [] };
        node.children.push(target);
      }
      if (!target) continue;
    }
    if (value === null) delete target.attrs[attribute];
    else target.attrs[attribute] = value;
    if (adapter && target.key.endsWith(":draft") && !Object.keys(target.attrs).length) {
      node.children = node.children.filter((entry) => entry !== target);
    }
  }
  const removed = new Set(removalEdits().map(({ key }) => key));
  if (removed.size) {
    function prune(node) {
      node.children = node.children.filter(({ key }) => !removed.has(key));
      node.children.forEach(prune);
    }
    prune(root);
  }
  return root;
}

function effectiveRoot(withNumbers = false, transient = []) {
  const temporary = withNumbers && !playSession && numberEdit?.owner === current ? numberEdit.operations : transient;
  const root = rootWithFields(true, temporary);
  const edits = controllerEdits();
  return edits.length ? controllerPatch(root, edits).root : root;
}

function prepareSet(key, attribute, value, adapter, update = true) {
  if (!current || busy || opening || !editable() || !isCanvasEdit()) return false;
  if (!adapter) for (const change of listItemDrafts()) {
    const lookup = (rows) => rows.flatMap((row) => [row, ...row.properties]).find((row) => row.key === key);
    const entry = lookup(change.rows);
    if (!entry) continue;
    if ((entry.attrs[attribute] ?? null) === value) return false;
    const before = update ? draftState() : null;
    const rows = structuredClone(change.rows);
    const { attrs } = lookup(rows);
    if (value === null) delete attrs[attribute]; else attrs[attribute] = value;
    const original = findNode(current.root, change.key);
    if (listItemOperations(original, rows, xmlTag).length) draft.set(listDraftKey(change.key), { ...change, rows });
    else draft.delete(listDraftKey(change.key));
    if (before) recordDraft(before);
    return true;
  }
  const source = findNode(current.root, key);
  if (!source) return false;
  const before = update ? draftState() : null;
  if (adapter) {
    const id = key + ":" + adapter;
    const attrs = { ...inserts.get(id)?.attrs };
    if ((attrs[attribute] ?? null) === value) return false;
    if (value === null) delete attrs[attribute];
    else attrs[attribute] = value;
    if (Object.keys(attrs).length) inserts.set(id, { key, tag: adapter, attrs });
    else inserts.delete(id);
  } else {
    const id = key + ":" + attribute;
    const beforeValue = draft.has(id) ? draft.get(id).value : source.attrs[attribute] ?? null;
    if (beforeValue === value) return false;
    if ((source.attrs[attribute] ?? null) === value) draft.delete(id);
    else draft.set(id, { type: "set", key, attribute, value });
  }
  if (before) recordDraft(before);
  return true;
}

function draftState() {
  return { draft: new Map(draft), inserts: new Map(inserts) };
}

function recordDraft(before, view) {
  draftUndo.push(before);
  draftRedo = [];
  return updateDraft(view);
}

function clearDraft() {
  finishNumberEdit(false, false);
  draft = new Map();
  inserts = new Map();
  draftUndo = [];
  draftRedo = [];
}

function queueNumberPreview() {
  numberPreviewPending = true;
  if (numberFrame || previewRendering || !current || playSession) return;
  numberFrame = requestAnimationFrame(() => {
    numberFrame = 0;
    if (!previewRendering && numberPreviewPending && !playSession) void drawPreview({ numberFrame: true });
  });
}

function finishNumberEdit(commit, redraw = true) {
  const edit = numberEdit;
  if (!edit) return commit && numberCommit;
  numberEdit = undefined;
  const result = edit.finish(commit, redraw);
  if (!result?.then) return result;
  const pending = result.finally(() => { if (numberCommit === pending) numberCommit = undefined; });
  numberCommit = pending;
  return pending;
}

function updateDraft(view) {
  updateActions();
  status();
  return drawPreview(view);
}

function escapeXml(value) {
  return String(value).replace(/[&<>"\t\r\n]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "\t": "&#9;", "\r": "&#13;", "\n": "&#10;" })[char]);
}

function xmlTag(tag, attrs = {}, content = "") {
  const pairs = Object.entries(attrs).map(([key, value]) => " " + key + '="' + escapeXml(value) + '"').join("");
  return content ? "<" + tag + pairs + ">" + content + "</" + tag + ">" : "<" + tag + pairs + "/>";
}

function pendingControllerPlan() {
  const edits = controllerEdits();
  return edits.length ? controllerPatch(rootWithFields(false), edits) : { operations: [], issues: [], referenceChanges: [] };
}

function pendingOperations(plan = pendingControllerPlan()) {
  const fields = [...draft.values()].filter(({ type }) => type === "set");
  const error = plan.issues.find(({ severity }) => severity === "error");
  if (error) throw new Error(controllerIssueLabel(error));
  const removals = removalEdits();
  const lists = listItemDrafts();
  const projected = lists.length ? plan.root ?? rootWithFields(false) : null;
  const covered = new Set();
  const listEdits = lists.flatMap(({ key }) => {
    const source = findNode(current.root, key);
    const preview = findNode(projected, key);
    if (!preview) return [];
    const wanted = readListItems(preview);
    for (const row of [...readListItems(source), ...wanted]) {
      covered.add(row.key);
      for (const property of row.properties) covered.add(property.key);
    }
    return listItemOperations(source, wanted, xmlTag);
  });
  const planned = [...plan.operations.filter(({ type, key }) => type !== "set" || !covered.has(key)),
    ...removals.filter(({ key }) => findNode(current.root, key)), ...listEdits];
  const removed = new Set(planned.filter(({ type }) => type === "remove").map(({ key }) => key));
  const removedKeys = [...removed];
  const hasDeletedParent = (key) => removedKeys.some((parent) => key.startsWith(parent + ":"));
  const retained = (key) => !removed.has(key) && !hasDeletedParent(key);
  const seen = new Set();
  const operations = planned.filter(({ type, key }) => {
    if (type !== "remove") return retained(key);
    if (seen.has(key) || hasDeletedParent(key)) return false;
    seen.add(key);
    return true;
  });
  const replaced = new Set(operations.filter(({ type }) => type === "set").map(({ key, attribute }) => key + "|" + attribute));
  const rendered = operations.length && inserts.size ? effectiveRoot() : null;
  const additions = [...inserts.values()].filter(({ key }) => retained(key)).map(({ key, tag, attrs }) => {
    const adapter = rendered && findNode(rendered, key)?.children.find((node) => node.key === key + ":draft" && node.tag === tag);
    return { type: "insert", key, xml: xmlTag(tag, adapter?.attrs ?? attrs) };
  });
  return [...fields.filter(({ key, attribute }) => retained(key) && !covered.has(key) && !replaced.has(key + "|" + attribute)),
    ...operations, ...additions];
}

function assetUrl(path, revision = current?.revision ?? workspace.revision) {
  return apiPath("/file", { path, rev: revision });
}

async function loadComponent(path, rev = workspace.revision) {
  const cacheKey = rev + ":" + path;
  if (!componentCache.has(cacheKey)) {
    const reading = json(apiPath("/component", { path, rev })).catch((error) => {
      componentCache.delete(cacheKey);
      throw error;
    });
    componentCache.set(cacheKey, reading);
  }
  return componentCache.get(cacheKey);
}

function fitCanvas() {
  const viewport = $("canvas-viewport");
  const art = $("scene").querySelector(":scope > svg");
  const [width, height] = dimensions;
  if (!art || width <= 0 || height <= 0 || !viewport.clientWidth || !viewport.clientHeight) return;
  const fitted = Math.min(1.25, Math.max(1, viewport.clientWidth - 55) / width,
    Math.max(1, viewport.clientHeight - 55) / height);
  zoom = isCanvasEdit() ? fitted : Math.max(.05, fitted);
  previewFit = true;
  canvasPan.reset();
  applyZoom();
  const frame = art.getBoundingClientRect();
  const view = viewport.getBoundingClientRect();
  viewport.scrollTo(
    viewport.scrollLeft + frame.left - view.left - viewport.clientLeft + (frame.width - viewport.clientWidth) / 2,
    viewport.scrollTop + frame.top - view.top - viewport.clientTop + (frame.height - viewport.clientHeight) / 2,
  );
}

function applyZoom() {
  const scene = $("scene");
  const svg = scene.querySelector(":scope > svg");
  const [width, height] = dimensions.map((axis) => Math.round(axis * zoom));
  const noteInsets = canvasNotes.insets(dimensions);
  if (svg && (svg.hasAttribute("data-editor-overflow") || noteInsets.some(Boolean))) {
    const viewport = $("canvas-viewport");
    // Leave enough room to center the frame even when artwork overflows on only one side.
    const margin = [(viewport.clientHeight - height) / 2, (viewport.clientWidth - width) / 2];
    scene.style.padding = editorOverflow.map((amount, side) =>
      Math.max(margin[side % 2], 26 + Math.ceil(Math.max(amount, noteInsets[side]) * zoom)) + "px").join(" ");
  } else scene.style.padding = "";
  if (svg && dimensions[0] > 0 && dimensions[1] > 0) {
    svg.style.width = width + "px";
    svg.style.height = height + "px";
    svg.toggleAttribute("data-compact-notches", zoom < .25);
    for (const notch of svg.querySelectorAll(".fairy-type-notch")) {
      notch.firstElementChild.setAttribute("transform", "scale(" + (1 / zoom) + ")");
      notch.toggleAttribute("data-inside", Number(notch.dataset.notchTop) * zoom < 19);
    }
  }
  canvasPan.apply();
  canvasNotes.paint();
  canvasPresence.refresh();
  canvasLiveView.refresh();
  paintResizeHandles();
  const control = $("zoom-level");
  const computed = control.options[control.options.length - 1];
  computed.textContent = zoomPercent.format(zoom);
  computed.hidden = !previewFit && Array.from(control.options).some((option) => Number(option.value) === zoom);
  control.value = computed.hidden ? String(zoom).replace(/^0\./, ".") : "current";
}

function zoomCanvas(next, clientX, clientY) {
  if (!Number.isFinite(next) || !current) return;
  const viewport = $("canvas-viewport");
  const svg = $("scene").querySelector(":scope > svg");
  const view = viewport.getBoundingClientRect();
  const anchorX = clientX ?? view.left + view.width / 2;
  const anchorY = clientY ?? view.top + view.height / 2;
  const bounds = svg?.getBoundingClientRect();
  previewFit = false;
  zoom = Math.min(8, Math.max(.05, next));
  applyZoom();
  if (!bounds?.width || !bounds?.height) return;
  const resized = svg.getBoundingClientRect();
  viewport.scrollLeft += resized.left + (anchorX - bounds.left) * resized.width / bounds.width - anchorX;
  viewport.scrollTop += resized.top + (anchorY - bounds.top) * resized.height / bounds.height - anchorY;
}

function queuePlaybackFrame() {
  const session = playSession;
  if (!session || playbackFrame || previewRendering || controllerPreviewOwner === current || playGestureBlocksFrames() ||
      !previewResult?.animating && !session.events.length) return;
  playbackFrame = requestAnimationFrame(() => {
    playbackFrame = 0;
    if (session === playSession && controllerPreviewOwner !== current && !playGestureBlocksFrames()) drawPreview({ motionFrame: true });
  });
}

function selectControllerPage(name, id) {
  if (controllerChangeOwner !== current) {
    controllerChangeOwner = current;
    controllerChanges = [];
  }
  const selection = { type: "page", value: id };
  const overrides = new Map(pages);
  overrides.delete(name);
  overrides.set(name, selection);
  pages = overrides;
  controllerChanges.push([name, selection]);
}

function queueControllerPreview(delay = 48) {
  if (!current || controllerPreviewOwner !== current || controllerPreviewTimer || previewRendering) return;
  // Keep rapid selections in one redraw while the canvas stays responsive to input.
  controllerPreviewTimer = setTimeout(() => {
    controllerPreviewTimer = 0;
    if (current === controllerPreviewOwner && !previewRendering) void drawPreview();
  }, delay);
}

function canvasLayoutOptions(component, editing) {
  const device = $("device").value || undefined;
  const orientation = device && safeArea.orientation || undefined;
  let area = safeArea.mode === "off" ? false : undefined;
  if (safeArea.mode === "manual") {
    const source = (component.root.attrs.size || "800,600").split(",").map(Number);
    const { physicalSize: [width, height] } = previewViewport(source, catalog.settings?.Adaptation, catalog.deviceProfiles, { device, orientation });
    const [left, top, right, bottom] = safeArea.insets;
    const x = Math.min(left, width - 1);
    const y = Math.min(top, height - 1);
    area = { x, y, width: Math.max(1, width - x - right), height: Math.max(1, height - y - bottom) };
  }
  return {
    pages, controllerView, device, orientation, safeArea: area, showSafeArea: safeArea.show,
    branch: $("branch").value || currentResource()?.branch || "",
    transition: timeline, sampleValues: testValues,
    hiddenIds: editing ? new Set(Object.keys(editorObjects).filter((id) => editorObjects[id]?.hidden)) : undefined,
    objectVisibility: objectViews, interactions: previewInteractions,
  };
}

const liveCatalogs = new Map();
const liveLayerMoves = new WeakMap();
let lastLivePaint, liveScene, liveSceneJSON, liveGesture, pendingLiveFrame;

function liveXml({ tag, key, attrs, children }) {
  return { tag, key, attrs, children: children.map(liveXml) };
}

function hasLiveChanges() {
  const branch = $("branch").value;
  return hasDraft() || Boolean(numberEdit?.hasValue() || liveGesture || pages.size || playSession || timeline ||
    $("device").value || branch && branch !== currentResource()?.branch ||
    safeArea.mode !== "device" || !safeArea.show || objectViews.size || Object.keys(testValues).length);
}

function shareCanvas() {
  if (!lastLivePaint || lastLivePaint.owner !== current || !workspace || !editable() || $("workspace").hidden) return;
  if (canvasLiveView.followedCanvas()) {
    canvasPresence.publishLive(null);
    return;
  }
  const { root, layout, editing, playing } = lastLivePaint;
  const { device, orientation, safeArea, showSafeArea, branch, transition, sampleValues, hiddenIds, objectVisibility } = layout;
  const scene = {
    root, editing, selection: [...$("scene").querySelectorAll("[data-fairy-selected]")].map(({ dataset }) => dataset.fairyKey),
    panels: livePanels.snapshot(),
    options: { device, orientation, safeArea, showSafeArea, branch, transition, sampleValues, playing,
      pages: [...layout.pages], hiddenIds: [...hiddenIds ?? []], objectVisibility: [...objectVisibility],
      observation: previewObservation($("scene")),
      interactions: playing ? [...previewInteractions].filter(([key]) => !privatePlayFields.has(key)) : [],
    },
  };
  const serialized = JSON.stringify(scene);
  if (serialized !== liveSceneJSON) { liveScene = JSON.parse(serialized); liveSceneJSON = serialized; }
  canvasPresence.publishLive(liveScene, hasLiveChanges());
  if (liveGesture) canvasPresence.publishGesture(liveGesture);
}

function queueLiveCanvas() {
  if (!pendingLiveFrame) pendingLiveFrame = requestAnimationFrame(() => {
    pendingLiveFrame = 0;
    shareCanvas();
  });
}

function shareGesture(gesture) {
  const wasMoving = Boolean(liveGesture);
  liveGesture = gesture;
  if (!lastLivePaint || lastLivePaint.owner !== current || !editable()) return;
  if (wasMoving !== Boolean(gesture)) shareCanvas();
  canvasPresence.publishGesture(gesture);
}

const receivedInteractions = [];
let interactionFrame = 0;

function queueLiveInteraction(action) {
  if (receivedInteractions.length >= 24) return;
  receivedInteractions.push({ action, session: playSession, until: performance.now() + 1800 });
  if (!interactionFrame) interactionFrame = requestAnimationFrame(deliverLiveInteraction);
}

function livePlayTarget(key) {
  const target = $("scene").querySelector(`[data-fairy-play-key="${CSS.escape(key)}"]`);
  if (target?.matches('[role="button"], [role="option"], [role="treeitem"]') &&
      target.getAttribute("aria-disabled") !== "true" && target.getClientRects().length) return target;
}

function releaseLivePlayPress(origin, cancel = false) {
  const press = livePlayPresses.get(origin);
  if (!press) return;
  clearTimeout(press.timeout);
  livePlayPresses.delete(origin);
  // The control may have been redrawn while the pointer was held.
  window.dispatchEvent(new PointerEvent(cancel ? "pointercancel" : "pointerup", { pointerId: press.pointerId }));
}

function applyLivePlay(action) {
  const { kind, key, origin } = action;
  const target = livePlayTarget(key);
  const template = target?.getAttribute("data-fairy-button-template");
  const press = livePlayPresses.get(origin);
  if (kind === "play-press") {
    if (press?.key === key && target && (press.target === target || template && press.template === template)) {
      clearTimeout(press.timeout);
      press.timeout = setTimeout(() => releaseLivePlayPress(origin, true), 3000);
      return;
    }
    releaseLivePlayPress(origin, true);
    if (!target) return;
    const pointerId = nextLivePointer++;
    const timeout = setTimeout(() => releaseLivePlayPress(origin, true), 3000);
    livePlayPresses.set(origin, { key, target, template, pointerId, timeout });
    target.dispatchEvent(new PointerEvent("pointerdown", {
      pointerId, pointerType: "mouse", button: 0, buttons: 1, isPrimary: true, bubbles: true, cancelable: true,
    }));
    return;
  }
  if (kind === "play-release") {
    if (press && press.key !== key) return;
    const click = action.value === "click" && (!press || press.template === template);
    releaseLivePlayPress(origin, !click);
    if (!click) return;
  }
  target?.dispatchEvent(new MouseEvent("click", { button: 0, bubbles: true, cancelable: true }));
}

function deliverLiveInteraction() {
  interactionFrame = 0;
  const { action, session, until } = receivedInteractions[0];
  if (until < performance.now() || !editable() || action.path !== current?.path ||
      action.revision !== current?.revision || canvasLiveView.followedCanvas()) receivedInteractions.shift();
  else if (!busy && !opening && !previewRendering && !drag && !numberEdit && !numberCommit &&
      !document.querySelector("dialog[open]")) {
    receivedInteractions.shift();
    if (["play", "play-press", "play-release"].includes(action.kind)) {
      if (session && session === playSession) applyLivePlay(action);
    } else if (action.kind === "select-node" && isCanvasEdit()) {
      if ($("scene").querySelector(`[data-fairy-key="${CSS.escape(action.key)}"]`)) selectNode(action.key);
    } else livePanels.apply(action, { canEdit: action.role === "editor" });
  }
  if (receivedInteractions.length) interactionFrame = requestAnimationFrame(deliverLiveInteraction);
}

function clipLivePreview(svg) {
  // The SVG's CSS viewport can be larger than the logical FairyGUI frame.
  const { x, y, width, height } = svg.viewBox.baseVal;
  const ns = svg.namespaceURI;
  const clip = document.createElementNS(ns, "clipPath");
  clip.id = "fairy-live-clip-" + crypto.randomUUID();
  const bounds = document.createElementNS(ns, "rect");
  for (const [attribute, value] of Object.entries({ x, y, width, height })) bounds.setAttribute(attribute, value);
  clip.append(bounds);
  const group = document.createElementNS(ns, "g");
  group.setAttribute("clip-path", `url(#${clip.id})`);
  group.append(...[...svg.children].filter((child) => child.localName !== "defs"));
  svg.querySelector(":scope > defs").append(clip);
  svg.append(group);
}

async function renderLiveCanvas(mount, view) {
  const project = workspace?.id;
  if (!project) return false;
  const { path, revision, scene } = view;
  const catalogKey = project + ":" + revision;
  let sourceCatalog = catalog;
  if (catalog.revision !== revision) {
    if (!liveCatalogs.has(catalogKey)) {
      if (liveCatalogs.size >= 6) liveCatalogs.delete(liveCatalogs.keys().next().value);
      liveCatalogs.set(catalogKey, json(apiPath("/catalog", { rev: revision })).catch((error) => {
        liveCatalogs.delete(catalogKey);
        throw error;
      }));
    }
    sourceCatalog = await liveCatalogs.get(catalogKey);
  }
  if (workspace?.id !== project || !mount.isConnected) return false;
  const fileUrl = (file) => "/api/workspaces/" + encodeURIComponent(project) + "/file?" + new URLSearchParams({ path: file, rev: revision });
  const { pages, hiddenIds, objectVisibility, interactions, playing, ...options } = scene.options;
  const result = await renderPreview({
    mount, catalog: sourceCatalog, component: { path, revision, root: scene.root },
    assetUrl: fileUrl, loadComponent: (file) => loadComponent(file, revision), selection: new Set(scene.selection),
    onSelect: scene.editing ? () => {} : undefined,
    options: {
      ...options, pages: new Map(pages), hiddenIds: new Set(hiddenIds), objectVisibility: new Map(objectVisibility),
      interactions: new Map(interactions), onInteraction: playing ? () => {} : undefined,
    },
  });
  if (result.committed) {
    mount.toggleAttribute("data-object-selection", Boolean(scene.selection.length));
    if (!scene.editing) clipLivePreview(mount.firstElementChild);
  }
  return result.committed;
}

function paintLiveGesture(mount, gesture) {
  const previous = liveLayerMoves.get(mount);
  if (previous) {
    for (const [group, transform] of previous.transforms) group.setAttribute("transform", transform);
    previous.outline?.remove();
    liveLayerMoves.delete(mount);
  }
  if (!gesture) return;
  const transforms = new Map();
  let outline;
  for (const key of gesture.keys) {
    const group = mount.querySelector(`[data-fairy-key="${CSS.escape(key)}"]`);
    if (!group) continue;
    if (gesture.resize) {
      outline = document.createElementNS(group.namespaceURI, "rect");
      for (const [index, attr] of ["width", "height"].entries()) outline.setAttribute(attr, gesture.resize.extent[index]);
      for (const [index, attr] of ["x", "y"].entries()) outline.setAttribute(attr, gesture.resize.origin[index]);
      outline.setAttribute("class", "fairy-alignment-guides");
      outline.setAttribute("vector-effect", "non-scaling-stroke");
      group.append(outline);
      break;
    }
    const transform = group.getAttribute("transform") || "";
    transforms.set(group, transform);
    group.setAttribute("transform", `translate(${gesture.offset.join(" ")}) ${transform}`);
  }
  liveLayerMoves.set(mount, { transforms, outline });
}

function restoreCanvasOrigin(origin) {
  if (!origin) return;
  const art = $("scene").querySelector(":scope > svg");
  if (!art) return;
  const viewport = $("canvas-viewport");
  const { left, top } = art.getBoundingClientRect();
  viewport.scrollLeft += left - origin[0];
  viewport.scrollTop += top - origin[1];
}

async function drawPreview({ motionFrame = false, numberFrame: numbersOnly = false, resizing, viewOrigin } = {}) {
  if (!current || !catalog) return;
  if (!resizing && drag?.resize) finishDrag(null, true, false);
  if (controllerPreviewOwner === current) motionFrame = numbersOnly = false;
  controllerPreviewOwner = undefined;
  clearTimeout(controllerPreviewTimer);
  controllerPreviewTimer = 0;
  cancelAnimationFrame(numberFrame);
  numberFrame = 0;
  numberPreviewPending = false;
  cancelAnimationFrame(playbackFrame);
  playbackFrame = 0;
  const iteration = ++renderId;
  const owner = current;
  const component = { ...owner, root: resizing?.root ?? effectiveRoot(isCanvasEdit()) };
  const steps = controllerChangeOwner === current ? controllerChanges.slice() : [];
  const playing = playSession;
  const batch = playing?.events.slice();
  if (!motionFrame && stripMode === "transition") refreshTimeline(component.root);
  const editing = isCanvasEdit();
  const layout = canvasLayoutOptions(component, editing);
  previewRendering = true;
  if (!motionFrame && !numbersOnly && !resizing) previewResult = undefined;
  let committed = false;
  try {
    const result = await renderPreview({
      mount: $("scene"), component, catalog, selection: selectedKeys, assetUrl,
      loadComponent: (path) => loadComponent(path, component.revision),
      onSelect: editing ? selectNode : undefined,
      onOpen: editing ? openReference : undefined,
      options: {
        ...layout,
        onObservationChange: queueLiveCanvas,
        controllerSteps: steps,
        playSession: playing?.token,
        motionEvents: batch,
        onSound: playing && ((sound) => previewSound(playing, sound)),
        onControllerState: playing && (() => { if (iteration === renderId && playing === playSession) renderStates(); }),
        onInteraction: !playing ? undefined : ({ key, value, controller, page, refresh, motion, sensitive }) => {
          if (playing !== playSession || current?.path !== component.path || current?.revision !== component.revision) return;
          if (motion) playing.events.push(motion);
          if (key !== undefined) {
            previewInteractions.set(key, value);
            if (sensitive) privatePlayFields.add(key); else privatePlayFields.delete(key);
            queueLiveCanvas();
          }
          if (controller !== undefined && page !== undefined) selectControllerPage(controller, page);
          if (refresh !== false && !motion) drawPreview();
          else if (motion) queuePlaybackFrame();
        },
      },
    });
    if (iteration !== renderId || !result?.committed) return;
    committed = true;
    lastLivePaint = { owner, layout, root: liveXml(component.root), editing, playing: Boolean(playing) };
    if (steps.length) controllerChanges.splice(0, steps.length);
    if (playing === playSession && batch?.length) playing.events.splice(0, batch.length);
    previewResult = result;
    if (resizing) {
      paintResizePreview(resizing.state, result);
      queueLiveCanvas();
      return true;
    }
    updateCanvasTools();
    paintSelection();
    paintObjectViews();
    renderStates(component.root);
    syncInstanceControllerFields();
    dimensions = result.size || result.sourceSize || [0, 0];
    editorOverflow = result.editorOverflow ?? [0, 0, 0, 0];
    diagnostics = result.diagnostics || [];
    $("canvas-message").hidden = true;
    $("canvas-size").textContent = dimensions.every(Boolean) ? dimensions.map((value) => value.toLocaleString(locale, { maximumFractionDigits: 1, useGrouping: false })).join(" × ") : "";
    const art = $("scene").querySelector(":scope > svg");
    if (art) {
      art.id = "atolye-active-canvas";
      $("hierarchy-preview-art").setAttribute("viewBox", art.getAttribute("viewBox"));
      $("hierarchy-preview-size").textContent = $("canvas-size").textContent;
      $("hierarchy-preview").hidden = false;
    }
    if (!drag?.moved) shareGesture(null);
    queueLiveCanvas();
    if (motionFrame) {
      applyZoom();
      return true;
    }
    if (numbersOnly) {
      updateInspectorDetails();
      applyZoom();
      return true;
    }
    const measure = $("safe-area-measure");
    if (measure) {
      const safe = result.safeAreaPixels;
      measure.textContent = safe ? [safe.width, safe.height].map(Math.round).join(" × ") + t(" px güvenli alan", " px safe area") : t("Tam çerçeve", "Full frame");
    }
    if (stripMode === "transition") refreshTimeline(component.root);
    updateInspectorDetails();
    if (previewFit) fitCanvas(); else applyZoom();
    restoreCanvasOrigin(viewOrigin);
    updateWarnings();
    return true;
  } catch (error) {
    if (iteration !== renderId) return;
    $("canvas-message").textContent = t("Önizleme açılamadı. ", "Could not open the preview. ") + error.message;
    $("canvas-message").hidden = false;
  } finally {
    if (iteration === renderId) {
      previewRendering = false;
      queueControllerPreview(0);
      if (numberPreviewPending) queueNumberPreview();
      if (committed) queuePlaybackFrame();
    }
  }
}

function updateWarnings() {
  const total = diagnostics.length + (catalog?.warnings?.length || 0);
  $("warning-count").hidden = !total;
  $("warning-count").textContent = total;
  if (validation) renderInspector();
}

function updateDeviceArrows() {
  const disabled = $("device").options.length < 2;
  $("device-prev").disabled = disabled;
  $("device-next").disabled = disabled;
}

function stepDevice(step) {
  const list = $("device");
  const count = list.options.length;
  if (!current || count < 2) return;
  const next = list.selectedIndex + step;
  list.selectedIndex = next < 0 ? count - 1 : next % count;
  list.dispatchEvent(new Event("change"));
}

function renderCatalogFilters() {
  const selected = $("package-filter").value;
  const names = [...new Set(catalog.packages.map((item) => item.name))];
  $("package-filter").replaceChildren(...options([["", t("Tüm paketler", "All packages")], ...names.map((name) => [name, name])], selected).children);
  $("package-filter").value = names.includes(selected) ? selected : "";
  const devices = [...new Set([...(catalog.settings?.Adaptation?.devices || []), ...(catalog.deviceProfiles || [])].map((item) => item.name).filter(Boolean))];
  const device = $("device").value;
  $("device").replaceChildren(...options([["", t("Bileşen ölçüsü", "Component size")], ...devices.map((name) => [name, name])], device).children);
  $("device").value = devices.includes(device) ? device : "";
  updateDeviceArrows();
  const branch = $("branch").value;
  const variants = (catalog.branches || []).filter(Boolean);
  $("branch").replaceChildren(...options([["", t("Ana kaynak", "Main source")], ...variants.map((name) => [name, name])]).children);
  $("branch").value = variants.includes(branch) ? branch : "";
  $("branch-field").hidden = !variants.length;
  renderLibrary();
}

function renderLibrary() {
  if (!catalog) return;
  const storageKey = "atolye.favorites." + workspace.id;
  if (favoritesKey !== storageKey) {
    favoritesKey = storageKey;
    favorites = new Set();
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
      if (Array.isArray(saved)) favorites = new Set(saved);
    } catch {}
  }
  for (const tab of $("library-tabs").children) tab.setAttribute("aria-pressed", tab.dataset.libraryPane === libraryPane);
  $("library-view-field").hidden = libraryPane !== "library";
  const query = $("component-search").value.trim().toLocaleLowerCase("tr");
  const pkg = $("package-filter").value;
  const branch = $("branch").value;
  const kind = $("resource-kind").value;
  const tree = libraryPane === "library" && $("library-view").value === "tree";
  const rows = catalog.resources.filter((item) => (libraryPane !== "favorites" || favorites.has(item.path)) &&
    (kind === "all" || item.kind === kind) && (!item.branch || item.branch === branch) && (!pkg || item.packageName === pkg));
  const matching = rows.filter((item) => (item.name + " " + item.path + " " + (item.extension || "")).toLocaleLowerCase("tr").includes(query));
  const fragment = document.createDocumentFragment();
  const grouped = Map.groupBy(matching, (item) => item.packageName);
  if (tree && current?.path && revealedLibraryPath !== current.path) {
    revealedLibraryPath = current.path;
    const folders = current.path.split("/").slice(1, -1);
    for (let i = 1; i <= folders.length; i++) expandedLibrary.add(folders.slice(0, i).join("/"));
  }
  for (const [packageName, resources] of grouped) {
    if (tree) fragment.append(libraryFolder(packageName, packageName, resources, 2, query, true, pkg === packageName));
    else {
      fragment.append(element("div", "package-group", packageName));
      fragment.append(...resources.map(libraryRow));
    }
  }
  if (!matching.length) fragment.append(element("p", "empty-note", libraryPane === "favorites" && !favorites.size
    ? t("Yıldızladığın kaynaklar burada görünür.", "Starred resources appear here.")
    : t("Aramaya uyan kaynak bulunamadı.", "No resources match your search.")));
  $("component-list").replaceChildren(fragment);
  $("library-count").textContent = String(matching.length);
}

function libraryFolder(name, key, resources, depth, search, isPackage = false, filtered = false) {
  const details = element("details", "library-folder" + (isPackage ? " library-package" : ""));
  details.open = Boolean(search || filtered || expandedLibrary.has(key));
  const summary = element("summary");
  summary.append(icon("chevron-right"), icon(isPackage ? "package" : "folder"), element("span", "row-name", name));
  const items = element("div", "library-folder-items");
  details.append(summary, items);
  function populate() {
    if (items.childElementCount) return;
    const folders = new Map(), entries = [];
    for (const resource of resources) {
      const parts = resource.path.split("/");
      if (parts.length <= depth + 1) entries.push(resource);
      else {
        const folder = parts[depth];
        if (!folders.has(folder)) folders.set(folder, []);
        folders.get(folder).push(resource);
      }
    }
    const order = (a, b) => a.localeCompare(b, "tr");
    for (const folder of [...folders.keys()].sort(order)) {
      items.append(libraryFolder(folder, key + "/" + folder, folders.get(folder), depth + 1, search));
    }
    items.append(...entries.sort((a, b) => order(a.name, b.name)).map(libraryRow));
  }
  if (details.open) populate();
  details.addEventListener("toggle", () => {
    if (!details.isConnected) return;
    if (details.open) populate();
    if (!search && !filtered) {
      if (details.open) expandedLibrary.add(key); else expandedLibrary.delete(key);
    }
  });
  return details;
}

function imageThumbnail(resource, revision) {
  const fallback = icon("image");
  if (!workspace || !resource.path) return fallback;
  const thumb = element("span", "row-thumb");
  thumb.setAttribute("aria-hidden", "true");
  const image = element("img");
  image.alt = "";
  image.width = image.height = 26;
  image.loading = "lazy";
  image.decoding = "async";
  image.fetchPriority = "low";
  image.addEventListener("load", () => {
    thumb.dataset.imageReady = "";
    fallback.remove();
  }, { once: true });
  image.addEventListener("error", () => image.remove(), { once: true });
  thumb.append(fallback, image);
  image.src = assetUrl(resource.path, revision);
  return thumb;
}

function libraryRow(resource) {
  const row = element("div", "tree-row" + (current?.path === resource.path ? " selected" : ""));
  const item = element("button", "row-main");
  const type = resource.extension || types[resource.kind] || ({ font: "Font", sound: "Sound" })[resource.kind] || resource.kind;
  const revision = catalog?.revision ?? historicalRevision ?? workspace?.revision;
  item.type = "button";
  const name = resource.kind === "component" ? resource.name.replace(/\.xml$/i, "") : resource.name;
  const mark = resource.kind === "image" ? imageThumbnail(resource, revision) : icon(typeIcons[type] || "file");
  item.append(mark, element("span", "row-name", name), element("span", "row-detail", resource.branch || displayType(type)));
  item.title = resource.path;
  item.dataset.fairyType = type;
  item.addEventListener("click", async () => {
    if (resource.kind === "image") return openImageSource(resource, revision);
    if (resource.kind !== "component") {
      dialog(resource.name, [detailList([[t("Paket", "Package"), resource.packageName], [t("Tür", "Type"), displayType(type)], [t("Kaynak yolu", "Source path"), resource.path]])]);
      return;
    }
    if (resource.path !== current?.path && await openComponent(resource.path)) {
      parentComponents = [];
      updateBackLink();
    }
  });
  const star = button("", () => {
    if (favorites.has(resource.path)) favorites.delete(resource.path); else favorites.add(resource.path);
    try { localStorage.setItem(favoritesKey, JSON.stringify([...favorites])); } catch {}
    if (libraryPane === "favorites") renderLibrary(); else paintStar();
  }, "star", "icon");
  star.classList.add("library-favorite");
  function paintStar() {
    const marked = favorites.has(resource.path);
    const label = marked ? t("Favorilerden çıkar", "Remove from favorites") : t("Favorilere ekle", "Add to favorites");
    star.setAttribute("aria-pressed", marked);
    star.setAttribute("aria-label", label + " · " + name);
    star.title = label;
  }
  paintStar();
  row.append(item, star);
  return row;
}

async function openImageSource(resource, revision = current?.revision ?? historicalRevision ?? workspace?.revision) {
  if (!workspace || busy) return;
  try {
    const { openImageResource } = await import("./fairy-image-resource.mjs");
    const id = workspace.id;
    await openImageResource({
      resource, assetUrl, workspaceId: id, revision,
      readOnly: !editable() || !isCanvasEdit(), request: api,
      onSaved: async (result) => {
        if (workspace?.id !== id || result.applied === false) return;
        if (result.baseRevision && result.files?.length && result.files.every((file) => file.beforeHash)) {
          undo.push({
            before: result.baseRevision, after: result.revision,
            files: result.files.map((file) => ({ path: file.path, beforeHash: file.beforeHash, afterHash: file.hash })),
          });
          redo = [];
        }
        if (current && hasDraft() && (await loadComponent(current.path, result.revision)).hash !== current.hash) {
          status(t(`Görsel R${result.revision} revizyonunda kaydedildi. Açık bileşenin taslağı korunuyor.`,
            `Image saved in revision R${result.revision}. The open component’s draft is preserved.`));
          updateActions();
          return;
        }
        await refreshCatalog(result.revision);
        if (current) await openComponent(current.path, { preserve: true, internal: true });
        status(t(`Görsel R${result.revision} revizyonunda kaydedildi.`, `Image saved in revision R${result.revision}.`));
      },
    });
  } catch (error) { status(error.message, true); }
}

function updateBackLink() {
  const back = $("component-back");
  const parent = parentComponents.at(-1);
  back.hidden = !parent;
  if (parent) {
    const name = parent.path.split("/").at(-1).replace(/\.xml$/i, "");
    back.title = t(`${name} bileşenine dön`, `Back to ${name}`);
  }
}

function paintComponentTabs() {
  for (const tab of $("component-tabs").children) {
    const path = tab.dataset.path;
    const active = current?.path === path;
    const dirty = active ? hasDraft() : tabHasDraft(openComponents.get(path));
    const select = tab.firstElementChild;
    tab.toggleAttribute("data-active", active);
    if (active) select.setAttribute("aria-current", "page"); else select.removeAttribute("aria-current");
    select.setAttribute("aria-label", select.dataset.label + (dirty ? " · " + unsavedChanges : ""));
    select.title = dirty ? path + "\n" + unsavedChanges : path;
    select.lastElementChild.hidden = !dirty;
    select.disabled = tab.lastElementChild.disabled = busy || opening;
  }
}

function renderComponentTabs() {
  const tabs = $("component-tabs");
  tabs.hidden = !openComponents.size;
  $("empty-component-title").hidden = !tabs.hidden;
  const fragment = document.createDocumentFragment();
  for (const path of openComponents.keys()) {
    const resource = catalog?.resources.find((item) => item.path === path);
    const name = componentName(path, resource);
    const tab = element("div", "component-tab");
    tab.dataset.path = path;
    const select = element("button", "component-tab-open");
    select.type = "button";
    select.dataset.label = [name, resource?.packageName, resource?.branch].filter(Boolean).join(" · ");
    select.append(element("span", "component-tab-name", name));
    if (resource?.packageName) select.append(element("small", "component-tab-package", resource.packageName));
    select.append(element("span", "component-tab-state", t("Kaydedilmedi", "Unsaved")));
    select.addEventListener("click", async () => {
      if (current?.path !== path && await openComponent(path)) $("component-tabs").querySelector("[data-active] > button")?.focus({ preventScroll: true });
    });
    const close = button(t(`${name} sekmesini kapat`, `Close ${name} tab`), () => closeComponentTab(path), "close", "icon");
    close.classList.add("component-tab-close");
    tab.append(select, close);
    fragment.append(tab);
  }
  tabs.replaceChildren(fragment);
  paintComponentTabs();
  tabs.querySelector("[data-active]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

async function closeComponentTab(path) {
  if (busy || opening) return;
  const active = current?.path === path;
  if ((active ? hasDraft() : tabHasDraft(openComponents.get(path))) && !window.confirm(t(
    `${componentName(path)} sekmesi kapatılıp kaydedilmemiş değişiklikler silinsin mi?`,
    `Close ${componentName(path)} and discard its unsaved changes?`
  ))) return;
  if (active) {
    const paths = [...openComponents.keys()];
    const index = paths.indexOf(path);
    const next = paths[index + 1] ?? paths[index - 1];
    if (next) {
      if (!await openComponent(next)) return;
    } else {
      stopPlay();
      pauseTimeline({ clearPreview: true, reset: true });
      stripMode = "";
      current = undefined;
      ++renderId;
      previewResult = undefined;
      clearDraft();
      objectViews = new Map();
      parentComponents = [];
      diagnostics = [];
      $("preview-strip").hidden = true;
      renderStates();
      for (const id of ["preview-states", "transitions", "safe-area"]) $(id).disabled = true;
      $("scene").replaceChildren();
      canvasPresence.refresh();
      $("object-tree").replaceChildren();
      $("canvas-size").textContent = "";
      $("canvas-message").textContent = t("Paketlerden bir bileşen seç.", "Select a component from the package library.");
      $("canvas-message").hidden = false;
      status();
      updateBackLink();
      updateBoardLink();
      updateWarnings();
      renderLibrary();
      renderInspector();
      canvasNotes.paint();
    }
  }
  openComponents.delete(path);
  renderComponentTabs();
  updateActions();
  $("component-tabs").querySelector("[data-active] > button")?.focus({ preventScroll: true });
}

function referenceResource(root, node) {
  const parent = node.tag === "item" && findNode(root, node.key.slice(0, node.key.lastIndexOf(":")));
  const link = node.attrs.url || node.attrs.defaultItem || child(node, "item")?.attrs.url ||
    (parent?.tag === "list" || isTreeList(parent) ? parent.attrs.defaultItem : "");
  return referencedComponent(node) ?? resourceFromUrl(link);
}

async function openReference(key) {
  if (!current || opening || busy) return;
  const root = effectiveRoot();
  const node = findNode(root, key);
  if (!node) return;
  const resource = referenceResource(root, node);
  if (resource?.kind === "image") return openImageSource(resource);
  if (resource?.kind !== "component" || resource.path === current.path) return;
  const parents = [...parentComponents, { path: current.path, key }];
  if (await openComponent(resource.path)) {
    parentComponents = parents;
    updateBackLink();
  }
}

function templateButton(key) {
  const control = button(t("Şablonu aç", "Open template"), () => openReference(key), "component");
  control.dataset.shortcut = "Enter";
  return control;
}

function objectLocked(id) {
  return objectViews.get(id)?.locked ?? (editorObjects[id]?.locked === true);
}

function paintObjectViews() {
  const visible = new Map(previewResult?.elements.map((entry) => [entry.id, entry.visible]));
  for (const row of $("object-tree").querySelectorAll("[data-object-id]")) {
    const id = row.dataset.objectId;
    const shown = objectViews.get(id)?.visible ?? visible.get(id) ??
      (row.dataset.sourceVisible === "true" && !(isCanvasEdit() && editorObjects[id]?.hidden));
    const locked = objectLocked(id);
    row.classList.toggle("editor-hidden", !shown);
    for (const [state, control, svg, label] of [
      [shown, "visible", shown ? "eye" : "hidden", shown ? t("Tuvalde gizle", "Hide on canvas") : t("Tuvalde göster", "Show on canvas")],
      [locked, "locked", locked ? "lock" : "unlock", locked ? t("Kilidi aç", "Unlock") : t("Kilitle", "Lock")],
    ]) {
      const button = row.querySelector('[data-object-control="' + control + '"]');
      if (button.getAttribute("aria-pressed") === String(state)) continue;
      button.setAttribute("aria-pressed", state);
      button.title = label;
      button.replaceChildren(icon(svg));
    }
  }
}

function renderTree() {
  if (!current) return;
  const root = hasDraft() ? effectiveRoot(false) : current.root;
  const fragment = document.createDocumentFragment();
  const transitionsOnly = objectPane === "transitions";
  for (const tab of $("hierarchy-tabs").children) tab.setAttribute("aria-pressed", tab.dataset.objectPane === objectPane);
  $("hierarchy-filter").hidden = transitionsOnly;
  const query = transitionsOnly ? "" : $("node-search").value.trim().toLocaleLowerCase("tr");
  const hierarchy = buildObjectHierarchy(root);
  const drawable = new Set(hierarchy.display?.children ?? []);
  const matches = new Set();
  if (query) {
    function findMatches(node, ancestors = [], includeMembers = false) {
      if (node.tag === "controller") return;
      const type = typeOf(node);
      const matched = (titleOf(node) + " " + type + " " + displayType(type) + " " + (node.attrs.id || "")).toLocaleLowerCase("tr").includes(query);
      if (matched || includeMembers && drawable.has(node)) {
        matches.add(node);
        for (const group of ancestors) matches.add(group);
      }
      const children = hierarchy.childrenOf(node);
      const isGroup = node.tag === "group";
      const branch = isGroup || isTreeList(node) || node.tag === "item" && children.some((entry) => entry.tag === "item")
        ? [...ancestors, node] : ancestors;
      for (const entry of children) {
        findMatches(entry, branch, includeMembers || isGroup && matched);
      }
    }
    findMatches(root);
  }
  function visit(node, depth, groupDepth = 0) {
    if (node.tag === "controller") return;
    const type = typeOf(node);
    const typeName = displayType(type);
    const children = hierarchy.childrenOf(node);
    const row = element("div", "tree-row" + (selectedKeys.has(node.key) ? " selected" : ""));
    row.style.setProperty("--depth", Math.min(query ? groupDepth : depth, 6));
    if (children.length && !query) {
      const control = button(t("Alt öğeleri aç veya kapat", "Expand or collapse children"), () => {
        if (collapsed.has(node.key)) collapsed.delete(node.key); else collapsed.add(node.key);
        renderTree();
      }, "chevron-right", "icon");
      control.className = "disclosure";
      control.setAttribute("aria-expanded", !collapsed.has(node.key));
      row.append(control);
    } else row.append(element("span", "disclosure-space"));
    const main = element("button", "row-main");
    main.type = "button";
    main.dataset.key = node.key;
    main.dataset.fairyType = type;
    main.setAttribute("aria-pressed", selectedKeys.has(node.key));
    main.append(icon(typeIcons[type] || "file"), element("span", "row-name", titleOf(node)), element("span", "row-detail", typeName));
    main.title = titleOf(node) + " · " + typeName;
    main.addEventListener("click", (event) => {
      selectNode(node.key, event.shiftKey);
      if (transitionsOnly && node.tag === "transition" && node.attrs.name) showStrip("transition", true, node.attrs.name);
    });
    main.addEventListener("dblclick", (event) => { if (!event.shiftKey) void openReference(node.key); });
    row.append(main);
    const { id, visible } = node.attrs;
    if (id && drawable.has(node)) {
      row.dataset.objectId = id;
      row.dataset.sourceVisible = !["false", "0"].includes(visible);
      for (const [field, label] of [
        ["visible", t("Tuval görünümü", "Canvas visibility")],
        ["locked", t("Hareket kilidi", "Movement lock")],
      ]) {
        const toggle = button(label + " · " + titleOf(node), (event) => {
          if (opening || !current) return;
          const next = event.currentTarget.getAttribute("aria-pressed") !== "true";
          objectViews.set(id, { ...objectViews.get(id), [field]: next });
          paintObjectViews();
          if (field === "locked") updateCanvasTools();
          if (field === "visible") void drawPreview();
        }, null, "icon");
        toggle.dataset.objectControl = field;
        toggle.classList.add("object-toggle");
        row.append(toggle);
      }
    }
    if (!query || matches.has(node)) fragment.append(row);
    if (query || !collapsed.has(node.key)) for (const entry of children) visit(entry, depth + 1, groupDepth + Number(node.tag === "group"));
  }
  if (transitionsOnly) {
    for (const node of root.children.filter(({ tag }) => tag === "transition")) visit(node, 0);
  } else visit(root, 0);
  if (!fragment.childElementCount) fragment.append(element("p", "empty-note", transitionsOnly
    ? t("Bu bileşende geçiş yok.", "This component has no transitions.")
    : t("Aramaya uyan öğe yok.", "No items match your search.")));
  $("object-tree").replaceChildren(fragment);
  paintObjectViews();
}

function selectNode(key, extend = false) {
  const root = current && (controllerEdits().length || removalEdits().length || listItemDrafts().length ? effectiveRoot() : current.root);
  if (!root || !findNode(root, key)) return;
  const display = (item) => /^0:\d+:\d+$/.test(item) && child(current.root, "displayList")?.children.some((node) => node.key === item);
  if (extend && display(key)) {
    selectedKeys = new Set([...selectedKeys].filter(display));
    if (selectedKeys.has(key)) selectedKeys.delete(key);
    else selectedKeys.add(key);
    if (!selectedKeys.size) selectedKeys.add("0");
    activeKey = [...selectedKeys].at(-1);
  } else {
    activeKey = key;
    selectedKeys = new Set([key]);
  }
  if (objectPane === "transitions" && display(key)) {
    objectPane = "hierarchy";
    renderTree();
  }
  if (!$("node-search").value && !Array.from($("object-tree").querySelectorAll("[data-key]")).some((entry) => entry.dataset.key === key)) {
    const { parentKeyOf } = buildObjectHierarchy(root);
    for (let parent = parentKeyOf(key); parent; parent = parentKeyOf(parent)) collapsed.delete(parent);
    renderTree();
  }
  for (const item of $("object-tree").querySelectorAll("[data-key]")) {
    item.setAttribute("aria-pressed", selectedKeys.has(item.dataset.key));
    item.parentElement.classList.toggle("selected", selectedKeys.has(item.dataset.key));
  }
  renderInspector();
  paintSelection();
  updateCanvasTools();
}

function paintSelection() {
  const scene = $("scene");
  const drawables = new Set((child(current?.root, "displayList")?.children ?? []).map(({ key }) => key));
  const selectedObjects = new Set();
  for (const selected of selectedKeys) {
    let key = selected;
    while (key.includes(":") && !drawables.has(key)) key = key.slice(0, key.lastIndexOf(":"));
    if (drawables.has(key)) selectedObjects.add(key);
  }
  scene.toggleAttribute("data-object-selection", selectedObjects.size > 0);
  const activeObject = [...selectedObjects].at(-1);
  const entries = scene.querySelectorAll("[data-fairy-key]");
  for (const entry of entries) {
    const selected = selectedObjects.has(entry.dataset.fairyKey);
    entry.toggleAttribute("data-fairy-selected", selected);
    entry.setAttribute("aria-pressed", selected);
    entry.setAttribute("tabindex", entry.dataset.fairyKey === activeObject ? "0" : "-1");
  }
  queueLiveCanvas();
}

function field(label, control, reset, focus = control) {
  const node = element("div", "field");
  const caption = element("label", "", label);
  focus.id = "fairy-field-" + ++fieldSequence;
  caption.htmlFor = focus.id;
  node.append(caption, control);
  if (reset) node.append(button(t("Değeri kaldır", "Remove value"), reset, "close", "icon"));
  return node;
}

function choiceInput(label, choices, value, change, reset, canEdit, actualDefault) {
  const booleanAlias = ["1", "0"].includes(value) && choices.some(([key]) => key === "true") ? (value === "1" ? "true" : "false") : value;
  let selected = booleanAlias ?? (choices.some(([key]) => key === actualDefault) ? actualDefault : null);
  const entries = sourceChoices(choices, selected);
  const control = options(entries.map(([key, name]) => [key ?? "", name]), selected);
  control.selectedIndex = entries.findIndex(([key]) => key === selected);
  control.disabled = !canEdit;
  control.addEventListener("change", () => {
    if (!canEdit || control.selectedIndex < 0) return;
    const [next] = entries[control.selectedIndex];
    if (next === selected) return;
    selected = next;
    change(value === undefined && next === actualDefault ? null : next);
  });
  return field(label, control, reset);
}

function readNumber(input) {
  return input.validity.valid && numericLiteral(input.value) ? input.value : invalidNumber;
}

function bindNumberEdit(inputs, { attribute, read, normalize, write, preview, sync }) {
  const owner = current;
  let original = inputs.map(({ value }) => value);
  let baseline = read();
  let lastPreview = baseline;
  let candidate = invalidNumber;
  let editedAxis;
  const readCandidate = () => {
    const value = read();
    return value === invalidNumber || !normalize ? value : normalize(value, editedAxis, baseline);
  };
  const canEdit = () => current === owner && !busy && !opening && !playSession && isCanvasEdit() && editable();
  const readBaseline = () => {
    original = inputs.map(({ value }) => value);
    baseline = read();
  };
  const edit = {
    owner, inputs, operations: [], stopScrubs: [],
    hasValue: () => canEdit() && candidate !== invalidNumber && candidate !== baseline && edit.operations.length > 0,
    begin(snapshot = false) {
      if (!canEdit()) return false;
      if (numberEdit === edit) return true;
      if (numberEdit) finishNumberEdit(true);
      if (snapshot) readBaseline();
      lastPreview = baseline;
      candidate = invalidNumber;
      editedAxis = undefined;
      edit.operations = [];
      numberEdit = edit;
      return true;
    },
    update(axis) {
      if (!edit.begin()) return;
      if (Number.isInteger(axis)) editedAxis = axis;
      candidate = readCandidate();
      if (candidate !== invalidNumber && candidate !== lastPreview) {
        lastPreview = candidate;
        edit.operations = candidate === baseline ? [] : preview?.(candidate, baseline) ?? [];
        sync?.();
        queueNumberPreview();
      }
      updateActions();
    },
    finish(commit, redraw) {
      edit.stopScrubs.forEach((stop) => stop());
      const hadPreview = edit.operations.length > 0;
      const value = commit && canEdit() ? readCandidate() : invalidNumber;
      const restore = () => { inputs.forEach((input, index) => { input.value = original[index]; }); };
      const settled = (written) => {
        if (written === false) {
          restore();
          if (redraw && hadPreview) queueNumberPreview();
        } else readBaseline();
        sync?.();
        updateActions();
        return written !== false;
      };
      if (value === invalidNumber || value === baseline) return settled(false);
      const written = write(value, baseline);
      return written?.then ? written.then(settled) : settled(written);
    },
    commit(axis) {
      if (!edit.begin()) return false;
      if (Number.isInteger(axis)) editedAxis = axis;
      return finishNumberEdit(true);
    },
    cancel() {
      if (numberEdit === edit) finishNumberEdit(false);
    },
    refresh() {
      if (numberEdit !== edit) readBaseline();
    },
  };
  inputs.forEach((input, index) => {
    input.dataset.liveNumber = attribute;
    if (inputs.length > 1) input.dataset.numberAxis = String(index);
    if (input.disabled) return;
    input.addEventListener("focus", edit.refresh);
    input.addEventListener("input", () => edit.update(index));
    input.addEventListener("change", (event) => {
      if (event.isTrusted) return;
      if (numberEdit === edit || inputs.some((item, axis) => item.value !== original[axis])) edit.commit(index);
    });
    input.addEventListener("blur", (event) => {
      if (numberEdit === edit && !inputs.includes(event.relatedTarget)) edit.commit();
    });
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        if (numberEdit === edit || inputs.some((item, index) => item.value !== original[index])) edit.commit();
      }
    });
  });
  return edit;
}

function steppedNumber(input, base, delta, increment) {
  const min = input.min === "" ? -Infinity : Number(input.min);
  const max = input.max === "" ? Infinity : Number(input.max);
  const step = Number(input.step);
  let next = base + delta * (step > 0 ? step : increment);
  if (step > 0) {
    const origin = Number.isFinite(min) ? min : 0;
    next = origin + Math.round((next - origin) / step) * step;
  }
  return String(Number(Math.min(max, Math.max(min, next)).toFixed(6)));
}

function enableNumberScrub(input, caption, edit, increment = 1) {
  if (input.disabled) return;
  const axis = Number(input.dataset.numberAxis);
  input.addEventListener("keydown", (event) => {
    if (!["ArrowUp", "ArrowDown"].includes(event.key) || event.altKey || event.ctrlKey || event.metaKey) return;
    const base = Number(input.value || (input.placeholder === "—" ? "0" : input.placeholder) || "0");
    if (!Number.isFinite(base) || !edit.begin(true)) return;
    event.preventDefault();
    input.value = steppedNumber(input, base, event.key === "ArrowUp" ? 1 : -1, increment);
    edit.update(axis);
  });
  for (const handle of [input, caption]) {
    handle.dataset.numberScrub = handle === input ? "value" : "label";
    let drag;
    let didScrub = false;
    handle.addEventListener("pointerdown", (event) => {
      if (event.pointerType !== "mouse" || event.button !== 0 || drag) return;
      didScrub = false;
      const base = Number(input.value || (input.placeholder === "—" ? "0" : input.placeholder) || "0");
      if (!Number.isFinite(base)) return;
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, value: input.value, base, active: false };
      try { handle.setPointerCapture(event.pointerId); }
      catch { drag = undefined; }
    });
    handle.addEventListener("pointermove", (event) => {
      if (drag?.id !== event.pointerId) return;
      const distance = event.clientX - drag.x;
      if (!drag.active && (Math.abs(distance) < 4 || Math.abs(distance) <= Math.abs(event.clientY - drag.y))) return;
      if (!drag.active && !edit.begin(true)) return;
      drag.active = true;
      input.dataset.scrubbing = "";
      event.preventDefault();
      input.value = steppedNumber(input, drag.base, distance, increment);
      edit.update(axis);
    });
    const stop = () => {
      if (!drag) return;
      const { id, active } = drag;
      drag = undefined;
      delete input.dataset.scrubbing;
      if (active) didScrub = true;
      if (handle.hasPointerCapture(id)) handle.releasePointerCapture(id);
    };
    edit.stopScrubs.push(stop);
    function finish(event, commit) {
      if (drag?.id !== event.pointerId) return;
      const { active, base, value } = drag;
      stop();
      if (!active) return;
      if (commit) {
        if (Number(input.value) === base) input.value = value;
        edit.commit();
      } else edit.cancel();
    }
    handle.addEventListener("pointerup", (event) => finish(event, true));
    handle.addEventListener("pointercancel", (event) => finish(event, false));
    handle.addEventListener("lostpointercapture", (event) => finish(event, false));
    handle.addEventListener("click", (event) => {
      if (!didScrub || !event.detail) return;
      didScrub = false;
      event.preventDefault();
    });
  }
}

function pivotControl(label, body, inputs, commit, canEdit) {
  const control = element("div", "pivot-control");
  const trigger = element("button", "icon-button pivot-trigger");
  trigger.type = "button";
  const title = t("Pivot konumu seç", "Choose pivot position");
  trigger.title = title;
  trigger.setAttribute("aria-label", title);
  trigger.setAttribute("aria-haspopup", "dialog");
  const mark = element("span", "pivot-mark");
  mark.setAttribute("aria-hidden", "true");
  trigger.append(mark);
  const popover = element("div", "pivot-popover");
  popover.id = "fairy-pivot-" + ++fieldSequence;
  popover.setAttribute("popover", "auto");
  popover.setAttribute("role", "dialog");
  popover.setAttribute("aria-label", label);
  trigger.setAttribute("popovertarget", popover.id);
  const presets = element("div", "pivot-presets");
  presets.setAttribute("role", "group");
  presets.setAttribute("aria-label", t("Hazır pivot konumları", "Pivot presets"));
  const positions = [
    [0, 0, t("Sol üst", "Top left")], [.5, 0, t("Üst orta", "Top")], [1, 0, t("Sağ üst", "Top right")],
    [0, .5, t("Sol orta", "Middle left")], [.5, .5, t("Merkez", "Center")], [1, .5, t("Sağ orta", "Middle right")],
    [0, 1, t("Sol alt", "Bottom left")], [.5, 1, t("Alt orta", "Bottom")], [1, 1, t("Sağ alt", "Bottom right")],
  ];
  function showPoint(point, x, y) {
    point.style.setProperty("--pivot-x", Math.min(1, Math.max(0, x)) * 100 + "%");
    point.style.setProperty("--pivot-y", Math.min(1, Math.max(0, y)) * 100 + "%");
  }
  const buttons = positions.map(([x, y, title]) => {
    const preset = element("button", "pivot-preset");
    preset.type = "button";
    preset.disabled = !canEdit;
    preset.title = title;
    preset.setAttribute("aria-label", title);
    preset.dataset.pivotPreset = [x, y].join(",");
    const point = element("span", "pivot-mark");
    point.setAttribute("aria-hidden", "true");
    showPoint(point, x, y);
    preset.append(point);
    preset.addEventListener("click", () => {
      inputs[0].value = String(x);
      inputs[1].value = String(y);
      commit();
      popover.hidePopover?.();
    });
    presets.append(preset);
    return preset;
  });
  function sync() {
    const point = inputs.map((input) => Number(input.value || input.placeholder));
    showPoint(mark, ...point);
    buttons.forEach((preset, index) => preset.setAttribute("aria-pressed",
      String(point[0] === positions[index][0] && point[1] === positions[index][1])));
  }
  popover.append(presets);
  control.append(body, trigger, popover);
  sync();
  return { control, sync };
}

function tupleInput(label, tuple, value, set, reset, canEdit, {
  attribute, preview, inheritedKey, increment, pivot = false, pivotTemplate, keepAspect = false,
} = {}) {
  let values = value === undefined ? [] : value.split(",");
  if (value !== undefined && (values.length !== tuple.labels.length || values.some(part => !numericLiteral(part.trim())))) return null;
  const body = element("div", "tuple-fields");
  if (inheritedKey) body.dataset.inheritedSize = inheritedKey;
  const captions = [];
  const inputs = tuple.labels.map((axis, index) => {
    const slot = element("div", "tuple-input");
    const input = element("input", "field-input");
    input.type = "number";
    input.step = "any";
    if (tuple.minimums?.[index] !== undefined) input.min = tuple.minimums[index];
    input.value = values[index]?.trim() ?? "";
    input.placeholder = tuple.defaults?.[index] ?? "—";
    input.setAttribute("aria-label", label + " · " + axis);
    input.disabled = !canEdit;
    const caption = element("label", "tuple-caption", axis);
    captions.push(caption);
    slot.append(caption, input);
    body.append(slot);
    return input;
  });
  const read = () => {
    const parts = inputs.map((item, index) => {
      if (!item.validity.valid || item.value === "" && values[index]?.trim()) return undefined;
      if (item.value === values[index]?.trim()) return values[index];
      return item.value || item.dataset.inheritedValue || tuple.defaults?.[index];
    });
    if (!parts.every((part) => part !== undefined && numericLiteral(part.trim()))) return invalidNumber;
    if (pivot && values.length && parts.every((part, index) => Number(part) === Number(values[index]))) return values.join(",");
    return parts.join(",");
  };
  const write = (next, baseline) => {
    const settled = (result) => {
      if (result === false) return false;
      values = next.split(",");
      delete body.dataset.inheritedSize;
      return result;
    };
    const written = set(next, baseline);
    return written?.then ? written.then(settled) : settled(written);
  };
  let aspectBasis;
  const normalize = keepAspect ? (next, axis, baseline) => {
    if (axis !== 0 && axis !== 1 || typeof baseline !== "string") return next;
    const base = baseline.split(",").map(Number);
    if (base.every((value) => Number.isFinite(value) && value > 0)) aspectBasis = base;
    if (!aspectBasis) return next;
    const parts = next.split(",");
    const other = 1 - axis;
    const coupled = Number(parts[axis]) * (aspectBasis[other] / aspectBasis[axis]);
    if (!Number.isFinite(coupled)) return next;
    parts[other] = String(Number(coupled.toFixed(6)));
    inputs[other].value = parts[other];
    return parts.join(",");
  } : undefined;
  const edit = bindNumberEdit(inputs, { attribute, read, write, preview, normalize, sync: () => picker?.sync() });
  const picker = pivot ? pivotControl(label, body, inputs, edit.commit, canEdit) : null;
  const row = field(label, picker?.control ?? body, reset, inputs[0]);
  inputs.forEach((input, index) => {
    if (!input.id) input.id = "fairy-field-" + ++fieldSequence;
    captions[index].htmlFor = input.id;
    enableNumberScrub(input, captions[index], edit, Array.isArray(increment) ? increment[index] : increment);
  });
  if (pivotTemplate) void pivotTemplate.then((attrs) => {
    const inherited = attrs?.pivot?.split(",");
    if (!row.isConnected || values.length || inherited?.length !== 2 || inherited.some((axis) => !numericLiteral(axis.trim()))) return;
    inputs.forEach((input, index) => {
      const coordinate = inherited[index].trim();
      input.dataset.inheritedValue = coordinate;
      input.placeholder = coordinate;
      if (numberEdit !== edit && input.value === "") input.value = coordinate;
    });
    edit.refresh();
    if (numberEdit === edit) {
      edit.update();
      if (edit.hasValue() && preview) {
        edit.operations = preview(read());
        queueNumberPreview();
      }
    }
    picker?.sync();
  });
  return row;
}

function setInspectorPivot(node, template, value) {
  if (!template || value === null || node.attrs.anchor !== undefined) return prepareSet(node.key, "pivot", value);
  const component = current;
  return template.then((inherited) => {
    if (current !== component) return false;
    const live = findNode(effectiveRoot(), node.key);
    if (!live) return false;
    const anchor = inherited?.anchor;
    if (!["true", "1"].includes(anchor) || live.attrs.anchor !== undefined || live.attrs.pivot !== undefined) {
      return prepareSet(node.key, "pivot", value);
    }
    const before = draftState();
    if (!prepareSet(node.key, "pivot", value, undefined, false)) return false;
    prepareSet(node.key, "anchor", anchor, undefined, false);
    recordDraft(before);
    return true;
  });
}

function tintInput(label, value, set, reset, canEdit, actualDefault) {
  const group = element("div", "color-field");
  const raw = element("input", "field-input");
  const picker = element("input", "color-picker");
  raw.value = value ?? actualDefault ?? "";
  picker.type = "color";
  picker.setAttribute("aria-label", t(`${label} seç`, `Choose ${label}`));
  const defaultRgb = sourceColor(actualDefault)?.rgb ?? "#ffffff";
  picker.value = sourceColor(value)?.rgb ?? defaultRgb;
  raw.disabled = picker.disabled = !canEdit;
  raw.addEventListener("change", () => {
    set(raw.value);
    picker.value = sourceColor(raw.value)?.rgb ?? defaultRgb;
  });
  picker.addEventListener("change", () => {
    const previous = sourceColor(raw.value);
    raw.value = (previous?.prefix ?? "#") + (previous?.alpha ?? "") + picker.value.slice(1);
    set(raw.value);
  });
  group.append(raw, picker);
  return field(label, group, reset, raw);
}

function knownFieldDefault(node, attribute) {
  const geometry = { rotation: "0", alpha: "1", visible: "true", touchable: "true", grayed: "false", anchor: "false", blend: "normal" };
  if (Object.hasOwn(geometry, attribute)) return geometry[attribute];
  const text = ["text", "richtext", "inputtext"].includes(node.tag);
  const image = ["image", "loader", "movieclip"].includes(node.tag);
  const list = ["list", "tree"].includes(node.tag);
  if (["align", "vAlign"].includes(attribute) && (text || image || list)) return attribute === "align" ? "left" : "top";
  if (attribute === "font" && text) return catalog.settings?.Common?.font || "Arial";
  if (attribute === "fontSize" && text) return String(catalog.settings?.Common?.fontSize ?? 12);
  if (attribute === "color") return text ? catalog.settings?.Common?.textColor || "#000000" : image ? "#ffffff" : undefined;
  if (attribute === "autoSize" && node.tag === "text") return "both";
  if (attribute === "autoSize" && node.tag === "loader") return "false";
  if (attribute === "selectionMode" && list) return "single";
  if (attribute === "layout" && list) return "column";
  if (attribute === "treeView") return String(node.tag === "tree");
  if (attribute === "clickToExpand") return "0";
  if (attribute === "indent") return "30";
  if (attribute === "overflow" && (list || node.tag === "component")) return "visible";
  if (attribute === "scrollBar") return catalog.settings?.Common?.scrollBars?.defaultDisplay ?? "visible";
  if (attribute === "scroll" && list) return ["row", "flow_vt", "pagination"].includes(node.attrs.layout) ? "horizontal" : "vertical";
  if (attribute === "scroll" && node.tag === "component") return "vertical";
  if (attribute === "pageController") return "";
  if (attribute === "target" && node.tag === "relation") return "";
  if (attribute === "selected" && node.tag === "controller") return "0";
  if (attribute === "frameRate" && node.tag === "transition") return "24";
  if (attribute === "mode" && node.tag === "Button") return "Common";
  if (attribute === "downEffect" && node.tag === "Button") return "none";
  if (["singleLine", "bold", "italic", "underline", "checked", "shrinkOnly", "autoPlay", "password"].includes(attribute)) return "false";
  if (attribute === "playing" || attribute === "fillClockwise") return "true";
  if (image && ["fill", "flip", "fillMethod"].includes(attribute)) return "none";
}

function scrollMotionFields(node, updateNode, canEdit) {
  const flags = Number(node.attrs.scrollBarFlags) | 0;
  const settings = catalog.settings?.Common ?? catalog.settings?.["Common.json"];
  const values = scrollMotionOptions(flags, settings);
  const write = (mask, value) => {
    const next = (flags & ~mask) | value;
    updateNode("scrollBarFlags", next ? String(next) : null);
    renderInspector();
  };
  const choices = [["true", t("Evet", "Yes")], ["false", t("Hayır", "No")]];
  return [
    [t("İçeriği sürükle", "Drag content"), "touch", 16, 32],
    [t("Sınırda geri sekme", "Bounce at edges"), "bounce", 64, 128],
    [t("Kaydırma ataleti", "Scroll inertia"), "inertia", 0, 256],
    [t("Sayfa kipi", "Page mode"), "pageMode", 8, 0],
    [t("Öğeye oturt", "Snap to item"), "snap", 2, 0],
  ].map(([label, name, on, off]) => {
    const mask = on | off;
    const reset = canEdit && on && off && (flags & mask) ? () => write(mask, 0) : null;
    return choiceInput(label, choices, String(values[name]), (next) => write(mask, next === "true" ? on : off), reset, canEdit);
  });
}

function treeLevelOptions(rows, row) {
  const branch = treeBranch(rows, row);
  const previous = rows[row.order - 1];
  const deepest = Math.max(...branch.map((item) => item.level));
  const max = Math.min(255 - deepest + row.level, previous ? previous.level + 1 : 0);
  const result = new Map();
  for (let level = 0; level <= max; level++) {
    const delta = level - row.level;
    const changed = new Map(branch.map(({ item, level }) => [item.key, String(level + delta)]));
    const adjusted = treeRows(rows.map(({ item }) => changed.has(item.key) ?
      { ...item, attrs: { ...item.attrs, level: changed.get(item.key) } } : item));
    if (adjusted.every((next, index) => changed.has(next.item.key) ? next.level === next.sourceLevel :
      next.level === rows[index].level && next.parent?.item.key === rows[index].parent?.item.key)) {
      result.set(String(level), changed);
    }
  }
  return result;
}

function propertyInput(node, attribute, change, context) {
  const value = node.attrs[attribute];
  const transitionItem = node.tag === "item" && context.parent?.tag === "transition";
  const treeItem = context.treeItem;
  const actualDefault = treeItem && attribute === "isFolder" ? String(treeItem.folder) :
    treeItem && attribute === "url" ? context.parent.attrs.defaultItem :
    transitionItem && attribute === "target" ? "" :
    attribute === "anchor" && context.anchorDefault !== undefined ? context.anchorDefault :
      nativeExtensionDefault(node, attribute, context.extensionPart) ?? knownFieldDefault(node, attribute);
  const inspectorLabel = {
    tooltips: t("Araç ipuçları", "Tooltips"), customData: t("Özel veri", "Custom data"),
    filterData: t("Filtre verisi", "Filter data"), colorFilter: t("Renk filtresi", "Color filter"),
  }[attribute];
  const label = transitionItem && attribute === "time" ? t("Başlangıç karesi", "Start frame") :
    transitionItem && attribute === "duration" ? t("Süre (kare)", "Duration (frames)") :
      node.tag === "ComboBox" && attribute === "direction" ? fieldLabels.popupDirection : fieldLabels[attribute] || inspectorLabel || attribute;
  const canEdit = editable() && isCanvasEdit() && attribute !== "id" &&
    !(attribute === "treeView" && node.tag === "tree");
  const set = (next, baseline) => canEdit && change(attribute, next, baseline);
  const preview = (next, baseline) => context.numberPreview?.(attribute, next, baseline) ?? [{ key: node.key, attribute, value: next }];
  const reset = value !== undefined && canEdit ? () => { set(null); renderInspector(); } : null;
  if (treeItem && attribute === "level") {
    const choices = [...context.treeLevels.keys()].map((level) => [level, level]);
    return choiceInput(label, choices, String(treeItem.level), set, null, canEdit);
  }
  if (attribute === "scrollBarRes") {
    const [vertical = "", horizontal = ""] = value?.split(",") ?? [];
    const branch = $("branch").value || currentResource()?.branch || "";
    const choices = [...new Map(catalog.resources.filter((resource) => resource.extension === "ScrollBar" &&
      (!resource.branch || resource.branch === branch)).map((resource) => [nativeUrl(resource), resource.name + " · " + resource.packageName]))];
    const project = catalog.settings?.Common?.scrollBars ?? {};
    const fragment = document.createDocumentFragment();
    for (const [axis, source, title] of [
      ["vertical", vertical, t("Dikey çubuk", "Vertical scroll bar")],
      ["horizontal", horizontal, t("Yatay çubuk", "Horizontal scroll bar")],
    ]) {
      const inherited = project[axis] || "";
      const actual = source || inherited;
      const selected = nativeUrl(resourceFromUrl(actual, branch)) || actual;
      const write = (next) => {
        const refs = axis === "vertical" ? [next, horizontal] : [vertical, next];
        set(refs.some(Boolean) ? refs.join(",") : null);
        renderInspector();
      };
      const empty = inherited ? t("Proje kaynağına dön", "Use project resource") : t("Çubuk yok", "No scroll bar");
      fragment.append(choiceInput(title, [["", empty], ...choices], selected, write,
        source && canEdit ? () => write("") : null, canEdit));
    }
    return fragment;
  }
  if (paintReference.has(attribute)) {
    const body = element("div", "asset-field");
    const address = value ?? actualDefault;
    const resource = resourceFromUrl(address);
    const preview = element(resource?.kind === "image" ? "img" : "span", "asset-thumb");
    if (preview.tagName === "IMG") { preview.src = assetUrl(resource.path); preview.alt = ""; }
    const pick = element("button", "field-input", resource?.name || (attribute === "font" && value === undefined && address?.startsWith("ui://") ? "Arial" : address) || t("Kaynak seç", "Choose resource"));
    pick.type = "button";
    pick.title = [resource?.name, address].filter(Boolean).join(" · ") || t("Kaynak seç", "Choose resource");
    pick.disabled = !canEdit;
    pick.addEventListener("click", () => pickResource(label, treeItem && attribute === "url" ? "defaultItem" : attribute, value ?? "", (next) => {
      if (attribute === "dropdown") return setDropdownTemplate(next, set);
      set(next); renderInspector();
    }));
    body.append(preview, pick);
    if (resource?.kind === "image") body.append(button(t("Görsel kaynağını aç", "Open image resource"), () => openImageSource(resource), "image", "icon"));
    return field(label, body, reset, pick);
  }
  const choices = fieldChoices(node, attribute, context)?.filter(([key]) =>
    attribute !== "isFolder" || !treeItem?.children.length || key !== "false");
  if (choices) {
    if (attribute === "anchor" && value === undefined && context.pivotTemplate) {
      const row = choiceInput(label, choices, undefined, set, null, false, actualDefault);
      void context.pivotTemplate.then((attrs) => {
        if (!row.isConnected) return;
        const anchorDefault = String(["true", "1"].includes(attrs?.anchor));
        row.replaceWith(propertyInput(node, attribute, change, { ...context, anchorDefault, pivotTemplate: undefined }));
      });
      return row;
    }
    const inherited = attribute === "scrollBar" && value === "default" && actualDefault ? actualDefault : value;
    return choiceInput(label, choices, inherited, (next) => {
      set(next);
      if (["controller", "objectId", "fillMethod", "type", "overflow", "treeView", "isFolder", "level"].includes(attribute) ||
          transitionItem && attribute === "target") renderInspector();
    }, reset, canEdit, actualDefault);
  }
  if (Object.hasOwn(tupleFields, attribute)) {
    const tuple = tupleFields[attribute];
    const row = tupleInput(label, attribute === "size" ? { ...tuple, minimums: [0, 0] } : tuple, value, set, reset, canEdit, {
      attribute, preview,
      inheritedKey: attribute === "size" && value === undefined ? node.key : undefined,
      increment: attribute === "pivot" || attribute === "scale" ? .01 : 1,
      pivot: attribute === "pivot",
      pivotTemplate: attribute === "pivot" ? context.pivotTemplate : undefined,
      keepAspect: attribute === "size" && context.keepAspect,
    });
    if (row) return row;
  }
  if (colorFields.has(attribute)) return tintInput(label, value, set, reset, canEdit, actualDefault);
  const multiline = ["text", "tooltips", "customData"].includes(attribute) ||
    (["title", "selectedTitle", "pages"].includes(attribute) && value?.includes("\n"));
  const control = element(multiline ? "textarea" : "input", "field-input");
  const numeric = numericField(node, attribute, context.parent) && (value === undefined || numericLiteral(value));
  const limits = nativeExtensionNumber(node, attribute);
  const rangeField = ["value", "max"].includes(attribute) ? context.rangeEditor : undefined;
  const boundedValue = rangeField && attribute === "value";
  if (numeric) {
    control.type = "number";
    control.step = "any";
    if (transitionItem && ["time", "duration"].includes(attribute) || node.tag === "transition" && attribute === "frameRate") {
      control.min = attribute === "frameRate" ? "1" : "0";
      control.step = "1";
    }
    if (attribute === "indent" && isTreeList(node)) {
      control.min = "0";
      control.step = "1";
    }
    if (limits) {
      control.min = String(limits.min);
      control.max = String(limits.max);
      control.step = "1";
    }
  }
  control.value = value ?? actualDefault ?? "";
  control.disabled = !canEdit;
  const row = field(label, control, reset);
  if (numeric) {
    const increment = ["alpha", "downEffectValue", "delay", "duration", "autoPlayDelay"].includes(attribute) ? .01 : 1;
    const edit = bindNumberEdit([control], {
      attribute, preview, write: set,
      read: () => {
        const raw = control.value;
        const value = boundedValue && control.validity.rangeOverflow && numericLiteral(raw) && Number.isInteger(Number(raw))
          ? raw : readNumber(control);
        return limits && value !== invalidNumber ? String(Number(value)) : value;
      },
      normalize: boundedValue ? (value) => {
        const bounded = rangeField.normalize(value);
        if (value !== bounded) control.value = bounded;
        return bounded;
      } : undefined,
      sync: rangeField ? () => rangeField.sync(attribute, numberEdit === edit ? edit.operations : null) : undefined,
    });
    rangeField?.register(attribute, control, edit.refresh);
    enableNumberScrub(control, row.firstElementChild, edit, increment);
  } else control.addEventListener("change", () => {
    if (limits && control.value !== "" && (!numericLiteral(control.value) || !Number.isInteger(Number(control.value)) ||
        Number(control.value) < limits.min || Number(control.value) > limits.max)) return;
    set(limits ? control.value === "" ? null : String(Number(control.value)) : control.value);
    if (["pages", "customData", "remark"].includes(attribute)) renderInspector();
  });
  return row;
}

async function setDropdownTemplate(address, set) {
  if (address) {
    const snapshot = current;
    const resource = resourceFromUrl(address);
    if (!snapshot || resource?.kind !== "component" || resource.path === snapshot.path) {
      status(t("Paket kütüphanesinden geçerli bir açılır liste bileşeni seç.", "Choose a valid dropdown component from the package library."), true);
      return;
    }
    try {
      const { root } = await loadComponent(resource.path, snapshot.revision);
      if (current !== snapshot) return;
      if (!child(root, "displayList")?.children.some(({ tag, attrs }) => ["list", "tree"].includes(tag) && attrs.name === "list")) {
        status(t("Açılır liste şablonunda adı “list” olan bir liste gerekli.", "The dropdown template needs a list named “list”."), true);
        return;
      }
    } catch (error) {
      if (current === snapshot) status(error.message, true);
      return;
    }
  }
  set(address || null);
  renderInspector();
}

function rangeInstanceFields(existing, patch) {
  const attrs = { ...initialRangeValues, ...existing };
  for (const [attribute, value] of Object.entries(patch)) {
    if (value !== null) attrs[attribute] = value;
    else if (Object.hasOwn(initialRangeValues, attribute)) attrs[attribute] = initialRangeValues[attribute];
    else delete attrs[attribute];
  }
  if (attrs.min === "0") delete attrs.min;
  return Object.entries(attrs).every(([name, setting]) => setting === initialRangeValues[name]) ? {} : attrs;
}

function editRangeInstance(node, metadata, type) {
  const declared = metadata && !metadata.key.endsWith(":draft");
  const target = declared ? { key: metadata.key } : { key: node.key, adapter: type };
  const source = declared ? findNode(current.root, target.key)?.attrs ?? metadata.attrs : undefined;
  const fields = new Map();
  const read = () => {
    if (!declared) return inserts.get(target.key + ":" + type)?.attrs ?? {};
    return Object.fromEntries(["value", "max"].map((attribute) => {
      const pending = draft.get(target.key + ":" + attribute);
      return [attribute, pending ? pending.value : source[attribute]];
    }));
  };
  const fieldValue = (attrs, attribute) => attrs[attribute] ?? (declared ? "0" : initialRangeValues[attribute]);
  const maximum = (attrs) => {
    const value = Number(fieldValue(attrs, "max"));
    return Number.isFinite(value) ? Math.floor(value) : 0;
  };
  function edits(attribute, value) {
    const existing = read();
    const patch = { [attribute]: value };
    if (["value", "max"].includes(attribute)) {
      const next = { ...existing, ...patch };
      const cap = maximum(next);
      if (Number(fieldValue(next, "value")) > cap) patch.value = String(cap);
    }
    if (declared) return Object.entries(patch).map(([attribute, value]) => ({ ...target, attribute, value }));
    const next = rangeInstanceFields(existing, patch);
    const attrs = new Set([...Object.keys(existing), ...Object.keys(next)]);
    return [...attrs].filter((name) => existing[name] !== next[name])
      .map((attribute) => ({ ...target, attribute, value: next[attribute] ?? null }));
  }
  function sync(edited, temporary) {
    const attrs = { ...read() };
    for (const { attribute, value } of temporary ?? []) attrs[attribute] = value;
    for (const [attribute, { input, refresh }] of fields) {
      if (attribute === "value") input.max = String(maximum(attrs));
      if (temporary && attribute === edited) continue;
      input.value = fieldValue(attrs, attribute);
      refresh();
    }
  }
  return {
    normalize: (value) => String(Math.min(Number(value), maximum(read()))),
    edits, sync,
    register(attribute, input, refresh) {
      fields.set(attribute, { input, refresh });
      sync();
    },
    write(attribute, value) {
      const before = draftState();
      let changed = false;
      for (const operation of edits(attribute, value)) {
        changed = prepareSet(operation.key, operation.attribute, operation.value, operation.adapter, false) || changed;
      }
      if (changed) recordDraft(before);
      return changed;
    },
  };
}

function comboBoxItemSection(node, metadata, context, canEdit) {
  const siblings = metadata?.children ?? [];
  const rows = siblings.filter(({ tag }) => tag === "item");
  const panels = rows.map((row, index) => {
    const details = element("details");
    const rowLabel = (title, value) => title || value || t(`Öğe ${index + 1}`, `Item ${index + 1}`);
    const caption = element("summary", "", rowLabel(row.attrs.title, row.attrs.value));
    const fields = element("div", "property-stack");
    const rowContext = { ...context, parent: metadata };
    fields.append(...propertyFields.ComboBoxItem.map((attribute) => propertyInput(row, attribute, (name, value) => {
      if (!prepareSet(row.key, name, value)) return;
      if (value === null) delete row.attrs[name]; else row.attrs[name] = value;
      caption.textContent = rowLabel(row.attrs.title, row.attrs.value);
    }, rowContext)));
    details.append(caption, fields);
    if (!canEdit) return details;

    const actions = element("div", "property-actions");
    const up = button(t("Yukarı taşı", "Move up"), () => structural({ type: "move", key: row.key, before: rows[index - 1].key }), "up", "icon");
    const down = button(t("Aşağı taşı", "Move down"), () => {
      const following = siblings.indexOf(rows[index + 1]);
      return structural({ type: "move", key: row.key, before: siblings[following + 1]?.key ?? null });
    }, "down", "icon");
    up.disabled = index === 0;
    down.disabled = index === rows.length - 1;
    const remove = button(t("Öğeyi kaldır", "Remove item"), () => {
      dialog(t("Öğeyi kaldır", "Remove item"), [
        element("p", "", t(`${caption.textContent} açılır listeden çıkarılacak.`, `${caption.textContent} will be removed from the dropdown.`)),
        button(t("Kaldır", "Remove"), () => { $("dialog").close(); structural({ type: "remove", key: row.key }); }, "delete", "primary"),
      ]);
    }, "delete", "icon");
    actions.append(up, down, remove);
    if (row.attrs.title && rows.find(({ attrs }) => attrs.title === row.attrs.title) === row) {
      actions.append(button(t("Başlangıç başlığı yap", "Use as starting title"), () => {
        if (prepareSet(metadata.key, "title", row.attrs.title)) renderInspector();
      }, null, "quiet"));
    }
    details.append(actions);
    return details;
  });

  if (!panels.length) panels.push(element("p", "empty-note", t("Bu örnekte kayıtlı öğe yok.", "This instance has no authored items.")));
  if (canEdit) panels.push(button(t("Öğe ekle", "Add item"), () => {
    if (hasDraft()) { status(t("Önce özellik değişikliklerini kaydet.", "Save the property changes first."), true); return; }
    const title = element("input", "field-input");
    const value = element("input", "field-input");
    const add = button(t("Ekle", "Add"), () => {
      const item = xmlTag("item", { title: title.value, value: value.value });
      $("dialog").close();
      structural({ type: "insert", key: metadata?.key ?? node.key, xml: metadata ? item : xmlTag("ComboBox", {}, item) });
    }, "plus", "primary");
    dialog(t("Açılır listeye öğe ekle", "Add dropdown item"), [field(fieldLabels.title, title), field(fieldLabels.value, value), add]);
    title.focus();
  }, "plus"));
  return section(t("Açılır liste öğeleri", "Dropdown items"), panels);
}

const typedTransitionValues = new Set(["Shake", "Sound", "Transition"]);

function transitionValueFields(node, root, parent, context) {
  const canEdit = editable() && isCanvasEdit();
  const key = node.key;
  const value = node.attrs.value;
  const write = (value) => prepareSet(key, "value", value);
  const preview = (value) => [{ key, attribute: "value", value }];
  const reset = value === undefined || !canEdit ? null : () => { write(null); renderInspector(); };
  const number = (name, value, { min, max, step, fallback, disabled, hint }) => {
    const input = element("input", "field-input");
    input.type = "number";
    input.min = min;
    if (max !== undefined) input.max = max;
    input.step = step;
    input.value = value === undefined || value === "" ? fallback : value;
    input.placeholder = fallback;
    input.disabled = !canEdit || disabled;
    if (hint) input.title = hint;
    const row = field(name, input);
    const edit = bindNumberEdit([input], {
      attribute: "value", read: () => readNumber(input),
      write: (next) => write(valueWithPart(1, next)), preview: (next) => preview(valueWithPart(1, next)),
    });
    enableNumberScrub(input, row.firstElementChild, edit);
    return row;
  };
  const [first, second] = (value ?? "").split(",");
  function valueWithPart(index, next) {
    const currentValue = draft.has(key + ":value") ? draft.get(key + ":value").value : node.attrs.value;
    const parts = (currentValue ?? "").split(",");
    parts[index] = next || "";
    if (parts.at(-1) === "" && parts.length > 1) parts.pop();
    return parts[0] ? parts.join(",") : null;
  }
  function writePart(index, next) {
    if (!next?.includes(",")) write(valueWithPart(index, next));
  }
  if (node.attrs.type === "Shake") {
    const tuple = { labels: [t("Genlik", "Amplitude"), t("Süre (sn)", "Duration (s)")], defaults: ["0", "0.3"], minimums: [0, 0] };
    const data = value === undefined ? undefined : [first || "0", second || "0.3"].join(",");
    return [tupleInput(t("Sarsıntı", "Shake"), tuple, data, write, reset, canEdit, { attribute: "value", preview, increment: [1, .01] }) ||
      propertyInput(node, "value", (_, value) => write(value), context)];
  }
  if (node.attrs.type === "Sound") {
    const sound = propertyInput({ tag: "item", attrs: { sound: first || undefined } }, "sound", (_, url) => writePart(0, url), context);
    return [sound, number(t("Ses düzeyi (%)", "Volume (%)"), second,
      { min: "0", max: "100", step: "any", fallback: "100", disabled: !first })];
  }
  const selector = element("div");
  const label = t("Çağrılan geçiş", "Called transition");
  const show = (owner) => {
    const choices = (owner?.children ?? []).filter((entry) => entry.tag === "transition" && entry.attrs.name &&
      (owner !== root || entry.key !== parent.key)).map((entry) => [entry.attrs.name, entry.attrs.name]);
    selector.replaceChildren(choiceInput(label, choices, first || undefined, (name) => { writePart(0, name); renderInspector(); }, reset, canEdit && !!choices.length));
  };
  if (!node.attrs.target) show(root);
  else {
    const instance = child(root, "displayList")?.children.find((entry) => entry.attrs.id === node.attrs.target);
    const reference = instance?.tag === "component" && referencedComponent(instance);
    show(null);
    if (reference?.kind === "component") loadComponent(reference.path, current.revision).then((result) => {
      if (selector.isConnected) show(result.root);
    }).catch(() => {});
  }
  return [selector, number(t("Oynatma sayısı", "Play count"), second, { min: "-1", step: "1", fallback: "1", disabled: !first,
    hint: t("−1 sürekli oynatır, 0 durdurur.", "−1 loops, 0 stops.") })];
}

function section(title, items) {
  const node = element("section", "property-section");
  const stack = element("div", "property-stack");
  stack.append(...items);
  node.append(element("h3", "", title), stack);
  return node;
}

const collapsedPropertySections = new Set();

function showInspectorPanels(target, panels) {
  for (const panel of panels) {
    const heading = panel.firstElementChild;
    if (!panel.classList.contains("property-section") || heading?.tagName !== "H3") continue;
    const title = heading.textContent;
    const fold = element("details", "property-fold");
    fold.open = !collapsedPropertySections.has(title);
    fold.append(element("summary", "", title), ...[...panel.children].slice(1));
    fold.addEventListener("toggle", () => {
      if (!fold.isConnected) return;
      if (fold.open) collapsedPropertySections.delete(title); else collapsedPropertySections.add(title);
    });
    panel.replaceChildren(fold);
  }
  target.replaceChildren(...panels);
}

function exportedControllerSection(node, resource, canEdit) {
  const stack = element("div", "property-stack");
  const panel = section(playSession ? t("Örnek denetimleri", "Instance controls") : t("Özel özellikler", "Custom properties"), [stack]);
  panel.hidden = true;
  const owner = current;
  loadComponent(resource.path, owner.revision).then(({ root }) => {
    if (!stack.isConnected || current !== owner) return;
    const attribute = Object.hasOwn(node.attrs, "controllers") ? "controllers" : "controller";
    const tokens = (node.attrs[attribute] || "").split(",");
    const overrides = new Map();
    for (let i = 0; i + 1 < tokens.length; i += 2) overrides.set(tokens[i], tokens[i + 1]);
    const scope = "root/" + node.key;
    for (const controller of root.children.filter(({ tag, attrs }) => tag === "controller" && ["true", "1"].includes(attrs.exported))) {
      const { attrs, pages, selectedId } = readController(controller);
      if (!pages.length) continue;
      const label = attrs.alias || attrs.name;
      const choices = pages.map(({ id, name }, index) => [id, name || id || String(index)]);
      const value = overrides.get(attrs.name) ?? selectedId ?? pages[0].id;
      if (playSession) {
        const key = controllerKey(scope, attrs.name);
        const select = options(choices, value);
        const empty = element("option", "", t("Etkin sayfa yok", "No active page"));
        empty.value = "";
        empty.disabled = empty.hidden = true;
        select.prepend(empty);
        select.dataset.instanceScope = scope;
        select.dataset.instanceController = attrs.name;
        select.addEventListener("change", () => {
          if (!playSession || !select.isConnected || current !== owner || !select.value) return;
          previewInteractions.set(key, { type: "page", value: select.value });
          void drawPreview();
        });
        const row = field(label, select);
        row.title = attrs.name;
        stack.append(row);
        continue;
      }
      const write = (value) => {
        if (value === null) overrides.delete(attrs.name); else overrides.set(attrs.name, value);
        prepareSet(node.key, attribute, overrides.size ? [...overrides].flat().join(",") : null);
        renderInspector();
      };
      const reset = canEdit && overrides.has(attrs.name) ? () => write(null) : null;
      const row = choiceInput(label, choices, value, write, reset, canEdit);
      row.title = attrs.name;
      stack.append(row);
    }
    panel.hidden = !stack.childElementCount;
    syncInstanceControllerFields();
  }).catch(() => {});
  return panel;
}

function syncInstanceControllerFields() {
  if (!playSession) return;
  for (const select of $("inspector").querySelectorAll("[data-instance-controller]")) {
    const { instanceScope, instanceController } = select.dataset;
    const live = previewControllerPage($("scene"), instanceScope, instanceController);
    const value = live === undefined ? previewInteractions.get(controllerKey(instanceScope, instanceController))?.value : live;
    if (value !== undefined && select.value !== (value ?? "")) select.value = value ?? "";
  }
}

const relationRules = [
  "left-left", "left-center", "left-right", "center-center", "right-left", "right-center", "right-right",
  "top-top", "top-middle", "top-bottom", "middle-middle", "bottom-top", "bottom-middle", "bottom-bottom",
  "width-width", "height-height", "leftext-left", "leftext-right", "rightext-left", "rightext-right",
  "topext-top", "topext-bottom", "bottomext-top", "bottomext-bottom",
].flatMap((rule) => [[rule, rule], [rule + "%", rule + " %"]]);

function relationsSection(node, root, canEdit) {
  const relations = node.children.filter(({ tag }) => tag === "relation");
  const siblings = child(root, "displayList")?.children ?? [];
  const targets = siblings.filter((entry) => entry !== node && entry.attrs.id).map(({ attrs }) => [attrs.id, attrs.name || attrs.id]);
  if (node.key !== "0") targets.unshift(["", t("Kapsayıcı", "Container")]);
  const available = canEdit && (node.key === "0" || siblings.includes(node))
    ? targets.filter(([id]) => !relations.some((relation) => (relation.attrs.target ?? "") === id)) : [];
  if (!relations.length && !available.length) return null;
  const rows = relations.map((relation) => {
    const row = element("div", "relation-fields");
    const setRules = (rules) => {
      prepareSet(relation.key, "sidePair", [...new Set(rules.filter(Boolean))].join(","));
      renderInspector();
    };
    const label = t("Hedef", "Target");
    row.append(choiceInput(label, targets, relation.attrs.target ?? "", (value) => prepareSet(relation.key, "target", value), null, canEdit));
    const rules = (relation.attrs.sidePair ?? "").split(",").filter(Boolean);
    rules.forEach((rule, index) => row.append(choiceInput(t("Bağlantı", "Relation"), relationRules, rule, (value) => {
      setRules(rules.map((entry, position) => position === index ? value : entry));
    }, canEdit ? () => setRules(rules.filter((_, position) => position !== index)) : null, canEdit)));
    if (canEdit) {
      const add = options([["", t("Bağlantı ekle", "Add relation rule")], ...relationRules.filter(([rule]) => !rules.includes(rule))], "", t("Bağlantı ekle", "Add relation rule"));
      add.addEventListener("change", () => { if (add.value) setRules([...rules, add.value]); });
      row.append(add);
    }
    return row;
  });
  if (available.length) rows.push(button(t("İlişki ekle", "Add relation"), () => {
    const owner = current;
    const target = options(available, available[0][0]);
    const rules = node.key === "0" ? relationRules.filter(([rule]) => /^(?:width|height|[a-z]+ext)-/.test(rule)) : relationRules;
    const rule = options(rules, node.key === "0" ? "height-height" : "left-left");
    const title = t("İlişki ekle", "Add relation");
    const submit = button(title, () => {
      $("dialog").close();
      if (current !== owner) return;
      structural({ type: "insert", key: node.key, xml: xmlTag("relation", { target: target.value, sidePair: rule.value }) });
    }, "plus", "primary");
    dialog(title, [field(t("Hedef", "Target"), target), field(t("Bağlantı", "Relation"), rule), submit]);
  }, "plus", "quiet"));
  return section(t("İlişkiler", "Relations"), rows);
}

function detailList(rows) {
  const details = element("dl", "inspector-details");
  for (const [label, value] of rows) {
    const cell = element("dd");
    if (typeof value === "string") cell.textContent = value; else cell.append(value);
    details.append(element("dt", "", label), cell);
  }
  return details;
}

const intrinsicSizeTags = new Set(["image", "component", "movieclip", "jta"]);

function syncOriginalSize(control, intrinsic) {
  const key = control.dataset.useSourceSize;
  const source = findNode(current?.root, key);
  const pending = draft.get(key + ":size");
  control.checked = source != null && (pending ? pending.value == null : source.attrs.size === undefined);
  control.disabled = control.dataset.canEdit !== "true" || !source || !intrinsic;
  control.title = intrinsic ? intrinsic.join(" × ") : t("Kaynak boyutlarına erişilemiyor.", "Source dimensions are unavailable.");
}

function inspectorSizeEdits(node, value, baseline) {
  if (node.key === "0") return numericResizeEdits(effectiveRoot(), value, baseline, { elements: previewResult?.elements });
  const source = findNode(current?.root, node.key);
  const attrs = { ...source?.attrs };
  for (const name of ["size", "xy", "pivot", "anchor", "restrictSize"]) {
    const edit = draft.get(node.key + ":" + name);
    if (edit?.value === null) delete attrs[name];
    else if (edit) attrs[name] = edit.value;
  }
  const item = previewResult?.elements.find(({ key }) => key === node.key);
  const sourceSize = previewResult?.sourceSize ?? (draft.get("0:size")?.value ?? current.root.attrs.size)?.split(",").map(Number);
  return numericResizeEdits({ ...node, attrs }, value, baseline, { item, sourceSize });
}

function setInspectorSize(node, size, baseline) {
  const before = draftState();
  const focus = document.activeElement;
  const axis = focus?.dataset.liveNumber === "size" && $("inspector").contains(focus) ? focus.dataset.numberAxis : undefined;
  let changed = false;
  for (const { key, attribute, value } of inspectorSizeEdits(node, size, baseline)) {
    changed = prepareSet(key, attribute, value, undefined, false) || changed;
  }
  if (!changed) return false;
  recordDraft(before);
  renderInspector();
  if (axis !== undefined) $("inspector").querySelector(`[data-live-number="size"][data-number-axis="${axis}"]`)?.focus({ preventScroll: true });
  return true;
}

function inspectorSizeOptions(node, canEdit, keepAspect) {
  const owner = current;
  const group = element("div", "size-options");
  const option = (label, change) => {
    const input = element("input");
    input.type = "checkbox";
    input.disabled = !canEdit;
    input.addEventListener("change", () => { if (current === owner && !input.disabled) change(input); });
    const caption = element("label", "", label);
    caption.prepend(input);
    group.append(caption);
    return input;
  };
  const size = () => previewResult?.elements.find(({ key }) => key === node.key)?.intrinsicSize;
  const original = option(t("Özgün boyut", "Original Size"), (input) => {
    const intrinsic = size();
    if (!intrinsic || !setInspectorSize(node, input.checked ? null : intrinsic.join(","))) {
      syncOriginalSize(input, intrinsic);
      return;
    }
  });
  original.dataset.useSourceSize = node.key;
  original.dataset.canEdit = String(canEdit);
  syncOriginalSize(original, size());
  const aspect = option(t("Oranı koru", "Keep Aspect"), (input) => {
    if (prepareSet(node.key, "aspect", input.checked ? "true" : null)) renderInspector();
    else input.checked = keepAspect;
  });
  aspect.checked = keepAspect;
  return group;
}

function updateInspectorDetails() {
  const rendered = $("inspector-preview-value");
  if (!rendered || !previewResult) return;
  if (rendered.dataset.controller) {
    const controller = previewResult.controllers.find(({ name }) => name === rendered.dataset.controller);
    const label = (id) => controller?.pages.find((page) => page.id === id)?.name;
    rendered.textContent = label(controller?.selected) ?? t("Sayfa tanımlı değil", "No page defined");
    const home = $("inspector-home-page");
    if (home) home.textContent = label(controller?.home ?? controller?.pages[0]?.id) ?? t("Sayfa tanımlı değil", "No page defined");
    return;
  }
  const measured = previewResult.elements.find(({ key }) => key === rendered.dataset.key);
  const bounds = measured?.bounds;
  const dimensions = rendered.dataset.key === "0" ? previewResult.containerSize ?? previewResult.size :
    bounds && [bounds.width, bounds.height];
  if (!dimensions) return;
  const format = (value) => value.toLocaleString(locale, { maximumFractionDigits: 2 });
  rendered.textContent = dimensions.map(format).join(" × ");
  const panel = $("inspector");
  const original = panel.querySelector("[data-use-source-size]");
  if (original?.dataset.useSourceSize === rendered.dataset.key) syncOriginalSize(original, measured?.intrinsicSize);
  const inherited = panel.querySelector("[data-inherited-size]");
  if (inherited?.dataset.inheritedSize === rendered.dataset.key) {
    const inheritedDimensions = original ? measured?.intrinsicSize ?? dimensions : dimensions;
    inherited.querySelectorAll("input").forEach((input, axis) => {
      if (!Number.isFinite(inheritedDimensions[axis]) || numberEdit?.inputs.includes(input)) return;
      const previous = input.dataset.inheritedValue ?? "";
      const next = String(inheritedDimensions[axis]);
      input.dataset.inheritedValue = next;
      if (input.value === previous && !Object.hasOwn(input.dataset, "scrubbing")) input.value = next;
    });
  }
  if (bounds) {
    const position = $("inspector-preview-position");
    if (position) position.textContent = [bounds.x, bounds.y].map(format).join(" / ");
    const visibility = $("inspector-preview-visibility");
    if (visibility) visibility.textContent = measured.visible ? t("Görünür", "Visible") : t("Gizli", "Hidden");
  }
}

function safeAreaSection(node, canEdit) {
  const data = safeAreaData(node.attrs.customData);
  if (!data) return null;
  const update = (key, value) => {
    const patched = patchSafeArea(data, key, value);
    if (patched === data.raw) return;
    prepareSet(node.key, "customData", patched);
    renderInspector();
  };
  const items = [
    choiceInput(t("Uygulama kipi", "Application mode"), safeAreaChoices, data.mode, (value) =>
      update("safeArea", value === null ? null : Number(value)), data.mode !== undefined && canEdit ? () => update("safeArea", null) : null, canEdit,
      node.attrs.customData?.trim() ? "0" : "1"),
  ];
  const mayHaveChildren = node.tag === "component" || node.tag === "list" || node.tag === "tree";
  if (mayHaveChildren || data.toChildren !== undefined) {
    items.push(choiceInput(t("Alt öğelere uygula", "Apply to children"), [["true", t("Evet", "Yes")], ["false", t("Hayır", "No")]], data.toChildren, (value) =>
      update("applyToChildren", value === null ? null : value === "true"),
      data.toChildren !== undefined && canEdit && mayHaveChildren ? () => update("applyToChildren", null) : null, canEdit && mayHaveChildren, "false"));
  }
  return section(t("Güvenli alan", "Safe area"), items);
}

let inspectorStrings;

function readInspectorStrings(workspaceId, revision, reload = false) {
  const key = workspaceId + ":" + revision;
  if (!reload && inspectorStrings?.key === key) return inspectorStrings.request;
  const file = (name) => json("/api/workspaces/" + encodeURIComponent(workspaceId) + "/file?" +
    new URLSearchParams({ path: "plugins/Localization/" + name, rev: revision }));
  const request = file("config.json").then(async (config) => {
    const filename = config?.localizationFile;
    if (typeof filename !== "string" || !/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\.json$/i.test(filename)) return null;
    const data = await file(filename);
    if (!Array.isArray(data)) return null;
    const strings = new Map();
    for (const entry of data) {
      if ((typeof entry?.Index !== "number" && typeof entry?.Index !== "string") || !Array.isArray(entry.Str)) continue;
      strings.set(String(entry.Index), String(entry.Str[1] ?? ""));
    }
    return strings.size ? { strings, profiles: config.inspectors ?? [{ parent: false, pattern: "*" }] } : null;
  }).catch((error) => {
    if (error.status === 404) return null;
    throw error;
  });
  inspectorStrings = { key, request };
  return request;
}

function patchLocalizationKey(data, value) {
  const { text, fields, end } = data;
  const index = fields.findIndex(({ key }) => key === "locKey");
  if (index >= 0) {
    const span = fields[index];
    if (value) return text.slice(0, span.valueStart) + JSON.stringify(value) + text.slice(span.valueEnd);
    if (fields.length === 1) return null;
    const start = index === fields.length - 1 ? span.start - 1 : span.start;
    const stop = index < fields.length - 1 ? span.end + 1 : span.end;
    return text.slice(0, start) + text.slice(stop);
  }
  if (!value) return data.raw;
  const position = fields.at(-1)?.valueEnd ?? end;
  return text.slice(0, position) + (fields.length ? "," : "") + '"locKey":' + JSON.stringify(value) + text.slice(position);
}

function localizationSection(node, canEdit) {
  const owner = current;
  const projectId = workspace.id;
  const parent = node.key === "0";
  const attribute = parent ? "remark" : "customData";
  const search = element("input", "field-input");
  search.type = "search";
  const select = element("select", "field-input");
  const english = element("textarea", "field-input");
  english.readOnly = true;
  const notice = element("p", "template-info");
  notice.hidden = true;
  const reload = button(t("Yenile", "Reload"), () => { void load(true); }, "refresh", "quiet");
  const panel = section(t("Yerelleştirme", "Localization"), [
    field(t("Ara", "Search"), search), field(t("Dize kimliği", "String ID"), select),
    field(t("İngilizce", "English"), english), reload, notice,
  ]);
  panel.hidden = true;
  let entries = [];
  let strings;
  function targetAttrs() {
    return current === owner && workspace?.id === projectId ? findNode(effectiveRoot(), node.key)?.attrs : null;
  }
  function render() {
    const attrs = targetAttrs();
    if (!attrs || !strings) return;
    const data = safeAreaData(attrs[attribute]);
    const valid = !!data && data.fields.filter(({ key }) => key === "locKey").length <= 1;
    const currentId = valid && data.values.locKey != null ? String(data.values.locKey) : "";
    const query = search.value.trim().toLocaleLowerCase(locale);
    const found = entries.filter(([id, text]) => !query || (id + " " + text).toLocaleLowerCase(locale).includes(query));
    const choices = [["", t("Yok", "None")], ...found.map(([id, text]) => [id, id + (text ? " · " + text.slice(0, 90) : "")])];
    if (currentId && !found.some(([id]) => id === currentId)) choices.push([currentId, currentId]);
    select.replaceChildren(...options(choices, currentId).children);
    select.value = currentId;
    select.disabled = !canEdit || !valid;
    english.value = strings.get(currentId) ?? "";
    notice.hidden = valid && (!currentId || strings.has(currentId));
    notice.textContent = !valid ? t("Dize kimliği için özel veri bir JSON nesnesi olmalı.", "A String ID needs a JSON object in custom data.") :
      t("Dize kimliği yerelleştirme dosyasında bulunamadı.", "The String ID is missing from the localization file.");
  }
  async function load(refresh = false) {
    reload.disabled = true;
    try {
      const data = await readInspectorStrings(projectId, owner.revision, refresh);
      if (!panel.isConnected || !targetAttrs() || !data) return;
      const name = parent ? titleOf(node) : node.attrs.name || "";
      if (!Array.isArray(data.profiles) || !data.profiles.some((profile) =>
        Boolean(profile?.parent) === parent && (!profile?.pattern || profile.pattern === "*" || name.includes(profile.pattern)))) return;
      strings = data.strings;
      entries = [...strings].sort(([a], [b]) => a.localeCompare(b, locale, { numeric: true }));
      panel.hidden = false;
      render();
    } catch {
      if (refresh && panel.isConnected) {
        notice.hidden = false;
        notice.textContent = t("Yerelleştirme verisi okunamadı.", "Localization data could not be read.");
      }
    } finally {
      reload.disabled = false;
    }
  }
  search.addEventListener("input", render);
  select.addEventListener("change", () => {
    const attrs = targetAttrs();
    if (select.disabled || !attrs || select.value && !strings?.has(select.value)) return;
    const data = safeAreaData(attrs[attribute]);
    if (!data || data.fields.filter(({ key }) => key === "locKey").length > 1 ||
        String(data.values.locKey ?? "") === select.value) return;
    if (prepareSet(node.key, attribute, patchLocalizationKey(data, select.value))) renderInspector();
  });
  void load();
  return panel;
}

function effectsSection(node, context, updateNode, canEdit, blend) {
  const attrs = node.attrs;
  const filter = attrs.colorFilter !== undefined || ["color", "1"].includes(attrs.filter) ? "color" : attrs.filter ?? "none";
  const controls = blend ? [propertyInput(node, "blend", updateNode, context)] : [];
  controls.push(choiceInput(t("Filtre", "Filter"), [["none", t("Yok", "None")], ["color", t("Renk filtresi", "Color filter")]],
    filter, (next) => {
      const before = draftState();
      let changed = prepareSet(node.key, "filter", next === "color" ? "color" : null, undefined, false);
      if (next !== "color" || filter !== "color") {
        for (const attr of ["filterData", "colorFilter"]) changed = prepareSet(node.key, attr, null, undefined, false) || changed;
      }
      if (changed) {
        recordDraft(before);
        renderInspector();
      }
    }, null, canEdit, "none"));
  if (filter === "color") {
    const attribute = attrs.colorFilter === undefined ? "filterData" : "colorFilter";
    const title = t("Renk ayarları", "Color adjustments");
    const tuple = { labels: [t("Parlaklık", "Brightness"), t("Kontrast", "Contrast"), t("Doygunluk", "Saturation"), t("Ton", "Hue")],
      defaults: ["0", "0", "0", "0"] };
    const set = (value) => updateNode(attribute, value);
    const reset = attrs[attribute] !== undefined && canEdit ? () => { set(null); renderInspector(); } : null;
    const preview = (value) => [{ key: node.key, attribute, value }];
    controls.push(tupleInput(title, tuple, attrs[attribute], set, reset, canEdit, { attribute, preview, increment: .01 }) ??
      propertyInput(node, attribute, updateNode, context));
  }
  return section(t("Efekt", "Effect"), controls);
}

function renderInspector() {
  const target = $("inspector");
  finishNumberEdit(true);
  if (validation) {
    const items = [...diagnostics, ...(catalog?.warnings || [])];
    const shown = items.slice(0, 120).map((item) => {
      const note = element("div", "warning-row");
      note.append(element("strong", "", item.code || t("Denetim", "Check")), document.createTextNode(item.message || String(item)));
      if (item.path) note.append(element("small", "row-detail", item.path));
      return note;
    });
    if (!shown.length) shown.push(element("p", "empty-note", t("Şu an için kaynak veya önizleme uyarısı yok.", "There are no source or preview warnings.")));
    if (items.length > shown.length) shown.push(element("p", "empty-note", t(`${items.length} uyarının ilk ${shown.length} sonucu.`,
      `Showing the first ${shown.length} of ${items.length} warnings.`)));
    target.replaceChildren(section(t("Kaynak ve önizleme", "Source and preview"), shown));
    return;
  }
  if (!current) {
    target.replaceChildren(element("p", "empty-note", t("Özelliklerini görmek için bir bileşen seç.", "Select a component to see its properties.")));
    return;
  }
  if (selectedKeys.size > 1) {
    const details = [...selectedKeys].map((key) => findNode(current.root, key)).filter(Boolean)
      .map((node) => [displayType(typeOf(node)), titleOf(node)]);
    target.replaceChildren(section(t(`${details.length} öğe seçili`, `${details.length} items selected`), [detailList(details)]));
    return;
  }
  const root = effectiveRoot();
  const node = findNode(root, activeKey) ?? root;
  const source = findNode(current.root, node.key) ?? node;
  const parent = findNode(root, node.key.slice(0, node.key.lastIndexOf(":")));
  const treeItems = node.tag === "item" && isTreeList(parent) ? treeRows(parent.children.filter((entry) => entry.tag === "item")) : null;
  const treeItem = treeItems?.find((entry) => entry.item === node);
  const type = node.tag === "item" && parent?.tag === "transition" ? "TransitionItem" :
    node.tag === "item" && parent?.tag === "ComboBox" ? "ComboBoxItem" : treeItem ? "GTreeItem" : typeOf(node);
  const nativeFields = Object.hasOwn(nativeExtensionFields, type) ? nativeExtensionFields[type] : null;
  const extensionPart = nativeFields ? (node.key === "0" || node.tag === type && parent?.key === "0" ? "definition" : "instance") : undefined;
  const canEdit = editable() && isCanvasEdit();
  const context = {
    parent, extensionPart, treeItem, treeLevels: treeItem && treeLevelOptions(treeItems, treeItem),
    controllers: root.children.filter(entry => entry.tag === "controller"),
    transitions: root.children.filter(entry => entry.tag === "transition" && entry.attrs.name).map(entry => [entry.attrs.name, entry.attrs.name]),
    targets: (child(root, "displayList")?.children || []).filter(entry => entry.attrs.id && entry !== node &&
      (type !== "TransitionItem" || node.attrs.type !== "Transition" || entry.tag === "component"))
      .map(entry => [entry.attrs.id, (entry.attrs.name || entry.tag) + " · " + entry.attrs.id]),
  };
  const caption = type === "TransitionItem" ? t("Geçiş öğesi", "Transition item") :
    type === "ComboBoxItem" ? t("Açılır liste öğesi", "Dropdown item") : displayType(type);
  const heading = element("div", "selection-header");
  const mark = element("span", "project-card-mark");
  mark.append(icon(typeIcons[type] || "file"));
  const name = element("div");
  const owned = referencedComponent(node);
  if (owned?.kind === "component" && node.attrs.pivot === undefined) {
    context.pivotTemplate = loadComponent(owned.path, current.revision).then(({ root }) => {
      context.pivotAnchor = root.attrs.anchor;
      return root.attrs;
    }).catch(() => null);
  }
  name.append(element("h2", "", titleOf(node)), element("p", "", caption + (owned && type !== "Component" ? t(" · örnek", " · instance") : "")));
  heading.append(mark, name);
  const panels = [heading];
  const isDrawing = node.key === "0" || node.key.split(":").length >= 3 && (node.attrs.id || node.attrs.xy || node.attrs.size);
  let sourceAndCanvas;
  if (isDrawing || node.tag === "controller") {
    const value = element("span", "", "—");
    value.id = "inspector-preview-value";
    const rows = [];
    if (node.tag === "controller") {
      value.dataset.controller = node.attrs.name || "";
      const home = element("span", "", "—");
      home.id = "inspector-home-page";
      rows.push([t("Etkin sayfa", "Active page"), value], [t("Yayın başlangıcı", "Published start page"), home]);
    } else {
      const position = element("span", "", "—");
      position.id = "inspector-preview-position";
      const visibility = element("span", "", "—");
      visibility.id = "inspector-preview-visibility";
      value.dataset.key = node.key;
      if (source.attrs.id) rows.push([t("Kaynak kimliği", "Source ID"), source.attrs.id]);
      if (source.attrs.size) rows.push([t("Kaynak boyutu", "Source size"), source.attrs.size.split(",").join(" × ")]);
      rows.push([t("Tuval boyutu", "Canvas size"), value]);
      if (node.key !== "0") rows.push([t("Tuval konumu X / Y", "Canvas position X / Y"), position], [t("Tuval görünümü", "Canvas visibility"), visibility]);
      if (node.tag === "list" || node.tag === "tree") {
        const template = resourceFromUrl(node.attrs.defaultItem);
        rows.push([t("Kaynak öğeleri", "Source items"), String(node.children.filter((entry) => entry.tag === "item").length)]);
        if (template) rows.push([t("Satır şablonu", "Row template"), button(template.name.replace(/\.xml$/i, ""), () => openReference(node.key), null, "quiet")]);
      }
      if (owned?.kind === "image") rows.push([t("Paket görseli", "Package image"), button(owned.name, () => openImageSource(owned), null, "quiet")]);
    }
    sourceAndCanvas = section(t("Kaynak ve tuval", "Source and canvas"), [detailList(rows)]);
  }
  const controller = node.tag === "controller" ? node : parent?.tag === "controller" ? parent : null;
  if (controller) {
    panels.push(section("Controller", [button(canEdit ? t("Controller’ı düzenle", "Edit controller") : t("Controller’ı görüntüle", "View controller"),
      () => openControllerPanel(controller.key), "settings", "quiet")]));
    if (sourceAndCanvas) panels.push(sourceAndCanvas);
    showInspectorPanels(target, panels);
    updateInspectorDetails();
    return;
  }
  const ownsItems = node.tag === "list" || node.tag === "tree";
  const list = ownsItems ? node : node.tag === "item" && (parent?.tag === "list" || parent?.tag === "tree") ? parent : null;
  if (list) panels.push(section(t("Liste öğeleri", "List items"), [button(canEdit
    ? t("Liste öğelerini düzenle", "Edit list items") : t("Liste öğelerini görüntüle", "View list items"),
  () => editListItems(list.key, ownsItems ? undefined : node.key), "list", "quiet")]));
  const editorState = editorObjects[node.attrs.id] || {};
  const common = isDrawing ? ["name", "xy", "size", "scale", "skew", "pivot", "anchor", "alpha", "rotation", "visible", "touchable", "grayed"] : [];
  if (node.key === "0") common.splice(common.indexOf("xy"), 1);
  if (node.key === "0" && node.tag === "component") common.push("overflow");
  if (isDrawing && node.attrs.restrictSize !== undefined) common.push("restrictSize");
  const sourceSizing = isDrawing && parent?.tag === "displayList" && intrinsicSizeTags.has(node.tag);
  context.keepAspect = sourceSizing && ["true", "1"].includes(node.attrs.aspect);
  const apiMetadata = ["Button", "Label", "ProgressBar", "Slider", "ScrollBar", "ComboBox"].includes(type) && node.tag !== type;
  const ownMeta = apiMetadata ? child(node, type) : node;
  const valueNode = ownMeta || { tag: type, attrs: {} };
  const rangeEditor = extensionPart === "instance" && ["Slider", "ProgressBar"].includes(type)
    ? editRangeInstance(node, ownMeta, type) : undefined;
  const updateNode = (attribute, value, baseline) => {
    if (attribute === "pivot") return setInspectorPivot(node, context.pivotTemplate, value);
    if (attribute === "size") return setInspectorSize(node, value, baseline);
    if (treeItem && attribute === "level") {
      const before = draftState();
      let changed = false;
      for (const [key, next] of context.treeLevels.get(value) ?? []) {
        changed = prepareSet(key, "level", next, undefined, false) || changed;
      }
      if (changed) {
        recordDraft(before);
        renderTree();
      }
      return changed;
    }
    const changed = prepareSet(node.key, attribute, value);
    if (changed && ["treeView", "isFolder"].includes(attribute)) renderTree();
    return changed;
  };
  context.numberPreview = (attribute, value, baseline) => {
    if (attribute === "size") return inspectorSizeEdits(node, value, baseline);
    const operations = [{ key: node.key, attribute, value }];
    if (attribute === "pivot" && node.attrs.anchor === undefined && ["true", "1"].includes(context.pivotAnchor)) {
      operations.push({ key: node.key, attribute: "anchor", value: context.pivotAnchor });
    }
    return operations;
  };
  const updateMeta = (attribute, value) => {
    if (rangeEditor) return rangeEditor.write(attribute, value);
    if (valueNode === node && (treeItem || attribute === "treeView")) return updateNode(attribute, value);
    if (apiMetadata && (!ownMeta || ownMeta.key.endsWith(":draft"))) {
      return prepareSet(node.key, attribute, value, type);
    }
    return prepareSet(valueNode.key, attribute, value);
  };
  const metadataContext = { ...context, rangeEditor, numberPreview: (attribute, value) => {
    if (rangeEditor) return rangeEditor.edits(attribute, value);
    if (apiMetadata && (!ownMeta || ownMeta.key.endsWith(":draft"))) {
      return [{ key: node.key, attribute, value, adapter: type }];
    }
    return [{ key: valueNode.key, attribute, value }];
  } };
  const instanceFields = owned?.kind === "component" ? exportedControllerSection(node, owned, canEdit) : null;
  if (instanceFields && playSession) panels.push(instanceFields);
  const geometry = common.flatMap((attribute) => {
    const control = propertyInput(node, attribute, updateNode, context);
    return attribute === "size" && sourceSizing ? [control, inspectorSizeOptions(node, canEdit, context.keepAspect)] : [control];
  });
  if (geometry.length) panels.push(section(t("Temel", "Basic"), geometry));
  const templateFields = new Set(["mode", "downEffect", "downEffectValue"]);
  const repeats = Object.hasOwn(node.attrs, "playTimes") && !Object.hasOwn(node.attrs, "repeat") ? "playTimes" : "repeat";
  const typedCue = type === "TransitionItem" && typedTransitionValues.has(node.attrs.type);
  const defined = type === "Action" && node.attrs.type === "play_transition"
    ? ["type", "fromPage", "toPage", "transition", repeats, "delay", "stopOnExit"]
    : typedCue ? ["type", "target", "time", "value", "label"] : nativeFields?.[extensionPart] ?? propertyFields[type] ?? [];
  const fieldsToRead = type === "Transition" && Object.hasOwn(node.attrs, "autoPlayRepeat") ?
    defined.map((field) => field === "autoPlayTimes" ? "autoPlayRepeat" : field) : defined;
  const hasEffects = isDrawing && node.tag !== "group";
  const blend = hasEffects && (node.key !== "0" || node.attrs.blend !== undefined);
  const effectFields = blend ? ["blend"] : [];
  if (hasEffects) {
    if (node.attrs.filter === undefined || ["none", "color", "1"].includes(node.attrs.filter)) effectFields.push("filter");
    if (node.attrs.colorFilter !== undefined) effectFields.push("colorFilter");
    else if (["color", "1"].includes(node.attrs.filter)) effectFields.push("filterData");
  }
  const extraFields = isDrawing ? ["tooltips", "customData"] : [];
  const known = fieldsToRead.filter((attribute) => !effectFields.includes(attribute) &&
    (!owned || type !== "Button" || !templateFields.has(attribute) || valueNode.attrs[attribute] !== undefined));
  if (known.length) {
    const fields = known.flatMap((attribute) => typedCue && attribute === "value" ? transitionValueFields(node, root, parent, context) :
      propertyInput(valueNode, attribute, updateMeta, metadataContext));
    const properties = section(caption + t(" özellikleri", " properties") + (extensionPart === "instance" || type === "Button" && owned ? t(" · örnek", " · instance") : ""), fields);
    if (owned && owned.kind === "component") {
      if (type === "Button") {
        const info = element("p", "template-info", t("Şablon · ", "Template · ") + owned.name.replace(/\.xml$/i, ""));
        properties.append(info);
        const revision = current.revision;
        loadComponent(owned.path, revision).then((definition) => {
          if (!info.isConnected) return;
          const settings = child(definition.root, "Button")?.attrs || {};
          const mode = settings.mode || "Common";
          const rows = [owned.name.replace(/\.xml$/i, ""), mode];
          if (settings.icon) rows.push(t("Normal ikon · ", "Normal icon · ") + (resourceFromUrl(settings.icon)?.name || settings.icon));
          if (settings.selectedIcon) rows.push(t("Seçili ikon · ", "Selected icon · ") + (resourceFromUrl(settings.selectedIcon)?.name || settings.selectedIcon));
          info.textContent = t("Şablon · ", "Template · ") + rows.join(" · ");
        }).catch(() => {});
      }
      const actions = element("div", "property-actions");
      actions.append(templateButton(node.key));
      properties.append(actions);
    }
    panels.push(properties);
  } else if (owned?.kind === "component") panels.push(section(t("Bileşen şablonu", "Component template"), [templateButton(node.key)]));
  if (!owned && (node.tag === "loader" || node.tag === "item" && list) && referenceResource(root, node)?.kind === "component") {
    panels.push(section(t("Bileşen şablonu", "Component template"), [templateButton(node.key)]));
  }
  if (node.attrs.overflow === "scroll" && ["component", "list", "tree"].includes(node.tag)) {
    const fields = node.tag === "component" ? ["scroll", "scrollBar", "margin", "clipSoftness"] : [];
    fields.push("pageController", "scrollBarRes", "scrollBarMargin");
    panels.push(section(t("Kaydırma ayarları", "Scroll settings"), fields.map((attribute) => propertyInput(node, attribute, updateNode, context))));
    panels.push(section(t("Kaydırma hareketi", "Scroll behavior"), scrollMotionFields(node, updateNode, canEdit)));
  }
  if (type === "ComboBox" && extensionPart === "instance") panels.push(comboBoxItemSection(node, ownMeta, context, canEdit));
  if (instanceFields && !playSession) panels.push(instanceFields);
  const selectedGear = isControlGear(node.tag) ? node : null;
  const controlObject = selectedGear ? parent : node;
  const displayOwner = controlObject && findNode(root, controlObject.key.slice(0, controlObject.key.lastIndexOf(":")));
  if (controlObject?.attrs.id && displayOwner?.tag === "displayList") {
    const reference = selectedGear ? referencedComponent(controlObject) : owned;
    const revision = current.revision;
    const path = current.path;
    const projectId = workspace.id;
    const resolveOwner = reference?.kind === "component" ? async () => ({ definition: (await loadComponent(reference.path, revision)).root }) :
      reference?.kind === "image" && !controlObject.attrs.size ? async () => {
        const { file } = await json(apiPath("/image-resource", { path: reference.path, rev: revision }));
        return { intrinsicSize: file.width > 0 && file.height > 0 ? `${file.width},${file.height}` : undefined };
      } : undefined;
    const gearTarget = (gear, tag) => !gear || gear.key.endsWith(":draft") ?
      { key: controlObject.key, adapter: tag } : { key: gear.key };
    const control = createControlPanel({
      node: controlObject, owner: root, controllers: context.controllers, identity: `${projectId}:${path}:${controlObject.attrs.id}`,
      preferredGear: selectedGear, canEdit, resolveOwner, defaults: catalog.settings?.Common,
      element, options, field, button,
      section: (title, items) => section(title === "Control" ? t("Kontrol", "Control") : title, items),
      pickIcon: (value, choose) => pickResource(t("İkon seç", "Choose icon"), "icon", value, choose),
      bindNumber: (input, caption, { gear, tag, attribute, write, patch, increment }) => {
        const target = gearTarget(gear, tag);
        const edit = bindNumberEdit([input], {
          attribute, read: () => readNumber(input), write,
          preview: (value) => Object.entries(patch(value) ?? {}).map(([attribute, value]) => ({ ...target, attribute, value })),
        });
        enableNumberScrub(input, caption, edit, increment);
      },
      stage: (gear, tag, attrs) => {
        if (workspace.id !== projectId || current?.path !== path || current?.revision !== revision) return false;
        const before = draftState();
        const { key, adapter } = gearTarget(gear, tag);
        let changed = false;
        for (const [attribute, value] of Object.entries(attrs)) changed = prepareSet(key, attribute, value, adapter, false) || changed;
        if (changed) recordDraft(before);
        return changed;
      },
    });
    if (control) panels.push(control);
  }
  const relations = relationsSection(node, root, canEdit);
  if (relations) panels.push(relations);
  if (hasEffects) panels.push(effectsSection(node, context, updateNode, canEdit, blend));
  if (extraFields.length) panels.push(section(t("Diğer", "Other"), extraFields.map((attribute) => propertyInput(node, attribute, updateNode, context))));
  if (node.key === "0" || parent?.tag === "displayList") {
    const safeArea = safeAreaSection(node, canEdit);
    if (safeArea) panels.push(safeArea);
    panels.push(localizationSection(node, canEdit));
  }
  if (sourceAndCanvas) panels.push(sourceAndCanvas);
  if (editorState.hidden || editorState.locked) {
    const detail = [editorState.hidden && t("Editor hiyerarşisinde gizli", "Hidden in the Editor hierarchy"), editorState.locked && t("Editor’da kilitli", "Locked in the Editor")].filter(Boolean);
    panels.push(section(t("Editor kaydı", "Editor metadata"), [element("p", "template-info", detail.join(" · "))]));
  }
  if (node.key === "0") {
    const usages = (catalog.references || []).filter((reference) => reference.target === current.path);
    if (usages.length) {
      const label = t(`${usages.length} kullanım yerini aç`, usages.length === 1 ? "View 1 usage" : `View ${usages.length} usages`);
      panels.push(section(t("Başvurular", "References"), [button(label, () => showUsages(usages), "component")]));
    }
  }

  const attrs = Object.keys(node.attrs).filter((key) => (!sourceSizing || key !== "aspect") &&
    ![...common, ...effectFields, ...extraFields].includes(key) && (valueNode !== node || !known.includes(key)));
  const details = element("details");
  details.append(element("summary", "", t("Kaynak nitelikleri", "Source attributes")));
  const stack = element("div", "property-stack");
  stack.append(...attrs.map((key) => propertyInput(node, key, updateNode, context)));
  if (canEdit) {
    const add = button(t("Nitelik ekle", "Add attribute"), () => addAttribute(node), "plus", "quiet");
    stack.append(add);
  }
  if (!attrs.length && !canEdit) stack.append(element("p", "empty-note", t("Ek nitelik yok.", "No additional attributes.")));
  details.append(stack);
  const sourceSection = element("section", "property-section");
  sourceSection.append(details);
  panels.push(sourceSection);

  if (isDrawing && node.attrs.name) panels.push(section(t("Önizleme verisi", "Preview data"), [button(t("Geçici metin veya ikon", "Temporary text or icon"), () => sampleDialog(node), "text")]));
  if (source.key !== "0" && canEdit) {
    const parent = findNode(current.root, source.key.split(":").slice(0, -1).join(":"));
    const index = parent?.children.indexOf(source) ?? -1;
    const actions = element("div", "property-actions");
    const branch = treeItem ? treeBranch(treeItems, treeItem) : null;
    const siblings = treeItem ? treeItems.filter((row) => row.parent === treeItem.parent) : null;
    const order = siblings?.indexOf(treeItem) ?? index;
    const previous = siblings?.[order - 1];
    const following = siblings?.[order + 1];
    const move = (before) => structural(branch ? branch.map(({ item }) => ({ type: "move", key: item.key, before })) :
      { type: "move", key: source.key, before });
    const up = button(t("Yukarı taşı", "Move up"), () => move(previous?.item.key ?? parent.children[index - 1].key), "up", "icon");
    const down = button(t("Aşağı taşı", "Move down"), () => move(following ?
      treeItems[following.order + treeBranch(treeItems, following).length]?.item.key ?? null : parent.children[index + 2]?.key ?? null), "down", "icon");
    up.disabled = order <= 0 || source.tag === "displayList";
    down.disabled = order < 0 || order >= (siblings ?? parent.children).length - 1 || source.tag === "displayList";
    actions.append(up, down);
    const removeLabel = branch?.length > 1 ? t("Dalı kaldır", "Remove branch") : t("Öğeyi kaldır", "Remove item");
    if (source.tag !== "displayList") actions.append(button(removeLabel, () => {
      const message = branch?.length > 1 ? t("Seçili düğüm ve altındaki düğümler kaldırılacak.", "The selected node and its descendants will be removed.") :
        titleOf(source) + t(" bu bileşenden çıkarılacak.", " will be removed from this component.");
      dialog(removeLabel, [element("p", "", message),
        button(t("Kaldır", "Remove"), () => {
          $("dialog").close();
          structural(branch ? branch.map(({ item }) => ({ type: "remove", key: item.key })) : { type: "remove", key: source.key });
        }, "delete", "primary")]);
    }, "delete"));
    if (treeItem) {
      actions.append(button(t("Aynı seviyeye ekle", "Add sibling"), () => showAdd("treeSibling"), "plus", "quiet"));
      if (!["false", "0"].includes(node.attrs.isFolder) && treeItem.level < 255) {
        actions.append(button(t("Alt düğüm ekle", "Add child node"), () => showAdd("treeChild"), "plus", "quiet"));
      }
    } else if (type === "GTree") actions.append(button(t("Düğüm ekle", "Add node"), () => showAdd("item"), "plus", "quiet"));
    panels.push(section(t("Sıra", "Order"), [actions]));
  }
  showInspectorPanels(target, panels);
  updateInspectorDetails();
}

function editListItems(key, activeKey) {
  const owner = current;
  const list = findNode(effectiveRoot(), key);
  if (!list || !catalog || busy || opening) return;
  openListItemsDialog({ list, activeKey, canEdit: editable() && isCanvasEdit(), common: catalog.settings?.Common,
    element, button, resourceFor: resourceFromUrl, thumbnail: (resource) => imageThumbnail(resource, owner.revision), pickResource,
    loadTemplate: ({ path }) => loadComponent(path, owner.revision),
    async submit({ rows, defaultItem, autoClearItems, save: saveNow }) {
      if (current !== owner || !editable() || !isCanvasEdit() || busy || opening) {
        throw new Error(t("Bu liste farklı bir bileşen görünümünde açıldı.", "This list was opened in a different component view."));
      }
      const visible = findNode(effectiveRoot(), key);
      const edited = listItemOperations(visible, rows, xmlTag).length > 0;
      const before = draftState();
      if (edited) {
        const source = findNode(owner.root, key);
        const keys = new Set(source.children.filter(({ tag }) => tag === "item")
          .flatMap(({ key, children }) => [key, ...children.filter(({ tag }) => tag === "property").map(({ key }) => key)]));
        for (const [id, operation] of draft) {
          if (operation.type === "set" && keys.has(operation.key)) draft.delete(id);
        }
        if (listItemOperations(source, rows, xmlTag).length) {
          draft.set(listDraftKey(key), { type: "listItems", key, rows: structuredClone(rows) });
        } else draft.delete(listDraftKey(key));
      }
      const resourceChanged = prepareSet(key, "defaultItem", defaultItem, undefined, false);
      const publishChanged = prepareSet(key, "autoClearItems", autoClearItems, undefined, false);
      if (edited || resourceChanged || publishChanged) {
        if (edited) refreshControllerTree();
        recordDraft(before);
        renderInspector();
      }
      if (saveNow && hasDraft() && !await save()) throw new Error($("status").textContent || t("Liste kaydedilemedi.", "Could not save the list."));
    },
  });
}

function pickResource(title, attribute, value, select) {
  const query = element("input", "field-input");
  query.type = "search";
  query.placeholder = t("Kaynak adı veya paket…", "Resource name or package…");
  query.setAttribute("aria-label", t("Kaynak ara", "Search resources"));
  const manual = element("input", "field-input");
  manual.value = value;
  manual.setAttribute("aria-label", t("Kaynak adresi", "Resource address"));
  manual.placeholder = "ui://";
  const list = element("div", "dialog-list");
  const branch = $("branch").value || currentResource()?.branch || "";
  const revision = catalog.revision ?? historicalRevision ?? workspace?.revision;
  const kinds = attribute === "defaultItem" || attribute === "dropdown" ? ["component"] : attribute === "font" ? ["font"] : attribute === "sound" ? ["sound"] : ["image", "movieclip", "component"];
  const eligible = catalog.resources.filter((resource) => kinds.includes(resource.kind) && (!resource.branch || resource.branch === branch));
  function render() {
    const text = query.value.trim().toLocaleLowerCase("tr");
    const matches = eligible.filter((resource) => (resource.name + " " + resource.packageName + " " + resource.id).toLocaleLowerCase("tr").includes(text));
    const choose = (resource) => { $("dialog").close(); select(nativeUrl(resource)); };
    const rows = matches.slice(0, 80).map((resource) => {
      const row = button("", () => choose(resource), null, "quiet");
      const thumb = resource.kind === "image" ? imageThumbnail(resource, revision) : element("span", "asset-thumb");
      if (resource.kind !== "image") thumb.append(icon(typeIcons[resource.extension] || "component"));
      const caption = element("span", "", resource.name);
      caption.append(element("small", "", resource.packageName));
      row.append(thumb, caption);
      return row;
    });
    if (!rows.length) rows.push(element("p", "", t("Eşleşen kaynak yok.", "No matching resources.")));
    if (matches.length > rows.length) rows.push(element("p", "", matches.length + t(" kaynak. Aramayı daraltarak diğer sonuçları görebilirsin.", " resources. Narrow your search to see the remaining results.")));
    list.replaceChildren(...rows);
  }
  query.addEventListener("input", render);
  const actions = element("div", "dialog-actions");
  actions.append(button(t("Adresi kullan", "Use address"), () => { $("dialog").close(); select(manual.value.trim()); }, "check", "primary"));
  dialog(title, [query, list, manual, actions]);
  render();
  query.focus();
}

function addAttribute(node) {
  const name = element("input", "field-input"), value = element("input", "field-input");
  name.setAttribute("aria-label", t("Nitelik adı", "Attribute name"));
  value.setAttribute("aria-label", t("Nitelik değeri", "Attribute value"));
  name.placeholder = t("Nitelik adı", "Attribute name");
  value.placeholder = t("Değer", "Value");
  const error = element("p", "error");
  dialog(t("Nitelik ekle", "Add attribute"), [name, value, error, button(t("Ekle", "Add"), () => {
    const key = name.value.trim();
    if (!/^[A-Za-z_][\w.:-]*$/.test(key) || key === "id") { error.textContent = t("Geçerli bir nitelik adı gir.", "Enter a valid attribute name."); return; }
    prepareSet(node.key, key, value.value);
    $("dialog").close();
    renderInspector();
  }, "plus", "primary")]);
}

function sampleDialog(node) {
  const name = node.attrs.name;
  const text = element("input", "field-input"), image = element("input", "field-input");
  text.placeholder = t("Geçici metin", "Temporary text");
  text.setAttribute("aria-label", t("Geçici metin", "Temporary text"));
  text.value = testValues[name]?.text || "";
  image.placeholder = t("Geçici ikon adresi · ui://", "Temporary icon address · ui://");
  image.setAttribute("aria-label", t("Geçici ikon adresi", "Temporary icon address"));
  image.value = testValues[name]?.icon || "";
  dialog(name + t(" · önizleme verisi", " · preview data"), [text, image, button(t("Tuvalde göster", "Show on canvas"), () => {
    testValues = { ...testValues, [name]: { ...(text.value ? { text: text.value } : {}), ...(image.value ? { icon: image.value } : {}) } };
    $("dialog").close();
    drawPreview();
  }, "check", "primary")]);
}

function showUsages(usages) {
  const list = element("div", "dialog-list");
  for (const source of usages) {
    const resource = catalog.resources.find((item) => item.path === source.path);
    const name = resource?.name || source.path.split("/").at(-1);
    const entry = button(name, async () => {
      $("dialog").close();
      if (source.path === current?.path || await openComponent(source.path)) selectNode(source.key);
    }, "component", "quiet");
    entry.title = source.path + " · " + source.attribute;
    entry.append(element("small", "", resource?.packageName || ""));
    list.append(entry);
  }
  dialog(t("Bileşenin kullanım yerleri", "Component usages"), [list]);
}

function permitLeave() {
  return !busy && !opening && (!hasOpenDrafts() || window.confirm(t("Açık sekmelerde kaydedilmemiş değişiklikler var. Taslaklar silinsin ve devam edilsin mi?", "Open tabs have unsaved changes. Discard the drafts and continue?")));
}

function captureComponentView() {
  const viewport = $("canvas-viewport");
  return {
    revision: current.revision, hash: current.hash, draft, inserts, draftUndo, draftRedo,
    activeKey, selectedKeys, collapsed, parentComponents, testValues, previewFit, zoom, objectViews,
    canvasOffset: canvasPan.offset(), canvasScroll: [viewport.scrollLeft, viewport.scrollTop],
    pages: playSession?.pages ?? pages, controllerView, mode: playSession?.mode ?? $("canvas-mode").value,
    controllerChanges: !playSession && controllerChangeOwner === current ? controllerChanges.slice() : [],
    device: $("device").value, branch: $("branch").value, search: $("node-search").value,
  };
}

function restoreComponentView(view) {
  ({ draft, inserts, draftUndo, draftRedo, activeKey, selectedKeys, collapsed, parentComponents, testValues, previewFit, zoom, pages, controllerView } = view);
  controllerChangeOwner = current;
  controllerChanges = view.controllerChanges?.slice() ?? [];
  objectViews = view.objectViews ?? new Map();
  $("node-search").value = view.search;
  for (const [id, value] of [["device", view.device], ["branch", view.branch], ["canvas-mode", view.mode]]) {
    if ([...$(id).options].some((option) => option.value === value)) $(id).value = value;
  }
}

function restoreCanvasView({ canvasOffset, canvasScroll }) {
  if (Array.isArray(canvasOffset) && canvasOffset.length === 2 && canvasOffset.every(Number.isFinite)) canvasPan.restoreOffset(canvasOffset);
  if (Array.isArray(canvasScroll) && canvasScroll.length === 2 && canvasScroll.every(Number.isFinite)) $("canvas-viewport").scrollTo(...canvasScroll);
  canvasNotes.position();
  canvasPresence.position();
}

async function openComponent(path, { revision = historicalRevision ?? workspace?.revision, preserve = false, internal = false } = {}) {
  if (!workspace || !path || !internal && (busy || opening)) return false;
  const request = ++openId;
  const oldPath = current?.path;
  const saved = oldPath !== path ? openComponents.get(path) : null;
  if (oldPath !== path && $("inspector").contains(document.activeElement)) document.activeElement.blur();
  const finishingNumber = finishNumberEdit(true, false);
  if (finishingNumber?.then) await finishingNumber;
  if (request !== openId) return false;
  if (tabHasDraft(saved)) revision = saved.revision;
  if (!preserve) {
    $("canvas-message").textContent = t("Bileşen açılıyor…", "Opening component…");
    $("canvas-message").hidden = false;
    $("hierarchy-preview").hidden = true;
  }
  opening = true;
  updateActions();
  try {
    const metadataPath = catalog.resources.find((resource) => resource.path === path)?.editorMetaPath;
    const metadata = metadataPath ? json(apiPath("/file", { path: metadataPath, rev: revision })).then((meta) => meta.objectStatus || {}).catch(() => ({})) : {};
    const [snapshot, objects] = await Promise.all([loadComponent(path, revision), metadata]);
    if (request !== openId) return false;
    if (oldPath !== path && current && openComponents.has(oldPath)) openComponents.set(oldPath, captureComponentView());
    const savedView = !preserve && saved?.hash === snapshot.hash ? saved : null;
    current = snapshot;
    editorObjects = objects && typeof objects === "object" ? objects : {};
    if (!preserve) {
      finishDrag(null, true);
      stopPlay();
      pauseTimeline({ clearPreview: true, reset: true });
      clearDraft();
      pages = new Map();
      controllerChanges = [];
      controllerView = {};
      previewInteractions.clear();
      objectViews = new Map();
      testValues = {};
      parentComponents = [];
      $("node-search").value = "";
      collapsed = new Set();
      const hierarchy = buildObjectHierarchy(current.root);
      const visit = (node) => {
        const children = hierarchy.childrenOf(node);
        if (children.length && node !== current.root && node !== hierarchy.display) collapsed.add(node.key);
        for (const entry of children) visit(entry);
      };
      visit(current.root);
      activeKey = "0";
      selectedKeys = new Set([activeKey]);
      previewFit = true;
      stripMode = "";
      $("preview-strip").hidden = true;
      if (oldPath !== path) {
        $("device").value = "";
        const branch = currentResource()?.branch;
        if (branch) $("branch").value = branch;
        canvasPan.reset();
        $("canvas-viewport").scrollTo(0, 0);
      }
      if (savedView) restoreComponentView(savedView);
    }
    if (!findNode(current.root, activeKey)) activeKey = "0";
    selectedKeys = new Set([...selectedKeys].filter((key) => findNode(current.root, key)));
    selectedKeys.add(activeKey);
    openComponents.set(path, null);
    $("preview-states").disabled = false;
    $("safe-area").disabled = false;
    $("transitions").disabled = !current.root.children.some((node) => node.tag === "transition");
    updateBackLink();
    updateDeviceArrows();
    updateBoardLink();
    renderLibrary();
    renderTree();
    renderInspector();
    renderComponentTabs();
    updateActions();
    renderStates();
    if (oldPath !== path) status();
    // The saved scroll range is available once the component is drawn at its saved zoom.
    if (await drawPreview() && request === openId && current === snapshot && savedView) restoreCanvasView(savedView);
    void canvasNotes.refresh();
    return request === openId;
  } catch (error) {
    if (request !== openId) return false;
    $("canvas-message").textContent = error.message;
    $("canvas-message").hidden = false;
    status(error.message, true);
    return false;
  } finally {
    if (request === openId) {
      opening = false;
      updateActions();
    }
  }
}

async function refreshCatalog(revision, stillCurrent) {
  const next = await json(apiPath("/catalog", { rev: revision }));
  if (stillCurrent && !stillCurrent()) return false;
  catalog = next;
  workspace = { ...workspace, revision: catalog.revision ?? revision };
  const paths = new Set(catalog.resources.map((resource) => resource.path));
  for (const [path, view] of openComponents) {
    if (!paths.has(path) && !(path === current?.path ? hasDraft() : tabHasDraft(view))) openComponents.delete(path);
  }
  renderCatalogFilters();
  renderComponentTabs();
  updateWarnings();
  return true;
}

function storeComponentView(view) {
  const pack = (state) => ({ draft: [...state.draft], inserts: [...state.inserts] });
  return { ...view, ...pack(view), draftUndo: view.draftUndo.map(pack), draftRedo: view.draftRedo.map(pack),
    selectedKeys: [...view.selectedKeys], collapsed: [...view.collapsed], objectViews: [...view.objectViews],
    pages: [...view.pages], controllerView: storeEditorControllerView(view.controllerView, view.pages) };
}

function readComponentView(view) {
  const unpack = (state) => ({ draft: new Map(state.draft), inserts: new Map(state.inserts) });
  const pageEntries = Array.isArray(view.pages) ? view.pages : Object.entries(view.pages ?? {});
  const pages = new Map(pageEntries);
  return { ...view, ...unpack(view), draftUndo: view.draftUndo.map(unpack), draftRedo: view.draftRedo.map(unpack),
    selectedKeys: new Set(view.selectedKeys), collapsed: new Set(view.collapsed), objectViews: new Map(view.objectViews),
    pages, controllerView: readEditorControllerView(view.controllerView, pages) };
}

function switchLanguage(next) {
  if (busy || opening) { $("language").value = locale; return; }
  if (!workspace || !current) {
    reloadLanguage(next, { workspace: workspace?.id, path: null, rev: null, resume: null });
    return;
  }
  const token = crypto.randomUUID();
  try {
    sessionStorage.setItem(languageResumeKey, JSON.stringify({
      token, workspace: workspace.id, path: current.path, active: storeComponentView(captureComponentView()),
      tabs: Array.from(openComponents, ([path, view]) => [path, view && storeComponentView(view)]), undo, redo, safeArea,
      libraryView: $("library-view").value, resourceKind: $("resource-kind").value, package: $("package-filter").value, libraryPane, objectPane,
      left: $("workspace").style.getPropertyValue("--library-width"),
      right: $("workspace").style.getPropertyValue("--inspector-width"),
      packagesHeight: $("left-panel").style.getPropertyValue("--packages-height"),
      hideLeft: $("workspace").classList.contains("hide-library"),
      hideRight: $("workspace").classList.contains("hide-inspector"),
    }));
  } catch {
    if (hasOpenDrafts()) {
      $("language").value = locale;
      status(t("Tarayıcı taslağı saklayamadı. Dil değiştirmeden önce taslağı kaydet.", "The browser could not keep your draft. Save the draft before switching languages."), true);
      return;
    }
    reloadLanguage(next, { workspace: workspace.id, path: current.path, rev: historicalRevision, resume: null });
    return;
  }
  languageSwitching = true;
  updateActions();
  reloadLanguage(next, { workspace: workspace.id, path: current.path, rev: historicalRevision, resume: token });
}

function languageResume(project, path) {
  const token = actors.get("resume");
  if (!token) return null;
  try {
    const view = JSON.parse(sessionStorage.getItem(languageResumeKey));
    return view?.active && view.token === token && view.workspace === project.id && view.path === path ? view : null;
  } catch { return null; }
}

async function restoreLanguageView(view) {
  if (!view || current?.path !== view.path) return;
  const active = readComponentView(view.active);
  const sameSource = current.hash === active.hash;
  if (!sameSource && tabHasDraft(active)) {
    status(t("Bu dil değişimindeki taslak henüz geri alınamadı.", "The draft from this language switch could not be restored yet."), true);
    return;
  }
  if (sameSource) {
    restoreComponentView(active);
  }
  ({ undo, redo, safeArea } = view);
  openComponents.clear();
  for (const [path, tab] of view.tabs) openComponents.set(path, tab && readComponentView(tab));
  openComponents.set(current.path, null);
  for (const [id, value] of [["library-view", view.libraryView], ["resource-kind", view.resourceKind], ["package-filter", view.package]]) {
    const control = $(id);
    if ([...control.options].some((option) => option.value === value)) control.value = value;
  }
  libraryKinds[$("library-view").value] = $("resource-kind").value;
  libraryPane = view.libraryPane ?? "library";
  objectPane = view.objectPane ?? "hierarchy";
  const panel = $("workspace");
  panel.style.setProperty("--library-width", view.left);
  panel.style.setProperty("--inspector-width", view.right);
  if (view.packagesHeight) $("left-panel").style.setProperty("--packages-height", view.packagesHeight);
  panel.classList.toggle("hide-library", view.hideLeft);
  panel.classList.toggle("hide-inspector", view.hideRight);
  updatePanelToggles();
  updateBackLink();
  updateDeviceArrows();
  updateBoardLink();
  renderLibrary();
  renderTree();
  renderInspector();
  renderComponentTabs();
  updateActions();
  if (await drawPreview() && sameSource && current?.path === view.path) restoreCanvasView(active);
  try { sessionStorage.removeItem(languageResumeKey); } catch {}
  const target = new URL(location.href);
  target.searchParams.delete("resume");
  history.replaceState(null, "", target);
}

function updateBoardLink() {
  if (!workspace) return;
  const query = new URLSearchParams({ workspace: workspace.id });
  if (actors.has("lang")) query.set("lang", locale);
  if (historicalRevision !== null) query.set("rev", historicalRevision);
  for (const [key, value] of Object.entries({ user: actor, role, package: currentResource()?.packageName, branch: $("branch").value })) {
    if (value) query.set(key, value);
  }
  $("screen-board").href = "fairy-board.html?" + query;
}

async function openWorkspace(project, requestedPath, requestedRevision) {
  if (!permitLeave()) return;
  setBusy(true);
  try {
    workspace = project;
    current = undefined;
    openComponents.clear();
    historicalRevision = Number.isSafeInteger(requestedRevision) && requestedRevision > 0 && requestedRevision < project.revision ? requestedRevision : null;
    parentComponents = [];
    expandedLibrary.clear();
    revealedLibraryPath = undefined;
    libraryPane = "library";
    objectPane = "hierarchy";
    updateBackLink();
    $("canvas-mode").value = role === "viewer" || historicalRevision !== null ? "preview" : "edit";
    retrySave = null;
    componentCache.clear();
    clearDraft(); undo = []; redo = [];
    $("scene").replaceChildren();
    canvasPresence.refresh();
    $("project-name").textContent = project.name;
    if (historicalRevision !== null) {
      catalog = await json(apiPath("/catalog", { rev: historicalRevision }));
      renderCatalogFilters();
    } else await refreshCatalog(project.revision);
    $("landing").hidden = true;
    $("workspace").hidden = false;
    canvasPresence.refresh();
    for (const id of ["revision", "versions", "settings", "save", "download", "screen-board"]) $(id).hidden = false;
    $("save").hidden = role === "viewer";
    $("add-node").hidden = role === "viewer";
    $("new-component").hidden = role === "viewer";
    $("move-tool").hidden = role === "viewer";
    const trunk = catalog.resources.filter((resource) => resource.kind === "component" && !resource.branch);
    const linked = catalog.resources.find((resource) => resource.kind === "component" && resource.path === requestedPath);
    if (linked?.branch) $("branch").value = linked.branch;
    const entry = linked || trunk.find((resource) => resource.name === "compInventory.xml") || trunk.find((resource) => /^page/i.test(resource.name)) || trunk[0];
    const languageView = languageResume(project, requestedPath);
    const savedDraft = languageView?.active.draft.length || languageView?.active.inserts.length;
    if (entry) await openComponent(entry.path, {
      internal: true,
      revision: savedDraft && entry.path === requestedPath ? languageView.active.revision : undefined,
    });
    else { updateBoardLink(); renderComponentTabs(); }
    status(t("Revizyon ", "Revision ") + (historicalRevision ?? workspace.revision) + t(" açıldı.", " opened."));
    await restoreLanguageView(languageView);
  } catch (error) { showStartError(error); }
  finally { setBusy(false); }
}

function showStartError(error) {
  $("start-error").textContent = error.message || String(error);
  $("start-error").hidden = false;
}

async function listWorkspaces(fromUrl = false) {
  try {
    const data = await json("/api/workspaces");
    nativePublish = Boolean(data.nativePublish);
    nativeLua = Boolean(data.nativeLua);
    const cards = data.workspaces.map((project) => projectCard(project.name, t("Revizyon ", "Revision ") + project.revision, () => openWorkspace(project)));
    if (role !== "viewer" && data.preset && !data.preset.imported && !data.workspaces.some((project) => project.name === data.preset.name)) {
      cards.unshift(projectCard(data.preset.name, t("FairyGUI kaynağını içe aktar", "Import FairyGUI source"), importPreset));
    }
    if (!cards.length) cards.push(element("p", "empty-note", t("İlk proje için .fairy dosyasını içeren kaynak klasörünü seç.", "To open your first project, choose the source folder that contains the .fairy file.")));
    $("project-cards").replaceChildren(...cards);
    if (fromUrl) {
      const linked = data.workspaces.find((project) => project.id === actors.get("workspace"));
      if (linked) await openWorkspace(linked, actors.get("path"), Number(actors.get("rev")));
    }
    return data;
  } catch (error) { showStartError(new Error(t("Yerel Atölye servisine ulaşılamadı. ", "Could not reach the local Studio service. ") + error.message)); }
}

function projectCard(title, note, action) {
  const card = element("button", "project-card");
  card.type = "button";
  const mark = element("span", "project-card-mark");
  mark.append(icon("package"));
  const content = element("span");
  content.append(element("strong", "", title), element("small", "", note));
  card.append(mark, content, icon("chevron-right"));
  card.addEventListener("click", action);
  return card;
}

function uploading(on, message = "", total = 0) {
  $("import-folder").disabled = on;
  $("import-resource").disabled = on;
  for (const card of $("project-cards").querySelectorAll("button")) card.disabled = on;
  $("progress").hidden = !on;
  $("progress-label").textContent = message;
  if (total) { $("progress-bar").max = total; $("progress-bar").value = 0; }
  else $("progress-bar").removeAttribute("value");
  if (on) $("start-error").hidden = true;
}

async function importPreset() {
  uploading(true, t("AlargaUI dosyaları indeksleniyor…", "Indexing AlargaUI files…"));
  try { await openWorkspace(await json("/api/workspaces/import-source", {})); }
  catch (error) { showStartError(error); }
  finally { uploading(false); }
}

async function importFolder(event) {
  const files = Array.from(event.target.files || []);
  event.target.value = "";
  if (!files.length) return;
  const entries = files.map((file) => [file.webkitRelativePath.split("/").slice(1).join("/"), file]);
  if (entries.filter(([path]) => !path.includes("/") && path.endsWith(".fairy")).length !== 1) {
    showStartError(new Error(t("Kökünde bir .fairy dosyası bulunan proje klasörünü seç.", "Choose the project folder with a .fairy file at its root.")));
    return;
  }
  const accepted = entries.filter(([path]) => /^(?:assets(?:_[^/]+)?|settings|plugins|\.objs\/metas)\//.test(path) || /^(?:[^/]+\.fairy|\.objs\/fonts\.json)$/.test(path));
  uploading(true, t("Proje dosyaları aktarılıyor…", "Uploading project files…"), accepted.length);
  try {
    const { id } = await json("/api/imports", {});
    let next = 0, done = 0;
    const work = async () => {
      while (next < accepted.length) {
        const [path, file] = accepted[next++];
        await api("/api/imports/" + encodeURIComponent(id) + "/file?" + new URLSearchParams({ path }), { method: "PUT", body: file });
        $("progress-bar").value = ++done;
        const progress = `${done} / ${accepted.length}`;
        $("progress-label").textContent = t(`${progress} dosya`, `${progress} ${accepted.length === 1 ? "file" : "files"}`);
      }
    };
    await Promise.all(Array.from({ length: Math.min(6, accepted.length) }, work));
    const name = files[0].webkitRelativePath.split("/")[0];
    await openWorkspace(await json("/api/imports/" + encodeURIComponent(id) + "/finish", { name }));
  } catch (error) { showStartError(error); }
  finally { uploading(false); }
}

async function importResource(event) {
  const [file] = event.target.files || [];
  event.target.value = "";
  if (!file) return;
  uploading(true, t("Kaynak paketi doğrulanıyor…", "Validating resource package…"));
  try {
    const response = await api("/api/workspaces/import-resource?" + new URLSearchParams({ name: file.name }), { method: "POST", body: file });
    await openWorkspace(await response.json());
  } catch (error) { showStartError(error); }
  finally { uploading(false); }
}

async function controllerCatalog() {
  const snapshot = await json(apiPath("/catalog"));
  if (!snapshot.supportsCurrentBase) {
    throw new Error(t("Controller bağlantılarını kaydetmek için güncel Atölye sunucusunu aç.", "Open the current Atölye server to save controller references."));
  }
  return snapshot;
}

function controllerDocumentAt(path, revision) {
  return loadComponent(path, revision).catch((error) => {
    if (error.status !== 404) throw error;
  });
}

async function controllerSaveRequest(file, message, referenceChanges) {
  const snapshot = await controllerCatalog();
  const revision = snapshot.revision;
  const head = await controllerDocumentAt(file.path, revision);
  if (head?.hash !== file.hash) {
    throw Object.assign(new Error(t("Bileşenin kaynağı değişti.", "The component source changed.")), {
      status: 409, details: { revision, conflicts: [{ path: file.path, expected: file.hash, actual: head?.hash ?? null }] },
    });
  }
  const paths = controllerDependentPaths(snapshot, file.path);
  const documents = await Promise.all(paths.map((path) => controllerDocumentAt(path, revision)));
  const linked = dependentControllerPatch({ catalog: snapshot, templatePath: file.path, referenceChanges, documents });
  const invalid = linked.issues.find(({ severity }) => severity === "error");
  if (invalid) throw new Error(controllerIssueLabel(invalid));
  return { baseRevision: revision, requireCurrentBase: true, message, files: [file, ...linked.files] };
}

function advanceLinkedDrafts(files, beforeRevision, afterRevision) {
  let held = 0;
  for (const { path, beforeHash, afterHash, operations } of files) {
    const view = openComponents.get(path);
    if (!tabHasDraft(view)) continue;
    const shifted = operations.filter(({ type }) => type === "remove")
      .map(({ key }) => key.slice(0, key.lastIndexOf(":")));
    const inside = (key, parent) => key.startsWith(parent + ":");
    const unstable = (key) => shifted.some((parent) => inside(key, parent));
    const conflict = [view, ...view.draftUndo, ...view.draftRedo].some(({ draft, inserts }) =>
      [...inserts.values()].some(({ key }) => unstable(key)) || [...draft.values()].some((operation) => {
        if (operation.type === "controller") {
          const key = operation.edit.key;
          return shifted.includes(key) || operations.some((entry) => inside(entry.key, key));
        }
        if (operation.type === "listItems") {
          return unstable(operation.key) || operations.some(({ key }) => key === operation.key || inside(key, operation.key));
        }
        return unstable(operation.key) || operations.some((entry) =>
          entry.type === "set" && entry.key === operation.key && entry.attribute === operation.attribute);
      })
    );
    if (view.hash !== beforeHash || view.revision > beforeRevision || conflict) {
      held++;
      continue;
    }
    const selectedKeys = new Set([...view.selectedKeys].filter((key) => !unstable(key)));
    const activeKey = unstable(view.activeKey) ? [...selectedKeys].at(-1) ?? "0" : view.activeKey;
    selectedKeys.add(activeKey);
    const collapsed = new Set([...view.collapsed].filter((key) => !unstable(key)));
    openComponents.set(path, { ...view, hash: afterHash, revision: afterRevision, selectedKeys, activeKey, collapsed });
  }
  return held;
}

function linkedDraftNotice(count) {
  return count ? t(` · ${count} açık taslak karşılaştırma için önceki revizyonunda duruyor.`,
    ` · ${count === 1 ? "1 open draft remains on its" : `${count} open drafts remain on their`} original revision for comparison.`) : "";
}

async function applyEdits(path, hash, operations, message, revision = current?.revision ?? workspace.revision, referenceChanges = []) {
  if (!operations.length || busy || opening || !editable()) return false;
  setBusy(true);
  try {
    const edited = { path, hash, operations };
    const signature = JSON.stringify([workspace.id, revision, message, edited, referenceChanges]);
    const plan = () => referenceChanges.length ? controllerSaveRequest(edited, message, referenceChanges) :
      { baseRevision: revision, message, files: [edited] };
    const prepare = async () => {
      retrySave = { signature, mutationId: crypto.randomUUID(), request: await plan() };
    };
    if (retrySave?.signature !== signature) await prepare();
    const send = () => json(apiPath("/edits"), { ...retrySave.request, mutationId: retrySave.mutationId });
    let response;
    try { response = await send(); }
    catch (error) {
      if (!retrySave.request.requireCurrentBase || error.details?.error !== "revision_precondition") throw error;
      retrySave = null;
      await prepare();
      response = await send();
    }
    const request = retrySave.request;
    retrySave = null;
    const hashes = new Map(response.files?.map(({ path, hash }) => [path, hash]));
    const changed = request.files.filter(({ path, hash }) => hashes.has(path) && hashes.get(path) !== hash)
      .map(({ path, hash, operations }) => ({ path, beforeHash: hash, afterHash: hashes.get(path), ...(request.requireCurrentBase && { operations }) }));
    const linked = request.requireCurrentBase ? changed.filter((file) => file.path !== path) : [];
    const held = advanceLinkedDrafts(linked, request.baseRevision, response.revision);
    if (response.applied !== false && changed.length) {
      undo.push({ before: request.baseRevision, after: response.revision, files: changed, ...(request.requireCurrentBase && { linkedPrimary: path }) });
      redo = [];
    }
    if (path === current?.path) clearDraft();
    workspace.revision = response.revision;
    try {
      await refreshCatalog(workspace.revision);
      if (current) await openComponent(current.path, { preserve: true, internal: true, revision: hasDraft() ? current.revision : undefined });
    } catch {
      status("R" + response.revision + t(" kaydedildi. Görünümü yeniden yüklemek için projeyi yeniden aç.", " saved. Reopen the project to reload the view."), true);
      return true;
    }
    const linkedSummary = linked.length ? t(` · ${linked.length} bağlı bileşen güncellendi.`,
      ` · Updated ${linked.length} linked component${linked.length === 1 ? "" : "s"}.`) : "";
    status(response.applied === false ? t("Kaydedilecek fark yok.", "No changes to save.") :
      t("Revizyon ", "Revision ") + response.revision + t(" kaydedildi.", " saved.") + linkedSummary + linkedDraftNotice(held));
    return true;
  } catch (error) {
    if (error.details?.error === "revision_precondition") {
      retrySave = null;
      status(t("Bağlantılar incelenirken proje revizyonu değişti. Taslak korunuyor.", "The project revision changed while checking references. Your draft is still open."), true);
    } else if (error.status === 409) {
      retrySave = null;
      showConflict(error, path);
    }
    else status(error.message, true);
    return false;
  } finally { setBusy(false); }
}

function showConflict(error, path) {
  status(t("Dosya ekipte değişti. Taslak açık tutuluyor.", "A teammate changed this file. Your draft is still open."), true);
  const newest = error.details.revision;
  const body = [element("p", "", path + t(" başka bir revizyonda değişti. R", " changed in another revision. R") + newest + t(" artık güncel.", " is now current."))];
  for (const conflict of error.details.conflicts || []) {
    const row = element("p", "warning-row", conflict.path + " · " + String(conflict.expected).slice(0, 9) + " → " + String(conflict.actual).slice(0, 9));
    body.push(row);
  }
  const pending = pendingOperations();
  if (pending.length) {
    const changes = element("div", "dialog-list");
    for (const change of pending) {
      const source = findNode(current?.root, change.key);
      const text = change.type === "set" ? (source ? titleOf(source) + " / " : "") + change.attribute + " · " + (source?.attrs[change.attribute] ?? t("Kayıt yok", "No record")) + " → " + (change.value ?? t("Kaldır", "Remove")) :
        change.xml ?? (change.type === "remove" ? t("Kaldır", "Remove") : t("Taşı", "Move")) + " · " + (source ? titleOf(source) : change.key);
      changes.append(element("p", "warning-row", text));
    }
    body.push(changes);
  }
  const actions = element("div", "dialog-actions");
  actions.append(button(t("Taslağı tut", "Keep draft"), () => $("dialog").close()),
    button(t("Güncel sürümü aç", "Open latest revision"), async () => {
      if (hasDraft() && !window.confirm(t("Bu bileşenin taslağı silinsin ve güncel sürüm açılsın mı?", "Discard this component’s draft and open the latest revision?"))) return;
      $("dialog").close();
      await refreshCatalog(newest);
      if (current) await openComponent(current.path);
    }, "history", "primary"));
  dialog(t("Dosya çakışması", "File conflict"), [...body, actions]);
}

async function controllerReplayBase(entry, redoing) {
  const snapshot = await controllerCatalog();
  const baseline = redoing ? entry.before : entry.after;
  if (snapshot.revision === baseline) return baseline;
  const covered = new Set(entry.files.map(({ path }) => path));
  const otherOwners = controllerDependentPaths(snapshot, entry.linkedPrimary).filter((path) => !covered.has(path));
  // A newer owner can contain links that the saved restore set never saw.
  const changed = (await Promise.all(otherOwners.map(async (path) => {
    const [original, latest] = await Promise.all([controllerDocumentAt(path, baseline), controllerDocumentAt(path, snapshot.revision)]);
    return original?.hash !== latest?.hash ? path : null;
  }))).find(Boolean);
  if (changed) throw new Error(t(
    `${changed} değişti. Bu işlemi uygulamak bileşenin Controller bağlantılarını etkileyebilir.`,
    `${changed} changed. Applying this operation could affect its controller references.`,
  ));
  return snapshot.revision;
}

async function replay(redoing) {
  if (!workspace || busy || opening || !editable()) return;
  const finishingNumber = finishNumberEdit(true, false);
  if (finishingNumber?.then) await finishingNumber;
  const localFrom = redoing ? draftRedo : draftUndo;
  if (localFrom.length) {
    const origin = !previewFit && $("scene").querySelector(":scope > svg")?.getBoundingClientRect();
    const localTo = redoing ? draftUndo : draftRedo;
    const before = draftState();
    localTo.push(before);
    ({ draft, inserts } = localFrom.pop());
    const structural = (state) => controllerEdits(state).length || removalEdits(state).length || listItemDrafts(state).length;
    if (structural(before.draft) || structural(draft)) refreshControllerTree();
    else if ([...before.draft.values(), ...draft.values()].some(({ attribute }) => ["treeView", "level", "isFolder"].includes(attribute))) renderTree();
    renderInspector();
    updateDraft({ viewOrigin: origin ? [origin.left, origin.top] : undefined });
    status(redoing ? t("Taslak değişikliği yinelendi.", "Draft change redone.") : t("Taslak değişikliği geri alındı.", "Draft change undone."));
    return;
  }
  if (hasDraft()) return;
  const from = redoing ? redo : undo;
  const to = redoing ? undo : redo;
  const entry = from.at(-1);
  if (!entry) return;
  setBusy(true);
  try {
    const baseRevision = entry.linkedPrimary ? await controllerReplayBase(entry, redoing) : workspace.revision;
    const result = await json(apiPath("/restore"), {
      baseRevision,
      ...(entry.linkedPrimary && { requireCurrentBase: true }),
      sourceRevision: redoing ? entry.after : entry.before,
      mutationId: crypto.randomUUID(),
      message: redoing ? t("Yinele", "Redo") : t("Geri al", "Undo"),
      files: entry.files.map((file) => ({ path: file.path, hash: redoing ? file.beforeHash : file.afterHash })),
    });
    const linked = entry.linkedPrimary ? entry.files.filter(({ path }) => path !== entry.linkedPrimary) : [];
    const held = advanceLinkedDrafts(redoing ? linked : linked.map(({ beforeHash, afterHash, ...file }) => ({
      ...file, beforeHash: afterHash, afterHash: beforeHash,
    })), baseRevision, result.revision);
    clearDraft();
    from.pop(); to.push(entry);
    workspace.revision = result.revision;
    await refreshCatalog(result.revision);
    if (current && currentResource()) await openComponent(current.path, { preserve: true, internal: true });
    else {
      const available = catalog.resources.find((resource) => resource.kind === "component");
      if (available) await openComponent(available.path, { internal: true });
    }
    status((redoing
      ? t(`Yineleme R${result.revision} olarak kaydedildi.`, `Redo saved as R${result.revision}.`)
      : t(`Geri alma R${result.revision} olarak kaydedildi.`, `Undo saved as R${result.revision}.`)) + linkedDraftNotice(held));
  } catch (error) {
    if (error.status === 409 && error.details?.error !== "revision_precondition") showConflict(error, entry.files[0].path);
    else status(error.message, true);
  }
  finally { setBusy(false); }
}

async function save() {
  if (!current || busy || opening) return;
  try {
    const owner = current;
    const finishingNumber = finishNumberEdit(true);
    if (finishingNumber?.then) await finishingNumber;
    if (current !== owner || busy || opening || !hasDraft()) return;
    const plan = pendingControllerPlan();
    return applyEdits(current.path, current.hash, pendingOperations(plan),
      t("Düzenle · ", "Edit · ") + componentName(current.path), current.revision, plan.referenceChanges);
  }
  catch (error) { status(error.message, true); }
}

function structural(operation) {
  if (!current) return;
  if (hasDraft()) { status(t("Önce özellik değişikliklerini kaydet.", "Save the property changes first."), true); return; }
  const operations = Array.isArray(operation) ? operation : [operation];
  return applyEdits(current.path, current.hash, operations, t("Hiyerarşi · ", "Hierarchy · ") + componentName(current.path));
}

function canvasSelection(root) {
  const display = child(root, "displayList")?.children ?? [];
  const selected = display.filter((node) => selectedKeys.has(node.key) && node.attrs.id && !objectLocked(node.attrs.id));
  const groups = new Set(selected.filter(({ tag }) => tag === "group").map(({ attrs }) => attrs.id));
  if (!groups.size) return selected;
  const byId = new Map(display.map((node) => [node.attrs.id, node]));
  return selected.filter((node) => {
    const visited = new Set([node.attrs.id]);
    let group = node.attrs.group;
    while (group && !visited.has(group)) {
      if (groups.has(group)) return false;
      visited.add(group);
      group = byId.get(group)?.attrs.group;
    }
    return true;
  });
}

function removeSelectedLayers() {
  const root = effectiveRoot();
  const display = child(root, "displayList");
  const layers = display?.children ?? [];
  const selected = new Set();
  for (const key of selectedKeys) {
    const node = findNode(root, key);
    if (!node) continue;
    const parent = findNode(root, key.slice(0, key.lastIndexOf(":")));
    if (parent !== display && !(node.tag === "item" && (parent?.tag === "list" || isTreeList(parent)))) continue;
    if (objectLocked(node.attrs.id) || (parent !== display && objectLocked(parent.attrs.id))) {
      status(t("Seçimde kilitli öğe var.", "The selection includes a locked item."), true);
      return;
    }
    if (isTreeList(parent)) {
      const rows = treeRows(parent.children.filter(({ tag }) => tag === "item"));
      const row = rows.find(({ item }) => item === node);
      for (const { item } of treeBranch(rows, row)) selected.add(item);
    } else selected.add(node);
  }
  if (!selected.size) return;
  const before = draftState();
  const ids = new Set(layers.filter(node => selected.has(node) && node.attrs.id).map(({ attrs }) => attrs.id));
  const groups = new Map(layers.filter(node => selected.has(node) && node.tag === "group" && node.attrs.id).map(({ attrs }) => [attrs.id, attrs.group]));
  const remove = ({ key }) => {
    if (findNode(current.root, key)) draft.set("remove:" + key, { type: "remove", key });
  };
  for (const node of layers) {
    if (selected.has(node) || !groups.has(node.attrs.group)) continue;
    let group = node.attrs.group;
    const visited = new Set();
    while (groups.has(group) && !visited.has(group)) {
      visited.add(group);
      group = groups.get(group);
    }
    prepareSet(node.key, "group", visited.has(group) ? null : group ?? null, undefined, false);
  }
  if (ids.has(root.attrs.mask)) prepareSet(root.key, "mask", null, undefined, false);
  for (const parent of [root, ...layers, ...root.children.filter(({ tag }) => tag === "controller" || tag === "transition")]) {
    if (selected.has(parent)) continue;
    for (const ref of parent.children) {
      if (ref.tag === "relation" || (parent.tag === "transition" && ref.tag === "item")) {
        if (ids.has(ref.attrs.target)) remove(ref);
      } else if (parent.tag === "controller" && ref.tag === "action" && ids.has(ref.attrs.objectId)) remove(ref);
    }
  }
  for (const [key, operation] of draft) {
    if (operation.type !== "controller" || !operation.edit.actions?.some(({ objectId }) => ids.has(objectId))) continue;
    const actions = operation.edit.actions.filter(({ objectId }) => !ids.has(objectId));
    draft.set(key, { ...operation, edit: { ...operation.edit, actions } });
  }
  selected.forEach(remove);
  finishDrag(null, true);
  refreshControllerTree();
  renderInspector();
  recordDraft(before);
  $("canvas-viewport").focus({ preventScroll: true });
}

function selectedCanvasLayout(root, elements) {
  const chosen = new Set(canvasSelection(root).map(({ key }) => key));
  return elements.filter(({ key }) => chosen.has(key));
}

function arrangeCanvas(command, grid) {
  if (!current || busy || opening || !editable() || !isCanvasEdit() || !previewResult?.committed) return false;
  const root = effectiveRoot();
  const { elements, sourceSize, containerSize, controllers } = previewResult;
  const items = selectedCanvasLayout(root, elements);
  const targets = arrangementTargets(command, items, containerSize ?? sourceSize, activeKey, grid);
  const edits = arrangementEdits(root, targets, elements, controllers, sourceSize, containerSize ?? sourceSize,
    (node) => objectLocked(node.attrs.id));
  const before = draftState();
  let changed = false;
  for (const { key, attribute, value } of edits) changed = prepareSet(key, attribute, value, undefined, false) || changed;
  if (changed) {
    renderInspector();
    recordDraft(before);
  }
  return changed;
}

async function showCanvasGrid() {
  const owner = current;
  if (!previewResult?.committed) await drawPreview();
  if (owner !== current || !previewResult?.committed) return;
  const items = selectedCanvasLayout(effectiveRoot(), previewResult.elements);
  if (items.length < 2) return;
  const measured = measureGrid(items);
  const inputs = [
    [t("Sütun sayısı", "Column count"), measured.columns, 1],
    [t("Sütun aralığı", "Column gap"), measured.columnGap, .01],
    [t("Satır aralığı", "Row gap"), measured.rowGap, .01],
  ].map(([label, value, step]) => {
    const input = element("input", "field-input");
    input.type = "number";
    input.value = value;
    input.step = step;
    return [label, input];
  });
  const columnCount = inputs[0][1];
  columnCount.min = "1";
  const rowCount = element("output", "grid-row-count");
  const syncRows = () => {
    const columns = columnCount.valueAsNumber;
    rowCount.value = Number.isSafeInteger(columns) && columns > 0 ? String(Math.ceil(items.length / columns)) : "";
  };
  columnCount.addEventListener("input", syncRows);
  syncRows();
  const message = element("p", "error");
  const apply = button(t("Diz", "Arrange"), () => {
    const [columns, columnGap, rowGap] = inputs.map(([, input]) => input.valueAsNumber);
    if (!Number.isSafeInteger(columns) || columns < 1 || !Number.isFinite(columnGap) || !Number.isFinite(rowGap)) {
      message.textContent = t("Pozitif bir sütun sayısı ve geçerli aralıklar gir.", "Enter a positive column count and valid gaps.");
      return;
    }
    $("dialog").close();
    arrangeCanvas("grid", { columns, columnGap, rowGap });
  }, "arrange-grid", "primary");
  const fields = inputs.map(([label, input]) => field(label, input));
  fields.splice(1, 0, field(t("Satır sayısı", "Row count"), rowCount));
  dialog(t("Izgara düzeni", "Grid layout"), [...fields, message, apply]);
  columnCount.focus();
}

function canvasGroupsToUngroup(root, selected) {
  const display = child(root, "displayList")?.children ?? [];
  const wanted = new Set(selected.map((node) => node.tag === "group" ? node.attrs.id : node.attrs.group));
  return new Map(display.filter((node) => node.tag === "group" && wanted.has(node.attrs.id) && !objectLocked(node.attrs.id) &&
    !display.some((member) => member.attrs.group === node.attrs.id && objectLocked(member.attrs.id))).map((node) => [node.attrs.id, node]));
}

async function changeCanvasGroup(command) {
  if (!current || busy || opening || !editable() || !isCanvasEdit()) return;
  if (hasDraft()) {
    status(t("Önce özellik değişikliklerini kaydet.", "Save the property changes first."), true);
    return;
  }
  const { path, hash, root } = current;
  const display = child(root, "displayList");
  const selected = canvasSelection(root);
  if (!display || !selected.length) return;
  const operations = [];
  const setGroup = (node, value) => operations.push({ type: "set", key: node.key, attribute: "group", value });
  let nextSelection;
  if (command === "group") {
    if (selected.length < 2 || !previewResult?.committed) return;
    const keysToGroup = new Set(selected.map(({ key }) => key));
    const bounds = previewResult.elements.filter(({ key }) => keysToGroup.has(key)).map((entry) => entry.sourceBounds ?? entry.bounds);
    if (bounds.length !== selected.length) return;
    const x = Math.min(...bounds.map((box) => box.x)), y = Math.min(...bounds.map((box) => box.y));
    const right = Math.max(...bounds.map((box) => box.x + box.width)), bottom = Math.max(...bounds.map((box) => box.y + box.height));
    const tuple = (...values) => values.map((value) => Number(value.toFixed(2))).join(",");
    const commonGroup = selected[0].attrs.group;
    const label = t("Grup", "Group");
    const names = new Set(display.children.map(({ attrs }) => attrs.name));
    let name = label;
    for (let index = 2; names.has(name); index++) name = label + " " + index;
    const id = newNodeId();
    const attrs = { id, name, xy: tuple(x, y), size: tuple(right - x, bottom - y) };
    if (commonGroup && selected.every((node) => node.attrs.group === commonGroup)) attrs.group = commonGroup;
    for (const node of selected) setGroup(node, id);
    operations.push({ type: "insert", key: display.key, before: selected[0].key, xml: xmlTag("group", attrs) });
    nextSelection = [id];
  } else {
    const groups = canvasGroupsToUngroup(root, selected);
    if (!groups.size) return;
    nextSelection = [];
    for (const node of display.children) {
      if (groups.has(node.attrs.id)) continue;
      let parent = node.attrs.group;
      if (groups.has(parent)) {
        const visited = new Set();
        while (groups.has(parent) && !visited.has(parent)) {
          visited.add(parent);
          parent = groups.get(parent).attrs.group;
        }
        setGroup(node, visited.has(parent) ? null : parent || null);
        nextSelection.push(node.attrs.id);
      }
      for (const relation of node.children.filter((entry) => entry.tag === "relation" && groups.has(entry.attrs.target))) {
        operations.push({ type: "remove", key: relation.key });
      }
    }
    for (const relation of root.children.filter((entry) => entry.tag === "relation" && groups.has(entry.attrs.target))) {
      operations.push({ type: "remove", key: relation.key });
    }
    for (const node of groups.values()) operations.push({ type: "remove", key: node.key });
  }
  const message = command === "group" ? t("Seçimi grupla", "Group selection") : t("Grubu çöz", "Ungroup selection");
  if (await applyEdits(path, hash, operations, message) && current?.path === path) {
    const keys = (child(current.root, "displayList")?.children ?? []).filter((node) => nextSelection.includes(node.attrs.id)).map((node) => node.key);
    if (!keys.length) selectNode("0");
    else keys.forEach((key, index) => selectNode(key, index > 0));
  }
}

function canvasLayersAt(event, art) {
  const hits = document.elementsFromPoint(event.clientX, event.clientY);
  return [...new Set(hits.map((hit) => hit.closest("[data-fairy-key]")).filter((group) => group && art.contains(group)))];
}

function toolPoint(event, layer) {
  const transform = layer.getScreenCTM();
  return transform ? new DOMPoint(event.clientX, event.clientY).matrixTransform(transform.inverse()) : null;
}

function dragGeometry(groups, layer, size) {
  const inverse = layer.getScreenCTM().inverse();
  function extent(view, width, height) {
    const matrix = view.getScreenCTM();
    if (!matrix) return null;
    const local = inverse.multiply(matrix);
    const corners = [[0, 0], [width, 0], [width, height], [0, height]].map(([x, y]) => new DOMPoint(x, y).matrixTransform(local));
    const xs = corners.map((point) => point.x), ys = corners.map((point) => point.y);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  }
  const targets = [];
  let bounds;
  for (const peer of layer.children) {
    if (!peer.hasAttribute("data-fairy-key")) continue;
    const selected = groups.has(peer);
    if (!selected && peer.hasAttribute("data-fairy-alpha-zero")) continue;
    const border = peer.querySelector(":scope > .fairy-visual-outline");
    const width = Number(border?.getAttribute("width")), height = Number(border?.getAttribute("height"));
    if (!(width > 0 && height > 0)) continue;
    const box = extent(peer, width, height);
    if (!box) continue;
    if (!selected) targets.push(box);
    else if (!bounds) bounds = box;
    else bounds = [Math.min(bounds[0], box[0]), Math.min(bounds[1], box[1]), Math.max(bounds[2], box[2]), Math.max(bounds[3], box[3])];
  }
  if (!bounds || bounds[2] <= bounds[0] || bounds[3] <= bounds[1]) return null;
  const art = extent(layer.ownerSVGElement, ...size);
  if (art) targets.push(art);
  return { bounds, targets };
}

const resizeDirections = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];

function renderResizeHandles(layer, matrix, extent, origin = [0, 0]) {
  const [a, b, c, d, tx, ty] = matrix;
  const point = (u, v) => [a * u + c * v + tx, b * u + d * v + ty];
  const at = (x, y) => point(origin[0] + extent[0] * (x + 1) / 2, origin[1] + extent[1] * (y + 1) / 2);
  layer.firstElementChild.setAttribute("points", [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => at(x, y).join(",")).join(" "));
  const edge = 7 / zoom;
  for (const grip of Array.from(layer.children).slice(1)) {
    const [x, y] = grip.dataset.fairyResizeHandle.split(",").map(Number);
    const [left, top] = at(x, y);
    grip.setAttribute("x", left - edge / 2);
    grip.setAttribute("y", top - edge / 2);
    grip.setAttribute("width", edge);
    grip.setAttribute("height", edge);
    const angle = Math.atan2(b * x + d * y, a * x + c * y);
    grip.style.cursor = ["ew", "nwse", "ns", "nesw"][(Math.round(angle * 4 / Math.PI) + 4) % 4] + "-resize";
  }
}

function paintResizeHandles() {
  if (drag?.resize) return;
  const art = $("scene").querySelector(":scope > svg");
  const previous = art?.querySelector(":scope > .fairy-resize-handles");
  const item = selectedKeys.size === 1 && previewResult?.elements.find(({ key }) => key === activeKey);
  const transform = item?.editTransform;
  const group = transform && art?.querySelector(`[data-fairy-key="${CSS.escape(activeKey)}"]`);
  if (!group || !transform || transform.fixedSize || !moveTool || !isCanvasEdit() || !editable() || busy || opening || timeline ||
      placementTool || handToolActive() || drag?.moved || objectLocked(item.id) || !(item.bounds.width > 0 && item.bounds.height > 0)) {
    previous?.remove();
    return;
  }
  let layer = previous;
  if (layer?.dataset.resizeKey !== activeKey) {
    layer?.remove();
    layer = document.createElementNS(art.namespaceURI, "g");
    layer.setAttribute("class", "fairy-resize-handles");
    layer.setAttribute("aria-hidden", "true");
    layer.setAttribute("data-fairy-type", group.dataset.fairyType);
    layer.dataset.resizeKey = activeKey;
    const outline = document.createElementNS(art.namespaceURI, "polygon");
    outline.setAttribute("vector-effect", "non-scaling-stroke");
    layer.append(outline);
    for (const direction of resizeDirections) {
      if (transform.fixedHeight && direction[1]) continue;
      const grip = document.createElementNS(art.namespaceURI, "rect");
      grip.setAttribute("vector-effect", "non-scaling-stroke");
      grip.dataset.fairyResizeHandle = direction.join(",");
      layer.append(grip);
    }
    art.append(layer);
  }
  renderResizeHandles(layer, transform.matrix, [item.bounds.width, item.bounds.height]);
}

let skipCanvasClick = false;

function startResize(event, grip) {
  if (numberEdit || numberCommit || previewRendering) return;
  const layer = grip.parentNode;
  const item = previewResult.elements.find(({ key }) => key === layer.dataset.resizeKey);
  const group = layer.ownerSVGElement.querySelector(`[data-fairy-key="${CSS.escape(layer.dataset.resizeKey)}"]`);
  const inverse = group?.getScreenCTM()?.inverse();
  if (!item?.editTransform || !Number.isFinite(inverse?.a) || objectLocked(item.id)) return;
  const start = new DOMPoint(event.clientX, event.clientY).matrixTransform(inverse);
  const { left, top } = layer.ownerSVGElement.getBoundingClientRect();
  event.preventDefault();
  $("canvas-viewport").setPointerCapture(event.pointerId);
  skipCanvasClick = true;
  drag = {
    id: event.pointerId, group, resize: true, layer, item, start, inverse, owner: current, root: effectiveRoot(),
    direction: grip.dataset.fairyResizeHandle.split(",").map(Number), preview: previewResult,
    viewOrigin: [left, top], layout: canvasLayoutOptions(current, true), measure: element("div"),
    client: [event.clientX, event.clientY], moved: false, frame: 0,
  };
}

function resizeIsCurrent({ owner, item }) {
  return current === owner && !opening && editable() && isCanvasEdit() && !objectLocked(item.id);
}

async function projectResize(state, geometry) {
  if (!resizeIsCurrent(state)) return null;
  const { owner, item, root, preview } = state;
  const targets = geometry.extent.map((size, axis) => ({ key: item.key, axis, size }))
    .filter(({ axis, size }) => Math.abs(size - (axis === 0 ? item.bounds.width : item.bounds.height)) >= .005);
  const locked = (node) => objectLocked(node.attrs.id);
  const changes = arrangementEdits(root, targets, preview.elements, preview.controllers, preview.sourceSize,
    preview.containerSize ?? preview.sourceSize, locked);
  if (!changes.length) return { geometry, root, changes };
  const baseSize = changes.findIndex(({ key, attribute }) => key === item.key && attribute === "size");
  if (baseSize >= 0 && item.editTransform.pivot !== undefined) {
    const node = findNode(root, item.key);
    changes.splice(baseSize, 1, ...numericResizeEdits(node, changes[baseSize].value, undefined, { item, sourceSize: preview.sourceSize }));
  }
  const component = { ...owner, root: effectiveRoot(false, changes) };
  // Measure the resized pivot and relations before aligning the stationary handle.
  const projected = await renderPreview({
    mount: state.measure, measureFrom: $("scene"), component, catalog, assetUrl,
    loadComponent: (path) => loadComponent(path, owner.revision), onSelect: () => {}, options: state.layout,
  });
  const after = projected.elements.find(({ key }) => key === item.key);
  if (!resizeIsCurrent(state) || !after?.editTransform) return null;
  const offset = resizeAnchorDelta(item, after, geometry.fixed);
  const anchor = offset.map((delta, axis) => ({ key: item.key, axis, delta }));
  const anchorEdits = arrangementEdits(component.root, anchor, projected.elements, projected.controllers, projected.sourceSize,
    projected.containerSize ?? projected.sourceSize, locked);
  changes.push(...anchorEdits);
  return { geometry, root: anchorEdits.length ? effectiveRoot(false, changes) : component.root, changes };
}

function paintResizePreview(state, preview) {
  state.painted = true;
  const art = $("scene").querySelector(":scope > svg");
  const resized = preview.elements.find(({ key }) => key === state.item.key);
  if (art) {
    art.id = "atolye-active-canvas";
    if (drag === state) {
      art.append(state.layer);
      if (resized?.editTransform && state.geometry === state.projection?.geometry) {
        renderResizeHandles(state.layer, resized.editTransform.matrix, [resized.bounds.width, resized.bounds.height]);
      } else renderResizeHandles(state.layer, state.item.editTransform.matrix, state.geometry.extent, state.geometry.origin);
    }
  }
  applyZoom();
  restoreCanvasOrigin(state.viewOrigin);
  updateInspectorDetails();
  if (activeKey !== state.item.key || !resized) return;
  const size = [resized.bounds.width, resized.bounds.height];
  for (const input of $("inspector").querySelectorAll('[data-live-number="size"][data-number-axis]')) {
    const value = String(Number(size[Number(input.dataset.numberAxis)].toFixed(2)));
    if (input.value !== value) {
      input.value = value;
      input.setAttribute("value", value);
    }
  }
}

function queueResizePreview(state) {
  if (state.frame || state.running) return;
  state.frame = requestAnimationFrame(() => {
    state.frame = 0;
    if (drag !== state || !resizeIsCurrent(state)) return;
    const geometry = state.geometry;
    state.running = (async () => {
      const projection = await projectResize(state, geometry);
      if (drag !== state || !projection) return;
      state.projection = projection;
      await drawPreview({ resizing: { state, root: projection.root } });
    })().catch((error) => {
      if (drag === state) status(error.message, true);
    }).finally(() => {
      state.running = null;
      if (drag === state && geometry !== state.geometry) queueResizePreview(state);
    });
  });
}

async function commitResize(state) {
  const view = { viewOrigin: state.viewOrigin };
  let projection;
  setBusy(true);
  try {
    await state.running;
    if (!resizeIsCurrent(state)) return;
    const frame = renderId;
    projection = state.projection?.geometry === state.geometry ? state.projection : await projectResize(state, state.geometry);
    if (frame !== renderId || !resizeIsCurrent(state)) return;
  } catch (error) {
    if (current === state.owner) status(error.message, true);
  } finally { setBusy(false); }
  const before = draftState();
  let changed = false;
  for (const { key, attribute, value } of projection?.changes ?? []) changed = prepareSet(key, attribute, value, undefined, false) || changed;
  if (changed || state.painted) {
    renderInspector();
    if (changed) await recordDraft(before, view); else await drawPreview(view);
  }
}

function startDrag(event) {
  if (drag) return;
  skipCanvasClick = false;
  if (canvasTool !== "select" || placementTool || handToolActive() || !moveTool || !isCanvasEdit() || busy || opening ||
      numberEdit || numberCommit || previewRendering || !editable() || !current || !previewResult?.committed || event.button !== 0) return;
  const grip = event.target.closest?.("[data-fairy-resize-handle]");
  if (grip && !event.altKey) { startResize(event, grip); return; }
  if (event.shiftKey) return;
  let group = event.target.closest?.("[data-fairy-key]");
  if (activeKey !== "0" && !selectedKeys.has(group?.dataset.fairyKey)) {
    const art = $("scene").querySelector(":scope > svg");
    if (art?.contains(event.target)) {
      group = canvasLayersAt(event, art).find((layer) => selectedKeys.has(layer.dataset.fairyKey)) ?? group;
    }
  }
  const root = effectiveRoot();
  const node = group ? findNode(root, group.dataset.fairyKey) : null;
  if (!node) return;
  const keys = selectedKeys.has(node.key) ? selectedKeys : new Set([node.key]);
  const nodes = [...keys].map((key) => findNode(root, key)).filter(Boolean);
  const locked = (entry) => objectLocked(entry.attrs.id);
  if (nodes.some(locked)) {
    if (!event.altKey) status(t("Seçimde kilitli öğe var.", "The selection includes a locked item."), true);
    return;
  }
  const layer = group.parentElement;
  const start = toolPoint(event, layer);
  if (!start) return;
  const display = child(root, "displayList")?.children ?? [];
  const movable = new Map();
  function addMover(entry) {
    if (movable.has(entry.key) || locked(entry)) return;
    movable.set(entry.key, entry);
    if (entry.tag === "group" && entry.attrs.id) {
      for (const member of display) if (member.attrs.group === entry.attrs.id) addMover(member);
    }
  }
  for (const entry of nodes) addMover(entry);
  const groups = new Map([...layer.children].filter((entry) => movable.has(entry.dataset?.fairyKey))
    .map((entry) => [entry, entry.getAttribute("transform") || ""]));
  drag = {
    id: event.pointerId, group, groups, layer, key: node.key, multiple: keys.size > 1, root, movable,
    owner: current, project: workspace, preview: previewResult, frame: renderId,
    geometry: dragGeometry(groups, layer, previewResult.size), start,
    client: [event.clientX, event.clientY], offset: [0, 0], moved: false,
  };
}

function moveDrag(event) {
  if (drag?.id !== event.pointerId || !drag.resize && !drag.group.isConnected) return;
  if (!drag.moved && Math.hypot(event.clientX - drag.client[0], event.clientY - drag.client[1]) < 4) return;
  if (drag.resize) {
    const { item, layer, start, inverse, direction } = drag;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(inverse);
    const { bounds, editTransform } = item;
    const pivot = editTransform.pivot?.split(",").map(Number);
    const geometry = resizeFromHandle([bounds.width, bounds.height], direction, [point.x - start.x, point.y - start.y],
      !editTransform.fixedHeight && (event.shiftKey || editTransform.aspect), pivot?.length === 2 && pivot.every(Number.isFinite) ? pivot : undefined);
    if (geometry.extent.every((size, axis) => size === drag.geometry?.extent[axis])) return;
    drag.geometry = geometry;
    drag.moved = true;
    $("canvas-viewport").classList.add("is-resizing-object");
    renderResizeHandles(layer, editTransform.matrix, drag.geometry.extent, drag.geometry.origin);
    queueResizePreview(drag);
    return;
  }
  if (!drag.moved) {
    drag.moved = true;
    skipCanvasClick = true;
    paintResizeHandles();
    $("canvas-viewport").setPointerCapture(event.pointerId);
    drag.guideLayer = document.createElementNS(drag.group.namespaceURI, "g");
    drag.guideLayer.setAttribute("class", "fairy-alignment-guides");
    drag.guideLayer.setAttribute("aria-hidden", "true");
    drag.layer.append(drag.guideLayer);
  }
  const point = toolPoint(event, drag.layer);
  if (!point) return;
  const offset = [point.x - drag.start.x, point.y - drag.start.y];
  const enabled = drag.geometry && !event.altKey && $("alignment-guides").getAttribute("aria-pressed") === "true";
  const aligned = enabled ? alignmentGuides(drag.geometry.bounds, offset, drag.geometry.targets, 6 / zoom) : { offset, lines: [] };
  drag.offset = aligned.offset;
  drag.guideLayer.replaceChildren(...aligned.lines.map((coordinates) => {
    const line = document.createElementNS(drag.group.namespaceURI, "line");
    for (const [index, attribute] of ["x1", "y1", "x2", "y2"].entries()) line.setAttribute(attribute, coordinates[index]);
    line.setAttribute("vector-effect", "non-scaling-stroke");
    return line;
  }));
  for (const [group, transform] of drag.groups) group.setAttribute("transform", "translate(" + drag.offset.join(" ") + ") " + transform);
  shareGesture({ keys: [...drag.groups.keys()].map(({ dataset }) => dataset.fairyKey), offset: drag.offset });
}

function restoreMovedLayers(state) {
  for (const [group, transform] of state.groups) if (group.isConnected) group.setAttribute("transform", transform);
  paintResizeHandles();
}

async function commitMove(state) {
  const { owner, project, frame, preview, root, movable, offset } = state;
  const { elements, controllers, sourceSize, containerSize = preview.size } = preview;
  const locked = (entry) => objectLocked(entry.attrs.id);
  const valid = () => current === owner && workspace === project && renderId === frame && state.group.isConnected &&
    !opening && isCanvasEdit() && editable() && ![...movable.values()].some(locked);
  const targets = elements.filter(({ key }) => movable.has(key));
  const offsets = new Map(targets.map(({ key }, index) => [key, index * 2]));
  const changesFor = (deltas) => [...movable.values()].flatMap((entry) => {
    const index = offsets.get(entry.key);
    const adjustment = deltas && index !== undefined ? deltas.slice(index, index + 2) : offset;
    return adjustment.some((axis) => Math.abs(axis) >= .005)
      ? movePositions(root, entry, adjustment, controllers, containerSize, locked, false) : [];
  });

  try {
    if (!valid()) return;
    let changes, error = 0;
    const projectMove = targets.length && (preview.safeAreaActive || targets.length > 1 ||
      sourceSize.some((axis, index) => axis !== containerSize[index]) || root.children.some(({ tag, attrs }) => tag === "relation" && attrs.target));
    if (projectMove) {
      const initial = targets.flatMap((item) => offset.map((delta, axis) => delta / (item.editTransform?.placement[axis] || 1)));
      const expected = targets.flatMap(({ bounds }) => [bounds.x + offset[0], bounds.y + offset[1]]);
      const mount = element("div");
      const options = canvasLayoutOptions(owner, true);
      setBusy(true);
      try {
        const result = await solveCanvasMove(initial, expected, async (deltas) => {
          if (!valid()) return null;
          const edits = changesFor(deltas);
          const component = { ...owner, root: edits.length ? effectiveRoot(false, edits) : root };
          const projected = await renderPreview({
            mount, measureFrom: $("scene"), component, catalog, assetUrl, options, onSelect: () => {},
            loadComponent: (path) => loadComponent(path, owner.revision),
          });
          if (!valid()) return null;
          const points = new Map(projected.elements.map(({ key, bounds }) => [key, [bounds.x, bounds.y]]));
          if (targets.some(({ key }) => !points.has(key))) return null;
          return { points: targets.flatMap(({ key }) => points.get(key)), changes: edits };
        });
        if (!result) return;
        ({ changes, error } = result);
      } finally { if (workspace === project || !workspace) setBusy(false); }
    } else changes = changesFor();
    if (!valid()) return;

    const before = draftState();
    const previousRedo = draftRedo;
    let changed = false;
    for (const { key, attribute, value } of changes) changed = prepareSet(key, attribute, value, undefined, false) || changed;
    if (!state.multiple) selectNode(state.key); else renderInspector();
    if (changed) {
      const redraw = renderId + 1;
      const drawn = await recordDraft(before);
      if (!drawn && current === owner && renderId === redraw && state.group.isConnected && draftUndo.at(-1) === before) {
        ({ draft, inserts } = before);
        draftUndo.pop();
        draftRedo = previousRedo;
        renderInspector();
        updateActions();
        return;
      }
    }
    if (current === owner && (error > .03 || !changes.length)) {
      status(t("Bağlı öğelerin konumu bıraktığınız noktaya tam taşınamadı.", "Linked items could not be placed exactly at the drop point."), true);
    }
  } catch (error) {
    if (current === owner) status(error.message, true);
  } finally {
    restoreMovedLayers(state);
    if (!drag?.moved && current === owner) shareGesture(null);
  }
}

function finishDrag(event, cancel = false, redraw = true) {
  if (!drag || event && drag.id !== event.pointerId) return;
  const state = drag;
  drag = null;
  if (state.resize) {
    cancelAnimationFrame(state.frame);
    const viewport = $("canvas-viewport");
    viewport.classList.remove("is-resizing-object");
    if (cancel && viewport.hasPointerCapture(state.id)) viewport.releasePointerCapture(state.id);
    paintResizeHandles();
    if (state.moved && !cancel && resizeIsCurrent(state)) void commitResize(state);
    else if (state.owner === current && (state.painted || state.running)) {
      renderInspector();
      if (redraw) void drawPreview({ viewOrigin: state.viewOrigin });
    }
    return;
  }
  state.guideLayer?.remove();
  if (!state.moved) return;
  if (cancel) {
    const viewport = $("canvas-viewport");
    if (viewport.hasPointerCapture(state.id)) viewport.releasePointerCapture(state.id);
    restoreMovedLayers(state);
    shareGesture(null);
    return;
  }
  void commitMove(state);
}

const newNodeId = () => "n_" + crypto.randomUUID().replaceAll("-", "").slice(0, 10);

function newDefinition(type, title) {
  const buttonType = ["Common", "Check", "Radio"].includes(type);
  const labelType = type === "Label" || buttonType;
  const extension = buttonType ? "Button" : type;
  const background = xmlTag("graph", { id: newNodeId(), name: "background", xy: "0,0", size: "208,60", type: "rect", lineSize: "0", fillColor: "#263e56", corner: "6" });
  const iconLoader = xmlTag("loader", { id: newNodeId(), name: "icon", xy: "12,15", size: "30,30", align: "center", vAlign: "middle", fill: "scale" });
  const label = xmlTag("text", { id: newNodeId(), name: "title", xy: "50,14", size: "146,32", autoSize: "shrink", vAlign: "middle", fontSize: "21", color: "#f1f4f8", text: title });
  const controller = buttonType ? xmlTag("controller", { name: "button", pages: "0,up,1,down,2,over,3,selectedOver", selected: "0" }) : "";
  const metadata = buttonType ? xmlTag("Button", { mode: type, downEffect: "dark", downEffectValue: "0.8" }) : type === "Label" ? xmlTag("Label") : "";
  const attrs = { size: "208,60", ...(extension === "Component" ? {} : { extention: extension }) };
  return '<?xml version="1.0" encoding="utf-8"?>\n' + xmlTag("component", attrs, controller + (labelType ? xmlTag("displayList", {}, background + iconLoader + label) : "<displayList/>") + metadata) + "\n";
}

function showNewComponent() {
  if (!workspace || busy || !editable()) return;
  const packages = catalog.packages.filter((item) => !item.branch);
  if (!packages.length) return;
  const owner = currentResource();
  const packageId = options(packages.map((item) => [item.id, item.name]), owner?.packageId || packages[0].id, t("Hedef paket", "Target package"));
  const type = options([
    ["Component", displayType("Component")], ["Common", t("Düğme / Normal", "Button / Common")],
    ["Check", t("Düğme / Onay", "Button / Check")], ["Radio", t("Düğme / Tek seçim", "Button / Radio")], ["Label", displayType("Label")],
  ], "Check", t("Bileşen türü", "Component type"));
  const name = element("input", "field-input");
  name.setAttribute("aria-label", t("Bileşen dosya adı", "Component file name"));
  name.placeholder = t("Örn. buttonWorkshop", "E.g. buttonWorkshop");
  const error = element("p", "error");
  const create = button(t("Bileşeni oluştur", "Create component"), async () => {
    const label = name.value.trim();
    if (!/^[\p{L}\p{N}_-][\p{L}\p{N}_ -]{0,79}$/u.test(label)) { error.textContent = t("Dosya adına harf, rakam, boşluk, tire veya alt çizgi kullan.", "Use letters, numbers, spaces, hyphens, or underscores in the file name."); return; }
    if (busy) return;
    const pkg = packages.find((item) => item.id === packageId.value);
    if (!pkg) return;
    let revision = workspace.revision;
    setBusy(true);
    create.disabled = true;
    try {
      const registry = await loadComponent(pkg.path, revision);
      revision = registry.revision;
      const resources = child(registry.root, "resources");
      if (!resources) throw new Error(t("Paketin kaynak kaydı bulunamadı.", "Could not find the package resource registry."));
      const file = label + ".xml";
      const path = pkg.path.slice(0, pkg.path.lastIndexOf("/") + 1) + file;
      const id = crypto.randomUUID().replaceAll("-", "").slice(0, 8);
      const result = await json(apiPath("/edits"), {
        baseRevision: revision,
        mutationId: crypto.randomUUID(),
        message: t("Bileşen oluştur · ", "Create component · ") + label,
        files: [
          { path, hash: null, operations: [{ type: "create-xml", text: newDefinition(type.value, label) }] },
          { path: pkg.path, hash: registry.hash, operations: [{ type: "insert", key: resources.key, xml: xmlTag("component", { id, name: file, path: "/" }) }] },
        ],
      });
      undo.push({ before: revision, after: result.revision, files: result.files.map((item) => ({
        path: item.path, beforeHash: item.path === pkg.path ? registry.hash : null, afterHash: item.hash,
      })) });
      redo = [];
      $("dialog").close();
      await refreshCatalog(result.revision);
      await openComponent(path, { internal: true });
      status(label + t(" eklendi · R", " added · R") + result.revision);
    } catch (problem) { error.textContent = problem.message; }
    finally { setBusy(false); create.disabled = false; }
  }, "plus", "primary");
  dialog(t("Yeni FairyGUI bileşeni", "New FairyGUI component"), [packageId, type, name, error, create]);
}

function showAdd(initialType = "instance", at = null) {
  if (!current || busy || opening || !editable() || !isCanvasEdit()) return;
  const selected = findNode(current.root, activeKey) || current.root;
  const displayList = child(current.root, "displayList");
  const selectedType = typeOf(selected);
  const sourceParent = selected.tag === "item" && findNode(current.root, selected.key.slice(0, selected.key.lastIndexOf(":")));
  const treeItems = isTreeList(sourceParent) ? treeRows(sourceParent.children.filter((entry) => entry.tag === "item")) : null;
  const selectedTreeNode = treeItems?.find((row) => row.item === selected);
  const definitions = [
    ["instance", t("Bileşen örneği", "Component instance")], ["image", displayType("Image")], ["text", displayType("Text")], ["richtext", displayType("RichText")],
    ["inputtext", displayType("InputText")],
    ["graph", displayType("Graph")], ["loader", displayType("Loader")], ["loader3d", t("3B yükleyici", "3D loader")], ["list", "GList"], ["tree", "GTree"],
    ["controller", "Controller"], ["transition", displayType("Transition")]
  ];
  if (selected.key !== "0" && selected.attrs.id) definitions.push(["relation", t("Seçime ilişki ekle", "Relation for the selection")]);
  if (["GList", "GTree"].includes(selectedType)) definitions.push(["item", t("Liste öğesi", "List item")]);
  if (selectedTreeNode) {
    definitions.push(["treeSibling", t("Aynı seviyede düğüm", "Sibling node")]);
    if (!["false", "0"].includes(selected.attrs.isFolder) && selectedTreeNode.level < 255) {
      definitions.push(["treeChild", t("Alt düğüm", "Child node")]);
    }
  }
  if (selectedType === "Controller") definitions.push(["action", t("Controller eylemi", "Controller action")]);
  if (selectedType === "Transition") definitions.push(["transitionItem", t("Geçiş öğesi", "Transition item")]);
  const initial = definitions.some(([key]) => key === initialType) ? initialType : "instance";
  const type = options(definitions, initial, t("Öğe türü", "Item type"));
  const name = element("input", "field-input");
  name.placeholder = t("Öğe adı", "Item name");
  name.setAttribute("aria-label", t("Öğe adı", "Item name"));
  if (at) name.value = definitions.find(([key]) => key === initial)?.[1] ?? "";
  const issue = element("p", "error");
  const submit = button(t("Ekle", "Add"), () => {
    const label = name.value.trim();
    if (!label && !["item", "treeSibling", "treeChild", "action", "transitionItem", "relation"].includes(type.value)) { issue.textContent = t("Öğe için bir ad gir.", "Enter a name for the item."); return; }
    const id = newNodeId();
    const add = (container, xml, before) => { $("dialog").close(); structural({ type: "insert", key: container.key, xml, ...(before && { before }) }); };
    const addDisplay = (xml) => displayList ? add(displayList, xml) : add(current.root, xmlTag("displayList", {}, xml));
    const common = { id, name: label, xy: at ? at.map((value) => Number(value.toFixed(2))).join(",") : "0,0" };
    switch (type.value) {
      case "instance":
      case "image":
        pickResource(type.value === "instance" ? t("Bileşen şablonu seç", "Choose a component template") : t("Görsel seç", "Choose image"), type.value === "instance" ? "defaultItem" : "icon", "", (address) => {
          const resource = resourceFromUrl(address);
          if (!resource || type.value === "image" && resource.kind !== "image") {
            status(t("Paket kütüphanesinden geçerli bir kaynak seç.", "Choose a valid resource from the package library."), true); return;
          }
          const pkg = catalog.packages.find((item) => item.id === resource.packageId && item.branch === resource.branch) || catalog.packages.find((item) => item.id === resource.packageId);
          const fileName = pkg ? resource.path.slice(pkg.path.lastIndexOf("/") + 1) : resource.name;
          addDisplay(xmlTag(resource.kind === "component" ? "component" : "image", { ...common, src: resource.id, pkg: resource.packageId, fileName }));
        });
        break;
      case "text":
      case "richtext":
        addDisplay(xmlTag(type.value, { ...common, size: "140,28", fontSize: "20", text: label }));
        break;
      case "inputtext":
        addDisplay(xmlTag("text", { ...common, size: "200,32", fontSize: "20", autoSize: "none", input: "true", singleLine: "true", text: "", prompt: label }));
        break;
      case "graph":
        addDisplay(xmlTag("graph", { ...common, size: "100,60", type: "rect", lineSize: "0", fillColor: "#369eff" }));
        break;
      case "loader":
        addDisplay(xmlTag("loader", { ...common, size: "96,96", align: "center", vAlign: "middle", fill: "scale" }));
        break;
      case "loader3d":
        addDisplay(xmlTag("loader3d", { ...common, size: "160,120", align: "center", vAlign: "middle", fill: "scale" }));
        break;
      case "list":
      case "tree":
        addDisplay(xmlTag("list", { ...common, size: "260,180", overflow: "scroll", lineGap: "6",
          ...(type.value === "tree" && { treeView: "true" }) }));
        break;
      case "controller":
        $("dialog").close();
        void openControllerPanel(undefined, label);
        break;
      case "transition":
        add(current.root, xmlTag("transition", { name: label }));
        break;
      case "relation":
        add(selected, xmlTag("relation", { sidePair: "left-left,top-top" }));
        break;
      case "item":
        add(selected, xmlTag("item", isTreeList(selected) ? { level: "0", ...(label && { name: label, title: label }) } : {}));
        break;
      case "treeSibling":
      case "treeChild": {
        const after = selectedTreeNode.order + treeBranch(treeItems, selectedTreeNode).length;
        const level = selectedTreeNode.level + Number(type.value === "treeChild");
        add(sourceParent, xmlTag("item", { level: String(level), ...(label && { name: label, title: label }) }), treeItems[after]?.item.key);
        break;
      }
      case "action":
        $("dialog").close();
        void openControllerPanel(selected.key);
        break;
      case "transitionItem":
        add(selected, xmlTag("item", { time: "0", type: "Alpha", value: "1" }));
        break;
    }
  }, "plus", "primary");
  dialog(t("FairyGUI öğesi ekle", "Add FairyGUI item"), [type, name, issue, submit]);
  if (initial !== "instance") name.focus();
}

function pauseTimeline({ clearPreview = false, reset = false } = {}) {
  transitionStrip.pause({ clearPreview, reset });
}

function refreshTimeline(root, activate = false, name) {
  if (!current || stripMode !== "transition") return false;
  const resolved = new Map((previewResult?.transitions ?? []).map((model) => [model.name, model]));
  const models = (root ?? effectiveRoot()).children.filter(({ tag }) => tag === "transition").map((node) => {
    const model = readTransition(node);
    return { ...model, ...resolved.get(model.name), key: node.key };
  });
  if (transitionStrip.setTransitions(models, { activate, name })) return true;
  stripMode = "";
  $("preview-strip").hidden = true;
  return false;
}

function refreshControllerTree() {
  const root = effectiveRoot();
  selectedKeys = new Set([...selectedKeys].filter((key) => findNode(root, key)));
  if (!selectedKeys.has(activeKey)) {
    activeKey = [...selectedKeys].at(-1) ?? "0";
    selectedKeys.add(activeKey);
  }
  previewResult = undefined;
  renderTree();
  renderStates(root);
}

function controllerIssueLabel(issue) {
  const name = issue.controller || "";
  const path = issue.path ? " · " + issue.path : "";
  switch (issue.code) {
    case "duplicate-controller-name": return t(`${name} adı başka bir controller’da kullanılıyor.`, `Another controller already uses the name ${name}.`);
    case "invalid-controller-name": return t("Controller adı boş olamaz ve virgül içeremez.", "Enter a controller name without commas.");
    case "invalid-page":
    case "invalid-selected-page":
    case "invalid-home-page": return t("Controller sayfalarını ve başlangıç seçimini kontrol et.", "Check the controller pages and the home page choice.");
    case "invalid-action-page":
    case "invalid-action-target":
    case "invalid-action-object": return t("Eylemdeki sayfa ve hedef seçimlerini kontrol et.", "Check the pages and target selected for the action.");
    case "unknown-action-order": return t("FairyGUI özel eyleminin sırası korunmalıdır.", "Keep the position of the custom FairyGUI action.");
    case "ambiguous-controller-reference": return t(`${name} adına bağlı birden fazla Controller bulundu.`, `More than one controller is named ${name}.`);
    case "dependent-reference-ambiguous": return t("Controller eyleminin hedef kimliği birden fazla öğeye ait.", "The controller action targets an ID used by more than one item.") + path;
    case "dependent-catalog-missing":
    case "dependent-template-missing":
    case "dependent-document-stale":
    case "dependent-reference-stale": return t("Controller bağlantısının güncel kaynağı doğrulanamadı.", "The current source of the controller reference could not be verified.") + path;
    default: return t("Controller düzenlemesi doğrulanamadı.", "The controller change could not be validated.");
  }
}

function stageController(model, remove = false) {
  if (!current || busy || opening || !editable() || !isCanvasEdit()) return t("Controller’ı düzenlemek için Düzenleme modunu aç.", "Switch to Edit mode to change the controller.");
  const before = draftState();
  const next = new Map(draft);
  const source = findNode(current.root, model.key);
  const id = "controller:" + model.key;
  if (remove && !source) next.delete(id);
  else next.set(id, { type: "controller", edit: { ...model, type: remove ? "remove" : source ? "update" : "insert" } });
  try {
    const base = rootWithFields(false);
    const previous = controllerPatch(base, controllerEdits()).operations;
    const { operations, issues, referenceChanges } = controllerPatch(base, controllerEdits(next));
    const invalid = issues.find(({ severity }) => severity === "error");
    if (invalid) return controllerIssueLabel(invalid);
    if (JSON.stringify(previous) === JSON.stringify(operations)) return true;
    if (!operations.length) for (const [key, operation] of next) {
      if (operation.type === "controller") next.delete(key);
    }
    draft = next;
    refreshControllerTree();
    renderInspector();
    recordDraft(before);
    if (referenceChanges.length && controllerDependentPaths(catalog, current.path).length) {
      status(t("Kaydettiğinde bağlı bileşenlerdeki Controller başvuruları da güncellenecek.", "Saving will also update affected controller references in linked components."));
    }
    return true;
  } catch (error) { return error.message; }
}

async function openControllerPanel(key, proposedName) {
  if (!current || busy || opening) return;
  const canEdit = editable() && isCanvasEdit();
  if (!key && !canEdit) return;
  const owner = current;
  const root = effectiveRoot();
  const controllers = root.children.filter((node) => node.tag === "controller").map(readController);
  const instances = (child(root, "displayList")?.children ?? [])
    .filter((node) => node.tag === "component" && node.attrs.id && referencedComponent(node)?.kind === "component");
  let name = proposedName || "controller";
  for (let number = 2; controllers.some((entry) => entry.attrs.name === name); number++) name = (proposedName || "controller") + number;
  const model = key ? controllers.find((entry) => entry.key === key) : {
    key: "0:controller-" + crypto.randomUUID(), attrs: { name }, pages: [{ id: "0", name: t("Sayfa 1", "Page 1"), remark: "" }],
    actions: [], selectedId: "0",
  };
  if (!model) return;
  try {
    const { createControllerPanel } = await import("./fairy-controller-panel.mjs");
    if (owner !== current) return;
    const panel = createControllerPanel({
      model, canEdit, element, options, field, section, button,
      context: {
        controllers,
        reservedPageIds: key ? readController(findNode(owner.root, key)).pages.map(({ id }) => id) : [],
        transitions: root.children.filter((node) => node.tag === "transition" && node.attrs.name).map(({ attrs }) => [attrs.name, attrs.name]),
        targets: instances.map(({ attrs }) => [attrs.id, attrs.name || attrs.id]),
        branches: (catalog.branches ?? []).filter(Boolean).map((branch) => [branch, branch]),
        variables: Object.entries(catalog.settings?.CustomProperties ?? {})
          .filter(([, value]) => ["string", "number", "boolean"].includes(typeof value)).map(([variable]) => [variable, variable]),
        async loadControllers(targetId) {
          if (!targetId) return controllers;
          const instance = instances.find((node) => node.attrs.id === targetId);
          if (!instance || current !== owner) return [];
          const resource = referencedComponent(instance);
          if (!resource) return [];
          const target = await loadComponent(resource.path, owner.revision);
          return target.root.children.filter(({ tag, attrs }) => tag === "controller" && ["true", "1"].includes(attrs.exported)).map(readController);
        },
      },
      onApply(next) {
        const result = stageController(next);
        if (result === true) $("dialog").close();
        return result;
      },
      onDelete: !key ? undefined : () => {
        const result = stageController(model, true);
        if (result === true) $("dialog").close();
        else status(result, true);
      },
      onCancel: () => $("dialog").close(),
    });
    const title = key ? canEdit ? t("Controller’ı düzenle", "Edit controller") : t("Controller’ı görüntüle", "View controller") :
      t("Controller ekle", "Add controller");
    dialog(title, [panel], true);
  } catch (error) { status(error.message, true); }
}

function renderStates(root = current && effectiveRoot()) {
  const strip = $("states-strip");
  strip.hidden = !root;
  if (!root) { statesSignature = undefined; strip.replaceChildren(); return; }
  const rendered = new Map(previewResult?.controllers.map((controller) => [controller.name, controller]));
  const canEdit = editable() && isCanvasEdit();
  const controls = root.children.filter((node) => node.tag === "controller").map((node) => {
    const { key, attrs, pages: choices, selectedId } = readController(node);
    const preview = rendered.get(attrs.name);
    const selected = preview ? preview.selected : pages.get(attrs.name)?.value ?? selectedId;
    return { key, name: attrs.name, alias: attrs.alias, choices, selected, home: preview?.home ?? attrs.homePage };
  });
  const changedPages = pages.size > 0 || previewInteractions.size > 0;
  const signature = JSON.stringify([current.path, canEdit, changedPages, controls]);
  if (signature === statesSignature) return;
  statesSignature = signature;
  const focused = strip.contains(document.activeElement) ? document.activeElement.dataset : undefined;
  let restoreFocus;
  const fragment = document.createDocumentFragment();
  for (const control of controls) {
    const { key, name, alias, choices, selected, home } = control;
    const row = element("span", "state-control");
    row.setAttribute("role", "group");
    row.setAttribute("aria-label", alias || name);
    const inspect = button(alias || name, () => openControllerPanel(key), null, "quiet state-controller-name");
    inspect.dataset.previewController = key;
    inspect.title = t(`${name} controller’ını aç`, `Open controller ${name}`);
    const mark = element("span", "state-controller-mark", "C");
    mark.setAttribute("aria-hidden", "true");
    inspect.replaceChildren(mark, element("span", "state-controller-label", alias || name));
    const start = element("span", "state-control-start");
    start.append(inspect);
    row.append(start, " ");
    if (focused?.previewController === key) restoreFocus = inspect;
    for (const [index, page] of choices.entries()) {
      const label = index + ":" + (page.name || page.id);
      const choice = button(label, () => {
        if (controllerPreviewOwner === current) {
          const [lastName, lastInput] = Array.from(pages).at(-1) ?? [];
          if (lastName === name && lastInput.value === page.id) return;
        } else if (!previewRendering && selected === page.id) return;
        selectControllerPage(name, page.id);
        controllerPreviewOwner = current;
        queueControllerPreview();
      }, null, "state-page");
      choice.dataset.previewController = key;
      choice.dataset.controllerPage = page.id;
      choice.setAttribute("aria-pressed", String(selected === page.id));
      choice.title = [label, page.remark, page.id === home && t("Yayın başlangıcı", "Published start")].filter(Boolean).join(" · ");
      if (focused?.previewController === key && focused.controllerPage === page.id) restoreFocus = choice;
      if (index === 0) start.append(choice);
      else row.append(choice, " ");
    }
    fragment.append(row);
  }
  if (canEdit) fragment.append(button(t("Controller ekle", "Add controller"), () => openControllerPanel(), "plus", "quiet"));
  if (!controls.length && !canEdit) fragment.append(element("span", "muted", t("Controller yok", "No controllers")));
  if (changedPages) fragment.append(button(t("Durumları sıfırla", "Reset states"), () => {
    pages = new Map();
    controllerChanges = [];
    if (!playSession) controllerView = {};
    previewInteractions.clear();
    if (playSession) {
      stopPreviewSounds();
      playSession = { ...playSession, token: Symbol(), events: [] };
    }
    void drawPreview();
  }, "undo", "quiet"));
  strip.replaceChildren(fragment);
  restoreFocus?.focus({ preventScroll: true });
}

function showStrip(kind, refresh = false, transitionName) {
  if (!current) return;
  const strip = $("preview-strip");
  const closing = !refresh && stripMode === kind;
  const leavingTimeline = stripMode === "transition" && (closing || kind !== "transition");
  const restoreScene = leavingTimeline && Boolean(timeline);
  if (leavingTimeline) pauseTimeline({ clearPreview: true });
  if (closing) {
    stripMode = "";
    strip.hidden = true;
    if (restoreScene) drawPreview();
    return;
  }
  stripMode = kind;
  strip.replaceChildren();
  if (kind === "safe") {
    const mode = options([["device", t("Cihazın güvenli alanı", "Device safe area")], ["off", t("Tam çerçeve", "Full frame")], ["manual", t("Özel kenar payı", "Custom insets")]], safeArea.mode, t("Güvenli alan kaynağı", "Safe area source"));
    const device = $("device").value;
    const supported = catalog.deviceProfiles?.find(({ name }) => name === device)?.orientations?.map(({ orientation }) => orientation) ?? [];
    const requested = Number(safeArea.orientation);
    const shownOrientation = requested && supported.length && !supported.includes(requested)
      ? supported.find((value) => (value >= 3) === (requested >= 3)) ?? "" : safeArea.orientation;
    const orientation = options([["", t("Cihaz yönü", "Device orientation")], ["3", t("Yatay sol", "Landscape left")], ["4", t("Yatay sağ", "Landscape right")], ["1", t("Dikey", "Portrait")], ["2", t("Ters dikey", "Portrait upside down")]], String(shownOrientation), t("Cihaz yönü", "Device orientation"));
    orientation.disabled = !device;
    for (const item of orientation.options) if (item.value && supported.length) item.disabled = !supported.includes(Number(item.value));
    const show = element("input");
    show.type = "checkbox";
    show.checked = safeArea.show;
    const overlay = element("label", "inline", t("Çerçeveyi göster", "Show safe area outline"));
    overlay.prepend(show);
    const bounds = element("div", "safe-insets");
    bounds.hidden = safeArea.mode !== "manual";
    for (const [index, side] of [t("Sol", "Left"), t("Üst", "Top"), t("Sağ", "Right"), t("Alt", "Bottom")].entries()) {
      const input = element("input", "field-input");
      input.type = "number";
      input.min = "0";
      input.max = "8192";
      input.value = safeArea.insets[index];
      const label = element("label", "inline", side + " (px)");
      label.append(input);
      input.addEventListener("change", () => {
        safeArea.insets[index] = Math.max(0, Math.min(8192, Number(input.value) || 0));
        input.value = safeArea.insets[index];
        drawPreview();
      });
      bounds.append(label);
    }
    const measure = element("output", "muted");
    measure.id = "safe-area-measure";
    mode.addEventListener("change", () => { safeArea.mode = mode.value; bounds.hidden = mode.value !== "manual"; drawPreview(); });
    orientation.addEventListener("change", () => { safeArea.orientation = orientation.value; drawPreview(); });
    show.addEventListener("change", () => { safeArea.show = show.checked; drawPreview(); });
    strip.append(mode, orientation, overlay, bounds, measure);
    drawPreview();
  } else if (refreshTimeline(undefined, !refresh || transitionName !== undefined, transitionName)) strip.append(transitionStrip.element);
  strip.hidden = !strip.childElementCount;
}

async function showHistory() {
  if (!workspace || busy || opening) return;
  try {
    const { revisions } = await json(apiPath("/history"));
    const list = element("div", "dialog-list");
    for (const item of revisions) {
      const row = button("R" + item.revision + " · " + (item.message || t("Proje anlık görüntüsü", "Project snapshot")), () => inspectRevision(item), "history", "quiet");
      list.append(row);
    }
    dialog(t("Revizyon geçmişi", "Revision history"), [list]);
  } catch (error) { status(error.message, true); }
}

function inspectRevision(item) {
  const actions = element("div", "dialog-actions");
  if (current) actions.append(button(t("Bileşeni bu revizyonda gör", "View component at this revision"), async () => {
    $("dialog").close();
    await viewRevision(item.revision);
  }, "file"));
  actions.append(button(t("Bu revizyonu indir", "Download this revision"), () => startDownload(item.revision), "download", "primary"));
  dialog(t("Revizyon ", "Revision ") + item.revision, [element("p", "", [item.message, item.author].filter(Boolean).join(" · ")), actions]);
}

async function viewRevision(revision = null) {
  if (!workspace || !permitLeave()) return;
  setBusy(true);
  try {
    if (revision === null) {
      await refreshCatalog();
      historicalRevision = null;
    } else {
      catalog = await json(apiPath("/catalog", { rev: revision }));
      historicalRevision = revision;
      renderCatalogFilters();
      updateWarnings();
    }
    canvasPresence.refresh();
    openComponents.clear();
    const past = currentResource() || catalog.resources.find((resource) => resource.kind === "component");
    if (past) await openComponent(past.path, { internal: true });
    status(revision === null ? t("Güncel proje revizyonu açıldı.", "The latest project revision is open.") : "R" + revision + t(" salt okunur önizleniyor.", " is open in read-only preview."));
  } catch (error) { status(error.message, true); }
  finally { setBusy(false); }
}

async function showSettings() {
  if (!workspace || busy || opening) return;
  const settings = Object.keys(catalog.settings || {}).filter((name) => catalog.settings[name] && /^[-\w]+$/.test(name));
  if (!settings.length) { dialog(t("Proje ayarları", "Project settings"), [element("p", "", t("Bu projede içe aktarılan ayar dosyası yok.", "This project has no imported settings files."))]); return; }
  const select = options(settings.map((name) => [name, name + ".json"]), settings[0], t("Ayar dosyası", "Settings file"));
  const code = element("textarea", "code-input");
  code.spellcheck = false;
  code.setAttribute("aria-label", t("Ayar dosyası içeriği", "Settings file contents"));
  code.readOnly = !editable();
  const font = options([], "", t("Proje yazı tipi", "Project font"));
  const fontField = field(t("Proje yazı tipi", "Project font"), font);
  const fontChoices = [["", t("Arial · Sistem", "Arial · System")], ...catalog.resources.filter(({ kind, branch }) => kind === "font" && !branch)
    .map((resource) => [nativeUrl(resource), resource.name + " · " + resource.packageName])];
  const errorText = element("p", "error");
  let path, hash, revision, original = "";
  let requestId = 0;

  function syncFont() {
    fontField.hidden = select.value !== "Common";
    if (fontField.hidden) return;
    let settings;
    try { settings = JSON.parse(code.value); } catch {}
    const valid = settings && typeof settings === "object" && !Array.isArray(settings);
    font.disabled = !valid || !hash || !editable();
    const value = valid && typeof settings.font === "string" ? settings.font : "";
    const resource = resourceFromUrl(value, "");
    const key = resource?.kind === "font" ? nativeUrl(resource) : value === "Arial" ? "" : value;
    const choices = fontChoices.some(([id]) => id === key) ? fontChoices : [
      [value, value.startsWith("ui://") ? t("Yazı tipi bulunamadı · ", "Font not found · ") + value : value], ...fontChoices,
    ];
    font.replaceChildren(...options(choices).children);
    font.value = key;
  }
  font.addEventListener("change", () => {
    if (font.disabled) return;
    const settings = JSON.parse(code.value);
    if (font.value) settings.font = font.value;
    else delete settings.font;
    code.value = JSON.stringify(settings, null, 2) + "\n";
    syncFont();
  });
  code.addEventListener("input", syncFont);
  const commit = button(t("Ayarları kaydet", "Save settings"), async () => {
    try {
      const parsed = JSON.parse(code.value);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error(t("Ayar dosyasının kökü bir JSON nesnesi olmalı.", "The settings file must contain a JSON object at the root."));
      if (await applyEdits(path, hash, [{ type: "replace-json", text: code.value }], t("Ayarlar · ", "Settings · ") + select.value, revision)) $("dialog").close();
    } catch (error) { errorText.textContent = error.message; }
  }, "check", "primary");
  commit.hidden = !editable();
  const read = async () => {
    const request = ++requestId;
    commit.disabled = true;
    hash = undefined;
    code.readOnly = true;
    const nextRevision = historicalRevision ?? workspace.revision;
    const nextPath = "settings/" + select.value + ".json";
    syncFont();
    try {
      const response = await api(apiPath("/file", { path: nextPath, rev: nextRevision }));
      const content = await response.text();
      if (request !== requestId) return;
      revision = nextRevision;
      path = nextPath;
      hash = response.headers.get("ETag")?.replaceAll('"', "");
      code.value = original = content;
      code.readOnly = !editable();
      commit.disabled = !hash;
      errorText.textContent = "";
      syncFont();
    } catch (error) { if (request === requestId) errorText.textContent = error.message; }
  };
  select.addEventListener("change", read);
  select.addEventListener("pointerdown", (event) => {
    if (code.value !== original && !window.confirm(t("Bu dosyada kaydedilmemiş değişiklik var. Başka bir ayar dosyasına geçilsin mi?", "This file has unsaved changes. Switch to another settings file?"))) event.preventDefault();
  });
  dialog(t("FairyGUI proje ayarları", "FairyGUI project settings"), [select, fontField, code, errorText, commit]);
  await read();
}

function startDownload(revision = workspace?.revision) {
  if (!workspace || !revision) return;
  const anchor = element("a");
  anchor.href = apiPath("/export", { rev: revision });
  anchor.download = "";
  anchor.click();
  status("R" + revision + t(" proje kopyası hazırlanıyor.", " project copy is being prepared."));
}

function exportDialog() {
  const revision = historicalRevision ?? workspace.revision;
  const description = element("p", "", "R" + revision + t(" kaynak kopyası, .fairy proje dosyasını ve paket varlıklarını içerir.", " source copy includes the .fairy project file and package assets."));
  const feedback = element("p", "error");
  feedback.setAttribute("role", "status");
  const actions = element("div", "dialog-actions");
  actions.append(button(t("Proje ZIP’ini indir", "Download project ZIP"), () => {
    $("dialog").close();
    startDownload(revision);
  }, "download", "primary"));
  if (current) actions.prepend(button(t("Bileşen paketini indir", "Download component package"), async (event) => {
    const control = event.currentTarget;
    control.disabled = true;
    feedback.textContent = "";
    const query = { rev: revision, path: current.path };
    try {
      const { name } = await json(apiPath("/resource-package", { ...query, check: 1 }));
      const anchor = element("a");
      anchor.href = apiPath("/resource-package", query);
      anchor.download = name;
      anchor.click();
      $("dialog").close();
    } catch (error) { feedback.textContent = error.message; }
    finally { control.disabled = false; }
  }, "package"));
  if (nativePublish) actions.prepend(button(t("Unity çıktısı üret", "Build Unity output"), () => publishRevision(revision), "play"));
  if (nativeLua) actions.prepend(button(t("Unity ve Lua üret", "Build Unity and Lua output"), () => publishRevision(revision, true), "play"));
  dialog(t("FairyGUI dışa aktarımı", "FairyGUI export"), [description, feedback, actions]);
}

async function publishRevision(revision, lua = false) {
  const output = element("p", "", t("FairyGUI Editor kopyası hazırlanıyor…", "Preparing a copy for FairyGUI Editor…"));
  output.setAttribute("role", "status");
  const links = element("div", "dialog-list");
  const activeProject = workspace.id;
  dialog((lua ? t("Unity ve Lua yayını", "Unity and Lua publishing") : t("Unity yayını", "Unity publishing")) + " · R" + revision, [output, links]);
  try {
    let job = await json(apiPath("/publish"), { rev: revision, branch: $("branch").value, lua });
    while (["queued", "running"].includes(job.state)) {
      output.textContent = job.message;
      await new Promise((resolve) => setTimeout(resolve, 1400));
      if (activeProject !== workspace?.id) return;
      job = await json(apiPath("/publish", { id: job.id }));
    }
    output.textContent = job.message;
    output.classList.toggle("error", job.state !== "success");
    if (job.state === "success") {
      for (const artifact of job.artifacts) {
        const link = element("a", "button quiet", artifact.path);
        link.href = apiPath("/publish", { id: job.id, artifact: artifact.path });
        link.download = "";
        links.append(link);
      }
    }
    status(job.message, job.state !== "success");
  } catch (error) { output.textContent = error.message; output.classList.add("error"); }
}

for (const target of document.querySelectorAll("[data-icon]")) target.append(icon(target.dataset.icon));
if (role === "viewer") {
  $("import-folder").hidden = true;
  $("import-resource").hidden = true;
}
$("dialog-close").addEventListener("click", () => $("dialog").close());
$("projects").addEventListener("click", () => {
  if (!permitLeave()) return;
  stopPlay();
  pauseTimeline({ clearPreview: true, reset: true });
  workspace = undefined; current = undefined; clearDraft(); openComponents.clear(); ++openId; ++renderId;
  renderComponentTabs();
  renderStates();
  $("workspace").hidden = true;
  canvasPresence.refresh();
  $("landing").hidden = false;
  $("project-name").textContent = "FairyGUI";
  for (const id of ["revision", "versions", "settings", "save", "download", "screen-board"]) $(id).hidden = true;
  listWorkspaces();
});
$("import-folder").addEventListener("click", () => $("folder-input").click());
$("import-resource").addEventListener("click", () => $("resource-input").click());
$("folder-input").addEventListener("change", importFolder);
$("resource-input").addEventListener("change", importResource);
$("component-search").addEventListener("input", renderLibrary);
$("node-search").addEventListener("input", renderTree);
$("library-tabs").addEventListener("click", (event) => {
  const tab = event.target.closest("[data-library-pane]");
  if (!tab) return;
  libraryPane = tab.dataset.libraryPane;
  renderLibrary();
  if (libraryPane === "search") $("component-search").focus();
});
$("hierarchy-tabs").addEventListener("click", (event) => {
  const tab = event.target.closest("[data-object-pane]");
  if (!tab) return;
  objectPane = tab.dataset.objectPane;
  renderTree();
});
$("package-filter").addEventListener("change", renderLibrary);
$("resource-kind").addEventListener("change", () => {
  libraryKinds[$("library-view").value] = $("resource-kind").value;
  renderLibrary();
});
$("library-view").addEventListener("change", () => {
  $("resource-kind").value = libraryKinds[$("library-view").value];
  revealedLibraryPath = undefined;
  renderLibrary();
});
$("device").addEventListener("change", () => {
  updateDeviceArrows();
  if (stripMode === "safe") showStrip("safe", true); else drawPreview();
});
$("device-prev").addEventListener("click", () => stepDevice(-1));
$("device-next").addEventListener("click", () => stepDevice(1));
$("branch").addEventListener("change", () => { updateBoardLink(); renderLibrary(); drawPreview(); });
$("save").addEventListener("click", save);
$("settings").addEventListener("click", showSettings);
$("versions").addEventListener("click", showHistory);
$("download").addEventListener("click", exportDialog);
$("add-node").addEventListener("click", () => showAdd(objectPane === "transitions" ? "transition" : "instance"));
$("canvas-rail").addEventListener("click", (event) => {
  const control = event.target.closest?.("button");
  if (!control || control.disabled || playSession) return;
  if (control.dataset.canvasTool) {
    finishDrag(null, true);
    canvasTool = control.dataset.canvasTool;
    placementTool = undefined;
    updateActions();
  } else if (control.dataset.createTool && editable() && isCanvasEdit()) {
    if (hasDraft()) { status(t("Önce özellik değişikliklerini kaydet.", "Save the property changes first."), true); return; }
    finishDrag(null, true);
    canvasTool = "select";
    placementTool = placementTool === control.dataset.createTool ? undefined : control.dataset.createTool;
    placementPath = current.path;
    updateActions();
    if (placementTool) status(t("Öğeyi yerleştirmek için tuvale tıkla.", "Click the canvas to place the item."));
    else status();
  } else if (control.dataset.groupTool) {
    void changeCanvasGroup(control.dataset.groupTool);
  } else if (control.dataset.arrangeTool === "grid") {
    showCanvasGrid();
  } else if (control.dataset.arrangeTool) {
    arrangeCanvas(control.dataset.arrangeTool);
  }
});
$("canvas-rail").addEventListener("keydown", (event) => {
  if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
  const controls = [...event.currentTarget.querySelectorAll("button:not(:disabled)")].filter((control) => !control.closest("[hidden]"));
  const index = controls.indexOf(event.target);
  if (index < 0) return;
  event.preventDefault();
  const next = event.key === "Home" ? 0 : event.key === "End" ? controls.length - 1
    : (index + (["ArrowUp", "ArrowLeft"].includes(event.key) ? -1 : 1) + controls.length) % controls.length;
  controls[next].focus();
});
$("canvas-viewport").addEventListener("click", (event) => {
  if (skipCanvasClick && event.detail) {
    skipCanvasClick = false;
    event.preventDefault();
    event.stopPropagation();
    return;
  }
  if (busy || opening || !current || !isCanvasEdit() || handToolActive() || event.button !== 0) return;
  const art = $("scene").querySelector(":scope > svg");
  if (!placementTool) {
    if (!event.altKey || canvasTool !== "select" || !art?.contains(event.target)) return;
    const keys = canvasLayersAt(event, art).map((layer) => layer.dataset.fairyKey);
    if (!keys.length) return;
    const index = keys.indexOf(activeKey);
    const next = keys[index < 0 ? Math.min(1, keys.length - 1) : (index + 1) % keys.length];
    event.preventDefault();
    event.stopPropagation();
    selectNode(next, event.shiftKey);
    $("canvas-viewport").focus({ preventScroll: true });
    return;
  }
  const layer = art?.querySelector("[data-fairy-key]")?.parentElement ?? art;
  const point = layer && toolPoint(event, layer);
  if (!point) return;
  event.stopPropagation();
  const tool = placementTool;
  placementTool = undefined;
  updateActions();
  showAdd(tool, [point.x, point.y]);
}, true);
const sharedViewHasFocus = (event) => canvasLiveView.followedCanvas() &&
  event.target?.closest?.("[data-fairy-live-panel], .fairy-live-stage, .fairy-live-select-popup");
window.addEventListener("keydown", (event) => {
  if (sharedViewHasFocus(event) || event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey ||
      !current || busy || opening || document.querySelector("dialog[open]") ||
      event.target?.closest?.("input, textarea, select, [contenteditable]:not([contenteditable=false])")) return;
  const key = event.key.toLowerCase();
  if (key === "q" || key === "e") {
    event.preventDefault();
    stepDevice(key === "q" ? -1 : 1);
    return;
  }
  const guide = $("shortcut-guide");
  if (key === '"' || (key === "escape" && !guide.hidden)) {
    if (event.repeat) return;
    guide.hidden = key === "escape" || !guide.hidden;
    $("workspace").toggleAttribute("data-shortcut-hints", !guide.hidden);
    return;
  }
  if (!isCanvasEdit() || playSession || event.repeat) return;
  if (key === "delete" && editable()) {
    event.preventDefault();
    removeSelectedLayers();
  } else if (key === "enter" && activeKey !== "0" && selectedKeys.size === 1) {
    const control = event.target?.closest?.("button, a[href], [role=button]");
    if (control && (control.dataset.key ?? control.dataset.fairyKey) !== activeKey) return;
    event.preventDefault();
    event.stopPropagation();
    void openReference(activeKey);
  }
}, true);
window.addEventListener("keydown", (event) => {
  if (sharedViewHasFocus(event) || event.defaultPrevented || !current || busy || opening || playSession || document.querySelector("dialog[open]") ||
      event.target?.closest?.("input, textarea, select, button, [contenteditable=true]")) return;
  if (event.code === "Space" && !event.ctrlKey && !event.metaKey && !event.altKey) {
    event.preventDefault();
    if (!spacePan) { finishDrag(null, true); spacePan = true; updateActions(); }
  } else if (event.key === "Escape" && placementTool) {
    event.preventDefault();
    placementTool = undefined;
    status();
    updateActions();
  } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "g" && editable() && isCanvasEdit()) {
    event.preventDefault();
    void changeCanvasGroup(event.shiftKey ? "ungroup" : "group");
  }
});
const releaseSpacePan = () => { if (spacePan) { spacePan = false; updateActions(); } };
window.addEventListener("keyup", (event) => { if (event.code === "Space") releaseSpacePan(); });
window.addEventListener("blur", releaseSpacePan);
$("new-component").addEventListener("click", showNewComponent);
$("revision").addEventListener("click", () => viewRevision());
$("undo").addEventListener("click", () => replay(false));
$("redo").addEventListener("click", () => replay(true));
$("fit").addEventListener("click", fitCanvas);
$("component-back").addEventListener("click", async () => {
  const parents = parentComponents.slice();
  const parent = parents.pop();
  if (!parent || !await openComponent(parent.path)) return;
  parentComponents = parents;
  updateBackLink();
  selectNode(parent.key);
});
$("canvas-mode").addEventListener("change", () => {
  finishNumberEdit(false, false);
  pauseTimeline({ clearPreview: true });
  if (playSession) {
    const mode = $("canvas-mode").value;
    stopPlay();
    $("canvas-mode").value = mode;
  }
  finishDrag(null, true);
  updateActions();
  renderInspector();
  drawPreview();
});
$("play-mode").addEventListener("click", async () => {
  if (!current || busy || opening) return;
  pauseTimeline({ clearPreview: true });
  if (playSession) stopPlay();
  else {
    const owner = current;
    const finishingNumber = finishNumberEdit(true, false);
    if (finishingNumber?.then) await finishingNumber;
    if (owner !== current || busy || opening || playSession) return;
    finishDrag(null, true);
    playSession = { mode: $("canvas-mode").value, pages, token: Symbol(), events: [], sounds: new Set() };
    previewInteractions.clear();
    $("canvas-mode").value = "preview";
    paintPlay();
  }
  updateActions();
  renderInspector();
  drawPreview();
});
$("scene").addEventListener("pointerdown", (event) => {
  if (!playSession || event.button !== 0 || event.isPrimary === false) return;
  const target = event.target.closest?.("[data-fairy-play-key], [data-fairy-scroll-draggable]");
  if (target) playGestures.set(event.pointerId, !target.hasAttribute("data-fairy-button-template"));
}, true);
for (const type of ["pointerup", "pointercancel"]) window.addEventListener(type, (event) => {
  if (playGestures.delete(event.pointerId)) queuePlaybackFrame();
});
$("scene").addEventListener("keydown", (event) => {
  if (!playSession || !["Enter", " "].includes(event.key)) return;
  const target = event.target.closest?.("[role=button][data-fairy-play-key], [data-fairy-button-template]");
  if (target) playGestures.set(event.key, !target.hasAttribute("data-fairy-button-template"));
}, true);
window.addEventListener("keyup", (event) => {
  if (playGestures.delete(event.key)) queuePlaybackFrame();
});
window.addEventListener("blur", () => {
  for (const origin of livePlayPresses.keys()) releaseLivePlayPress(origin, true);
  if (playGestures.size) { playGestures.clear(); queuePlaybackFrame(); }
});
$("move-tool").addEventListener("click", () => {
  moveTool = !moveTool;
  $("move-tool").setAttribute("aria-pressed", moveTool);
  updateActions();
});
$("alignment-guides").addEventListener("click", (event) => {
  const control = event.currentTarget;
  control.setAttribute("aria-pressed", control.getAttribute("aria-pressed") !== "true");
});
for (const [type, action] of [["pointerdown", startDrag], ["pointermove", moveDrag], ["pointerup", finishDrag], ["pointercancel", (event) => finishDrag(event, true)], ["lostpointercapture", (event) => finishDrag(event, true)]]) {
  $("canvas-viewport").addEventListener(type, action);
}
$("canvas-viewport").addEventListener("click", (event) => {
  if (event.button !== 0 || event.defaultPrevented || !current || !isCanvasEdit() || canvasTool !== "select" || activeKey === "0") return;
  if (!event.target.closest("[data-fairy-key], .canvas-note-marker, [data-fairy-resize-handle]")) selectNode("0");
});
$("zoom-level").addEventListener("change", (event) => {
  if (event.target.value === "fit") fitCanvas();
  else zoomCanvas(Number(event.target.value));
});
for (const [id, factor] of [["zoom-in", 1.22], ["zoom-out", 1 / 1.22]]) {
  $(id).addEventListener("click", () => zoomCanvas(zoom * factor));
}
$("canvas-viewport").addEventListener("wheel", (event) => {
  if (!current || !event.ctrlKey && !event.metaKey) return;
  event.preventDefault();
  zoomCanvas(zoom * (event.deltaY < 0 ? 1.15 : 1 / 1.15), event.clientX, event.clientY);
}, { passive: false });
$("grid").addEventListener("click", () => {
  const enabled = $("canvas-viewport").classList.toggle("has-grid");
  $("grid").setAttribute("aria-pressed", enabled);
});
$("preview-states").addEventListener("click", () => $("states-strip").querySelector("button")?.focus({ preventScroll: true }));
$("safe-area").addEventListener("click", () => showStrip("safe"));
$("transitions").addEventListener("click", () => showStrip("transition"));
for (const [id, isValidation] of [["properties-tab", false], ["validation-tab", true]]) $(id).addEventListener("click", () => {
  validation = isValidation;
  $("properties-tab").setAttribute("aria-pressed", !validation);
  $("validation-tab").setAttribute("aria-pressed", validation);
  renderInspector();
});
const collapsedPanels = matchMedia("(max-width: 880px)");
const panelSettings = [
  { side: "library", toggle: "library-toggle", edge: "library-resize", panel: "left-panel", opposite: "right-panel", direction: 1, fraction: .34 },
  { side: "inspector", toggle: "inspect-toggle", edge: "inspector-resize", panel: "right-panel", opposite: "left-panel", direction: -1, fraction: .36 },
];
const workspacePanel = $("workspace");
function updatePanelToggles() {
  for (const { side, toggle } of panelSettings) {
    const presented = workspacePanel.getAttribute("data-fairy-layout-" + side);
    const open = presented === null ? (collapsedPanels.matches
      ? workspacePanel.classList.contains("show-" + side) : !workspacePanel.classList.contains("hide-" + side)) : presented === "open";
    $(toggle).disabled = presented !== null;
    $(toggle).setAttribute("aria-expanded", open);
  }
}
function attachPanelResize(grip, target, { axis, direction = 1, limits, apply }) {
  let gesture;
  const width = axis === "width";
  const size = () => target.getBoundingClientRect()[axis];
  const coordinate = (event) => width ? event.clientX : event.clientY;
  const [backward, forward] = width ? ["ArrowLeft", "ArrowRight"] : ["ArrowUp", "ArrowDown"];
  function setSize(value) {
    const [min, max] = limits();
    apply(Math.max(min, Math.min(max, Math.round(value))));
  }
  grip.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || gesture) return;
    event.preventDefault();
    gesture = { id: event.pointerId, start: coordinate(event), size: size() };
    grip.setPointerCapture(event.pointerId);
    grip.setAttribute("data-resizing", "");
  });
  grip.addEventListener("pointermove", (event) => {
    if (gesture?.id === event.pointerId) setSize(gesture.size + (coordinate(event) - gesture.start) * direction);
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) grip.addEventListener(type, (event) => {
    if (gesture?.id !== event.pointerId) return;
    gesture = undefined;
    grip.removeAttribute("data-resizing");
  });
  grip.addEventListener("keydown", (event) => {
    if (![backward, forward, "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const [min, max] = limits();
    const step = (event.key === forward ? 1 : -1) * direction * 16;
    setSize(event.key === "Home" ? min : event.key === "End" ? max : size() + step);
  });
  new ResizeObserver(() => {
    if (!size()) return;
    const [min, max] = limits();
    grip.setAttribute("aria-valuemin", Math.round(min));
    grip.setAttribute("aria-valuemax", Math.round(max));
    grip.setAttribute("aria-valuenow", Math.round(size()));
  }).observe(target);
}
for (const { side, toggle, edge, panel, opposite, direction, fraction } of panelSettings) {
  $(toggle).addEventListener("click", () => {
    if (collapsedPanels.matches) {
      const open = !workspacePanel.classList.contains("show-" + side);
      workspacePanel.classList.remove("show-library", "show-inspector");
      workspacePanel.classList.toggle("show-" + side, open);
    } else workspacePanel.classList.toggle("hide-" + side);
    updatePanelToggles();
  });
  attachPanelResize($(edge), $(panel), {
    axis: "width", direction,
    limits: () => [185, Math.max(185, Math.floor(Math.min(480, window.innerWidth * fraction,
      workspacePanel.clientWidth - $(opposite).clientWidth - 260)))],
    apply: (width) => workspacePanel.style.setProperty("--" + side + "-width", width + "px"),
  });
}
const leftPanel = $("left-panel");
const heightHandle = $("packages-height");
attachPanelResize(heightHandle, $("packages-panel"), {
  axis: "height",
  limits() {
    const height = leftPanel.clientHeight;
    const variables = getComputedStyle(leftPanel);
    const minimum = (name) => Math.min(height * .45, parseFloat(variables.getPropertyValue(name)));
    return [minimum("--packages-min"), height - heightHandle.offsetHeight - minimum("--hierarchy-min")];
  },
  apply: (height) => leftPanel.style.setProperty("--packages-height", height / leftPanel.clientHeight * 100 + "%"),
});
collapsedPanels.addEventListener("change", updatePanelToggles);
updatePanelToggles();
window.addEventListener("atolye:open-component", (event) => {
  const request = event.detail;
  if (!workspace || request?.workspace !== workspace.id || request.revision !== historicalRevision || busy || opening) return;
  const { path } = request;
  if (path && !catalog.resources.some((resource) => resource.kind === "component" && resource.path === path)) return;
  event.preventDefault();
  if (path && path !== current?.path) void openComponent(path);
});
window.addEventListener("beforeunload", (event) => {
  if (hasOpenDrafts() && !languageSwitching) { event.preventDefault(); event.returnValue = ""; }
});
window.addEventListener("pointerdown", () => $("canvas-viewport").removeAttribute("data-keyboard-focus"), true);
window.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || !numberEdit) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  finishNumberEdit(false);
}, true);
window.addEventListener("keydown", (event) => {
  if (sharedViewHasFocus(event)) return;
  if (playSession && event.key === "Tab") $("canvas-viewport").setAttribute("data-keyboard-focus", "");
  if (event.key === "Escape" && drag) finishDrag(null, true);
  if (current && event.altKey && ["ArrowUp", "ArrowDown"].includes(event.key) &&
      !event.target.closest?.("input, textarea, [contenteditable]") && !document.querySelector("dialog[open]")) {
    event.preventDefault();
    stepDevice(event.key === "ArrowUp" ? -1 : 1);
    return;
  }
  if (event.defaultPrevented || !(event.ctrlKey || event.metaKey) || event.altKey || !workspace || document.querySelector("dialog[open]")) return;
  const key = event.key.toLowerCase();
  if (key === "s") { event.preventDefault(); save(); }
  if (!["z", "y"].includes(key) || event.target.closest?.("input, textarea, [contenteditable]")) return;
  event.preventDefault();
  if (drag) finishDrag(null, true);
  replay(key === "y" || event.shiftKey);
});
new ResizeObserver(() => {
  if (previewFit && current) fitCanvas();
  else {
    canvasNotes.position();
    canvasPresence.position();
  }
}).observe($("canvas-viewport"));
let refreshingTeamRevision = false;
let teamRevisionNotice;
const canRefreshTeam = () => workspace && !document.hidden && !busy && !opening && !drag && !numberEdit && !numberCommit &&
  !playGestures.size && historicalRevision === null;
const teamDraftOpen = () => hasOpenDrafts() || document.querySelector("dialog[open]");

async function refreshTeamRevision(revision) {
  if (!canRefreshTeam() || refreshingTeamRevision || !Number.isSafeInteger(revision) || revision < workspace.revision ||
      (revision === workspace.revision && (!current || current.revision >= revision))) return;
  const owner = workspace;
  const base = owner.revision;
  if (teamDraftOpen()) {
    const notice = owner.id + ":" + revision;
    if (notice !== teamRevisionNotice) status(t("Ekipte yeni revizyon · R", "New team revision · R") + revision);
    teamRevisionNotice = notice;
    return;
  }
  refreshingTeamRevision = true;
  try {
    if (revision > base && !await refreshCatalog(revision, () => workspace === owner && workspace.revision === base &&
        canRefreshTeam() && !teamDraftOpen())) return;
    if (current && current.revision < revision && !await openComponent(current.path, { preserve: true, revision })) return;
    if (workspace?.id !== owner.id) return;
    canvasPresence.refresh();
    status(t("Ekip revizyonu · R", "Team revision · R") + workspace.revision);
  } catch {
    if (workspace?.id === owner.id) status(t("Ekip revizyonu açılamadı.", "Could not open the team revision."), true);
  } finally { refreshingTeamRevision = false; }
}

window.setInterval(async () => {
  if (!canRefreshTeam()) return;
  const id = workspace.id;
  if (!document.querySelector("dialog[open]")) void canvasNotes.refresh();
  try {
    const { workspaces } = await json("/api/workspaces");
    if (workspace?.id === id) void refreshTeamRevision(workspaces.find((item) => item.id === id)?.revision);
  } catch { if (workspace?.id === id) status(t("Ortak servis şu anda yanıt vermiyor.", "The shared service is not responding."), true); }
}, 4500);

initLanguage(switchLanguage);
listWorkspaces(true);

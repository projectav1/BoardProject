import { canonicalRelationRule, imageFillPercentage, listRowCountAttribute, parseXml, readListLayout, readXmlBoolean, readXmlInt32, writeListLayout } from "../../lib/fairy-project.mjs";
import { browserUUID } from "./fairy-uuid.mjs";
import { matchesYouTrackSubject, youTrackSessionError } from "./fairy-youtrack-session.mjs";
import { assetPreviewUrl } from "./fairy-image-binary.mjs";
import { editCanvasHit } from "./fairy-hit-test.mjs";
import {
  advancePreviewPositions, applyPreviewScrollGesture, cancelPreviewRender, cancelPreviewScrollGesture, controllerKey, dismissPreviewPopup, equivalentPreviewDevice, fairyObjectType, fairyObjectTypes, graphCornerRadii, groupFlag, indexResources, numericResizeEdits, previewControllerPage, previewDeviceProfile, previewObservation, previewProfileOrientation, previewViewport,
  previewScrollOffsets, previewSliderControl, previewSoundTarget, readEditorControllerView, refreshPreviewClips, refreshPreviewSafeArea, renderPreview, roundToEven, setPreviewInputValue, stopPreviewStageSounds, storeEditorControllerView,
} from "./fairy-preview.mjs";
import { previewColorSpaceKey, readPreviewColorSpace } from "./fairy-blend.mjs";
import { createControlPanel, isControlGear } from "./fairy-control.mjs";
import { editPolygon, isEditablePolygon, polygonVertices, regularPolygonDistances } from "./fairy-polygon.mjs";
import { isSkeletonLoader, readSkeletonSource, skeletonChoices, skeletonSourceDimensions, skeletonSourceFormat } from "./fairy-skeleton.mjs";
import { controllerDependentPaths, controllerHomePage, controllerPatch, dependentControllerPatch, instanceControllerBindings,
  isExportedController, readController, setInstanceController } from "./fairy-controller-data.mjs";
import {
  colorFields, fieldChoices, fieldLabels, geometrySourceValue, graphInspectorFields, imageBrightnessColor, imageBrightnessValue,
  imageFillFieldEnabled, imageFillFields, imageFlipAxis, initialRangeValues, nativeExtensionDefault, nativeExtensionFields,
  listLayoutFields, listPropertyEnabled, listPropertyFields, nativeNumberLimits, numericField, numericLiteral, patchSafeArea, propertyFields, safeAreaChoices, safeAreaData,
  sourceChoices, sourceColor, textInputFields, textLayoutFields, textSourceFlags, textStyleFields, treeSettingsFields, tupleFields,
} from "./fairy-fields.mjs";
import { arrangementEdits, arrangementTargets, createAlignmentGuides, groupResizeFromHandle, measureGrid, movePositions, resizeAnchorDelta, resizeFromHandle, solveCanvasMove } from "./fairy-positions.mjs";
import { buildCanvasGroups, buildObjectHierarchy, canvasGroupOrderEdits, childOrderMoves, remapDisplayKeys } from "./fairy-hierarchy.mjs";
import { listItemOperations, openListItemsDialog, readListItems, showListItemDraft } from "./fairy-list-items.mjs";
import { isTreeList, treeBranch, treeRows } from "./fairy-tree.mjs";
import { dispatchScrollWheel, scrollMotionOptions } from "./fairy-scroll.mjs";
import { installMiddlePan, sizeCanvasArtwork } from "./fairy-viewport.mjs";
import { dismissPreviewTooltip, previewTooltipSnapshot } from "./fairy-tooltips.mjs";
import { installCanvasNotes } from "./fairy-notes.mjs";
import { installCanvasPresence } from "./fairy-presence.mjs";
import { installFairyLivePanels } from "./fairy-live-panels.mjs";
import { installFairyLiveView } from "./fairy-live-view.mjs";
import { createLiveSceneSnapshot, isLatestSharedSample, snapshotLiveXml } from "./fairy-live-scene.mjs";
import { createMatrixScenes, matrixPreviewRoot } from "./fairy-matrix-scenarios.mjs";
import { defaultProjectComponent } from "./fairy-project-screens.mjs";
import { durationlessTransition, readTransition, readTransitionAnimation, singleTransitionFields, transitionBoundaryEdits,
  transitionSupportsTween, transitionTweenEdit, writeTransitionAnimation } from "./fairy-transition.mjs";
import { defaultEaseCurve, readCurveKnots, seedMotionPath, writeCurveKnots } from "./fairy-curve.mjs";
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

const iconTemplates = new Map();
function icon(name) {
  const key = Object.hasOwn(icons, name) ? name : "file";
  if (!iconTemplates.has(key)) {
    const node = element("span");
    node.setAttribute("aria-hidden", "true");
    node.innerHTML = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">' + icons[key] + "</svg>";
    iconTemplates.set(key, node);
  }
  return iconTemplates.get(key).cloneNode(true);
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
  ...fairyObjectTypes, controller: "Controller", relation: "Relation", transition: "Transition",
  displayList: "Display List", item: "Item", action: "Action", customProperty: "Custom Property", property: "Property",
  Button: "Button", Label: "Label", Slider: "Slider", ScrollBar: "ScrollBar", ProgressBar: "ProgressBar", ComboBox: "ComboBox",
};
const typeIcons = { Button: "button", Component: "component", Image: "image", MovieClip: "play", Loader: "image", Loader3D: "cube", Text: "text", RichText: "text", InputText: "text", GList: "list", GTree: "list", Group: "group", Controller: "toggle", Transition: "play" };
const soundFields = ["sound", "showSound", "hideSound"];
const paintReference = new Set(["icon", "selectedIcon", "url", "defaultItem", "dropdown", "font", ...soundFields, "designImage"]);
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
let visibilityByScope;
let matrixInstance;
let matrixCardView;
let activeKey = "0";
let selectedKeys = new Set([activeKey]);
let groupScope;
let nativePublish = false;
let nativeLua = false;
let nativeColorSpace, previewColorSpace = readPreviewColorSpace();
let componentCache = new Map();
let editorMetadataCache = new Map();
let inspectedSkeleton;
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
let renderedStates;
let controllerPreviewOwner, controllerPreviewTimer = 0;
let controllerChangeOwner, controllerChanges = [];
let controllerView = {};
let moveTool = true, canvasTool = "select", drag = null, previewResult;
let placementTool, placementPath, spacePan = false;
let relationTargetPick;
let publishedCanvas;
let parentComponents = [];
const openComponents = new Map();
const groupScopePaints = new WeakMap();
const selectionPaints = new WeakMap();
let teamStatusRead, teamViewWrite;
const teamViewWriting = () => teamViewWrite?.owner === workspace && teamViewWrite?.generation === youTrackGeneration;
const unsavedChanges = t("Kaydedilmemiş değişiklik", "Unsaved changes");
const previewInteractions = new Map();
const privatePlayFields = new Set();
let playSession = null;
let playStartRequest;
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
}, { leftDrag: (event) => handToolActive() && !event.target.closest?.(".canvas-note-marker") });
const canvasNotes = installCanvasNotes({
  viewport: $("canvas-viewport"), scene: $("scene"), request: api, showDialog: dialog, onLayout: applyZoom,
  context: () => current && workspace ? {
    key: workspace.id + "/" + current.path, url: apiPath("/notes", { path: current.path, rev: current.revision }),
    visible: isCanvasEdit(), readOnly: !editable(),
  } : null,
});
const canvasPresence = installCanvasPresence({
  viewport: $("canvas-viewport"), scene: $("scene"), request: api,
  context: livePresenceContext,
  followedCanvas: () => canvasLiveView.followedCanvas(),
  onRevision: (revision) => void refreshTeamRevision(revision),
  onLive: (activity) => canvasLiveView.update(activity),
  onInteraction: queueLiveInteraction,
  onNoteChanges: (paths) => {
    if (!canRefreshTeam() || document.querySelector("dialog[open]")) return;
    if (paths.includes(current?.path)) void canvasNotes.refresh();
    if (canvasLiveView.followedCanvas()) void canvasLiveView.refreshNotes(paths);
  },
});

function livePresenceContext() {
  if (youTrackProblem || !workspace || workspace.teamVisible === false || historicalRevision !== null || $("workspace").hidden) return null;
  // An early cursor packet on a new tab or revision would retire the previous scene on the server.
  const owner = publishedCanvas?.workspaceId === workspace.id && editable() && !canvasLiveView.followedCanvas()
    ? publishedCanvas.owner : current;
  return apiPath("/presence", { path: owner?.path, rev: owner?.revision ?? workspace.revision });
}

function liveViewContext() {
  if (youTrackProblem || !workspace || workspace.teamVisible === false || historicalRevision !== null ||
      $("workspace").hidden || catalog?.workspaceId !== workspace.id) return null;
  return { workspaceId: workspace.id, path: current?.path, revision: current?.revision ?? workspace.revision };
}

const livePanels = installFairyLivePanels({
  document, canEdit: () => editable(),
  onPublish: queueLivePanels,
  onInteract: (action) => canvasLiveView.interact(action),
  onPopupLayout: () => canvasPresence.position(),
  onLayout: () => { updatePanelToggles(); canvasPresence.position(); },
});
const canvasLiveView = installFairyLiveView({
  viewport: $("canvas-viewport"), roster: $("active-people"),
  context: liveViewContext,
  watch: (id) => { canvasPresence.watchLive(id); queueLiveCanvas(); },
  panels: livePanels,
  sendInteraction: (id, action) => canvasPresence.interact(id, action),
  render: renderLiveCanvas,
  equivalentDevice(view, device) {
    const sourceCatalog = catalog?.workspaceId === workspace?.id && catalog?.revision === view.revision
      ? catalog : liveCatalogs.get(workspace?.id + ":" + view.revision);
    return sourceCatalog?.revision === view.revision && equivalentPreviewDevice(view.scene.root, sourceCatalog, view.scene.options, device);
  },
  move: paintLiveGesture,
  onCanvasChange: (kind) => {
    if (kind === undefined) {
      paintPlay();
      paintGroupScope();
      if (canvasLiveView.followedCanvas()) canvasNotes.close();
    }
    canvasPresence.position();
  },
  notes: { request: api, url: (path, rev) => apiPath("/notes", { path, rev }) },
});
const actors = new URLSearchParams(location.search);
const actor = actors.get("user");
let role = actors.get("role");
let youTrackSession = false;
let youTrackSubject, youTrackProblem, youTrackFollowTarget;
let youTrackGeneration = 0;

function apiPath(part = "", query = {}) {
  const params = new URLSearchParams(Object.entries(query).filter(([, value]) => value !== undefined));
  return "/api/workspaces/" + encodeURIComponent(workspace.id) + part + (params.size ? "?" + params : "");
}

async function api(url, { checkYouTrack = false, speculative = false, ...options } = {}) {
  if (youTrackProblem && !checkYouTrack) throw youTrackProblem;
  const generation = youTrackGeneration;
  const headers = new Headers(options.headers);
  headers.set("Accept-Language", locale);
  if (youTrackSubject) headers.set("X-Atolye-Subject", youTrackSubject);
  if (!youTrackSession && actor) headers.set("X-Atolye-User", encodeURIComponent(actor));
  if (!youTrackSession && role === "viewer") headers.set("X-Atolye-Role", role);
  if (typeof options.body === "string") headers.set("Content-Type", "application/json");
  const response = await fetch(url, { cache: "no-store", ...options, headers });
  if (!response.ok) {
    const details = await response.json().catch(() => ({}));
    const error = Object.assign(new Error(details.message || details.error || t(`İşlem başarısız (${response.status}).`, `Request failed (${response.status}).`)), { status: response.status, details });
    if (!speculative && generation === youTrackGeneration && youTrackSessionError(response.status, details.error)) pauseYouTrack(error);
    throw error;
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

function resetLiveInteractions() {
  cancelAnimationFrame(interactionFrame);
  clearTimeout(interactionTimer);
  interactionFrame = interactionTimer = 0;
  receivedInteractions.length = 0;
  cancelPreviewScrollGesture($("scene"));
  for (const origin of livePlayPresses.keys()) releaseLivePlayPress(origin, true);
}

function pauseYouTrack(error) {
  const first = !youTrackProblem;
  if (first && youTrackSubject) youTrackFollowTarget = canvasLiveView.followTarget();
  youTrackProblem = error;
  const switched = error.details.error === "youtrack_account_changed";
  $("youtrack-session-title").textContent = switched ? t("YouTrack hesabı değişti", "The YouTrack account changed")
    : youTrackSubject ? t("YouTrack oturumu sona erdi", "Your YouTrack session ended")
      : t("YouTrack oturumu gerekli", "A YouTrack session is required");
  $("youtrack-session-notice").hidden = false;
  if (!first) return;
  youTrackSession = true;
  youTrackGeneration++;
  teamStatusRead?.controller.abort();
  $("import-folder").hidden = $("import-resource").hidden = true;
  resetLiveInteractions();
  canvasPresence.refresh();
  updateActions();
  if (youTrackSubject) void reconnectYouTrack();
}

function paintPlay() {
  const button = $("play-mode");
  const followed = canvasLiveView.followedCanvas();
  const running = followed ? followed.playing : Boolean(playSession);
  $("canvas-mode").hidden = Boolean(followed);
  $("followed-canvas-mode").hidden = !followed;
  if (followed) $("followed-canvas-mode").value = followed.editing ? "edit" : "preview";
  button.disabled = Boolean(followed) || !current || busy || opening;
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
  stopPreviewStageSounds($("scene"));
  dismissPreviewTooltip($("scene"));
  $("canvas-mode").value = playSession.mode;
  pages = playSession.pages;
  controllerChanges = [];
  playSession = null;
  cancelPreviewScrollGesture($("scene"));
  for (const origin of livePlayPresses.keys()) releaseLivePlayPress(origin, true);
  previewInteractions.clear();
  privatePlayFields.clear();
  paintPlay();
}

function setBusy(on) {
  busy = on;
  updateActions();
}

const hasDraft = () => hasFileDraft(draft, inserts);
const tabHasDraft = (view) => Boolean(view && hasFileDraft(view.draft, view.inserts));
function hasFileDraft(fields, added) {
  if (added.size) return true;
  for (const operation of fields.values()) if (operation.type !== "listLayout") return true;
  return false;
}
const hasOpenDrafts = () => hasDraft() || numberEdit?.hasValue() || [...openComponents.values()].some(tabHasDraft);
const editable = () => role !== "viewer" && historicalRevision === null;
function updateCanvasTools() {
  const rail = $("canvas-rail");
  const unavailable = !current || busy || opening;
  const hand = handToolActive();
  const editing = editable() && isCanvasEdit();
  const root = current && canvasGroupRoot();
  const selection = editing && !unavailable ? canvasSelection(root) : [];
  const drawable = new Set(previewResult?.elements.map(({ key }) => key));
  const count = selection.filter(({ key }) => drawable.has(key)).length;
  rail.hidden = !current || Boolean(playSession);
  $("canvas-create-tools").hidden = !editing;
  $("canvas-arrange-tools").hidden = !editing;
  if (!editing || current?.path !== placementPath) placementTool = undefined;
  if (relationTargetPick && (!editing || unavailable || canvasTool !== "select" || placementTool ||
      relationTargetPick.owner !== current || relationTargetPick.key !== activeKey)) {
    cancelRelationTargetPick();
    status();
  }
  for (const control of rail.querySelectorAll("button")) {
    const { canvasTool: tool, createTool, arrangeTool, groupTool } = control.dataset;
    const minimum = arrangeTool === "rows" || arrangeTool === "columns" ? 3 : arrangeTool === "grid" ? 2 : 1;
    control.disabled = unavailable || Boolean(arrangeTool && count < minimum) || groupTool === "group" && count < 2 ||
      groupTool === "ungroup" && !canvasGroupsToUngroup(root, selection).size;
    if (tool) control.setAttribute("aria-pressed", String(tool === "hand" ? hand : !hand && !placementTool));
    if (createTool) control.setAttribute("aria-pressed", String(createTool === placementTool));
  }
  const select = rail.querySelector('[data-canvas-tool="select"]');
  select.title = isCanvasEdit() ? t("Seçim", "Select") : t("İşaretçi", "Pointer");
  select.setAttribute("aria-label", select.title);
  $("canvas-viewport").classList.toggle("has-hand-tool", hand);
  $("canvas-viewport").classList.toggle("is-placing", Boolean(placementTool && !hand));
  if (!hand) canvasPan.cancel({ handOnly: true });
  if (polygonEdit && (polygonEdit.owner !== current || polygonEdit.key !== activeKey || selectedKeys.size !== 1 || !editing)) {
    closePolygonEditor(false);
  }
  paintResizeHandles();
  paintPolygonHandles();
}

function updateActions() {
  for (const id of ["settings", "versions", "download"]) $(id).disabled = busy || Boolean(youTrackProblem);
  $("workspace-branches").disabled = busy || opening || Boolean(youTrackProblem);
  $("workspace-view").disabled = busy || opening || teamViewWriting() || !workspace?.canManageView || Boolean(youTrackProblem);
  $("projects").disabled = Boolean(youTrackProblem);
  $("language").disabled = busy || opening || languageSwitching || Boolean(youTrackProblem);
  $("save").disabled = busy || opening || Boolean(youTrackProblem) || !editable() || !hasDraft() && !numberEdit?.hasValue();
  $("undo").disabled = busy || opening || !current || !editable() || !draftUndo.length && (hasDraft() || !undo.length);
  $("redo").disabled = busy || opening || !current || !editable() || !draftRedo.length && (hasDraft() || !redo.length);
  $("new-component").disabled = busy || opening || !editable();
  $("add-node").disabled = !current || busy || opening || !editable() || !isCanvasEdit();
  $("play-mode").disabled = Boolean(canvasLiveView.followedCanvas()) || !current || busy || opening;
  $("move-tool").disabled = !current || busy || opening || !editable() || !isCanvasEdit();
  $("alignment-guides").disabled = $("move-tool").disabled;
  $("canvas-viewport").classList.toggle("is-moving", !busy && !opening && canvasTool === "select" && moveTool && editable() && isCanvasEdit());
  updateCanvasTools();
  $("component-back").disabled = busy || opening;
  paintGroupScope();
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
  return indexResources(catalog, branch).url(value) ?? null;
}

function skeletonInspectorChoices(node) {
  if (!isSkeletonLoader(node.tag)) return;
  const resource = resourceFromUrl(node.attrs.url);
  const format = resource && skeletonSourceFormat(resource);
  if (!format) return;
  const address = assetUrl(resource.path, current.revision);
  if (inspectedSkeleton?.address !== address) {
    const choices = readSkeletonSourceFile(resource, current.revision)
      .then((source) => skeletonChoices(readSkeletonSource(resource, source), resource.kind)).catch(() => {
        if (inspectedSkeleton?.address === address) inspectedSkeleton = undefined;
      });
    inspectedSkeleton = { address, choices };
  }
  return inspectedSkeleton.choices;
}

async function readSkeletonSourceFile(resource, revision) {
  const response = await api(assetUrl(resource.path, revision));
  return skeletonSourceFormat(resource) === "binary" ? response.arrayBuffer() : response.text();
}

function currentResource() {
  return current && catalog ? indexResources(catalog, $("branch").value).byPath.get(current.path) ?? null : null;
}

function componentName(path, resource = catalog?.resources.find((item) => item.path === path)) {
  return (resource?.name || path.split("/").at(-1)).replace(/\.xml$/i, "");
}

function referencedComponent(node, owner = currentResource()) {
  const attrs = node?.attrs;
  if (!owner || (!attrs?.src && !attrs?.fileName)) return null;
  return indexResources(catalog, $("branch").value || owner.branch).source(attrs, owner.path) ?? null;
}

function typeOf(node) {
  if (node.tag !== "component") {
    const type = fairyObjectType(node);
    return type === node.tag && Object.hasOwn(types, type) ? types[type] : type;
  }
  const reference = referencedComponent(node);
  const view = reference && openComponents.get(reference.path);
  const draftType = view && view.revision === current?.revision ? view.componentType : undefined;
  return fairyObjectType(node, draftType ?? reference?.extension);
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
const listLayoutDraftKey = (key) => "list-layout:" + key;
const childOrderDrafts = (state = draft) => [...state.values()].filter(({ type }) => type === "childOrder");
const nodeInsertions = (state = draft) => [...state.values()].filter(({ type }) => type === "insertNode");
const listDraftKey = (key) => "list-items:" + key;

function draftSourceNode(key) {
  return findNode(current.root, key) ?? draft.get("insert:" + key)?.node;
}

function applyPreviewField(root, field) {
  return previewNodeWithField(root, field) ?? root;
}

function previewNodeWithField(node, field) {
  const { key, attribute, value, adapter } = field;
  if (node.key !== key) {
    for (const [index, entry] of node.children.entries()) {
      if (entry.key !== key && !key.startsWith(entry.key + ":")) continue;
      const updated = previewNodeWithField(entry, field);
      if (!updated) continue;
      if (updated === entry) return node;
      const children = node.children.slice();
      children[index] = updated;
      return { ...node, children };
    }
    return;
  }
  const index = adapter ? node.children.findIndex(({ tag }) => tag === adapter) : -1;
  const target = !adapter ? node : node.children[index];
  if (!target && value === null) return node;
  const previous = target?.attrs[attribute];
  const next = value === null ? undefined : geometrySourceValue(target?.tag ?? adapter, attribute, value, previous);
  const attrs = { ...target?.attrs };
  if (value === null) delete attrs[attribute];
  else attrs[attribute] = next;
  if (!adapter) return { ...node, attrs };
  const children = node.children.slice();
  if (!target) children.push({ key: key + ":draft", tag: adapter, attrs, children: [] });
  else if (target.key.endsWith(":draft") && !Object.keys(attrs).length) children.splice(index, 1);
  else children[index] = { ...target, attrs };
  return { ...node, children };
}

function rootWithFields(adapters = true, temporary = [], source = current.root, fields = draft, added = inserts) {
  let root = structuredClone(source);
  for (const { key, node } of nodeInsertions(fields)) findNode(root, key)?.children.push(structuredClone(node));
  for (const { key, rows } of listItemDrafts(fields)) {
    const list = findNode(root, key);
    if (list) showListItemDraft(list, rows);
  }
  for (const { key, order } of childOrderDrafts(fields)) {
    const parent = findNode(root, key);
    if (!parent) continue;
    const children = new Map(parent.children.map((node) => [node.key, node]));
    const reordered = [];
    for (const childKey of order) {
      if (!children.has(childKey)) continue;
      reordered.push(children.get(childKey));
      children.delete(childKey);
    }
    parent.children = [...reordered, ...children.values()];
  }
  for (const { type, key, attribute, value } of fields.values()) {
    if (type !== "set") continue;
    const node = findNode(root, key);
    if (!node) continue;
    if (value === null) delete node.attrs[attribute];
    else node.attrs[attribute] = value;
  }
  if (adapters) for (const { key, tag, attrs, childKey = key + ":draft" } of added.values()) {
    const node = findNode(root, key);
    if (node && Object.keys(attrs).length) node.children.push({ key: childKey, tag, attrs: { ...attrs }, children: [] });
  }
  root = temporary.reduce(applyPreviewField, root);
  const removed = new Set(removalEdits(fields).map(({ key }) => key));
  if (removed.size) {
    function prune(node) {
      node.children = node.children.filter(({ key }) => !removed.has(key));
      node.children.forEach(prune);
    }
    prune(root);
  }
  return root;
}

let draftProjection;

function sameDraftEntries(entries, current) {
  if (entries.length !== current.size) return false;
  let index = 0;
  for (const [key, operation] of current) {
    const [previousKey, previousOperation] = entries[index++];
    if (key !== previousKey || operation !== previousOperation) return false;
  }
  return true;
}

function freezeDraftRoot(node) {
  for (const child of node.children) freezeDraftRoot(child);
  Object.freeze(node.attrs);
  Object.freeze(node.children);
  return Object.freeze(node);
}

function effectiveRoot(withNumbers = false, transient = []) {
  const temporary = withNumbers && !playSession && numberEdit?.owner === current ? numberEdit.operations : transient;
  // Draft entries are replaced on edit. Temporary number and drag samples are mutable.
  if (!temporary.length && draftProjection?.source === current.root &&
      sameDraftEntries(draftProjection.fields, draft) && sameDraftEntries(draftProjection.added, inserts)) return draftProjection.root;
  const edits = controllerEdits();
  // Controller rewrites and replacing removed adapters depend on the original operation order.
  if (temporary.length && !edits.length && (temporary.every(({ adapter }) => !adapter) || !removalEdits().length)) {
    return temporary.reduce(applyPreviewField, hasDraft() ? effectiveRoot() : current.root);
  }
  const root = rootWithFields(true, temporary);
  const projected = edits.length ? controllerPatch(root, edits).root : root;
  if (!temporary.length) {
    draftProjection = { source: current.root, fields: [...draft], added: [...inserts], root: freezeDraftRoot(projected) };
  }
  return projected;
}

function prepareSet(key, attribute, value, adapter, update = true) {
  if (!current || busy || opening || !editable() || !isCanvasEdit()) return false;
  const source = draftSourceNode(key);
  const inserted = !source && !adapter && inserts.get(key);
  if (inserted?.tag === "item" && inserted.childKey === key) {
    if ((inserted.attrs[attribute] ?? null) === value) return false;
    const before = update ? draftState() : null;
    const attrs = { ...inserted.attrs };
    if (value === null) delete attrs[attribute]; else attrs[attribute] = value;
    inserts.set(key, { ...inserted, attrs });
    if (before) recordDraft(before);
    return true;
  }
  if (!adapter && ["xy", "size", "restrictSize", "default", "values"].includes(attribute)) {
    const pending = draft.get(key + ":" + attribute);
    value = geometrySourceValue(source?.tag, attribute, value, pending ? pending.value : source?.attrs[attribute]);
  }
  if (!adapter) for (const change of listItemDrafts()) {
    const lookup = (rows) => rows.flatMap((row) => [row, ...row.properties]).find((row) => row.key === key);
    const entry = lookup(change.rows);
    if (!entry) continue;
    if ((entry.attrs[attribute] ?? null) === value) return false;
    const before = update ? draftState() : null;
    const rows = structuredClone(change.rows);
    const { attrs } = lookup(rows);
    if (value === null) delete attrs[attribute]; else attrs[attribute] = value;
    const original = draftSourceNode(change.key);
    if (listItemOperations(original, rows, xmlTag).length) draft.set(listDraftKey(change.key), { ...change, rows });
    else draft.delete(listDraftKey(change.key));
    if (before) recordDraft(before);
    return true;
  }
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

function stageListLayout(node, attribute, value) {
  if (!current || busy || opening || !editable() || !isCanvasEdit()) return false;
  const source = draftSourceNode(node.key);
  if (!source) return false;
  const key = listLayoutDraftKey(node.key);
  const previous = draft.get(key)?.settings ?? readListLayout(node.attrs);
  const single = previous.layout === "column" || previous.layout === "row";
  let field, next;
  if (attribute === "layout") {
    field = "layout";
    next = value ?? "column";
  } else if (attribute === "autoItemSize" || attribute === "autoResizeItem") {
    field = single ? "singleAutoResize" : "flowAutoResize";
    next = value == null ? single : groupFlag(value);
  } else {
    field = attribute === "lineItemCount2" || previous.layout === "flow_vt" ? "rows" : "columns";
    next = Number(value ?? 0);
    if (!Number.isInteger(next)) return false;
  }
  if (next === previous[field]) return false;
  const before = draftState();
  const settings = { ...previous, [field]: next };
  const original = readListLayout(source.attrs);
  const restored = Object.keys(original).every((name) => original[name] === settings[name]);
  for (const [name, authored] of Object.entries(writeListLayout(settings))) {
    prepareSet(node.key, name, restored ? source.attrs[name] ?? null : authored, undefined, false);
  }
  // FairyGUI retains inactive layout settings until the document is reopened.
  if (restored) draft.delete(key);
  else draft.set(key, { type: "listLayout", key: node.key, settings });
  recordDraft(before);
  return true;
}

let componentPropertySequence = 0;

function stageComponentProperty(owner, key, tag, entry, attrs) {
  if (current !== owner || busy || opening || !editable() || !isCanvasEdit() || !draftSourceNode(key)) return false;
  if (entry && attrs && Object.keys(entry.attrs).length === Object.keys(attrs).length &&
      Object.entries(attrs).every(([name, value]) => entry.attrs[name] === value)) return false;
  const before = draftState();
  if (!entry || inserts.has(entry.key)) {
    const childKey = entry?.key ?? key + ":property-draft-" + ++componentPropertySequence;
    if (attrs) inserts.set(childKey, { key, tag, childKey, attrs });
    else if (!inserts.delete(childKey)) return false;
  } else if (attrs) {
    for (const name of new Set([...Object.keys(entry.attrs), ...Object.keys(attrs)])) {
      prepareSet(entry.key, name, attrs[name] ?? null, undefined, false);
    }
  } else draft.set("remove:" + entry.key, { type: "remove", key: entry.key });
  recordDraft(before);
  refreshControllerTree();
  renderInspector();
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
  const pairs = Object.entries(attrs).map(([key, value]) => " " + key + '="' + escapeXml(geometrySourceValue(tag, key, value)) + '"').join("");
  return content ? "<" + tag + pairs + ">" + content + "</" + tag + ">" : "<" + tag + pairs + "/>";
}

function draftNodeXml(node, parentTag) {
  const attrs = node.tag === "item" && parentTag === "transition" && durationlessTransition(node.attrs)
    ? Object.fromEntries(Object.entries({ ...node.attrs, ...singleTransitionFields(node.attrs) }).filter(([, value]) => value != null))
    : node.attrs;
  return xmlTag(node.tag, attrs, node.children.map((child) => draftNodeXml(child, node.tag)).join(""));
}

function pendingControllerPlan() {
  const edits = controllerEdits();
  return edits.length ? controllerPatch(rootWithFields(false), edits) : { operations: [], issues: [], referenceChanges: [] };
}

function finalizeTransitionTweens(root, fields) {
  const edited = new Map();
  for (const patch of fields) {
    if (patch.type !== "set" || !["type", "tween", "duration", "startValue", "endValue"].includes(patch.attribute)) continue;
    const parent = findNode(root, patch.key.slice(0, patch.key.lastIndexOf(":")));
    if (parent?.tag === "transition") edited.set(patch.key, { ...findNode(parent, patch.key)?.attrs });
  }
  if (!edited.size) return fields;
  for (const { type, key, attribute, value } of fields) if (type === "set" && edited.has(key)) edited.get(key)[attribute] = value;
  const result = [...fields];
  for (const [key, attrs] of edited) {
    if (!durationlessTransition(attrs)) continue;
    // Without an end frame the native editor saves the starting value as a single keyframe.
    for (const [attribute, value] of Object.entries(singleTransitionFields(attrs))) {
      const index = result.findIndex((operation) => operation.type === "set" && operation.key === key && operation.attribute === attribute);
      const patch = { type: "set", key, attribute, value };
      if (index < 0) result.push(patch); else result[index] = patch;
    }
  }
  return result;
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
    if (!preview || !source) return [];
    const wanted = readListItems(preview);
    for (const row of [...readListItems(source), ...wanted]) {
      covered.add(row.key);
      for (const property of row.properties) covered.add(property.key);
    }
    return listItemOperations(source, wanted, xmlTag);
  });
  const inserted = nodeInsertions();
  const parents = new Set([...childOrderDrafts(), ...inserted].map(({ key }) => key));
  const insertKeys = new Set(inserted.map(({ node }) => node.key));
  const rendered = inserted.length ? effectiveRoot() : null;
  const orderedRoot = parents.size ? rendered ?? plan.root ?? rootWithFields(false) : null;
  const structure = Array.from(parents).flatMap((key) => {
    const source = findNode(current.root, key);
    const desired = findNode(orderedRoot, key);
    return source && desired ? childOrderMoves(source.children, desired.children, (node, before) =>
      insertKeys.has(node.key) ? { type: "insert", key, before, xml: draftNodeXml(node, source.tag) } : null) : [];
  });
  const saved = (key) => !inserted.length || Boolean(findNode(current.root, key));
  const planned = [...plan.operations.filter(({ type, key }) => saved(key) && (type !== "set" || !covered.has(key))),
    ...removals.filter(({ key }) => findNode(current.root, key)), ...listEdits, ...structure];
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
  const adapterRoot = rendered ?? (operations.length && inserts.size ? effectiveRoot() : null);
  const additions = [...inserts.values()].filter(({ key }) => saved(key) && retained(key)).map(({ key, tag, attrs, childKey = key + ":draft" }) => {
    const adapter = adapterRoot && findNode(adapterRoot, key)?.children.find((node) => node.key === childKey && node.tag === tag);
    let source = adapter?.attrs ?? attrs;
    if (tag === "item" && findNode(current.root, key)?.tag === "transition" && durationlessTransition(source)) {
      source = Object.fromEntries(Object.entries({ ...source, ...singleTransitionFields(source) }).filter(([, value]) => value != null));
    }
    return { type: "insert", key, xml: xmlTag(tag, source) };
  });
  return finalizeTransitionTweens(current.root, [
    ...fields.filter(({ key, attribute }) => saved(key) && retained(key) && !covered.has(key) && !replaced.has(key + "|" + attribute)),
    ...operations, ...additions]);
}

function assetUrl(path, revision = current?.revision ?? workspace.revision) {
  return assetPreviewUrl(workspace.id, path, revision);
}

const previewAssetAddresses = new WeakMap();
function previewAssets(source, revision) {
  const workspaceId = source.workspaceId ?? workspace.id;
  let cached = previewAssetAddresses.get(source);
  if (!cached || cached.revision !== revision || cached.workspaceId !== workspaceId) {
    cached = { revision, workspaceId, assets: { assetUrls: new Map(), assetUrl: path => assetPreviewUrl(workspaceId, path, revision) } };
    previewAssetAddresses.set(source, cached);
  }
  return cached.assets;
}

async function loadComponent(path, rev = workspace.revision, { direct = false } = {}) {
  const cache = componentCache;
  const cacheKey = rev + ":" + path;
  if (!cache.has(cacheKey)) {
    const url = apiPath("/component", { path, rev });
    const request = direct ? json(url + "&dependencies=direct").catch((error) => {
      if ([401, 403, 404, 422].includes(error?.status)) throw error;
      return json(url);
    }).then(({ dependencies, ...snapshot }) => {
      if (Array.isArray(dependencies)) for (const child of dependencies) {
        if (child?.revision !== rev || typeof child.path !== "string" || child.root?.tag !== "component") continue;
        const childKey = rev + ":" + child.path;
        if (!cache.has(childKey)) cache.set(childKey, child);
      }
      return snapshot;
    }) : json(url);
    const reading = request.catch((error) => {
      cache.delete(cacheKey);
      throw error;
    });
    cache.set(cacheKey, reading);
  }
  return cache.get(cacheKey);
}

const previewDraftRoots = new WeakMap();

function previewComponentLoader(revision, sharedDrafts) {
  const owner = workspace;
  const drafts = historicalRevision === null && new Map([...openComponents].filter(([, view]) => tabHasDraft(view)));
  const projected = new Map();
  return (path) => {
    if (workspace !== owner) throw new Error(t("Çalışma alanı değişti.", "The workspace has changed."));
    const view = drafts && drafts.get(path);
    if (!view) return loadComponent(path, revision);
    if (!projected.has(path)) projected.set(path, loadComponent(path, revision).then((component) => {
      if (component.hash !== view.hash) return component;
      let cached = previewDraftRoots.get(view);
      if (cached?.source !== component) {
        const root = rootWithFields(true, [], component.root, view.draft, view.inserts);
        const edits = controllerEdits(view.draft);
        cached = { source: component, preview: { ...component, root: edits.length ? controllerPatch(root, edits).root : root } };
        previewDraftRoots.set(view, cached);
      }
      if (sharedDrafts) sharedDrafts.set(path, cached.shared ??= [path, component.hash, snapshotLiveXml(cached.preview.root)]);
      return cached.preview;
    }));
    return projected.get(path);
  };
}

function loadEditorMetadata(path, rev) {
  if (!path) return {};
  const cache = editorMetadataCache;
  const key = rev + ":" + path;
  if (!cache.has(key)) {
    const reading = json(apiPath("/file", { path, rev })).then((meta) => meta.objectStatus || {}).catch(() => {
      cache.delete(key);
      return {};
    });
    cache.set(key, reading);
  }
  return cache.get(key);
}

function fittedCanvasZoom([width, height], [viewportWidth, viewportHeight], editing) {
  if (width <= 0 || height <= 0 || !viewportWidth || !viewportHeight) return;
  const fitted = Math.min(1.25, Math.max(1, viewportWidth - 55) / width, Math.max(1, viewportHeight - 55) / height);
  return editing ? fitted : Math.max(.05, fitted);
}

let centeredCanvas;
function fitCanvas(reuse) {
  const viewport = $("canvas-viewport");
  const scene = $("scene");
  const art = scene.querySelector(":scope > svg");
  if (!art) return;
  if (reuse && reuse === centeredCanvas) {
    // The canvas is already scaled and the last centered scroll position is still in effect.
    applyZoom(reuse.viewport);
    if (scene.style.padding === reuse.padding) return;
  }
  const fitted = fittedCanvasZoom(dimensions, [viewport.clientWidth, viewport.clientHeight], isCanvasEdit());
  if (fitted === undefined) return;
  zoom = fitted;
  previewFit = true;
  canvasPan.reset();
  applyZoom();
  const frame = art.getBoundingClientRect();
  const view = viewport.getBoundingClientRect();
  viewport.scrollTo(
    viewport.scrollLeft + frame.left - view.left - viewport.clientLeft + (frame.width - viewport.clientWidth) / 2,
    viewport.scrollTop + frame.top - view.top - viewport.clientTop + (frame.height - viewport.clientHeight) / 2,
  );
  centeredCanvas = {
    owner: current, zoom, editing: isCanvasEdit(), dimensions: dimensions.slice(), overflow: editorOverflow.slice(),
    viewport: [viewport.clientWidth, viewport.clientHeight], scroll: [viewport.scrollLeft, viewport.scrollTop], padding: scene.style.padding,
  };
}

const artworkScale = new WeakMap();
function scaleArtwork(svg, width, height, scale) {
  const previous = artworkScale.get(svg);
  if (width <= 0 || height <= 0 || previous?.width === width && previous.height === height && previous.scale === scale) return;
  artworkScale.set(svg, { width, height, scale });
  sizeCanvasArtwork(svg, width, height);
  svg.toggleAttribute("data-compact-notches", scale < .25);
  for (const notch of svg.querySelectorAll(".fairy-type-notch")) {
    notch.firstElementChild.setAttribute("transform", "scale(" + (1 / scale) + ")");
    notch.toggleAttribute("data-inside", Number(notch.dataset.notchTop) * scale < 19);
  }
}

function applyZoom(viewportSize) {
  const scene = $("scene");
  const svg = scene.querySelector(":scope > svg");
  const [width, height] = dimensions.map((axis) => axis * zoom);
  const noteInsets = canvasNotes.insets(dimensions);
  if (svg && (svg.hasAttribute("data-editor-overflow") || noteInsets.some(Boolean))) {
    const viewport = $("canvas-viewport");
    // Leave enough room to center the frame even when artwork overflows on only one side.
    const [viewWidth, viewHeight] = viewportSize ?? [viewport.clientWidth, viewport.clientHeight];
    const margin = [(viewHeight - height) / 2, (viewWidth - width) / 2];
    scene.style.padding = editorOverflow.map((amount, side) =>
      Math.max(margin[side % 2], 26 + Math.ceil(Math.max(amount, noteInsets[side]) * zoom)) + "px").join(" ");
  } else scene.style.padding = "";
  if (svg) scaleArtwork(svg, width, height, zoom);
  canvasPan.apply();
  canvasNotes.paint();
  canvasPresence.refresh();
  canvasLiveView.refresh();
  paintResizeHandles();
  const control = $("zoom-level");
  const computed = control.options[control.options.length - 1];
  const label = zoomPercent.format(zoom);
  if (computed.textContent !== label) computed.textContent = label;
  const hidden = !previewFit && Array.from(control.options).some((option) => Number(option.value) === zoom);
  if (computed.hidden !== hidden) computed.hidden = hidden;
  const value = hidden ? String(zoom).replace(/^0\./, ".") : "current";
  if (control.value !== value) control.value = value;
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

function selectControllerPage(name, id, button, scope = "root") {
  if (controllerChangeOwner !== current) {
    controllerChangeOwner = current;
    controllerChanges = [];
  }
  const selection = { type: "page", value: id };
  if (scope !== "root") {
    previewInteractions.set(controllerKey(scope, name), selection);
    controllerChanges.push([name, selection, button, scope]);
    return;
  }
  const overrides = new Map(pages);
  overrides.delete(name);
  overrides.set(name, selection);
  pages = overrides;
  controllerChanges.push(button === undefined ? [name, selection] : [name, selection, button]);
}

function queueControllerPreview() {
  if (!current || controllerPreviewOwner !== current || controllerPreviewTimer || previewRendering) return;
  // Keep selections queued in the same task or during a render in order.
  controllerPreviewTimer = setTimeout(() => {
    controllerPreviewTimer = 0;
    if (current === controllerPreviewOwner && !previewRendering) void drawPreview();
  }, 0);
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
    colorSpace: previewColorSpace || nativeColorSpace,
    branch: $("branch").value || currentResource()?.branch || "",
    transition: timeline, sampleValues: testValues,
    hiddenIds: editing && !visibilityByScope ? new Set(Object.keys(editorObjects).filter((id) => editorObjects[id]?.hidden)) : undefined,
    objectVisibility: objectViews, visibilityByScope, interactions: previewInteractions,
  };
}

const liveCatalogs = new Map();
const liveLayerMoves = new WeakMap();
let lastLivePaint, liveGesture, pendingLiveFrame, pendingLivePublish;
const snapshotLiveScene = createLiveSceneSnapshot();

function hasLiveChanges() {
  const branch = $("branch").value;
  return hasDraft() || Boolean(lastLivePaint?.templateDrafts?.length || numberEdit?.hasValue() || liveGesture || pages.size || playSession || timeline ||
    isCanvasEdit() && groupScope ||
    $("device").value || branch && branch !== currentResource()?.branch ||
    safeArea.mode !== "device" || !safeArea.show || objectViews.size || visibilityByScope || Object.keys(testValues).length);
}

function shareCanvas() {
  if (youTrackProblem || !lastLivePaint || lastLivePaint.owner !== current || !workspace || workspace.teamVisible === false || !editable() || $("workspace").hidden) return;
  if (canvasLiveView.followedCanvas()) {
    cancelPreviewScrollGesture($("scene"));
    return [null];
  }
  const { root, layout, editing, playing, playToken, templateDrafts } = lastLivePaint;
  const { device, orientation, safeArea, showSafeArea, branch, transition, sampleValues, hiddenIds, objectVisibility, colorSpace } = layout;
  const views = new Map(objectVisibility);
  if (editing) for (const id of Object.keys(editorObjects)) {
    if (objectLocked(id)) views.set(id, { ...views.get(id), locked: true });
  }
  const scene = {
    root, editing, selection: editing ? Array.from($("scene").querySelectorAll("[data-fairy-selected]"), ({ dataset }) => dataset.fairyKey) : [],
    panels: livePanels.snapshot(),
    options: { device, orientation, safeArea, showSafeArea, branch, transition, sampleValues, playing, colorSpace,
      playSession: playToken,
      groupScope: editing ? groupScope : undefined,
      pages: [...layout.pages], hiddenIds: [...hiddenIds ?? []], objectVisibility: [...views],
      visibilityByScope: layout.visibilityByScope && Array.from(layout.visibilityByScope, ([scope, items]) => [scope, [...items]]),
      observation: previewObservation($("scene")),
      interactions: playing ? [...previewInteractions].filter(([key]) => !privatePlayFields.has(key)) : [],
    },
  };
  const liveScene = snapshotLiveScene(scene, templateDrafts);
  return [liveScene, hasLiveChanges(), playing ? previewTooltipSnapshot($("scene")) : null];
}

function publishLiveCanvas() {
  const snapshot = shareCanvas();
  if (!snapshot) return;
  if (!snapshot[0]) publishedCanvas = undefined;
  else if (publishedCanvas?.owner !== current) publishedCanvas = { workspaceId: workspace.id, owner: current };
  canvasPresence.publishLive(...snapshot);
  if (snapshot[0] && liveGesture) canvasPresence.publishGesture(liveGesture);
}

function hasPublishedPlay() {
  return playSession && hasPublishedCanvas() && lastLivePaint.playToken === playSession.token;
}

function hasPublishedCanvas() {
  return current && lastLivePaint?.owner === current &&
    publishedCanvas?.owner === current && publishedCanvas.workspaceId === workspace?.id;
}

function readLiveMotion() {
  if (hasPublishedPlay()) return shareCanvas();
}

function queueLiveMotion() {
  if (!pendingLiveFrame && !pendingLivePublish) canvasPresence.queueLiveSample(readLiveMotion);
}

function readLiveScroll(playToken) {
  if (hasPublishedPlay() && playSession.token === playToken && editable() && !canvasLiveView.followedCanvas()) {
    return previewScrollOffsets($("scene"));
  }
}

function queueLiveScroll() {
  // A pending full publication samples the final offsets along with the controller and panels.
  if (!pendingLiveFrame && !pendingLivePublish) canvasPresence.queueLiveScroll(readLiveScroll);
}

function readLivePanelScroll() {
  // An edit may have queued a full frame while the prior request was in flight.
  if (!pendingLiveFrame && !pendingLivePublish && hasPublishedCanvas() && editable() && !canvasLiveView.followedCanvas()) {
    return livePanels.snapshot();
  }
}

function queueLivePanels(change) {
  if (pendingLiveFrame || pendingLivePublish) return;
  // Until the first scene has been published there is no safe base for a panel update.
  if (change !== "scroll" || !canvasPresence.queueLivePanelScroll(readLivePanelScroll)) queueLiveCanvas();
}

function queueLiveCanvas() {
  if (pendingLiveFrame || pendingLivePublish) return;
  function deferPublish() {
    pendingLiveFrame = 0;
    pendingLivePublish = setTimeout(() => {
      pendingLivePublish = 0;
      publishLiveCanvas();
    }, 0);
  }
  // Visible panel snapshots read layout after paint. Hidden tabs have no animation frames.
  if (document.hidden) deferPublish();
  else pendingLiveFrame = requestAnimationFrame(deferPublish);
}

function shareGesture(gesture) {
  const wasMoving = Boolean(liveGesture);
  if (!wasMoving && !gesture) return;
  liveGesture = gesture;
  if (!lastLivePaint || lastLivePaint.owner !== current || !editable()) return;
  if (wasMoving !== Boolean(gesture)) publishLiveCanvas();
  canvasPresence.publishGesture(gesture);
}

const receivedInteractions = [];
let interactionFrame = 0, interactionTimer = 0;

function scheduleLiveInteraction() {
  if (interactionFrame || interactionTimer) return;
  if (document.hidden) interactionTimer = setTimeout(deliverLiveInteraction, 50);
  else interactionFrame = requestAnimationFrame(deliverLiveInteraction);
}

function queueLiveInteraction(action) {
  if (action.playSession !== undefined && action.playSession !== playSession?.token) return;
  const entry = { action, session: playSession, until: performance.now() + 1800 };
  const tail = receivedInteractions.at(-1);
  if (isLatestSharedSample(action) && tail?.action.kind === action.kind && isLatestSharedSample(tail.action) && tail.session === entry.session &&
      tail.action.origin === action.origin && tail.action.path === action.path &&
      tail.action.revision === action.revision && tail.action.key === action.key) {
    receivedInteractions[receivedInteractions.length - 1] = entry;
    return;
  }
  if (receivedInteractions.length >= 32) {
    if (action.kind === "play-scroll-drag" && action.value.phase === "move") return;
    let disposable = receivedInteractions.findIndex(({ action }) => isLatestSharedSample(action));
    if (disposable < 0 && !isLatestSharedSample(action)) {
      disposable = receivedInteractions.findIndex(({ action: queued }) => queued.kind === "play-scroll-drag" && queued.value.phase === "move");
    }
    if (disposable < 0) return;
    receivedInteractions.splice(disposable, 1);
  }
  receivedInteractions.push(entry);
  scheduleLiveInteraction();
}

function livePlayTarget(key) {
  const id = CSS.escape(key);
  const target = $("scene").querySelector(`[data-fairy-play-key="${id}"], [data-fairy-play-sound="${id}"]`);
  if (target?.matches('[role="button"], [role="option"], [role="treeitem"], [data-fairy-play-sound]') &&
      target.getAttribute("aria-disabled") !== "true" && target.getClientRects().length) return target;
}

function releaseLivePlayPress(origin, cancel = false) {
  const press = livePlayPresses.get(origin);
  if (!press) return;
  clearTimeout(press.timeout);
  livePlayPresses.delete(origin);
  if (press.suppressClick) return;
  // The control may have been redrawn while the pointer was held.
  window.dispatchEvent(new PointerEvent(cancel ? "pointercancel" : "pointerup", { pointerId: press.pointerId }));
}

function applyLivePlay(action) {
  const { kind, key, origin } = action;
  if (kind === "play-input") {
    const target = $("scene").querySelector(`[data-fairy-shared-input][data-fairy-play-key="${CSS.escape(key)}"]`);
    if (target?.getClientRects().length) setPreviewInputValue(target, action.value, { origin });
    return;
  }
  if (kind === "play-slider") {
    const target = $("scene").querySelector(`[role="slider"][data-fairy-play-key="${CSS.escape(key)}"]`);
    const control = target?.getClientRects().length && previewSliderControl(target);
    if (control) {
      if (typeof action.value === "string") control.applyKey(action.value);
      else control.applyFraction(action.value);
    }
    return;
  }
  if (kind === "play-scroll") {
    dispatchScrollWheel($("scene").querySelector(":scope > svg"), key, action.value);
    return;
  }
  if (kind === "play-scroll-drag") {
    if (applyPreviewScrollGesture($("scene"), action)) {
      const press = livePlayPresses.get(origin);
      if (press && !press.suppressClick) {
        press.suppressClick = true;
        window.dispatchEvent(new PointerEvent("pointercancel", { pointerId: press.pointerId }));
      }
    }
    return;
  }
  if (kind === "play" && action.value?.button === 2) {
    const row = $("scene").querySelector(`[data-fairy-list-right-click="${CSS.escape(key)}"]`);
    if (row?.getClientRects().length) {
      const { shiftKey, ctrlKey, metaKey } = action.value;
      row.dispatchEvent(new MouseEvent("auxclick", { button: 2, bubbles: true, cancelable: true, shiftKey, ctrlKey, metaKey }));
    }
    return;
  }
  let target = livePlayTarget(key);
  const template = target?.getAttribute("data-fairy-button-template");
  const arrow = target?.getAttribute("data-fairy-scrollbar-arrow");
  const press = livePlayPresses.get(origin);
  if (kind === "play-press") {
    if (press?.key === key && (press.suppressClick || target && (press.target === target ||
        template && press.template === template || arrow && press.arrow === arrow))) {
      clearTimeout(press.timeout);
      press.timeout = setTimeout(() => releaseLivePlayPress(origin, true), 3000);
      return;
    }
    releaseLivePlayPress(origin, true);
    if (!target) return;
    const pointerId = nextLivePointer++;
    const timeout = setTimeout(() => releaseLivePlayPress(origin, true), 3000);
    livePlayPresses.set(origin, { key, target, template, arrow, pointerId, timeout, combo: target.hasAttribute("data-fairy-combo-trigger") });
    target.dispatchEvent(new PointerEvent("pointerdown", {
      pointerId, pointerType: "mouse", button: 0, buttons: 1, isPrimary: true, bubbles: true, cancelable: true,
    }));
    return;
  }
  const shiftKey = action.value?.shiftKey === true;
  const ctrlKey = action.value?.ctrlKey === true;
  const metaKey = action.value?.metaKey === true;
  const doubleClick = kind === "play-release" && action.value?.doubleClick === true;
  if (kind === "play-release") {
    if (press && press.key !== key) return;
    const click = (action.value === "click" || doubleClick || shiftKey || ctrlKey || metaKey) &&
      (!press || !press.suppressClick && press.template === template && press.arrow === arrow);
    releaseLivePlayPress(origin, !click);
    if (!click) return;
    // Unpressing can replace a nested control as the parent restores its artwork.
    if (target && !target.isConnected) {
      target = livePlayTarget(key);
      if (!target || target.getAttribute("data-fairy-button-template") !== template ||
          target.getAttribute("data-fairy-scrollbar-arrow") !== arrow) return;
    }
  }
  const detail = doubleClick && target?.hasAttribute("data-fairy-tree-double-click") ? 2
    : kind === "play-release" && (press?.combo || arrow) ? 1 : 0;
  target?.dispatchEvent(new MouseEvent("click", { button: 0, bubbles: true, cancelable: true, detail, shiftKey, ctrlKey, metaKey }));
}

function deliverLiveInteraction() {
  interactionFrame = interactionTimer = 0;
  // A network packet may carry several successive wheel steps or drag samples.
  // Keep their order and timing for inertia without adding a frame of latency per step.
  const deadline = performance.now() + 4;
  for (let count = 0; count < 8 && receivedInteractions.length; count++) {
    const { action, session, until } = receivedInteractions[0];
    const now = performance.now();
    const scrolling = action.kind === "play-scroll" || action.kind === "play-scroll-drag";
    if (count && (now >= deadline || !scrolling)) break;
    if (until < now || !editable() || action.path !== current?.path ||
        action.revision !== current?.revision || canvasLiveView.followedCanvas()) {
      receivedInteractions.shift();
      continue;
    }
    if (busy || opening || drag || numberEdit || numberCommit || document.querySelector("dialog[open]")) break;
    // The committed panes remain interactive while their page indicators are rebuilt.
    // All other renders keep the normal input barrier.
    if (previewRendering && !(scrolling && session && session === playSession && session.scrollRenderId !== undefined &&
        session.scrollRenderId === renderId && hasPublishedPlay())) break;
    receivedInteractions.shift();
    if (["play", "play-press", "play-release", "play-scroll", "play-scroll-drag", "play-slider", "play-input"].includes(action.kind)) {
      if (session && session === playSession) applyLivePlay(action);
    } else if (action.kind === "select-node" && isCanvasEdit()) {
      if ($("scene").querySelector(`[data-fairy-key="${CSS.escape(action.key)}"]`)) selectCanvasNode(action.key);
    } else livePanels.apply(action, { canEdit: action.role === "editor" });
  }
  if (receivedInteractions.length) scheduleLiveInteraction();
}

function rescheduleHiddenLiveWork() {
  if (!document.hidden) return;
  if (pendingLiveFrame) {
    cancelAnimationFrame(pendingLiveFrame);
    pendingLiveFrame = 0;
    queueLiveCanvas();
  }
  if (interactionFrame) {
    cancelAnimationFrame(interactionFrame);
    interactionFrame = 0;
    scheduleLiveInteraction();
  }
}
document.addEventListener("visibilitychange", rescheduleHiddenLiveWork);

function clipLivePreview(svg) {
  // The SVG's CSS viewport can be larger than the logical FairyGUI frame.
  const { x, y, width, height } = svg.viewBox.baseVal;
  const ns = svg.namespaceURI;
  const clip = document.createElementNS(ns, "clipPath");
  clip.id = "fairy-live-clip-" + browserUUID();
  const bounds = document.createElementNS(ns, "rect");
  for (const [attribute, value] of Object.entries({ x, y, width, height })) bounds.setAttribute(attribute, value);
  clip.append(bounds);
  const group = document.createElementNS(ns, "g");
  group.setAttribute("clip-path", `url(#${clip.id})`);
  group.dataset.fairyLiveFrame = "";
  group.append(...[...svg.children].filter((child) => child.localName !== "defs"));
  svg.querySelector(":scope > defs").append(clip);
  svg.append(group);
}

async function renderLiveCanvas(mount, view, onSharedInput, assetsFrom, prepareArtwork) {
  const project = workspace?.id;
  if (!project) return false;
  const { path, revision, scene } = view;
  const catalogKey = project + ":" + revision;
  let sourceCatalog = catalog;
  if (catalog?.workspaceId !== project || catalog.revision !== revision) {
    if (!liveCatalogs.has(catalogKey)) {
      if (liveCatalogs.size >= 6) liveCatalogs.delete(liveCatalogs.keys().next().value);
      const reading = json(apiPath("/catalog", { rev: revision })).then((result) => {
        if (liveCatalogs.get(catalogKey) === reading) liveCatalogs.set(catalogKey, result);
        return result;
      }).catch((error) => {
        if (liveCatalogs.get(catalogKey) === reading) liveCatalogs.delete(catalogKey);
        throw error;
      });
      liveCatalogs.set(catalogKey, reading);
    }
    sourceCatalog = await liveCatalogs.get(catalogKey);
  }
  if (workspace?.id !== project || !mount.isConnected) return false;
  const { pages, hiddenIds, objectVisibility, interactions, playing, groupScope: scope, templateDrafts,
    visibilityByScope: scopedVisibility, ...options } = scene.options;
  const templates = new Map(templateDrafts?.map(([path, hash, root]) => [path, { hash, root }]));
  const result = await renderPreview({
    mount, assetsFrom, catalog: sourceCatalog, component: { path, revision, root: scene.root },
    ...previewAssets(sourceCatalog, revision), loadComponent: async (file) => {
      if (workspace?.id !== project || !mount.isConnected) return;
      const component = await loadComponent(file, revision);
      const draft = templates.get(file);
      return draft && draft.hash === component.hash ? { ...component, root: draft.root } : component;
    }, selection: new Set(scene.selection),
    onSelect: scene.editing ? () => {} : undefined,
    options: {
      ...options, pages: new Map(pages), hiddenIds: new Set(hiddenIds), objectVisibility: new Map(objectVisibility),
      visibilityByScope: scopedVisibility && new Map(scopedVisibility.map(([key, items]) => [key, new Map(items)])),
      interactions: new Map(interactions), onInteraction: playing ? () => {} : undefined, onSharedInput, prepareArtwork,
      movieAge: (at) => canvasPresence.movieAge(at, view.movieClock),
    },
  });
  if (result.committed) {
    mount.toggleAttribute("data-object-selection", Boolean(scene.selection.length));
    if (scene.editing) {
      const views = new Map(objectVisibility);
      paintCanvasLocks(mount, (id) => views.get(id)?.locked === true);
      if (scope) paintCanvasGroups(mount, buildCanvasGroups(scene.root, scope));
    } else clipLivePreview(mount.firstElementChild);
  }
  return result.committed;
}

function paintLiveGesture(mount, gesture) {
  let state = liveLayerMoves.get(mount);
  const resize = Boolean(gesture?.resize);
  if (state && (!gesture || resize !== state.resize || gesture.keys.length !== state.keys.length ||
      gesture.keys.some((key, index) => key !== state.keys[index]))) {
    for (const [group, transform] of state.transforms) group.setAttribute("transform", transform);
    state.outline?.remove();
    liveLayerMoves.delete(mount);
    state = undefined;
  }
  if (!gesture) return;
  if (!state) {
    state = { keys: gesture.keys, resize, transforms: new Map(), outline: undefined };
    for (const key of gesture.keys) {
      const group = mount.querySelector(`[data-fairy-key="${CSS.escape(key)}"]`);
      if (!group) continue;
      if (resize) {
        state.outline = document.createElementNS(group.namespaceURI, "rect");
        state.outline.setAttribute("class", "fairy-alignment-guides");
        state.outline.setAttribute("vector-effect", "non-scaling-stroke");
        group.append(state.outline);
        break;
      }
      state.transforms.set(group, group.getAttribute("transform") || "");
    }
    liveLayerMoves.set(mount, state);
  }
  if (state.outline) {
    const [width, height] = gesture.resize.extent;
    const [x, y] = gesture.resize.origin;
    for (const [attr, value] of Object.entries({ width, height, x, y })) state.outline.setAttribute(attr, value);
  } else if (!resize) {
    const prefix = `translate(${gesture.offset.join(" ")}) `;
    for (const [group, transform] of state.transforms) group.setAttribute("transform", prefix + transform);
  }
}

function restoreCanvasOrigin(origin, measuredFrame) {
  if (!origin) return;
  const art = $("scene").querySelector(":scope > svg");
  if (!art) return;
  const viewport = $("canvas-viewport");
  const { left, top } = measuredFrame ?? art.getBoundingClientRect();
  const dx = left - origin[0], dy = top - origin[1];
  if (!dx && !dy) return;
  if (dx) viewport.scrollLeft += dx;
  if (dy) viewport.scrollTop += dy;
  const frame = art.getBoundingClientRect();
  const offset = [origin[0] - frame.left, origin[1] - frame.top];
  if (offset.some(Boolean)) {
    // Scroll positions can be clamped or rounded. Preserve the fractional remainder in the pan.
    canvasPan.restoreOffset(canvasPan.offset().map((value, axis) => value + offset[axis]));
    canvasNotes.position();
    canvasPresence.position();
  }
}

function preserveCanvasZoom() {
  const frame = $("scene").querySelector(":scope > svg")?.getBoundingClientRect();
  if (!frame?.width || !frame.height) return;
  previewFit = false;
  return [frame.left + frame.width / 2, frame.top + frame.height / 2];
}

function reuseDevicePreview() {
  const layout = lastLivePaint?.layout;
  const device = $("device").value;
  if (!device || !layout?.device || lastLivePaint.owner !== current || !previewResult?.committed ||
      previewRendering || drag || opening || busy || numberEdit || numberCommit || safeArea.mode === "manual" ||
      layout.orientation !== (safeArea.orientation || undefined) || (layout.safeArea === false) !== (safeArea.mode === "off")) return false;
  if (!equivalentPreviewDevice(lastLivePaint.sourceRoot, catalog, { ...layout, device }, layout.device)) return false;
  layout.device = device;
  queueLiveCanvas();
  return true;
}

function updateSafeAreaMeasure(result) {
  const measure = $("safe-area-measure");
  if (!measure) return;
  const safe = result.safeAreaPixels;
  const label = safeArea.mode === "off" ? t(" px güvenli alan kılavuzu", " px safe area guide") : t(" px güvenli alan", " px safe area");
  const text = safe ? [safe.width, safe.height].map(Math.round).join(" × ") + label : t("Tam çerçeve", "Full frame");
  if (measure.textContent !== text) measure.textContent = text;
}

function updateCanvasSafeAreaGuide() {
  if (!lastLivePaint || lastLivePaint.owner !== current ||
      !refreshPreviewSafeArea($("scene"), safeArea.show)) return false;
  lastLivePaint.layout.showSafeArea = safeArea.show;
  queueLiveCanvas();
  return true;
}

function refreshSafeAreaPreview(viewCenter) {
  if (previewRendering || !previewResult?.committed || !updateCanvasSafeAreaGuide()) return false;
  updateSafeAreaMeasure(previewResult);
  applyZoom();
  if (viewCenter) {
    const frame = $("scene").firstElementChild.getBoundingClientRect();
    restoreCanvasOrigin([viewCenter[0] - frame.width / 2, viewCenter[1] - frame.height / 2], frame);
  }
  return true;
}

async function drawPreview({ motionFrame = false, scrollPage = false, numberFrame: numbersOnly = false, resizing, paintedResize, viewOrigin, viewCenter } = {}) {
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
  const owner = current;
  const editing = isCanvasEdit();
  const playing = playSession;
  const lastPaint = lastLivePaint?.owner === owner ? lastLivePaint : undefined;
  const numberPreview = editing && !playing && numberEdit?.owner === owner && numberEdit.operations.length;
  // Motion frames change runtime state. Structural edits request a normal draw.
  const motionRoot = motionFrame && playing && lastPaint?.playToken === playing.token ? lastPaint?.sourceRoot : undefined;
  const root = motionRoot ?? matrixPreviewRoot(
    resizing?.root ?? (hasDraft() || numberPreview ? effectiveRoot(editing) : owner.root), matrixInstance);
  const steps = controllerChangeOwner === current ? controllerChanges.slice() : [];
  if (motionRoot && !timeline && !steps.length && !playing.events.length && !previewRendering &&
      advancePreviewPositions($("scene"), motionRoot, playing.token)) {
    canvasNotes.position();
    queueLiveMotion();
    queuePlaybackFrame();
    return true;
  }
  const iteration = ++renderId;
  if (scrollPage && playing) playing.scrollRenderId = iteration;
  const component = { ...owner, root };
  let publishedRoot = lastPaint?.sourceRoot === root ? lastPaint.root : undefined;
  const reuseResize = paintedResize && paintedResize === previewResult && !previewRendering && !playing && !steps.length &&
    lastPaint && (publishedRoot === lastPaint.root ||
      JSON.stringify(lastPaint.root) === JSON.stringify(publishedRoot ??= snapshotLiveXml(root)));
  const batch = playing?.events.slice();
  if (!motionFrame && stripMode === "transition") refreshTimeline(component.root);
  const layout = canvasLayoutOptions(component, editing);
  const fit = previewFit && !viewOrigin && !motionFrame && !numbersOnly && !resizing;
  const viewport = $("canvas-viewport");
  const viewportSize = fit && [viewport.clientWidth, viewport.clientHeight];
  const changedPages = lastLivePaint?.owner === owner && lastLivePaint.layout.pages !== layout.pages;
  previewRendering = true;
  if (!motionFrame && !numbersOnly && !resizing) previewResult = undefined;
  let committed = false;
  let reuseFit;
  const sharedDrafts = workspace?.teamVisible === false ? null : new Map();
  try {
    const result = reuseResize ? paintedResize : await renderPreview({
      mount: $("scene"), component, catalog, selection: selectedKeys, ...previewAssets(catalog, owner.revision),
      loadComponent: previewComponentLoader(component.revision, sharedDrafts),
      onSelect: editing ? selectCanvasNode : undefined,
      onOpen: editing ? openCanvasReference : undefined,
      options: {
        ...layout,
        approveLayout: resizing?.approveLayout,
        prepareArtwork(art, { size, editorOverflow = [0, 0, 0, 0] }) {
          const scale = (viewportSize && previewFit ? fittedCanvasZoom(size, viewportSize, editing) : undefined) ?? zoom;
          scaleArtwork(art, size[0] * scale, size[1] * scale, scale);
          const previous = centeredCanvas;
          if (viewportSize && previewFit && previous?.owner === owner && previous.editing === editing &&
              previous.zoom === zoom && previous.zoom === scale && previous.viewport.every((value, index) => value === viewportSize[index]) &&
              previous.scroll[0] === viewport.scrollLeft && previous.scroll[1] === viewport.scrollTop &&
              previous.dimensions.every((value, index) => value === size[index]) &&
              previous.overflow.every((value, index) => value === editorOverflow[index])) {
            reuseFit = previous;
          }
        },
        onObservationChange: queueLiveCanvas,
        onScrollChange: playing ? () => queueLiveScroll() : undefined,
        onDiagnosticsChange: (items) => { if (diagnostics === items) updateWarnings(); },
        controllerSteps: steps,
        playSession: playing?.token,
        playControllerView: playing?.controllerView,
        motionEvents: batch,
        onSound: playing && ((sound) => previewSound(playing, sound)),
        onControllerState: playing && (() => { if (iteration === renderId && playing === playSession) renderStates(); }),
        onInteraction: !playing ? undefined : ({ key, value, controller, page, button, scope, refresh, motion, sensitive }, source) => {
          if (playing !== playSession || current?.path !== component.path || current?.revision !== component.revision) return;
          if (motion) playing.events.push(motion);
          if (key !== undefined) {
            previewInteractions.set(key, value);
            if (sensitive) privatePlayFields.add(key); else privatePlayFields.delete(key);
            if (source !== "scroll") queueLiveCanvas();
          }
          if (controller !== undefined && page !== undefined) selectControllerPage(controller, page, button, scope);
          if (source === "scroll") {
            // Apply every page action in order, then paint once for the whole input packet.
            const requestedAt = renderId;
            if (playing.queuedScrollPage === requestedAt) return;
            playing.queuedScrollPage = requestedAt;
            queueMicrotask(() => {
              if (playing.queuedScrollPage !== requestedAt) return;
              playing.queuedScrollPage = undefined;
              if (playing === playSession && current === owner && renderId === requestedAt) void drawPreview({ scrollPage: true });
            });
          } else if (refresh !== false && !motion) drawPreview();
          else if (motion) queuePlaybackFrame();
        },
      },
    });
    if (iteration !== renderId || !result?.committed) return;
    committed = true;
    if (layout.showSafeArea !== safeArea.show) {
      layout.showSafeArea = safeArea.show;
      refreshPreviewSafeArea($("scene"), safeArea.show);
    }
    const loaderResources = new Map(result.elements?.filter(({ tag }) => tag === "loader")
      .map(({ key, id, resourcePath, resourceId }) => [key, { id, path: resourcePath, resourceId }]));
    const templateDrafts = reuseResize ? lastPaint.templateDrafts : sharedDrafts?.size ?
      [...sharedDrafts.values()].sort(([left], [right]) => left.localeCompare(right)) : undefined;
    lastLivePaint = { owner, layout, sourceRoot: root, root: publishedRoot ?? snapshotLiveXml(root), editing, playing: Boolean(playing),
      playToken: playing?.token, loaderResources, templateDrafts };
    if (steps.length) controllerChanges.splice(0, steps.length);
    if (playing === playSession && batch?.length) playing.events.splice(0, batch.length);
    previewResult = result;
    dimensions = result.size || result.sourceSize || [0, 0];
    editorOverflow = result.editorOverflow ?? [0, 0, 0, 0];
    const sizeText = dimensions.every(Boolean) ? dimensions.map((value) => value.toLocaleString(locale, { maximumFractionDigits: 1, useGrouping: false })).join(" × ") : "";
    if ($("canvas-size").textContent !== sizeText) $("canvas-size").textContent = sizeText;
    const art = $("scene").querySelector(":scope > svg");
    if (art) {
      art.id = "atolye-active-canvas";
      const minimap = $("hierarchy-preview-art");
      const viewBox = art.getAttribute("viewBox");
      if (minimap.getAttribute("viewBox") !== viewBox) minimap.setAttribute("viewBox", viewBox);
      if ($("hierarchy-preview-size").textContent !== sizeText) $("hierarchy-preview-size").textContent = sizeText;
      if ($("hierarchy-preview").hidden) $("hierarchy-preview").hidden = false;
    }
    if (resizing) {
      paintGroupScope();
      paintResizePreview(resizing.state, result, resizing.input);
      queueLiveCanvas();
      return true;
    }
    if (editing && groupScope && changedPages) {
      const groups = buildCanvasGroups(component.root, groupScope);
      const attached = new Set(result.elements.filter(({ attached }) => attached).map(({ key }) => key));
      const previous = groupScope;
      for (let node = groups.group; node; node = groups.ownerOf(node.key)) {
        if (!attached.has(node.key)) groupScope = groups.ownerOf(node.key)?.attrs.id;
      }
      if (previous !== groupScope) selectNode("0");
    }
    // Play motion has no selectable layers. A selection repaint would also queue
    // a full publication before the live motion sampler below can run.
    if (!motionRoot || editing) {
      updateCanvasTools();
      paintSelection();
    }
    paintObjectViews();
    renderStates(component.root);
    syncInstanceControllerFields();
    diagnostics = result.diagnostics || [];
    $("canvas-message").hidden = true;
    if (!drag?.moved) shareGesture(null);
    if (motionRoot && !timeline && !steps.length && !batch?.length) queueLiveMotion();
    else queueLiveCanvas();
    if (motionFrame) {
      applyZoom();
      return true;
    }
    if (numbersOnly) {
      updateInspectorDetails();
      applyZoom();
      return true;
    }
    updateSafeAreaMeasure(result);
    if (stripMode === "transition") refreshTimeline(component.root);
    updateInspectorDetails();
    if (previewFit && !viewOrigin) fitCanvas(reuseFit); else applyZoom();
    if (!previewFit && viewCenter && art) {
      const frame = art.getBoundingClientRect();
      restoreCanvasOrigin([viewCenter[0] - frame.width / 2, viewCenter[1] - frame.height / 2], frame);
    } else restoreCanvasOrigin(viewOrigin);
    updateWarnings();
    return true;
  } catch (error) {
    if (iteration !== renderId) return;
    $("canvas-message").textContent = t("Önizleme açılamadı. ", "Could not open the preview. ") + error.message;
    $("canvas-message").hidden = false;
  } finally {
    if (iteration === renderId) {
      previewRendering = false;
      queueControllerPreview();
      if (numberPreviewPending) queueNumberPreview();
      if (committed) queuePlaybackFrame();
    }
  }
}

function updateWarnings() {
  const total = diagnostics.length + (catalog?.warnings?.length || 0);
  const count = $("warning-count");
  if (count.hidden !== !total) count.hidden = !total;
  if (count.textContent !== String(total)) count.textContent = total;
  if (validation) renderInspector();
}

function updateDeviceArrows() {
  const disabled = $("device").options.length < 2;
  $("device-prev").disabled = disabled;
  $("device-next").disabled = disabled;
}

async function stepDevice(step) {
  if (canvasNudge && !(await waitForCanvasNudge())) return;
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

const libraryOrder = new Intl.Collator("tr").compare;
const libraryResourceInfo = new WeakMap();
let libraryRendering;

function libraryInfo(resource) {
  let info = libraryResourceInfo.get(resource);
  if (!info) {
    info = { search: (resource.name + " " + resource.path + " " + (resource.extension || "")).toLocaleLowerCase("tr"),
      path: resource.path.split("/") };
    libraryResourceInfo.set(resource, info);
  }
  return info;
}

function renderLibrary(selectionOnly) {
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
  const docked = Boolean($("packages-panel").closest(".list-items-library"));
  const revision = catalog.revision ?? historicalRevision ?? workspace.revision;
  const filters = JSON.stringify([libraryPane, query, pkg, branch, kind, tree]);
  const previous = libraryRendering?.catalog === catalog && libraryRendering.storageKey === storageKey &&
    libraryRendering.revision === revision && libraryRendering.docked === docked ? libraryRendering : undefined;
  const selectedPath = current?.path;
  const sameView = selectionOnly === true && previous?.filters === filters;
  let reveal = false;
  if (tree && current?.path && revealedLibraryPath !== current.path) {
    revealedLibraryPath = current.path;
    const folders = current.path.split("/").slice(1, -1);
    for (let i = 1; i <= folders.length; i++) {
      const key = folders.slice(0, i).join("/");
      reveal ||= !expandedLibrary.has(key);
      expandedLibrary.add(key);
    }
    // Search and package filters can open folders without persisting their state.
    const selected = sameView && previous.rows.get(selectedPath);
    if (selected) reveal = selected.some(({ row }) => row.closest("details:not([open])"));
  }
  if (sameView && !reveal) {
    if (previous.selectedPath !== selectedPath) {
      const oldPath = previous.selectedPath;
      previous.selectedPath = selectedPath;
      for (const path of [oldPath, selectedPath]) {
        for (const record of previous.rows.get(path) || []) paintLibraryRow(record, previous);
      }
    }
    return;
  }
  const matching = catalog.resources.filter((item) => (libraryPane !== "favorites" || favorites.has(item.path)) &&
    (kind === "all" || item.kind === kind) && (!item.branch || item.branch === branch) && (!pkg || item.packageName === pkg) &&
    (!query || libraryInfo(item).search.includes(query)));
  const view = { catalog, storageKey, revision, filters, docked, selectedPath, rows: new Map(), previous: previous?.rows };
  const fragment = document.createDocumentFragment();
  const grouped = Map.groupBy(matching, (item) => item.packageName);
  for (const [packageName, resources] of grouped) {
    if (tree) fragment.append(libraryFolder(view, packageName, packageName, resources, 2, query, true, pkg === packageName));
    else {
      fragment.append(element("div", "package-group", packageName));
      for (const resource of resources) fragment.append(libraryRow(resource, view));
    }
  }
  if (!matching.length) fragment.append(element("p", "empty-note", libraryPane === "favorites" && !favorites.size
    ? t("Yıldızladığın kaynaklar burada görünür.", "Starred resources appear here.")
    : t("Aramaya uyan kaynak bulunamadı.", "No resources match your search.")));
  $("component-list").replaceChildren(fragment);
  view.previous = undefined;
  libraryRendering = view;
  $("library-count").textContent = String(matching.length);
}

function libraryFolder(view, name, key, resources, depth, search, isPackage = false, filtered = false) {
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
      const parts = libraryInfo(resource).path;
      if (parts.length <= depth + 1) entries.push(resource);
      else {
        const folder = parts[depth];
        if (!folders.has(folder)) folders.set(folder, []);
        folders.get(folder).push(resource);
      }
    }
    for (const folder of [...folders.keys()].sort(libraryOrder)) {
      items.append(libraryFolder(view, folder, key + "/" + folder, folders.get(folder), depth + 1, search));
    }
    for (const resource of entries.sort((a, b) => libraryOrder(a.name, b.name))) items.append(libraryRow(resource, view));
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

function paintLibraryRow({ resource, row, item, paintStar }, view) {
  row.classList.toggle("selected", view.selectedPath === resource.path);
  if (view.docked) {
    const enabled = resource.kind === "component" && resource.path !== view.selectedPath;
    item.disabled = !enabled;
    if (enabled) {
      item.draggable = true;
      item.dataset.listItemResourceSource = resource.path;
    } else {
      item.removeAttribute("draggable");
      delete item.dataset.listItemResourceSource;
    }
  }
  paintStar();
}

function libraryRow(resource, view) {
  // Multiple resource entries may refer to the same file. Reuse by identity,
  // but update selection by path, including rows populated on folder expansion.
  const record = view.previous?.get(resource.path)?.find(entry => entry.resource === resource)
    ?? createLibraryRow(resource, view);
  const rows = view.rows.get(resource.path);
  if (rows) rows.push(record); else view.rows.set(resource.path, [record]);
  paintLibraryRow(record, view);
  return record.row;
}

function createLibraryRow(resource, view) {
  const row = element("div", "tree-row");
  const item = element("button", "row-main");
  const type = resource.extension || types[resource.kind] || ({ font: "Font", sound: "Sound" })[resource.kind] || resource.kind;
  const { revision } = view;
  item.type = "button";
  const name = resource.kind === "component" ? resource.name.replace(/\.xml$/i, "") : resource.name;
  const mark = resource.kind === "image" ? imageThumbnail(resource, revision) : icon(typeIcons[type] || "file");
  item.append(mark, element("span", "row-name", name), element("span", "row-detail", resource.branch || displayType(type)));
  item.title = resource.path;
  item.dataset.fairyType = type;
  if (!view.docked) item.addEventListener("click", async () => {
    if (resource.kind === "image") return openImageSource(resource, revision);
    if (resource.kind === "spine" || resource.kind === "dragonbones") return openSkeletonSource(resource, revision);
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
    if (star.getAttribute("aria-pressed") === String(marked)) return;
    const label = marked ? t("Favorilerden çıkar", "Remove from favorites") : t("Favorilere ekle", "Add to favorites");
    star.setAttribute("aria-pressed", marked);
    star.setAttribute("aria-label", label + " · " + name);
    star.title = label;
  }
  row.append(item, star);
  return { resource, row, item, paintStar };
}

async function acceptResourceEdit(id, result, savedNotice, draftNotice) {
  if (workspace?.id !== id || result.applied === false) return;
  if (result.baseRevision && result.files?.length && result.files.every((file) => file.beforeHash)) {
    undo.push({
      before: result.baseRevision, after: result.revision,
      files: result.files.map((file) => ({ path: file.path, beforeHash: file.beforeHash, afterHash: file.hash })),
    });
    redo = [];
  }
  if (current && hasDraft() && (await loadComponent(current.path, result.revision)).hash !== current.hash) {
    status(draftNotice);
    updateActions();
    return;
  }
  await refreshCatalog(result.revision);
  if (current) await openComponent(current.path, { preserve: true, internal: true });
  status(savedNotice);
}

async function openImageSource(resource, revision = current?.revision ?? historicalRevision ?? workspace?.revision) {
  if (!workspace || busy) return;
  try {
    const { openImageResource } = await import("./fairy-image-resource.mjs");
    const id = workspace.id;
    await openImageResource({
      resource, assetUrl, workspaceId: id, revision,
      readOnly: !editable() || !isCanvasEdit(), request: api,
      onSaved: (result) => acceptResourceEdit(id, result,
        t(`Görsel R${result.revision} revizyonunda kaydedildi.`, `Image saved in revision R${result.revision}.`),
        t(`Görsel R${result.revision} revizyonunda kaydedildi. Açık bileşenin taslağı korunuyor.`,
          `Image saved in revision R${result.revision}. The open component’s draft is preserved.`)),
    });
  } catch (error) { status(error.message, true); }
}

async function openSkeletonSource(resource, revision = current?.revision ?? historicalRevision ?? workspace?.revision) {
  if (!workspace || busy) return;
  const id = workspace.id;
  const [assets, name] = resource.path.split("/", 2);
  const path = `${assets}/${name}/${assets === "assets" ? "package.xml" : "package_branch.xml"}`;
  try {
    const registry = await json(apiPath("/component", { path, rev: revision }));
    if (workspace?.id !== id) return;
    const matches = child(registry.root, "resources")?.children.filter((node) => node.tag === resource.kind && node.attrs.id === resource.id);
    if (matches?.length !== 1) throw new Error(t("İskeletin paket kaydı bulunamadı.", "The skeleton is not in the package registry."));
    const [node] = matches;
    const canEdit = editable() && isCanvasEdit();
    const { attrs } = node;
    const anchor = (attrs.anchor ?? "0,0").split(",");
    const stored = [attrs.width, attrs.height, anchor[0], anchor[1]].map((value) => Number(value) || 0);
    const shown = stored.map((value) => Math.max(0, Math.min(2147483647, Math.trunc(value))));
    const shaders = [["", t("Varsayılan", "Default")], ["FairyGUI/Image", "FairyGUI/Image"]];
    const shader = options(sourceChoices(shaders, attrs.shader ?? ""), attrs.shader ?? "");
    shader.disabled = !canEdit;
    const inputs = [];
    const pair = (label, axes) => {
      const body = element("div", "tuple-fields");
      for (const axis of axes) {
        const slot = element("div", "tuple-input");
        const input = element("input", "field-input");
        const caption = element("label", "tuple-caption", axis);
        input.type = "number";
        input.step = "1";
        input.min = "0";
        input.max = "2147483647";
        input.value = String(shown[inputs.length]);
        input.disabled = !canEdit;
        input.id = "fairy-field-" + ++fieldSequence;
        caption.htmlFor = input.id;
        inputs.push(input);
        slot.append(caption, input);
        body.append(slot);
      }
      return field(label, body, null, inputs.at(-2));
    };
    const size = pair(fieldLabels.size, [t("Genişlik", "Width"), t("Yükseklik", "Height")]);
    const origin = pair(t("Ankraj", "Anchor"), ["X", "Y"]);
    const authoredPma = attrs.pma === undefined || groupFlag(attrs.pma);
    let premultiplied = authoredPma;
    const alpha = element("div", "inspector-checks");
    alpha.append(inspectorCheckbox(t("Önceden çarpılmış alfa", "Premultiplied Alpha"), authoredPma, canEdit,
      (next) => { premultiplied = next; }));
    const message = element("div", "warning-row");
    message.setAttribute("role", "status");
    let resetting = false;
    let resetGeometry = false;
    const reset = button(t("Sıfırla", "Reset"), async () => {
      resetting = reset.disabled = save.disabled = true;
      message.textContent = "";
      try {
        const source = await readSkeletonSourceFile(resource, registry.revision);
        const defaults = skeletonSourceDimensions(resource, source);
        if (workspace?.id !== id || !size.isConnected) return;
        for (const [index, input] of inputs.entries()) {
          input.value = String(Math.max(0, Math.min(2147483647, defaults[index])));
        }
        resetGeometry = true;
      } catch (error) { message.textContent = error.message; }
      finally { resetting = reset.disabled = save.disabled = false; }
    }, "undo", "quiet");
    reset.disabled = !canEdit || !skeletonSourceFormat(resource);
    const save = button(t("Kaydet", "Save"), async () => {
      if (resetting || busy || !editable() || !isCanvasEdit() || workspace?.id !== id) return;
      const invalid = inputs.find((input) => !input.validity.valid || input.value === "");
      if (invalid) { invalid.focus(); message.textContent = t("Boyut ve ankraj için tam sayılar girin.", "Enter whole numbers for size and anchor."); return; }
      const value = inputs.map((input, index) => !resetGeometry && Number(input.value) === shown[index] ? stored[index] : Number(input.value));
      const operations = [];
      const set = (attribute, next) => operations.push({ type: "set", key: node.key, attribute, value: next });
      if (value[0] !== stored[0]) set("width", String(value[0]));
      if (value[1] !== stored[1]) set("height", String(value[1]));
      if (value[2] !== stored[2] || value[3] !== stored[3]) set("anchor", value.slice(2).join(","));
      if (shader.value !== (attrs.shader ?? "")) set("shader", shader.value || null);
      if (premultiplied !== authoredPma) set("pma", premultiplied ? null : "false");
      if (!operations.length) { $("dialog").close(); return; }
      setBusy(true);
      save.disabled = true;
      try {
        const result = await json(apiPath("/edits"), { baseRevision: registry.revision, mutationId: browserUUID(),
          message: (t("İskelet kaynağı · ", "Skeleton resource · ") + resource.name).slice(0, 300),
          files: [{ path, hash: registry.hash, operations }] });
        if (size.isConnected) $("dialog").close();
        await acceptResourceEdit(id, { ...result, baseRevision: result.revision - 1,
          files: result.files.map((file) => ({ ...file, beforeHash: registry.hash })) },
          t(`İskelet kaynağı R${result.revision} revizyonunda kaydedildi.`, `Skeleton resource saved in revision R${result.revision}.`),
          t(`İskelet kaynağı R${result.revision} revizyonunda kaydedildi. Açık bileşenin taslağı korunuyor.`,
            `Skeleton resource saved in revision R${result.revision}. The open component’s draft is preserved.`));
      } catch (error) { if (size.isConnected) message.textContent = error.message; else status(error.message, true); }
      finally { setBusy(false); save.disabled = false; }
    }, "check", "primary");
    save.disabled = !canEdit;
    const actions = element("div", "dialog-actions");
    actions.append(save, reset, button(t("Kapat", "Close"), () => $("dialog").close(), null, "quiet"));
    dialog(resource.name, [field(t("Gölgelendirici", "Shader"), shader), size, origin, alpha, message, actions]);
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
  const disabled = busy || opening;
  for (const tab of $("component-tabs").children) {
    const path = tab.dataset.path;
    const active = current?.path === path;
    const dirty = active ? hasDraft() : tabHasDraft(openComponents.get(path));
    const select = tab.firstElementChild;
    tab.toggleAttribute("data-active", active);
    const page = active ? "page" : null;
    if (select.getAttribute("aria-current") !== page) {
      if (page) select.setAttribute("aria-current", page);
      else select.removeAttribute("aria-current");
    }
    const label = select.dataset.label + (dirty ? " · " + unsavedChanges : "");
    if (select.getAttribute("aria-label") !== label) select.setAttribute("aria-label", label);
    const title = dirty ? path + "\n" + unsavedChanges : path;
    if (select.title !== title) select.title = title;
    select.lastElementChild.toggleAttribute("hidden", !dirty);
    select.toggleAttribute("disabled", disabled);
    tab.lastElementChild.toggleAttribute("disabled", disabled);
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
      publishedCanvas = undefined;
      ++renderId;
      previewResult = undefined;
      clearDraft();
      objectViews = new Map();
      visibilityByScope = undefined;
      matrixInstance = undefined;
      matrixCardView = undefined;
      parentComponents = [];
      diagnostics = [];
      $("preview-strip").hidden = true;
      renderStates();
      for (const id of ["preview-states", "transitions", "safe-area"]) $(id).disabled = true;
      cancelPreviewRender($("scene"));
      $("scene").replaceChildren();
      canvasPresence.refresh();
      $("object-tree").replaceChildren();
      objectViewRows = [];
      $("canvas-size").textContent = "";
      $("canvas-message").textContent = t("Paketlerden bir bileşen seç.", "Select a component from the package library.");
      $("canvas-message").hidden = false;
      status();
      updateBackLink();
      updateWorkspaceLinks();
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
  if (node.tag === "loader" && lastLivePaint?.owner === current) {
    const painted = lastLivePaint.loaderResources?.get(node.key);
    if (painted && painted.id === (node.attrs.id ?? "")) {
      return catalog.resources.find(({ path, id }) => path === painted.path && (painted.resourceId == null || id === painted.resourceId)) ?? null;
    }
  }
  const parent = node.tag === "item" && findNode(root, node.key.slice(0, node.key.lastIndexOf(":")));
  const link = node.attrs.url || node.attrs.defaultItem || child(node, "item")?.attrs.url ||
    (parent?.tag === "list" || isTreeList(parent) ? parent.attrs.defaultItem : "");
  return referencedComponent(node) ?? resourceFromUrl(link);
}

async function openReference(key) {
  if (!current || opening || busy) return;
  const root = effectiveRoot();
  const node = key === matrixInstance?.key ? matrixInstance : findNode(root, key);
  if (!node) return;
  if (node.tag === "group") return enterGroup(key);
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

function paintCanvasLocks(mount, locked) {
  for (const layer of mount.querySelectorAll("[data-fairy-key]")) {
    layer.toggleAttribute("data-fairy-canvas-locked", locked(layer.dataset.fairyObjectId));
  }
}

let objectViewRows = [];

function paintObjectViews() {
  const editing = isCanvasEdit();
  if (editing) paintCanvasLocks($("scene"), objectLocked);
  if (!objectViewRows.length) return;
  const visible = new Map();
  for (const entry of previewResult?.elements ?? []) visible.set(entry.id, entry.visible);
  for (const controls of objectViewRows) {
    const { id, row, sourceVisible } = controls;
    const shown = objectViews.get(id)?.visible ?? visible.get(id) ??
      (sourceVisible && !(editing && editorObjects[id]?.hidden));
    const locked = objectLocked(id);
    if (controls.shown !== shown) {
      controls.shown = shown;
      row.classList.toggle("editor-hidden", !shown);
      controls.visible.setAttribute("aria-pressed", shown);
      controls.visible.title = shown ? t("Tuvalde gizle", "Hide on canvas") : t("Tuvalde göster", "Show on canvas");
      controls.visible.replaceChildren(icon(shown ? "eye" : "hidden"));
    }
    if (controls.isLocked !== locked) {
      controls.isLocked = locked;
      controls.locked.setAttribute("aria-pressed", locked);
      controls.locked.title = locked ? t("Kilidi aç", "Unlock") : t("Kilitle", "Lock");
      controls.locked.replaceChildren(icon(locked ? "lock" : "unlock"));
    }
  }
}

function renderTree(root = current && (hasDraft() ? effectiveRoot(false) : current.root)) {
  if (!current) return;
  const fragment = document.createDocumentFragment();
  const rows = [];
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
  function treeRow(node, children, depth) {
    const type = typeOf(node);
    const typeName = displayType(type);
    const title = titleOf(node);
    const row = element("div", "tree-row" + (selectedKeys.has(node.key) ? " selected" : ""));
    row.style.setProperty("--depth", Math.min(depth, 6));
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
    main.append(icon(typeIcons[type] || "file"), element("span", "row-name", title), element("span", "row-detail", typeName));
    main.title = title + " · " + typeName;
    main.addEventListener("click", (event) => {
      selectHierarchyNode(node.key, event.shiftKey);
      if (transitionsOnly && node.tag === "transition" && node.attrs.name) showStrip("transition", { refresh: true, transitionName: node.attrs.name });
    });
    main.addEventListener("dblclick", (event) => { if (!event.shiftKey) void openReference(node.key); });
    row.append(main);
    const { id, visible } = node.attrs;
    if (id && drawable.has(node)) {
      const controls = { id, row, sourceVisible: !["false", "0"].includes(visible) };
      rows.push(controls);
      row.dataset.objectId = id;
      row.dataset.sourceVisible = controls.sourceVisible;
      for (const [field, label] of [
        ["visible", t("Tuval görünümü", "Canvas visibility")],
        ["locked", t("Hareket kilidi", "Movement lock")],
      ]) {
        const toggle = button(label + " · " + title, (event) => {
          if (opening || !current) return;
          const next = event.currentTarget.getAttribute("aria-pressed") !== "true";
          objectViews.set(id, { ...objectViews.get(id), [field]: next });
          paintObjectViews();
          if (field === "locked") {
            updateCanvasTools();
            if (node.tag === "group" && activeKey === node.key) renderInspector();
            queueLiveCanvas();
          }
          if (field === "visible") void drawPreview();
        }, null, "icon");
        toggle.dataset.objectControl = field;
        toggle.classList.add("object-toggle");
        controls[field] = toggle;
        row.append(toggle);
      }
    }
    return row;
  }
  function visit(node, depth, groupDepth = 0) {
    if (node.tag === "controller") return;
    const children = hierarchy.childrenOf(node);
    if (!query || matches.has(node)) fragment.append(treeRow(node, children, query ? groupDepth : depth));
    if (query || !collapsed.has(node.key)) for (const entry of children) visit(entry, depth + 1, groupDepth + Number(node.tag === "group"));
  }
  if (transitionsOnly) {
    for (const node of root.children.filter(({ tag }) => tag === "transition")) visit(node, 0);
  } else visit(root, 0);
  if (!fragment.childElementCount) fragment.append(element("p", "empty-note", transitionsOnly
    ? t("Bu bileşende geçiş yok.", "This component has no transitions.")
    : t("Aramaya uyan öğe yok.", "No items match your search.")));
  $("object-tree").replaceChildren(fragment);
  objectViewRows = rows;
  paintObjectViews();
}

function canvasGroupRoot() {
  if (current && lastLivePaint?.owner === current) return lastLivePaint.root;
  return current?.root;
}

function selectHierarchyNode(key, extend = false, { reveal = false } = {}) {
  if (!current) return;
  if (!reveal && pickRelationTarget([key])) return;
  const root = hasDraft() ? effectiveRoot() : current.root;
  const findRow = () => $("object-tree").querySelector(`[data-key="${CSS.escape(key)}"]`);
  if (reveal && (objectPane !== "hierarchy" || $("node-search").value.trim() && !findRow())) {
    objectPane = "hierarchy";
    $("node-search").value = "";
    renderTree();
  }
  const scope = buildCanvasGroups(root).ownerOf(key)?.attrs.id;
  const sameScope = scope === groupScope;
  groupScope = scope;
  selectNode(key, extend && sameScope);
  if (reveal) {
    const row = findRow();
    row?.scrollIntoView({ block: "nearest", inline: "nearest" });
    row?.focus({ preventScroll: true });
    $("inspector").scrollTop = 0;
  }
}

function selectCanvasNode(key, extend = false) {
  if (pickRelationTarget([key])) return;
  const root = canvasGroupRoot();
  if (root) selectNode(canvasGroupTarget(buildCanvasGroups(root, groupScope), key)?.key ?? "0", extend);
}

function openCanvasReference(key) {
  const root = canvasGroupRoot();
  if (!root) return;
  const node = canvasGroupTarget(buildCanvasGroups(root, groupScope), key);
  if (node) return openReference(node.tag === "group" ? node.key : key);
}

function enterGroup(key) {
  if (!isCanvasEdit() || canvasLiveView.followedCanvas()) return;
  const root = canvasGroupRoot();
  if (!root) return;
  const { group } = buildCanvasGroups(root, findNode(root, key)?.attrs.id);
  if (group?.key !== key || groupScope === group.attrs.id) return;
  groupScope = group.attrs.id;
  collapsed.delete(key);
  renderTree();
  selectNode("0");
}

function leaveGroup() {
  const root = canvasGroupRoot();
  if (!root || !groupScope || !isCanvasEdit() || busy || opening || canvasLiveView.followedCanvas()) return false;
  const groups = buildCanvasGroups(root, groupScope);
  const group = groups.group;
  groupScope = group && groups.ownerOf(group.key)?.attrs.id;
  selectNode(group && previewResult?.elements.some(({ key, visible }) => key === group.key && visible) ? group.key : "0");
  $("canvas-viewport").focus({ preventScroll: true });
  return true;
}

function paintCanvasGroups(mount, groups) {
  const svg = mount.querySelector(":scope > svg");
  if (!svg) return;
  const scope = groups?.group?.attrs.id;
  let frame = groupScopePaints.get(svg);
  if (!frame) {
    if (!scope) return;
    frame = { layers: [...svg.querySelectorAll("[data-fairy-key]")] };
    groupScopePaints.set(svg, frame);
  }
  if (frame.scope === scope) return;
  frame.scope = scope;
  const order = frame.layers.map((layer) => {
    const key = layer.dataset.fairyKey;
    const depth = scope ? groups.depthOf(key) : 0;
    layer.toggleAttribute("data-fairy-group-dim", Boolean(scope && depth < groups.depth));
    layer.toggleAttribute("data-fairy-group-context", Boolean(scope && groups.pick(key)?.key !== key));
    return { layer, depth };
  });
  order.sort((a, b) => a.depth - b.depth);
  // Move the open scope to the front for editing, without changing source display order.
  frame.layers[0]?.parentElement.append(...order.map(({ layer }) => layer));
}

function paintGroupScope() {
  const root = canvasGroupRoot();
  const groups = root && groupScope && isCanvasEdit() ? buildCanvasGroups(root, groupScope) : undefined;
  paintCanvasGroups($("scene"), groups);
  const back = $("group-scope-back");
  back.hidden = !groups?.group || Boolean(canvasLiveView.followedCanvas());
  back.disabled = busy || opening;
  $("group-scope-name").textContent = groups?.group ? titleOf(groups.group) : "";
}

function selectNode(key, extend = false) {
  const root = current && (inserts.has(key) || /:node-/.test(key) || nodeInsertions().length || controllerEdits().length ||
    removalEdits().length || listItemDrafts().length ? effectiveRoot() : current.root);
  if (!root || !findNode(root, key)) return;
  const previous = selectedKeys;
  const display = (item) => child(root, "displayList")?.children.some((node) => node.key === item);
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
  if (polygonEdit && (activeKey !== polygonEdit.key || selectedKeys.size !== 1)) closePolygonEditor(false);
  if (objectPane === "transitions" && display(key)) {
    objectPane = "hierarchy";
    renderTree();
  }
  const tree = $("object-tree");
  const rowFor = (key) => tree.querySelector(`[data-key="${CSS.escape(key)}"]`);
  if (!$("node-search").value && !rowFor(key)) {
    const { parentKeyOf } = buildObjectHierarchy(root);
    for (let parent = parentKeyOf(key); parent; parent = parentKeyOf(parent)) collapsed.delete(parent);
    renderTree();
  }
  for (const key of new Set([...previous, ...selectedKeys])) {
    const selected = selectedKeys.has(key);
    if (previous.has(key) === selected) continue;
    const item = rowFor(key);
    if (!item) continue;
    if (item.getAttribute("aria-pressed") !== String(selected)) item.setAttribute("aria-pressed", selected);
    item.parentElement.classList.toggle("selected", selected);
  }
  renderInspector();
  paintSelection();
  updateCanvasTools();
}

function paintSelection() {
  const scene = $("scene");
  const svg = scene.firstElementChild;
  let frame = svg && selectionPaints.get(svg);
  if (svg && !frame) {
    // A committed Edit render replaces the SVG. Subsequent selection changes reuse its layers.
    frame = { layers: new Map(Array.from(svg.querySelectorAll("[data-fairy-key]"), (layer) => [layer.dataset.fairyKey, layer])) };
    selectionPaints.set(svg, frame);
  }
  const root = canvasGroupRoot();
  if (frame && (!frame.drawables || frame.root !== root)) {
    frame.root = root;
    frame.drawables = new Set((child(root, "displayList")?.children ?? []).map(({ key }) => key));
  }
  const selectedObjects = new Set();
  for (const selected of frame ? selectedKeys : []) {
    let key = selected;
    while (key.includes(":") && !frame.drawables.has(key)) key = key.slice(0, key.lastIndexOf(":"));
    if (frame.drawables.has(key)) selectedObjects.add(key);
  }
  scene.toggleAttribute("data-object-selection", selectedObjects.size > 0);
  if (frame) {
    const active = [...selectedObjects].at(-1);
    const previous = frame.selected;
    const keys = previous ? new Set([...previous, ...selectedObjects]) : frame.layers.keys();
    for (const key of keys) {
      const selected = selectedObjects.has(key);
      if (previous && selected === previous.has(key) && (key === active) === (key === frame.active)) continue;
      const entry = frame.layers.get(key);
      if (!entry) continue;
      entry.toggleAttribute("data-fairy-selected", selected);
      const tabindex = key === active ? "0" : "-1";
      if (entry.getAttribute("aria-pressed") !== String(selected)) entry.setAttribute("aria-pressed", selected);
      if (entry.getAttribute("tabindex") !== tabindex) entry.setAttribute("tabindex", tabindex);
    }
    frame.selected = selectedObjects;
    frame.active = active;
  }
  paintGroupScope();
  queueLiveCanvas();
}

function field(label, control, reset, focus = control) {
  const node = element("div", "field");
  const caption = element("label", "", label);
  focus.id ||= "fairy-field-" + ++fieldSequence;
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
  let basePreview;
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
      basePreview = previewResult ?? null;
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
        edit.operations = candidate === baseline ? [] : preview?.(candidate, baseline, basePreview) ?? [];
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
      const written = write(value, baseline, basePreview);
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
  attribute, preview, inheritedKey, increment, pivot = false, pivotTemplate, aspectRatio, formatNumber,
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
    input.step = tuple.step ?? "any";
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
    if ((pivot || formatNumber) && values.length && parts.every((part, index) => Number(part) === Number(values[index]))) return values.join(",");
    const encoded = formatNumber ? parts.map(formatNumber) : parts;
    return encoded.includes(undefined) ? invalidNumber : encoded.join(",");
  };
  const write = (next, baseline, basePreview) => {
    const settled = (result) => {
      if (result === false) return false;
      values = next.split(",");
      if (formatNumber) inputs.forEach((input, index) => { input.value = values[index]; });
      delete body.dataset.inheritedSize;
      return result;
    };
    const written = set(next, baseline, basePreview);
    return written?.then ? written.then(settled) : settled(written);
  };
  const normalize = aspectRatio ? (next, axis, baseline) => {
    if (axis !== 0 && axis !== 1) return next;
    const ratio = aspectRatio(typeof baseline === "string" ? baseline.split(",").map(Number) : []);
    if (!ratio) return next;
    const parts = next.split(",");
    const other = 1 - axis;
    const extent = Math.trunc(Number(parts[axis]));
    const coupled = Math.fround(axis === 0 ? extent / ratio : extent * ratio);
    if (!Number.isFinite(coupled)) return next;
    parts[other] = String(roundToEven(coupled));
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

const groupFieldDefaults = {
  advanced: "false", layout: "none", lineGap: "0", colGap: "0", columnGap: "0",
  excludeInvisibles: "false", autoSizeDisabled: "false", mainGridIndex: "-1",
};

function groupPropertyFields(attrs) {
  if (!groupFlag(attrs.advanced)) return [];
  const fields = ["layout"];
  if (attrs.layout === "hz") fields.push("colGap");
  else if (attrs.layout === "vt") fields.push("lineGap");
  else return fields;
  fields.push("excludeInvisibles", "autoSizeDisabled", "mainGridIndex");
  return fields;
}

function knownFieldDefault(node, attribute) {
  const geometry = { rotation: "0", alpha: "1", visible: "true", touchable: "true", grayed: "false", anchor: "false", blend: "normal" };
  if (Object.hasOwn(geometry, attribute)) return geometry[attribute];
  if (node.key === "0" && node.tag === "component") {
    const design = { bgColorEnabled: "false", bgColor: "#ffffff", designImageOffsetX: "0", designImageOffsetY: "0",
      designImageAlpha: "50", designImageLayer: "0", designImageForTest: "false", reversedMask: "false" };
    if (Object.hasOwn(design, attribute)) return design[attribute];
  }
  const text = ["text", "richtext", "inputtext"].includes(node.tag);
  const loader = ["loader", "loader3d", "loader3D"].includes(node.tag);
  const movie = ["movieclip", "jta"].includes(node.tag);
  const image = node.tag === "image" || loader || movie;
  const list = ["list", "tree"].includes(node.tag);
  if (["align", "vAlign"].includes(attribute) && (text || image || list)) return attribute === "align" ? "left" : "top";
  if (attribute === "font" && text) return catalog.settings?.Common?.font || "Arial";
  if (attribute === "fontSize" && text) return String(catalog.settings?.Common?.fontSize ?? 12);
  if (attribute === "color") return text ? catalog.settings?.Common?.textColor || "#000000" : image ? "#ffffff" : undefined;
  if (["strokeColor", "shadowColor"].includes(attribute) && text) return "#000000";
  if (attribute === "strokeSize" && text) return "1";
  if (attribute === "maxLength" && text) return "0";
  if (attribute === "keyboardType" && text) return "0";
  if (attribute === "autoSize" && text) return "both";
  if (attribute === "fill" && loader) return "none";
  if (loader && ["autoSize", "useResize", "clearOnPublish"].includes(attribute)) return "false";
  if (attribute === "loop" && loader) return isSkeletonLoader(node.tag) ? "false" : "true";
  if (attribute === "playing" && isSkeletonLoader(node.tag)) return "true";
  if (attribute === "frame" && (loader || movie)) return "0";
  if (attribute === "selectionMode" && list) return "single";
  if (attribute === "layout" && list) return "column";
  if (list && ["lineGap", "colGap", "lineItemCount", "lineItemCount2", "apex"].includes(attribute)) return "0";
  if (list && attribute === "renderOrder") return "ascent";
  if (list && attribute === "foldInvisibleItems") return "false";
  if (list && attribute === "scrollItemToViewOnClick") return "true";
  if (list && attribute === "selectionController") return "";
  if (attribute === "autoItemSize" && list) return String(["column", "row"].includes(node.attrs.layout ?? "column"));
  if (attribute === "treeView") return String(node.tag === "tree");
  if (attribute === "clickToExpand") return "0";
  if (attribute === "indent") return "30";
  if (attribute === "opaque" && node.key === "0" && node.tag === "component") return "true";
  if (attribute === "overflow" && (list || node.tag === "component")) return "visible";
  if (attribute === "scrollBar") return "default";
  if (attribute === "scroll" && list) return ["row", "flow_vt", "pagination"].includes(node.attrs.layout) ? "horizontal" : "vertical";
  if (attribute === "scroll" && node.tag === "component") return "vertical";
  if (attribute === "pageController") return "";
  if (attribute === "target" && node.tag === "relation") return "";
  if (attribute === "selected" && node.tag === "controller") return "0";
  if (attribute === "frameRate" && node.tag === "transition") return "24";
  if (attribute === "mode" && node.tag === "Button") return "Common";
  if (attribute === "downEffect" && node.tag === "Button") return "none";
  if (text && attribute === "leading") return "3";
  if (text && attribute === "letterSpacing") return "0";
  if (text && textSourceFlags.has(attribute)) return "false";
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
    [t("Sınırda geri sekme", "Bounce at edges"), "bounce", 64, 128],
    [t("İçeriği sürükle", "Drag content"), "touch", 16, 32],
    [t("Dikey çubuğu solda göster", "Place vertical bar at left"), "barOnLeft", 1, 0],
    [t("Çubuğu yalnızca taşmada göster", "Show bar only on overflow"), "displayInDemand", 4, 0],
    [t("Öğeye oturt", "Snap to item"), "snap", 2, 0],
    [t("Sayfa kipi", "Page mode"), "pageMode", 8, 0],
    [t("Kaydırma ataleti", "Scroll inertia"), "inertia", 0, 256],
    [t("Kırpmayı devre dışı bırak", "Disable clipping"), "maskDisabled", 512, 0],
    [t("Kenar payını kırpma", "Do not clip margins"), "dontClipMargin", 2048, 0],
    [t("Çubuk içeriğin üstünde", "Scroll bar overlays content"), "floating", 1024, 0],
  ].map(([label, name, on, off]) => {
    const mask = on | off;
    const inherited = Boolean(on && off);
    const available = inherited ? [["", t("Projeden al", "Project default")], ...choices] : choices;
    const value = inherited && !(flags & mask) ? "" : String(values[name]);
    return choiceInput(label, available, value, (next) => write(mask, next ? (next === "true" ? on : off) : 0), null, canEdit);
  });
}

function transitionOptionFields(node, canEdit) {
  const settings = readTransition(node);
  const write = (attribute, mask, enabled) => {
    if (!canEdit) return;
    const attrs = findNode(effectiveRoot(), node.key)?.attrs ?? node.attrs;
    const flags = Number(attrs.options) | 0;
    const next = (flags & ~mask) | (enabled ? mask : 0);
    const before = draftState();
    const changed = prepareSet(node.key, "options", next ? String(next) : null, undefined, false);
    const cleared = prepareSet(node.key, attribute, null, undefined, false);
    if (changed || cleared) {
      recordDraft(before);
      renderInspector();
    }
  };
  const ignore = inspectorCheckbox(t("Görünürlük controller’larını yok say", "Ignore display controllers"),
    settings.ignoreDisplayController, canEdit, (enabled) => write("ignoreDisplayController", 1, enabled));
  const stop = inspectorCheckbox(t("Gizlendiğinde durdur", "Stop when invisible at"),
    !settings.autoStopDisabled, canEdit, (enabled) => write("autoStopDisabled", 2, !enabled));
  const frame = options([["current", t("Mevcut kare", "Current frame")], ["end", t("Son kare", "End frame")]],
    settings.autoStopAtEnd ? "end" : "current", t("Gizlendiğinde durdurma karesi", "Frame at which to stop when invisible"));
  frame.disabled = !canEdit;
  frame.addEventListener("change", () => {
    if (!frame.disabled) write("autoStopAtEnd", 4, frame.value === "end");
  });
  const stopRow = element("div", "inspector-checks-row");
  stopRow.append(stop, frame);
  return [ignore, stopRow];
}

const openInspectorOptions = new Set();

function inspectorOptions(title, fields) {
  const details = element("details");
  const stack = element("div", "property-stack");
  stack.append(...fields);
  details.open = openInspectorOptions.has(title);
  details.append(element("summary", "", title), stack);
  details.addEventListener("toggle", () => {
    if (!details.isConnected) return;
    if (details.open) openInspectorOptions.add(title); else openInspectorOptions.delete(title);
  });
  return details;
}

function scrollInspectorFields(node, updateNode, context, canEdit) {
  const input = (attribute) => propertyInput(node, attribute, updateNode, context);
  const [bounce, touch, ...flags] = scrollMotionFields(node, updateNode, canEdit);
  const global = button(t("Genel ayarlar", "Global settings"), () => showSettings("Common"), "settings", "quiet");
  return [input("scrollBar"), bounce, touch, global, input("scrollBarRes"), input("scrollBarMargin"), input("ptrRes"), ...flags];
}

function scrollBarResources(branch, asScrollBars = true) {
  return [...new Map(catalog.resources.filter((resource) => (asScrollBars ? resource.extension === "ScrollBar" : resource.kind === "component") &&
    (!resource.branch || resource.branch === branch)).map((resource) => [nativeUrl(resource), resource.name + " · " + resource.packageName]))];
}

function listOverflowField(node, canEdit) {
  const { overflow = "visible", scroll } = node.attrs;
  const direction = scroll ?? knownFieldDefault(node, "scroll");
  const choices = fieldChoices(node, "overflow").slice(0, 2).concat(
    fieldChoices(node, "scroll").map(([name, label]) => ["scroll:" + name, t("Kaydır · ", "Scroll · ") + label]),
  );
  const write = (value) => {
    const [nextOverflow, nextDirection] = value.split(":");
    const before = draftState();
    const overflowChanged = prepareSet(node.key, "overflow", nextOverflow === "visible" ? null : nextOverflow, undefined, false);
    const directionChanged = nextDirection && nextDirection !== direction &&
      prepareSet(node.key, "scroll", nextDirection, undefined, false);
    if (overflowChanged || directionChanged) recordDraft(before);
    renderInspector();
  };
  return choiceInput(fieldLabels.overflow, choices, overflow === "scroll" ? "scroll:" + direction : overflow, write,
    canEdit && node.attrs.overflow !== undefined ? () => write("visible") : null, canEdit);
}

function listInspectorFields(node, fields, updateNode, context, canEdit, editItems) {
  const input = (attribute) => {
    const enabled = listPropertyEnabled(node.attrs, attribute);
    const source = attribute === "lineItemCount2" ? listRowCountAttribute(node.attrs) : attribute;
    if (enabled && source === attribute) return propertyInput(node, attribute, updateNode, context);
    return propertyInput(node, source, updateNode, { ...context, fieldLabel: fieldLabels[attribute],
      fieldEditable: enabled && context.fieldEditable !== false,
      fieldValue: !enabled && attribute === "lineItemCount" ? String(context.listLayout?.columns ?? 0) :
        !enabled && attribute === "lineItemCount2" && context.listLayout ? String(context.listLayout.rows) : undefined });
  };
  return [...fields.flatMap((attribute) => {
    if (attribute === "layout") {
      return [input(attribute), inspectorOptions(t("Yerleşim ayarları", "Layout settings"), listLayoutFields.map(input))];
    }
    if (attribute === "overflow") {
      const field = listOverflowField(node, canEdit);
      return node.attrs.overflow === "scroll"
        ? [field, inspectorOptions(t("Kaydırma ayarları", "Scroll settings"), scrollInspectorFields(node, updateNode, context, canEdit))]
        : [field];
    }
    if (attribute === "margin") {
      return [inspectorOptions(fieldLabels.margin, [input(attribute), input("clipSoftness")])];
    }
    if (attribute === "treeView" && isTreeList(node)) {
      return [input(attribute), inspectorOptions(t("Ağaç ayarları", "Tree settings"), treeSettingsFields.map(input))];
    }
    return [input(attribute)];
  }), editItems];
}

function groupMainChildField(node, updateNode, context, canEdit) {
  const index = node.attrs.mainGridIndex;
  const enabled = index !== undefined && index.trim() !== "" && Number(index) >= 0;
  const choices = [["true", t("Evet", "Yes")], ["false", t("Hayır", "No")]];
  const field = choiceInput(t("Yalnız seçilen dizindeki öğeyi esnet", "Resize only the indexed child"), choices, String(enabled), (next) => {
    if (updateNode("mainGridIndex", next === "true" ? "0" : null)) renderInspector();
  }, null, canEdit);
  return enabled ? [field, propertyInput(node, "mainGridIndex", updateNode, context)] : [field];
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
  const list = node.tag === "list" || node.tag === "tree";
  const imageFill = node.tag === "image" || node.tag === "loader";
  const fillAmount = imageFill && attribute === "fillAmount";
  const loaderLayoutFlag = node.tag === "loader" && ["autoSize", "shrinkOnly", "useResize"].includes(attribute);
  const skeleton = isSkeletonLoader(node.tag);
  const skeletonName = skeleton && (attribute === "animation" || attribute === "skin");
  const groupSize = node.tag === "group" && attribute === "size";
  const isGroupField = node.tag === "group" && Object.hasOwn(groupFieldDefaults, attribute);
  const groupDefault = isGroupField ? groupFieldDefaults[attribute] : undefined;
  const alias = list && attribute === "colGap" ? "columnGap" : attribute === "autoItemSize" ? "autoResizeItem" :
    attribute === "extention" ? "extension" : undefined;
  const sourceAttribute = alias && node.attrs[attribute] === undefined && node.attrs[alias] !== undefined ? alias : attribute;
  const value = context.fieldValue ?? node.attrs[sourceAttribute] ?? (skeletonName ? node.attrs[attribute + "Name"] :
    isGroupField && attribute === "colGap" ? node.attrs.columnGap : undefined);
  const transitionItem = node.tag === "item" && context.parent?.tag === "transition";
  const treeItem = context.treeItem;
  const actualDefault = context.extensionDefaults?.[attribute] ?? (treeItem && attribute === "isFolder" ? String(treeItem.folder) :
    treeItem && attribute === "url" ? context.parent.attrs.defaultItem :
    transitionItem && attribute === "target" ? "" :
    attribute === "anchor" && context.anchorDefault !== undefined ? context.anchorDefault :
      groupDefault ?? nativeExtensionDefault(node, attribute, context.extensionPart) ?? knownFieldDefault(node, attribute));
  const inspectorLabel = {
    tooltips: t("Araç ipuçları", "Tooltips"), customData: t("Özel veri", "Custom data"),
    filterData: t("Filtre verisi", "Filter data"), colorFilter: t("Renk filtresi", "Color filter"),
    advanced: t("Grup kipi", "Group mode"), excludeInvisibles: t("Gizli öğeleri yerleşim dışında tut", "Exclude hidden items"),
    autoSizeDisabled: t("Sabit grup boyutu", "Fixed group bounds"), mainGridIndex: t("Ana öğe dizini (0’dan başlar)", "Main child index (zero-based)"),
  }[attribute];
  const label = context.fieldLabel ?? (transitionItem && attribute === "time" ? t("Başlangıç karesi", "Start frame") :
    transitionItem && attribute === "duration" ? t("Süre (kare)", "Duration (frames)") :
      node.tag === "ComboBox" && attribute === "direction" ? fieldLabels.popupDirection :
          fieldLabels[attribute] || inspectorLabel || attribute);
  const canEdit = context.fieldEditable !== false && editable() && isCanvasEdit() && attribute !== "id" &&
    !(attribute === "treeView" && node.tag === "tree") && !(groupSize && objectLocked(node.attrs.id));
  const set = (next, baseline, basePreview) => canEdit && change(sourceAttribute,
    isGroupField && next === groupDefault || fillAmount && next === "100" ? null : next, baseline, basePreview);
  const preview = (next, baseline, basePreview) => context.numberPreview?.(sourceAttribute, next, baseline, basePreview) ??
    [{ key: node.key, attribute: sourceAttribute, value: next }];
  const reset = !groupSize && value !== undefined && canEdit && !context.extensionOverride
    ? () => { set(null); (context.refreshFields ?? renderInspector)(); } : null;
  if (["mask", "hitTest"].includes(attribute) && node.key === "0" && node.tag === "component") {
    const packageId = attribute === "hitTest" ? currentResource()?.packageId : undefined;
    const sources = child(node, "displayList")?.children.filter(({ tag, attrs }) => attrs.id &&
      (tag === "graph" || tag === "image" && (attribute === "mask" || attrs.src && (!attrs.pkg || attrs.pkg === packageId)))) ?? [];
    return choiceInput(label, [["", t("Yok", "None")], ...sources.map(({ attrs }) => [attrs.id, attrs.name || attrs.id])],
      value ?? "", (next) => { if (set(next || null)) renderInspector(); }, reset, canEdit);
  }
  if (treeItem && attribute === "level") {
    const choices = [...context.treeLevels.keys()].map((level) => [level, level]);
    return choiceInput(label, choices, String(treeItem.level), set, null, canEdit);
  }
  if (attribute === "scrollBarRes" || attribute === "ptrRes") {
    const scrollBars = attribute === "scrollBarRes";
    const slots = scrollBars
      ? [["vertical", t("Dikey çubuk", "Vertical scroll bar")], ["horizontal", t("Yatay çubuk", "Horizontal scroll bar")]]
      : [["header", t("Yenileme üst bileşeni", "Refresh header")], ["footer", t("Yenileme alt bileşeni", "Refresh footer")]];
    const [first = "", second = ""] = value?.split(",") ?? [];
    const branch = $("branch").value || currentResource()?.branch || "";
    const choices = scrollBarResources(branch, scrollBars);
    const project = scrollBars && catalog.settings?.Common?.scrollBars;
    const fragment = document.createDocumentFragment();
    slots.forEach(([key, title], index) => {
      const source = index ? second : first;
      const inherited = project?.[key] || "";
      const actual = source || inherited;
      const selected = nativeUrl(resourceFromUrl(actual, branch)) || actual;
      const write = (next) => {
        const refs = index ? [first, next] : [next, second];
        set(refs.some(Boolean) ? refs.join(",") : null);
        renderInspector();
      };
      const empty = inherited ? t("Proje kaynağına dön", "Use project resource") :
        scrollBars ? t("Çubuk yok", "No scroll bar") : t("Yok", "None");
      fragment.append(choiceInput(title, [["", empty], ...choices], selected, write,
        source && canEdit ? () => write("") : null, canEdit));
    });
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
    const pickerType = attribute === "url" && treeItem ? "defaultItem" :
      attribute === "url" && skeleton ? "skeletal" : attribute;
    pick.addEventListener("click", () => pickResource(label, pickerType, value ?? "", (next) => {
      if (attribute === "dropdown") return setDropdownTemplate(next, set);
      set(next);
      if (context.restoreResourceDialog) context.restoreResourceDialog(); else renderInspector();
    }));
    body.append(preview, pick);
    if (resource?.kind === "image") body.append(button(t("Görsel kaynağını aç", "Open image resource"), () => openImageSource(resource), "image", "icon"));
    if (skeleton && resource && (resource.kind === "spine" || resource.kind === "dragonbones")) {
      body.append(button(t("İskelet kaynağını aç", "Open skeleton resource"), () => openSkeletonSource(resource), "settings", "icon"));
    }
    return field(label, body, reset, pick);
  }
  const groupChoices = isGroupField && attribute === "advanced" ? [
    ["false", t("Normal · yalnızca Editor", "Normal · Editor only")], ["true", t("Gelişmiş", "Advanced")],
  ] : isGroupField && attribute === "autoSizeDisabled" ? [["true", t("Evet", "Yes")], ["false", t("Hayır", "No")]] : undefined;
  const choices = groupChoices ?? fieldChoices(node, attribute, context)?.filter(([key]) =>
    attribute !== "isFolder" || !treeItem?.children.length || key !== "false");
  if (skeleton && choices && (attribute === "align" || attribute === "vAlign")) {
    const buttons = element("div", "inspector-checks");
    buttons.setAttribute("role", "group");
    buttons.setAttribute("aria-label", label);
    const current = choices.find(([key]) => key === value)?.[0] ?? choices[Number(value)]?.[0] ?? actualDefault;
    for (const [key, name] of choices) {
      const align = button(name, () => { if (set(key === actualDefault ? null : key)) renderInspector(); }, "align-" + key, "icon");
      align.setAttribute("aria-pressed", String(key === current));
      align.disabled = !canEdit;
      buttons.append(align);
    }
    return field(label, buttons, reset, buttons.querySelector("button[aria-pressed=true]"));
  }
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
    const inherited = value === undefined ? undefined : loaderLayoutFlag ? String(readXmlBoolean(value))
      : imageFill && attribute === "fillOrigin" ? String(readXmlInt32(value) ?? 0)
      : (groupDefault === "false" || list && [...listLayoutFields, "treeView"].includes(attribute)) ? String(groupFlag(value)) : value;
    const row = choiceInput(label, choices, inherited, (next) => {
      set(next === "false" && (loaderLayoutFlag || textSourceFlags.has(attribute) || ["bgColorEnabled", "designImageForTest", "clearOnPublish"].includes(attribute)) ||
        next === "" && (attribute === "extention" || list && ["selectionController", "pageController"].includes(attribute)) ? null : next);
      if (isGroupField && ["advanced", "layout"].includes(attribute) ||
          list && ["layout", "renderOrder"].includes(attribute) ||
          attribute === "downEffect" && node.tag === "Button" ||
          ["controller", "objectId", "fillMethod", "type", "opaque", "overflow", "treeView", "isFolder", "level", "bgColorEnabled", "extention"].includes(attribute) ||
          transitionItem && ["target", "tween", "ease"].includes(attribute)) renderInspector();
    }, reset, canEdit, actualDefault);
    if (attribute === "keyboardType" && catalog.engine?.toLowerCase() === "unity") {
      row.title = t("FairyGUI’nin E-posta seçeneği 6 yazar. Yayımlanan Unity projesinde 6 ad ve telefon, 7 e-posta klavyesidir.",
        "FairyGUI’s Email option writes 6. In the published Unity project, 6 is the name and phone keyboard and 7 is email.");
    }
    return row;
  }
  if (Object.hasOwn(tupleFields, attribute)) {
    const tuple = tupleFields[attribute];
    const tupleValue = attribute === "corner" && value !== undefined ? graphCornerRadii(value).join(",") : value;
    const row = tupleInput(label, attribute === "size" ? { ...tuple, minimums: [0, 0] } : tuple, groupSize ? undefined : tupleValue, set, reset, canEdit, {
      attribute, preview,
      inheritedKey: attribute === "size" && (value === undefined || groupSize) ? node.key : undefined,
      increment: attribute === "pivot" || attribute === "scale" ? .01 : 1,
      pivot: attribute === "pivot",
      pivotTemplate: attribute === "pivot" ? context.pivotTemplate : undefined,
      aspectRatio: attribute === "size" && context.aspectRatio,
    });
    if (row) return row;
  }
  if (colorFields.has(attribute)) return tintInput(label, value, set, reset, canEdit, actualDefault);
  const displayedValue = fillAmount ? String(imageFillPercentage(value)) : value ?? actualDefault ?? "";
  const multiline = ["text", "prompt", "tooltips", "customData"].includes(attribute) ||
    (["title", "selectedTitle", "pages"].includes(attribute) && displayedValue.includes("\n"));
  const control = element(multiline ? "textarea" : "input", "field-input");
  const numeric = (numericField(node, attribute, context.parent) || isGroupField && attribute === "mainGridIndex") &&
    (fillAmount || value === undefined || numericLiteral(value));
  const limits = isGroupField && ["lineGap", "colGap", "columnGap", "mainGridIndex"].includes(attribute)
    ? attribute === "mainGridIndex" ? { min: -1, max: 32767 } : { min: -2147483648, max: 2147483647 }
    : nativeNumberLimits(node, attribute);
  const rangeField = context.rangeEditor && Object.hasOwn(initialRangeValues, attribute) ? context.rangeEditor : undefined;
  const boundedValue = rangeField && attribute === "value";
  if (numeric) {
    control.type = "number";
    control.step = "any";
    if (transitionItem && ["time", "duration"].includes(attribute) || node.tag === "transition" && attribute === "frameRate") {
      control.min = attribute === "frameRate" ? "1" : "0";
      control.step = "1";
    }
    if (limits) {
      control.min = String(limits.min);
      control.max = String(limits.max);
      control.step = "1";
    }
  }
  control.value = displayedValue;
  control.disabled = !canEdit;
  const row = field(label, control, reset);
  if (skeletonName && context.skeletonChoices) {
    void context.skeletonChoices.then((names) => {
      if (!row.isConnected || document.activeElement === control || !names) return;
      const entries = names[attribute].map((name) => [name, name]);
      if (attribute === "animation") entries.unshift(["", t("Yok", "None")]);
      row.replaceWith(choiceInput(label, entries, value || (attribute === "animation" ? "" : undefined),
        (next) => set(next || null), reset, canEdit && entries.length > 0));
    });
  }
  if (numeric) {
    const increment = ["alpha", "downEffectValue", "delay", "duration", "autoPlayDelay"].includes(attribute) ? .01 : 1;
    const edit = bindNumberEdit([control], {
      attribute, preview, write: set,
      read: () => {
        const raw = control.value;
        if (fillAmount) return readXmlInt32(raw) === undefined ? invalidNumber : String(imageFillPercentage(raw));
        const outside = boundedValue && (control.validity.rangeOverflow || control.validity.rangeUnderflow);
        const value = outside && numericLiteral(raw) && Number.isInteger(Number(raw))
          ? raw : readNumber(control);
        return limits && value !== invalidNumber ? String(Number(value)) : value;
      },
      normalize: boundedValue ? rangeField.normalize : undefined,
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
    return Object.fromEntries(Object.keys(initialRangeValues).map((attribute) => {
      const pending = draft.get(target.key + ":" + attribute);
      return [attribute, pending ? pending.value : source[attribute]];
    }));
  };
  const fieldValue = (attrs, attribute) => attrs[attribute] ?? (declared ? "0" : initialRangeValues[attribute]);
  const bound = (attrs, attribute) => {
    const value = Number(fieldValue(attrs, attribute));
    return Number.isFinite(value) ? Math.floor(value) : 0;
  };
  const limitValue = (attrs, value) => Math.min(bound(attrs, "max"), Math.max(bound(attrs, "min"), value));
  function edits(attribute, value) {
    const existing = read();
    const patch = { [attribute]: value };
    if (["value", "max"].includes(attribute)) {
      const next = { ...existing, ...patch };
      const input = Number(fieldValue(next, "value"));
      const bounded = attribute === "value" ? limitValue(next, input) : Math.min(input, bound(next, "max"));
      if (Number.isFinite(input) && input !== bounded) patch.value = String(bounded);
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
      if (attribute === "value") {
        const maximum = bound(attrs, "max");
        input.min = String(Math.min(bound(attrs, "min"), maximum));
        input.max = String(maximum);
      }
      if (temporary && attribute === edited) continue;
      input.value = fieldValue(attrs, attribute);
      refresh();
    }
  }
  return {
    normalize: (value) => String(limitValue(read(), Number(value))),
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

function openComboBoxItems(key) {
  const owner = current;
  const node = owner && findNode(effectiveRoot(), key);
  if (!node || typeOf(node) !== "ComboBox") return;
  const canEdit = editable() && isCanvasEdit();
  const metadata = child(node, "ComboBox");
  const reopen = () => { if (current?.path === owner.path) openComboBoxItems(key); };
  const changeStructure = (operation) => {
    if (current === owner && structural(operation)) reopen();
  };
  const clear = compositeCheck(metadata ?? { attrs: {} }, "autoClearItems", (attribute, value) => {
    if (current !== owner) return;
    if (metadata && !metadata.key.endsWith(":draft")) prepareSet(metadata.key, attribute, value);
    else prepareSet(key, attribute, value, "ComboBox");
  }, canEdit);
  const siblings = metadata?.children ?? [];
  const rows = siblings.filter(({ tag }) => tag === "item");
  const startingTitles = [];
  function updateStartingTitles() {
    const seen = new Set();
    // FairyGUI resolves an explicit starting title to the first matching item.
    for (const [action, attrs] of startingTitles) {
      action.hidden = !attrs.title || seen.has(attrs.title);
      if (attrs.title) seen.add(attrs.title);
    }
  }
  const panels = rows.map((row, index) => {
    const details = element("details");
    const rowLabel = (title, value) => title || value || t(`Öğe ${index + 1}`, `Item ${index + 1}`);
    const captionAttrs = { ...row.attrs };
    const caption = element("summary", "", rowLabel(captionAttrs.title, captionAttrs.value));
    const fields = element("div", "property-stack");
    const rowContext = { parent: metadata, restoreResourceDialog: reopen };
    fields.append(...propertyFields.ComboBoxItem.map((attribute) => propertyInput(row, attribute, (name, value) => {
      if (current !== owner || !prepareSet(row.key, name, value)) return;
      captionAttrs[name] = value;
      caption.textContent = rowLabel(captionAttrs.title, captionAttrs.value);
      if (name === "title") updateStartingTitles();
    }, rowContext)));
    details.append(caption, fields);
    if (!canEdit) return details;

    const actions = element("div", "property-actions");
    const up = button(t("Yukarı taşı", "Move up"), () => changeStructure({ type: "move", key: row.key, before: rows[index - 1].key }), "up", "icon");
    const down = button(t("Aşağı taşı", "Move down"), () => {
      const following = siblings.indexOf(rows[index + 1]);
      return changeStructure({ type: "move", key: row.key, before: siblings[following + 1]?.key ?? null });
    }, "down", "icon");
    up.disabled = index === 0;
    down.disabled = index === rows.length - 1;
    const remove = button(t("Öğeyi kaldır", "Remove item"), () => {
      dialog(t("Öğeyi kaldır", "Remove item"), [
        element("p", "", t(`${caption.textContent} açılır listeden çıkarılacak.`, `${caption.textContent} will be removed from the dropdown.`)),
        button(t("Kaldır", "Remove"), () => changeStructure({ type: "remove", key: row.key }), "delete", "primary"),
        button(t("Geri", "Back"), reopen, null, "quiet"),
      ]);
    }, "delete", "icon");
    actions.append(up, down, remove);
    const start = button(t("Başlangıç başlığı yap", "Use as starting title"), () => {
      if (current === owner && !start.hidden && prepareSet(metadata.key, "title", captionAttrs.title)) renderInspector();
    }, null, "quiet");
    startingTitles.push([start, captionAttrs]);
    actions.append(start);
    details.append(actions);
    return details;
  });
  updateStartingTitles();

  if (!panels.length) panels.push(element("p", "empty-note", t("Bu örnekte kayıtlı öğe yok.", "This instance has no authored items.")));
  if (canEdit) panels.push(button(t("Öğe ekle", "Add item"), () => {
    const title = element("input", "field-input");
    const value = element("input", "field-input");
    const add = button(t("Ekle", "Add"), () => {
      const item = xmlTag("item", { title: title.value, value: value.value });
      const currentMetadata = child(findNode(effectiveRoot(), key), "ComboBox");
      return changeStructure({ type: "insert", key: currentMetadata?.key ?? node.key,
        xml: currentMetadata ? item : xmlTag("ComboBox", {}, item) });
    }, "plus", "primary");
    dialog(t("Açılır listeye öğe ekle", "Add dropdown item"), [field(fieldLabels.title, title), field(fieldLabels.value, value),
      add, button(t("Geri", "Back"), reopen, null, "quiet")]);
    title.focus();
  }, "plus"));
  dialog(t("Açılır liste öğeleri", "Dropdown items"), [clear, ...panels]);
}

const typedTransitionValues = new Set(["Shake", "Sound", "Transition"]);
const transitionContentTypes = new Set(["Animation", "Visible", "Text", "Icon"]);
const disabledTransitionAnimation = new WeakMap();
const disabledTransitionPaths = new WeakMap();
const transitionFrameTuples = new Map([
  ["Scale", tupleFields.scale], ["Pivot", tupleFields.pivot], ["Skew", tupleFields.skew],
  ["ColorFilter", {
    labels: [t("Parlaklık", "Brightness"), t("Kontrast", "Contrast"), t("Doygunluk", "Saturation"), t("Renk tonu", "Hue")],
    defaults: ["0", "0", "0", "0"],
  }],
]);
let transitionFrameSequence = 0;

function stageTransitionTween(parent, node, active) {
  if (!current || busy || opening || !editable() || !isCanvasEdit()) return false;
  const edit = transitionTweenEdit(parent, node, active);
  if (!edit) return false;
  const before = draftState();
  for (const [attribute, value] of Object.entries(edit.fields)) prepareSet(node.key, attribute, value, undefined, false);
  if (edit.remove && !inserts.delete(edit.remove)) draft.set("remove:" + edit.remove, { type: "remove", key: edit.remove });
  if (edit.insert) {
    const childKey = parent.key + ":transition-frame-" + ++transitionFrameSequence;
    inserts.set(childKey, { key: parent.key, childKey, tag: "item", attrs: edit.insert });
  }
  recordDraft(before);
  renderTree();
  return true;
}

function transitionTupleModeEdits(attrs, attribute, value) {
  if (attribute !== "type" && attribute !== "tween") return;
  const type = attribute === "type" ? value : attrs.type;
  const tuple = transitionFrameTuples.get(type);
  if (!tuple || (attrs[attribute] ?? null) === value) return;
  const animated = type !== "Pivot" && groupFlag(attribute === "tween" ? value : attrs.tween);
  const checked = (value) => {
    const parts = value?.split(",");
    return parts?.length === tuple.labels.length && parts.every((part) => numericLiteral(part.trim())) ? value : undefined;
  };
  const fallback = tuple.defaults.join(",");
  const changes = { [attribute]: value };
  if (attribute === "type") {
    // Only XY keyframes use the authored motion path in this Inspector.
    if (attrs.path !== undefined) changes.path = null;
    if (animated) changes.value = null;
    else Object.assign(changes, { startValue: null, endValue: null });
  }
  if (type === "Pivot") {
    // The Unity runtime applies Pivot instantaneously and has no Pivot tweener.
    Object.assign(changes, { tween: null, startValue: null, endValue: null, duration: null, ease: null, customEase: null, repeat: null, yoyo: null });
  }
  if (animated) {
    const start = attribute === "type" ? fallback : checked(attrs.startValue) ?? checked(attrs.value) ?? fallback;
    changes.startValue = start;
    changes.endValue = attribute === "type" ? fallback : checked(attrs.endValue) ?? start;
  } else changes.value = attribute === "type" ? fallback : checked(attrs.startValue) ?? checked(attrs.value) ?? fallback;
  return changes;
}

function motionFramePair(value) {
  const parts = value?.split(",");
  const pair = parts?.slice(0, 2);
  return (parts?.length === 2 || parts?.length === 4) && pair.every((coordinate) => coordinate === "-" || numericLiteral(coordinate))
    ? pair.map((coordinate) => coordinate === "-" ? undefined : Number(coordinate)) : null;
}

function motionFrameOffset(start, end) {
  return start && end && end.map((coordinate, axis) => coordinate === undefined ? 0 :
    Math.fround(Math.fround(coordinate) - Math.fround(start[axis] ?? 0)));
}

function syncMotionEnd(value, offset, previous) {
  if (!offset?.some((coordinate, axis) => coordinate !== previous?.[axis])) return value;
  const knots = readCurveKnots(value);
  if (!knots) return value;
  const last = knots.at(-1);
  if (offset.every((coordinate, axis) => coordinate === last.position[axis])) return value;
  last.position = offset;
  return writeCurveKnots(knots) ?? value;
}

function motionEndValue(source, start, previous, next, ownerSize) {
  const values = source.split(",");
  const extents = motionFramePair(ownerSize);
  for (const [axis, coordinate] of next.entries()) {
    if (coordinate === previous[axis]) continue;
    const position = Math.fround(Math.fround(start[axis] ?? 0) + Math.fround(coordinate));
    if (!Number.isFinite(position)) return null;
    values[axis] = position;
    if (values.length === 4) {
      const ratio = Math.fround(position / extents?.[axis]);
      if (!Number.isFinite(ratio)) return null;
      values[axis + 2] = ratio;
    }
  }
  return values.join(",");
}

const transitionDecimal = new Intl.NumberFormat("en-US", { useGrouping: false, maximumFractionDigits: 3 });

function transitionAxisDecimal(value) {
  const number = Math.fround(Number(value));
  // FairyGUI formats the single-precision value to three decimal places, rounding halfway values away from zero.
  return Number.isFinite(number) ? String(Number(transitionDecimal.format(Number(number.toPrecision(7))))) : undefined;
}

const disabledTransitionAxes = new WeakMap();

function transitionAxisFields(node, attribute, root, context, canEdit, write) {
  const { attrs, key } = node;
  const owner = current;
  const xy = attrs.type === "XY";
  let parts = (attrs[attribute] ?? "-,-").split(",");
  const percent = xy && parts.length === 4;
  if ((parts.length !== 2 && !percent) || !parts.slice(0, 2).every((part) => part === "-" || numericLiteral(part)) ||
      percent && !parts.slice(2).every(numericLiteral)) return propertyInput(node, attribute, write, context);
  const extents = motionFramePair(root.attrs.size);
  const canPercent = extents?.every((size) => size > 0);
  const label = fieldLabels[attribute];
  const axes = xy ? ["X", "Y"] : [t("Genişlik", "Width"), t("Yükseklik", "Height")];
  const body = element("div", "property-stack");
  body.dataset.transitionAxisValue = attribute;
  const values = element("div", "tuple-fields");
  body.append(values);
  const ratios = [];
  const axisMemory = (index) => key + ":" + attribute + ":" + index;
  const lastValue = (index) => disabledTransitionAxes.get(owner)?.get(axisMemory(index)) ?? "0";
  const axisValues = () => parts.slice(0, 2).map((value, index) => value === "-" ? lastValue(index) : value);
  const enabledAxes = () => parts.slice(0, 2).map((value) => value !== "-");
  const encode = (values, enabled, usePercent = percent) => {
    const next = values.map((value, index) => enabled[index] ? transitionAxisDecimal(value) : "-");
    if (usePercent) next.push(...(canPercent ? values.map((value, index) =>
      transitionAxisDecimal(Math.fround(Number(value)) / Math.fround(extents[index]))) : parts.slice(2)));
    return next.includes(undefined) ? invalidNumber : next.join(",");
  };
  const set = (next, refresh = false) => {
    const active = document.activeElement;
    const focus = active && body.contains(active) ? active.getAttribute("aria-label") : null;
    if (next === invalidNumber || !canEdit || current !== owner || !write(attribute, next)) return false;
    parts = next.split(",");
    inputs.forEach((input, index) => { input.value = parts[index] === "-" ? lastValue(index) : parts[index]; });
    if (refresh && body.isConnected) renderInspector();
    if (focus && !body.isConnected) $("inspector").querySelector(`[aria-label="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
    return true;
  };
  const inputs = axes.map((axis, index) => {
    const enabled = parts[index] !== "-";
    const slot = element("div", "tuple-input");
    const checks = element("div", "inspector-checks");
    const toggle = inspectorCheckbox(axis, enabled, canEdit, (checked) => {
      const enabled = enabledAxes();
      enabled[index] = checked;
      const next = encode(axisValues(), enabled);
      const memory = disabledTransitionAxes.get(owner) ?? new Map();
      const previous = memory.get(axisMemory(index));
      if (!checked) memory.set(axisMemory(index), parts[index]);
      disabledTransitionAxes.set(owner, memory);
      if (!set(next, true)) {
        toggle.firstElementChild.checked = parts[index] !== "-";
        if (previous === undefined) memory.delete(axisMemory(index));
        else memory.set(axisMemory(index), previous);
      }
    });
    toggle.firstElementChild.setAttribute("aria-label", label + " · " + t("Etkinleştir", "Enable") + " " + axis);
    checks.append(toggle);
    const input = element("input", "field-input");
    input.type = "number";
    input.step = "any";
    input.disabled = !canEdit || !enabled;
    input.value = enabled ? parts[index] : lastValue(index);
    input.setAttribute("aria-label", label + " · " + axis);
    const caption = element("span", "tuple-caption");
    ratios.push(caption);
    slot.append(checks, input);
    if (percent) slot.append(caption);
    values.append(slot);
    return input;
  });
  const read = () => {
    const values = inputs.map((input, index) => parts[index] === "-" ? lastValue(index) : readNumber(input));
    if (values.includes(invalidNumber)) return invalidNumber;
    if (values.every((value, index) => parts[index] === "-" || Number(value) === Number(parts[index]))) return parts.join(",");
    return encode(values, enabledAxes());
  };
  const sync = () => {
    if (!percent) return;
    const next = read();
    const values = next === invalidNumber ? parts : next.split(",");
    ratios.forEach((caption, index) => { caption.textContent = "(" + Number((Number(values[index + 2]) * 100).toFixed(3)) + "%)"; });
  };
  bindNumberEdit(inputs, { attribute, read, write: (value) => set(value),
    preview: (value) => context.numberPreview(attribute, value), sync });
  if (xy) {
    const checks = element("div", "inspector-checks");
    const caption = t("Yüzdelik değer kullan", "Use percent value");
    const toggle = inspectorCheckbox(caption, percent, canEdit && (percent || canPercent), (checked) => {
      if (!set(encode(axisValues(), enabledAxes(), checked), true)) toggle.firstElementChild.checked = percent;
    });
    toggle.firstElementChild.setAttribute("aria-label", label + " · " + caption);
    checks.append(toggle);
    body.append(checks);
  }
  sync();
  const reset = attrs[attribute] !== undefined && canEdit ? () => { if (write(attribute, null) && body.isConnected) renderInspector(); } : null;
  const row = field(label, body, reset, inputs[0]);
  row.classList.add("field-transition-axes");
  return row;
}

function transitionTupleField(node, attribute, context, canEdit, write) {
  const type = node.attrs.type;
  const value = node.attrs[attribute];
  const reset = value !== undefined && canEdit ? () => { if (write(attribute, null)) renderInspector(); } : null;
  const row = tupleInput(fieldLabels[attribute], transitionFrameTuples.get(type), value,
    (next) => write(attribute, next), reset, canEdit, {
      attribute, preview: (next) => context.numberPreview(attribute, next),
      increment: type === "Skew" ? 1 : .01, pivot: type === "Pivot", formatNumber: transitionAxisDecimal,
    });
  if (!row) return propertyInput(node, attribute, write, context);
  row.classList.add("field-transition-axes");
  row.dataset.transitionAxisValue = attribute;
  return row;
}

function transitionCurveField(node, attribute, canEdit) {
  const owner = current;
  const project = workspace.id;
  const { attrs, key } = node;
  const value = attrs[attribute];
  const motion = attribute === "path";
  const start = motion && motionFramePair(attrs.startValue);
  const end = motion && motionFramePair(attrs.endValue);
  const offset = motionFrameOffset(start, end);
  const seed = motion ? seedMotionPath(start, end) : defaultEaseCurve;
  const label = motion ? t("Hareket yolu", "Motion path") : t("Özel hız eğrisi", "Custom easing");
  const currentFrame = () => edit.isConnected && current === owner && workspace?.id === project && activeKey === key;
  const allowed = () => canEdit && currentFrame() && !opening && !busy && editable() && isCanvasEdit();
  function save(next) {
    if (!allowed()) return false;
    const root = effectiveRoot();
    const live = findNode(root, key)?.attrs;
    if (!live || [attribute, "startValue", "endValue", "type", "target", "tween", "ease"].some((name) => live[name] !== attrs[name])) return false;
    let endValue;
    if (start && end && value && next && next !== value) {
      const oldEnd = readCurveKnots(value)?.at(-1).position;
      const nextEnd = readCurveKnots(next)?.at(-1).position;
      if (oldEnd && nextEnd && nextEnd.some((coordinate, axis) => coordinate !== oldEnd[axis])) {
        endValue = motionEndValue(attrs.endValue, start, oldEnd, nextEnd, root.attrs.size);
        if (endValue === null) return false;
      }
    }
    const before = draftState();
    if (prepareSet(key, attribute, next, undefined, false)) {
      if (endValue !== undefined) prepareSet(key, "endValue", endValue, undefined, false);
      recordDraft(before);
      renderInspector();
    }
    return true;
  }
  const edit = button(motion ? canEdit ? t("Yolu düzenle", "Edit path") : t("Yolu gör", "View path") :
    canEdit ? t("Eğriyi düzenle", "Edit curve") : t("Eğriyi gör", "View curve"), async () => {
    try {
      const { openCurveEditor } = await import("./fairy-curve-editor.mjs");
      if (currentFrame() && !document.querySelector("dialog.curve-editor-dialog[open]")) {
        openCurveEditor({ value, kind: motion ? "path" : "ease", title: label, canEdit: allowed, onSave: save, seed, element, button });
      }
    } catch (error) {
      status(error.message, true);
    }
  }, "shape", "quiet");
  if (!motion) return field(label, edit, value && canEdit ? () => save(null) : null);
  const controls = element("div", "inspector-checks");
  const remembered = disabledTransitionPaths.get(owner)?.get(key);
  const toggle = (checked) => {
    if (!checked) {
      const paths = disabledTransitionPaths.get(owner) ?? new Map();
      paths.set(key, { value, startValue: attrs.startValue, endValue: attrs.endValue });
      disabledTransitionPaths.set(owner, paths);
      if (!save(null)) {
        if (remembered) paths.set(key, remembered);
        else paths.delete(key);
      }
    } else {
      const previous = remembered && motionFrameOffset(motionFramePair(remembered.startValue), motionFramePair(remembered.endValue));
      save(remembered ? syncMotionEnd(remembered.value, offset, previous) : seed);
    }
  };
  controls.append(inspectorCheckbox(t("Yol kullan", "Use path"), Boolean(value), canEdit && Boolean(seed || value || remembered), toggle), edit);
  edit.disabled = !value;
  if (!seed && !value && !remembered) controls.title = t("Yol için başlangıç ve bitiş koordinatlarını girin.", "Set the start and end coordinates to create a path.");
  return field(label, controls);
}

function transitionContentFields(node, root, context, canEdit) {
  const { key, attrs } = node;
  const owner = current;
  const controls = element("div", "property-stack");
  controls.dataset.transitionContentValue = attrs.type;
  const write = (value) => current === owner && canEdit && prepareSet(key, "value", value);
  if (attrs.type === "Visible") {
    const checks = element("div", "inspector-checks");
    checks.append(inspectorCheckbox(t("Görünür", "Visible"), groupFlag(attrs.value ?? "true"), canEdit,
      (checked) => write(String(checked))));
    controls.append(checks);
  } else if (attrs.type === "Text" || attrs.type === "Icon") {
    const attribute = attrs.type === "Text" ? "text" : "icon";
    controls.append(propertyInput({ tag: "item", attrs: { [attribute]: attrs.value } }, attribute,
      (_, value) => write(value ?? ""), context));
  } else {
    const target = child(root, "displayList")?.children.find((entry) => entry.attrs.id === attrs.target);
    const skeleton = target && isSkeletonLoader(target.tag);
    const animation = () => readTransitionAnimation(draft.has(key + ":value") ? draft.get(key + ":value").value : attrs.value);
    const nextValue = (patch) => writeTransitionAnimation({ ...animation(), ...patch });
    const value = animation();
    const remembered = disabledTransitionAnimation.get(owner) ?? new Map();
    const memory = (field) => key + ":" + field;
    function toggle(field, checked, fallback) {
      if (!canEdit || current !== owner) return;
      if (!checked) {
        remembered.set(memory(field), animation()[field]);
        disabledTransitionAnimation.set(owner, remembered);
      }
      if (write(nextValue({ [field]: checked ? remembered.get(memory(field)) ?? fallback : undefined }))) renderInspector();
    }
    const frameLabel = t("Kare", "Frame");
    const frame = element("input", "field-input");
    frame.type = "number";
    frame.min = "-2147483648";
    frame.max = "2147483647";
    frame.step = "1";
    frame.value = String(value.frame ?? remembered.get(memory("frame")) ?? 0);
    frame.disabled = !canEdit || value.frame === undefined;
    frame.setAttribute("aria-label", frameLabel);
    const frameRow = element("div", "inspector-checks-row");
    frameRow.append(inspectorCheckbox(t("Kareyi ayarla", "Set frame"), value.frame !== undefined, canEdit,
      (checked) => toggle("frame", checked, 0)), frame);
    bindNumberEdit([frame], { attribute: "value", read: () => readNumber(frame),
      write: (next) => write(nextValue({ frame: Number(next) })),
      preview: (next) => [{ key, attribute: "value", value: nextValue({ frame: Number(next) }) }],
    });
    controls.append(frameRow);
    const checks = element("div", "inspector-checks");
    checks.append(inspectorCheckbox(t("Oynat", "Play"), value.playing ?? false, canEdit,
      (checked) => write(nextValue({ playing: checked }))));
    controls.append(checks);
    if (skeleton) {
      const choices = skeletonInspectorChoices(target);
      for (const [slot, field, label] of [["animationName", "animation", t("Animasyon adını ayarla", "Set animation name")],
        ["skinName", "skin", t("Skin adını ayarla", "Set skin name")]]) {
        const check = element("div", "inspector-checks");
        check.append(inspectorCheckbox(label, value[slot] !== undefined, canEdit,
          (checked) => toggle(slot, checked, "")));
        controls.append(check, propertyInput({ tag: target.tag, attrs: { [field]: value[slot] ?? remembered.get(memory(slot)) } }, field,
          (_, next) => { if (!next?.includes(",") && next !== "-") write(nextValue({ [slot]: next ?? "" })); },
          { ...context, fieldEditable: canEdit && value[slot] !== undefined, skeletonChoices: choices }));
      }
    }
  }
  return controls;
}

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
    if (reference?.kind === "component") context.loadTemplate(reference.path).then((result) => {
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

function customPropertyTypes() {
  return [["0", t("Metin", "Text")], ["1", t("İkon", "Icon")]];
}

async function customPropertyTarget(root, resource, { target, propertyId }, loadTemplate, visited = new Set()) {
  const names = target.split(".");
  let value, list;
  let objects = child(root, "displayList")?.children ?? [];
  for (const [index, name] of names.entries()) {
    if (!name) return;
    const object = objects.find(({ attrs }) => attrs.name === name);
    if (!object) return;
    const reference = list ? resourceFromUrl(object.attrs.url || list.attrs.defaultItem, $("branch").value || resource?.branch) :
      object.tag === "component" ? referencedComponent(object, resource) : undefined;
    if (index === names.length - 1) {
      if (value !== undefined) return { value };
      if (reference?.kind === "component") {
        const { root: definition } = await loadTemplate(reference.path);
        const type = definition.attrs.extention ?? definition.attrs.extension;
        const field = propertyId === "1" ? "icon" : "title";
        const overrides = list ? object.attrs : child(object, type)?.attrs;
        const explicit = overrides?.[field] ?? child(definition, type)?.attrs[field];
        if (explicit !== undefined) return { value: explicit };
        if (!["Button", "Label", "ComboBox"].includes(type) || visited.has(reference.path)) return { value: "" };
        visited.add(reference.path);
        return await customPropertyTarget(definition, reference, { target: field, propertyId }, loadTemplate, visited) ?? { value: "" };
      }
      if (propertyId === "0") return { value: object.attrs.text ?? "" };
      const id = object.tag === "image" && object.attrs.src;
      return { value: id ? "ui://" + (object.attrs.pkg || resource?.packageId || "") + id : object.attrs.url ?? "" };
    }
    if (object.tag === "list" || object.tag === "tree") {
      list = object;
      objects = list.children.filter(({ tag }) => tag === "item");
      continue;
    }
    if (reference?.kind !== "component") return;
    const descendant = names.slice(index + 1).join(".");
    value ??= object.children.findLast((entry) => entry.tag === "property" &&
      entry.attrs.target === descendant && entry.attrs.propertyId === propertyId)?.attrs.value;
    ({ root } = await loadTemplate(reference.path));
    resource = reference;
    list = undefined;
    objects = child(root, "displayList")?.children ?? [];
  }
}

function editCustomProperty(node, definition) {
  const owner = current;
  const title = t("Bileşen özelliğini düzenle", "Edit component property");
  const target = element("input", "field-input");
  target.value = definition?.attrs.target ?? "";
  const type = options(customPropertyTypes(), definition?.attrs.propertyId ?? "0");
  const label = element("input", "field-input");
  label.value = definition?.attrs.label ?? "";
  const error = element("p", "error");
  const accept = button(t("Uygula", "Apply"), async () => {
    const attrs = { ...definition?.attrs, target: target.value.trim(), propertyId: type.value };
    if (!attrs.propertyId) {
      error.textContent = t("Metin veya ikon türünü seç.", "Select text or icon as the property type.");
      return;
    }
    if (label.value.trim()) attrs.label = label.value.trim(); else delete attrs.label;
    const latest = current === owner && effectiveRoot();
    if (!latest) return;
    if (latest.children.some((entry) => entry.tag === "customProperty" && entry.key !== definition?.key &&
      entry.attrs.target === attrs.target && entry.attrs.propertyId === attrs.propertyId)) {
      error.textContent = t("Bu hedef ve özellik türü zaten tanımlı.", "This target and property type are already defined.");
      return;
    }
    accept.disabled = true;
    try {
      if (!await customPropertyTarget(latest, currentResource(), attrs, previewComponentLoader(owner.revision))) {
        error.textContent = t("Bileşendeki bir öğenin adını veya noktalı yolunu gir.", "Enter the name or dotted path of an object in this component.");
        return;
      }
      if (!accept.isConnected || current !== owner) return;
      $("dialog").close();
      stageComponentProperty(owner, node.key, "customProperty", definition, attrs);
    } catch (failure) {
      error.textContent = failure.message;
    } finally { accept.disabled = false; }
  }, "check", "primary");
  dialog(title, [field(t("Öğe yolu", "Object path"), target), field(t("Özellik türü", "Property type"), type),
    field(t("Alan etiketi", "Field label"), label), error, accept]);
  target.focus();
}

function customPropertyDefinitions(root, canEdit) {
  const definitions = root.children.filter(({ tag }) => tag === "customProperty");
  if (!definitions.length && !canEdit) return null;
  const owner = current;
  const labels = new Map(customPropertyTypes());
  const rows = definitions.map((entry) => {
    const { target, propertyId, label } = entry.attrs;
    const name = label || target;
    const description = [target, labels.get(propertyId) ?? propertyId].filter(Boolean).join(" · ");
    const control = canEdit ? button(description, () => editCustomProperty(root, entry), null, "quiet")
      : element("span", "", description);
    return field(name, control, canEdit ? () => stageComponentProperty(owner, root.key, "customProperty", entry, null) : null);
  });
  if (canEdit) rows.push(button(t("Özellik ekle", "Add property"), () => editCustomProperty(root), "plus", "quiet"));
  return section(t("Bileşen özel alanları", "Component custom properties"), rows);
}

function customPropertyInstance(node, resource, canEdit, loadTemplate) {
  const stack = element("div", "property-stack");
  const panel = section(t("Bileşen özel alanları", "Component custom properties"), [stack]);
  panel.hidden = true;
  const owner = current;
  loadTemplate(resource.path).then(async ({ root }) => {
    if (current !== owner || !stack.isConnected) return;
    const identity = ({ target, propertyId }) => JSON.stringify([target, propertyId]);
    const stored = new Map(node.children.filter(({ tag, attrs }) => tag === "property" && attrs.target)
      .map((entry) => [identity(entry.attrs), entry]));
    const fields = new Map(root.children.filter(({ tag, attrs }) => tag === "customProperty" && attrs.target)
      .map(({ attrs }) => [identity(attrs), attrs]));
    for (const [id, entry] of stored) if (!fields.has(id)) fields.set(id, entry.attrs);
    const rows = await Promise.all([...fields].filter(([, { propertyId }]) => ["0", "1"].includes(propertyId)).map(async ([id, attrs]) => {
      const { target, propertyId } = attrs;
      const label = attrs.label || target;
      const entry = stored.get(id);
      const isIcon = propertyId === "1";
      const inherited = await customPropertyTarget(root, resource, attrs, loadTemplate).catch(() => undefined);
      const value = entry?.attrs.value ?? inherited?.value ?? "";
      const write = (next) => stageComponentProperty(owner, node.key, "property", entry,
        next === null ? null : { ...entry?.attrs, target, propertyId, value: next });
      const box = element("div", "asset-field");
      const override = element("input");
      override.type = "checkbox";
      override.checked = Boolean(entry);
      override.disabled = !canEdit;
      override.setAttribute("aria-label", t("Örnek değerini kullan · ", "Use instance value · ") + label);
      override.addEventListener("change", () => write(override.checked ? value : null));
      const image = isIcon && resourceFromUrl(value);
      const control = isIcon
        ? button(image?.name || value || t("Kaynak seç", "Choose resource"), () => pickResource(label, "icon", value, write), null, "quiet")
        : element("input", "field-input");
      if (!isIcon) {
        control.value = value;
        control.addEventListener("change", () => write(control.value));
      }
      control.disabled = !canEdit || !entry;
      box.append(override, control);
      const row = field(label, box, null, control);
      row.title = target;
      return row;
    }));
    if (current === owner && stack.isConnected) {
      stack.append(...rows);
      panel.hidden = !rows.length;
    }
  }).catch(() => {});
  return panel;
}

function exportedControllerSection(node, resource, canEdit, loadTemplate) {
  const stack = element("div", "property-stack");
  const panel = section(playSession ? t("Örnek denetimleri", "Instance controls") : t("Özel özellikler", "Custom properties"), [stack]);
  panel.hidden = true;
  const owner = current;
  loadTemplate(resource.path).then(({ root }) => {
    if (!stack.isConnected || current !== owner) return;
    const authored = node.attrs.controller;
    const overrides = new Map(instanceControllerBindings(node, root));
    const scope = "root/" + node.key;
    const branch = $("branch").value || currentResource()?.branch || "";
    for (const controller of root.children.filter(isExportedController)) {
      const { attrs, pages } = readController(controller);
      if (!pages.length) continue;
      const label = attrs.alias || attrs.name;
      const choices = pages.map(({ id, name }, index) => [id, name || id || String(index)]);
      const value = overrides.get(attrs.name) ?? controllerHomePage(attrs, pages, branch, catalog?.settings?.CustomProperties);
      if (playSession) {
        const select = options(choices, value);
        const empty = element("option", "", t("Etkin sayfa yok", "No active page"));
        empty.value = "";
        empty.disabled = empty.hidden = true;
        select.prepend(empty);
        select.dataset.instanceScope = scope;
        select.dataset.instanceController = attrs.name;
        select.addEventListener("change", () => {
          if (!playSession || !select.isConnected || current !== owner || !select.value) return;
          selectControllerPage(attrs.name, select.value, undefined, scope);
          void drawPreview();
        });
        const row = field(label, select);
        row.title = attrs.name;
        stack.append(row);
        continue;
      }
      const write = (value) => {
        prepareSet(node.key, "controller", setInstanceController(authored, attrs.name, value));
        renderInspector();
      };
      const reset = canEdit && setInstanceController(authored, attrs.name, null) !== (authored ?? null) ? () => write(null) : null;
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

function relationTargets(node, root) {
  const siblings = child(root, "displayList")?.children ?? [];
  if (node !== root && !siblings.includes(node)) return [];
  const entries = siblings.filter((entry) => entry !== node && entry.attrs.id)
    .map(({ key, attrs }) => ({ key, id: attrs.id, name: attrs.name || attrs.id }));
  if (node !== root) entries.unshift({ key: root.key, id: "", name: t("Kapsayıcı", "Container") });
  return entries;
}

function availableRelationTargets(targets, relations, currentRelation) {
  return targets.filter(({ id }) => !relations.some((relation) => relation !== currentRelation && (relation.attrs.target ?? "") === id));
}

function cancelRelationTargetPick() {
  if (!relationTargetPick) return;
  const { control, pointerId } = relationTargetPick;
  control.setAttribute("aria-pressed", "false");
  relationTargetPick = undefined;
  const viewport = $("canvas-viewport");
  if (pointerId !== undefined && viewport.hasPointerCapture(pointerId)) viewport.releasePointerCapture(pointerId);
  viewport.classList.remove("is-picking-relation");
}

function pickRelationTarget(keys) {
  const picking = relationTargetPick;
  if (!picking) return false;
  const { owner, key, relationKey } = picking;
  if (current !== owner || activeKey !== key || busy || opening || !editable() || !isCanvasEdit() || canvasLiveView.followedCanvas()) {
    cancelRelationTargetPick();
    return true;
  }
  const root = effectiveRoot();
  const node = findNode(root, key);
  const relations = node?.children.filter(({ tag }) => tag === "relation");
  const relation = relations?.find((entry) => entry.key === relationKey);
  if (!relation) {
    cancelRelationTargetPick();
    status();
    return true;
  }
  const targets = availableRelationTargets(relationTargets(node, root), relations, relation);
  const candidates = keys.map((candidate) => targets.find((entry) => entry.key === candidate)).filter(Boolean);
  const target = candidates.find(({ id }) => id !== (relation.attrs.target ?? ""));
  if (!target) {
    if (candidates.length) {
      status(t("Bu öğe zaten hedef. Başka bir öğe seçin veya Esc ile iptal edin.", "This item is already the target. Pick another item or press Esc to cancel."));
    } else status(t("Bu öğe bu ilişki için geçerli bir hedef değil.", "This item is not a valid target for this relation."), true);
    return true;
  }
  cancelRelationTargetPick();
  status();
  stageComponentProperty(owner, key, "relation", relation, { ...relation.attrs, target: target.id });
  return true;
}

function relationsSection(node, root, canEdit) {
  const owner = current;
  const relations = node.children.filter(({ tag }) => tag === "relation");
  const targets = relationTargets(node, root);
  const available = canEdit ? availableRelationTargets(targets, relations).map(({ id, name }) => [id, name]) : [];
  if (!relations.length && !available.length) return null;
  const rows = relations.map((relation) => {
    const row = element("div", "relation-fields");
    const write = (attrs) => stageComponentProperty(owner, node.key, "relation", relation, attrs);
    const setRules = (rules) => {
      const sidePair = [...new Set(rules.filter(Boolean))].join(",");
      write(sidePair ? { ...relation.attrs, sidePair } : null);
    };
    const label = t("Hedef", "Target");
    const targetId = relation.attrs.target ?? "";
    const target = targets.find(({ id }) => id === targetId);
    const choices = availableRelationTargets(targets, relations, relation).map(({ id, name }) => [id, name]);
    const targetField = choiceInput(label, choices, targetId, (value) => write({ ...relation.attrs, target: value }), null, canEdit);
    const actions = element("div", "relation-target-actions");
    if (canEdit && choices.length) {
      const control = button(t("İlişki hedefini seç", "Select relation target"), () => {
        const same = relationTargetPick?.owner === owner && relationTargetPick.relationKey === relation.key;
        cancelRelationTargetPick();
        if (same) { status(); return; }
        if (current !== owner || activeKey !== node.key || busy || opening || !editable() || !isCanvasEdit() ||
            canvasLiveView.followedCanvas()) return;
        finishDrag(null, true, false);
        if (polygonEdit) closePolygonEditor(false);
        canvasNotes.close();
        placementTool = undefined;
        canvasTool = "select";
        relationTargetPick = { owner, key: node.key, relationKey: relation.key, control };
        control.setAttribute("aria-pressed", "true");
        $("canvas-viewport").classList.add("is-picking-relation");
        updateActions();
        status(t("Yeni hedefi tuvalden veya hiyerarşiden seçin. İptal için Esc.", "Pick a new target on the canvas or in the hierarchy. Press Esc to cancel."));
      }, "search", "icon");
      const armed = relationTargetPick?.owner === owner && relationTargetPick.relationKey === relation.key;
      control.setAttribute("aria-pressed", String(armed));
      if (armed) relationTargetPick.control = control;
      actions.append(control);
    } else if (target) actions.append(button(t("İlişki hedefine git", "Go to relation target"), () => {
      if (current === owner) selectHierarchyNode(target.key, false, { reveal: true });
    }, "search", "icon"));
    if (canEdit) actions.append(button(t("İlişkiyi sil", "Remove relation"), () => write(null), "delete", "icon"));
    targetField.append(actions);
    row.append(targetField);
    const rules = (relation.attrs.sidePair ?? "").split(",").filter(Boolean);
    const canonicalRules = rules.map(canonicalRelationRule);
    const unusedRules = relationRules.filter(([rule]) => !canonicalRules.includes(rule));
    rules.forEach((_, index) => {
      const selected = canonicalRules[index];
      const choices = relationRules.filter(([rule]) => rule === selected || !canonicalRules.includes(rule));
      row.append(choiceInput(t("Bağlantı", "Relation"), choices, selected, (value) => {
        setRules(rules.map((entry, position) => position === index ? value : entry));
      }, canEdit ? () => setRules(rules.filter((_, position) => position !== index)) : null, canEdit));
    });
    if (canEdit) {
      const add = options([["", t("Bağlantı ekle", "Add relation rule")], ...unusedRules], "", t("Bağlantı ekle", "Add relation rule"));
      add.addEventListener("change", () => { if (add.value) setRules([...rules, add.value]); });
      row.append(add);
    }
    return row;
  });
  if (available.length) rows.push(button(t("İlişki ekle", "Add relation"), () => {
    const target = options(available, available[0][0]);
    const rules = node.key === "0" ? relationRules.filter(([rule]) => /^(?:width|height|[a-z]+ext)-/.test(rule)) : relationRules;
    const rule = options(rules, node.key === "0" ? "height-height" : "left-left");
    const title = t("İlişki ekle", "Add relation");
    const submit = button(title, () => {
      $("dialog").close();
      stageComponentProperty(owner, node.key, "relation", null, { target: target.value, sidePair: rule.value });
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
const inspectorAspectRatios = new WeakMap();

function lockedInspectorAspect(owner, key, dimensions) {
  let ratios = inspectorAspectRatios.get(owner);
  if (!ratios) inspectorAspectRatios.set(owner, ratios = new Map());
  if (ratios.has(key)) return ratios.get(key);
  if (dimensions.length !== 2 || !dimensions.every((extent) => Number.isFinite(extent) && extent > 0)) return undefined;
  const ratio = Math.fround(dimensions[0] / dimensions[1]);
  if (Number.isFinite(ratio) && ratio > 0) ratios.set(key, ratio);
  return ratios.get(key);
}

function syncOriginalSize(control, intrinsic) {
  const key = control.dataset.useSourceSize;
  const source = findNode(current?.root, key);
  const pending = draft.get(key + ":size");
  control.checked = source != null && (pending ? pending.value == null : source.attrs.size === undefined);
  control.disabled = control.dataset.canEdit !== "true" || !source || !intrinsic;
  control.title = intrinsic ? intrinsic.join(" × ") : t("Kaynak boyutlarına erişilemiyor.", "Source dimensions are unavailable.");
}

function inspectorSizeEdits(node, value, baseline, basePreview = previewResult) {
  value = geometrySourceValue(node.tag, "size", value);
  if (node.key === "0") return numericResizeEdits(effectiveRoot(), value, baseline, { elements: basePreview?.elements });
  if (node.tag === "group") {
    const locked = (entry) => objectLocked(entry.attrs.id);
    const item = basePreview?.elements.find(({ key }) => key === node.key);
    if (!item || !value || locked(node)) return [];
    const { elements, controllers, sourceSize, containerSize } = basePreview;
    const targets = value.split(",").map((size, axis) => ({ key: node.key, axis, size: Number(size) }))
      .filter(({ axis, size }) => Number.isFinite(size) && Math.abs(size - (axis === 0 ? item.bounds.width : item.bounds.height)) >= .005);
    return arrangementEdits(effectiveRoot(), targets, elements, controllers, sourceSize, containerSize ?? sourceSize, locked);
  }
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

function setInspectorSize(node, size, baseline, basePreview) {
  const before = draftState();
  const focus = document.activeElement;
  const axis = focus?.dataset.liveNumber === "size" && $("inspector").contains(focus) ? focus.dataset.numberAxis : undefined;
  let changed = false;
  for (const { key, attribute, value } of inspectorSizeEdits(node, size, baseline, basePreview)) {
    changed = prepareSet(key, attribute, value, undefined, false) || changed;
  }
  if (!changed) return false;
  recordDraft(before, { paintedResize: previewResult });
  renderInspector();
  if (axis !== undefined) $("inspector").querySelector(`[data-live-number="size"][data-number-axis="${axis}"]`)?.focus({ preventScroll: true });
  return true;
}

async function fitComponentContent(node) {
  const owner = current;
  const frame = renderId;
  const component = { ...owner, root: effectiveRoot() };
  try {
    const projected = await renderPreview({
      mount: element("div"), measureFrom: $("scene"), component, catalog, ...previewAssets(catalog, owner.revision),
      loadComponent: previewComponentLoader(owner.revision), onSelect: () => {},
      options: { ...canvasLayoutOptions(component, true), device: undefined, safeArea: false, transition: undefined, measureFitSize: true },
    });
    if (current !== owner || renderId !== frame || activeKey !== node.key || !editable() || !isCanvasEdit()) return;
    const size = projected.fitContentSize;
    if (size) setInspectorSize(node, size.map((extent) => Math.max(0, extent)).join(","));
  } catch (error) {
    if (current === owner) status(error.message, true);
  }
}

function inspectorSizeOptions(node, canEdit, keepAspect, sourceSizing) {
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
  if (sourceSizing) {
    original.dataset.useSourceSize = node.key;
    original.dataset.canEdit = String(canEdit);
    syncOriginalSize(original, size());
  } else original.disabled = true;
  const aspect = option(t("Oranı koru", "Keep Aspect"), (input) => {
    if (!prepareSet(node.key, "aspect", input.checked ? "true" : null)) {
      input.checked = keepAspect;
      return;
    }
    inspectorAspectRatios.get(owner)?.delete(node.key);
    renderInspector();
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

function inspectorCheckbox(label, checked, canEdit, change) {
  const wrapper = element("label");
  const control = element("input");
  control.type = "checkbox";
  control.checked = checked;
  control.disabled = !canEdit;
  control.addEventListener("change", () => {
    if (canEdit) change(control.checked);
  });
  wrapper.append(control, document.createTextNode(label));
  return wrapper;
}

let polygonEdit;
let polygonMenu;

function polygonTarget() {
  if (!polygonEdit || polygonEdit.owner !== current || activeKey !== polygonEdit.key ||
      selectedKeys.size !== 1 || !isCanvasEdit() || !editable() || busy || opening) return;
  const node = findNode(effectiveRoot(), polygonEdit.key);
  if (node?.tag !== "graph" || !isEditablePolygon(node.attrs.type) || objectLocked(node.attrs.id)) return;
  const item = previewResult?.elements.find(({ key }) => key === node.key);
  if (item?.editTransform && item.bounds.width > 0 && item.bounds.height > 0) {
    return { node, item, size: [item.bounds.width, item.bounds.height] };
  }
}

function closePolygonEditor(refresh = true) {
  polygonMenu?.remove();
  polygonMenu = undefined;
  const gesture = polygonEdit?.gesture;
  polygonEdit = undefined;
  const viewport = $("canvas-viewport");
  if (gesture && viewport.hasPointerCapture(gesture.id)) viewport.releasePointerCapture(gesture.id);
  $("scene").querySelector(".fairy-polygon-handles")?.remove();
  if (refresh) {
    renderInspector();
    updateCanvasTools();
  }
}

function openPolygonEditor(node) {
  if (node?.tag !== "graph" || !isEditablePolygon(node.attrs.type) ||
      !editable() || !isCanvasEdit() || busy || opening || objectLocked(node.attrs.id)) return false;
  closePolygonEditor(false);
  canvasTool = "select";
  placementTool = undefined;
  polygonEdit = { owner: current, key: node.key, index: undefined, locked: false };
  selectNode(node.key);
  return true;
}

function polygonOperation(action, edit = polygonEdit) {
  if (!edit || polygonEdit !== edit) return;
  const target = polygonTarget();
  if (!target) return;
  const result = editPolygon(target.node.attrs, target.size, { locked: edit.locked, index: edit.index, ...action });
  if (!result) return;
  const before = draftState();
  let changed = false;
  for (const [attribute, value] of Object.entries(result.attributes)) {
    changed = prepareSet(target.node.key, attribute, value, undefined, false) || changed;
  }
  edit.index = result.index;
  if (changed) recordDraft(before);
  renderInspector();
  paintPolygonHandles();
}

function polygonInspector(node, canEdit) {
  const selected = polygonEdit?.key === node.key && polygonEdit.owner === current;
  const entry = button(selected ? t("Köşe düzenlemeyi bitir", "Finish editing vertices") : t("Köşeleri düzenle", "Edit vertices"),
    () => selected ? closePolygonEditor() : openPolygonEditor(node), "settings", "quiet");
  entry.disabled = !canEdit || objectLocked(node.attrs.id);
  if (!selected) return [entry];
  const target = polygonTarget();
  const points = target && polygonVertices(node.attrs, target.size);
  const index = polygonEdit.index;
  const regular = node.attrs.type === "regular_polygon";
  const controls = [entry, element("p", "template-info",
    t("Köşeyi sürükleyin veya seçin. Eklemek ya da silmek için sağ tıklayın.",
      "Drag or select a vertex. Right-click to add or delete one."))];
  if (points?.[index]) {
    const dimensions = regular ? [[t("Uzaklık", "Distance"), regularPolygonDistances(node.attrs)[index], (distance) => ({ type: "distance", distance })]] :
      ["X", "Y"].map((label, axis) => [label, points[index][axis],
        (value) => ({ type: "move", point: points[index].map((part, component) => component === axis ? value : part) })]);
    const edit = polygonEdit;
    for (const [label, value, command] of dimensions) {
      const input = element("input", "field-input");
      input.type = "number";
      input.step = "any";
      if (regular) { input.min = "0"; input.max = "1"; }
      input.value = String(Number(value.toFixed(3)));
      input.disabled = !canEdit;
      input.addEventListener("change", () => {
        if (input.value.trim() && input.validity.valid) polygonOperation({ ...command(Number(input.value)), index }, edit);
      });
      controls.push(field(t("Köşe", "Vertex") + " " + index + " · " + label, input));
    }
  }
  if (regular) controls.push(button(t("Tüm uzaklıkları sıfırla", "Reset all distances"),
    () => polygonOperation({ type: "reset" }), "refresh", "quiet"));
  else controls.push(inspectorCheckbox(t("Şekli kilitle", "Lock shape"), polygonEdit.locked, canEdit, (checked) => {
    polygonEdit.locked = checked;
  }));
  return controls;
}

function paintPolygonHandles(target = polygonTarget()) {
  const art = $("scene").querySelector(":scope > svg");
  art?.querySelector(":scope > .fairy-polygon-handles")?.remove();
  if (!polygonEdit) return;
  if (!target && !isEditablePolygon(findNode(effectiveRoot(), polygonEdit.key)?.attrs.type)) {
    closePolygonEditor(false);
    return;
  }
  if (!art || !target || handToolActive() || placementTool) return;
  const attrs = { ...target.node.attrs, ...polygonEdit.gesture?.preview };
  const [a, b, c, d, tx, ty] = target.item.editTransform.matrix;
  const points = polygonVertices(attrs, target.size).map(([x, y]) => [a * x + c * y + tx, b * x + d * y + ty]);
  const svg = (tag) => document.createElementNS(art.namespaceURI, tag);
  const layer = svg("g");
  layer.setAttribute("class", "fairy-polygon-handles");
  const outline = svg("polygon");
  outline.setAttribute("points", points.map((point) => point.join(",")).join(" "));
  outline.setAttribute("vector-effect", "non-scaling-stroke");
  layer.append(outline);
  for (const [index, [x, y]] of points.entries()) {
    const handle = svg("circle");
    handle.setAttribute("cx", x);
    handle.setAttribute("cy", y);
    handle.setAttribute("r", 4.5 / zoom);
    handle.setAttribute("vector-effect", "non-scaling-stroke");
    handle.setAttribute("aria-label", t("Köşe", "Vertex") + " " + index);
    handle.dataset.polygonVertex = String(index);
    handle.toggleAttribute("data-selected", polygonEdit.index === index);
    layer.append(handle);
  }
  art.append(layer);
}

function polygonLayer(art) {
  return art?.querySelector(`[data-fairy-key="${CSS.escape(polygonEdit.key)}"]`);
}

function startPolygonDrag(event) {
  const handle = event.target.closest?.("[data-polygon-vertex]");
  const target = handle && polygonTarget();
  if (!target || event.button !== 0 || handToolActive()) return;
  const layer = polygonLayer(handle.ownerSVGElement);
  const point = layer && toolPoint(event, layer);
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  polygonEdit.index = Number(handle.dataset.polygonVertex);
  const vertex = polygonVertices(target.node.attrs, target.size)[polygonEdit.index];
  polygonEdit.gesture = { id: event.pointerId, layer, start: [point.x, point.y], vertex, client: [event.clientX, event.clientY] };
  $("canvas-viewport").focus({ preventScroll: true });
  $("canvas-viewport").setPointerCapture(event.pointerId);
  renderInspector();
  paintPolygonHandles(target);
}

function movePolygonDrag(event) {
  const gesture = polygonEdit?.gesture;
  const target = gesture?.id === event.pointerId && gesture.layer.isConnected && polygonTarget();
  if (!target) return;
  event.stopImmediatePropagation();
  if (!gesture.preview && Math.hypot(event.clientX - gesture.client[0], event.clientY - gesture.client[1]) < 3) return;
  const point = toolPoint(event, gesture.layer);
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return;
  gesture.point = [point.x, point.y].map((value, axis) => value - gesture.start[axis] + gesture.vertex[axis]);
  gesture.preview = editPolygon(target.node.attrs, target.size,
    { type: "move", index: polygonEdit.index, point: gesture.point, locked: polygonEdit.locked })?.attributes;
  paintPolygonHandles(target);
}

function finishPolygonDrag(event, cancel = false) {
  const gesture = polygonEdit?.gesture;
  if (!gesture || gesture.id !== event.pointerId) return;
  event.stopImmediatePropagation();
  polygonEdit.gesture = undefined;
  const viewport = $("canvas-viewport");
  if (viewport.hasPointerCapture(gesture.id)) viewport.releasePointerCapture(gesture.id);
  if (!cancel && gesture.layer.isConnected && gesture.preview) polygonOperation({ type: "move", point: gesture.point });
  else paintPolygonHandles();
}

function polygonContextMenu(event) {
  const target = polygonTarget();
  const layer = target && polygonLayer($("scene").querySelector(":scope > svg"));
  if (!layer || handToolActive() || placementTool) return;
  const point = toolPoint(event, layer);
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  polygonMenu?.remove();
  const menu = element("div", "fairy-polygon-menu");
  menu.setAttribute("popover", "auto");
  menu.style.left = event.clientX + "px";
  menu.style.top = event.clientY + "px";
  const handle = event.target.closest?.("[data-polygon-vertex]");
  const index = handle && Number(handle.dataset.polygonVertex);
  const count = polygonVertices(target.node.attrs, target.size).length;
  const edit = polygonEdit;
  const action = handle ? { type: "remove", index } : { type: "add", point: [point.x, point.y] };
  const control = button(handle ? t("Köşeyi sil", "Delete vertex") : t("Köşe ekle", "Add vertex"), () => {
    menu.remove();
    if (polygonMenu === menu) polygonMenu = undefined;
    polygonOperation(action, edit);
  }, handle ? "close" : "plus", "quiet");
  control.disabled = handle ? count <= 3 : target.node.attrs.type === "regular_polygon" && count >= 100;
  menu.append(control);
  polygonMenu = menu;
  document.body.append(menu);
  menu.showPopover();
  menu.style.left = Math.max(0, Math.min(event.clientX, innerWidth - menu.offsetWidth)) + "px";
  menu.style.top = Math.max(0, Math.min(event.clientY, innerHeight - menu.offsetHeight)) + "px";
  menu.addEventListener("toggle", (event) => {
    if (event.newState !== "closed") return;
    menu.remove();
    if (polygonMenu === menu) polygonMenu = undefined;
  });
}

function textInspectorPanels(node, type, caption, update, context, canEdit) {
  const property = (name, fieldEditable = true) => propertyInput(node, name, update, { ...context, fieldEditable });
  const styles = element("div", "inspector-checks");
  for (const attribute of textStyleFields) {
    styles.append(inspectorCheckbox(fieldLabels[attribute], groupFlag(node.attrs[attribute]), canEdit,
      (checked) => update(attribute, checked ? "true" : null)));
  }
  if (type === "InputText") {
    const title = t("Giriş ayarları", "Input settings");
    styles.append(button(title, () => dialog(title, [section(title, textInputFields.map((name) => property(name)))]), "settings", "quiet"));
  }
  const toggle = (label, checked, change) => {
    const row = element("div", "inspector-checks");
    row.append(inspectorCheckbox(label, checked, canEdit, (next) => {
      if (change(next)) renderInspector();
    }));
    return row;
  };
  const hasStroke = node.attrs.strokeColor !== undefined;
  const hasShadow = node.attrs.shadowColor !== undefined;
  return [
    section(caption, [property("text"), styles, ...textLayoutFields.map((name) => property(name))]),
    section(t("Metin efektleri", "Text effects"), [
      toggle(t("Kontur", "Stroke"), hasStroke, (checked) => update("strokeColor", checked ? "#000000" : null)),
      property("strokeSize", hasStroke), property("strokeColor", hasStroke),
      toggle(t("Gölge", "Shadow"), hasShadow, (checked) => update("shadowColor", checked ? "#000000" : null)),
      property("shadowOffset", hasShadow), property("shadowColor", hasShadow),
    ]),
  ];
}

function imageTintFields(node, update, context, canEdit) {
  const tint = propertyInput(node, "color", (attribute, value) => {
    if (update(attribute, value)) renderInspector();
  }, context);
  const brightness = element("input", "field-input");
  brightness.type = "number";
  brightness.min = "0";
  brightness.max = "255";
  brightness.step = "1";
  brightness.value = String(imageBrightnessValue(node.attrs.color));
  brightness.disabled = !canEdit;
  const brightnessRow = field(t("Parlaklık", "Brightness"), brightness);
  const edit = bindNumberEdit([brightness], {
    attribute: "color",
    read: () => readNumber(brightness),
    preview: (value) => [{ key: node.key, attribute: "color", value: imageBrightnessColor(Number(value)) }],
    write: (value) => {
      if (update("color", imageBrightnessColor(Number(value)))) renderInspector();
    },
  });
  if (canEdit) enableNumberScrub(brightness, brightnessRow.firstElementChild, edit, 1);
  return [tint, brightnessRow];
}

function imageInspectorPanel(node, update, context, canEdit) {
  const { attrs } = node;
  const flips = element("div", "inspector-checks");
  for (const [axis, label] of [["hz", t("Yatay", "Horizontal")], ["vt", t("Dikey", "Vertical")]]) {
    flips.append(inspectorCheckbox(label, attrs.flip === axis || attrs.flip === "both", canEdit, (checked) => {
      const latest = findNode(effectiveRoot(), node.key)?.attrs.flip;
      update("flip", imageFlipAxis(latest, axis, checked));
    }));
  }
  const flipRow = element("div", "inspector-checks-row");
  flipRow.append(element("span", "", fieldLabels.flip), flips);
  const fill = imageFillFields.map((attribute) => propertyInput(node, attribute, update,
    { ...context, fieldEditable: imageFillFieldEnabled(attrs.fillMethod, attribute) }));
  return section(displayType("Image"), [...imageTintFields(node, update, context, canEdit), flipRow, ...fill]);
}

const labelInputFields = ["prompt", "restrict", "maxLength", "keyboardType", "password"];
const compositeChecks = new Set(["checked", "reverse", "wholeNumbers", "changeOnClick", "fixedGripSize", "password", "autoClearItems"]);

function compositeCheck(node, attribute, change, canEdit, fallback = "false") {
  const check = element("input");
  check.type = "checkbox";
  check.checked = ["true", "1"].includes(node.attrs[attribute] ?? fallback);
  check.disabled = !canEdit;
  check.addEventListener("change", () => {
    const value = String(check.checked);
    change(attribute, value === fallback ? null : value);
  });
  return field(fieldLabels[attribute], check);
}

async function compositeTemplateDefaults(resource, loadTemplate) {
  const common = catalog.settings?.Common ?? {};
  const { root } = await loadTemplate(resource.path);
  const type = fairyObjectType(root);
  const metadata = child(root, type)?.attrs ?? {};
  const defaults = { sound: type === "Button" ? metadata.sound ?? common.buttonClickSound ?? "" : "",
    volume: type === "Button" ? metadata.volume ?? "100" : "100" };
  const namedTitle = (definition) => child(definition, "displayList")?.children.find(({ attrs }) => attrs.name === "title");
  let title = namedTitle(root);
  let template = resource;
  const visited = new Set([resource.path]);
  while (title?.tag === "component") {
    const nested = referencedComponent(title, template);
    if (nested?.kind !== "component" || visited.has(nested.path)) break;
    visited.add(nested.path);
    const { root: inner } = await loadTemplate(nested.path);
    const nestedType = fairyObjectType(inner);
    if (!["Label", "Button"].includes(nestedType)) break;
    const overrides = child(title, nestedType)?.attrs ?? {};
    defaults.title ??= overrides.title;
    defaults.titleColor ??= overrides.titleColor;
    const titleSize = overrides.titleFontSize?.trim();
    if (titleSize && Number.isFinite(Number(titleSize))) defaults.titleFontSize ??= titleSize;
    if (flagInputPassword(overrides.password)) defaults.password = "true";
    if (overrides.prompt !== undefined) defaults.prompt ??= overrides.prompt;
    if (overrides.restrict !== undefined) defaults.restrict ??= overrides.restrict;
    for (const key of ["maxLength", "keyboardType"]) if (Number(overrides[key])) defaults[key] ??= overrides[key];
    template = nested;
    title = namedTitle(inner);
  }
  defaults.title ??= title?.attrs.text;
  defaults.titleColor ??= title?.attrs.color ?? common.textColor ?? "#000000";
  defaults.titleFontSize ??= title?.attrs.fontSize ?? String(common.fontSize ?? 12);
  for (const key of labelInputFields) if (title?.attrs[key] !== undefined) defaults[key] ??= title.attrs[key];
  const input = title?.tag === "inputtext" || title?.tag === "text" && ["1", "true"].includes(title.attrs.input);
  return { defaults, input, mode: metadata.mode ?? "Common" };
}

function flagInputPassword(value) {
  return value === "true" || value === "1";
}

function compositeOverrideField(node, attribute, change, context, canEdit) {
  const active = node.attrs[attribute] !== undefined;
  const row = propertyInput(node, attribute, change, { ...context, extensionOverride: true, fieldEditable: active });
  const check = element("input");
  check.type = "checkbox";
  check.checked = active;
  check.disabled = !canEdit;
  check.setAttribute("aria-label", t("Örnek değerini kullan · ", "Use instance value · ") + fieldLabels[attribute]);
  check.addEventListener("change", () => {
    change(attribute, check.checked ? context.extensionDefaults[attribute] ?? "" : null);
    renderInspector();
  });
  row.append(check);
  return row;
}

function buttonConnection(node, change, context, canEdit) {
  const selectors = element("div", "tuple-fields");
  const controller = options(sourceChoices(fieldChoices(node, "controller", context), node.attrs.controller ?? ""),
    node.attrs.controller ?? "", fieldLabels.controller);
  controller.disabled = !canEdit;
  controller.addEventListener("change", () => { change("controller", controller.value || null); renderInspector(); });
  const page = options(sourceChoices([["", t("Sayfa yok", "No page")], ...fieldChoices(node, "page", context)], node.attrs.page ?? ""),
    node.attrs.page ?? "", fieldLabels.page);
  page.disabled = !canEdit || !node.attrs.controller;
  page.addEventListener("change", () => change("page", page.value || null));
  selectors.append(controller, page);
  return field(t("Bağlantı", "Connection"), selectors, null, controller);
}

function labelInputSettings(owner, key, change, context, canEdit) {
  if (current !== owner) return;
  const node = findNode(effectiveRoot(), key);
  if (!node) return;
  const metadata = node.tag === "Label" ? node : child(node, "Label") ?? { tag: "Label", attrs: {} };
  const refreshFields = () => labelInputSettings(owner, key, change, context, canEdit);
  const defaults = { maxLength: "0", keyboardType: "0", ...context.extensionDefaults };
  const fields = labelInputFields.map((attribute) => attribute === "password"
    ? compositeCheck(metadata, attribute, change, canEdit && !flagInputPassword(defaults.password), defaults.password ?? "false")
    : propertyInput(metadata, attribute, change, { ...context, extensionDefaults: defaults, refreshFields }));
  dialog(t("Giriş ayarları", "Input settings"), fields);
}

function renderMultiSelectionInspector(target, root) {
  const owner = current;
  const selection = selectedKeys;
  const display = new Map((child(root, "displayList")?.children ?? []).map((node) => [node.key, node]));
  const nodes = [...selection].map((key) => display.get(key)).filter(Boolean);
  const drawables = nodes.filter(({ tag }) => tag !== "group");
  const touchable = drawables.filter(({ tag }) => tag !== "image");
  const details = nodes.map((node) => [displayType(typeOf(node)), titleOf(node)]);
  const panels = [section(t(`${nodes.length} öğe seçili`, `${nodes.length} items selected`), [detailList(details)])];
  if (nodes.length !== selection.size || !drawables.length) return showInspectorPanels(target, panels);

  const geometryField = (attribute) => attribute === "xy" || attribute === "size";
  const unlocked = () => !drawables.some(({ attrs }) => objectLocked(attrs.id));
  function geometryValue(node, attribute, item) {
    const pending = draft.get(node.key + ":" + attribute);
    const raw = pending ? pending.value : node.attrs[attribute];
    const bounds = node.tag === "group" ? item?.layoutBounds : item?.sourceBounds;
    if (node.tag !== "group" && raw != null) return raw;
    if (attribute === "xy") return bounds ? [bounds.x, bounds.y].join(",") : raw ?? "0,0";
    return item?.intrinsicSize?.join(",") ?? (bounds ? [bounds.width, bounds.height].join(",") : raw);
  }
  function edits(attribute, value, baseline, basePreview = previewResult) {
    if (!geometryField(attribute)) {
      return nodes.flatMap(({ key, tag }, index) => {
        if (attribute !== "visible" && (tag === "group" || attribute === "touchable" && tag === "image")) return [];
        return [{ key, attribute, value: attribute === "name" && value !== null ? value.replaceAll("#", String(index)) : value }];
      });
    }
    if (!unlocked() || typeof value !== "string" || typeof baseline !== "string") return [];
    const before = baseline.split(",").map(Number);
    const requested = value.split(",").map(Number);
    const changed = requested.map((next, axis) => next !== before[axis]);
    const items = new Map((basePreview?.elements ?? []).map((item) => [item.key, item]));
    const sources = drawables.map((node) => geometryValue(node, attribute, items.get(node.key)));
    if (sources.some((source) => source == null)) return [];
    return drawables.flatMap((node, index) => {
      const source = sources[index].split(",").map(Number);
      const next = source.map((value, axis) => changed[axis] ? requested[axis] : value);
      if (next.every((value, axis) => value === source[axis])) return [];
      if (attribute === "xy") return [{ key: node.key, attribute, value: next.join(",") }];
      if (groupFlag(node.attrs.aspect) && changed[0] !== changed[1]) {
        const ratio = lockedInspectorAspect(owner, node.key, source);
        if (ratio) {
          const axis = changed[0] ? 0 : 1;
          const extent = Math.trunc(next[axis]);
          next[1 - axis] = roundToEven(Math.fround(axis === 0 ? extent / ratio : extent * ratio));
        }
      }
      return inspectorSizeEdits(node, next.join(","), sources[index], basePreview);
    });
  }
  const canEdit = () => current === owner && selectedKeys === selection && editable() && isCanvasEdit() && !busy && !opening;
  const write = (attribute, value, baseline, basePreview) => {
    if (!canEdit() || nodes.some(({ key }) => !draftSourceNode(key))) return false;
    const before = draftState();
    let changed = false;
    for (const edit of edits(attribute, value, baseline, basePreview)) {
      changed = prepareSet(edit.key, edit.attribute, edit.value, undefined, false) || changed;
    }
    if (!changed) return false;
    recordDraft(before);
    if (attribute === "name") renderTree();
    if (attribute === "name" || attribute === "size") renderInspector();
    return true;
  };
  const context = { fieldEditable: canEdit(), extensionOverride: true, numberPreview: edits };
  const [first] = nodes;
  const items = new Map((previewResult?.elements ?? []).map((item) => [item.key, item]));
  const item = items.get(first.key);
  const firstValues = { ...first, attrs: { ...first.attrs, xy: geometryValue(first, "xy", item), size: geometryValue(first, "size", item) } };
  const hasSizes = firstValues.attrs.size !== undefined && drawables.every((node) => geometryValue(node, "size", items.get(node.key)) != null);
  const fields = ["name", "xy", "size", "alpha", "visible", "touchable", "grayed"].map((attribute) => {
    const available = geometryField(attribute) ? unlocked() && (attribute !== "size" || hasSizes)
      : attribute !== "touchable" || touchable.length > 0;
    return propertyInput(firstValues, attribute, write, { ...context, fieldEditable: context.fieldEditable && available });
  });
  fields[0].querySelector("input").title = t("Seçim sırasına göre numaralandırmak için öğe# gibi bir ad gir.",
    "Use # to number names in selection order, for example item#.");
  panels.push(section(t("Temel", "Basic"), fields));
  showInspectorPanels(target, panels);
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
  const root = effectiveRoot();
  if (selectedKeys.size > 1) return renderMultiSelectionInspector(target, root);
  const node = findNode(root, activeKey) ?? root;
  const source = findNode(current.root, node.key) ?? node;
  const parent = findNode(root, node.key.slice(0, node.key.lastIndexOf(":")));
  const treeItems = node.tag === "item" && isTreeList(parent) ? treeRows(parent.children.filter((entry) => entry.tag === "item")) : null;
  const treeItem = treeItems?.find((entry) => entry.item === node);
  const type = node.tag === "item" && parent?.tag === "transition" ? "TransitionItem" :
    node.tag === "item" && parent?.tag === "ComboBox" ? "ComboBoxItem" : treeItem ? "GTreeItem" : typeOf(node);
  const curveTween = type === "TransitionItem" && groupFlag(node.attrs.tween);
  const axisFrame = type === "TransitionItem" && ["XY", "Size"].includes(node.attrs.type);
  const tupleFrame = type === "TransitionItem" && transitionFrameTuples.has(node.attrs.type);
  const motionFrame = curveTween && node.attrs.type === "XY";
  const followsPath = motionFrame && Boolean(node.attrs.path);
  const nativeFields = Object.hasOwn(nativeExtensionFields, type) ? nativeExtensionFields[type] : null;
  const extensionPart = nativeFields ? (node.key === "0" || node.tag === type && parent?.key === "0" ? "definition" : "instance") : undefined;
  const canEdit = editable() && isCanvasEdit();
  const loadTemplate = previewComponentLoader(current.revision);
  const context = {
    parent, extensionPart, loadTemplate, treeItem, treeLevels: treeItem && treeLevelOptions(treeItems, treeItem),
    controllers: root.children.filter(entry => entry.tag === "controller"),
    transitions: root.children.filter(entry => entry.tag === "transition" && entry.attrs.name).map(entry => [entry.attrs.name, entry.attrs.name]),
    targets: (child(root, "displayList")?.children || []).filter(entry => entry.attrs.id && entry !== node &&
      (type !== "TransitionItem" || node.attrs.type !== "Transition" || entry.tag === "component") &&
      (type !== "TransitionItem" || node.attrs.type !== "Animation" ||
        ["loader", "movieclip", "jta"].includes(entry.tag) || isSkeletonLoader(entry.tag)))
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
    context.pivotTemplate = loadTemplate(owned.path).then(({ root }) => {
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
  if (ownsItems) context.listLayout = draft.get(listLayoutDraftKey(node.key))?.settings;
  const list = ownsItems ? node : node.tag === "item" && (parent?.tag === "list" || parent?.tag === "tree") ? parent : null;
  const editItems = list && button(canEdit
    ? t("Liste öğelerini düzenle", "Edit list items") : t("Liste öğelerini görüntüle", "View list items"),
  () => editListItems(list.key, ownsItems ? undefined : node.key), "list", "quiet");
  if (list && !ownsItems) panels.push(section(t("Liste öğeleri", "List items"), [editItems]));
  const editorState = editorObjects[node.attrs.id] || {};
  const componentDefinition = node.key === "0" && node.tag === "component";
  const common = !isDrawing ? [] : node.tag === "group"
    ? ["advanced", "name", "xy", "size", ...(groupFlag(node.attrs.advanced) ? ["visible"] : [])]
    : ["name", "xy", "size", "scale", "skew", "pivot", "anchor", "alpha", "rotation", "visible", "touchable", "grayed"];
  if (node.key === "0") common.splice(common.indexOf("xy"), 1);
  if (componentDefinition) common.splice(0, common.length,
    "size", "restrictSize", "pivot", "anchor", "initName", "overflow", "margin", "clipSoftness", "mask",
    ...(node.attrs.mask ? ["reversedMask"] : []), "hitTest", "opaque", "extention", "bgColorEnabled",
    ...(["true", "1"].includes(node.attrs.bgColorEnabled) ? ["bgColor"] : []));
  else if (isDrawing && node.tag !== "group") common.splice(common.indexOf("size") + 1, 0, "restrictSize");
  const aspectSizing = isDrawing && parent?.tag === "displayList" && node.tag !== "group";
  const sourceSizing = aspectSizing && intrinsicSizeTags.has(node.tag);
  const keepAspect = aspectSizing && ["true", "1"].includes(node.attrs.aspect);
  if (keepAspect) {
    const owner = current;
    context.aspectRatio = (dimensions) => lockedInspectorAspect(owner, node.key, dimensions);
    if (node.attrs.size !== undefined) context.aspectRatio(node.attrs.size.split(",").map(Number));
  } else inspectorAspectRatios.get(current)?.delete(node.key);
  const apiMetadata = ["Button", "Label", "ProgressBar", "Slider", "ScrollBar", "ComboBox"].includes(type) && node.tag !== type;
  const ownMeta = apiMetadata ? child(node, type) : node;
  const valueNode = ownMeta || { tag: type, attrs: {} };
  const rangeEditor = extensionPart === "instance" && ["Slider", "ProgressBar"].includes(type)
    ? editRangeInstance(node, ownMeta, type) : undefined;
  const transitionValueEdits = (attribute, value) => {
    if (type !== "TransitionItem") return;
    const peers = transitionBoundaryEdits(parent, node, attribute);
    if (!peers.length && !(followsPath && ["startValue", "endValue"].includes(attribute))) return;
    return [{ node, attribute }, ...peers].flatMap(({ node, attribute }) => {
      const operations = [{ key: node.key, attribute, value }];
      const { type, path, startValue, endValue } = node.attrs;
      if (type === "XY" && path && ["startValue", "endValue"].includes(attribute)) {
        const start = motionFramePair(startValue), end = motionFramePair(endValue);
        const changed = motionFramePair(value);
        const offset = attribute === "startValue" ? motionFrameOffset(changed, end) : motionFrameOffset(start, changed);
        const nextPath = syncMotionEnd(path, offset, motionFrameOffset(start, end));
        if (nextPath !== path) operations.push({ key: node.key, attribute: "path", value: nextPath });
      }
      return operations;
    });
  };
  const updateNode = (attribute, value, baseline, basePreview) => {
    if (ownsItems && (attribute === "layout" || context.listLayout && ["lineItemCount", "lineItemCount2", "autoItemSize", "autoResizeItem"].includes(attribute))) {
      return stageListLayout(node, attribute, value);
    }
    if (type === "TransitionItem" && attribute === "tween" && transitionSupportsTween(node.attrs.type)) {
      return stageTransitionTween(parent, node, groupFlag(value));
    }
    const contentTypeChanged = attribute === "type" && value !== node.attrs.type && transitionContentTypes.has(value);
    const tupleEdits = type === "TransitionItem" && (contentTypeChanged
      ? { type: value, ...singleTransitionFields({ value: { Animation: "-,s", Visible: "true", Text: "", Icon: "" }[value] }) }
      : transitionTupleModeEdits(node.attrs, attribute, value));
    if (tupleEdits) {
      const before = draftState();
      let changed = false;
      for (const [name, next] of Object.entries(tupleEdits)) changed = prepareSet(node.key, name, next, undefined, false) || changed;
      if (changed) {
        recordDraft(before);
        if (attribute === "type") renderTree();
      }
      return changed;
    }
    if (attribute === "pivot") return setInspectorPivot(node, context.pivotTemplate, value);
    if (attribute === "size") return setInspectorSize(node, value, baseline, basePreview);
    if (node.tag === "group" && attribute === "colGap" && node.attrs.columnGap !== undefined) {
      const before = draftState();
      const gapChanged = prepareSet(node.key, "colGap", value, undefined, false);
      const aliasCleared = prepareSet(node.key, "columnGap", null, undefined, false);
      if (gapChanged || aliasCleared) recordDraft(before);
      return gapChanged || aliasCleared;
    }
    const transitionEdits = transitionValueEdits(attribute, value);
    if (transitionEdits) {
      const before = draftState();
      let changed = false;
      for (const { key, attribute, value } of transitionEdits) changed = prepareSet(key, attribute, value, undefined, false) || changed;
      if (!changed) return false;
      recordDraft(before);
      renderInspector();
      return true;
    }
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
  context.numberPreview = (attribute, value, baseline, basePreview) => {
    if (attribute === "size") return inspectorSizeEdits(node, value, baseline, basePreview);
    const transitionEdits = transitionValueEdits(attribute, value);
    if (transitionEdits) return transitionEdits;
    const operations = [{ key: node.key, attribute, value }];
    if (attribute === "pivot" && node.attrs.anchor === undefined && ["true", "1"].includes(context.pivotAnchor)) {
      operations.push({ key: node.key, attribute: "anchor", value: context.pivotAnchor });
    }
    return operations;
  };
  const writeMeta = (attribute, value, update = true) => {
    if (rangeEditor) return rangeEditor.write(attribute, value);
    if (valueNode === node && (treeItem || node.tag === "group" || attribute === "treeView" || type === "TransitionItem")) return updateNode(attribute, value);
    if (apiMetadata && (!ownMeta || ownMeta.key.endsWith(":draft"))) {
      return prepareSet(node.key, attribute, value, type, update);
    }
    return prepareSet(valueNode.key, attribute, value, undefined, update);
  };
  const updateMeta = (attribute, value) => {
    if (type === "Loader3D" && ["animation", "skin"].includes(attribute) && valueNode.attrs[attribute + "Name"] !== undefined) {
      const before = draftState();
      const changed = writeMeta(attribute, value, false);
      const resetAlias = writeMeta(attribute + "Name", null, false);
      if (changed || resetAlias) recordDraft(before);
      return changed || resetAlias;
    }
    if (type !== "Button" || extensionPart !== "instance" || attribute !== "controller") return writeMeta(attribute, value);
    const before = draftState();
    if (!writeMeta(attribute, value, false)) return false;
    const next = { ...valueNode, attrs: { ...valueNode.attrs, controller: value } };
    if (!fieldChoices(next, "page", context).some(([id]) => valueNode.attrs.page === id)) writeMeta("page", null, false);
    recordDraft(before);
    return true;
  };
  const metadataContext = { ...context, rangeEditor, numberPreview: (attribute, value) => {
    if (rangeEditor) return rangeEditor.edits(attribute, value);
    if (apiMetadata && (!ownMeta || ownMeta.key.endsWith(":draft"))) {
      return [{ key: node.key, attribute, value, adapter: type }];
    }
    return [{ key: valueNode.key, attribute, value }];
  } };
  if (type === "Loader3D") metadataContext.skeletonChoices = skeletonInspectorChoices(node);
  const instanceFields = owned?.kind === "component" ? exportedControllerSection(node, owned, canEdit, loadTemplate) : null;
  if (instanceFields && playSession) panels.push(instanceFields);
  const geometry = common.flatMap((attribute) => {
    if (attribute === "rotation" || (node.tag !== "group" && ["grayed", "touchable"].includes(attribute))) return [];
    if (attribute === "alpha") {
      const pair = element("div", "basic-field-pair");
      pair.append(propertyInput(node, "alpha", updateNode, context), propertyInput(node, "rotation", updateNode, context));
      return [pair];
    }
    if (attribute === "visible" && node.tag !== "group") {
      const flags = element("div", "inspector-checks");
      for (const [key, label, active] of [
        ["visible", t("Görünmez", "Invisible"), "false"],
        ["grayed", t("Pasif görünüm", "Grayed"), "true"],
        ["touchable", t("Etkileşime kapalı", "Untouchable"), "false"],
      ]) {
        const checked = [active, active === "true" ? "1" : "0"].includes(node.attrs[key]);
        flags.append(inspectorCheckbox(label, checked, canEdit, (next) => updateNode(key, next ? active : null)));
      }
      return [flags];
    }
    const control = propertyInput(node, attribute, updateNode, context);
    if (attribute === "size" && componentDefinition) {
      const fit = button(t("İçeriğe göre boyutlandır", "Fit size to content"), () => void fitComponentContent(node), null, "quiet");
      fit.disabled = !canEdit;
      return [control, fit];
    }
    if (attribute === "restrictSize" && !componentDefinition) {
      return [inspectorOptions(fieldLabels.restrictSize, [control])];
    }
    return attribute === "size" && aspectSizing ? [control, inspectorSizeOptions(node, canEdit, keepAspect, sourceSizing)] : [control];
  });
  if (geometry.length) panels.push(section(componentDefinition ? t("Bileşen", "Component") : t("Temel", "Basic"), geometry));
  const designFields = componentDefinition ? ["designImage", "designImageOffsetX", "designImageOffsetY", "designImageAlpha", "designImageLayer", "designImageForTest"] : [];
  const repeats = Object.hasOwn(node.attrs, "playTimes") && !Object.hasOwn(node.attrs, "repeat") ? "playTimes" : "repeat";
  const typedCue = type === "TransitionItem" && typedTransitionValues.has(node.attrs.type);
  const contentFrame = type === "TransitionItem" && transitionContentTypes.has(node.attrs.type);
  const defined = ownsItems ? listPropertyFields : node.tag === "group" ? groupPropertyFields(node.attrs) : type === "Action" && node.attrs.type === "play_transition"
    ? ["type", "fromPage", "toPage", "transition", repeats, "delay", "stopOnExit"]
    : typedCue || contentFrame ? ["type", "target", "time", "value", "label"]
      : type === "Graph" ? graphInspectorFields(node.attrs.type) : nativeFields?.[extensionPart] ?? propertyFields[type] ?? [];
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
  const extraFields = isDrawing ? ["tooltips", "customData", ...(componentDefinition ? ["showSound", "hideSound"] : [])] : [];
  const known = fieldsToRead.filter((attribute) => !effectFields.includes(attribute) &&
    (!(axisFrame || tupleFrame) || (curveTween ? attribute !== "value" : !["startValue", "endValue"].includes(attribute))) &&
    (type !== "TransitionItem" || attribute !== "tween" || transitionSupportsTween(node.attrs.type)) &&
    (!(tupleFrame && node.attrs.type === "Pivot") || (attribute !== "tween" && (curveTween || !["duration", "ease", "repeat", "yoyo"].includes(attribute)))) &&
    (attribute !== "path" || motionFrame) &&
    (attribute !== "customEase" || curveTween && node.attrs.ease === "Custom") &&
    (attribute !== "downEffectValue" || ["dark", "scale", "1", "2"].includes(valueNode.attrs.downEffect)));
  const compositeHost = extensionPart === "instance" && node.tag === type ? parent : node;
  const compositeTemplate = extensionPart === "instance" && (owned ?? referencedComponent(compositeHost));
  if (ownsItems) {
    panels.push(section(caption + t(" özellikleri", " properties"),
      listInspectorFields(node, known, updateNode, context, canEdit, editItems)));
  } else if (["Text", "RichText", "InputText"].includes(type)) {
    panels.push(...textInspectorPanels(valueNode, type, caption, updateMeta, metadataContext, canEdit));
  } else if (type === "Image") {
    panels.push(imageInspectorPanel(valueNode, updateMeta, metadataContext, canEdit));
  } else if (nativeFields && known.length) {
    const stack = element("div", "property-stack");
    const properties = section(caption + t(" özellikleri", " properties") +
      (extensionPart === "instance" ? t(" · örnek", " · instance") : ""), [stack]);
    const owner = current;
    const projectDefaults = catalog.settings?.Common ?? {};
    const inheritedDefaults = { titleColor: projectDefaults.textColor ?? "#000000", titleFontSize: String(projectDefaults.fontSize ?? 12) };
    if (type === "Button") Object.assign(inheritedDefaults, { sound: projectDefaults.buttonClickSound ?? "", volume: "100" });
    const display = ({ defaults = inheritedDefaults, input, mode } = {}) => {
      const fields = { ...metadataContext, extensionDefaults: defaults };
      const rows = [];
      for (const attribute of known) {
        if (type === "Button" && attribute === "page") continue;
        if (type === "Button" && attribute === "controller") rows.push(buttonConnection(valueNode, updateMeta, fields, canEdit));
        else if (compositeChecks.has(attribute)) rows.push(compositeCheck(valueNode, attribute, updateMeta,
          canEdit && !(attribute === "checked" && mode === "Common"), nativeExtensionDefault(valueNode, attribute, extensionPart)));
        else if (extensionPart === "instance" && (["titleColor", "titleFontSize"].includes(attribute) ||
          type === "Button" && ["sound", "volume"].includes(attribute))) {
          rows.push(compositeOverrideField(valueNode, attribute, updateMeta, fields, canEdit));
        } else rows.push(propertyInput(valueNode, attribute, updateMeta, fields));
      }
      if (type === "Label" && input) rows.push(button(t("Giriş ayarlarını aç", "Open input settings"),
        () => labelInputSettings(owner, node.key, updateMeta, fields, canEdit), "settings", "quiet"));
      if (type === "ComboBox" && extensionPart === "instance") rows.push(button(t("Liste öğelerini düzenle", "Edit list items"),
        () => openComboBoxItems(compositeHost.key), null, "quiet"));
      stack.replaceChildren(...rows);
    };
    display();
    if (compositeTemplate?.kind === "component" && ["Button", "Label", "ComboBox"].includes(type)) {
      compositeTemplateDefaults(compositeTemplate, loadTemplate).then((result) => {
        if (current === owner && stack.isConnected && !stack.contains(document.activeElement)) display(result);
      }).catch(() => {});
    }
    if (compositeTemplate?.kind === "component") properties.append(templateButton(compositeHost.key));
    panels.push(properties);
  } else if (known.length) {
    const fields = known.flatMap((attribute) => {
      if (node.tag === "group" && attribute === "mainGridIndex") return groupMainChildField(node, updateNode, context, canEdit);
      if (typedCue && attribute === "value") return transitionValueFields(node, root, parent, context);
      if (contentFrame && attribute === "value") return transitionContentFields(node, root, context, canEdit);
      if (axisFrame && ["value", "startValue", "endValue"].includes(attribute)) return transitionAxisFields(node, attribute, root, context, canEdit, updateNode);
      if (tupleFrame && ["value", "startValue", "endValue"].includes(attribute)) return transitionTupleField(node, attribute, context, canEdit, updateNode);
      if (type === "TransitionItem" && ["path", "customEase"].includes(attribute)) return transitionCurveField(node, attribute, canEdit);
      if (attribute === "color" && ["Loader", "MovieClip"].includes(type)) return imageTintFields(valueNode, updateMeta, metadataContext, canEdit);
      if (type === "Loader" && imageFillFields.includes(attribute)) {
        return propertyInput(valueNode, attribute, updateMeta, { ...metadataContext, fieldEditable: imageFillFieldEnabled(valueNode.attrs.fillMethod, attribute) });
      }
      return propertyInput(valueNode, attribute, updateMeta, metadataContext);
    });
    if (type === "Graph" && isEditablePolygon(valueNode.attrs.type)) fields.push(...polygonInspector(valueNode, canEdit));
    if (type === "Transition") fields.push(...transitionOptionFields(valueNode, canEdit));
    const properties = section(caption + t(" özellikleri", " properties"), fields);
    if (owned && owned.kind === "component") {
      const actions = element("div", "property-actions");
      actions.append(templateButton(node.key));
      properties.append(actions);
    }
    panels.push(properties);
  } else if (owned?.kind === "component") panels.push(section(t("Bileşen şablonu", "Component template"), [templateButton(node.key)]));
  if (!owned && (node.tag === "loader" || node.tag === "item" && list) && referenceResource(root, node)?.kind === "component") {
    panels.push(section(t("Bileşen şablonu", "Component template"), [templateButton(node.key)]));
  }
  const componentScroll = node.tag === "component" && node.attrs.overflow === "scroll";
  if (componentScroll) {
    const fields = componentDefinition ? ["scroll"] : ["scroll", "margin", "clipSoftness"];
    if (Number(node.attrs.scrollBarFlags) & 8) fields.push("pageController");
    panels.push(section(t("Kaydırma ayarları", "Scroll settings"), [
      ...fields.map((attribute) => propertyInput(node, attribute, updateNode, context)),
      ...scrollInspectorFields(node, updateNode, context, canEdit),
    ]));
  }
  if (instanceFields && !playSession) panels.push(instanceFields);
  const customProperties = node.key === "0" ? customPropertyDefinitions(root, canEdit) :
    owned?.kind === "component" ? customPropertyInstance(node, owned, canEdit, loadTemplate) : null;
  if (customProperties) panels.push(customProperties);
  if (designFields.length) panels.push(section(t("Tasarım referansı", "Design reference"),
    designFields.map((attribute) => propertyInput(node, attribute, updateNode, context))));
  const selectedGear = isControlGear(node.tag) ? node : null;
  const controlObject = selectedGear ? parent : node;
  const displayOwner = controlObject && findNode(root, controlObject.key.slice(0, controlObject.key.lastIndexOf(":")));
  if (controlObject?.attrs.id && displayOwner?.tag === "displayList" &&
      (controlObject.tag !== "group" || groupFlag(controlObject.attrs.advanced) || selectedGear)) {
    const reference = selectedGear ? referencedComponent(controlObject) : owned;
    const revision = current.revision;
    const path = current.path;
    const projectId = workspace.id;
    const resolveOwner = reference?.kind === "component" ? async () => ({ definition: (await loadTemplate(reference.path)).root }) :
      reference?.kind === "image" && !controlObject.attrs.size ? async () => {
        const { file } = await json(apiPath("/image-resource", { path: reference.path, resourceId: reference.id, rev: revision }));
        return { intrinsicSize: file.width > 0 && file.height > 0 ? `${file.width},${file.height}` : undefined };
      } : undefined;
    const gearTarget = (gear, tag) => !gear || gear.key.endsWith(":draft") ?
      { key: controlObject.key, adapter: tag } : { key: gear.key };
    const control = createControlPanel({
      node: controlObject, owner: root, controllers: context.controllers, identity: `${projectId}:${path}:${controlObject.attrs.id}`,
      preferredGear: selectedGear, canEdit, resolveOwner, defaults: catalog.settings?.Common,
      skeletonChoices: skeletonInspectorChoices(controlObject),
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
  const relations = relationsSection(node, root, canEdit && (node.tag !== "group" || groupFlag(node.attrs.advanced)));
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

  const scrollAttributes = ["scroll", "scrollBar", "scrollBarRes", "scrollBarMargin", "scrollBarFlags", "ptrRes"];
  const handledListAttributes = ownsItems ? [...listLayoutFields, "clipSoftness",
    ...(node.attrs.autoItemSize === undefined ? ["autoResizeItem"] : []),
    ...(isTreeList(node) ? treeSettingsFields : []), ...(node.attrs.overflow === "scroll" ? scrollAttributes : [])] : [];
  const handledScrollAttributes = componentScroll ? [...scrollAttributes, "margin", "clipSoftness",
    ...(Number(node.attrs.scrollBarFlags) & 8 ? ["pageController"] : [])] : [];
  const attrs = Object.keys(node.attrs).filter((key) => (!sourceSizing || key !== "aspect") &&
    !(componentDefinition && key === "extension" && node.attrs.extention === undefined) &&
    !(node.tag === "group" && known.includes("colGap") && key === "columnGap") &&
    !(ownsItems && known.includes("colGap") && node.attrs.colGap === undefined && key === "columnGap") &&
    ![...common, ...effectFields, ...extraFields, ...designFields, ...handledListAttributes, ...handledScrollAttributes].includes(key) &&
    (valueNode !== node || !known.includes(key)));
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
    const index = parent?.children.indexOf(node) ?? -1;
    const actions = element("div", "property-actions");
    const branch = treeItem ? treeBranch(treeItems, treeItem) : null;
    const siblings = treeItem ? treeItems.filter((row) => row.parent === treeItem.parent) : null;
    const order = siblings?.indexOf(treeItem) ?? index;
    const previous = siblings?.[order - 1];
    const following = siblings?.[order + 1];
    const move = (before) => structural(branch ? branch.map(({ item }) => ({ type: "move", key: item.key, before })) :
      { type: "move", key: source.key, before });
    const layer = parent?.tag === "displayList";
    const higher = layer && canvasGroupOrderEdits(root, source.key, groupScope, 1);
    const lower = layer && canvasGroupOrderEdits(root, source.key, groupScope, -1);
    const up = button(layer ? t("Öne getir", "Bring forward") : t("Yukarı taşı", "Move up"), () => layer ? structural(higher) :
      move(previous?.item.key ?? parent.children[index - 1].key), "up", "icon");
    const down = button(layer ? t("Arkaya gönder", "Send backward") : t("Aşağı taşı", "Move down"), () => layer ? structural(lower) : move(following ?
      treeItems[following.order + treeBranch(treeItems, following).length]?.item.key ?? null : parent.children[index + 2]?.key ?? null), "down", "icon");
    up.disabled = layer ? !higher.length : order <= 0 || source.tag === "displayList";
    down.disabled = layer ? !lower.length : order < 0 || order >= (siblings ?? parent.children).length - 1 || source.tag === "displayList";
    actions.append(up, down);
    const removeLabel = branch?.length > 1 ? t("Dalı kaldır", "Remove branch") : t("Öğeyi kaldır", "Remove item");
    if (source.tag !== "displayList") actions.append(button(removeLabel, () => {
      const message = branch?.length > 1 ? t("Seçili düğüm ve altındaki düğümler kaldırılacak.", "The selected node and its descendants will be removed.") :
        titleOf(source) + t(" bu bileşenden çıkarılacak.", " will be removed from this component.");
      dialog(removeLabel, [element("p", "", message),
        button(t("Kaldır", "Remove"), () => {
          $("dialog").close();
          if (layer) removeSelectedLayers([source.key]);
          else structural(branch ? branch.map(({ item }) => ({ type: "remove", key: item.key })) : { type: "remove", key: source.key });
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
  const canEdit = editable() && isCanvasEdit();
  const loadTemplate = previewComponentLoader(owner.revision);
  const canChange = () => current === owner && editable() && isCanvasEdit() && !busy && !opening;
  openListItemsDialog({ list, activeKey, canEdit,
    element, button, resourceFor: resourceFromUrl, thumbnail: (resource) => imageThumbnail(resource, owner.revision), pickResource,
    loadTemplate: ({ path }) => loadTemplate(path),
    library: canEdit ? { panel: $("packages-panel"), render: renderLibrary, resolve(path) {
      if (!canChange() || path === owner.path) return "";
      return nativeUrl(catalog.resources.find((item) => item.path === path && item.kind === "component" &&
        (!item.branch || item.branch === $("branch").value)));
    } } : undefined,
    async submit({ rows, defaultItem, autoClearItems, save: saveNow }) {
      if (!canChange()) {
        throw new Error(t("Bu liste farklı bir bileşen görünümünde açıldı.", "This list was opened in a different component view."));
      }
      const visible = findNode(effectiveRoot(), key);
      const edited = listItemOperations(visible, rows, xmlTag).length > 0;
      const before = draftState();
      if (edited) stageListRows(key, rows);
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
  const font = attribute === "font";
  const query = element("input", "field-input");
  query.type = "search";
  query.placeholder = t("Kaynak adı veya paket…", "Resource name or package…");
  query.setAttribute("aria-label", t("Kaynak ara", "Search resources"));
  const manual = element("input", "field-input");
  manual.value = value;
  manual.setAttribute("aria-label", font ? t("Yazı tipi adları veya kaynak adresi", "Font family names or resource address") : t("Kaynak adresi", "Resource address"));
  manual.placeholder = font ? t("Arial, Segoe UI veya ui://…", "Arial, Segoe UI or ui://…") : "ui://";
  const list = element("div", "dialog-list");
  const branch = $("branch").value || currentResource()?.branch || "";
  const revision = catalog.revision ?? historicalRevision ?? workspace?.revision;
  const designImage = attribute === "designImage";
  const kinds = attribute === "defaultItem" || attribute === "dropdown" ? ["component"] : font ? ["font"] :
    soundFields.includes(attribute) ? ["sound"] : designImage ? ["image"] :
      attribute === "skeletal" ? ["spine", "dragonbones"] : ["image", "movieclip", "component"];
  const eligible = catalog.resources.filter((resource) => kinds.includes(resource.kind.toLowerCase()) && (!resource.branch || resource.branch === branch));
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
  if (designImage) dialog(title, [query, list]);
  else {
    const actions = element("div", "dialog-actions");
    actions.append(button(font ? t("Yazı tipini kullan", "Use font") : t("Adresi kullan", "Use address"),
      () => { $("dialog").close(); select(manual.value.trim()); }, "check", "primary"));
    dialog(title, [query, list, manual, actions]);
  }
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
      if (source.path === current?.path || await openComponent(source.path)) selectHierarchyNode(source.key);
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
    componentType: draft.has("0:extention") || draft.has("0:extension") ? fairyObjectType(effectiveRoot()) : undefined,
    activeKey, selectedKeys, groupScope, collapsed, parentComponents, testValues, previewFit, zoom, objectViews, visibilityByScope, matrixInstance, matrixCardView,
    canvasOffset: canvasPan.offset(), canvasScroll: [viewport.scrollLeft, viewport.scrollTop],
    pages: playSession?.pages ?? pages, controllerView, mode: playSession?.mode ?? $("canvas-mode").value,
    controllerChanges: !playSession && controllerChangeOwner === current ? controllerChanges.slice() : [],
    transitionView: !playSession && stripMode === "transition" ? transitionStrip.captureView() : undefined,
    device: $("device").value, branch: $("branch").value, search: $("node-search").value,
  };
}

function restoreComponentView(view) {
  ({ draft, inserts, draftUndo, draftRedo, activeKey, selectedKeys, collapsed, parentComponents, testValues, previewFit, zoom, pages, controllerView } = view);
  groupScope = buildCanvasGroups(hasDraft() ? effectiveRoot() : current.root, view.groupScope).group?.attrs.id;
  controllerChangeOwner = current;
  controllerChanges = view.controllerChanges?.slice() ?? [];
  objectViews = view.objectViews ?? new Map();
  visibilityByScope = view.visibilityByScope;
  matrixInstance = view.matrixInstance;
  matrixCardView = view.matrixCardView;
  const transition = view.transitionView;
  timeline = transition?.applied ? { name: transition.name, time: transition.time, ...(transition.reverse && { reverse: true }) } : undefined;
  $("node-search").value = view.search;
  for (const [id, value] of [["device", view.device], ["branch", view.branch], ["canvas-mode", view.mode]]) {
    if ([...$(id).options].some((option) => option.value === value)) $(id).value = value;
  }
}

function restoreCanvasView({ canvasOffset, canvasScroll, transitionView }) {
  if (transitionView) {
    stripMode = "transition";
    if (refreshTimeline(undefined, false, transitionView.name)) {
      transitionStrip.restoreView(transitionView);
      const strip = $("preview-strip");
      strip.replaceChildren(transitionStrip.element);
      strip.hidden = false;
    }
  }
  if (Array.isArray(canvasOffset) && canvasOffset.length === 2 && canvasOffset.every(Number.isFinite)) canvasPan.restoreOffset(canvasOffset);
  if (Array.isArray(canvasScroll) && canvasScroll.length === 2 && canvasScroll.every(Number.isFinite)) $("canvas-viewport").scrollTo(...canvasScroll);
  canvasNotes.position();
  canvasPresence.position();
}

async function applyMatrixView(value, { internal = false } = {}) {
  if (typeof value !== "string" || !value) return false;
  let view;
  try { view = JSON.parse(value); } catch { return false; }
  const { controller, page, device, branch, scenario, target } = view ?? {};
  if (![...$("device").options].some((option) => option.value === device) ||
      ![...$("branch").options].some((option) => option.value === branch)) return false;
  let scene;
  const defaultView = controller === null && page === null;
  if (scenario !== undefined) {
    if (typeof scenario !== "string" || typeof target !== "string") return false;
    const owner = current, project = workspace, request = openId;
    const stillCurrent = () => owner === current && project === workspace && request === openId && (internal || !busy) && !youTrackProblem;
    try {
      const root = effectiveRoot();
      const load = previewComponentLoader(owner.revision);
      const source = catalog.revision === owner.revision ? catalog : await json(apiPath("/catalog", { rev: owner.revision }));
      if (!stillCurrent()) return false;
      const resource = source.resources.find(({ path }) => path === target);
      const planner = createMatrixScenes(source, resource?.packageName, branch,
        (path) => path === owner.path ? { ...owner, root } : load(path), { replay: { host: owner.path, scenario, target } });
      scene = await planner?.scene(target, scenario);
      if (!stillCurrent()) return false;
      if (scene?.editorPath !== owner.path || scene.editorView.scenario !== scenario) throw new Error(t("Senaryo bu sürümde bulunamadı.", "This scenario was not found in the current revision."));
    } catch (error) {
      if (stillCurrent()) status(error.message, true);
      return false;
    }
  } else if (!defaultView) {
    if (typeof controller !== "string" || !controller || typeof page !== "string") return false;
    const node = effectiveRoot().children.find(({ tag, attrs }) => tag === "controller" && attrs.name === controller);
    if (!readController(node).pages.some(({ id }) => id === page)) return false;
  }

  if (canvasLiveView.followedCanvas()) canvasLiveView.showOwn();
  finishDrag(null, true, false);
  stopPlay();
  pauseTimeline({ clearPreview: true, reset: true });
  $("canvas-mode").value = editable() ? "edit" : "preview";
  $("device").value = device;
  $("branch").value = branch;
  safeArea = { ...safeArea, mode: "device", orientation: "", show: true };
  pages = new Map();
  controllerChanges = [];
  controllerView = {};
  previewInteractions.clear();
  const views = new Map(scene?.options.objectVisibility);
  for (const [id, { locked }] of objectViews) if (locked !== undefined) views.set(id, { ...views.get(id), locked });
  objectViews = views;
  visibilityByScope = new Map(scene?.options.visibilityByScope);
  visibilityByScope.delete("root");
  matrixInstance = scene?.previewInstance;
  if (scene) {
    for (const [name, id] of scene.options.pages) selectControllerPage(name, id);
    for (const [name, selection, button, scope] of scene.options.controllerSteps) selectControllerPage(name, selection.value, button, scope);
    activeKey = scene.targetKey ?? "0";
    selectedKeys = new Set([activeKey]);
    status(scene.name);
  } else if (!defaultView) selectControllerPage(controller, page);
  stripMode = "";
  $("preview-strip").hidden = true;
  groupScope = undefined;
  previewFit = true;
  canvasPan.reset();
  matrixCardView = JSON.stringify(scene ? { scenario, target, device, branch } : { controller, page, device, branch });
  return true;
}

async function openCurrentMatrixView(matrixView) {
  const owner = current;
  const request = ++openId;
  const finishingNumber = finishNumberEdit(true, false);
  if (finishingNumber?.then) await finishingNumber;
  if (request !== openId || owner !== current || busy || opening || youTrackProblem) return;
  if (!await applyMatrixView(matrixView) || request !== openId || owner !== current || busy || opening || youTrackProblem) return;
  updateBackLink();
  updateDeviceArrows();
  updateWorkspaceLinks();
  renderLibrary(true);
  renderTree();
  renderInspector();
  updateActions();
  await drawPreview();
}

async function openComponent(path, { revision = historicalRevision ?? workspace?.revision, preserve = false, internal = false, matrixView, selectionRoot } = {}) {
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
    const metadata = loadEditorMetadata(metadataPath, revision);
    const [snapshot, objects] = await Promise.all([loadComponent(path, revision, { direct: true }), metadata]);
    if (request !== openId) return false;
    if (oldPath !== path && current && openComponents.has(oldPath)) openComponents.set(oldPath, captureComponentView());
    const savedView = !preserve && saved?.hash === snapshot.hash ? saved : null;
    if (preserve && current?.path === path && current.hash !== snapshot.hash) {
      const remap = remapDisplayKeys(selectionRoot ?? current.root, snapshot.root);
      activeKey = remap(activeKey) ?? "0";
      selectedKeys = new Set([...selectedKeys].map(remap).filter(Boolean));
      collapsed = new Set([...collapsed].map(remap).filter(Boolean));
    }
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
      visibilityByScope = undefined;
      matrixInstance = undefined;
      matrixCardView = undefined;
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
      groupScope = undefined;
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
    if (oldPath !== path) status();
    const matrixApplied = !preserve && matrixView && await applyMatrixView(matrixView, { internal });
    if (request !== openId) return false;
    const visibleRoot = hasDraft() ? effectiveRoot() : current.root;
    if (groupScope && !buildCanvasGroups(visibleRoot, groupScope).group) groupScope = undefined;
    if (!findNode(visibleRoot, activeKey)) activeKey = "0";
    selectedKeys = new Set([...selectedKeys].filter((key) => findNode(visibleRoot, key)));
    selectedKeys.add(activeKey);
    openComponents.set(path, null);
    $("preview-states").disabled = false;
    $("safe-area").disabled = false;
    $("transitions").disabled = !visibleRoot.children.some((node) => node.tag === "transition");
    updateBackLink();
    updateDeviceArrows();
    updateWorkspaceLinks();
    renderLibrary(true);
    renderTree();
    renderInspector();
    renderComponentTabs();
    updateActions();
    renderStates();
    // The saved scroll range is available once the component is drawn at its saved zoom.
    if (await drawPreview() && request === openId && current === snapshot && savedView && !matrixApplied) restoreCanvasView(savedView);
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

async function refreshCatalog(revision, stillCurrent, prefetched) {
  const next = prefetched ?? await json(apiPath("/catalog", { rev: revision }));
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
    visibilityByScope: view.visibilityByScope && Array.from(view.visibilityByScope, ([scope, items]) => [scope, [...items]]),
    pages: [...view.pages], controllerView: storeEditorControllerView(view.controllerView, view.pages) };
}

function readComponentView(view) {
  const unpack = (state) => ({ draft: new Map(state.draft), inserts: new Map(state.inserts) });
  const pageEntries = Array.isArray(view.pages) ? view.pages : Object.entries(view.pages ?? {});
  const pages = new Map(pageEntries);
  return { ...view, ...unpack(view), draftUndo: view.draftUndo.map(unpack), draftRedo: view.draftRedo.map(unpack),
    selectedKeys: new Set(view.selectedKeys), collapsed: new Set(view.collapsed), objectViews: new Map(view.objectViews),
    visibilityByScope: view.visibilityByScope && new Map(view.visibilityByScope.map(([scope, items]) => [scope, new Map(items)])),
    pages, controllerView: readEditorControllerView(view.controllerView, pages) };
}

function switchLanguage(next) {
  if (busy || opening || youTrackProblem) { $("language").value = locale; return; }
  if (!workspace || !current) {
    reloadLanguage(next, { workspace: workspace?.id, path: null, rev: null, resume: null });
    return;
  }
  const token = browserUUID();
  try {
    sessionStorage.setItem(languageResumeKey, JSON.stringify({
      token, subject: youTrackSubject, workspace: workspace.id, path: current.path, active: storeComponentView(captureComponentView()),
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
    return view?.active && view.token === token && view.subject === youTrackSubject && view.workspace === project.id && view.path === path ? view : null;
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
  updateWorkspaceLinks();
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

function updateWorkspaceLinks() {
  const address = new URL(location.href);
  const values = { workspace: workspace?.id, path: current?.path, rev: workspace && historicalRevision,
    matrixView: current && matrixCardView };
  for (const [key, value] of Object.entries(values)) {
    if (value == null) {
      if (address.searchParams.has(key)) address.searchParams.delete(key);
    } else if (address.searchParams.get(key) !== String(value)) address.searchParams.set(key, value);
  }
  if (address.href !== location.href) history.replaceState(history.state, "", address);
  if (!workspace) return;
  const query = new URLSearchParams({ workspace: workspace.id });
  if (actors.has("lang")) query.set("lang", locale);
  if (historicalRevision !== null) query.set("rev", historicalRevision);
  if (!youTrackSession) {
    if (actor) query.set("user", actor);
    if (role) query.set("role", role);
  }
  for (const [key, value] of Object.entries({ package: currentResource()?.packageName, branch: $("branch").value })) {
    if (value) query.set(key, value);
  }
  $("screen-board").href = "fairy-board.html?" + query;
  if (current?.path) query.set("component", current.path);
  if ($("device").value) query.set("device", $("device").value);
  $("controller-matrix").href = "fairy-matrix.html?" + query;
}

async function openWorkspace(project, requestedPath, requestedRevision, pendingCatalog, matrixView) {
  if (!permitLeave()) return;
  setBusy(true);
  try {
    if (workspace?.id !== project.id) {
      const sameFamily = workspace && (workspace.branchRootId ?? workspace.id) === (project.branchRootId ?? project.id);
      canvasLiveView.moveFollowToBranch(sameFamily ? project.id : undefined);
      publishedCanvas = undefined;
    }
    if (youTrackSession && project.role) role = project.role === "editor" ? "editor" : "viewer";
    workspace = project;
    current = undefined;
    matrixCardView = undefined;
    ++openId;
    ++renderId;
    cancelPreviewRender($("scene"));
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
    componentCache = new Map();
    editorMetadataCache = new Map();
    clearDraft(); undo = []; redo = [];
    $("scene").replaceChildren();
    canvasPresence.refresh();
    $("project-name").textContent = project.name;
    const candidate = await pendingCatalog;
    const expectedRevision = historicalRevision ?? project.revision;
    const prefetched = candidate?.value?.workspaceId === project.id && candidate.value.revision === expectedRevision &&
      candidate.subject === (youTrackSubject ?? null) ? candidate.value : undefined;
    if (historicalRevision !== null) {
      catalog = prefetched ?? await json(apiPath("/catalog", { rev: historicalRevision }));
      renderCatalogFilters();
    } else await refreshCatalog(project.revision, undefined, prefetched);
    $("landing").hidden = true;
    $("workspace").hidden = false;
    canvasPresence.refresh();
    for (const id of ["revision", "versions", "settings", "save", "download", "screen-board", "controller-matrix", "workspace-branches"]) $(id).hidden = false;
    showWorkspaceControls();
    const entry = defaultProjectComponent(catalog, requestedPath);
    if (entry?.branch) $("branch").value = entry.branch;
    const languageView = languageResume(project, requestedPath);
    const savedDraft = languageView?.active.draft.length || languageView?.active.inserts.length;
    if (entry) await openComponent(entry.path, {
      internal: true,
      revision: savedDraft && entry.path === requestedPath ? languageView.active.revision : undefined,
      matrixView: entry.path === requestedPath && !languageView ? matrixView : undefined,
    });
    else { updateWorkspaceLinks(); renderComponentTabs(); }
    status(t("Revizyon ", "Revision ") + (historicalRevision ?? workspace.revision) + t(" açıldı.", " opened."));
    await restoreLanguageView(languageView);
  } catch (error) { showStartError(error); }
  finally { setBusy(false); }
}

function showStartError(error) {
  if (error === youTrackProblem) return;
  $("start-error").textContent = error.message || String(error);
  $("start-error").hidden = false;
}

function showWorkspaceControls() {
  for (const id of ["save", "add-node", "new-component", "move-tool"]) $(id).hidden = role === "viewer";
  paintWorkspaceView();
}

function paintWorkspaceView() {
  const control = $("workspace-view");
  control.hidden = !workspace || !(workspace.canManageView || workspace.sourceWorkspaceId);
  if (control.hidden) return;
  const visible = workspace.teamVisible !== false;
  const label = visible ? t("Ekip görünümü açık", "Team View is on") : t("Ekip görünümü kapalı", "Team View is off");
  if (control.title !== label) {
    control.title = label;
    control.setAttribute("aria-label", label);
    control.setAttribute("aria-pressed", String(visible));
    control.replaceChildren(icon(visible ? "eye" : "hidden"));
  }
}

function syncWorkspaceView(project) {
  if (!project || workspace?.id !== project.id) return;
  const changed = (workspace.teamVisible !== false) !== (project.teamVisible !== false);
  workspace.teamVisible = project.teamVisible;
  workspace.canManageView = project.canManageView;
  paintWorkspaceView();
  if (changed) {
    canvasPresence.refresh();
    if (project.teamVisible !== false) {
      if (current && [...openComponents.values()].some(tabHasDraft)) void drawPreview();
      else queueLiveCanvas();
    }
  }
}

function workspaceSummary(project) {
  return [t("Revizyon ", "Revision ") + project.revision,
    project.creatorName,
    project.sourceWorkspaceId ? t("Oluşturulduğu dal ", "Created from ") +
      (project.sourceWorkspaceName || project.sourceWorkspaceId) + " · R" + project.sourceRevision : null,
    project.teamVisible === false ? t("Ekip görünümü kapalı", "Team View off") : null].filter(Boolean).join(" · ");
}

async function showWorkspaceBranches() {
  const owner = workspace;
  if (!owner) return;
  try {
    const { workspaces } = await json(workspacesUrl(owner.id));
    if (workspace !== owner) return;
    const byId = new Map(workspaces.map((item) => [item.id, item]));
    const family = (project) => {
      if (project.branchRootId) return project.branchRootId;
      while (byId.has(project.sourceWorkspaceId)) project = byId.get(project.sourceWorkspaceId);
      return project.id;
    };
    const root = family(owner);
    const branches = workspaces.filter((project) => family(project) === root);
    const list = element("div", "workspace-branch-list");
    for (const branch of branches) {
      const row = element("div", "workspace-branch-row");
      row.dataset.branchId = branch.id;
      const item = button(branch.name, () => {
        if (workspace !== owner || branch.id === owner.id) return;
        $("dialog").close();
        void openWorkspace(branch, current?.path);
      }, "folder", "quiet");
      item.append(element("small", "muted", workspaceSummary(branch)));
      item.disabled = branch.id === owner.id;
      if (branch.id === owner.id) item.setAttribute("aria-current", "true");
      row.append(item);
      if (role !== "viewer" && branch.canDeleteBranch) {
        const remove = button(t("Dalı sil", "Delete branch"), () => {
          if (workspace !== owner) return;
          const feedback = element("p", "muted");
          feedback.setAttribute("role", "status");
          const confirm = button(t("Dalı sil", "Delete branch"), async () => {
            if (workspace !== owner || confirm.disabled || busy || opening) return;
            if (branch.id === owner.id && hasOpenDrafts()) {
              feedback.textContent = t("Bu dalda açık taslaklar var. Önce değişiklikleri kaydedin veya taslakları kapatın.",
                "This branch has open drafts. Save the changes or close the drafts first.");
              return;
            }
            confirm.disabled = true;
            try {
              await json("/api/workspaces/" + encodeURIComponent(branch.id), {}, "DELETE");
              if (workspace !== owner) return;
              if (branch.id === owner.id) {
                const fallback = byId.get(root) ?? branches.find((project) => project.id !== branch.id);
                $("dialog").close();
                if (fallback) await openWorkspace(fallback, current?.path);
                else $("projects").click();
              } else await showWorkspaceBranches();
            } catch (error) { feedback.textContent = error.message; }
            finally { confirm.disabled = false; }
          }, "delete", "secondary");
          confirm.dataset.branchConfirmDelete = branch.id;
          const cancel = button(t("Vazgeç", "Cancel"), showWorkspaceBranches, undefined, "quiet");
          const actions = element("div", "dialog-actions");
          actions.append(cancel, confirm);
          dialog(t("Dalı sil", "Delete branch"), [
            element("p", "", t(`“${branch.name}” dalını silmek istediğinize emin misiniz?`,
              `Delete the “${branch.name}” branch?`)),
            element("p", "muted", t("Bu daldan oluşturulan diğer dallar kullanılmaya devam eder.",
              "Other branches created from this branch remain available.")), feedback, actions,
          ]);
        }, "delete", "quiet");
        remove.dataset.branchDelete = branch.id;
        row.append(remove);
      }
      list.append(row);
    }
    const content = [list];
    if (role !== "viewer") {
      const form = element("form", "workspace-branch-create");
      const source = options(branches.map((project) => [project.id, project.name]), owner.id, t("Kaynak dal", "Source branch"));
      source.id = "workspace-branch-source";
      const name = element("input");
      name.id = "workspace-branch-name";
      name.required = true;
      name.maxLength = 120;
      name.placeholder = t("Örn. Envanter düzenlemesi", "e.g. Inventory revision");
      const create = element("button", "button primary", t("Yeni dal oluştur", "Create branch"));
      create.id = "workspace-branch-create";
      create.type = "submit";
      const description = element("p", "muted");
      const sourceRevision = () => source.value === owner.id ? historicalRevision ?? owner.revision : byId.get(source.value)?.revision;
      const describeSource = () => {
        const project = byId.get(source.value);
        description.textContent = t(`“${project.name}” dalının kaydedilmiş R${sourceRevision()} sürümünden oluşturulur.`,
          `Created from the saved R${sourceRevision()} revision of “${project.name}”.`);
      };
      source.addEventListener("change", describeSource);
      describeSource();
      const feedback = element("p", "muted");
      feedback.setAttribute("role", "status");
      form.append(element("h3", "", t("Yeni çalışma dalı", "New workspace branch")),
        field(t("Kaynak dal", "Source branch"), source), description, field(t("Yeni dalın adı", "New branch name"), name), create, feedback);
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        if (workspace !== owner || create.disabled || busy || opening || !name.value.trim() || !byId.has(source.value)) return;
        create.disabled = true;
        source.disabled = true;
        try {
          const created = await json("/api/workspaces/" + encodeURIComponent(source.value) + "/copy",
            { name: name.value.trim(), revision: sourceRevision() });
          if (workspace === owner && form.isConnected) {
            await showWorkspaceBranches();
            status(t(`“${created.name}” dalı oluşturuldu.`, `Created branch “${created.name}”.`));
          }
        } catch (error) { feedback.textContent = error.message; }
        finally { create.disabled = source.disabled = false; }
      });
      content.push(form);
    }
    dialog(t("Çalışma dalları", "Workspace branches"), content);
  } catch (error) { status(error.message, true); }
}

function rememberYouTrackSession(session) {
  youTrackSession = true;
  youTrackSubject = session.subject;
  role = session.role === "editor" ? "editor" : "viewer";
  const address = new URL(location.href);
  address.searchParams.delete("role");
  address.searchParams.delete("user");
  if (address.href !== location.href) history.replaceState(history.state, "", address);
}

function repaintYouTrackPermissions() {
  showWorkspaceControls();
  renderTree();
  renderStates();
  renderInspector();
  updateActions();
}

function syncYouTrackRole(nextRole) {
  if (!youTrackSession || nextRole === role || (nextRole !== "viewer" && nextRole !== "editor")) return;
  if (nextRole === "viewer") {
    finishNumberEdit(true);
    finishDrag(undefined, true);
    resetLiveInteractions();
  }
  role = workspace.role = nextRole;
  youTrackGeneration++;
  canvasPresence.refresh({ roleChanged: true });
  repaintYouTrackPermissions();
  if (role === "editor") queueLiveCanvas();
  status(role === "viewer" ? t("YouTrack düzenleme yetkisi kaldırıldı.", "YouTrack edit access was removed.")
    : t("YouTrack düzenleme yetkisi etkin.", "YouTrack edit access is active."));
}

const workspacesUrl = (id) => "/api/workspaces" + (id ? "?" + new URLSearchParams({ workspace: id }) : "");

let reconnectYouTrackQueued = false;
async function reconnectYouTrack() {
  if (!youTrackProblem || document.hidden) return;
  const button = $("youtrack-reconnect");
  if (button.disabled) {
    reconnectYouTrackQueued = true;
    return;
  }
  button.disabled = true;
  const feedback = $("youtrack-session-status");
  feedback.textContent = t("YouTrack oturumu doğrulanıyor…", "Checking your YouTrack session…");
  feedback.hidden = false;
  const workspaceId = workspace?.id;
  const id = workspaceId ?? actors.get("workspace");
  const expectedSubject = youTrackSubject;
  const generation = youTrackGeneration;
  try {
    const response = await api(workspacesUrl(id), { checkYouTrack: true, signal: AbortSignal.timeout(5000) });
    const data = await response.json();
    if (workspace?.id !== workspaceId || youTrackGeneration !== generation || youTrackSubject !== expectedSubject) return;
    const { youTrack, workspaces } = data;
    if (!matchesYouTrackSubject(youTrack, expectedSubject, id)) {
      throw new Error(t("Devam etmek için Atölye’yi önceki YouTrack hesabınızla açın.", "Open Atölye with your previous YouTrack account to continue."));
    }
    const project = workspaces.find((item) => item.id === id);
    if (id && !project) throw new Error(t("Bu çalışma alanına erişilemiyor.", "This workspace is unavailable."));
    const previousRole = role;
    const followTarget = youTrackFollowTarget;
    youTrackFollowTarget = undefined;
    rememberYouTrackSession(youTrack);
    youTrackProblem = undefined;
    youTrackGeneration++;
    $("youtrack-session-notice").hidden = true;
    feedback.hidden = true;
    $("start-error").hidden = true;
    updateActions();
    if (!current || $("workspace").hidden) {
      await listWorkspaces(true, data);
      return;
    }
    workspace.role = role;
    syncWorkspaceView(project);
    if (role !== previousRole) repaintYouTrackPermissions();
    canvasPresence.refresh();
    canvasLiveView.restoreFollow(followTarget);
    queueLiveCanvas();
    void canvasNotes.refresh();
    status(t("YouTrack oturumu yeniden bağlandı.", "YouTrack session reconnected."));
    teamRevisionNotice = undefined;
    void refreshTeamRevision(project.revision);
  } catch (error) {
    if (youTrackProblem) feedback.textContent = error.message || t("YouTrack oturumu doğrulanamadı.", "Could not verify your YouTrack session.");
    else status(error.message, true);
  } finally {
    button.disabled = false;
    if (reconnectYouTrackQueued) {
      reconnectYouTrackQueued = false;
      void reconnectYouTrack();
    }
  }
}

async function listWorkspaces(fromUrl = false, recovered) {
  try {
    const requested = workspace?.id ?? (fromUrl ? actors.get("workspace") : undefined);
    const workspaces = recovered ?? json(workspacesUrl(requested));
    const revision = Number(actors.get("rev"));
    const pendingCatalog = fromUrl && !recovered && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(requested ?? "") ?
      api(`/api/workspaces/${requested}/catalog` + (Number.isSafeInteger(revision) && revision > 0 ? `?rev=${revision}` : ""),
        { speculative: true }).then(async (response) => ({
        value: await response.json(), subject: response.headers.get("X-Atolye-Subject"),
      })).catch(() => undefined) : undefined;
    const data = await workspaces;
    if (data.youTrack) rememberYouTrackSession(data.youTrack);
    const canImport = !youTrackSession && role !== "viewer";
    $("import-folder").hidden = !canImport;
    $("import-resource").hidden = !canImport;
    nativePublish = Boolean(data.nativePublish);
    nativeLua = Boolean(data.nativeLua);
    nativeColorSpace = data.nativeColorSpace;
    const cards = data.workspaces.map((project) => projectCard(project.name, workspaceSummary(project), () => openWorkspace(project)));
    if (canImport && data.preset && !data.preset.imported && !data.workspaces.some((project) => project.name === data.preset.name)) {
      cards.unshift(projectCard(data.preset.name, t("FairyGUI kaynağını içe aktar", "Import FairyGUI source"), importPreset));
    }
    if (!cards.length) cards.push(element("p", "empty-note", canImport
      ? t("İlk proje için .fairy dosyasını içeren kaynak klasörünü seç.", "To open your first project, choose the source folder that contains the .fairy file.")
      : t("Erişebildiğiniz bir FairyGUI çalışma alanı bulunamadı.", "No FairyGUI workspaces are available to your account.")));
    $("project-cards").replaceChildren(...cards);
    if (fromUrl) {
      const linked = data.workspaces.find((project) => project.id === requested);
      if (linked) await openWorkspace(linked, actors.get("path"), revision, pendingCatalog, actors.get("matrixView"));
    }
    return data;
  } catch (error) { showStartError(error); }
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
  uploading(true, t("Proje dosyaları indeksleniyor…", "Indexing project files…"));
  try { await openWorkspace(await json("/api/workspaces/import-source", {})); }
  catch (error) { showStartError(error); }
  finally { uploading(false); }
}

async function importFolder(event) {
  const files = Array.from(event.target.files || []);
  event.target.value = "";
  if (!files.length) return;
  const entries = files.map((file) => [file.webkitRelativePath.split("/").slice(1).join("/"), file]);
  if (entries.filter(([path]) => /^[^/]+\.fairy$/i.test(path)).length !== 1) {
    showStartError(new Error(t("Kökünde bir .fairy dosyası bulunan proje klasörünü seç.", "Choose the project folder with a .fairy file at its root.")));
    return;
  }
  const accepted = entries.filter(([path]) => /^(?:assets(?:_[^/]+)?|settings|plugins|\.objs\/metas)\//.test(path) || /^[^/]+\.fairy$/i.test(path) || path === ".objs/fonts.json");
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
        if (operation.type === "childOrder") return operation.order.some(unstable);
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
  if (!operations.length || busy || opening || youTrackProblem || !editable()) return false;
  setBusy(true);
  try {
    const edited = { path, hash, operations };
    const signature = JSON.stringify([workspace.id, revision, message, edited, referenceChanges]);
    const plan = () => referenceChanges.length ? controllerSaveRequest(edited, message, referenceChanges) :
      { baseRevision: revision, message, files: [edited] };
    const prepare = async () => {
      retrySave = { signature, mutationId: browserUUID(), request: await plan() };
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
    const selectionRoot = path === current?.path && nodeInsertions().length ? effectiveRoot() : undefined;
    if (path === current?.path) clearDraft();
    workspace.revision = response.revision;
    try {
      await refreshCatalog(workspace.revision);
      if (current) await openComponent(current.path, { preserve: true, internal: true, revision: hasDraft() ? current.revision : undefined, selectionRoot });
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
  if (canvasNudge && !(await waitForCanvasNudge())) return;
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
    const structural = (state) => controllerEdits(state).length || removalEdits(state).length || listItemDrafts(state).length ||
      childOrderDrafts(state).length || nodeInsertions(state).length;
    if (structural(before.draft) || structural(draft) || [...before.inserts.values(), ...inserts.values()].some(({ tag }) => tag === "item")) refreshControllerTree();
    else if ([...before.draft.values(), ...draft.values()].some(({ attribute }) =>
      ["name", "treeView", "level", "isFolder", "type", "tween"].includes(attribute))) renderTree();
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
      mutationId: browserUUID(),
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
  if (!current || busy || opening || youTrackProblem) return;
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
  if (!current || busy || opening || !editable() || !isCanvasEdit()) return false;
  const operations = Array.isArray(operation) ? operation : [operation];
  if (!operations.length) return false;
  const first = operations[0];
  const root = effectiveRoot();
  const before = draftState();
  if (operations.length === 1 && first.type === "insert") {
    if (!stageNodeInsertion(root, first)) return false;
  } else if (operations.every(({ type }) => type === "move")) {
    const parent = findNode(root, first.key.slice(0, first.key.lastIndexOf(":")));
    if (!parent || !stageChildOrder(parent, operations)) return false;
  } else if (operations.every(({ type, key }) => type === "remove" && findNode(root, key) && key !== "0")) {
    removeDraftNodes(root, operations.map(({ key }) => key));
  } else {
    return false;
  }
  refreshControllerTree();
  renderInspector();
  recordDraft(before);
  return true;
}

function rememberChildOrder(key, order) {
  const initial = (draftSourceNode(key)?.children ?? []).map(({ key }) => key);
  initial.push(...nodeInsertions().filter((entry) => entry.key === key).map(({ node }) => node.key));
  const retained = new Set(order);
  const natural = initial.filter((childKey) => retained.has(childKey));
  const id = "child-order:" + key;
  if (natural.length === order.length && natural.every((childKey, index) => childKey === order[index])) draft.delete(id);
  else draft.set(id, { type: "childOrder", key, order });
}

function stageNodeInsertion(root, { key, xml, before }) {
  const parent = findNode(root, key);
  if (!parent) return false;
  const order = parent.children.map(({ key }) => key);
  const index = before == null ? order.length : order.indexOf(before);
  if (index < 0) return false;
  let fragment;
  try { fragment = parseXml(xml); }
  catch (error) { status(error.message, true); return false; }
  function add(parentKey, { tag, attrs, children }) {
    const node = { key: parentKey + ":node-" + newNodeId(), tag, attrs, children: [] };
    draft.set("insert:" + node.key, { type: "insertNode", key: parentKey, node });
    for (const child of children) add(node.key, child);
    return node.key;
  }
  if (fragment.tag === "item" && (parent.tag === "list" || isTreeList(parent))) {
    const rows = readListItems(parent);
    const row = { key: key + ":row-" + newNodeId(), attrs: fragment.attrs, properties: [] };
    const rowIndex = before == null ? rows.length : rows.findIndex(({ key }) => key === before);
    if (rowIndex < 0) return false;
    rows.splice(rowIndex, 0, row);
    stageListRows(key, rows);
  } else if (parent.tag === "ComboBox" && key.endsWith(":draft")) {
    const owner = key.slice(0, key.lastIndexOf(":"));
    add(owner, { ...parent, children: [fragment] });
    inserts.delete(owner + ":ComboBox");
  } else {
    order.splice(index, 0, add(key, fragment));
    rememberChildOrder(key, order);
  }
  return true;
}

function stageListRows(key, rows) {
  const source = draftSourceNode(key);
  const keys = new Set(readListItems(source).flatMap(({ key, properties }) => [key, ...properties.map(({ key }) => key)]));
  for (const [id, operation] of draft) {
    if (operation.type === "set" && keys.has(operation.key)) draft.delete(id);
  }
  if (listItemOperations(source, rows, xmlTag).length) draft.set(listDraftKey(key), { type: "listItems", key, rows: structuredClone(rows) });
  else draft.delete(listDraftKey(key));
}

function removeDraftNodes(root, keys) {
  const lists = new Map();
  for (const key of keys) {
    const node = findNode(root, key);
    const parent = findNode(root, key.slice(0, key.lastIndexOf(":")));
    if (node?.tag === "item" && (parent?.tag === "list" || isTreeList(parent))) {
      if (!lists.has(parent)) lists.set(parent, new Set());
      lists.get(parent).add(key);
    } else removeDraftNode(key);
  }
  for (const [list, removed] of lists) stageListRows(list.key, readListItems(list).filter(({ key }) => !removed.has(key)));
}

function removeDraftNode(key) {
  if (inserts.get(key)?.childKey === key) {
    inserts.delete(key);
    return;
  }
  if (!draft.has("insert:" + key)) {
    draft.set("remove:" + key, { type: "remove", key });
    return;
  }
  const inside = (other) => other === key || other?.startsWith(key + ":");
  for (const [id, entry] of draft) if (inside(entry.node?.key ?? entry.key)) draft.delete(id);
  for (const [id, entry] of inserts) if (inside(entry.key)) inserts.delete(id);
  const parent = key.slice(0, key.lastIndexOf(":"));
  const order = draft.get("child-order:" + parent)?.order;
  if (order) rememberChildOrder(parent, order.filter((entry) => entry !== key));
}

function stageChildOrder(parent, moves) {
  const movesByKey = new Map(moves.map((move) => [move.key, move]));
  const original = parent.children.map(({ key }) => key);
  const known = new Set(original);
  if (moves.some(({ key, before }) => !known.has(key) ||
      (before !== null && (!known.has(before) || movesByKey.has(before))))) return false;
  const order = [];
  const fragments = new Map();
  for (const { key, before } of moves) {
    if (!fragments.has(before)) fragments.set(before, []);
    fragments.get(before).push(key);
  }
  for (const childKey of original) {
    if (!movesByKey.has(childKey)) order.push(...(fragments.get(childKey) ?? []), childKey);
  }
  order.push(...(fragments.get(null) ?? []));
  if (order.every((key, index) => key === original[index])) return false;
  if (parent.tag === "list" || isTreeList(parent)) {
    const rows = new Map(readListItems(parent).map((row) => [row.key, row]));
    stageListRows(parent.key, order.filter((key) => rows.has(key)).map((key) => rows.get(key)));
  } else rememberChildOrder(parent.key, order);
  return true;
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

function removeSelectedLayers(keys = selectedKeys) {
  if (!current || busy || opening || !editable() || !isCanvasEdit()) return;
  const root = effectiveRoot();
  const display = child(root, "displayList");
  const layers = display?.children ?? [];
  const selected = new Set();
  for (const key of keys) {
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
  const remove = ({ key }) => removeDraftNode(key);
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
  for (const attribute of ["mask", "hitTest"]) {
    if (ids.has(root.attrs[attribute])) prepareSet(root.key, attribute, null, undefined, false);
  }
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
  removeDraftNodes(root, Array.from(selected, ({ key }) => key));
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

function changeCanvasGroup(command) {
  if (!current || busy || opening || !editable() || !isCanvasEdit()) return;
  const root = effectiveRoot();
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
  const before = draftState();
  const insertion = operations.find(({ type }) => type === "insert");
  if (insertion && !stageNodeInsertion(root, insertion)) return;
  for (const { type, key, attribute, value } of operations) {
    if (type === "set") prepareSet(key, attribute, value, undefined, false);
    else if (type === "remove") removeDraftNode(key);
  }
  const keys = (child(effectiveRoot(), "displayList")?.children ?? [])
    .filter((node) => nextSelection.includes(node.attrs.id)).map(({ key }) => key);
  if (!keys.length) keys.push("0");
  selectedKeys = new Set(keys);
  activeKey = keys.at(-1);
  refreshControllerTree();
  renderInspector();
  recordDraft(before);
}

function canvasGroupTarget(groups, key) {
  const node = groups.pick(key);
  if (node && !objectLocked(groups.drawableOf(key)?.attrs.id) && !objectLocked(node.attrs.id)) return node;
}

function canvasGroupLayer(art, layer, groups) {
  const key = layer?.dataset.fairyKey;
  const node = canvasGroupTarget(groups, key);
  return node && (node.key === key ? layer : art.querySelector(`[data-fairy-key="${CSS.escape(node.key)}"]`));
}

function canvasLayersAt(event, art, groups, hits = document.elementsFromPoint(event.clientX, event.clientY)) {
  const layers = hits.map((hit) => hit.closest("[data-fairy-key]")).filter((layer) => layer && art.contains(layer));
  return [...new Set(groups ? layers.map((layer) => canvasGroupLayer(art, layer, groups)).filter(Boolean) : layers)];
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
  const art = layer.ownerSVGElement;
  const view = art.viewBox.baseVal;
  const clipped = !art.hasAttribute("data-editor-overflow");
  const width = clipped ? Math.min(edge, view.width) : edge;
  const height = clipped ? Math.min(edge, view.height) : edge;
  const gripOrigin = (center, min, span, length) => {
    const start = center - length / 2;
    const end = min + span;
    return clipped && center >= min && center <= end ? Math.max(min, Math.min(start, end - length)) : start;
  };
  for (const grip of Array.from(layer.children).slice(1)) {
    const [x, y] = grip.dataset.fairyResizeHandle.split(",").map(Number);
    const [left, top] = at(x, y);
    grip.setAttribute("x", gripOrigin(left, view.x, view.width, width));
    grip.setAttribute("y", gripOrigin(top, view.y, view.height, height));
    grip.setAttribute("width", width);
    grip.setAttribute("height", height);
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
  if (!group || !transform || polygonEdit?.key === activeKey || transform.fixedSize || !moveTool || !isCanvasEdit() || !editable() || busy || opening || timeline ||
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

function resizeEdits({ item, root, preview }, geometry, locked) {
  const targets = geometry.extent.map((size, axis) => ({ key: item.key, axis, size }))
    .filter(({ axis, size }) => Math.abs(size - (axis === 0 ? item.bounds.width : item.bounds.height)) >= .005);
  const changes = arrangementEdits(root, targets, preview.elements, preview.controllers, preview.sourceSize,
    preview.containerSize ?? preview.sourceSize, locked);
  if (!changes.length) return { geometry, root, changes };
  const baseSize = changes.findIndex(({ key, attribute }) => key === item.key && attribute === "size");
  const node = findNode(root, item.key);
  if (baseSize >= 0 && item.editTransform.pivot !== undefined && node?.tag !== "group") {
    const size = geometrySourceValue(node.tag, "size", changes[baseSize].value);
    changes.splice(baseSize, 1, ...numericResizeEdits(node, size, undefined, { item, sourceSize: preview.sourceSize }));
  }
  return { geometry, root: effectiveRoot(false, changes), changes };
}

function alignResize(state, draft, projected, locked) {
  const { item } = state;
  const after = projected.elements.find(({ key }) => key === item.key);
  if (!resizeIsCurrent(state) || !after?.editTransform) return null;
  const offset = resizeAnchorDelta(item, after, draft.geometry.fixed);
  const anchor = offset.map((delta, axis) => ({ key: item.key, axis, delta }));
  const edits = arrangementEdits(draft.root, anchor, projected.elements, projected.controllers, projected.sourceSize,
    projected.containerSize ?? projected.sourceSize, locked);
  if (!edits.length) return draft;
  const changes = [...draft.changes, ...edits];
  return { ...draft, root: effectiveRoot(false, changes), changes };
}

async function projectResize(state, geometry, paint = false) {
  if (!resizeIsCurrent(state)) return null;
  const locked = (node) => objectLocked(node.attrs.id);
  const draft = resizeEdits(state, geometry, locked);
  const input = { fixed: geometry.fixed, edits: JSON.stringify(draft.changes.map(({ key, attribute }) =>
    [key, attribute, findNode(draft.root, key)?.attrs[attribute]])) };
  const previous = state.paintedInput;
  if (state.painted && state.painted === previewResult && !previewRendering && state.paintedProjection &&
      previous?.edits === input.edits && input.fixed.every((axis, index) => axis === previous.fixed[index])) {
    // Pointer samples can differ while resolving to the same FairyGUI XML size and anchor.
    const projection = { ...state.paintedProjection, geometry };
    state.projection = state.paintedProjection = projection;
    if (paint) paintResizePreview(state, state.painted, input);
    return projection;
  }
  if (paint) {
    const { item, preview } = state;
    const size = draft.changes.length === 1 && draft.changes[0];
    const authoredSize = size?.key === item.key && size.attribute === "size" && findNode(draft.root, item.key)?.attrs.size;
    if (!state.anchorPredictionFailed && authoredSize && item.tag !== "group" &&
        item.editTransform.pivot === undefined && !item.measureResponsive && geometry.origin.some(Boolean)) {
      const [width, height] = authoredSize.split(",").map(Number);
      const estimate = { ...item, bounds: { ...item.bounds, width, height } };
      const anticipated = alignResize(state, draft, { ...preview,
        elements: preview.elements.map((element) => element.key === item.key ? estimate : element),
      }, locked);
      if (anticipated && anticipated !== draft) {
        const painted = await drawPreview({ resizing: { state, input, root: anticipated.root, approveLayout(projected) {
          const after = projected.elements.find(({ key }) => key === item.key);
          if (drag !== state || !resizeIsCurrent(state) || !after?.editTransform ||
              after.bounds.width !== width || after.bounds.height !== height ||
              !resizeAnchorDelta(item, after, geometry.fixed).every((delta) => Math.abs(delta) < .005)) return false;
          state.projection = anticipated;
          return true;
        } } });
        if (painted) return anticipated;
        if (drag !== state) return null;
        // Retry from the unshifted draft so a failed prediction cannot influence the committed coordinates.
        state.anchorPredictionFailed = true;
      }
    }
    let projection;
    await drawPreview({ resizing: { state, input, root: draft.root, approveLayout(projected) {
      if (drag !== state) return false;
      projection = draft.changes.length ? alignResize(state, draft, projected, locked) : draft;
      if (projection) state.projection = projection;
      // The same layout can paint directly when the stationary anchor needs no further edits.
      return projection === draft;
    } } });
    if (projection && projection !== draft && drag === state) {
      await drawPreview({ resizing: { state, input, root: projection.root } });
    }
    return projection;
  }
  if (!draft.changes.length) return draft;
  const { owner } = state;
  const component = { ...owner, root: matrixPreviewRoot(draft.root, matrixInstance) };
  // Measure the resized pivot and relations before aligning the stationary handle.
  const projected = await renderPreview({
    mount: state.measure, measureFrom: $("scene"), component, catalog, ...previewAssets(catalog, owner.revision),
    loadComponent: previewComponentLoader(owner.revision), onSelect: () => {}, options: state.layout,
  });
  return alignResize(state, draft, projected, locked);
}

function paintResizePreview(state, preview, input) {
  const redraw = state.painted !== preview;
  state.painted = preview;
  state.paintedProjection = state.projection;
  state.paintedInput = input;
  const art = $("scene").querySelector(":scope > svg");
  const resized = preview.elements.find(({ key }) => key === state.item.key);
  if (art && drag === state) {
    if (redraw) art.append(state.layer);
    if (resized?.editTransform && state.geometry === state.projection?.geometry) {
      renderResizeHandles(state.layer, resized.editTransform.matrix, [resized.bounds.width, resized.bounds.height]);
    } else renderResizeHandles(state.layer, state.item.editTransform.matrix, state.geometry.extent, state.geometry.origin);
  }
  if (!redraw) return;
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

function paintResizeFrame(state) {
  if (state.frame || state.running || drag !== state || !resizeIsCurrent(state)) return;
  const geometry = state.geometry;
  state.running = projectResize(state, geometry, true).catch((error) => {
    if (drag === state) status(error.message, true);
  }).finally(() => {
    state.running = null;
    if (drag === state && geometry !== state.geometry) {
      state.frame = requestAnimationFrame(() => {
        state.frame = 0;
        paintResizeFrame(state);
      });
    }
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
    if (changed) {
      const paintedResize = state.paintedProjection === projection ? state.painted : undefined;
      await recordDraft(before, { ...view, paintedResize });
    } else await drawPreview(view);
  }
}

function canMoveCanvasObjects() {
  return !drag && !polygonEdit && canvasTool === "select" && !placementTool && !handToolActive() && moveTool && isCanvasEdit() &&
    !busy && !opening && !numberEdit && !numberCommit && !previewRendering && editable() && current && previewResult?.committed;
}

function canvasMoveState(root, keys, group, warnLocked) {
  const display = child(root, "displayList")?.children ?? [];
  const nodes = display.filter(({ key }) => keys.has(key));
  if (!nodes.length) return;
  const locked = (entry) => objectLocked(entry.attrs.id);
  if (nodes.some(locked)) {
    if (warnLocked) status(t("Seçimde kilitli öğe var.", "The selection includes a locked item."), true);
    return;
  }
  const movable = new Map();
  function addMover(entry) {
    if (movable.has(entry.key) || locked(entry)) return;
    movable.set(entry.key, entry);
    if (entry.tag === "group" && entry.attrs.id) {
      for (const member of display) if (member.attrs.group === entry.attrs.id) addMover(member);
    }
  }
  for (const entry of nodes) addMover(entry);
  return { group, root, movable, owner: current, project: workspace, preview: previewResult, frame: renderId };
}

function startDrag(event) {
  if (drag) return;
  skipCanvasClick = false;
  if (!canMoveCanvasObjects() || event.button !== 0) return;
  const grip = event.target.closest?.("[data-fairy-resize-handle]");
  if (grip && !event.altKey) { startResize(event, grip); return; }
  if (event.shiftKey) return;
  const art = $("scene").querySelector(":scope > svg");
  if (!art?.contains(event.target)) return;
  const root = effectiveRoot();
  const scope = buildCanvasGroups(root, groupScope);
  let group = canvasGroupLayer(art, editCanvasHit(event).closest?.("[data-fairy-key]"), scope);
  if (activeKey !== "0" && !selectedKeys.has(group?.dataset.fairyKey)) {
    group = canvasLayersAt(event, art, scope).find((layer) => selectedKeys.has(layer.dataset.fairyKey)) ?? group;
  }
  const node = group && findNode(root, group.dataset.fairyKey);
  if (!node) return;
  const keys = selectedKeys.has(node.key) ? selectedKeys : new Set([node.key]);
  const state = canvasMoveState(root, keys, group, !event.altKey);
  if (!state) return;
  const layer = group.parentElement;
  const start = toolPoint(event, layer);
  if (!start) return;
  const { movable } = state;
  const groups = new Map([...layer.children].filter((entry) => movable.has(entry.dataset?.fairyKey))
    .map((entry) => [entry, entry.getAttribute("transform") || ""]));
  drag = {
    ...state, id: event.pointerId, groups, layer, key: keys.size === 1 ? node.key : undefined, start,
    client: [event.clientX, event.clientY], offset: [0, 0], moved: false,
  };
}

const nudgeOffsets = new Map([
  ["ArrowLeft", [-1, 0]], ["ArrowRight", [1, 0]],
  ["ArrowUp", [0, -1]], ["ArrowDown", [0, 1]],
]);
let canvasNudge;

async function waitForCanvasNudge() {
  const move = canvasNudge;
  await move.finished;
  return move.owner === current && move.project === workspace && !document.querySelector("dialog[open]");
}

function nudgeCanvas(event, offset) {
  if (canvasLiveView.followedCanvas()) return;
  const target = event.target;
  const viewport = $("canvas-viewport");
  const canvasObject = target.matches?.("#scene [data-fairy-key]");
  if (target !== document.body && target !== viewport && !canvasObject &&
      !target.matches?.("#object-tree .row-main[aria-pressed=true]")) return;
  const sameSelection = ({ owner, project, keys }) => owner === current && project === workspace &&
    (keys === selectedKeys || (keys.size === selectedKeys.size && [...keys].every((key) => selectedKeys.has(key))));
  if (canvasNudge && sameSelection(canvasNudge)) {
    event.preventDefault();
    canvasNudge.offset = canvasNudge.offset.map((value, axis) => value + offset[axis]);
    return;
  }
  if (!canMoveCanvasObjects()) return;
  const art = $("scene").querySelector(":scope > svg");
  if (!art || !previewResult.elements.some(({ key }) => selectedKeys.has(key))) return;
  event.preventDefault();
  let state = canvasMoveState(effectiveRoot(), selectedKeys, art, true);
  if (!state) return;
  if (canvasObject) viewport.focus({ preventScroll: true });
  const run = { owner: current, project: workspace, keys: selectedKeys, offset: [0, 0] };
  canvasNudge = run;
  run.finished = commitMove({ ...state, offset }).then(async () => {
    while (run.offset.some(Boolean) && sameSelection(run) && canMoveCanvasObjects() &&
        !canvasLiveView.followedCanvas() && !document.querySelector("dialog[open]")) {
      const nextArt = $("scene").querySelector(":scope > svg");
      if (!nextArt) break;
      state = canvasMoveState(effectiveRoot(), run.keys, nextArt, true);
      if (!state) break;
      const nextOffset = run.offset;
      run.offset = [0, 0];
      await commitMove({ ...state, offset: nextOffset });
    }
  }).finally(() => {
    if (canvasNudge === run) canvasNudge = undefined;
  });
}

function hasDragMotion(state, event) {
  return state.moved || state.pendingMove != null || Math.hypot(event.clientX - state.client[0], event.clientY - state.client[1]) >= 4;
}

function moveDrag(event) {
  if (drag?.id !== event.pointerId || !drag.resize && !drag.group.isConnected || !hasDragMotion(drag, event)) return;
  const state = drag;
  if (!state.resize && !state.moved && !state.pendingMove) {
    event.currentTarget.setPointerCapture(event.pointerId);
    skipCanvasClick = true;
  }
  state.pendingMove = event;
  if (state.moveFrame) return;
  state.moveFrame = requestAnimationFrame(() => {
    state.moveFrame = 0;
    if (drag === state) applyDragMove(state);
  });
}

function applyDragMove(state, finishing = false) {
  const event = state.pendingMove;
  state.pendingMove = null;
  if (!event || !state.resize && !state.group.isConnected) return;
  if (state.resize) {
    const { item, layer, start, inverse, direction } = state;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(inverse);
    const { bounds, editTransform } = item;
    const pivot = editTransform.pivot?.split(",").map(Number);
    const resize = item.tag === "group" ? groupResizeFromHandle : resizeFromHandle;
    const geometry = resize([bounds.width, bounds.height], direction, [point.x - start.x, point.y - start.y],
      !editTransform.fixedHeight && (event.shiftKey || editTransform.aspect), pivot?.length === 2 && pivot.every(Number.isFinite) ? pivot : undefined);
    if (geometry.extent.every((size, axis) => size === state.geometry?.extent[axis])) return;
    state.geometry = geometry;
    state.moved = true;
    $("canvas-viewport").classList.add("is-resizing-object");
    renderResizeHandles(layer, editTransform.matrix, geometry.extent, geometry.origin);
    if (!finishing) paintResizeFrame(state);
    return;
  }
  if (!state.moved) {
    // Take the geometry before moving the selection. Ordinary clicks never need it.
    state.geometry = dragGeometry(state.groups, state.layer, state.preview.size);
    state.moved = true;
    skipCanvasClick = true;
    paintResizeHandles();
    state.guideLayer = document.createElementNS(state.group.namespaceURI, "g");
    state.guideLayer.setAttribute("class", "fairy-alignment-guides");
    state.guideLayer.setAttribute("aria-hidden", "true");
    state.layer.append(state.guideLayer);
  }
  const point = toolPoint(event, state.layer);
  if (!point) return;
  const offset = [point.x - state.start.x, point.y - state.start.y];
  const geometry = state.geometry;
  const enabled = geometry && !event.altKey && $("alignment-guides").getAttribute("aria-pressed") === "true";
  if (enabled) geometry.snap ??= createAlignmentGuides(geometry.bounds, geometry.targets);
  const aligned = enabled ? geometry.snap(offset, 6 / zoom) : { offset, lines: [] };
  state.offset = aligned.offset;
  for (const [index, coordinates] of aligned.lines.entries()) {
    let line = state.guideLayer.children[index];
    if (!line) {
      line = document.createElementNS(state.group.namespaceURI, "line");
      line.setAttribute("vector-effect", "non-scaling-stroke");
      state.guideLayer.append(line);
    }
    for (const [index, attribute] of ["x1", "y1", "x2", "y2"].entries()) line.setAttribute(attribute, coordinates[index]);
  }
  while (state.guideLayer.childElementCount > aligned.lines.length) state.guideLayer.lastElementChild.remove();
  for (const [group, transform] of state.groups) group.setAttribute("transform", "translate(" + state.offset.join(" ") + ") " + transform);
  canvasNotes.position();
  shareGesture({ keys: [...state.groups.keys()].map(({ dataset }) => dataset.fairyKey), offset: state.offset });
}

function restoreMovedLayers(state) {
  for (const [group, transform] of state.groups) if (group.isConnected) group.setAttribute("transform", transform);
  canvasNotes.position();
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
          const component = { ...owner, root: matrixPreviewRoot(edits.length ? effectiveRoot(false, edits) : root, matrixInstance) };
          const projected = await renderPreview({
            mount, measureFrom: $("scene"), component, catalog, ...previewAssets(catalog, owner.revision), options, onSelect: () => {},
            loadComponent: previewComponentLoader(owner.revision),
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
    if (state.key) selectNode(state.key); else renderInspector();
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
      status(t("Bağlı öğeler hedef konuma tam taşınamadı.", "Linked items could not be moved to the exact target position."), true);
    }
  } catch (error) {
    if (current === owner) status(error.message, true);
  } finally {
    if (state.groups) restoreMovedLayers(state);
    if (!drag?.moved && current === owner) shareGesture(null);
  }
}

function finishDrag(event, cancel = false, redraw = true) {
  if (!drag || event && drag.id !== event.pointerId) return;
  const state = drag;
  if (state.moveFrame) cancelAnimationFrame(state.moveFrame);
  if (!cancel) {
    if (event?.type === "pointerup" && hasDragMotion(state, event)) state.pendingMove = event;
    if (state.pendingMove) applyDragMove(state, true);
  }
  drag = null;
  const viewport = $("canvas-viewport");
  if (cancel && viewport.hasPointerCapture(state.id)) viewport.releasePointerCapture(state.id);
  if (state.resize) {
    cancelAnimationFrame(state.frame);
    viewport.classList.remove("is-resizing-object");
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
    restoreMovedLayers(state);
    shareGesture(null);
    return;
  }
  void commitMove(state);
}

const newNodeId = () => "n_" + browserUUID().replaceAll("-", "").slice(0, 10);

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
      const id = browserUUID().replaceAll("-", "").slice(0, 8);
      const result = await json(apiPath("/edits"), {
        baseRevision: revision,
        mutationId: browserUUID(),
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
  const root = effectiveRoot();
  const selected = findNode(root, activeKey) || root;
  const displayList = child(root, "displayList");
  const scope = buildCanvasGroups(root, groupScope).group;
  const selectedType = typeOf(selected);
  const sourceParent = selected.tag === "item" && findNode(root, selected.key.slice(0, selected.key.lastIndexOf(":")));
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
  if (at && initial !== "instance") name.value = definitions.find(([key]) => key === initial)?.[1] ?? "";
  const issue = element("p", "error");
  const submit = button(t("Ekle", "Add"), () => {
    const label = name.value.trim();
    if (!label && !["instance", "item", "treeSibling", "treeChild", "action", "transitionItem", "relation"].includes(type.value)) { issue.textContent = t("Öğe için bir ad gir.", "Enter a name for the item."); return; }
    const id = newNodeId();
    const add = (container, xml, before) => { $("dialog").close(); structural({ type: "insert", key: container.key, xml, ...(before && { before }) }); };
    const addDisplay = (xml) => displayList ? add(displayList, xml, scope?.key) : add(current.root, xmlTag("displayList", {}, xml));
    const common = { id, name: label, xy: at ? at.map((value) => Number(value.toFixed(2))).join(",") : "0,0",
      ...(scope && { group: scope.attrs.id }) };
    switch (type.value) {
      case "instance":
      case "image": {
        const owner = current;
        const component = type.value === "instance";
        pickResource(component ? t("Bileşen şablonu seç", "Choose a component template") : t("Görsel seç", "Choose image"), component ? "defaultItem" : "icon", "", async (address) => {
          const resource = resourceFromUrl(address);
          if (!resource || resource.kind !== (component ? "component" : "image")) {
            status(t("Paket kütüphanesinden geçerli bir kaynak seç.", "Choose a valid resource from the package library."), true); return;
          }
          let instanceName = label;
          if (component && !instanceName) {
            try {
              const definition = await loadComponent(resource.path, owner.revision);
              instanceName = definition.root.attrs.initName?.trim() || resource.name.replace(/\.xml$/i, "");
            } catch (error) {
              if (current === owner) status(error.message, true);
              return;
            }
          }
          if (current !== owner || $("dialog").open || !isCanvasEdit()) return;
          const pkg = catalog.packages.find((item) => item.id === resource.packageId && item.branch === resource.branch) || catalog.packages.find((item) => item.id === resource.packageId);
          const fileName = pkg ? resource.path.slice(pkg.path.lastIndexOf("/") + 1) : resource.name;
          addDisplay(xmlTag(resource.kind === "component" ? "component" : "image", { ...common, name: instanceName, src: resource.id, pkg: resource.packageId, fileName }));
        });
        break;
      }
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
        addDisplay(xmlTag("loader3D", { ...common, size: "160,120", align: "center", vAlign: "middle", fill: "scale", loop: "true" }));
        break;
      case "list":
      case "tree":
        addDisplay(xmlTag("list", { ...common, size: "260,180", overflow: "scroll", lineGap: "6",
          ...(catalog.settings?.Common?.listClearOnPublish === true && { autoClearItems: "true" }),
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
  if (groupScope && !buildCanvasGroups(root, groupScope).group) groupScope = undefined;
  selectedKeys = new Set([...selectedKeys].filter((key) => findNode(root, key)));
  if (!selectedKeys.has(activeKey)) {
    activeKey = [...selectedKeys].at(-1) ?? "0";
    selectedKeys.add(activeKey);
  }
  previewResult = undefined;
  $("transitions").disabled = !root.children.some(({ tag }) => tag === "transition");
  renderTree(root);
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
    key: "0:controller-" + browserUUID(), attrs: { name }, pages: [{ id: "0", name: t("Sayfa 1", "Page 1"), remark: "" }],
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
  const hidden = !root;
  if (strip.hidden !== hidden) strip.hidden = hidden;
  if (!root) {
    renderedStates = undefined;
    if (strip.children.length) strip.replaceChildren();
    return;
  }
  const rendered = new Map(previewResult?.controllers.map((controller) => [controller.name, controller]));
  const canEdit = editable() && isCanvasEdit();
  const controls = root.children.filter((node) => node.tag === "controller").map((node) => {
    const { key, attrs, pages: choices, selectedId } = readController(node);
    const preview = rendered.get(attrs.name);
    const selected = preview ? preview.selected : pages.get(attrs.name)?.value ?? selectedId;
    return { key, name: attrs.name, alias: attrs.alias, choices, selected, home: preview?.home ?? attrs.homePage };
  });
  const changedPages = pages.size > 0 || previewInteractions.size > 0;
  const signature = JSON.stringify([current.path, canEdit, changedPages, controls.map(({ selected, ...control }) => control)]);
  if (signature === renderedStates?.signature) {
    for (const [index, { selected }] of controls.entries()) {
      const row = renderedStates.rows[index];
      if (row.selected === selected) continue;
      row.buttons.get(row.selected)?.setAttribute("aria-pressed", "false");
      row.buttons.get(selected)?.setAttribute("aria-pressed", "true");
      row.selected = selected;
    }
    return;
  }
  const rows = [];
  const focused = strip.contains(document.activeElement) ? document.activeElement.dataset : undefined;
  let restoreFocus;
  const fragment = document.createDocumentFragment();
  for (const control of controls) {
    const { key, name, alias, choices, selected, home } = control;
    const buttons = new Map();
    rows.push({ selected, buttons });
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
        } else if (!previewRendering && choice.getAttribute("aria-pressed") === "true") return;
        selectControllerPage(name, page.id);
        controllerPreviewOwner = current;
        queueControllerPreview();
      }, null, "state-page");
      choice.dataset.previewController = key;
      choice.dataset.controllerPage = page.id;
      buttons.set(page.id, choice);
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
      playSession = { ...playSession, token: browserUUID(), events: [], controllerView: undefined };
    }
    void drawPreview();
  }, "undo", "quiet"));
  strip.replaceChildren(fragment);
  renderedStates = { signature, rows };
  restoreFocus?.focus({ preventScroll: true });
}

function showStrip(kind, { refresh = false, transitionName, viewCenter, reuseArtwork = false } = {}) {
  if (!current) return;
  const strip = $("preview-strip");
  if (kind === "safe" && !refresh) viewCenter ??= preserveCanvasZoom();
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
  const previousMeasure = kind === "safe" && refresh ? $("safe-area-measure")?.textContent : undefined;
  stripMode = kind;
  strip.replaceChildren();
  if (kind === "safe") {
    const redraw = () => drawPreview({ viewCenter: preserveCanvasZoom() });
    const mode = options([["device", t("Cihazın güvenli alanı", "Device safe area")], ["off", t("Tam çerçeve", "Full frame")], ["manual", t("Özel kenar payı", "Custom insets")]], safeArea.mode, t("Güvenli alan kaynağı", "Safe area source"));
    const device = $("device").value;
    const profile = previewDeviceProfile(device, catalog.deviceProfiles);
    const supported = profile?.orientations?.map(({ orientation }) => orientation) ?? [];
    const requested = Number(safeArea.orientation);
    const shownOrientation = requested ? previewProfileOrientation(profile, requested)?.orientation ?? requested : "";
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
        redraw();
      });
      bounds.append(label);
    }
    const measure = element("output", "muted", previousMeasure);
    measure.id = "safe-area-measure";
    mode.addEventListener("change", () => { safeArea.mode = mode.value; redraw(); bounds.hidden = mode.value !== "manual"; });
    orientation.addEventListener("change", () => {
      safeArea.orientation = orientation.value;
      redraw();
    });
    show.addEventListener("change", () => {
      safeArea.show = show.checked;
      updateCanvasSafeAreaGuide();
    });
    strip.append(mode, orientation, overlay, bounds, measure);
    strip.hidden = false;
    if (!reuseArtwork && (refresh || restoreScene || !refreshSafeAreaPreview(viewCenter))) drawPreview({ viewCenter });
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

async function showSettings(initial) {
  if (!workspace || busy || opening) return;
  const defaultSpace = nativeColorSpace === "linear" ? "Linear" : "Gamma";
  const colorSpace = options([["", t("Otomatik", "Automatic") + " · " + defaultSpace], ["gamma", "Gamma"], ["linear", "Linear"]], previewColorSpace ?? "");
  colorSpace.addEventListener("change", () => {
    previewColorSpace = colorSpace.value;
    try { localStorage.setItem(previewColorSpaceKey, previewColorSpace); } catch {}
    void drawPreview();
  });
  const previewField = field(t("Önizleme renk uzayı", "Preview color space"), colorSpace);
  const settings = Object.keys(catalog.settings || {}).filter((name) => catalog.settings[name] && /^[-\w]+$/.test(name));
  if (initial === "Common" && !settings.includes(initial)) settings.unshift(initial);
  if (!settings.length) { dialog(t("Proje ayarları", "Project settings"), [previewField]); return; }
  const select = options(settings.map((name) => [name, name + ".json"]), settings.includes(initial) ? initial : settings[0], t("Ayar dosyası", "Settings file"));
  const code = element("textarea", "code-input");
  code.spellcheck = false;
  code.setAttribute("aria-label", t("Ayar dosyası içeriği", "Settings file contents"));
  code.readOnly = !editable();
  const font = options([], "", t("Proje yazı tipi", "Project font"));
  const fontField = field(t("Proje yazı tipi", "Project font"), font);
  const fontChoices = [["", t("Arial · Sistem", "Arial · System")], ...catalog.resources.filter(({ kind, branch }) => kind === "font" && !branch)
    .map((resource) => [nativeUrl(resource), resource.name + " · " + resource.packageName])];
  const bars = [["", t("Yok", "None")], ...scrollBarResources("")];
  const scrollFields = [
    ["defaultDisplay", t("Varsayılan çubuk görünürlüğü", "Default bar visibility"), fieldChoices({ tag: "list" }, "scrollBar").slice(1), "visible"],
    ["vertical", t("Varsayılan dikey çubuk", "Default vertical bar"), bars, ""],
    ["horizontal", t("Varsayılan yatay çubuk", "Default horizontal bar"), bars, ""],
  ].map(([key, label, choices, fallback]) => {
    const control = options([], "", label);
    control.addEventListener("change", () => {
      if (control.disabled) return;
      const settings = JSON.parse(code.value);
      settings.scrollBars = { ...settings.scrollBars, [key]: control.value };
      code.value = JSON.stringify(settings, null, 2) + "\n";
      syncFields();
    });
    return { key, choices, fallback, control, row: field(label, control) };
  });
  const scrollSection = section(t("Kaydırma çubukları", "Scroll bars"), scrollFields.map(({ row }) => row));
  const errorText = element("p", "error");
  let path, hash, revision, original = "";
  let requestId = 0;

  function syncFields() {
    fontField.hidden = scrollSection.hidden = select.value !== "Common";
    if (fontField.hidden) return;
    let settings;
    try { settings = JSON.parse(code.value); } catch {}
    const valid = settings && typeof settings === "object" && !Array.isArray(settings);
    font.disabled = !valid || hash === undefined || !editable();
    const value = valid && typeof settings.font === "string" ? settings.font : "";
    const resource = resourceFromUrl(value, "");
    const key = resource?.kind === "font" ? nativeUrl(resource) : value === "Arial" ? "" : value;
    const choices = fontChoices.some(([id]) => id === key) ? fontChoices : [
      [value, value.startsWith("ui://") ? t("Yazı tipi bulunamadı · ", "Font not found · ") + value : value], ...fontChoices,
    ];
    font.replaceChildren(...options(choices).children);
    font.value = key;
    const scrollBars = valid && settings.scrollBars;
    const validBars = valid && (scrollBars == null || typeof scrollBars === "object" && !Array.isArray(scrollBars));
    for (const { key, choices, fallback, control } of scrollFields) {
      const raw = scrollBars?.[key];
      const value = typeof raw === "string" ? raw || fallback : fallback;
      const selected = key === "defaultDisplay" ? value : nativeUrl(resourceFromUrl(value, "")) || value;
      control.replaceChildren(...options(sourceChoices(choices, selected)).children);
      control.value = selected;
      control.disabled = !validBars || hash === undefined || !editable();
    }
  }
  font.addEventListener("change", () => {
    if (font.disabled) return;
    const settings = JSON.parse(code.value);
    if (font.value) settings.font = font.value;
    else delete settings.font;
    code.value = JSON.stringify(settings, null, 2) + "\n";
    syncFields();
  });
  code.addEventListener("input", syncFields);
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
    syncFields();
    try {
      const response = await api(apiPath("/file", { path: nextPath, rev: nextRevision })).catch((error) => {
        if (error.status === 404 && nextPath === "settings/Common.json") return null;
        throw error;
      });
      const content = response ? await response.text() : '{\n  "fileName": "Common"\n}\n';
      if (request !== requestId) return;
      revision = nextRevision;
      path = nextPath;
      hash = response ? response.headers.get("ETag")?.replaceAll('"', "") : null;
      code.value = original = content;
      code.readOnly = !editable();
      commit.disabled = hash === undefined || !editable();
      errorText.textContent = "";
      syncFields();
    } catch (error) { if (request === requestId) errorText.textContent = error.message; }
  };
  select.addEventListener("change", read);
  select.addEventListener("pointerdown", (event) => {
    if (code.value !== original && !window.confirm(t("Bu dosyada kaydedilmemiş değişiklik var. Başka bir ayar dosyasına geçilsin mi?", "This file has unsaved changes. Switch to another settings file?"))) event.preventDefault();
  });
  dialog(t("FairyGUI proje ayarları", "FairyGUI project settings"), [previewField, select, fontField, scrollSection, code, errorText, commit]);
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
$("workspace-branches").addEventListener("click", showWorkspaceBranches);
$("workspace-view").addEventListener("click", async () => {
  const owner = workspace;
  const control = $("workspace-view");
  if (!owner?.canManageView || control.disabled || teamViewWriting()) return;
  const generation = youTrackGeneration;
  const write = teamViewWrite = { owner, generation };
  teamStatusRead?.controller.abort();
  control.disabled = true;
  try {
    const project = await json(apiPath("/view"), { teamVisible: owner.teamVisible === false });
    if (workspace === owner && youTrackGeneration === generation) {
      syncWorkspaceView(project);
      syncYouTrackRole(project.role);
    }
  } catch (error) { if (workspace === owner && youTrackGeneration === generation) status(error.message, true); }
  finally {
    if (teamViewWrite === write) teamViewWrite = undefined;
    updateActions();
  }
});
$("projects").addEventListener("click", () => {
  if (!permitLeave()) return;
  stopPlay();
  pauseTimeline({ clearPreview: true, reset: true });
  workspace = undefined; current = undefined; clearDraft(); openComponents.clear(); ++openId; ++renderId;
  publishedCanvas = undefined;
  matrixCardView = undefined;
  cancelPreviewRender($("scene"));
  updateWorkspaceLinks();
  renderComponentTabs();
  renderStates();
  $("workspace").hidden = true;
  canvasPresence.refresh();
  $("landing").hidden = false;
  $("project-name").textContent = "FairyGUI";
  for (const id of ["revision", "versions", "settings", "save", "download", "screen-board", "controller-matrix", "workspace-branches", "workspace-view"]) $(id).hidden = true;
  listWorkspaces();
});
$("import-folder").addEventListener("click", () => $("folder-input").click());
$("import-resource").addEventListener("click", () => $("resource-input").click());
$("folder-input").addEventListener("change", importFolder);
$("resource-input").addEventListener("change", importResource);
$("component-search").addEventListener("input", renderLibrary);
$("node-search").addEventListener("input", () => renderTree());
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
  updateWorkspaceLinks();
  const viewCenter = preserveCanvasZoom();
  const reuseArtwork = reuseDevicePreview();
  if (stripMode === "safe") showStrip("safe", { refresh: true, viewCenter, reuseArtwork });
  else if (!reuseArtwork) drawPreview({ viewCenter });
});
$("device-prev").addEventListener("click", () => stepDevice(-1));
$("device-next").addEventListener("click", () => stepDevice(1));
$("branch").addEventListener("change", () => { updateWorkspaceLinks(); renderLibrary(); renderTree(); renderInspector(); drawPreview(); });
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
// The first click can select the upper layer before double-click opens the target.
let doubleClickSelection;
$("canvas-viewport").addEventListener("click", (event) => {
  if (event.detail < 2) doubleClickSelection = undefined;
  if (event.target.closest(".canvas-note-marker")) return;
  if (skipCanvasClick && event.detail) {
    skipCanvasClick = false;
    event.preventDefault();
    event.stopPropagation();
    return;
  }
  if (busy || opening || !current || !isCanvasEdit() || handToolActive() || event.button !== 0) return;
  const art = $("scene").querySelector(":scope > svg");
  if (!placementTool) {
    if (canvasTool !== "select" || !art?.contains(event.target)) return;
    const groups = buildCanvasGroups(canvasGroupRoot(), groupScope);
    if (!event.altKey) {
      if (event.detail !== 1 || event.shiftKey || activeKey === "0" || selectedKeys.size !== 1) return;
      const top = editCanvasHit(event).closest("[data-fairy-key]");
      if (top && groups.pick(top.dataset.fairyKey)?.key !== activeKey) {
        const selected = canvasLayersAt(event, art, groups).find((layer) => layer.dataset.fairyKey === activeKey);
        if (selected) doubleClickSelection = { top, selected };
      }
      return;
    }
    const keys = canvasLayersAt(event, art, groups).map((layer) => layer.dataset.fairyKey);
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
$("canvas-viewport").addEventListener("dblclick", (event) => {
  const pair = doubleClickSelection;
  doubleClickSelection = undefined;
  if (busy || opening || !current || !isCanvasEdit() || canvasTool !== "select" ||
      placementTool || handToolActive() || event.altKey || event.shiftKey || event.button !== 0 ||
      event.target.closest(".canvas-note-marker, [data-fairy-resize-handle], .fairy-live-stage")) return;
  const root = canvasGroupRoot();
  const groups = buildCanvasGroups(root, groupScope);
  const top = editCanvasHit(event).closest("[data-fairy-key]");
  if (polygonEdit || top && openPolygonEditor(findNode(root, top.dataset.fairyKey))) {
    if (polygonEdit && !top && !event.target.closest("[data-polygon-vertex]")) closePolygonEditor();
    event.preventDefault();
    event.stopPropagation();
    return;
  }
  if (pair && top === pair.top && canvasLayersAt(event, top.ownerSVGElement, groups).includes(pair.selected)) {
    const key = pair.selected.dataset.fairyKey;
    const node = findNode(root, key);
    const resource = node && referenceResource(root, node);
    if (node?.tag === "group" || resource?.kind === "image" || resource?.kind === "component" && resource.path !== current.path) {
      event.preventDefault();
      event.stopPropagation();
      selectNode(key);
      void openReference(key);
      return;
    }
  }
  if (groupScope && !groups.pick(top?.dataset.fairyKey) && leaveGroup()) {
    event.preventDefault();
    event.stopPropagation();
  }
}, true);
const sharedViewHasFocus = (event) => canvasLiveView.followedCanvas() &&
  event.target?.closest?.("[data-fairy-live-panel], .fairy-live-stage, .fairy-live-select-popup");
window.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && relationTargetPick) {
    event.preventDefault();
    event.stopImmediatePropagation();
    cancelRelationTargetPick();
    status();
    return;
  }
  if (sharedViewHasFocus(event) || event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey ||
      !current || opening || document.querySelector("dialog[open]") ||
      event.target?.closest?.("input, textarea, select, [contenteditable]:not([contenteditable=false])")) return;
  if (polygonEdit && ["Escape", "Delete"].includes(event.key)) {
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.repeat) return;
    if (event.key === "Escape") closePolygonEditor();
    else polygonOperation({ type: "remove" });
    return;
  }
  const offset = nudgeOffsets.get(event.key);
  if (offset) {
    if (isCanvasEdit() && !playSession) nudgeCanvas(event, event.shiftKey ? offset.map((axis) => axis * 10) : offset);
    return;
  }
  const key = event.key.toLowerCase();
  if (key === "q" || key === "e") {
    if (busy && !canvasNudge) return;
    event.preventDefault();
    stepDevice(key === "q" ? -1 : 1);
    return;
  }
  if (busy) return;
  const guide = $("shortcut-guide");
  if (key === '"' || (key === "escape" && !guide.hidden)) {
    if (event.repeat) return;
    guide.hidden = key === "escape" || !guide.hidden;
    $("workspace").toggleAttribute("data-shortcut-hints", !guide.hidden);
    return;
  }
  if (!isCanvasEdit() || playSession) return;
  if (event.repeat) return;
  if (key === "escape" && !placementTool && !drag && leaveGroup()) {
    event.preventDefault();
  } else if (key === "delete" && editable()) {
    event.preventDefault();
    removeSelectedLayers();
  } else if (key === "enter" && activeKey !== "0" && selectedKeys.size === 1) {
    const control = event.target?.closest?.("button, a[href], [role=button]");
    if (control && control.dataset.key !== activeKey && control.dataset.fairyKey !== activeKey) {
      if (!control.dataset.fairyKey) return;
      const root = canvasGroupRoot();
      const groups = buildCanvasGroups(root, groupScope);
      const layer = groups.pick(control.dataset.fairyKey);
      const focusedRow = layer && (layer.tag === "list" || isTreeList(layer)) &&
        findNode(root, activeKey)?.tag === "item" && groups.drawableOf(activeKey) === layer;
      if (layer?.key !== activeKey && !focusedRow) return;
    }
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
$("group-scope-back").addEventListener("click", leaveGroup);
$("component-back").addEventListener("click", async () => {
  const parents = parentComponents.slice();
  const parent = parents.pop();
  if (!parent || !await openComponent(parent.path)) return;
  parentComponents = parents;
  updateBackLink();
  selectHierarchyNode(parent.key);
});
$("canvas-mode").addEventListener("change", () => {
  if (canvasLiveView.followedCanvas()) return;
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
  if (canvasLiveView.followedCanvas() || !current || busy || opening || playStartRequest === openId) return;
  pauseTimeline({ clearPreview: true });
  if (playSession) stopPlay();
  else {
    const owner = current;
    const request = openId;
    const canStart = () => owner === current && request === openId && !busy && !opening && !playSession;
    playStartRequest = request;
    try {
      const finishingNumber = finishNumberEdit(true, false);
      if (finishingNumber?.then) await finishingNumber;
      if (!canStart()) return;
      finishDrag(null, true);
      // Resolve queued page actions in Edit before creating a separate Play session.
      while (controllerChangeOwner === owner && controllerChanges.length) {
        const painted = await drawPreview();
        if (!canStart() || (!painted && !previewRendering && controllerChanges.length)) return;
      }
      playSession = { mode: $("canvas-mode").value, pages, controllerView, token: browserUUID(), events: [], sounds: new Set() };
    } finally {
      if (playStartRequest === request) playStartRequest = undefined;
    }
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
  if (target || event.target.closest?.(previewSoundTarget)) playGestures.set(event.pointerId, !target?.hasAttribute("data-fairy-button-template"));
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
  dismissPreviewTooltip($("scene"));
  for (const [origin, press] of livePlayPresses) if (!press.suppressClick) releaseLivePlayPress(origin, true);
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
for (const [type, action] of [["pointerdown", startDrag], ["pointermove", moveDrag], ["pointerup", finishDrag]]) {
  $("canvas-viewport").addEventListener(type, action);
}
for (const type of ["pointercancel", "lostpointercapture"]) {
  $("canvas-viewport").addEventListener(type, (event) => {
    // Transfer from an SVG child to the viewport also fires lostpointercapture.
    if (type === "lostpointercapture" && event.target !== event.currentTarget) return;
    if (relationTargetPick && relationTargetPick.pointerId === event.pointerId) relationTargetPick.pointerId = undefined;
    finishPolygonDrag(event, true);
    finishDrag(event, true);
  }, true);
}
$("canvas-viewport").addEventListener("pointerdown", (event) => {
  if (!relationTargetPick || handToolActive() || event.button !== 0 || event.isPrimary === false) return;
  skipCanvasClick = true;
  event.stopImmediatePropagation();
  const art = $("scene").querySelector(":scope > svg");
  // A redraw can replace the pressed SVG node before the browser dispatches click.
  if (!art?.contains(event.target) || relationTargetPick.pointerId !== undefined) return;
  event.currentTarget.setPointerCapture(event.pointerId);
  relationTargetPick.pointerId = event.pointerId;
}, true);
$("canvas-viewport").addEventListener("pointerup", (event) => {
  const picking = relationTargetPick;
  if (picking?.pointerId === undefined || picking.pointerId !== event.pointerId || event.button !== 0 ||
      !event.currentTarget.hasPointerCapture(event.pointerId)) return;
  picking.pointerId = undefined;
  event.stopImmediatePropagation();
  if (handToolActive()) return;
  const art = $("scene").querySelector(":scope > svg");
  const hits = document.elementsFromPoint(event.clientX, event.clientY);
  if (!art || !hits.some((hit) => art.contains(hit))) return;
  const layers = canvasLayersAt(event, art, undefined, hits).filter((layer) => !layer.hasAttribute("data-fairy-alpha-zero"));
  // Follow Edit's hit priority and keep decorations available with Alt or in the hierarchy.
  if (!event.altKey) layers.sort((left, right) =>
    Number(left.hasAttribute("data-fairy-untouchable")) - Number(right.hasAttribute("data-fairy-untouchable")));
  const keys = layers.map((layer) => layer.dataset.fairyKey);
  pickRelationTarget(keys.length ? keys : ["0"]);
}, true);
$("canvas-viewport").addEventListener("pointerdown", startPolygonDrag, true);
$("canvas-viewport").addEventListener("pointermove", movePolygonDrag, true);
$("canvas-viewport").addEventListener("pointerup", finishPolygonDrag, true);
$("canvas-viewport").addEventListener("contextmenu", polygonContextMenu, true);
$("canvas-viewport").addEventListener("click", (event) => {
  if (polygonEdit && !placementTool && !handToolActive() && !event.target.closest(".canvas-note-marker")) {
    event.preventDefault();
    event.stopPropagation();
  }
}, true);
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
    $(toggle).disabled = false;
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
    const presented = workspacePanel.getAttribute("data-fairy-layout-" + side);
    if (presented !== null && livePanels.setPanelOpen(side, presented !== "open")) {
      updatePanelToggles();
      canvasPresence.position();
      return;
    }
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
  if (!workspace || request?.workspace !== workspace.id || request.revision !== historicalRevision || busy || opening ||
      youTrackProblem || youTrackSession && request.subject !== youTrackSubject) return;
  const { path, matrixView } = request;
  if (matrixView && request.sourceRevision !== undefined && (!Number.isSafeInteger(request.sourceRevision) ||
      request.sourceRevision !== (path === current?.path ? current.revision : historicalRevision ?? workspace.revision))) return;
  if (path && !catalog.resources.some((resource) => resource.kind === "component" && resource.path === path)) return;
  event.preventDefault();
  if (path && path !== current?.path) void openComponent(path, { matrixView });
  else if (path && matrixView) void openCurrentMatrixView(matrixView);
});
window.addEventListener("beforeunload", (event) => {
  if (hasOpenDrafts() && !languageSwitching) { event.preventDefault(); event.returnValue = ""; }
});
window.addEventListener("pointerdown", (event) => {
  $("canvas-viewport").removeAttribute("data-keyboard-focus");
  if (playSession && event.button === 0 && event.isPrimary !== false && !canvasLiveView.followedCanvas()) {
    const stage = $("scene").firstElementChild;
    if (stage && !stage.contains(event.target)) dismissPreviewPopup(stage);
  }
}, true);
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
  if (previewFit && current && !drag?.resize) fitCanvas();
  else {
    refreshPreviewClips($("scene").firstElementChild);
    canvasNotes.position();
    canvasPresence.position();
  }
}).observe($("canvas-viewport"));
let refreshingTeamRevision = false;
let teamRevisionNotice;
const canRefreshTeam = () => !youTrackProblem && workspace && !document.hidden && !busy && !opening && !drag && !numberEdit && !numberCommit &&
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
    if (!youTrackProblem && workspace?.id === owner.id) status(t("Ekip revizyonu açılamadı.", "Could not open the team revision."), true);
  } finally { refreshingTeamRevision = false; }
}

async function refreshTeamStatus() {
  if (!canRefreshTeam() || teamViewWriting()) return;
  const owner = workspace, generation = youTrackGeneration;
  if (teamStatusRead?.owner === owner && teamStatusRead.generation === generation && !teamStatusRead.controller.signal.aborted) return;
  teamStatusRead?.controller.abort();
  const controller = new AbortController();
  const request = teamStatusRead = { owner, generation, controller };
  const current = () => teamStatusRead === request && workspace === owner && youTrackGeneration === generation &&
    !youTrackProblem && !controller.signal.aborted && !document.hidden;
  if (!document.querySelector("dialog[open]")) {
    void canvasNotes.refresh();
    if (canvasLiveView.followedCanvas()) void canvasLiveView.refreshNotes();
  }
  try {
    const response = await api(apiPath("/view"), { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]) });
    const project = await response.json();
    if (!current() || project?.id !== owner.id) return;
    syncWorkspaceView(project);
    syncYouTrackRole(project.role);
    void refreshTeamRevision(project.revision);
  } catch {
    if (current()) status(t("Ortak servis şu anda yanıt vermiyor.", "The shared service is not responding."), true);
  } finally {
    if (teamStatusRead === request) teamStatusRead = undefined;
  }
}

window.setInterval(refreshTeamStatus, 4500);

$("youtrack-reconnect").addEventListener("click", reconnectYouTrack);
window.addEventListener("focus", reconnectYouTrack);
window.addEventListener("online", reconnectYouTrack);
window.addEventListener("pageshow", reconnectYouTrack);
document.addEventListener("visibilitychange", reconnectYouTrack);
initLanguage(switchLanguage);
listWorkspaces(true);

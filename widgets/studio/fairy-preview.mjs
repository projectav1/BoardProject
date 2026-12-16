import { canonicalImageFillMethod, canonicalRelationRule, highResolutionImageStem, imageFillPercentage, indexHighResolutionImages, listItemDisplayAttrs, listRowCountAttribute, readXmlBoolean, readXmlInt32 } from "../../lib/fairy-project.mjs";
import { applyJtaPlayCommands, createJtaPlayback, createJtaTimelinePlayback, readJtaResponse, restoreJtaPlayback } from "./fairy-jta.mjs";
import { controllerHomePage, instanceControllerBindings } from "./fairy-controller-data.mjs";
import { advanceTransitions, attachTransitionCues, detachTransitions, nestedFrames, reverseTransitionTimeline } from "./fairy-playback.mjs";
import { moviePlaybackCommands, movieTimelineSteps, readTransition, sampleEasing, sampleTransition, seekTransitionAnimation } from "./fairy-transition.mjs";
import { t } from "./fairy-i18n.mjs";
import { alignScrollPage, createScrollPlayback, listItemScrollPosition, scrollMotionOptions, scrollRefreshGeometry, scrollScreenScale, snapScrollItems } from "./fairy-scroll.mjs";
import { parseBitmapFont } from "./fairy-bitmap-font.mjs";
import { readOpenTypeFont } from "./fairy-font.mjs";
import { loadFontAtlas } from "./fairy-font-atlas.mjs";
import { commitPreviewTooltips } from "./fairy-tooltips.mjs";
import { expandTextTemplate, externalGlyphQuad, externalGlyphRasterBounds, externalTextDecoration, fairyFontSize, fairyTextLayout, fairyTextOutline, inlineImageExtent, projectFairyText, textGutter, textMeshVertexLimit, trueTypeGlyphInk, trueTypeGlyphQuad } from "./fairy-text.mjs";
import { gradientTexture, textGradient } from "./fairy-text-gradient.mjs";
import { inputFieldEdit, inputFieldReplacement, inputFieldValue, inputRestriction, inputSelectionGeometry, validSharedInputEdit, validSharedInputRestore, validSharedInputText } from "./fairy-input.mjs";
import { isTreeList, treeRows } from "./fairy-tree.mjs";
import { polygonMesh, polygonPoints, regularPolygonGeometry } from "./fairy-polygon.mjs";
import { editCanvasHit, pixelHitPath, pixelHitRuns } from "./fairy-hit-test.mjs";
import { canCombineSkeletonPatches, isSkeletonLoader, readSkeletonAsset, skeletonColorMatrix, skeletonFrameTime, skeletonOptions, skeletonPatches,
  unpremultiplyAtlas, usesImageShader } from "./fairy-skeleton.mjs";
import { createRectPaintBranches, paintingClipPoints, viewportBoundsIn } from "./fairy-rect-paint.mjs";
import { composeBlend, createColorTransfer, toLinearColor, toLinearVertexColor, toScreenColor } from "./fairy-blend.mjs";
import { opaquePng, svgRasterSize, withinImagePreviewLimit } from "./fairy-image-binary.mjs";
import { blurClipPredicate, fairyBlurPixels } from "./fairy-blur.mjs";

const svgNamespace = "http://www.w3.org/2000/svg";
const renderRequests = new WeakMap();
const loadedFonts = new WeakMap();
const browserTextMetrics = new WeakMap();
const maxBrowserTextMetrics = 8192;
const externalGlyphTiles = new WeakMap();
const editorDefaultFont = { name: "Source Han Sans CN Medium", path: "source-han-sans-cn-medium.otf" };
const previewScroll = new WeakMap();
const previewControllers = new WeakMap();
const inputEditStarts = new WeakMap();
const sharedInputControls = new WeakMap();
const editorControllers = new WeakMap();
const previewEditorObservation = new WeakMap();
const previewStage = new WeakMap();
const previewSafeAreaGuides = new WeakMap();
const positionRelationModels = new WeakMap();
const relationRules = new Map();
const relationRuleLists = new WeakMap();
const observedHover = new WeakSet();
const clipPixelRefresh = new WeakMap();
const clipPixelDocuments = new WeakSet();
const clipPixelFrames = new WeakMap();
const initialClipObservers = new WeakMap();
const thumbnailFontsByArt = new WeakMap();
const thumbnailClipsByArt = new WeakMap();
const artworkCopies = new WeakMap();
const rectangularClipExempt = new WeakSet();
const rectangularPaintBoundaries = new WeakMap();
const rectangularPaintWrappers = new WeakMap();
const previewPopupClosers = new WeakMap();
const previewSliderDrags = new WeakMap();
const previewSliderControls = new WeakMap();
const previewMedia = new WeakMap();
const previewTextMeshes = new WeakMap();
const gearPageRecords = new WeakMap();
const faceAlphaArtwork = new WeakMap();
const transitionDefinitions = new WeakMap();
const transitionTargets = new WeakMap();
const resourceIndexes = new WeakMap();
const publishedGroupSources = new WeakMap();
const imageBlendModes = new Set(["none", "add", "multiply", "screen"]);
let renderSerial = 0;
let sharedInputSession = 0;

function browserTextMeasure(doc, context) {
  if (!context) return undefined;
  const fonts = doc.fonts;
  let cache = browserTextMetrics.get(doc);
  if (!cache || cache.fonts !== fonts) {
    const styles = new Map();
    cache = { fonts, styles, count: 0, clear() { styles.clear(); this.count = 0; } };
    const created = cache;
    for (const event of ["loading", "loadingdone", "loadingerror"]) fonts?.addEventListener?.(event, () => created.clear());
    browserTextMetrics.set(doc, cache);
  }
  const { lang, dir } = doc.documentElement ?? {};
  if (cache.fontCount !== fonts?.size || cache.lang !== lang || cache.dir !== dir) {
    cache.clear();
    Object.assign(cache, { fontCount: fonts?.size, lang, dir });
  }
  return (font, character) => {
    const loading = fonts?.status === "loading";
    if (loading !== Boolean(cache.loading)) {
      cache.clear();
      cache.loading = loading;
    }
    let glyphs = cache.styles.get(font);
    const saved = glyphs?.get(character);
    if (!loading && saved) return saved;
    context.font = font;
    const metrics = context.measureText(character);
    if (!loading) {
      if (cache.count === maxBrowserTextMetrics) {
        cache.clear();
        glyphs = undefined;
      }
      if (!glyphs) cache.styles.set(font, glyphs = new Map());
      glyphs.set(character, metrics);
      cache.count++;
    }
    return metrics;
  };
}

export function previewSliderControl(node) {
  return previewSliderControls.get(node);
}

export function refreshPreviewSafeArea(mount, show) {
  const refresh = previewSafeAreaGuides.get(mount.firstElementChild);
  if (!refresh) return false;
  refresh(show);
  return true;
}

export const previewPopupDismissKey = "root:combo-dismiss";
export const previewSoundTarget = "[data-fairy-play-sound]";

export function stopPreviewStageSounds(mount) {
  const sounds = previewControllers.get(mount)?.stageSounds;
  if (!sounds) return;
  const staged = [...sounds.values()];
  sounds.clear();
  for (const { hide } of staged) hide?.();
}

function orderStageSounds(sounds) {
  return new Map([...sounds].sort(([, a], [, b]) => a.scope.localeCompare(b.scope, "en", { numeric: true })));
}

function playStageChanges(previous, next) {
  for (const [identity, { hide }] of previous ?? []) if (!next.has(identity)) hide?.();
  for (const [identity, { show }] of next) if (!previous?.has(identity)) show?.();
}

export function dismissPreviewPopup(art) {
  return previewPopupClosers.get(art)?.() ?? false;
}

function playClickDistance(art, { clientX, clientY }) {
  const stage = previewStage.get(art);
  const units = art?.getScreenCTM ? scrollScreenScale(art) : [1, 1];
  const scale = units.map((unit, axis) => stage ? stage.physicalSize[axis] / stage.size[axis] / unit : 1);
  return (event) => Math.max(Math.abs((event.clientX - clientX) * scale[0]), Math.abs((event.clientY - clientY) * scale[1]));
}

export function trackPlayClick(art, event) {
  const distanceFromPress = playClickDistance(art, event);
  const { pointerType } = event;
  const threshold = pointerType === "touch" ? 50 : 10;
  let cancelled = false;
  return (event) => {
    const distance = distanceFromPress(event);
    cancelled ||= distance > 50;
    return !cancelled && distance <= threshold;
  };
}

export function treeClickCount(clicks, art, event) {
  const previous = clicks.last;
  const { pointerType, timeStamp } = event;
  const elapsed = timeStamp - previous?.timeStamp;
  const double = previous && previous.pointerType === pointerType && elapsed >= 0 && elapsed < 350 &&
    previous.distance(event) < (pointerType === "touch" ? 50 : 10);
  clicks.last = double ? undefined : { pointerType, timeStamp, distance: playClickDistance(art, event) };
  return double ? 2 : 1;
}

export function setPreviewInputValue(control, value, { publish = true, origin } = {}) {
  return (validSharedInputText(value) || validSharedInputEdit(value) || validSharedInputRestore(value)) &&
    Boolean(sharedInputControls.get(control)?.(value, publish, origin));
}

export function preservePreviewInputFocus(control) {
  const original = inputEditStarts.get(control);
  const { selectionStart, selectionEnd, selectionDirection, scrollLeft, scrollTop } = control;
  return (next) => {
    next.focus({ preventScroll: true });
    if (original !== undefined) inputEditStarts.set(next, original);
    if (typeof selectionStart === "number") next.setSelectionRange(selectionStart, selectionEnd, selectionDirection);
    next.scrollLeft = scrollLeft;
    next.scrollTop = scrollTop;
  };
}

const tags = new Set(["image", "loader", "component", "text", "richtext", "inputtext", "graph", "group", "list", "tree", "movieclip", "jta", "loader3d", "loader3D"]);
const isFittedLoader = (tag) => tag === "loader" || isSkeletonLoader(tag);
const imageTypes = new Set(["png", "jpg", "jpeg", "webp", "gif", "bmp", "svg", "ico", "avif", "tga"]);
const catalogPixelSize = (resource) => Array.isArray(resource?.pixelSize) && resource.pixelSize.length === 2 &&
  resource.pixelSize.every((axis) => Number.isSafeInteger(axis) && axis > 0) ? resource.pixelSize : undefined;
const supportsTiledSvg = new WeakMap();
const imageFlips = new Map([
  ["hz", 1], ["horizontal", 1], ["1", 1], ["vt", 2], ["vertical", 2], ["2", 2], ["both", 3], ["3", 3]
]);
// The radial centers are relative to the image. Angles are clockwise quarter-turns in screen coordinates.
const radialFills = {
  radial90: {
    turns: 1,
    centers: [[0, 0, 0], [1, 0, 1], [0, 1, 3], [1, 1, 2]]
  },
  radial180: {
    turns: 2,
    centers: [[.5, 0, 0], [.5, 1, 2], [0, .5, 3], [1, .5, 1]]
  },
  radial360: {
    turns: 4,
    centers: [[.5, .5, 3], [.5, .5, 1], [.5, .5, 2], [.5, .5, 0]]
  }
};
// Unity's tiled-slice mask uses these display cells in row order.
const tiledSliceBits = [0, 1, 0, 4, 16, 8, 0, 2, 0];
const textTags = new Set(["text", "richtext", "inputtext"]);
const previewEntryLimit = 4500;
const textMeshFields = ["font", "fontSize", "color", "align", "vAlign", "autoSize", "singleLine", "bold", "italic", "underline", "strike",
  "leading", "letterSpacing", "ubb", "stroke", "strokeSize", "strokeColor", "shadowColor", "shadowOffset"];
const translucentTextColor = (value) => typeof value === "string" && /^#?(?!ff)[\da-f]{8}$/i.test(value.trim());
const inputText = (node, attrs) => node.tag === "inputtext" || node.tag === "text" && flag(attrs.input);
const axisAligned = (a, b, c, d) => Math.abs(b) < 1e-8 && Math.abs(c) < 1e-8 || Math.abs(a) < 1e-8 && Math.abs(d) < 1e-8;
export const controllerKey = (scope, name) => scope + ":controller:" + name;

export function setPreviewClipMounts(surface, mounts) {
  clipPixelRefresh.set(surface, () => {
    for (const mount of mounts) clipPixelRefresh.get(mount.firstElementChild)?.();
  });
}

export function refreshPreviewClips(surface) {
  const refresh = clipPixelRefresh.get(surface);
  if (refresh) refresh();
  else for (const art of surface?.querySelectorAll?.("svg[data-fairy-pixel-clips]") ?? []) clipPixelRefresh.get(art)?.();
}

function queueClipPixelRefresh(view, read) {
  let pending = clipPixelFrames.get(view);
  if (!pending) {
    pending = new Set();
    clipPixelFrames.set(view, pending);
    view.requestAnimationFrame(() => {
      clipPixelFrames.delete(view);
      const writes = [];
      for (const read of pending) read(writes);
      for (const write of writes) write();
    });
  }
  pending.add(read);
}

function sameClipPixels(previous, matrix, ratio) {
  if (!previous || previous.ratio !== ratio) return false;
  const old = previous.matrix;
  if (old.a !== matrix.a || old.b !== matrix.b || old.c !== matrix.c || old.d !== matrix.d) return false;
  const x = (matrix.e - old.e) * ratio, y = (matrix.f - old.f) * ratio;
  return Math.abs(x - Math.round(x)) < 1e-6 && Math.abs(y - Math.round(y)) < 1e-6;
}

function wholePixelViewport(bounds, { a, b, c, d, e, f }, pixelRatio) {
  if (!axisAligned(a, b, c, d)) return;
  const axes = Math.abs(a) > 1e-8 ? [[a, e], [d, f]] : [[b, f], [c, e]];
  if (axes.some(([scale, offset]) => !Number.isFinite(scale + offset) || !scale)) return;
  const round = (start, length, [scale, offset]) => {
    const first = (offset + scale * start) * pixelRatio;
    const last = first + scale * length * pixelRatio;
    // A partial edge pixel can show list ink where a neighboring bitmap has already stopped painting.
    const low = Math.ceil(Math.min(first, last) - 1e-6);
    const high = Math.floor(Math.max(first, last) + 1e-6);
    const position = (scale > 0 ? low : high) / pixelRatio;
    return [(position - offset) / scale, Math.max(0, high - low) / Math.abs(scale * pixelRatio)];
  };
  const [x, width] = round(bounds.x, bounds.width, axes[0]);
  const [y, height] = round(bounds.y, bounds.height, axes[1]);
  return { x, y, width, height };
}

function updateButtonHover(mount, element, point, trigger = true) {
  const preview = previewControllers.get(mount);
  if (!preview) return;
  const { buttonHover, hoverTargets, hoverControls } = preview;
  const hovered = new Map();
  for (let group = element?.closest?.("[data-fairy-play-key]"); group && mount.contains(group);
    group = group.parentElement?.closest("[data-fairy-play-key]")) {
    const control = hoverControls.get(group);
    if (control) hovered.set(group.dataset.fairyPlayKey, control);
  }
  for (const previous of buttonHover.keys()) {
    if (hovered.has(previous)) continue;
    buttonHover.delete(previous);
    const control = hoverTargets.get(previous);
    if (control && mount.contains(control.group)) control.update(trigger);
  }
  for (const [key, control] of hovered) {
    const entering = !buttonHover.has(key) || hoverTargets.get(key) !== control;
    hoverTargets.set(key, control);
    buttonHover.set(key, point);
    if (entering) control.update(trigger);
  }
}

function observeButtonHover(mount) {
  if (observedHover.has(mount)) return;
  observedHover.add(mount);
  const move = (event) => {
    if (event.pointerType !== "touch" && event.isPrimary !== false) updateButtonHover(mount, event.target, [event.clientX, event.clientY]);
  };
  mount.addEventListener("pointerover", move);
  mount.addEventListener("pointermove", move);
  mount.addEventListener("pointerleave", (event) => {
    if (event.pointerType !== "touch" && event.isPrimary !== false) updateButtonHover(mount);
  });
}

export function previewControllerPage(mount, scope, name) {
  return previewControllers.get(mount)?.states.get(scope)?.state.get(name);
}

export function storeEditorControllerView(view, pages) {
  const cached = editorControllers.get(view);
  if (!cached) return;
  const save = ({ state, inputs, nested, positions, responsive, groupLook, path, instanceId }, root = false) => ({
    state: [...state],
    inputs: [...inputs].map(([name, value]) => [name, value, root && value === pages.get(name)]),
    nested: [...nested].map(([id, overrides]) => [id, [...overrides]]),
    positions, responsive, groupLook, path, instanceId,
  });
  const scopes = [...cached.scopes ?? []].filter(([scope]) => scope !== "root").map(([scope, value]) => [scope, save(value)]);
  return { owner: cached.owner, ...save(cached.state, true), scopes };
}

export function readEditorControllerView(saved, pages) {
  const view = {};
  if (typeof saved?.owner !== "string") return view;
  try {
    const load = (value) => ({
      state: new Map(value.state),
      // Unchanged editor inputs keep their identity when the saved view is restored.
      inputs: new Map(value.inputs.map(([name, input, usesPage]) => [name, usesPage ? pages.get(name) : input])),
      nested: new Map(value.nested.map(([id, overrides]) => [id, new Map(overrides)])),
      positions: value.positions, responsive: value.responsive, groupLook: value.groupLook, path: value.path, instanceId: value.instanceId,
    });
    const state = load(saved);
    const scopes = new Map((saved.scopes ?? []).map(([scope, value]) => [scope, load(value)]));
    scopes.set("root", state);
    editorControllers.set(view, { owner: saved.owner, state, scopes });
  } catch {}
  return view;
}

export function applyPreviewScrollGesture(mount, { key, origin, value }) {
  return previewScroll.get(mount)?.playback?.relay(key, origin, value);
}

export function cancelPreviewScrollGesture(mount) {
  previewScroll.get(mount)?.playback?.cancelRemote(true);
}

export function cancelPreviewRender(mount) {
  renderRequests.delete(mount);
  initialClipObservers.get(mount?.firstElementChild)?.();
}

export function advancePreviewPositions(mount, root, session, time) {
  const runtime = previewControllers.get(mount);
  return runtime && runtime.session === session ? runtime.advancePositions?.(root, time) : undefined;
}

export function applyObservedPreviewPositions(mount, root, session, observation, canAdvance) {
  const runtime = previewControllers.get(mount);
  return runtime && runtime.session === session ? runtime.applyObservedPositions?.(root, observation, canAdvance) : undefined;
}

export function applyObservedPreviewScroll(mount, root, session, offsets) {
  const runtime = previewControllers.get(mount);
  return runtime && runtime.session === session ? runtime.applyObservedScroll?.(root, offsets) : undefined;
}

export function applyObservedPreviewButtons(mount, root, session, buttons, scroll) {
  const runtime = previewControllers.get(mount);
  return runtime && runtime.session === session ? runtime.applyObservedButtons?.(root, buttons, scroll) : undefined;
}

export function previewScrollOffsets(mount) {
  // Panes replace each recorded position with a copy, so older samples stay immutable.
  return [...previewScroll.get(mount)?.offsets ?? []];
}

export function previewObservation(mount) {
  const runtime = previewControllers.get(mount);
  const clips = runtime ? [...previewMedia.get(mount)?.clocks ?? []]
    .sort(([left], [right]) => left.localeCompare(right)) : [];
  const movies = clips.flatMap(([key, { movieSample }]) => movieSample ? [[key, movieSample]] : []);
  const skeletons = clips.flatMap(([key, { skeletonSample }]) => skeletonSample ? [[key, skeletonSample]] : []);
  const scopes = runtime?.visibleControllers ?? previewEditorObservation.get(mount);
  const controllers = [], positions = [], layouts = [], safeLayouts = [], fontSizes = [], loaderSizes = [],
    orders = [], buttonProperties = [];
  const gears = [...runtime?.visibleGears ?? []];
  for (const [scope, snapshot] of scopes ?? []) {
    if (snapshot.state.size) controllers.push([scope, [...snapshot.state]]);
    if (snapshot.positions?.corrections.length) positions.push([scope, snapshot.positions.corrections]);
    const boxes = snapshot.responsive?.boxes ?? [];
    const loader = snapshot.loaderLayout;
    if (loader?.retained && !boxes.some(([key]) => key === loader.root)) {
      layouts.push([scope, [...boxes, [loader.root, [0, 0, ...loader.size]]]]);
    } else if (boxes.length) layouts.push([scope, boxes]);
    if (snapshot.safeLayout?.length) safeLayouts.push([scope, snapshot.safeLayout]);
    if (snapshot.fontSizes?.length) fontSizes.push([scope, snapshot.fontSizes]);
    if (snapshot.loaderSizes?.size) {
      const held = [];
      for (const [key, value] of snapshot.loaderSizes) if (value.held) held.push([key, value.size]);
      if (held.length) loaderSizes.push([scope, held.sort(([left], [right]) => left.localeCompare(right))]);
    }
    if (snapshot.radioDepth?.changed) orders.push([scope, snapshot.radioDepth.keys]);
    if (snapshot.buttonProperties?.pages.length) buttonProperties.push([scope, snapshot.buttonProperties]);
    for (const [key, sample] of snapshot.groupLook?.values ?? []) {
      gears.push([groupLookKey(scope, snapshot.path, key), sample]);
    }
  }
  const textAlpha = faceAlphaArtwork.get(mount.firstElementChild) === false ? [] :
    [...new Set([...mount.querySelectorAll("[data-fairy-face-alpha]")]
      .filter((node) => !node.closest?.("[data-fairy-tooltip]"))
      .map((node) => node.getAttribute("data-fairy-face-alpha")))].sort().map((key) => [key, true]);
  return {
    scroll: previewScrollOffsets(mount),
    controllers,
    buttons: [...mount.querySelectorAll("[data-fairy-play-key][data-fairy-button-state]")]
      .filter((node) => !node.closest?.("[data-fairy-tooltip]"))
      .map((button) => {
        const { fairyPlayKey, fairyButtonState: state } = button.dataset;
        return [fairyPlayKey, button.hasAttribute("data-fairy-button-shade-applied") ? { state, shadeApplied: true } : state];
      }),
    frames: runtime ? [...runtime.transitions].filter(([, { samples }]) => samples.length).map(([scope, { samples }]) => [scope, samples.map((frame) => ({
      name: frame.transition.name, time: frame.time, active: frame.active, cycle: frame.cycle, began: frame.began,
    }))]) : [],
    gears,
    ...(positions.length && { positions }),
    ...(layouts.length && { layouts }),
    ...(safeLayouts.length && { safeLayouts }),
    ...(fontSizes.length && { fontSizes }),
    ...(loaderSizes.length && { loaderSizes }),
    ...(orders.length && { orders }),
    ...(buttonProperties.length && { buttonProperties }),
    ...(textAlpha.length && { textAlpha }),
    ...(movies.length && { movies }),
    ...(skeletons.length && { skeletons }),
  };
}
const outlineTypes = new Map([
  ["Button", "Button"], ["GList", "List"], ["GTree", "Tree"], ["Group", "Group"], ["Label", "Label"], ["Component", "Component"],
  ["Loader", t("Yükleyici", "Loader")], ["Loader3D", t("3B yükleyici", "3D Loader")],
  ["ComboBox", "ComboBox"], ["Slider", "Slider"], ["ProgressBar", "ProgressBar"], ["ScrollBar", "ScrollBar"]
]);
export const fairyObjectTypes = {
  frame: "Component", component: "Component", list: "GList", tree: "GTree", group: "Group", image: "Image",
  loader: "Loader", loader3d: "Loader3D", loader3D: "Loader3D", text: "Text", richtext: "RichText", inputtext: "InputText",
  movieclip: "MovieClip", jta: "MovieClip", graph: "Graph",
};

export function fairyObjectType(node, templateType, attrs = node.attrs) {
  if (node.tag === "component") return attrs.extention || attrs.extension || templateType || "Component";
  if (inputText(node, attrs)) return "InputText";
  if (isTreeList(node)) return "GTree";
  return Object.hasOwn(fairyObjectTypes, node.tag) ? fairyObjectTypes[node.tag] : node.tag;
}

const axes = {
  left: [0, 0], center: [0, .5], right: [0, 1],
  top: [1, 0], middle: [1, .5], bottom: [1, 1]
};

const attrsOf = (node) => node?.attrs ?? {};
const nodesOf = (node, tag) => (node?.children ?? []).filter((child) => !tag || child.tag === tag);
const nodeOf = (node, tag) => (node?.children ?? []).find((child) => child.tag === tag);
const csv = (value) => typeof value === "string" && value !== "" ? value.split(",") : [];
const flag = (value) => value === true || value === "true" || value === "1";
const no = (value) => value === false || value === "false" || value === "0";
const imageOption = (value) => String(value ?? "").trim().toLowerCase();
const loaderFillModes = ["none", "scale", "scaleMatchHeight", "scaleMatchWidth", "scaleFree", "scaleNoBorder"];
const skeletonFillModes = new Map(loaderFillModes.flatMap((mode, index) => [[mode.toLowerCase(), mode], [String(index), mode]]));
function imageFillMethod(value) {
  const method = canonicalImageFillMethod(value);
  return method === "none" ? undefined : method;
}

function imageFillRatio(value) {
  // ProgressBar assigns its runtime ratio directly. FairyGUI reads XML percentages as integers.
  return (typeof value === "number" ? clamp(value, 0, 100) : imageFillPercentage(value)) / 100;
}
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const numeric = (value, fallback = 0) => {
  if (value === "" || value == null) return fallback;
  const number = Number(value);
  return Number.isFinite(number) ? clamp(number, -1e6, 1e6) : fallback;
};
const numbers = (value, fallbacks) => {
  const parts = Array.isArray(value) ? value : csv(value);
  return fallbacks.map((fallback, index) => numeric(parts[index], fallback));
};
const pairMap = (value) => {
  const parts = csv(value);
  const result = new Map();
  for (let index = 0; index + 1 < parts.length; index += 2) result.set(parts[index], parts[index + 1]);
  return result;
};

function vertexOpacity(byte, opacity) {
  return Math.trunc(Math.fround(byte * opacity)) / 255;
}

function colorChannels(value, opacity = 1) {
  const hex = typeof value === "string" ? value.trim().replace(/^#/, "") : "";
  if (!/^(?:[\da-f]{6}|[\da-f]{8})$/i.test(hex)) return null;
  const rgb = hex.slice(-6).match(/../g).map((pair) => parseInt(pair, 16));
  const byte = hex.length === 8 ? parseInt(hex.slice(0, 2), 16) : 255;
  return [...rgb, vertexOpacity(byte, opacity)];
}

function paint(value, fallback, opacity, convert) {
  if (value === "none") return "none";
  const rgba = colorChannels(value, opacity);
  if (!rgba) return fallback;
  if (convert) for (let i = 0; i < 3; i++) rgba[i] = 255 * convert(rgba[i] / 255);
  return "rgba(" + rgba.join(",") + ")";
}

const rgbLuminance = [.299, .587, .114];
const keepAlpha = [0, 0, 0, 1, 0];

function straightVertexPaint(value, fallback, linear, gray) {
  const rgb = (colorChannels(value)?.slice(0, 3) ?? fallback).map(channel => linear ? 255 * toLinearVertexColor(channel / 255) : channel);
  if (gray) rgb.fill(rgb.reduce((sum, channel, index) => sum + channel * rgbLuminance[index], 0));
  return `rgba(${rgb.join(",")},1)`;
}

function fairyColorMatrix(a, { keepIdentity = false } = {}) {
  const filter = imageOption(a.filter);
  const source = a.colorFilter ?? (filter === "color" || filter === "1" ? a.filterData : undefined);
  const parts = Array.isArray(source) ? source : csv(source);
  if (parts.length !== 4) return null;
  const [brightness, contrast, saturation, hue] = parts.map((part) => numeric(part));
  if (!keepIdentity && brightness === 0 && contrast === 0 && saturation === 0 && hue === 0) return null;

  // FairyGUI composes the four adjustments before the shader clamps the result.
  const contrastFactor = 1 + contrast;
  const offset = brightness * contrastFactor - contrast * 128 / 255;
  const saturationFactor = 1 + saturation;
  const angle = hue % 2 * Math.PI;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const [red, green, blue] = rgbLuminance;
  const hueAxes = [[-red, -green, 1 - blue], [.143, .14, -.283], [red - 1, green, blue]];
  const rgb = hueAxes.flatMap((axis, row) => [
    ...axis.map((coefficient, column) => {
      const luma = rgbLuminance[column];
      const hueCoefficient = (row === column ? cos : 0) + (1 - cos) * luma + coefficient * sin;
      return contrastFactor * (saturationFactor * hueCoefficient - saturation * luma);
    }),
    0, offset
  ]);
  return [...rgb, ...keepAlpha];
}

function composeColorMatrices(outer, inner) {
  if (!outer || !inner) return outer ?? inner;
  return outer.map((parameter, index) => {
    const column = index % 5;
    const row = index - column;
    return outer[row] * inner[column] + outer[row + 1] * inner[column + 5] +
      outer[row + 2] * inner[column + 10] + outer[row + 3] * inner[column + 15] +
      (column === 4 ? parameter : 0);
  });
}

function tintMatrix(color, gray, opacity = 1, linear) {
  const [red, green, blue, alpha] = colorChannels(color, opacity) ?? [255, 255, 255, vertexOpacity(255, opacity)];
  if (!gray && red === 255 && green === 255 && blue === 255 && alpha === 1) return null;
  const [r, g, b] = [red, green, blue].map(channel => linear ? toLinearVertexColor(channel / 255) : channel / 255);
  const luminance = [rgbLuminance[0] * r, rgbLuminance[1] * g, rgbLuminance[2] * b, 0, 0];
  const rgb = gray ? [...luminance, ...luminance, ...luminance] : [r, 0, 0, 0, 0, 0, g, 0, 0, 0, 0, 0, b, 0, 0];
  return [...rgb, 0, 0, 0, alpha, 0];
}

function fileExtension(resource) {
  return (resource?.extension || resource?.path?.split(".").at(-1) || "").replace(/^\./, "").toLowerCase();
}

function radialFillPoints(method, origin, amount, clockwise, width, height) {
  const { turns, centers } = radialFills[method];
  const center = centers[origin] ?? (turns === 1 ? centers[0] : undefined);
  if (!center) return [];
  const f32 = Math.fround;
  width = f32(width);
  height = f32(height);
  amount = f32(amount);
  if (amount === 1) return [[0, 0], [width, 0], [width, height], [0, height]];
  const [x, y, quarter] = center;
  const cx = f32(x * width), cy = f32(y * height);
  const turn = Math.PI / 2, full = Math.PI * 2;
  const startQuarter = quarter + (!clockwise && turns < 4 ? turns : 0);
  const direction = clockwise ? 1 : -1;
  const progress = f32(turns * amount);
  const complete = Math.floor(progress);
  const fraction = progress - complete;
  const turnIndex = (value) => (value + 8) % 4;
  const edges = [[width, cy], [cx, height], [0, cy], [cx, 0]];
  const boundary = startQuarter + direction * complete;
  let end = edges[turnIndex(boundary)];
  // A half-fill ends in its first quarter when a native half-plane uses <= 50%.
  const endOfQuarter = fraction === 0 && complete % 2 === 1;
  if (fraction || endOfQuarter) {
    const activeQuarter = endOfQuarter ? boundary - direction : boundary;
    const quadrant = turnIndex(activeQuarter - Number(!clockwise));
    const flipX = quadrant === 1 || quadrant === 2;
    const flipY = quadrant >= 2;
    const forward = clockwise !== (flipX !== flipY);
    const portion = endOfQuarter ? 1 : fraction;
    const ratio = forward ? portion : f32(1 - portion);
    const left = flipX ? 0 : cx, top = flipY ? 0 : cy;
    const w = flipX ? cx : f32(width - cx), h = flipY ? cy : f32(height - cy);
    const tan = f32(Math.tan(f32(f32(turn) * ratio)));
    const right = f32(left + w), bottom = f32(top + h);
    const hitY = ratio === 1 ? Infinity : f32(top + f32(w * tan));
    if (hitY > bottom) {
      const hitX = f32(left + f32(h / tan));
      end = [flipX ? f32(w - hitX) : hitX, flipY ? top : bottom];
    } else {
      end = [flipX ? left : right, flipY ? f32(h - hitY) : hitY];
    }
  }
  const sweep = progress * turn;
  const start = startQuarter * turn;
  const epsilon = 1e-10;
  const crossedCorners = [[0, 0], [width, 0], [width, height], [0, height]]
    .filter(([px, py]) => px !== cx || py !== cy)
    .map((point) => {
      const angle = Math.atan2(point[1] - cy, point[0] - cx);
      return { point, offset: ((angle - start) * direction + full * 2) % full };
    })
    .filter(({ offset }) => offset > epsilon && offset < sweep - epsilon)
    .sort((left, right) => left.offset - right.offset)
    .map(({ point }) => point);
  return [[cx, cy], edges[turnIndex(startQuarter)], ...crossedCorners, end];
}

function sliceAxis(sourceSize, targetSize, gridStart, gridSize, flipped, density) {
  // FairyGUI builds the slice cuts in texture pixels before dividing by density.
  const f32 = Math.fround;
  const physicalSize = f32(f32(sourceSize) * density);
  const extent = f32(f32(targetSize) * density);
  const first = f32(clamp(gridStart, 0, physicalSize));
  const size = f32(clamp(gridSize, 0, physicalSize - first));
  const leading = flipped ? f32(physicalSize - f32(first + size)) : first;
  const trailing = f32(physicalSize - f32(leading + size));
  const compressed = extent < f32(physicalSize - size);
  let split = leading;
  if (compressed) {
    const ratio = f32(leading / trailing);
    split = f32(f32(extent * ratio) / f32(1 + ratio));
  }
  return {
    source: [0, leading / density, f32(leading + size) / density, sourceSize],
    target: [0, split, compressed ? split : f32(extent - trailing), extent],
    period: size,
  };
}

const densityOptions = new Map([["include2x", 1], ["include3x", 2], ["include4x", 4]]);

function publishedDensityMask(settings) {
  let mask = 0;
  // Both forms write to the same mask in JSON order.
  for (const [name, value] of Object.entries(settings)) {
    if (name === "includeHighResolution") mask = Number(value) & 7;
    else {
      const bit = densityOptions.get(name);
      if (bit) mask = flag(value) ? mask | bit : mask & ~bit;
    }
  }
  return mask;
}

export function indexResources(catalog, branch) {
  const normalBranch = (value) => value === "main" ? "" : value || "";
  const branchKey = normalBranch(branch);
  const previous = catalog && resourceIndexes.get(catalog);
  if (previous && previous.branch === branchKey && previous.resources === catalog.resources) return previous.index;
  const byPath = new Map();
  const byUrl = new Map();
  const byPackageName = new Map();
  const imageVariants = indexHighResolutionImages(catalog?.resources ?? []);
  const stageSoundPaths = new Set();
  const addUrl = (key, resource) => {
    const layer = normalBranch(resource.branch);
    if (layer && layer !== branchKey) return;
    const previous = byUrl.get(key);
    if (!previous || layer === branchKey && layer !== normalBranch(previous.branch)) byUrl.set(key, resource);
  };
  for (const resource of catalog?.resources ?? []) {
    if (!resource.path) continue;
    byPath.set(resource.path, resource);
    if (resource.hasStageSound) stageSoundPaths.add(resource.path);
    byPackageName.set(resource.packageName, resource.packageId);
    addUrl(resource.packageId + resource.id, resource);
    addUrl(resource.packageName + "/" + resource.name, resource);
    addUrl(resource.packageName + "/" + resource.name?.replace(/\.[^.]+$/, ""), resource);
  }
  if (stageSoundPaths.size) {
    const usages = Map.groupBy(catalog.references ?? [], ({ target }) => target);
    for (const path of stageSoundPaths) for (const { path: owner } of usages.get(path) ?? []) stageSoundPaths.add(owner);
  }
  const projectPrefix = catalog?.entry?.slice(0, catalog.entry.lastIndexOf("/") + 1) ?? "";
  const packageAt = (path) => path?.slice(projectPrefix.length).split("/")[1];
  const packageId = (path) => byPath.get(path)?.packageId ?? byPackageName.get(packageAt(path));
  const index = {
    byPath, imageVariants, stageSoundPaths,
    url(value) {
      return typeof value === "string" && value.startsWith("ui://") ? byUrl.get(value.slice(5)) : undefined;
    },
    source(attrs, path) {
      const id = attrs.pkg || packageId(path);
      const direct = attrs.src && byUrl.get(id + attrs.src);
      if (direct || !attrs.fileName) return direct;
      const packageName = [...byPackageName].find(([, pkg]) => pkg === id)?.[0] ?? packageAt(path);
      const file = packageName + "/" + attrs.fileName.replace(/^\//, "");
      return (branchKey ? byPath.get(projectPrefix + "assets_" + branchKey + "/" + file) : undefined) ??
        byPath.get(projectPrefix + "assets/" + file);
    }
  };
  if (catalog) resourceIndexes.set(catalog, { branch: branchKey, resources: catalog.resources, index });
  return index;
}

function orientSize(width, height, landscape) {
  return landscape === (width >= height) ? [width, height] : [height, width];
}

const orientationIds = [1, 2, 3, 4];
const orientationNames = { portrait: 1, portraitupsidedown: 2, landscape: 3, landscapeleft: 3, landscaperight: 4 };
const fullScreenDevices = new Map([
  ["default", { resolutionX: 1280, resolutionY: 720 }], ["hd", { resolutionX: 1920, resolutionY: 1080 }],
]);
const deviceKey = (name) => typeof name === "string" ? name.trim().toLowerCase().replace(/\s+\(\d+\s*[x×]\s*\d+\)$/, "") : "";

function findDeviceProfile(profiles, key) {
  if (!key) return undefined;
  let contained, contains;
  for (const profile of profiles) {
    const name = deviceKey(profile.name);
    if (!name) continue;
    if (name === key) return profile;
    if (key.includes(name) && (!contained || name.length > deviceKey(contained.name).length)) contained = profile;
    if (name.includes(key) && (!contains || name.length < deviceKey(contains.name).length)) contains = profile;
  }
  return contained ?? contains;
}

export function previewDeviceProfile(device, profiles = []) {
  if (Array.isArray(device?.orientations)) return device;
  const key = deviceKey(typeof device === "string" ? device : device?.name);
  return fullScreenDevices.has(key) ? undefined : findDeviceProfile(profiles, key);
}

export function previewProfileOrientation(profile, preferred, explicit = true) {
  const orientations = profile?.orientations;
  return (explicit ? orientations?.find(({ orientation }) => orientation === preferred) : undefined) ??
    orientations?.find(({ orientation }) => orientationIds.includes(orientation) && (orientation >= 3) === (preferred >= 3)) ??
    orientations?.find(({ orientation }) => orientationIds.includes(orientation));
}

export function previewViewport(source, adaptation = {}, profiles = [], options = {}) {
  const supplied = options.device;
  const key = deviceKey(typeof supplied === "string" ? supplied : supplied?.name);
  const fullScreen = fullScreenDevices.get(key);
  const preset = (key && Array.isArray(adaptation.devices) ? adaptation.devices.find((item) =>
    deviceKey(item?.name) === key && numeric(item.resolutionX) > 0 && numeric(item.resolutionY) > 0) : undefined) ?? fullScreen;
  const profile = previewDeviceProfile(supplied, profiles);
  const customDimensions = [numeric(supplied?.resolutionX), numeric(supplied?.resolutionY)].every((axis) => axis > 0);
  const device = customDimensions ? supplied : profile ?? preset;
  const resolution = customDimensions ? supplied : preset ?? profile;
  const dimensions = [numeric(resolution?.resolutionX), numeric(resolution?.resolutionY)];
  const validDevice = dimensions.every((axis) => axis > 0);
  const requestedSize = Array.isArray(options.size) && numbers(options.size, source).map((axis) => Math.max(1, axis));
  const requested = options.orientation ?? supplied?.orientation ?? device?.orientation;
  const orientationName = typeof requested === "string" ? requested.toLowerCase().replace(/\s/g, "") : "";
  const candidate = Object.hasOwn(orientationNames, orientationName) ? orientationNames[orientationName] : numeric(requested);
  const inferred = preset ? [preset.resolutionX, preset.resolutionY] : customDimensions && !profile ? dimensions : requestedSize || source;
  const explicit = orientationIds.includes(candidate);
  const preferred = explicit ? candidate : inferred[0] > inferred[1] ? 3 : 1;
  const profileOrientation = previewProfileOrientation(profile, preferred, explicit);
  const orientation = profileOrientation?.orientation ?? preferred;
  const landscape = orientation >= 3;
  const physicalSize = validDevice ? orientSize(...dimensions, landscape) : requestedSize || source.slice();
  let scale = 1;
  if (validDevice) {
    if (!adaptation.scaleMode || adaptation.scaleMode === "ScaleWithScreenSize") {
      let design = [
        Math.max(1, numeric(adaptation.designResolutionX, source[0])),
        Math.max(1, numeric(adaptation.designResolutionY, source[1]))
      ];
      const [screenWidth, screenHeight] = physicalSize;
      if (!flag(adaptation.ignoreOrientation) && (screenWidth > screenHeight && design[0] < design[1] || screenWidth < screenHeight && design[0] > design[1])) design.reverse();
      const rx = Math.fround(screenWidth / design[0]);
      const ry = Math.fround(screenHeight / design[1]);
      const match = adaptation.screenMathMode ?? adaptation.screenMatchMode;
      scale = match === "MatchWidth" ? rx : match === "MatchHeight" ? ry : Math.min(rx, ry);
    } else if (adaptation.scaleMode === "ConstantPhysicalSize") {
      const fallbackDpi = numeric(adaptation.fallbackScreenDPI, 96) || 96;
      scale = (numeric(supplied?.dpi ?? device?.dpi ?? profile?.dpi, fallbackDpi) || fallbackDpi) /
        (numeric(adaptation.defaultSpriteDPI, 96) || 96);
    } else scale = numeric(adaptation.constantScaleFactor, 1);
  }
  scale = Math.fround(Math.min(scale, 10));
  if (!(scale > 0)) scale = 1;
  // GRoot applies ceil after dividing by the Unity float scale factor.
  const size = requestedSize || (validDevice ? physicalSize.map((axis) =>
    Math.max(1, Math.ceil(Math.fround(axis / scale)))) : source.slice());
  const profileArea = profileOrientation?.safeArea;
  const area = options.safeArea ?? supplied?.safeArea ?? device?.safeArea ?? profileArea ?? (validDevice ? [0, 0, ...physicalSize] : undefined);
  const rawAreaSize = area === profileArea && profile?.resolutionX > 0 && profile?.resolutionY > 0
    ? orientSize(profile.resolutionX, profile.resolutionY, landscape)
    : validDevice ? physicalSize : size;
  const safeArea = safeRect(area, rawAreaSize);
  const safeAreaPixels = safeArea && {
    x: safeArea[0] * physicalSize[0], y: safeArea[1] * physicalSize[1],
    width: safeArea[2] * physicalSize[0], height: safeArea[3] * physicalSize[1]
  };
  const hasViewportSize = Boolean(requestedSize) || validDevice;
  return { size, physicalSize, orientation, scale, safeArea, safeAreaPixels, hasViewportSize };
}

function previewSourceSize(root) {
  return numbers(attrsOf(root).size, [800, 600]).map((axis) => Math.max(1, axis));
}

function catalogPreviewViewport(source, catalog, options) {
  const settings = catalog?.settings;
  return previewViewport(source, settings?.Adaptation ?? settings?.["Adaptation.json"], catalog?.deviceProfiles,
    options.safeArea === false ? { ...options, safeArea: undefined } : options);
}

export function previewDeviceKey(root, catalog, options) {
  return JSON.stringify([Boolean(options.device), catalogPreviewViewport(previewSourceSize(root), catalog, options)]);
}

export function equivalentPreviewDevice(root, catalog, options, previousDevice) {
  return Boolean(options.device && previousDevice) &&
    previewDeviceKey(root, catalog, options) === previewDeviceKey(root, catalog, { ...options, device: previousDevice });
}

function controllerPage(pages, selector) {
  if (selector?.type === "page") selector = selector.value;
  if (selector?.type === "index") return selector.value === -1 && pages.length
    ? null : pages[selector.value]?.id;
  if (selector?.type === "name") return (pages.find((page) => page.name === selector.value) ?? pages[0])?.id;
  return pages.find((page) => page.id === selector)?.id;
}

export function controllerState(component, inputs, branch, previous, previousInputs, parentOverrides, variables,
  steps = [], previousNested, parentSteps = [], useHome = false, instanceBindings = []) {
  const defaults = new Map();
  const state = new Map();
  const pageChanges = new Map();
  const nested = new Map([...(previousNested ?? [])].map(([id, overrides]) => [id, new Map(overrides)]));
  const nestedSteps = new Map();
  const actions = [];
  const commands = new Map();
  const choices = new Map();
  for (const node of nodesOf(component, "controller")) {
    const attrs = attrsOf(node);
    if (!attrs.name) continue;
    const entries = [...pairMap(attrs.pages)].map(([id, name]) => ({ id, name }));
    const authored = attrs.selected === undefined || attrs.selected === "" ? undefined : Number(attrs.selected);
    const home = controllerHomePage(attrs, entries, branch, variables);
    const initial = useHome ? home : authored === -1 ? null : entries[authored]?.id ?? home;
    const prior = previous?.get(attrs.name);
    choices.set(attrs.name, entries);
    defaults.set(attrs.name, { initial, home });
    commands.set(attrs.name, nodesOf(node, "action"));
    const restored = prior === null ? null : controllerPage(entries, prior);
    state.set(attrs.name, restored !== undefined ? restored : initial);
  }
  const changing = new Set();
  const layoutBefore = new Map(state);
  const layoutStart = [...state].filter(([name]) => previous?.has(name));
  const layoutSteps = [];
  function run(name, before, button) {
    changing.add(name);
    const current = state.get(name);
    layoutSteps.push(button === undefined ? [name, current] : [name, current, button]);
    for (const action of commands.get(name)) {
      const command = attrsOf(action);
      const from = csv(command.fromPage);
      const to = csv(command.toPage);
      const enter = (!from.length || from.includes(before)) && (!to.length || to.includes(current));
      if (command.type === "play_transition") {
        const event = transitionAction(action, name, enter);
        if (event) actions.push(event);
        continue;
      }
      if (!enter || command.type !== "change_page" || !command.controller || !command.targetPage) continue;
      const currentPages = choices.get(name);
      const selector = command.targetPage === "~1" ? { type: "index", value: currentPages.findIndex((page) => page.id === current) }
        : command.targetPage === "~2" ? { type: "name", value: currentPages.find((page) => page.id === current)?.name }
        : command.targetPage;
      if (command.objectId) {
        const id = command.objectId;
        if (!nested.has(id)) nested.set(id, new Map());
        if (!nestedSteps.has(id)) nestedSteps.set(id, []);
        nested.get(id).set(command.controller, selector);
        nestedSteps.get(id).push([command.controller, selector]);
        continue;
      }
      select(command.controller, selector);
    }
    changing.delete(name);
  }
  function select(name, selector, button) {
    if (!choices.has(name) || changing.has(name)) return;
    const before = state.get(name);
    const id = controllerPage(choices.get(name), selector);
    if (id === undefined || id === before) return;
    state.set(name, id);
    if (!pageChanges.has(name)) pageChanges.set(name, []);
    pageChanges.get(name).push(id);
    run(name, before, button);
  }
  for (const name of choices.keys()) {
    if (!previous?.has(name)) run(name, undefined);
  }
  const homeLayoutSteps = layoutSteps.length;
  const initializedBindings = new Map();
  // The instance applies its controller assignments before the parent runs its actions.
  for (const [name, id] of instanceBindings) {
    if (previous?.has(name)) continue;
    select(name, id);
    initializedBindings.set(name, id);
  }
  const initialLayoutSteps = layoutSteps.length;
  const ordered = [...choices.keys()].filter((name) => inputs.get(name)?.type !== "page");
  ordered.push(...[...inputs].filter(([name, input]) => choices.has(name) && input?.type === "page").map(([name]) => name));
  const stepped = new Set(steps.map(([name]) => name));
  const parentStepped = new Set(parentSteps.map(([name]) => name));
  const liveSteps = [];
  for (const name of ordered) {
    if (stepped.has(name)) continue;
    const input = inputs.get(name);
    // The last parent selector seeds a missing scope. Replacing a restored page requires a fresh parent action.
    const initializing = !previous?.has(name);
    const changed = inputs.has(name) && (initializing || !previousInputs?.has(name) || input !== previousInputs.get(name));
    if (changed && input?.type === "page") {
      if (parentStepped.has(name)) liveSteps.push([name, input]);
      else select(name, input);
    } else if (initializing && !parentStepped.has(name) && parentOverrides?.has(name)) select(name, parentOverrides.get(name));
    else if (changed && input !== initializedBindings.get(name)) select(name, input);
  }
  // Replay this render's child actions before a newly chosen live page takes precedence.
  for (const [name, input] of parentSteps) select(name, input);
  for (const [name, input] of liveSteps) select(name, input);
  for (const [name, input, button] of steps) select(name, input, button);
  const descriptions = [...choices].map(([name, entries]) => ({
    name, pages: entries, selected: state.get(name) ?? "", source: defaults.get(name).initial,
    home: defaults.get(name).home,
  }));
  return { state, pageChanges, descriptions, nested, nestedSteps, choices, inputs, actions, layoutBefore, layoutStart, layoutSteps,
    homeLayoutSteps, initialLayoutSteps };
}

function transitionAction(action, controller, enter) {
  const attrs = attrsOf(action);
  const transition = attrs.transition ?? attrs.transitionName;
  const stopOnExit = flag(attrs.stopOnExit);
  return transition && (enter || stopOnExit) ? {
    key: action.key, controller, transition, phase: enter ? "enter" : "leave",
    playTimes: Math.trunc(numeric(attrs.repeat ?? attrs.playTimes, 1)), delay: Math.max(0, numeric(attrs.delay)), stopOnExit,
  } : null;
}

const tweenableGears = new Set(["gearXY", "gearSize", "gearLook", "gearColor"]);

function tweenGear(previous, target, page, settings, now) {
  let clock = previous?.clock;
  if (previous && target.some((value, axis) => value !== previous.target[axis])) {
    // Gear Apply completes any old tween before starting from its endpoint.
    clock = previous.page !== page ? {
      from: previous.target, start: now + Math.max(0, numeric(settings.delay)),
      duration: Math.max(0, numeric(settings.duration, .3)), displayLock: true,
    } : undefined;
  } else if (clock && previous.page !== page) {
    // Applying GearDisplay on another page invalidates the old display lock.
    clock = { ...clock, displayLock: false };
  }
  if (!clock || now + 1e-9 >= clock.start + clock.duration) return { state: { page, target } };
  const progress = now <= clock.start ? 0 : sampleEasing((now - clock.start) / clock.duration, settings);
  return {
    state: { page, target, clock },
    sample: target.map((value, axis) => clock.from[axis] + (value - clock.from[axis]) * progress),
  };
}

function gearTweenChannels(tag, effective, motion) {
  if (tag === "gearXY") {
    const xy = numbers(effective.xy, [0, 0]);
    return effective.positionPercent ? numbers(effective.positionRatio,
      xy.map((value, axis) => value / (motion.sourceSize[axis] || 1))) : xy;
  }
  if (tag === "gearSize") return [...numbers(effective.size, motion.baseSize), ...numbers(effective.scale, [1, 1])];
  if (tag === "gearLook") return [numeric(effective.alpha, 1), numeric(effective.rotation)];
  return colorChannels(effective[motion.colorAttribute]) ?? motion.baseColor;
}

function useGearSample(tag, effective, motion, sample) {
  if (tag === "gearXY") {
    if (effective.positionPercent) effective.positionRatio = sample;
    const xy = effective.positionPercent ? sample.map((ratio, axis) => ratio * motion.sourceSize[axis]) : sample;
    effective.xy = xy.join(",");
  } else if (tag === "gearSize") {
    effective.size = sample.slice(0, 2).join(",");
    effective.scale = sample.slice(2).join(",");
  } else if (tag === "gearLook") {
    [effective.alpha, effective.rotation] = sample;
  } else {
    const [r, g, b, a] = sample;
    effective[motion.colorAttribute] = "#" + [a * 255, r, g, b].map((channel) =>
      Math.round(clamp(channel, 0, 255)).toString(16).padStart(2, "0")).join("");
  }
}

function gearPages(attrs) {
  const { pages, values } = attrs;
  const previous = gearPageRecords.get(attrs);
  if (previous && previous.pages === pages && previous.values === values) return previous.records;
  const records = new Map();
  const stored = values?.split("|");
  for (const [index, page] of csv(pages).entries()) {
    if (!records.has(page)) records.set(page, stored?.[index]);
  }
  gearPageRecords.set(attrs, { pages, values, records });
  return records;
}

function applyGearPage(tag, attrs, page, nodeTag, effective, propertyValues) {
  const isString = tag === "gearText" || tag === "gearIcon";
  const pageValue = propertyValues?.findLast((write) => write.page === page)?.value ?? gearPages(attrs).get(page);
  const valid = (value) => value !== undefined && (isString || value !== "-" && value !== "");
  const value = valid(pageValue) ? pageValue : attrs.default;
  if (tag === "gearXY" && flag(attrs.positionsInPercent)) effective.positionPercent = true;
  if (!valid(value)) return;
  if (tag === "gearIcon") { effective.url = value; return; }
  if (tag === "gearText") { effective.text = value; return; }
  if (tag === "gearFontSize") { effective.fontSize = value; return; }
  const parts = csv(value);
  if (tag === "gearXY") {
    effective.xy = parts.slice(0, 2).join(",");
    if (effective.positionPercent && parts.length >= 4 && parts.slice(2, 4).every((part) => part !== "" && Number.isFinite(Number(part)))) {
      effective.positionRatio = parts.slice(2, 4);
    }
  } else if (tag === "gearSize") {
    effective.size = parts.slice(0, 2).join(",");
    if (parts.length >= 4) effective.scale = parts.slice(2, 4).join(",");
  } else if (tag === "gearLook") {
    for (const [index, attribute] of ["alpha", "rotation", "grayed", "touchable"].entries()) {
      if (parts[index] !== undefined && parts[index] !== "") effective[attribute] = parts[index];
    }
  } else if (tag === "gearColor") {
    if (parts[0]) effective[nodeTag === "graph" ? "fillColor" : "color"] = parts[0];
    if (colorChannels(parts[1])?.[3] > 0) effective.strokeColor = parts[1];
  } else if (tag === "gearAni" || tag === "gearAnimation") {
    effective.frame = parts[0];
    effective.playing = parts[1] === "p";
    if (isSkeletonLoader(nodeTag) && (parts.length === 4 || valid(pageValue))) {
      effective.animationName = parts.length === 4 ? parts[2] : "";
      effective.skinName = parts.length === 4 ? parts[3] : "";
    }
  }
}

export function gearAppearance(node, controllers, attributes, motion, groupLook, propertyValues) {
  const effective = { ...attributes, ...(isSkeletonLoader(node.tag) ? skeletonOptions(attributes) : {}) };
  let shown = true;
  let primaryController;
  let secondary = null;
  let displayLocks;
  for (const { tag, attrs } of node.children ?? []) {
    if (!tag.startsWith("gear") || !controllers.has(attrs?.controller)) continue;
    const page = controllers.get(attrs.controller);
    if (tag === "gearDisplay") {
      const pages = gearPages(attrs);
      shown = !pages.size || pages.has(page);
      primaryController = attrs.controller;
      continue;
    }
    if (tag === "gearDisplay2") {
      const pages = gearPages(attrs);
      secondary = { shown: !pages.size || pages.has(page), or: numeric(attrs.condition) !== 0 || attrs.condition === "or" };
      continue;
    }
    if (tag === "gearLook" && groupLook) {
      const [alpha, rotation, grayed, touchable] = groupLook.sample;
      Object.assign(effective, { alpha, rotation, grayed: Boolean(grayed), touchable: Boolean(touchable) });
      if (groupLook.displayLock) (displayLocks ??= new Set()).add(attrs.controller);
      continue;
    }
    const tween = motion && tweenableGears.has(tag) && flag(attrs.tween);
    const base = tween && motion.pageChanges.get(attrs.controller)?.length > 1 ? { ...effective } : undefined;
    applyGearPage(tag, attrs, page, node.tag, effective, propertyValues?.[tag]);
    if (tween) {
      const channels = gearTweenChannels(tag, effective, motion);
      const { sample, displayLock } = motion.sample(tag, attrs, page, channels, base);
      if (sample) useGearSample(tag, effective, motion, sample);
      if (displayLock) (displayLocks ??= new Set()).add(attrs.controller);
    }
  }
  shown ||= displayLocks?.has(primaryController) === true;
  if (secondary) shown = secondary.or ? shown || secondary.shown : shown && secondary.shown;
  return { effective, shown };
}

function transitionsOf(root) {
  if (!transitionDefinitions.has(root)) transitionDefinitions.set(root, nodesOf(root, "transition").map(readTransition));
  return transitionDefinitions.get(root);
}

function bounds(attrs, fallback) {
  const [width, height] = numbers(attrs.size, fallback).map((n) => Math.max(0, n));
  const [x, y] = numbers(attrs.xy, [0, 0]);
  const [px, py] = flag(attrs.anchor) ? numbers(attrs.pivot, [0, 0]) : [0, 0];
  return [x - px * width, y - py * height, width, height];
}

function componentScrollGeometry(entries, published) {
  const min = [Infinity, Infinity], max = [-Infinity, -Infinity];
  const f32 = Math.fround;
  const items = entries.map(({ a, box, geometry }) => {
    const size = box.slice(2).map(f32);
    const pivot = flag(a.anchor) ? numbers(a.pivot, [0, 0]).map(f32) : [0, 0];
    const scale = [geometry.sx, geometry.sy].map(f32);
    const position = box.slice(0, 2).map((value, axis) => f32(value + f32(size[axis] * pivot[axis])));
    for (let axis = 0; axis < 2; axis++) {
      const scaled = f32(size[axis] * scale[axis]);
      // The Editor counts the full scaled extent from the anchor; published Unity subtracts the pivot's share.
      const extent = published ? f32(scaled * f32(1 - pivot[axis])) : scaled;
      min[axis] = Math.min(min[axis], position[axis]);
      max[axis] = Math.max(max[axis], f32(position[axis] + extent));
    }
    return [...position, ...size];
  });
  const contentSize = !items.length ? [0, 0] : max.map((value, axis) => {
    const edge = f32(min[axis] + f32(value - min[axis]));
    return published ? roundToEven(edge) : edge;
  });
  return { contentSize, items };
}

function limitedSize(size, restrictSize, inspecting = false) {
  if (!restrictSize) return size;
  const limits = numbers(restrictSize, [0, 0, 0, 0]);
  return size.map((value, axis) => {
    const min = inspecting ? 0 : Math.max(0, limits[axis * 2]);
    const max = limits[axis * 2 + 1];
    return value < min ? min : max > 0 ? Math.min(value, max) : value;
  });
}

function selfResizeOffset(node, attrs, delta, ignorePivot = false) {
  const pivot = numbers(attrs.pivot, [0, 0]);
  const anchored = flag(attrs.anchor);
  const applyPivot = anchored || !ignorePivot;
  const offset = delta.map((difference, axis) => applyPivot && !anchored ? -pivot[axis] * difference : 0);
  for (const relation of nodesOf(node, "relation")) {
    for (const rule of csv(attrsOf(relation).sidePair)) {
      const pair = rule.toLowerCase().replace(/%$/, "");
      if (pair === "center-center" || /^right-(left|center|right)$/.test(pair)) {
        offset[0] -= ((pair === "center-center" ? .5 : 1) - (applyPivot ? pivot[0] : 0)) * delta[0];
      } else if (pair === "middle-middle" || /^bottom-(top|middle|bottom)$/.test(pair)) {
        offset[1] -= ((pair === "middle-middle" ? .5 : 1) - (applyPivot ? pivot[1] : 0)) * delta[1];
      }
    }
  }
  return offset;
}

function shiftTuple(value, offset) {
  const parts = csv(value);
  for (const [axis, delta] of offset.entries()) {
    const previous = numeric(parts[axis], NaN);
    if (delta && Number.isFinite(previous)) parts[axis] = Number((previous + delta).toFixed(axis < 2 ? 6 : 8));
  }
  return parts.join(",");
}

export function numericResizeEdits(node, value, baseline, { item, elements, sourceSize } = {}) {
  const edits = [{ key: node.key, attribute: "size", value }];
  if (node.key === "0") return edits.concat(containerResizeEdits(node, value, elements));
  const inherited = item?.editTransform;
  const attrs = { pivot: inherited?.pivot, anchor: inherited?.anchor, restrictSize: inherited?.restrictSize, ...attrsOf(node) };
  const fallback = item?.intrinsicSize ?? [item?.sourceBounds?.width, item?.sourceBounds?.height];
  const original = numbers(attrs.size ?? (typeof baseline === "string" ? baseline : fallback), [NaN, NaN]);
  const requested = numbers(value ?? item?.intrinsicSize, [NaN, NaN]);
  if (![...original, ...requested].every(Number.isFinite)) return edits;
  const before = node.tag === "component" && attrs.size ? limitedSize(original, attrs.restrictSize) : original;
  const after = value === null ? requested : limitedSize(requested, attrs.restrictSize);
  if (after.some((extent, axis) => extent !== requested[axis])) edits[0].value = after.join(",");
  const delta = after.map((extent, axis) => extent - before[axis]);
  const pivot = attrs.pivot !== undefined && numbers(attrs.pivot, [0, 0]);
  // A manual resize holds the authored pivot; runtime relations still apply when their target changes.
  const offset = pivot ? delta.map((amount, axis) => flag(attrs.anchor) ? 0 : -pivot[axis] * amount)
    : selfResizeOffset(node, attrs, delta);
  if (offset.some((amount) => Math.abs(amount) >= .000001)) {
    edits.push({ key: node.key, attribute: "xy", value: shiftTuple(numbers(attrs.xy, [0, 0]).join(","), offset) });
  }
  for (const gear of nodesOf(node, "gearXY")) {
    const position = attrsOf(gear);
    const size = attrsOf(nodesOf(node, "gearSize").findLast(({ attrs }) => attrs.controller === position.controller));
    const dimensions = size.values?.split("|") ?? [];
    const sizes = new Map(csv(size.pages).map((page, index) => [page, dimensions[index]]));
    const fixedSizeOffset = selfResizeOffset(node, attrs, delta, true);
    const valid = (stored) => stored && stored !== "-";
    const shift = (stored, page) => {
      if (!valid(stored)) return stored;
      // A paired GearSize can keep the page's dimensions while the object's base size changes.
      const amount = valid(sizes.get(page)) || valid(size.default) ? fixedSizeOffset : offset;
      const ratio = flag(position.positionsInPercent) && sourceSize?.every((extent) => extent > 0)
        ? amount.map((step, axis) => step / sourceSize[axis]) : [];
      return shiftTuple(stored, [...amount, ...ratio]);
    };
    const pages = csv(position.pages);
    const values = position.values?.split("|").map((stored, index) => shift(stored, pages[index])).join("|");
    const defaultValue = shift(position.default);
    if (values !== position.values) edits.push({ key: gear.key, attribute: "values", value: values });
    if (defaultValue !== position.default) edits.push({ key: gear.key, attribute: "default", value: defaultValue });
  }
  return edits;
}

function relationPair(box, oldTarget, newTarget, expression, targetAttrs, originalSize, rawSize) {
  const rule = relationRule(expression).layout;
  if (!rule) return false;
  const { axis, proportional, sizing, extension, own: factor, target: alignment } = rule;
  const sizeChanged = oldTarget[2] !== newTarget[2] || oldTarget[3] !== newTarget[3];
  const dimension = axis + 2;
  if (sizing) {
    const previous = oldTarget[dimension];
    const current = newTarget[dimension];
    let extent = rawSize?.[dimension - 2] ?? box[dimension];
    if (proportional && previous === 0) {
      if (sizeChanged) extent = current;
    } else {
      extent = proportional ? extent * current / previous : extent + current - previous;
    }
    if (rawSize) rawSize[dimension - 2] = extent;
    box[dimension] = Math.max(0, extent);
    return true;
  }
  const oldPosition = oldTarget[axis] + oldTarget[dimension] * alignment;
  const newPosition = newTarget[axis] + newTarget[dimension] * alignment;
  // Keep earlier position changes while accounting for any change in the owner's extent.
  const ownerExtent = rawSize?.[axis] ?? box[dimension];
  const reference = box[axis] + (originalSize?.[axis] ?? ownerExtent) * factor;
  const ownerPosition = box[axis] + ownerExtent * factor;
  let delta = reference - ownerPosition + newPosition - oldPosition;
  if (proportional && oldTarget[dimension]) {
    const distance = reference - oldPosition;
    delta += distance * (newTarget[dimension] / oldTarget[dimension] - 1);
  } else if (proportional && sizeChanged) {
    // A size event with a zero reference extent gives the proportional offset a zero multiplier.
    const pivot = flag(targetAttrs?.anchor) ? numbers(targetAttrs.pivot, [0, 0])[axis] : 0;
    delta = newTarget[axis] + pivot * newTarget[dimension] - ownerPosition;
  }
  if (extension) {
    const size = ownerExtent + (factor === 0 ? -delta : delta);
    // FairyGUI applies the full leading-edge delta even if SetSize clamps the extent.
    if (factor === 0) box[axis] += delta;
    if (rawSize) rawSize[axis] = size;
    box[dimension] = Math.max(0, size);
  } else box[axis] += delta;
  return true;
}

function resolveRelations(entries, original, size, issue, afterResize, finishEntry, responsiveLayout) {
  const byId = new Map();
  for (const entry of entries) if (entry.raw.id) byId.set(entry.raw.id, entry);
  if (!finishEntry && !responsiveLayout?.size && !entries.some(({ node, raw, a }) =>
    raw.group || a.positionPercent || nodeOf(node, "relation"))) return byId;
  const visiting = new Set();
  const done = new Set();
  const base = [0, 0, ...original];
  const parent = [0, 0, ...size];
  function resolve(entry) {
    if (done.has(entry)) return entry.box;
    if (visiting.has(entry)) {
      issue("relation-cycle", t("İlişki döngüsü", "Circular relation"), entry.node);
      return entry.source;
    }
    visiting.add(entry);
    const box = entry.box;
    const [, , oldWidth, oldHeight] = box;
    const resolved = responsiveLayout?.get(entry.node.key);
    if (resolved) box.splice(0, 4, ...resolved);
    let rawSize;
    for (const relation of resolved ? [] : nodesOf(entry.node, "relation")) {
      const attrs = attrsOf(relation);
      const target = attrs.target ? byId.get(attrs.target) : null;
      if (attrs.target && !target) {
        issue("relation-target", t("İlişki hedefi bulunamadı: ", "Relation target not found: ") + attrs.target, entry.node);
        continue;
      }
      const from = target?.relationSource ?? target?.source ?? base;
      const to = target ? resolve(target) : parent;
      const { pairs: rules } = relationRuleList(relation);
      const sizing = /^(?:width|height)(?:-|%?$)/i;
      // Later rules use the requested extent from SetSize, even when the displayed size is clamped.
      rawSize ??= [oldWidth, oldHeight];
      for (const rule of rules) {
        if (entry.loadedAutoSize && responsiveRelationRule(rule)?.sizing) continue;
        const width = box[2], height = box[3];
        if (!relationPair(box, from, to, rule, target?.a, undefined, rawSize)) issue("relation-rule", t("Önizlenemeyen ilişki: ", "Unsupported relation: ") + rule, entry.node);
        if (entry.a.restrictSize && (box[2] !== width || box[3] !== height)) {
          [box[2], box[3]] = limitedSize(box.slice(2), entry.a.restrictSize);
        }
        const anchored = flag(entry.a.anchor);
        if (sizing.test(rule) && (box[2] !== width || box[3] !== height) && (target || !anchored)) {
          // Native SetSize notifies every positional relation, including those on other targets.
          const delta = [box[2] - width, box[3] - height];
          const offset = selfResizeOffset(entry.node, entry.a, delta, !target);
          const pivot = anchored ? numbers(entry.a.pivot, [0, 0]) : [0, 0];
          for (let axis = 0; axis < 2; axis++) box[axis] += offset[axis] - pivot[axis] * delta[axis];
        }
      }
    }
    if (!resolved && entry.a.positionPercent) {
      const [px, py] = flag(entry.a.anchor) ? numbers(entry.a.pivot, [0, 0]) : [0, 0];
      const xy = numbers(entry.a.xy, [0, 0]);
      const ratios = numbers(entry.a.positionRatio, xy.map((position, axis) => position / (original[axis] || 1)));
      box[0] = ratios[0] * size[0] - px * box[2];
      box[1] = ratios[1] * size[1] - py * box[3];
    }
    // A measured child outside the event graph still follows its resolved group.
    const group = resolved ? undefined : byId.get(entry.raw.group);
    if (group?.node.tag === "group" && !visiting.has(group)) {
      const layout = resolve(group);
      const pivot = flag(group.a.anchor) ? numbers(group.a.pivot, [0, 0]) : [0, 0];
      for (let axis = 0; axis < 2; axis++) {
        box[axis] += layout[axis] - group.source[axis] + pivot[axis] * (layout[axis + 2] - group.source[axis + 2]);
      }
    }
    finishEntry?.(entry);
    if (box[2] !== oldWidth || box[3] !== oldHeight) afterResize?.(entry, Boolean(resolved));
    visiting.delete(entry);
    done.add(entry);
    return box;
  }
  entries.forEach(resolve);
  return byId;
}

function positionRelationGear(attrs, base, ownerSize) {
  function record(value) {
    const absolute = numbers(value, base).map(Math.fround);
    if (!ownerSize) return absolute;
    const fallback = absolute.map((position, axis) => position / (ownerSize[axis] || 1));
    return [...absolute, ...numbers(csv(value).slice(2), fallback).map(Math.fround)];
  }
  const values = attrs.values?.split("|") ?? [];
  const pages = csv(attrs.pages).flatMap((page, index) => values[index] && values[index] !== "-"
    ? [[page, record(values[index])]] : []);
  return { attrs, controller: attrs.controller, fallback: record(attrs.default), pages: new Map(pages) };
}

function relationChanged(previous, current) {
  return current.some((value, axis) => value !== previous[axis] &&
    Math.abs(value - previous[axis]) >= 1e-6 * Math.max(Math.abs(value), Math.abs(previous[axis])));
}

function parseRelationRule(pair, proportional) {
  const [from, to = from] = pair.split("-");
  if (from === to && (from === "width" || from === "height")) {
    return { axis: Number(from === "height"), proportional, sizing: true };
  }
  const extension = from.endsWith("ext");
  const source = extension ? from.slice(0, -3) : from;
  if (!Object.hasOwn(axes, source) || !Object.hasOwn(axes, to) || axes[source][0] !== axes[to][0]) return null;
  return { axis: axes[source][0], own: axes[source][1], target: axes[to][1], proportional, extension };
}

function relationRule(pair) {
  const cached = relationRules.get(pair);
  if (cached) return cached;
  const proportional = pair.endsWith("%");
  const suffix = pair.toLowerCase().replace(/%$/, "");
  const responsive = parseRelationRule(suffix, proportional);
  // Keep the layout parser's handling of imported percent signs inside a rule.
  const layout = suffix.includes("%") ? parseRelationRule(suffix.replace(/%/g, ""), proportional) : responsive;
  const result = { responsive, layout };
  if (pair.length <= 64) {
    if (relationRules.size >= 256) relationRules.clear();
    relationRules.set(pair, result);
  }
  return result;
}

function responsiveRelationRule(pair) {
  return relationRule(pair).responsive;
}

function relationRuleList(relation) {
  const { sidePair } = attrsOf(relation);
  const previous = relationRuleLists.get(relation);
  if (previous && previous.sidePair === sidePair) return previous;
  const pairs = csv(sidePair);
  const list = { sidePair, pairs, rules: pairs.map(responsiveRelationRule) };
  relationRuleLists.set(relation, list);
  return list;
}

function trailingContainerEdge(rule) {
  return rule?.extension && rule.own === 1 && rule.target === 1;
}

export const groupFlag = readXmlBoolean;

function groupLayoutAxis(raw) {
  if (!groupFlag(raw.advanced)) return null;
  if (raw.layout === "hz") return 0;
  if (raw.layout === "vt") return 1;
  return null;
}

function publishedGroupSource(root) {
  if (publishedGroupSources.has(root)) return publishedGroupSources.get(root);
  const display = nodeOf(root, "displayList");
  const children = nodesOf(display);
  const normal = new Map(children.filter(({ tag, attrs }) => tag === "group" && !groupFlag(attrs.advanced))
    .map(({ attrs }) => [attrs.id, attrs.group]));
  if (!normal.size) {
    publishedGroupSources.set(root, root);
    return root;
  }
  const retained = children.flatMap((node) => {
    if (node.tag === "group" && !groupFlag(node.attrs.advanced)) return [];
    if (!normal.has(node.attrs.group) || !node.attrs.group) return [node];
    const visited = new Set();
    let group = node.attrs.group;
    while (group && normal.has(group) && !visited.has(group)) {
      visited.add(group);
      group = normal.get(group);
    }
    if (visited.has(group)) group = undefined;
    return [group === node.attrs.group ? node : { ...node, attrs: { ...node.attrs, group } }];
  });
  const result = { ...root, children: root.children.map((node) => node === display ? { ...display, children: retained } : node) };
  publishedGroupSources.set(root, result);
  return result;
}

function groupLookKey(scope, path, key) {
  return JSON.stringify([scope, path, key, "groupLook"]);
}

function groupLooks(display, frames, context, previous, playing, now) {
  const groups = new Set(display.filter(({ tag }) => tag === "group").map(({ attrs }) => attrs.id).filter(Boolean));
  if (!groups.size) return;
  const members = display.filter(({ tag, attrs }) => tag === "group" || groups.has(attrs.group));
  const targets = new Set(members.map(({ attrs }) => attrs.id).filter(Boolean));
  const alphas = frames.flatMap((frame) => {
    const items = frame.transition.items.filter(({ type, target }) => type === "Alpha" && targets.has(target));
    return items.length ? [{ ...frame, items }] : [];
  });
  const definitions = members.map((node) => [node.key, node.attrs, attrsOf(nodeOf(node, "gearLook"))]);
  if (!previous && !alphas.length && !definitions.some(([, , gear]) => context.state.has(gear.controller))) return;
  const signature = JSON.stringify([playing, definitions.map(([key, attrs, gear]) =>
    [key, attrs.id, attrs.group, attrs.alpha, attrs.rotation, attrs.grayed, attrs.touchable, gear])]);
  if (previous?.signature !== signature) previous = undefined;
  const before = new Map(previous?.records);
  const pages = new Map(context.layoutBefore);
  const f = Math.fround;
  const channels = (attrs) => [f(numeric(attrs.alpha, 1)), f(numeric(attrs.rotation)), Number(flag(attrs.grayed)), Number(!no(attrs.touchable))];
  const objects = definitions.map(([key, attrs, look]) => {
    const get = (page) => {
      const effective = { ...attrs };
      applyGearPage("gearLook", look, page, "", effective);
      return channels(effective);
    };
    const saved = before.get(key);
    return { key, id: attrs.id, group: attrs.group, value: saved?.value.slice() ?? channels(attrs),
      look: context.state.has(look.controller) ? look : undefined, fallback: get(undefined),
      states: new Map(saved?.states ?? csv(look.pages).map((page) => [page, get(page)])), tween: saved?.tween };
  });
  const byId = new Map(objects.filter(({ id }) => id).map((item) => [item.id, item]));
  const childLists = Map.groupBy(objects, ({ group }) => group);
  let order = previous?.order ?? 0;

  // Group alpha writes reach member GearLook pages after the authored values have loaded.
  function setAlpha(item, alpha, locked, visited = new Set()) {
    if (visited.has(item) || !playing && item.value[0] === alpha) return;
    visited.add(item);
    item.value[0] = alpha;
    if (groups.has(item.id)) for (const child of childLists.get(item.id) ?? []) setAlpha(child, alpha, false, visited);
    const page = pages.get(item.look?.controller);
    if (!locked && typeof page === "string") item.states.set(page, item.value.slice());
  }

  function applySample(item, value, change) {
    if (change[0]) setAlpha(item, value[0], true);
    if (change[1]) item.value[1] = value[1];
  }

  function applyController(name, page, animate) {
    pages.set(name, page);
    for (const item of objects) {
      const { look, tween } = item;
      if (look?.controller !== name) continue;
      const target = item.states.get(page) ?? item.fallback;
      if (!animate || !flag(look.tween)) {
        applySample(item, target, [true, true]);
        item.value[2] = target[2];
        item.value[3] = target[3];
        continue;
      }
      item.value[2] = target[2];
      item.value[3] = target[3];
      if (tween) {
        if (tween.target.every((value, axis) => value === target[axis])) {
          item.tween = { ...tween, displayLock: false };
          continue;
        }
        applySample(item, tween.target, tween.change);
        item.tween = undefined;
      }
      const endpoint = target.slice(0, 2);
      const change = endpoint.map((value, axis) => value !== item.value[axis]);
      if (change.some(Boolean)) item.tween = { order: order++, issued: now,
        start: now + Math.max(0, numeric(look.delay)), duration: Math.max(0, numeric(look.duration, .3)),
        source: item.value.slice(0, 2), target: endpoint, change, displayLock: true };
    }
  }

  if (!previous) {
    const initial = context.layoutSteps.slice(0, context.initialLayoutSteps);
    for (const [name, page] of initial.length ? initial : pages) applyController(name, page, false);
  }
  const priorFrames = new Map(previous?.frames);
  const observedFrames = new Map();
  const writes = [];
  const manual = [];
  for (const [frameOrder, frame] of alphas.entries()) {
    const issued = frame.began ?? 0;
    const key = JSON.stringify([frame.transition.name, issued]);
    const prior = !frame.manual && priorFrames.has(key) ? priorFrames.get(key) : -Infinity;
    if (!frame.manual) observedFrames.set(key, frame.time);
    for (const item of frame.items) {
      const end = item.start + (item.length ? item.repeats < 0 ? Infinity : item.length * (item.repeats + 1) : 0);
      const at = Math.min(frame.time, end);
      if (at < item.start || at <= prior) continue;
      const target = byId.get(item.target);
      if (!target) continue;
      const preview = {};
      sampleTransition(preview, [item], at);
      const sourceOrder = (item.sourceOrder ?? 0) * (frame.transition.reversed ? -1 : 1);
      const update = { at: frame.manual ? at : issued + at, issued, frameOrder, order: sourceOrder,
        late: !frame.manual && !priorFrames.has(key) && issued >= now, apply: () => setAlpha(target, f(numeric(preview.alpha, 1)), true) };
      (frame.manual ? manual : writes).push(update);
    }
  }
  for (const item of objects) {
    const tween = item.tween;
    if (!tween || now <= tween.issued || now < tween.start) continue;
    const end = tween.start + tween.duration;
    const at = Math.min(now, end);
    if (at <= (previous?.at ?? -Infinity)) continue;
    const progress = tween.duration ? sampleEasing((at - tween.start) / tween.duration, item.look) : 1;
    const value = tween.target.map((target, axis) => f(tween.source[axis] + (target - tween.source[axis]) * progress));
    writes.push({ at, issued: tween.issued, frameOrder: -1, order: tween.order, apply() {
      applySample(item, value, tween.change);
      if (at >= end) item.tween = undefined;
    } });
  }
  const writeOrder = (left, right) => left.at - right.at || left.issued - right.issued || left.frameOrder - right.frameOrder || left.order - right.order;
  writes.sort(writeOrder);
  for (const update of writes) if (!update.late) update.apply();
  for (const [name, page] of context.layoutSteps.slice(previous ? 0 : context.initialLayoutSteps)) applyController(name, page, playing);
  for (const update of writes) if (update.late) update.apply();
  const records = objects.map(({ key, value, states, tween }) => [key, { value: value.slice(), states: [...states], tween }]);
  for (const update of manual.sort(writeOrder)) update.apply();
  const values = objects.map(({ key, value, tween }) => [key, { sample: value, displayLock: tween?.displayLock === true }]);
  return { signature, records, values, frames: [...observedFrames], order, at: now, animating: objects.some(({ tween }) => tween) };
}

function responsiveRelationGraph(entries, ownerNode, source, state, authorKeys, projected, placed) {
  if (!projected && !nodeOf(ownerNode, "relation") &&
      !entries.some(({ node, caption }) => node.tag === "group" || caption?.view || caption?.propertyValues?.fontSize ||
        node.children?.some(({ tag }) => tag === "relation" || tag === "gearXY" || tag === "gearSize"))) return null;
  const parent = "";
  const ids = new Map(entries.filter(({ raw }) => raw.id).map(({ node, raw }) => [raw.id, node.key]));
  const groups = new Map(entries.filter(({ node, raw }) => node.tag === "group" && raw.id)
    .map(({ node, raw }) => [raw.id, { key: node.key, members: [] }]));
  const membership = new Map();
  for (const { node, raw } of entries) {
    const group = groups.get(raw.group);
    if (!group) continue;
    const visited = new Set([node.key]);
    let ancestor = group;
    while (ancestor && !visited.has(ancestor.key)) {
      visited.add(ancestor.key);
      ancestor = groups.get(ancestor.parent);
    }
    if (ancestor) continue;
    membership.set(node.key, group.key);
    group.members.push(node.key);
    const child = node.tag === "group" && groups.get(raw.id);
    if (child) child.parent = raw.group;
  }
  function definition(entry, isParent = false) {
    const { node } = entry;
    const raw = projected ? entry.a ?? entry.raw : entry.raw;
    const xy = attrsOf(nodeOf(node, "gearXY"));
    const size = attrsOf(nodeOf(node, "gearSize"));
    let links = nodesOf(node, "relation").map((relation) => {
      const { target } = attrsOf(relation);
      const list = relationRuleList(relation);
      let { pairs, rules } = list;
      if (isParent && placed) {
        // Pure position relations on the owner do not contribute to its local size.
        const allowed = (rule) => !rule || rule.sizing || rule.extension;
        pairs = pairs.filter((_, index) => allowed(list.rules[index]));
        rules = rules.filter(allowed);
      }
      return { target: target ? ids.get(target) : parent, pairs, rules };
    }).filter(({ pairs }) => pairs.length);
    if (projected) links = links.filter(({ target }) => target !== undefined)
      .map((link) => ({ ...link, rules: link.rules.filter(Boolean) }));
    // shortcut: already measured instances use the layout resolver until they can publish size events.
    if (!projected && (entry.skipResponsiveLayout ||
        links.some((link) => link.target === undefined || link.rules.includes(null)))) return null;
    if (isParent && links.some(({ target, rules }) => target === parent ||
        rules.some((rule) => !rule.sizing && (!rule.extension || rule.proportional && !trailingContainerEdge(rule))))) return null;
    const caption = entry.caption && { ...entry.caption, gears: ["gearText", "gearFontSize"].flatMap((tag) => {
      const gear = nodeOf(node, tag);
      return gear ? [[tag, attrsOf(gear)]] : [];
    }) };
    const group = !isParent && node.tag === "group" ? groups.get(raw.id) : undefined;
    const groupAxis = group ? groupLayoutAxis(raw) : null;
    const groupKey = membership.get(node.key);
    const dependencies = [...links.map(({ target }) => target), ...(groupKey === undefined ? [] : [groupKey]),
      ...(groupAxis === null ? [] : group.members)];
    const display = groupKey === undefined ? [] : ["gearDisplay", "gearDisplay2"].flatMap((tag) => {
      const gear = nodeOf(node, tag);
      return gear ? [[tag, attrsOf(gear)]] : [];
    });
    return { key: isParent ? parent : node.key, node, raw, box: projected ? entry.box ?? entry.source : entry.source,
      links, xy, size, percent: flag(xy.positionsInPercent), caption, isParent, group, groupAxis, groupKey, display, dependencies,
      visible: projected ? entry.shown : entry.groupVisibility, ...(projected && { entry }) };
  }

  const definitions = new Map();
  const own = definition({ node: ownerNode ?? {}, raw: attrsOf(ownerNode), source: [0, 0, ...source] }, true);
  if (!own) return null;
  definitions.set(parent, own);
  for (const entry of entries) {
    const config = definition(entry);
    if (config) definitions.set(config.key, config);
  }
  if (projected) return [...definitions.values()];
  const followers = new Map();
  for (const [key, { dependencies }] of definitions) {
    for (const target of dependencies) {
      if (!followers.has(target)) followers.set(target, []);
      followers.get(target).push(key);
    }
  }
  const unsupported = new Set([...followers.keys()].filter((target) => !definitions.has(target)));
  for (const target of unsupported) for (const follower of followers.get(target) ?? []) unsupported.add(follower);
  if (unsupported.has(parent)) return null;
  const selected = new Set();
  function include(key) {
    if (selected.has(key)) return;
    selected.add(key);
    for (const target of definitions.get(key).dependencies) include(target);
  }
  for (const [key, item] of definitions) {
    if (item.isParent || unsupported.has(key)) continue;
    const drivesSize = (item.caption || state.has(item.size.controller)) && followers.get(key)?.some((follower) => !unsupported.has(follower));
    const geared = state.has(item.xy.controller) || state.has(item.size.controller);
    const proportional = item.percent || item.links.some(({ rules }) => rules.some((rule) => rule.proportional));
    if (drivesSize || item.caption?.view || item.caption?.propertyValues?.fontSize || geared && proportional || item.group &&
        (authorKeys?.has(key) || item.groupAxis !== null || geared || item.links.length)) include(key);
  }
  if (!selected.size && !own.links.length) return null;
  include(parent);
  // A downstream object can be earlier in the display list than the source it follows.
  for (const target of selected) {
    if (target === parent && !own.links.length) continue;
    for (const follower of followers.get(target) ?? []) {
      if (!selected.has(follower) && !unsupported.has(follower)) include(follower);
    }
  }
  return [...definitions].filter(([key]) => selected.has(key)).map(([, value]) => value);
}

const responsiveHistories = new WeakMap();

function relationCaptionText(history, events) {
  let variants = history;
  for (const [event, values] of events) {
    if (event !== null || !Array.isArray(values)) continue;
    for (const [key, { text, view, value: written }] of values) {
      const value = view ? view.prompt : text ?? written;
      const known = variants.get(key);
      if (typeof value !== "string" || known?.has(value)) continue;
      if (variants === history) variants = new Map(history);
      variants.set(key, new Set([...(known ?? []), value]));
    }
  }
  return variants;
}

function responsiveHistory(result) {
  const previous = responsiveHistories.get(result);
  if (previous) return previous;
  const events = result?.events?.slice() ?? [];
  const history = { events, count: events.length, captions: relationCaptionText(new Map(), events) };
  if (result) responsiveHistories.set(result, history);
  return history;
}

export function controllerResponsiveRelations(entries, source, viewSize, context, playing, previous, ownerNode, now = 0, authorResize) {
  const projection = context.resolvedProjection;
  if (projection && !ownerNode && entries.every(({ node, a, raw }) => {
    const settled = projection.records.get(node.key);
    return node.tag !== "group" && !flag((a ?? raw).anchor) &&
      !node.children?.some(({ tag, attrs }) => tag === "relation" && attrs.target) &&
      !settled?.groupWeights && !settled?.rawSize.some((extent, axis) => extent !== settled.actualSize[axis]);
  })) {
    const boxes = [];
    // A projection leaves its parent fixed, so isolated positions need no relation replay.
    projection.place((entry, point) => {
      const position = point.map((value) => Math.fround(value + 0));
      if (position.some((value, axis) => value !== Math.fround(entry.box[axis]))) {
        boxes.push([entry.node.key, [...position, ...entry.box.slice(2).map(Math.fround)]]);
      }
    });
    return { boxes, needsSnapshot: false };
  }
  const loaderLayout = !projection && context.loaderLayout;
  const placed = !projection && context.placedSize;
  const placedLimits = placed ? context.placedLimits : undefined;
  const authorKeys = authorResize && new Set(authorResize.requests.map(({ key }) => key));
  const configurations = responsiveRelationGraph(entries, ownerNode, source, context.state, authorKeys, Boolean(projection), placed);
  if (!configurations) return null;
  const { layoutBefore, layoutStart, layoutSteps, initialLayoutSteps = 0 } = context;
  const captions = configurations.filter(({ caption }) => caption);
  const propertyLayout = !projection && captions.some(({ caption }) => caption.propertyValues?.gearText || caption.propertyValues?.fontSize) ? context.propertyLayout : undefined;
  const propertySignature = propertyLayout && JSON.stringify([propertyLayout,
    captions.map(({ key, caption }) => [key, caption.propertyValues?.gearText?.filter(({ live }) => !live), caption.propertyValues?.fontSize])]);
  if (previous?.propertySignature !== propertySignature) previous = undefined;
  const hasGroupLayout = configurations.some(({ groupAxis }) => groupAxis !== null);
  const relevant = new Set(configurations.flatMap(({ xy, size, caption, display }) => [xy.controller, size.controller,
    ...display.map(([, gear]) => gear.controller),
    ...(caption?.gears.map(([, gear]) => gear.controller) ?? [])]));
  const initial = previous?.initial ?? [...layoutBefore];
  const containerEdge = configurations[0].links.some(({ rules }) => rules.some(trailingContainerEdge));
  const constructBindings = containerEdge && context.componentInstance && !placed && !propertyLayout;
  const home = !projection && (placed || loaderLayout || captions.length > 0 || hasGroupLayout || containerEdge) &&
    (context.descriptions?.map(({ name, home }) => [name, home ?? null]) ?? initial);
  const changes = [];
  const used = ([name]) => relevant.has(name);
  let setupEnd = initialLayoutSteps;
  if (!previous) {
    if (!propertyLayout && layoutStart.length) for (const { name, source: page } of context.descriptions ?? []) {
      if (relevant.has(name)) changes.push([name, page, null]);
    }
    const setup = layoutSteps.slice(0, initialLayoutSteps);
    const apply = (steps) => steps.filter(used).map(([name, page]) => [name, page, null]);
    if (propertyLayout) {
      let matched = 0;
      for (const [index, steps] of propertyLayout.phases.entries()) {
        for (const [name, page] of steps) {
          if (layoutSteps[matched]?.[0] === name && layoutSteps[matched]?.[1] === page) matched++;
        }
        if (index === 0 && placed) {
          changes.push(...apply(steps.slice(0, propertyLayout.home)), [...viewSize, null, "placement"],
            ...apply(steps.slice(propertyLayout.home)));
        } else changes.push(...apply(steps));
        changes.push([null, index, null, "property-phase"]);
        if (index === propertyLayout.own && propertyLayout.published) changes.push([null, null, null, "placement-end"]);
      }
      setupEnd = Math.max(initialLayoutSteps, matched);
    } else if (placed) {
      // Setup_BeforeAdd sizes the instance after Home and before Setup_AfterAdd applies its bindings.
      changes.push(...apply(setup.slice(0, context.homeLayoutSteps)), [...viewSize, null, "placement"],
        ...apply(setup.slice(context.homeLayoutSteps)), [null, null, null, "placement-end"]);
    } else {
      changes.push(...apply(setup));
      if (constructBindings) changes.push([null, null, null, "placement-end"]);
    }
    if (loaderLayout?.request) changes.push([...loaderLayout.request, null, "loader"]);
  }
  const priorInputViews = new Map(previous?.inputViews);
  const inputViews = captions.filter(({ caption }) => caption.view).map(({ key, caption }) => [key, caption.view]);
  const inputChanges = inputViews.flatMap(([key, view]) => {
    const prior = priorInputViews.get(key);
    return prior && prior.text === view.text && prior.prompt === view.prompt && prior.editing === view.editing ? [] : [[key, { view }]];
  });
  if (inputChanges.length) changes.push([null, inputChanges, now]);
  if (previous && loaderLayout?.changed && loaderLayout.request) changes.push([...loaderLayout.request, now, "loader"]);
  if (!loaderLayout && (previous || !placed) && viewSize.some((extent, axis) => extent !== (previous?.size ?? source)[axis])) changes.push([...viewSize, now]);
  if (!previous) changes.push(...layoutStart.filter(used).map(([name, page]) => [name, page, null]));
  changes.push(...layoutSteps.slice(previous ? 0 : setupEnd).filter(used).map(([name, page]) => [name, page, playing ? now : null]));
  const buttonWrites = captions.flatMap(({ key, caption }) => (caption.propertyValues?.gearText ?? [])
    .filter(({ live, changed }) => live && (!previous || changed)).map(({ page, value }) => [key, { page, value }]));
  if (buttonWrites.length) changes.push([null, buttonWrites, now, "button-property"]);
  const priorCaptions = new Map(previous?.captionOverrides);
  const captionOverrides = captions.filter(({ caption }) => caption.override).map(({ key, caption }) => [key, caption.override]);
  const captionEvents = captions.flatMap(({ key, caption }) => {
    const prior = priorCaptions.get(key);
    const value = caption.override;
    if (!prior && !value || prior && value && !caption.reassigned && prior.text === value.text && prior.fontSize === value.fontSize && prior.assignText === value.assignText &&
        !changes.some(([name]) => caption.gears.some(([, gear]) => gear.controller === name))) return [];
    return [[key, value ?? caption.controlled]];
  });
  if (captionEvents.length) changes.push([null, captionEvents, now]);
  if (!changes.length && playing && previous?.animating && previous.at !== now) changes.push([null, null, now]);
  const signature = projection ? undefined : JSON.stringify([source, playing && configurations.some(({ xy, size }) => flag(xy.tween) || flag(size.tween)),
    home, hasGroupLayout && playing, Boolean(placed), placedLimits, Boolean(constructBindings),
    configurations.map(({ key, raw, box, links, xy, size, caption, group, groupKey, display, visible }) => [
    key, raw.xy, raw.scale, raw.pivot, raw.anchor, raw.restrictSize, box.slice(2),
    links.map(({ target, pairs }) => [target, pairs]), context.state.has(xy.controller) && xy,
    context.state.has(size.controller) && size, caption && [caption.mode, caption.base, caption.gears, caption.format, caption.baseView],
    groupKey === undefined ? null : [groupKey, raw.visible, display, visible],
    group && [raw.advanced, raw.layout, raw.colGap, raw.lineGap, raw.excludeInvisibles, raw.autoSizeDisabled, raw.mainGridIndex],
  ])]);
  const same = !projection && previous?.signature === signature;
  if (same && !changes.length && !authorResize) return previous;

  const f = Math.fround;
  const active = new Map(same ? layoutBefore : home || initial);
  const prior = new Map(same ? previous.records : []);
  const followers = new Map();
  let constructing = Boolean(home) && (!same || propertyLayout && !propertyLayout.published);
  function gear(attrs, base, saved, parentSize) {
    if (!context.state.has(attrs.controller)) return null;
    return saved ? { attrs, controller: attrs.controller, fallback: saved.fallback, pages: new Map(saved.pages) }
      : positionRelationGear(attrs, base, parentSize);
  }
  const items = configurations.map((config) => {
    const { key, raw, box, xy, size, percent, caption } = config;
    const dimensions = box.slice(2).map(f);
    const pivot = numbers(raw.pivot, [0, 0]).map(f), anchored = flag(raw.anchor);
    const start = projection ? box.slice(0, 2).map((value, axis) => f(value + (anchored ? f(pivot[axis] * dimensions[axis]) : 0)))
      : config.isParent ? [0, 0] : numbers(raw.xy, [0, 0]).map(f);
    const scale = numbers(raw.scale, [1, 1]).map(f);
    const previousItem = config.isParent && same ? previous.owner : prior.get(key);
    const settled = projection?.records.get(key);
    const matching = settled?.actualSize.every((extent, axis) => extent === dimensions[axis]) ? settled : undefined;
    const item = {
      ...config, links: config.links.map((link, index) => ({ ...link, ...previousItem?.relations?.[index] })),
      sizeLimits: config.isParent && same ? placedLimits ?? raw.restrictSize : raw.restrictSize,
      pivot, anchored,
      position: previousItem?.position ?? start, rawSize: previousItem?.rawSize ?? matching?.rawSize ?? dimensions,
      actualSize: previousItem?.actualSize ?? dimensions, actualScale: previousItem?.actualScale ?? scale,
      positionGear: !constructing && gear(xy, start, previousItem?.positionGear, percent ? source : undefined),
      sizeGear: !constructing && gear(size, [...dimensions, ...scale], previousItem?.sizeGear),
      positionMotion: previousItem?.positionMotion, sizeMotion: previousItem?.sizeMotion,
      groupWeights: previousItem?.groupWeights ?? matching?.groupWeights,
      content: previousItem?.content ?? (projection && caption ? { ...caption.controlled, ...caption.override } : caption?.base),
      view: previousItem?.view ?? (projection ? caption?.view : caption?.baseView), building: constructing && (!same || config.isParent),
      propertyText: same ? previousItem?.propertyText?.slice() : undefined,
    };
    const initialInputHeight = !projection && caption?.mode === "height" && caption.view && caption.base.text;
    if (!same && caption?.base.text && (initialInputHeight || propertyLayout && !propertyLayout.published)) {
      // Height input already has its measured height when Relations attach.
      const measured = caption.measure(item.content, item.actualSize, item.view);
      if (caption.mode === "height") measured[0] = dimensions[0];
      item.rawSize = measured.map(f);
      item.actualSize = limitedSize(item.rawSize, item.sizeLimits, Boolean(initialInputHeight && !playing)).map(f);
      if (initialInputHeight && !anchored) item.position = start.map((point, axis) =>
        f(point - f(pivot[axis] * f(item.actualSize[axis] - dimensions[axis]))));
    }
    for (const link of item.links) {
      if (!followers.has(link.target)) followers.set(link.target, []);
      followers.get(link.target).push({ item, link });
    }
    return item;
  });
  const [owner] = items;
  const byKey = new Map(items.map((item) => [item.key, item]));
  const layouts = items.filter(({ groupAxis }) => groupAxis !== null);
  const pendingGroups = new Set(same || projection ? [] : layouts);
  // The editor and published Unity runtime initialize this nonserialized value independently.
  const mainMinimum = playing ? 50 : 10;
  for (const item of items) {
    item.parentGroup = byKey.get(item.groupKey);
    item.members = item.group?.members.map((key) => byKey.get(key)).filter(Boolean);
    if (item.parentGroup && groupFlag(item.parentGroup.raw.excludeInvisibles)) {
      item.included = groupIncludes(item);
    }
  }
  for (const target of items) for (const { link } of followers.get(target.key) ?? []) {
    link.position ??= target.position;
    link.actualSize ??= target.actualSize;
  }
  let externalSize = same ? previous.size : source;
  let motionOrder = same ? previous.motionOrder ?? 0 : 0;
  let editingSize = false;

  function positionRecord(item) {
    return item.percent ? [...item.position,
      ...item.position.map((value, axis) => owner.actualSize[axis] ? f(value / owner.actualSize[axis]) : 0)] : item.position;
  }
  const sizeRecord = (item) => [...item.actualSize, ...item.actualScale];
  const anchorOffset = (item, axis) => item.anchored ? f(item.pivot[axis] * item.actualSize[axis]) : 0;
  const minimum = (item, axis) => f(item.position[axis] - anchorOffset(item, axis));

  function record(gear, value) {
    const page = active.get(gear?.controller);
    if (gear && typeof page === "string") gear.pages.set(page, value);
  }

  function rebase(gear, before, after, liveValue) {
    if (!gear || !relationChanged(before, after)) return;
    const shift = (value) => value.map((channel, axis) => axis < 2 ? f(channel + f(after[axis] - before[axis])) : channel);
    for (const [page, value] of gear.pages) gear.pages.set(page, shift(value));
    gear.fallback = shift(gear.fallback);
    record(gear, liveValue());
  }

  function move(item, next, locked) {
    const before = item.position;
    if (editingSize && authorResize.locked.has(item.key) || next.every((value, axis) => value === before[axis])) return;
    item.position = next;
    if (item.members?.length && !item.movingChildren) {
      const delta = next.map((value, axis) => f(value - before[axis]));
      item.movingChildren = true;
      for (const child of item.members) move(child, child.position.map((value, axis) => f(value + delta[axis])), false);
      item.movingChildren = false;
    }
    if (!locked && !item.building && item.positionGear) record(item.positionGear, positionRecord(item));
    invalidateGroup(item.parentGroup, false);
    for (const relation of followers.get(item.key) ?? []) {
      if (!item.isParent) follow(relation, item, false);
    }
  }

  function moveAxis(item, axis, value, locked = false) {
    const next = item.position.slice();
    next[axis] = f(value);
    move(item, next, locked);
  }

  function groupIncludes(item) {
    if (item.visible !== undefined) return item.visible;
    if (no(item.raw.visible)) return false;
    let primary = true;
    let secondary, either;
    for (const [tag, gear] of item.display) {
      if (!active.has(gear.controller)) continue;
      const pages = csv(gear.pages);
      const shown = !pages.length || pages.includes(active.get(gear.controller));
      if (tag === "gearDisplay") {
        primary = shown || item.positionGear?.controller === gear.controller && item.positionMotion?.state.clock?.displayLock ||
          item.sizeGear?.controller === gear.controller && item.sizeMotion?.state.clock?.displayLock || false;
      } else {
        secondary = shown;
        either = gear.condition === "or" || numeric(gear.condition) !== 0;
      }
    }
    return secondary === undefined ? primary : either ? primary || secondary : primary && secondary;
  }

  function invalidateGroup(group, changedSize) {
    if (!group || group.groupAxis === null || group.movingChildren || group.resizingChildren) return;
    if (changedSize) group.groupWeights = undefined;
    pendingGroups.add(group);
  }

  function measureGroup(group) {
    const min = [Infinity, Infinity];
    const max = [-Infinity, -Infinity];
    for (const child of group.members) {
      if (child.included === false) continue;
      for (let axis = 0; axis < 2; axis++) {
        const origin = minimum(child, axis);
        min[axis] = Math.min(min[axis], origin);
        max[axis] = Math.max(max[axis], f(origin + child.actualSize[axis]));
      }
    }
    if (min[0] === Infinity) return [0, 0];
    group.movingChildren = true;
    move(group, min, false);
    group.movingChildren = false;
    return max.map((edge, axis) => f(edge - min[axis]));
  }

  function resizeGroup(group, delta) {
    if (group.resizingChildren) return;
    group.resizingChildren = true;
    const { groupAxis: axis, raw, members } = group;
    if (pendingGroups.delete(group) && !groupFlag(raw.autoSizeDisabled)) {
      const hull = measureGroup(group);
      delta = group.actualSize.map((extent, index) => f(extent - hull[index]));
    }
    if (!group.groupWeights) {
      const mainIndex = numeric(raw.mainGridIndex, -1);
      let main = -1;
      let count = 0;
      let total = 0;
      const weights = members.map((child, index) => {
        if (child.included === false) return 0;
        count++;
        if (index === mainIndex) main = index;
        const extent = child.actualSize[axis];
        total = f(total + extent);
        return extent;
      });
      if (main !== -1) {
        total = f(total + f(mainMinimum - weights[main]));
        weights[main] = mainMinimum;
      }
      group.groupWeights = { count, main, total, shares: weights.map((weight) => total > 0 ? f(weight / total) : 0) };
    }
    const { count, main, total, shares } = group.groupWeights;
    const gap = Math.trunc(numeric(axis === 0 ? raw.colGap : raw.lineGap));
    const cross = 1 - axis;
    let remaining = f(group.actualSize[axis] - (count - 1) * gap);
    let remainingShare = 1;
    function sizeMember(child, index, extent) {
      const next = child.rawSize.slice();
      next[axis] = extent;
      next[cross] = f(next[cross] + delta[cross]);
      resize(child, next, true, false);
      if (child.included !== false) {
        remaining = f(remaining - child.actualSize[axis]);
        remainingShare = f(remainingShare - shares[index]);
      }
    }
    const giveMainRemainder = main !== -1 && remaining >= total;
    if (giveMainRemainder) sizeMember(members[main], main, f(remaining - f(total - mainMinimum)));
    let position = group.position[axis];
    members.forEach((child, index) => {
      if (child.included === false) {
        sizeMember(child, index, child.rawSize[axis]);
        return;
      }
      if (!giveMainRemainder || index !== main) {
        sizeMember(child, index, remainingShare ? roundToEven(f(f(shares[index] / remainingShare) * remaining)) : 0);
      }
      moveAxis(child, axis, f(position + anchorOffset(child, axis)));
      if (child.actualSize[axis]) position = f(position + f(child.actualSize[axis] + gap));
    });
    group.resizingChildren = false;
  }

  function refreshGroupVisibility(item) {
    if (item.included === undefined) return;
    const included = groupIncludes(item);
    if (included !== item.included) {
      item.included = included;
      invalidateGroup(item.parentGroup, true);
    }
  }

  function flushGroups() {
    for (const item of items) refreshGroupVisibility(item);
    for (let pass = 0; pendingGroups.size && pass <= layouts.length; pass++) {
      for (const group of [...pendingGroups]) {
        if (!pendingGroups.delete(group)) continue;
        if (groupFlag(group.raw.autoSizeDisabled)) {
          resizeGroup(group, [0, 0]);
          continue;
        }
        const { groupAxis: axis, raw } = group;
        const gap = Math.trunc(numeric(axis === 0 ? raw.colGap : raw.lineGap));
        let position = group.position[axis];
        group.movingChildren = true;
        for (const child of group.members) {
          if (child.included === false) continue;
          moveAxis(child, axis, f(position + anchorOffset(child, axis)));
          if (child.actualSize[axis]) position = f(position + f(child.actualSize[axis] + gap));
        }
        group.movingChildren = false;
        group.resizingChildren = true;
        resize(group, measureGroup(group), false, false);
        group.resizingChildren = false;
      }
    }
  }

  function resize(item, request, ignorePivot, locked, measuringCaption = false) {
    if (editingSize && authorResize.locked.has(item.key) || request.every((value, axis) => value === item.rawSize[axis])) return;
    const old = item.actualSize;
    item.rawSize = request;
    const limited = limitedSize(request.map((value) => Math.max(0, value)), item.sizeLimits, editingSize);
    item.actualSize = (projection ? projection.fit(item.entry, limited) : limited).map(f);
    const delta = item.actualSize.map((value, axis) => f(value - old[axis]));
    if (!measuringCaption && !item.building && item.caption?.mode === "height" && item.content.text) {
      // Native width reflow updates the measured height inside SetSize before emitting one notification.
      const [, height] = item.caption.measure(item.content, item.actualSize, item.view);
      item.rawSize = item.actualSize = [item.actualSize[0], f(height)];
    }
    if (!item.anchored && !ignorePivot) {
      move(item, item.position.map((value, axis) => f(value - f(item.pivot[axis] * delta[axis]))), locked);
    }
    if (item.groupAxis !== null && !editingSize) resizeGroup(item, delta);
    if (!locked && !item.building && item.sizeGear) record(item.sizeGear, sizeRecord(item));
    for (const { rules } of item.links) {
      const before = item.position;
      for (const { axis, own, sizing, extension } of rules) {
        if (sizing || extension || !own) continue;
        const pivot = item.anchored || !ignorePivot ? item.pivot[axis] : 0;
        moveAxis(item, axis, item.position[axis] - f((own - pivot) * delta[axis]), locked);
      }
      if (!item.percent) rebase(item.positionGear, before, item.position, () => positionRecord(item));
    }
    if (editingSize) {
      if (item.groupAxis !== null) resizeGroup(item, delta);
      else if (item.members?.length && !item.resizingChildren) {
        item.resizingChildren = true;
        for (const child of item.members) {
          resize(child, child.rawSize.map((value, axis) => f(value + delta[axis])), true, false);
        }
        item.resizingChildren = false;
      }
    }
    invalidateGroup(item.parentGroup, true);
    for (const relation of followers.get(item.key) ?? []) follow(relation, item, true);
  }

  function resizeAxis(item, axis, extent, ignorePivot = false) {
    const next = item.rawSize.slice();
    next[axis] = f(extent);
    resize(item, next, ignorePivot, false);
  }

  function updateCaption(item, content, locked = false, force = false) {
    content = { ...item.content, ...content };
    if (!force && item.content.text === content.text && item.content.fontSize === content.fontSize) return;
    item.content = content;
    if (!["both", "height"].includes(item.caption.mode)) return;
    const measured = item.caption.measure(content, item.actualSize, item.view);
    if (item.caption.mode === "height") measured[0] = item.rawSize[0];
    resize(item, measured.map(f), false, locked, true);
  }

  function follow({ item, link }, target, sizingEvent) {
    const field = sizingEvent ? "actualSize" : "position";
    const old = link[field];
    // Native Relations refresh their target baseline during another relation or group update.
    if (item.handlingRelation || item.parentGroup?.movingChildren || item.parentGroup?.resizingChildren) {
      link[field] = target[field];
      return;
    }
    item.handlingRelation = true;
    const before = item.position;
    const beforeSize = item.rawSize;
    for (const rule of link.rules) {
      const { axis, own, sizing, extension, proportional, target: edge } = rule;
      const min = minimum(item, axis);
      const extent = target.actualSize[axis];
      const targetPivot = !target.isParent && target.anchored ? target.pivot[axis] : 0;
      const origin = target.isParent ? 0 : target.position[axis];
      if (!sizingEvent) {
        if (sizing) continue;
        const shift = f(target.position[axis] - old[axis]);
        if (extension) {
          resizeAxis(item, axis, item.rawSize[axis] + (own ? shift : -shift));
          if (!item.isParent) moveAxis(item, axis, f(min + (own ? 0 : shift)) + anchorOffset(item, axis));
        } else moveAxis(item, axis, item.position[axis] + shift);
        continue;
      }
      const ratio = old[axis] ? f(extent / old[axis]) : 0;
      if (item.isParent && trailingContainerEdge(rule) && (proportional || constructing)) {
        // FairyGUI resets the outer edge from the authored size while the Container is being built.
        const initial = f(numeric(csv(target.raw.size)[axis], target.box[axis + 2]));
        if (proportional) {
          const targetEnd = constructing ? f(f(origin + extent) - f(extent * targetPivot)) : origin;
          const padding = constructing ? f(f(f(source[axis] - origin) - initial) + f(initial * targetPivot)) : f(item.rawSize[axis] - origin);
          resizeAxis(item, axis, targetEnd + f(padding * ratio));
        } else resizeAxis(item, axis, source[axis] + f(f(extent - initial) * (1 - targetPivot)));
        continue;
      }
      if (sizing) {
        const padding = f(constructing && item.isParent ? source[axis] - target.box[axis + 2] : item.rawSize[axis] - old[axis]);
        resizeAxis(item, axis, extent + (proportional ? f(padding * ratio) : padding), target.isParent);
        if (target.isParent && item.anchored) moveAxis(item, axis, min + anchorOffset(item, axis));
        continue;
      }
      const distance = f(f(extent - old[axis]) * (edge - targetPivot));
      const ownEdge = f(min + f(item.rawSize[axis] * own));
      const scaled = f(origin + f(f(ownEdge - origin) * ratio));
      if (extension) {
        const change = proportional ? f(scaled - ownEdge) : distance;
        resizeAxis(item, axis, item.rawSize[axis] + (own ? change : -change));
        if (!item.isParent) moveAxis(item, axis, f(min + (own ? 0 : change)) + anchorOffset(item, axis));
      } else if (proportional) {
        moveAxis(item, axis, f(scaled - f(item.rawSize[axis] * own)) + anchorOffset(item, axis));
      } else moveAxis(item, axis, item.position[axis] + distance);
    }
    link[field] = target[field];
    if (!item.percent) rebase(item.positionGear, before, item.position, () => positionRecord(item));
    if (sizingEvent) rebase(item.sizeGear, beforeSize, item.rawSize, () => sizeRecord(item));
    item.handlingRelation = false;
  }

  function applySize(item, channels, dimensions = true, scale = true) {
    if (dimensions) resize(item, channels.slice(0, 2), item.positionGear?.controller === item.sizeGear.controller, true);
    if (scale) item.actualScale = channels.slice(2);
  }

  function sampleGear(item, motion, channels) {
    if (motion.tag === "gearXY") move(item, channels, true);
    else applySize(item, channels, motion.dimensions, motion.scale);
  }

  function applyGear(item, tag, target, page, time) {
    const position = tag === "gearXY";
    const gear = position ? item.positionGear : item.sizeGear;
    const motionKey = position ? "positionMotion" : "sizeMotion";
    if (!playing || time === null || !flag(gear.attrs.tween)) {
      if (position) move(item, target, true); else applySize(item, target);
      return;
    }
    const previous = item[motionKey];
    if (previous) {
      if (previous.state.target.every((value, axis) => value === target[axis])) return;
      // The active page already changed when Unity completes a replaced gear tween.
      sampleGear(item, previous, previous.state.target);
    }
    const origin = position ? item.position : sizeRecord(item);
    const next = tweenGear({ target: origin }, target, page, gear.attrs, time);
    const motion = { tag, dimensions: target.slice(0, 2).some((value, axis) => value !== origin[axis]),
      scale: target.slice(2).some((value, axis) => value !== origin[axis + 2]),
      state: next.state, order: ++motionOrder };
    item[motionKey] = next.state.clock ? motion : undefined;
    sampleGear(item, motion, next.sample ?? target);
  }

  function advance(time) {
    if (time == null || !playing) return;
    const animated = items.flatMap((item) => ["positionMotion", "sizeMotion"].flatMap((key) =>
      item[key] ? [{ item, key, motion: item[key] }] : [])).sort((a, b) => a.motion.order - b.motion.order);
    for (const { item, key, motion } of animated) {
      const { target, page } = motion.state;
      const gear = motion.tag === "gearXY" ? item.positionGear : item.sizeGear;
      const next = tweenGear(motion.state, target, page, gear.attrs, time);
      item[key] = next.state.clock ? { ...motion, state: next.state } : undefined;
      sampleGear(item, motion, next.sample ?? target);
    }
  }

  function applyPage(name, value, time, force = false) {
    if (home && !force && active.get(name) === value) return;
    active.set(name, value);
    for (const item of items) {
      const { positionGear, sizeGear } = item;
      if (positionGear?.controller === name) {
        const point = positionGear.pages.get(value) ?? positionGear.fallback;
        const target = item.percent ? owner.actualSize.map((extent, axis) => f(extent * point[axis + 2])) : point.slice(0, 2);
        applyGear(item, "gearXY", target, value, time);
      }
      if (sizeGear?.controller === name) {
        const size = sizeGear.pages.get(value) ?? sizeGear.fallback;
        applyGear(item, "gearSize", size, value, time);
      }
      for (const [tag, gear] of item.caption?.gears ?? []) if (gear.controller === name) {
        const field = tag === "gearText" ? "text" : "fontSize";
        const content = { ...item.content, [field]: item.caption.base[field] };
        applyGearPage(tag, gear, value, item.node.tag, content, tag === "gearText" ? item.propertyText : undefined);
        if (item.view && field === "text") {
          content.text = item.caption.normalize(content.text);
          item.view = { ...item.view, text: undefined };
        }
        updateCaption(item, content, true, true);
      }
      refreshGroupVisibility(item);
    }
  }

  if (projection) {
    const before = items.slice(1).map((item) => [item, item.position, item.actualSize]);
    const needsSnapshot = before.some(([item, , sizes]) => item.groupWeights || item.rawSize.some((extent, axis) => extent !== sizes[axis]));
    projection.place((entry, point, relative) => {
      const item = byKey.get(entry.node.key);
      const next = point.map((value, axis) => f(value + (relative ? item.position[axis] : anchorOffset(item, axis))));
      move(item, next, true);
    }, ({ node }) => [0, 1].map((axis) => minimum(byKey.get(node.key), axis)));
    if (hasGroupLayout) flushGroups();
    const boxes = before.flatMap(([item, position, extents]) => item.position !== position || item.actualSize !== extents
      ? [[item.key, [minimum(item, 0), minimum(item, 1), ...item.actualSize]]] : []);
    return { boxes, needsSnapshot };
  }

  if (constructing && !same) {
    for (const item of items) {
      item.positionGear = gear(item.xy, item.position, null, item.percent ? source : undefined);
      item.sizeGear = gear(item.size, sizeRecord(item));
      if (item.content?.text) updateCaption(item, item.content, false, true);
      if (!item.isParent) item.building = false;
    }
    for (const [name, value] of home) if (relevant.has(name)) applyPage(name, value, null, true);
    if (!placed && !constructBindings && (!propertyLayout || propertyLayout.published && !propertyLayout.component)) constructing = owner.building = false;
  }
  const captionItems = captions.length ? new Map(items.filter(({ caption }) => caption).map((item) => [item.key, item])) : null;
  function writeCaption(item, write) {
    const values = item.propertyText ??= [];
    const index = values.findIndex(({ page }) => page === write.page);
    if (index < 0) values.push(write); else values[index] = write;
    const controller = item.caption.gears.find(([tag]) => tag === "gearText")?.[1].controller;
    if (active.get(controller) !== write.page) return;
    const text = item.caption.normalize?.(write.value) ?? write.value;
    if (item.view) item.view = { ...item.view, text: undefined };
    updateCaption(item, { ...item.content, text }, false, Boolean(item.view));
  }
  const history = responsiveHistory(previous);
  const addedEvents = hasGroupLayout && (changes.length || !previous) ? [...changes, [null, null, null, true]] : changes;
  // Sequential frames share an append-only log. A preview branching from an older snapshot copies its prefix.
  const events = addedEvents.length && history.count !== history.events.length ? history.events.slice(0, history.count) : history.events;
  for (const event of addedEvents) events.push(event);
  const count = history.count + addedEvents.length;
  const replay = same ? changes : events;
  const replayEnd = same ? changes.length : count;
  for (let index = 0; index < replayEnd; index++) {
    const [name, value, time = null, frame] = replay[index];
    if (frame === true) {
      flushGroups();
      continue;
    }
    if (frame === "placement-end") {
      constructing = owner.building = false;
      continue;
    }
    if (frame === "property-phase") {
      for (const item of captionItems?.values() ?? []) {
        for (const write of item.caption.propertyValues?.gearText ?? []) {
          if (write.phase === value) writeCaption(item, write);
        }
        for (const write of item.caption.propertyValues?.fontSize ?? []) {
          if (write.phase === value) updateCaption(item, { ...item.content, fontSize: numeric(write.value) });
        }
      }
      continue;
    }
    advance(time);
    if (frame === "button-property") {
      for (const [key, write] of value) {
        const item = captionItems?.get(key);
        if (item) writeCaption(item, write);
      }
      continue;
    }
    if (name === null) {
      for (const [key, content] of value ?? []) {
        const item = captionItems?.get(key);
        if (!item) continue;
        if (content.view) {
          item.view = content.view;
          continue;
        }
        if (item.view && (content.assignText || Object.hasOwn(content, "text") && item.content.text !== content.text)) {
          item.view = { ...item.view, text: undefined };
        }
        updateCaption(item, content, false, Boolean(content.assignText));
      }
    } else if (typeof name === "number") {
      const next = [name, value];
      const request = frame === "placement" || frame === "loader" ? next.map(f)
        : next.map((extent, axis) => f(f(extent - externalSize[axis]) + owner.rawSize[axis]));
      resize(owner, request, frame === "loader", false);
      if (frame === "placement") owner.sizeLimits = placedLimits ?? owner.sizeLimits;
      externalSize = next;
    } else {
      applyPage(name, value, time);
    }
  }
  if (hasGroupLayout) flushGroups();
  let beforeResize;
  if (authorResize?.requests.every(({ key }) => byKey.get(key)?.group)) {
    beforeResize = items.slice(1).map(({ key, position, actualSize }) => [key, { position, actualSize }]);
    editingSize = true;
    for (const { key, extent, offset } of authorResize.requests) {
      const group = byKey.get(key);
      for (const [axis, value] of extent.entries()) {
        if (value === undefined) continue;
        const request = group.rawSize.slice();
        request[axis] = f(value);
        resize(group, request, false, false);
      }
      if (offset.some(Boolean)) move(group, group.position.map((value, axis) => f(value + offset[axis])), false);
    }
    flushGroups();
    editingSize = false;
  }

  const snapshotGear = (gear) => gear && { fallback: gear.fallback, pages: [...gear.pages] };
  const snapshot = ({ position, rawSize, actualSize, actualScale, positionGear, sizeGear, positionMotion, sizeMotion,
    links, content, view, groupWeights, propertyText }) => ({
    position, rawSize, actualSize, actualScale, positionGear: snapshotGear(positionGear), sizeGear: snapshotGear(sizeGear),
    ...(links.length && { relations: links.map(({ position, actualSize }) => ({ position, actualSize })) }),
    ...(content && { content }),
    ...(propertyText?.length && { propertyText }),
    ...(view && { view }),
    ...(groupWeights && { groupWeights }),
    ...(positionMotion && { positionMotion }), ...(sizeMotion && { sizeMotion }),
  });
  const records = items.slice(1).map((item) => [item.key, snapshot(item)]);
  const boxes = items.slice(1).map((item) => [item.key, [minimum(item, 0), minimum(item, 1), ...item.actualSize]]);
  const containerSize = owner.links.length ? owner.actualSize.slice() : undefined;
  if (containerSize) boxes.push([ownerNode.key, [0, 0, ...containerSize]]);
  const animating = items.some((item) => item.positionMotion || item.sizeMotion);
  const result = { signature, propertySignature, size: viewSize.slice(), boxes, records, owner: snapshot(owner), containerSize, initial,
    get events() { return events.slice(0, count); }, captionOverrides, inputViews,
    at: now, animating, motionOrder, ...(beforeResize && { beforeResize }) };
  responsiveHistories.set(result, { events, count, captions: relationCaptionText(history.captions, addedEvents) });
  return result;
}

function buildPositionRelations(root, playing) {
  const nodes = nodesOf(nodeOf(root, "displayList"));
  const ids = new Map(nodes.map((node, index) => [attrsOf(node).id, index]).filter(([id]) => id));
  const points = nodes.map((node) => numbers(attrsOf(node).xy, [0, 0]).map(Math.fround));
  const gears = nodes.map((node, index) => {
    const attrs = attrsOf(nodeOf(node, "gearXY"));
    if (!attrs.controller || flag(attrs.positionsInPercent) || playing && flag(attrs.tween)) return null;
    return positionRelationGear(attrs, points[index]);
  });
  const container = nodes.length;
  const alignWithContainer = [];
  const sizing = nodes.map(() => null);
  const sources = nodes.map(() => []);
  const followers = nodes.map(() => []);
  nodes.forEach((node, index) => {
    for (const relation of nodesOf(node, "relation")) {
      const { target, sidePair } = attrsOf(relation);
      if (target && !ids.has(target)) continue;
      const sides = [0, 0];
      for (const pair of csv(sidePair)) {
        const [a, b] = pair.toLowerCase().replace(/%$/, "").split("-");
        if (!Object.hasOwn(axes, a) || !Object.hasOwn(axes, b) || axes[a][0] !== axes[b][0]) continue;
        const [axis, anchor] = axes[b];
        sides[axis] += target ? 1 : pair.endsWith("%") ? 0 : anchor;
      }
      if (!sides.some(Boolean)) continue;
      if (!target) {
        alignWithContainer.push([index, sides]);
        continue;
      }
      const from = ids.get(target);
      sources[index].push([from, sides]);
      followers[from].push([index, sides]);
    }
  });
  const gearTargets = new Set(gears.flatMap((gear, index) => gear ? [index] : []));
  for (const index of gearTargets) for (const [target] of sources[index]) gearTargets.add(target);
  if (alignWithContainer.some(([index]) => gearTargets.has(index)) && !attrsOf(root).restrictSize) {
    for (const relation of nodesOf(root, "relation")) {
      const { target, sidePair } = attrsOf(relation);
      const index = ids.get(target);
      if (index === undefined) continue;
      const node = nodes[index];
      const raw = attrsOf(node);
      const base = numbers(raw.size, [NaN, NaN]).map(Math.fround);
      // shortcut: replay direct fixed dimensions; measured, constrained and proportional drivers need a fuller event graph.
      if (!base.every(Number.isFinite) || raw.group || raw.restrictSize || nodeOf(node, "relation") ||
          textTags.has(node.tag) || node.tag === "group" || (node.tag === "loader" ? readXmlBoolean(raw.autoSize) :
            isSkeletonLoader(node.tag) && flag(raw.autoSize))) continue;
      const settings = attrsOf(nodeOf(node, "gearSize"));
      if (!settings.controller) continue;
      const gear = positionRelationGear(settings, [...base, ...numbers(raw.scale, [1, 1])]);
      const pivot = numbers(raw.pivot, [0, 0]);
      const anchored = flag(raw.anchor);
      const sizeFactors = [0, 0], positionFactors = [0, 0];
      for (const pair of csv(sidePair).map(canonicalRelationRule)) {
        if (pair.endsWith("%")) continue;
        if (pair === "width-width") sizeFactors[0]++;
        else if (pair === "height-height") sizeFactors[1]++;
        else {
          const [own, to] = pair.split("-");
          if (!Object.hasOwn(axes, to)) continue;
          const [axis, targetAnchor] = axes[to];
          const leading = own === (axis === 0 ? "leftext" : "topext");
          const trailing = own === (axis === 0 ? "rightext" : "bottomext");
          if (!leading && !trailing) continue;
          const direction = leading ? -1 : 1;
          sizeFactors[axis] += direction * (targetAnchor - (anchored ? pivot[axis] : 0));
          positionFactors[axis] += direction;
        }
      }
      if (!sizeFactors.some(Boolean) && !positionFactors.some(Boolean)) continue;
      const driver = sizing[index];
      sizing[index] = {
        ...gear, base, tween: playing && flag(gear.attrs.tween),
        pivotMove: anchored || attrsOf(nodeOf(node, "gearXY")).controller === gear.controller ? [0, 0] : pivot,
        sizeFactors: sizeFactors.map((factor, axis) => factor + (driver?.sizeFactors[axis] ?? 0)),
        positionFactors: positionFactors.map((factor, axis) => factor + (driver?.positionFactors[axis] ?? 0)),
      };
    }
  }
  const hasContainerDriver = sizing.some(Boolean);
  if (hasContainerDriver) {
    sources.push([]);
    for (const [index, sides] of alignWithContainer) sources[index].push([container, sides]);
  } else if (!gears.some((gear, index) => gear && sources[index].length) ||
      !gears.some((gear, index) => gear && followers[index].length)) return null;
  const order = [];
  const seen = new Set();
  const visiting = new Set();
  function visit(index) {
    if (seen.has(index)) return true;
    if (visiting.has(index)) return false;
    visiting.add(index);
    if (!sources[index].every(([from]) => visit(from))) return false;
    visiting.delete(index);
    seen.add(index);
    order.push(index);
    return true;
  }
  if (!nodes.every((_, index) => visit(index))) return null;
  const keys = nodes.map(({ key }) => key);
  const sourceSize = numbers(attrsOf(root).size, [800, 600]);
  const records = gears.map((gear) => gear && [gear.controller, gear.fallback, [...gear.pages]]);
  const signature = JSON.stringify(hasContainerDriver
    ? [keys, points, sources, records, sourceSize, sizing.map((gear) => gear && [gear.base, gear.fallback, gear.attrs,
      gear.sizeFactors, gear.positionFactors, gear.pivotMove])]
    : [keys, points, sources, records]);
  return { signature, keys, points, gears, sources, followers, order, container, sourceSize, hasContainerDriver,
    alignWithContainer: hasContainerDriver ? alignWithContainer : [], sizing };
}

// Replay ordered GearXY writes and the position events caused by Container size changes.
export function controllerPositionRelations(root, context, playing, previous, now = 0, ownerSize) {
  const mode = Number(playing);
  let models = positionRelationModels.get(root);
  if (!models) positionRelationModels.set(root, models = []);
  const model = models[mode] === undefined ? models[mode] = buildPositionRelations(root, playing) : models[mode];
  if (!model) return null;
  const { signature, points, gears, followers, sources, order, keys, container, sourceSize, hasContainerDriver,
    alignWithContainer, sizing } = model;
  const baseSize = ownerSize ?? sourceSize;
  const same = previous?.signature === signature && Array.isArray(previous.fallback);
  const { layoutBefore, layoutSteps, layoutStart, state } = context;
  const baseChanged = hasContainerDriver && previous?.baseSize?.some((value, axis) => value !== baseSize[axis]);
  if (same && !baseChanged && !layoutSteps.length && !previous.motions?.some((motion) => motion?.clock)) return previous;
  const active = new Map(layoutBefore);
  const current = (same ? previous.current : points).slice();
  const fallback = same ? previous.fallback.slice() : gears.map((gear) => gear?.fallback ?? null);
  const pages = gears.map((gear, index) => gear ? new Map(same ? previous.pages[index] : gear.pages) : null);
  const sizes = same && previous.sizes ? previous.sizes.slice() : sizing.map((gear) => gear?.base ?? null);
  const motions = same && previous.motions ? previous.motions.slice() : sizing.map(() => null);
  let containerGrowth = same ? previous.containerGrowth ?? [0, 0] : [0, 0];
  const authored = (gear, page) => gear.pages.get(page) ?? gear.fallback;

  function growContainer(change, factors) {
    const growth = change.map((value, axis) => value * factors[axis]);
    if (!growth.some(Boolean)) return;
    const before = containerGrowth;
    containerGrowth = before.map((value, axis) => Math.fround(value + growth[axis]));
    // SetSize retains the raw extent and notifies children with the clamped extent's change.
    alignContainer(containerGrowth.map((value, axis) => Math.max(0, baseSize[axis] + value) - Math.max(0, baseSize[axis] + before[axis])));
  }

  function alignContainer(growth) {
    for (const [child, sides] of alignWithContainer) {
      translate(child, growth.map((value, axis) => Math.fround(value * sides[axis])));
    }
  }

  function translate(index, distance) {
    if (!distance.some(Boolean)) return;
    const old = current[index];
    move(index, old.map((value, axis) => Math.fround(value + distance[axis])));
    const gear = gears[index];
    if (!gear || current[index] === old) return;
    const delta = current[index].map((value, axis) => Math.fround(value - old[axis]));
    const rebase = relationChanged(old, current[index]);
    if (rebase) {
      const shifted = (point) => point.map((value, axis) => Math.fround(value + delta[axis]));
      for (const [page, position] of pages[index]) pages[index].set(page, shifted(position));
      fallback[index] = shifted(fallback[index]);
    }
    const page = active.get(gear.controller);
    // SetXY records even a small active-page change that RelationItem skips for other pages.
    if (typeof page === "string") pages[index].set(page, current[index]);
  }

  function move(index, xy) {
    const difference = xy.map((value, axis) => Math.fround(value - current[index][axis]));
    if (!difference.some(Boolean)) return;
    current[index] = xy;
    for (const [next, sides] of followers[index]) {
      translate(next, difference.map((value, axis) => value * sides[axis]));
    }
    if (sizing[index]) growContainer(difference, sizing[index].positionFactors);
  }

  function resize(index, size) {
    const driver = sizing[index];
    const dimensions = size.slice(0, 2).map((value) => Math.max(0, value));
    const change = dimensions.map((value, axis) => value - sizes[index][axis]);
    if (!change.some(Boolean)) return;
    sizes[index] = dimensions;
    move(index, current[index].map((value, axis) => Math.fround(value - driver.pivotMove[axis] * change[axis])));
    growContainer(change, driver.sizeFactors);
  }

  if (same && baseChanged) {
    alignContainer(containerGrowth.map((value, axis) =>
      Math.max(-baseSize[axis], value) - Math.max(-previous.baseSize[axis], value)));
  }
  for (const [index, motion] of motions.entries()) {
    if (!motion?.clock) continue;
    const { state: sampled, sample } = tweenGear(motion, motion.target, motion.page, sizing[index].attrs, now);
    motions[index] = sampled;
    resize(index, sample ?? sampled.target);
  }

  for (const [name, page] of same ? layoutSteps : [...layoutStart, ...layoutSteps]) {
    const before = active.get(name);
    active.set(name, page);
    gears.forEach((gear, index) => {
      if (gear?.controller === name) move(index, pages[index].get(page) ?? fallback[index]);
      const size = sizing[index];
      if (size?.controller !== name) return;
      const target = authored(size, page);
      if (!size.tween) {
        resize(index, target);
        return;
      }
      const motion = motions[index] ?? (same ? { page: before, target: authored(size, before) } : undefined);
      // GearSize finishes a replaced tween while the new page is already active.
      if (motion?.clock && target.some((value, axis) => value !== motion.target[axis])) resize(index, motion.target);
      const next = tweenGear(motion, target, page, size.attrs, now);
      motions[index] = next.state;
      resize(index, next.sample ?? target);
    });
  }

  const projected = [];
  if (hasContainerDriver) {
    projected[container] = [0, 0];
    for (const [index, size] of sizing.entries()) {
      if (!size) continue;
      const gear = gears[index];
      const xy = gear ? authored(gear, state.get(gear.controller)) : points[index];
      for (let axis = 0; axis < 2; axis++) {
        const extent = sizes[index][axis] - size.base[axis];
        const position = xy[axis] - points[index][axis] - extent * size.pivotMove[axis];
        projected[container][axis] += extent * size.sizeFactors[axis] + position * size.positionFactors[axis];
      }
    }
    // SVG keeps a one-unit viewport when the component collapses completely.
    projected[container] = projected[container].map((value, axis) => Math.max(1 - baseSize[axis], value));
  }
  const corrections = [];
  for (const index of order) {
    if (index === container) continue;
    const gear = gears[index];
    const xy = (gear ? authored(gear, state.get(gear.controller)) : points[index]).slice();
    const driver = sizing[index];
    if (driver) for (let axis = 0; axis < 2; axis++) {
      xy[axis] -= (sizes[index][axis] - driver.base[axis]) * driver.pivotMove[axis];
    }
    for (const [target, sides] of sources[index]) for (let axis = 0; axis < 2; axis++) {
      xy[axis] += (projected[target][axis] - (points[target]?.[axis] ?? 0)) * sides[axis];
    }
    projected[index] = xy;
    const offset = current[index].map((value, axis) => value - xy[axis]);
    if (offset.some((value) => Math.abs(value) > .000001)) corrections.push([keys[index], offset]);
  }
  return { signature, current, fallback, pages: pages.map((records) => records && [...records]), corrections,
    ...(hasContainerDriver && { sizes, motions, baseSize, containerGrowth }) };
}

function containerResizeEdits(root, value, elements = []) {
  const previous = numbers(attrsOf(root).size, [800, 600]).map((extent) => Math.max(1, extent));
  const requested = numbers(value, value === null ? [800, 600] : [NaN, NaN]);
  const next = requested.map((extent) => Math.max(1, extent));
  if (!next.every(Number.isFinite) || next.every((extent, axis) => extent === previous[axis])) return [];

  const geometry = new Map(elements.map((item) => [item.key, item]));
  const entries = nodesOf(nodeOf(root, "displayList")).map((node) => {
    const raw = attrsOf(node);
    const { editTransform, intrinsicSize, sourceBounds } = geometry.get(node.key) ?? {};
    const a = { pivot: editTransform?.pivot, anchor: editTransform?.anchor, restrictSize: editTransform?.restrictSize, ...raw };
    const source = bounds(a, intrinsicSize ?? [sourceBounds?.width ?? 0, sourceBounds?.height ?? 0]);
    return { node, raw, a, source, box: source.slice() };
  });
  resolveRelations(entries, previous, next, () => {});

  const edits = [];
  const moved = new Map();
  const format = (amount) => Number(amount.toFixed(6));
  const set = (node, attribute, value) => {
    if (attrsOf(node)[attribute] !== value) edits.push({ key: node.key, attribute, value });
  };
  // Rebase the XML together with the container so the same relations hold after reopening the project.
  for (const { node, raw, a, source, box } of entries) {
    const size = box.slice(2).map((extent, axis) => format(extent - source[axis + 2]));
    const pivot = flag(a.anchor) ? numbers(a.pivot, [0, 0]) : [0, 0];
    const xy = box.slice(0, 2).map((position, axis) => format(position - source[axis] + pivot[axis] * size[axis]));
    if (size.some(Boolean)) set(node, "size", box.slice(2).map(format).join(","));
    if (xy.some(Boolean)) {
      set(node, "xy", shiftTuple(numbers(raw.xy, [0, 0]).join(","), xy));
      if (raw.id) moved.set(raw.id, xy);
    }
    for (const gear of nodesOf(node)) {
      const attrs = attrsOf(gear);
      const delta = gear.tag === "gearSize" ? size : gear.tag === "gearXY" && !flag(attrs.positionsInPercent) ? xy : null;
      if (!delta?.some(Boolean)) continue;
      if (attrs.default) set(gear, "default", shiftTuple(attrs.default, delta));
      if (attrs.values) set(gear, "values", attrs.values.split("|").map((value) => shiftTuple(value, delta)).join("|"));
    }
  }
  for (const transition of nodesOf(root, "transition")) for (const cue of nodesOf(transition, "item")) {
    const attrs = attrsOf(cue);
    const delta = moved.get(attrs.target);
    if (!delta || attrs.type !== "XY") continue;
    for (const field of ["value", "startValue", "endValue"]) {
      const value = attrs[field];
      if (value && csv(value).length < 4) set(cue, field, shiftTuple(value, delta));
    }
  }
  return edits;
}

function containerRelationTargets(component, display) {
  const targets = new Set(nodesOf(component, "relation").map((node) => attrsOf(node).target).filter(Boolean));
  if (!targets.size) return targets;
  const byId = new Map(display.map((node) => [attrsOf(node).id, node]));
  for (const id of targets) {
    const node = byId.get(id);
    const raw = attrsOf(node);
    if (byId.get(raw.group)?.tag === "group") targets.add(raw.group);
    if (node?.tag === "group" && groupLayoutAxis(raw) !== null) {
      for (const child of display) if (attrsOf(child).group === id && attrsOf(child).id) targets.add(attrsOf(child).id);
    }
    for (const relation of nodesOf(node, "relation")) {
      const target = attrsOf(relation).target;
      if (target && byId.has(target)) targets.add(target);
    }
  }
  return targets;
}

function siblingRelationTargets(display) {
  const targets = new Set();
  for (const element of display) for (const relation of nodesOf(element, "relation")) {
    const { target, sidePair } = attrsOf(relation);
    if (target && sidePair) targets.add(target);
  }
  return targets;
}

function sizeFromContainerRelations(component, entries, sourceSize, viewSize, issue, reflow, fixedSize = [], finishEntry, constructionSizes, homeSize = sourceSize) {
  const relations = nodesOf(component, "relation").filter((relation) => attrsOf(relation).target);
  if (!relations.length) return viewSize;
  const related = containerRelationTargets(component, entries.map((entry) => entry.node));
  const relevant = entries.filter((entry) => related.has(entry.raw.id));
  const ids = new Set(relevant.map((entry) => entry.raw.id));
  const kinds = [["width", "leftext", "rightext"], ["height", "topext", "bottomext"]];
  const rules = [[], []];
  const unsupported = (relation, pair) => issue(
    "container-relation-rule", t("Kapsayıcı boyutu için önizlenemeyen ilişki: ", "Unsupported container size relation: ") + pair, relation
  );
  for (const relation of relations) {
    const { target, sidePair } = attrsOf(relation);
    if (!ids.has(target)) {
      issue("container-relation-target", t("Kapsayıcı ilişkisinin çocuk hedefi bulunamadı: ", "Child target for container relation not found: ") + target, relation);
      continue;
    }
    const sides = [[], []];
    for (const pair of csv(sidePair)) {
      const type = pair.toLowerCase().split("-")[0].replace(/%$/, "");
      const axis = kinds.findIndex((values) => values.includes(type));
      if (axis < 0) unsupported(relation, pair);
      else sides[axis].push(pair);
    }
    sides.forEach((pairs, axis) => { if (pairs.length) rules[axis].push({ relation, target, pairs }); });
  }
  const box = [0, 0, ...viewSize.map((extent, axis) => fixedSize[axis] ?? extent)];
  const limits = attrsOf(component).restrictSize;
  const measurements = new Map();
  for (const [axis, groups] of rules.entries()) {
    if (fixedSize[axis] === undefined && groups.length) {
      const probeSize = limitedSize(box.slice(2), limits);
      // Keep the measured axis at its authored size while measuring its children.
      // The resolved width is available when measuring wrapped text for height.
      probeSize[axis] = sourceSize[axis];
      const key = probeSize.join(",");
      if (!measurements.has(key)) {
        const copies = relevant.map((entry) => ({ ...entry, box: entry.box.slice() }));
        measurements.set(key, resolveRelations(copies, sourceSize, probeSize, issue, reflow, finishEntry));
      }
      const measured = measurements.get(key);
      // A viewport resize applies after the published Home pages have initialized the component.
      const homeAdjustment = sourceSize[axis] - homeSize[axis];
      if (homeAdjustment && groups.every(({ pairs }) => pairs.every((pair) => !pair.endsWith("%")))) {
        box[axis + 2] += homeAdjustment;
      }
      for (const { relation, target, pairs } of groups) {
        const before = box.slice(2);
        const entry = measured.get(target);
        for (const pair of pairs) {
          const extent = axis + 2;
          const dimension = kinds[axis][0];
          const relationName = pair.toLowerCase().replace(/%$/, "");
          const directSize = relationName === dimension || relationName === dimension + "-" + dimension;
          const construction = constructionSizes?.get(target);
          const resized = construction?.gearChanged ||
            ((construction?.captionAxes & (1 << axis)) && entry.box[extent] !== entry.source[extent]);
          if (directSize && resized) {
            // A size change during Setup_AfterAdd uses the resource's original padding.
            const previous = construction.priorGearSize?.[axis] ?? entry.source[extent];
            const current = entry.box[extent];
            const ratio = pair.endsWith("%") ? (previous ? current / previous : 0) : 1;
            box[extent] = Math.max(0, current + (sourceSize[axis] - entry.source[extent]) * ratio);
            continue;
          }
          // An explicit instance size already accounts for the template's initial GearSize page.
          const from = directSize && construction?.priorGearSize
            ? [...entry.source.slice(0, 2), ...construction.priorGearSize]
            : entry.node.tag === "loader" ? entry.relationSource ?? entry.source : entry.source;
          if (!relationPair(box, from, entry.box, pair, entry.a, before)) unsupported(relation, pair);
        }
      }
    }
    box[axis + 2] = limitedSize(box.slice(2), limits)[axis];
  }
  return box.slice(2);
}

function normalizeAssetUrl(value, doc) {
  if (typeof value !== "string") return "";
  if (/^data:image\/(?:png|jpeg|webp|gif|bmp|avif);base64,[\w+/=]+$/i.test(value)) return value;
  try {
    const url = new URL(value, doc.baseURI);
    if (url.username || url.password) return "";
    if (url.protocol === "blob:" && url.origin === doc.location?.origin) return url.href;
    if (["http:", "https:"].includes(url.protocol) && url.origin === doc.location?.origin) return url.href;
  } catch {
    return "";
  }
  return "";
}

function previewSvgUrl(svg) {
  return "data:image/svg+xml;base64," + btoa(svg);
}

function imageDataUrl(blob, Reader = FileReader) {
  return new Promise((resolve, reject) => {
    const reader = new Reader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

async function readRasterDataUrl(view, url) {
  const response = await view.fetch(url, { credentials: "same-origin", redirect: "error" });
  if (!response.ok) throw new Error("Could not read preview texture");
  const blob = await response.blob();
  if (!/^image\/(?:png|jpeg|webp|gif|bmp|avif)$/i.test(blob.type)) throw new Error("Unsupported preview texture");
  return imageDataUrl(blob, view.FileReader);
}

function thumbnailAsset(assets, key, read) {
  const cached = assets.get(key);
  if (cached) {
    assets.delete(key);
    assets.set(key, cached);
    return cached.promise;
  }
  const entry = { bytes: 0 };
  entry.promise = Promise.resolve().then(read).then((value) => {
    if (assets.get(key) !== entry) return value;
    // Count UTF-16 storage conservatively even when the engine compresses ASCII data URLs.
    entry.bytes = value.length * 2;
    const limit = 48 * 1024 * 1024;
    if (entry.bytes > limit) {
      assets.delete(key);
      return value;
    }
    let bytes = 0;
    for (const item of assets.values()) bytes += item.bytes;
    for (const [oldKey, item] of assets) {
      if (bytes <= limit) break;
      bytes -= item.bytes;
      assets.delete(oldKey);
    }
    return value;
  }, (error) => {
    if (assets.get(key) === entry) assets.delete(key);
    throw error;
  });
  assets.set(key, entry);
  if (assets.size > 128) assets.delete(assets.keys().next().value);
  return entry.promise;
}

async function paintThumbnailSvg(art, fonts, assets, context, current, signal) {
  const doc = art.ownerDocument, view = doc.defaultView;
  const hrefs = new Map();
  for (const image of art.querySelectorAll("image[href], feImage[href]")) {
    const href = image.getAttribute("href");
    if (!href || href.startsWith("#") || href.startsWith("data:") || hrefs.has(href)) continue;
    const url = normalizeAssetUrl(href, doc);
    if (!url) return false;
    hrefs.set(href, url);
  }
  try {
    const embedded = new Map(await Promise.all([...hrefs].map(async ([href, url]) => {
      return [href, await thumbnailAsset(assets, url, () => readRasterDataUrl(view, url))];
    })));
    if (!current()) return false;
    const usedFonts = new Set([...art.querySelectorAll("[font-family]")].flatMap(node =>
      node.getAttribute("font-family").split(",").map(family => family.trim())));
    const faces = await Promise.all(fonts
      .filter(([family]) => usedFonts.has(family))
      .map(async ([family, { href, data, type }]) => {
        const key = "font:" + href;
        const dataUrl = await thumbnailAsset(assets, key, async () => {
          let bytes = data;
          if (!bytes) {
            const url = normalizeAssetUrl(href, doc);
            if (!url) throw new Error("Invalid preview font");
            const response = await view.fetch(url, { credentials: "same-origin", redirect: "error" });
            if (!response.ok) throw new Error("Could not read preview font");
            bytes = await response.arrayBuffer();
          }
          return imageDataUrl(new view.Blob([bytes], { type }), view.FileReader);
        });
        return `@font-face { font-family: ${JSON.stringify(family)}; src: url(${JSON.stringify(dataUrl)}); }`;
      }));
    if (!current()) return false;
    art.setAttribute("width", context.canvas.width);
    art.setAttribute("height", context.canvas.height);
    if (faces.length) {
      const style = doc.createElementNS(art.namespaceURI, "style");
      style.textContent = faces.join("\n");
      art.prepend(style);
    }
    for (const image of art.querySelectorAll("image[href], feImage[href]")) {
      const value = embedded.get(image.getAttribute("href"));
      if (value) image.setAttribute("href", value);
    }
    const svg = new view.XMLSerializer().serializeToString(art);
    const url = view.URL.createObjectURL(new view.Blob([svg], { type: "image/svg+xml" }));
    const image = doc.createElement("img");
    const cancelDecode = () => image.removeAttribute("src");
    signal?.addEventListener("abort", cancelDecode, { once: true });
    try {
      image.src = url;
      await image.decode();
      if (!current()) return false;
      context.drawImage(image, 0, 0);
      return true;
    } finally {
      signal?.removeEventListener("abort", cancelDecode);
      view.URL.revokeObjectURL(url);
    }
  } catch {
    // Keep the original preview if any asset cannot be embedded or drawn.
    return false;
  }
}

export async function createPreviewThumbnail(art, assets, current, signal, width = 768) {
  const doc = art.ownerDocument, view = doc?.defaultView;
  if (!view?.XMLSerializer || art.querySelector("foreignObject")) return;
  if (art.isConnected && clipPixelRefresh.has(art)) {
    // The first clip frame is queued before renderPreview hands off the SVG.
    await new Promise((resolve) => view.requestAnimationFrame(resolve));
  }
  if (!current()) return;
  const canvas = doc.createElement("canvas");
  canvas.width = width;
  canvas.height = Math.ceil(width * 5 / 8);
  const context = canvas.getContext("2d");
  if (!context) return;
  const staticArt = thumbnailClipsByArt.get(art)?.(canvas.width, canvas.height) ?? art.cloneNode(true);
  const guide = staticArt.querySelector(":scope > [data-fairy-safe-area-guide]");
  guide?.remove();
  const fonts = [...thumbnailFontsByArt.get(art) ?? []];
  if (!await paintThumbnailSvg(staticArt, fonts, assets, context, current, signal) || !current()) return;
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", art.getAttribute("aria-label"));
  if (!guide) return canvas;
  const overlay = doc.createElementNS(art.namespaceURI, "svg");
  overlay.setAttribute("class", "matrix-safe-area");
  overlay.setAttribute("viewBox", art.getAttribute("viewBox"));
  overlay.setAttribute("aria-hidden", "true");
  overlay.append(guide);
  const thumbnail = doc.createDocumentFragment();
  thumbnail.append(canvas, overlay);
  return thumbnail;
}

async function canPaintEmbeddedHtml(doc) {
  try {
    const image = doc.createElement("img");
    image.src = previewSvgUrl('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"><foreignObject width="1" height="1">' +
      '<div xmlns="http://www.w3.org/1999/xhtml" style="width:1px;height:1px;background:#fff"/></foreignObject></svg>');
    await image.decode();
    const canvas = doc.createElement("canvas");
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(image, 0, 0);
    return ctx.getImageData(0, 0, 1, 1).data[3] === 255;
  } catch {
    return false;
  }
}

async function tileTexture(doc, image, bounds, flip, smooth = true) {
  if (!bounds && !flip) {
    if (image.src.startsWith("data:")) return image.src;
    try {
      const response = await fetch(image.src);
      const blob = response.ok && await response.blob();
      if (/^image\/(?:png|jpeg|webp|gif|bmp|avif)$/i.test(blob?.type)) return await imageDataUrl(blob, doc.defaultView?.FileReader);
    } catch {
      // The already-decoded image is also available as a texture.
    }
  }
  const iw = image.naturalWidth, ih = image.naturalHeight;
  const [x, y, w, h] = bounds ?? [0, 0, iw, ih];
  const canvas = doc.createElement("canvas");
  canvas.width = Math.ceil(w);
  canvas.height = Math.ceil(h);
  // shortcut: Keep unusually large cropped textures on the SVG path until they can be encoded in strips.
  if (canvas.width * canvas.height > 8_388_608) return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.imageSmoothingEnabled = smooth;
  const horizontal = flip & 1, vertical = flip & 2;
  ctx.translate(horizontal ? canvas.width : 0, vertical ? canvas.height : 0);
  ctx.scale(horizontal ? -1 : 1, vertical ? -1 : 1);
  ctx.drawImage(image, horizontal ? iw - x - w : x, vertical ? ih - y - h : y, w, h, 0, 0, canvas.width, canvas.height);
  const data = canvas.toDataURL();
  return data === "data:," ? null : data;
}

function applyTextColor(style, value) {
  if (colorChannels(value)) {
    style.color = value;
    delete style.gradient;
    return;
  }
  const gradient = textGradient(value);
  if (gradient) style.gradient = gradient;
}

const textEntities = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0" };

function decodeTextEntities(value) {
  return value.replace(/&(#x[\da-f]{1,6}|#\d{1,7}|amp|lt|gt|quot|apos|nbsp);/gi, (entity, code) => {
    const name = code.toLowerCase();
    if (Object.hasOwn(textEntities, name)) return textEntities[name];
    const point = name.startsWith("#x") ? parseInt(name.slice(2), 16) : Number(name.slice(1));
    return point > 0 && point <= 0x10ffff && (point < 0xd800 || point > 0xdfff) ? String.fromCodePoint(point) : entity;
  });
}

const htmlTextFormats = new Set(["b", "strong", "i", "em", "u", "strike", "sub", "sup", "font", "a", "br", "img", "p"]);
const htmlTextBlocks = new Set(["ui", "div", "li"]);
const htmlHiddenBlocks = new Set(["head", "style", "script", "form"]);

function styledRuns(text, ubb, html, inlineImages = false) {
  const tokens = /\\([\[\\])|\[img(?:=[^\]]*)?\]([\s\S]*?)\[\/img\]|\[(\/?)(b|i|u|strike|sub|sup|color|size|url|font|align|br)(?:\s*=\s*([^\]\r\n]*))?\s*\]|(<!--[\s\S]*?-->|<![a-z][^>]*>)|<(\/?)([a-z][\w:-]*)(?=[\s/>])((?:"[^"]*"|'[^']*'|[^"'<>])*)>/gi;
  const runs = [];
  const active = [{ tag: "", style: {} }];
  const addImage = (src, width, height) => {
    if (inlineImages) runs.push({ text: "", style: active.at(-1).style, image: { src, width, height } });
    else emit("\0");
  };
  const emit = (value, skipNewline = false) => {
    if (!value) return;
    if (html) value = decodeTextEntities(value);
    if (skipNewline && value.startsWith("\n")) value = value.slice(1);
    if (!value) return;
    const style = active.at(-1).style;
    const last = runs.at(-1);
    if (!last?.image && last?.style === style) last.text += value;
    else runs.push({ text: value, style });
  };
  let cursor = 0;
  let skipNewline = false;
  let hiddenDepth = 0;
  let trimWhitespace = false;
  const atLineStart = () => !runs.length || !runs.at(-1).image && runs.at(-1).text.endsWith("\n");
  function emitSegment(end) {
    if (hiddenDepth) return;
    const segment = text.slice(cursor, end);
    emit(trimWhitespace ? segment.replace(/^\p{White_Space}+|\p{White_Space}+$/gu, "") : segment, skipNewline);
  }
  for (const token of text.matchAll(tokens)) {
    emitSegment(token.index);
    skipNewline = false;
    cursor = token.index + token[0].length;
    const [, escape, ubbImage, ubbClose, ubbTag, ubbValue, declaration, htmlClose, htmlTag, htmlAttrs] = token;
    const htmlName = htmlTag?.toLowerCase();
    if (html && htmlHiddenBlocks.has(htmlName)) {
      if (htmlClose) hiddenDepth = Math.max(0, hiddenDepth - 1);
      else if (!htmlAttrs.trimEnd().endsWith("/")) hiddenDepth++;
      continue;
    }
    if (hiddenDepth || html && declaration) continue;
    if (ubb && escape) {
      emit(escape);
      continue;
    }
    if (ubbImage !== undefined) {
      if (ubb) addImage(html ? decodeTextEntities(ubbImage.trim()) : ubbImage.trim());
      else emit(token[0]);
      continue;
    }
    if (ubbTag && !ubb || (htmlTag || declaration) && !html || escape) {
      emit(token[0]);
      continue;
    }
    const raw = htmlName ?? ubbTag.toLowerCase();
    if (htmlTag) {
      if (raw === "html" || raw === "body") trimWhitespace = true;
      if (htmlTextBlocks.has(raw)) {
        if (htmlClose || htmlAttrs.trimEnd().endsWith("/")) {
          emit("\n");
          skipNewline = true;
        } else if (!atLineStart()) emit("\n");
      }
      if (!htmlTextFormats.has(raw)) continue;
    }
    const tag = raw === "strong" ? "b" : raw === "em" ? "i" : raw === "a" ? "url" : raw === "p" ? "align" : raw;
    if (tag === "align" && htmlTag && htmlAttrs.trimEnd().endsWith("/")) continue;
    if (tag === "br") {
      emit("\n");
      continue;
    }
    if (tag === "img") {
      if (!htmlClose) {
        const image = {};
        for (const field of htmlAttrs.matchAll(/\s(src|width|height)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
          image[field[1].toLowerCase()] = decodeTextEntities(field[2] ?? field[3] ?? field[4]);
        }
        addImage(image.src, image.width, image.height);
      }
      continue;
    }
    if (ubbClose || htmlClose) {
      if (tag === "align") {
        emit("\n");
        skipNewline = true;
      }
      const i = active.findLastIndex((frame) => frame.tag === tag);
      if (i > 0) active.length = i;
      continue;
    }
    const style = { ...active.at(-1).style };
    if (tag === "align") {
      const align = htmlTag && /\salign\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s/>]+))/i.exec(htmlAttrs);
      const value = ubbTag ? ubbValue : align?.[1] ?? align?.[2] ?? align?.[3];
      if (value === "center" || value === "right") style.align = value;
    }
    if (tag === "b") style.bold = true;
    if (tag === "i") style.italic = true;
    if (tag === "u") style.underline = true;
    if (tag === "strike") style.strike = true;
    if (tag === "sub" || tag === "sup") style.script = tag;
    if (tag === "color") applyTextColor(style, ubbValue);
    if (tag === "size") style.size = fairyFontSize(ubbValue, style.size);
    if (tag === "font" && ubbTag && ubbValue) style.font = ubbValue.trim().replace(/^("|')(.*)\1$/, "$2");
    if (tag === "font" && htmlTag) {
      for (const attribute of htmlAttrs.matchAll(/\s(color|size|face)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s/>]+))/gi)) {
        const name = attribute[1].toLowerCase();
        const value = attribute[2] ?? attribute[3] ?? attribute[4];
        if (name === "color") applyTextColor(style, value);
        if (name === "size") style.size = fairyFontSize(value, style.size);
        if (name === "face" && value) style.font = value;
      }
    }
    active.push({ tag, style });
    if (tag === "align" && !atLineStart()) emit("\n");
  }
  emitSegment(text.length);
  return runs;
}

function safeRect(area, [width, height]) {
  if (!area) return null;
  const [x, y, w, h] = numbers(Array.isArray(area) ? area : [area.x, area.y, area.width ?? area.w, area.height ?? area.h], [0, 0, width, height]);
  if (width <= 0 || height <= 0 || w <= 0 || h <= 0) return null;
  const left = clamp(x / width, 0, 1);
  const top = clamp(y / height, 0, 1);
  const right = clamp((x + w) / width, 0, 1);
  const bottom = clamp((y + h) / height, 0, 1);
  return right > left && bottom > top ? [left, top, right - left, bottom - top] : null;
}

function safeMode(attrs) {
  try {
    if (!attrs.customData?.trim()) return { mode: 1, children: false };
    const data = JSON.parse(attrs.customData);
    const value = data?.safeArea;
    return {
      mode: { apply: 1, onlyX: 2, onlyY: 3, none: 0 }[value] ?? numeric(value),
      children: data?.applyToChildren === true || data?.applyToChildren === "true"
    };
  } catch {
    return { mode: 0, children: false };
  }
}

function graphInteger(value, fallback) {
  const part = String(value ?? "").trim();
  if (!/^[+-]?\d+$/.test(part)) return fallback;
  const number = Number(part);
  return number >= -2147483648 && number <= 2147483647 ? number : fallback;
}

export function graphCornerRadii(value) {
  const parts = csv(value);
  return Array.from({ length: 4 }, (_, index) => Math.max(0, graphInteger(parts[parts.length === 1 ? 0 : index], 0)));
}

const graphPath = (points) => "M" + points.map((point) => point.join(" ")).join("L") + "Z";
const graphQuad = (x, y, width, height) => `M${x} ${y}h${width}v${height}h${-width}Z`;

function graphFan(create, center, outer, inner, fill, border, overlaps) {
  if (!inner) return create("path", { d: graphPath(outer), fill });
  const shape = create("g");
  if (overlaps) {
    for (let index = 0; index < outer.length; index++) {
      const next = (index + 1) % outer.length;
      shape.append(create("path", { d: graphPath([center, inner[index], inner[next]]), fill }),
        create("path", { d: graphPath([inner[index], outer[index], inner[next]]), fill: border }),
        create("path", { d: graphPath([inner[next], outer[index], outer[next]]), fill: border }));
    }
  } else {
    const inset = graphPath(inner);
    shape.append(create("path", { d: inset, fill }),
      create("path", { d: graphPath(outer) + inset, fill: border, "fill-rule": "evenodd" }));
  }
  return shape;
}

function graphRectangle(create, a, width, height, line, fill, border) {
  const half = Math.min(width, height) / 2;
  if (!a.corner) {
    if (!line) return create("rect", { width, height, fill });
    const shape = create("g");
    const insideWidth = width - 2 * line, insideHeight = height - 2 * line;
    for (const quad of [[0, 0, line, height], [width - line, 0, line, height],
      [line, 0, insideWidth, line], [line, height - line, insideWidth, line]]) {
      shape.append(create("path", { d: graphQuad(...quad), fill: border }));
    }
    if (insideWidth > 0 && insideHeight > 0) shape.append(create("rect", { x: line, y: line, width: insideWidth, height: insideHeight, fill }));
    return shape;
  }
  const radii = graphCornerRadii(a.corner).map((radius) => Math.min(half, radius));
  const [topLeft, topRight, bottomLeft, bottomRight] = radii;
  const outer = [], inner = [];
  for (const [turn, x, y, radius] of [[0, width, height, bottomRight], [1, 0, height, bottomLeft],
    [2, 0, 0, topLeft], [3, width, 0, topRight]]) {
    if (!radius) {
      outer.push([x, y]);
      inner.push([x ? x - line : line, y ? y - line : line]);
      continue;
    }
    const f32 = Math.fround;
    const ox = x ? f32(x - 2 * radius) : 0, oy = y ? f32(y - 2 * radius) : 0;
    // shortcut: Cap tessellation for unusually large shapes, where the extra segments are subpixel.
    const steps = Math.min(4096, Math.max(1, Math.ceil(f32(f32(Math.PI) * radius) / 8)) + 1);
    const quarter = f32(Math.PI / 2), start = f32(turn * quarter), increment = f32(quarter / steps);
    const coord = (offset, direction, distance) => f32(f32(offset + f32(direction * distance)) + radius);
    let angle = start;
    for (let step = 0; step < steps; step++) {
      if (step === steps - 1) angle = f32(start + quarter);
      const dx = f32(Math.cos(angle)), dy = f32(Math.sin(angle));
      outer.push([coord(ox, dx, radius), coord(oy, dy, radius)]);
      if (line) inner.push([coord(ox, dx, radius - line), coord(oy, dy, radius - line)]);
      angle = f32(angle + increment);
    }
  }
  return graphFan(create, [width / 2, height / 2], outer, line ? inner : null, fill, border,
    line > half || radii.some((radius) => radius > 0 && radius < line));
}

function graphRegularPolygon(create, a, width, height, line, fill, border) {
  const { radius, outer, inner, overlaps } = regularPolygonGeometry(a, width, height, line);
  return graphFan(create, [radius, radius], outer, line ? inner : null, fill, border, overlaps);
}

function graphEllipseMesh(create, rx, ry, line, fill, border) {
  const f32 = Math.fround;
  rx = f32(rx);
  ry = f32(ry);
  const sides = clamp(Math.ceil(f32(f32(Math.PI) * f32(rx + ry)) / 4), 40, 800);
  const step = f32(f32(2 * Math.PI) / sides);
  const innerX = f32(rx - line), innerY = f32(ry - line);
  const outer = [], inner = line ? [] : null;
  let angle = 0;
  for (let index = 0; index < sides; index++) {
    const x = f32(Math.cos(angle)), y = f32(Math.sin(angle));
    outer.push([f32(rx + f32(x * rx)), f32(ry + f32(y * ry))]);
    inner?.push([f32(rx + f32(x * innerX)), f32(ry + f32(y * innerY))]);
    angle = f32(angle + step);
  }
  return graphFan(create, [rx, ry], outer, inner, fill, border, innerX < 0 || innerY < 0);
}

function graphicShape(create, a, width, height, lineWidth, linear, polygon, plane, opacity = 1) {
  if (!a.type || a.type === "empty") return null;
  function color(value, fallback) {
    if (!plane) return paint(value, `rgba(${fallback.join(",")},${vertexOpacity(255, opacity)})`, opacity,
      linear && toLinearVertexColor);
    if (value === "none") return "none";
    if (plane === "alpha") {
      const alpha = colorChannels(value, opacity)?.[3] ?? vertexOpacity(255, opacity);
      return alpha ? `rgba(255,255,255,${alpha})` : "none";
    }
    return straightVertexPaint(value, fallback, linear, flag(a.grayed));
  }
  const elliptical = a.type === "ellipse" || a.type === "eclipse";
  const plainRectangle = !elliptical && !["polygon", "regular_polygon"].includes(a.type) && !a.corner;
  // RectMesh omits the zero-alpha fill before the node's effective opacity is applied.
  const absentFill = plane && plainRectangle && colorChannels(a.fillColor)?.[3] === 0;
  const attrs = {
    fill: absentFill ? "none" : color(a.fillColor, [255, 255, 255]),
    stroke: color(a.lineColor, [0, 0, 0]),
  };
  if (elliptical) {
    if (!(width > 0 && height > 0)) return null;
    return graphEllipseMesh(create, width / 2, height / 2, lineWidth, attrs.fill, attrs.stroke);
  }
  if (polygon) {
    const { fill, mergeFill, outline } = polygon;
    const shape = create("g");
    const paths = fill.map(graphPath);
    for (const d of mergeFill ? [paths.join("")] : paths) shape.append(create("path", { d, fill: attrs.fill }));
    for (const fragment of outline) {
      shape.append(create("path", { d: graphPath(fragment), fill: attrs.stroke }));
    }
    return shape;
  }
  const draw = a.type === "regular_polygon" ? graphRegularPolygon : graphRectangle;
  return draw(create, a, width, height, lineWidth, attrs.fill, attrs.stroke);
}

function graphPaintFragments(artwork) {
  return [...(artwork.childElementCount ? artwork.children : [artwork])].filter((node) => node.getAttribute("fill") !== "none");
}

function comboBoxSelection(definition, instance, values, selection, parentController, parentChoices, testDefaults) {
  const authoredRows = nodesOf(instance, "item");
  const rows = (authoredRows.length ? authoredRows : nodesOf(definition, "item")).map(attrsOf);
  const initial = values.title == null ? (rows.length ? 0 : -1) : rows.findIndex((row) => row.title === values.title);
  const controller = values.selectionController;
  const pages = parentChoices?.get(controller);
  const controllerPage = parentController?.get(controller);
  const fromController = pages?.findIndex((page) => page.id === controllerPage) ?? -1;
  const hasSelection = Number.isInteger(selection?.index) && selection.controllerPage === controllerPage;
  const index = hasSelection ? selection.index : fromController >= 0 ? fromController : initial;
  const assigned = hasSelection || index !== initial || selection?.assigned === true;
  if (assigned) {
    values.title = rows[index]?.title ?? "";
    if (rows.some((row) => row.icon != null)) values.icon = rows[index]?.icon ?? "";
  } else {
    if (testDefaults && rows.length && values.icon == null) {
      // The Editor's Test View defaults the icon only when it also defaults the title.
      values.icon = values.title == null ? rows[0].icon ?? "" : "";
    }
    if (values.title == null) values.title = rows[index]?.title;
  }
  return { rows, index, controller, pages, controllerPage, assigned };
}

export function roundToEven(value) {
  const nearest = Math.round(value);
  return value === nearest - .5 && nearest % 2 ? nearest - 1 : nearest;
}

function rangeControl(type, values, instance, selection) {
  const declared = nodeOf(instance, type);
  const readRangeValue = (value) => {
    const number = Number(value);
    return Number.isFinite(number) ? clamp(number, -2147483648, 2147483647) : 0;
  };
  const min = readRangeValue(attrsOf(declared).min);
  const max = declared ? readRangeValue(attrsOf(declared).max) : 100;
  const authored = declared ? readRangeValue(attrsOf(declared).value) : 50;
  const value = type === "Slider" && Number.isFinite(selection) ? selection : authored;
  const fraction = (value - min) / (max - min);
  const percent = Math.fround(Number.isNaN(fraction) ? 0 : clamp(fraction, 0, 1));
  const titleType = String(values.titleType ?? "percent").toLowerCase();
  const title = ["valueandmax", "1"].includes(titleType) ? roundToEven(value) + "/" + roundToEven(max)
    : ["value", "2"].includes(titleType) ? String(roundToEven(value))
      : ["max", "3"].includes(titleType) ? String(roundToEven(max)) : Math.floor(Math.fround(percent * 100)) + "%";
  return { type, min, max, value, percent, title, reverse: flag(values.reverse),
    wholeNumbers: flag(values.wholeNumbers), changeOnClick: !no(values.changeOnClick) };
}

function extensionProps(root, instance, selected, parentController, props, parentChoices, testDefaults) {
  const type = attrsOf(root).extention ?? attrsOf(root).extension;
  const definition = nodeOf(root, type);
  const actual = nodeOf(instance, type);
  const item = instance?.tag === "item" ? attrsOf(instance) : {};
  const values = { ...attrsOf(definition), ...item, ...attrsOf(actual) };
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value !== undefined) values[key] = value;
  }
  if (type === "Button") {
    for (const field of ["mode", "downEffect", "downEffectValue"]) values[field] = attrsOf(definition)[field];
  }
  const checked = type === "Button" && values.mode !== undefined && values.mode !== "Common" &&
    (selected ?? (values.controller && values.page != null
    ? parentController?.get(values.controller) === values.page
    : flag(values.checked ?? values.selected)));
  const combo = type === "ComboBox" ? comboBoxSelection(definition, actual, values, selected, parentController, parentChoices, testDefaults) : undefined;
  const content = new Map();
  if (["Button", "Label", "ComboBox"].includes(type)) {
    const title = checked ? values.selectedTitle ?? values.title : values.title;
    const icon = checked ? values.selectedIcon ?? values.icon : values.icon;
    const inputFields = type === "Label" ? attrsOf(actual) : {};
    const labelInput = {
      ...(inputFields.restrict !== undefined && { restrict: inputFields.restrict }),
      ...(numeric(inputFields.maxLength) !== 0 && { maxLength: inputFields.maxLength }),
      ...(numeric(inputFields.keyboardType) !== 0 && { keyboardType: inputFields.keyboardType }),
      ...(flag(inputFields.password) && { password: "true" }),
      ...(type !== "ComboBox" && props?.labelInput),
    };
    const hasLabelInput = Object.keys(labelInput).length > 0;
    if (title != null || values.titleColor || values.titleStrokeColor || values.titleFontSize != null || values.prompt != null || hasLabelInput) {
      content.set("title", { text: title, color: values.titleColor, strokeColor: values.titleStrokeColor,
        fontSize: values.titleFontSize, prompt: values.prompt, ...(hasLabelInput && { labelInput }),
        ...(!(checked && values.selectedTitle != null) && values.textFrame !== undefined && { textFrame: values.textFrame }) });
    }
    if (icon != null) content.set("icon", { icon });
  }
  return { type, values, checked, content, combo };
}

function instancePropertyWrites(root, instance, published) {
  const authored = nodesOf(instance, "property");
  if (!authored.length) return [];
  const declarations = nodesOf(root, "customProperty");
  if (published) declarations.push(...nodesOf(root, "controller").flatMap((node) => nodesOf(node, "customProperty")));
  return authored.flatMap(({ attrs: { target, propertyId, value } }) => {
    const field = propertyId === "0" ? "text" : propertyId === "1" ? "icon" : undefined;
    if (!target || !field || value === undefined && !published ||
        !declarations.some(({ attrs }) => attrs.target === target && attrs.propertyId === propertyId)) return [];
    return [{ target, field, value: value ?? "" }];
  });
}

function extensionPropertyWrites(root, instance, inspected, props, published = false) {
  if (!["Label", "Button"].includes(inspected.type)) return [];
  const source = attrsOf(instance?.tag === "item" ? instance : nodeOf(instance, inspected.type));
  const fontSize = published && props?.titleFontSize === undefined && source.titleFontSize !== undefined;
  if ([source.title, source.icon, source.selectedTitle, source.selectedIcon].every((value) => value === undefined) && !fontSize) return [];
  const entries = nodesOf(nodeOf(root, "displayList"));
  const controllers = new Set(nodesOf(root, "controller").map(({ attrs }) => attrs.name));
  const fields = [["title", "text", "gearText", "selectedTitle", "text"], ["icon", "icon", "gearIcon", "selectedIcon", "url"]];
  const writes = fields.flatMap(([target, field, gear, selectedField, attribute]) => {
    const selected = inspected.type === "Button" && inspected.values.mode !== "Common" ? source[selectedField] : undefined;
    if (source[target] === undefined && selected === undefined || props?.[target] !== undefined) return [];
    const node = entries.find(({ attrs }) => attrs.name === target);
    const controller = attrsOf(nodeOf(node, gear)).controller;
    if (!controllers.has(controller)) return [];
    const fallback = inspected.content.get(target);
    if (fallback) delete fallback[field];
    return [{ target, field, value: source[target] ?? attrsOf(node)[attribute] ?? "", selected, controller }];
  });
  if (fontSize) {
    const fallback = inspected.content.get("title");
    if (fallback) delete fallback.fontSize;
    // Setup_AfterAdd applies a nonzero title size once without updating GearFontSize's page records.
    if (numeric(source.titleFontSize) !== 0) writes.push({ target: "title", field: "fontSize", value: source.titleFontSize });
  }
  return writes;
}

function routeInstanceProperties(content, entries, phases) {
  for (const [index, { properties, state }] of phases.entries()) {
    for (const { target, field, value, page, live, changed } of properties ?? []) {
      const dot = target.indexOf(".");
      const name = dot < 0 ? target : target.slice(0, dot);
      if (!name) continue;
      const child = entries.find(({ attrs }) => attrs.name === name) ??
        (dot < 0 ? entries.find(({ attrs }) => attrs.id === name) : undefined);
      if (!child) continue;
      const fields = content.get(child.key) ?? {};
      if (dot < 0 && field === "fontSize" && child.tag !== "component") {
        ((fields.propertyValues ??= {}).fontSize ??= []).push({ value, phase: index });
      } else if (dot < 0 && field !== "fontSize") {
        const gear = field === "text" ? "gearText" : "gearIcon";
        const controller = attrsOf(nodeOf(child, gear)).controller;
        if (controller && state?.has(controller)) {
          const values = ((fields.propertyValues ??= {})[gear] ??= []);
          values.push({ page: live ? page : state.get(controller), value,
            ...(live ? { live, changed } : { phase: index }) });
        } else {
          fields[field] = value;
          if (field === "text") fields.textFrame = undefined;
        }
      } else {
        // A parent's actions can change another page before its own property write arrives.
        const descendants = fields.descendants ??= phases.map(({ nestedSteps }) => ({ steps: nestedSteps?.get(child.attrs.id) }));
        (descendants[index].properties ??= []).push({ target: dot < 0 ? "title" : target.slice(dot + 1), field, value });
      }
      content.set(child.key, fields);
    }
  }
}

function objectProperties(content, node) {
  const defaults = content.get(node.attrs.id) ?? content.get(node.attrs.name);
  const overrides = content.get(node.key);
  return overrides ? { ...defaults, ...overrides } : defaults;
}

export function radioDepthOrder(entries, context, previous, observed, initialize) {
  const groups = new Map();
  const buttons = new Map();
  const authored = entries.map((entry, index) => {
    const { node, child, componentProps } = entry;
    if (node.tag === "component" && child) {
      const { type, values } = extensionProps(child.root, node, undefined, undefined, componentProps);
      if (type === "Button" && context.autoRadioDepth.has(values.controller)) {
        if (!groups.has(values.controller)) groups.set(values.controller, []);
        groups.get(values.controller).push(index);
        buttons.set(node.key, { controller: values.controller, page: values.page ?? null, mode: values.mode });
      }
    }
    return node.key;
  });
  if (![...groups.values()].some((slots) => slots.length > 1)) return;
  const signature = JSON.stringify([entries.map(({ node }) => [node.key, attrsOf(node).id]), [...buttons]]);
  const remembered = observed === undefined && previous?.signature === signature;
  if (remembered && !context.layoutSteps.length) return previous;
  let keys = remembered ? previous.keys.slice() : authored.slice();
  if (observed !== undefined) {
    const current = new Set(authored);
    if (Array.isArray(observed) && observed.length === current.size && new Set(observed).size === current.size &&
        observed.every((key) => current.has(key))) keys = observed;
  } else {
    const startup = remembered ? undefined : initialize();
    const before = startup?.pages ?? context.layoutBefore;
    const steps = startup ? [...startup.steps, ...context.layoutSteps.slice(context.initialLayoutSteps)] : context.layoutSteps;
    const checked = new Set();
    const selectable = ({ mode }) => mode === "Check" || mode === "Radio";
    for (const [key, button] of buttons) {
      if (selectable(button) && (before.get(button.controller) ?? null) === button.page) checked.add(key);
    }
    for (const [name, page, clicked] of steps) {
      const slots = groups.get(name);
      if (!slots || slots.length < 2) continue;
      const last = slots.at(-1);
      const clickedButton = buttons.get(clicked);
      const direct = clickedButton?.controller === name && selectable(clickedButton) &&
        clickedButton.page === (page ?? null) && !checked.has(clicked);
      // A click marks the button selected before its related controller applies the page.
      if (direct) checked.add(clicked);
      function apply(index) {
        const key = keys[index];
        const button = buttons.get(key);
        if (!selectable(button)) return;
        if (button.page !== (page ?? null)) { checked.delete(key); return; }
        if (checked.has(key)) return;
        checked.add(key);
        if (index === last) return;
        // Handle the displaced peer before it moves to a slot the controller already visited.
        apply(last);
        [keys[index], keys[last]] = [keys[last], keys[index]];
      }
      for (const index of slots) apply(index);
      if (direct) {
        const index = keys.indexOf(clicked);
        if (index !== last) [keys[index], keys[last]] = [keys[last], keys[index]];
      }
    }
  }
  return { signature, keys, changed: keys.some((key, index) => key !== authored[index]) };
}

function buttonPages(root) {
  const controller = nodesOf(root, "controller").find((node) => attrsOf(node).name === "button");
  return pairMap(attrsOf(controller).pages);
}

function sizeListItem(item, fixedSize) {
  // The list assigns its fitted axes after the item's own controller relations.
  const requested = fixedSize.some((extent) => extent !== undefined)
    ? limitedSize(item.size.map((extent, axis) => fixedSize[axis] ?? extent), item.restrictSize) : item.size;
  return item.measure?.(item.size, fixedSize) ?? requested;
}

function fitListLine(items, extent, gap, axis, fixedCross, unityPlay) {
  const f = Math.fround;
  const total = items.reduce((sum, item) => f(sum + item.size[axis]), 0);
  let remaining = f(extent - (items.length - 1) * gap);
  let remainingShare = 1;
  return items.map((item, index) => {
    const share = total > 0 ? f(item.size[axis] / total) : 0;
    const ratio = remainingShare > 0 ? share / remainingShare : 0;
    // The Windows Editor rounds the division before multiplying. Unity's Mono SDK keeps that intermediate.
    const requested = total > 0 && remainingShare > 0 ? f((unityPlay ? ratio : f(ratio)) * remaining)
      : f(remaining / (items.length - index));
    const fixedSize = [fixedCross, fixedCross];
    fixedSize[axis] = Math.max(0, roundToEven(requested));
    const size = sizeListItem(item, fixedSize);
    remaining = f(remaining - size[axis]);
    remainingShare = f(remainingShare - share);
    return size;
  });
}

function paginateList(items, width, height, { columns, rows, colGap, lineGap, resize, unityPlay }) {
  const f = Math.fround;
  const layout = [];
  // The Editor fits fractional row heights only when the columns are fixed.
  const rowHeight = resize && rows && (columns || unityPlay) ? f(f(height - (rows - 1) * lineGap) / rows) : undefined;
  const fixedHeight = rowHeight === undefined ? undefined : Math.max(0, unityPlay ? Math.floor(rowHeight) : rowHeight);
  let page = 0, row = 0, y = 0, tallest = 0;
  function nextPage() {
    page++;
    row = 0;
    y = 0;
  }
  function place(item, x, w, h) {
    layout.push({ ...item, x: f(f(page * width) + x), y, width: w, height: h });
    tallest = Math.max(tallest, h);
  }
  if (resize && columns) {
    for (let start = 0; start < items.length; start += columns) {
      const line = items.slice(start, start + columns);
      if (rows ? row >= rows : f(y + sizeListItem(line[0], [undefined, undefined])[1]) > height) nextPage();
      let x = 0;
      for (const [index, [w, h]] of fitListLine(line, width, colGap, 0, fixedHeight, unityPlay).entries()) {
        place(line[index], x, w, h);
        x = unityPlay ? f(x + f(w + colGap)) : f(f(x + w) + colGap);
      }
      y = f(y + Math.ceil(tallest) + lineGap);
      tallest = 0;
      row++;
    }
  } else {
    let x = 0, widest = 0, count = 0;
    for (const item of items) {
      const [w, h] = sizeListItem(item, [undefined, fixedHeight]);
      if (x) x = f(x + colGap);
      if (columns ? count >= columns : f(x + w) > width && tallest !== 0) {
        x = 0;
        y = f(y + f(tallest + lineGap));
        tallest = 0;
        count = 0;
        row++;
        if (rows ? row >= rows : f(y + h) > height && widest !== 0) nextPage();
      }
      place(item, x, w, h);
      x = f(x + Math.ceil(w));
      widest = Math.max(widest, x);
      count++;
    }
  }
  return { layout, width: f((page + 1) * width), height: page ? height : f(y + Math.ceil(tallest)) };
}

function listPositions(sourceItems, a, width, height, unityPlay, scrollExtent) {
  const fold = flag(a.foldInvisibleItems);
  const items = fold ? sourceItems.filter(({ hidden }) => !hidden) : sourceItems;
  const f = Math.fround;
  const [top, bottom, left, right] = numbers(a.margin, [0, 0, 0, 0]);
  const innerW = scrollExtent?.[0] ?? Math.max(0, width - left - right);
  const innerH = scrollExtent?.[1] ?? Math.max(0, height - top - bottom);
  const colGap = numeric(a.colGap ?? a.columnGap);
  const lineGap = numeric(a.lineGap);
  const mode = a.layout ?? "column";
  const count = Math.max(0, Math.trunc(numeric(a[mode === "flow_vt" ? listRowCountAttribute(a) : "lineItemCount"])));
  const rows = Math.max(0, Math.trunc(numeric(a.lineItemCount2)));
  const autoSize = a.autoItemSize ?? a.autoResizeItem;
  const pagination = mode === "pagination" ? paginateList(items, innerW, innerH, {
    columns: count, rows, colGap, lineGap, resize: flag(autoSize), unityPlay,
  }) : undefined;
  const layout = pagination?.layout ?? [];
  let lineLength = 0, cross = 0, run = 0, block = 0;
  const vertical = mode === "flow_vt" || mode === "column";
  const flow = mode === "flow_hz" || mode === "flow_vt";
  const limit = vertical ? innerH : innerW;
  const fitAxis = flag(autoSize) && flow && count > 0 ? (vertical ? 1 : 0) : -1;
  const gap = vertical ? lineGap : colGap;
  const fixedWidth = !no(autoSize) && mode === "column" ? innerW : undefined;
  const fixedHeight = !no(autoSize) && mode === "row" ? innerH : undefined;
  const roundedAdvance = fitAxis < 0 && mode !== "flow_vt";
  let fittedLine;
  let longest = 0;
  const crossGap = vertical ? colGap : lineGap;
  if (!pagination) for (const [index, item] of items.entries()) {
    if (fitAxis >= 0 && index % count === 0) {
      fittedLine = fitListLine(items.slice(index, index + count), limit, gap, fitAxis, undefined, unityPlay);
    }
    const [w, h] = fittedLine ? fittedLine[index % count] : sizeListItem(item, [fixedWidth, fixedHeight]);
    const advance = vertical ? h : w;
    if (!fittedLine && lineLength) lineLength = f(lineLength + gap);
    if (flow && (count ? run >= count : block !== 0 && f(lineLength + advance) > limit)) {
      lineLength = 0;
      cross = f(cross + Math.ceil(block) + crossGap);
      run = 0;
      block = 0;
    }
    const x = left + (vertical ? cross : lineLength);
    const y = top + (vertical ? lineLength : cross);
    layout.push({ ...item, x, y, width: w, height: h });
    run++;
    lineLength = fittedLine && unityPlay ? f(lineLength + f(advance + gap))
      : f(f(lineLength + (roundedAdvance ? Math.ceil(advance) : advance)) + (fittedLine ? gap : 0));
    longest = Math.max(longest, lineLength);
    block = Math.max(block, vertical ? w : h);
  }
  // FairyGUI's fitted flow advances after the final line as well as between lines.
  const fittedFlow = fitAxis >= 0;
  const crossExtent = layout.length ? Math.max(0, f(cross + Math.ceil(block) + (fittedFlow ? crossGap : 0))) : 0;
  const lineExtent = fittedFlow ? limit : flow ? Math.ceil(longest) : Math.max(0, lineLength);
  const usedWidth = pagination?.width ?? (vertical ? crossExtent : lineExtent);
  const usedHeight = pagination?.height ?? (vertical ? lineExtent : crossExtent);
  const spareWidth = Math.max(0, innerW - usedWidth);
  const spareHeight = Math.max(0, innerH - usedHeight);
  const dx = a.align === "right" ? spareWidth : a.align === "center" ? Math.trunc(spareWidth / 2) : 0;
  const dy = a.vAlign === "bottom" ? spareHeight : a.vAlign === "middle" ? Math.trunc(spareHeight / 2) : 0;
  for (const item of layout) {
    item.x += dx + (pagination ? left : 0);
    item.y += dy + (pagination ? top : 0);
  }
  if (a.renderOrder === "descent") layout.reverse();
  if (a.renderOrder === "arch") {
    // FairyGUI resolves the apex against all children, even when some do not take a layout slot.
    const apex = clamp(Math.trunc(numeric(a.apex)), 0, sourceItems.length);
    const beforeApex = fold ? sourceItems.slice(0, apex).filter(({ hidden }) => !hidden).length : apex;
    layout.push(...layout.splice(beforeApex).reverse());
  }
  const contentSize = [usedWidth + left + right, usedHeight + top + bottom];
  return { items: layout, contentSize, alignment: [dx, dy] };
}

export async function renderPreview({ mount, component, loadComponent, catalog, assetUrl, assetUrls, selection, onSelect, onOpen, measureFrom, assetsFrom, options = {} }) {
  const doc = mount.ownerDocument;
  const token = Symbol();
  renderRequests.set(mount, token);
  const current = () => renderRequests.get(mount) === token;
  const playing = typeof options.onInteraction === "function";
  const linear = options.colorSpace === "linear";
  const linearScreen = linear && !options.workingColorSpace;
  const plusLighter = doc.defaultView?.CSS?.supports?.("mix-blend-mode", "plus-lighter");
  const sceneColor = (value, fallback, opacity) => paint(value, fallback, opacity, linear && toLinearColor);
  const observation = options.observation;
  const observedControllers = new Map(observation?.controllers);
  let observedButtons = new Map(observation?.buttons);
  const observedFrames = new Map(observation?.frames);
  const observedMovies = new Map(observation?.movies);
  const observedSkeletons = new Map(observation?.skeletons);
  const observedGears = new Map(observation?.gears);
  const observedPositions = new Map(observation?.positions);
  const observedLayouts = new Map(observation?.layouts);
  const observedSafeLayouts = new Map(observation?.safeLayouts);
  const observedFontSizes = new Map(observation?.fontSizes);
  const observedLoaderSizes = new Map(observation?.loaderSizes);
  const observedOrders = new Map(observation?.orders);
  const observedButtonProperties = new Map(observation?.buttonProperties);
  const controllerSteps = new Map();
  for (const [name, selection, button, scope = "root"] of options.controllerSteps ?? []) {
    if (!controllerSteps.has(scope)) controllerSteps.set(scope, []);
    controllerSteps.get(scope).push([name, selection, button]);
  }
  const pageInputs = options.pages instanceof Map ? options.pages : new Map(Object.entries(options.pages ?? {}));
  const unityScroll = catalog?.engine?.toLowerCase() === "unity";
  const scrollOwner = JSON.stringify([catalog?.workspaceId ?? catalog?.id, component?.path, options.branch, unityScroll]);
  const previousScroll = previewScroll.get(mount);
  const playOwner = JSON.stringify([scrollOwner, component?.revision]);
  const scroll = previousScroll?.owner === scrollOwner ? previousScroll : { owner: scrollOwner, offsets: new Map() };
  if (observation) scroll.offsets = new Map(observation.scroll);
  const localScroll = playing && !observation;
  if (!localScroll || !scroll.playback || scroll.revision !== playOwner || scroll.session !== options.playSession) {
    previousScroll?.playback?.dispose();
    scroll.playback = localScroll ? createScrollPlayback(mount, unityScroll) : null;
    scroll.revision = playOwner;
    scroll.session = options.playSession;
  }
  previewScroll.set(mount, scroll);
  const { offsets, playback: scrollPlayback } = scroll;
  const nextScrollPanes = new Map();
  const nextScrollBars = new Map();
  const observedScrollPanes = playing && observation ? new Map() : null;
  const controllerView = !playing && options.controllerView;
  const textView = controllerView || mount;
  const priorText = previewTextMeshes.get(textView) ?? previewTextMeshes.get(mount);
  const textMeshes = new Map(priorText?.owner === playOwner && priorText.playing === playing &&
    priorText.session === options.playSession ? priorText.meshes : undefined);
  const observedTextAlpha = observation && new Map(observation.textAlpha);
  const drawnTextMeshes = new WeakMap();
  let hasDrawnTextMeshes = false;
  const sourceView = controllerView || (playing && options.playControllerView);
  const editorOwner = sourceView && JSON.stringify([playOwner, nodesOf(component?.root, "controller")]);
  const lastEdit = sourceView && editorControllers.get(sourceView);
  const priorEdit = lastEdit?.owner === editorOwner ? lastEdit : undefined;
  const priorEditScopes = priorEdit && (priorEdit.scopes ?? new Map([["root", priorEdit.state]]));
  const nextEditObservation = controllerView ? new Map() : undefined;
  let nextEdit;
  const sliderDrag = previewSliderDrags.get(mount);
  if (sliderDrag && (!playing || sliderDrag.owner !== playOwner || sliderDrag.session !== options.playSession)) sliderDrag.cancel();
  const previousPlay = previewControllers.get(mount);
  const samePlay = playing && previousPlay?.owner === playOwner && previousPlay.session === options.playSession;
  const previousControllers = samePlay ? previousPlay.states : priorEditScopes;
  const previousMotion = samePlay ? previousPlay.transitions : undefined;
  const previousGears = samePlay ? previousPlay.gears : undefined;
  const priorInputAssignments = samePlay ? previousPlay.inputAssignments : undefined;
  const inputAssignments = new Map(priorInputAssignments);
  const inputEditCheckpoints = samePlay && previousPlay.inputEditCheckpoints || new Map();
  const previouslyAssignedCombos = samePlay ? previousPlay.assignedCombos : undefined;
  const buttonHover = (samePlay && previousPlay.buttonHover) || new Map();
  const buttonPresses = (samePlay && previousPlay.buttonPresses) || new Map();
  if (!samePlay) for (const press of previousPlay?.buttonPresses?.values() ?? []) press.cancel();
  const buttonTargets = new Map();
  const buttonControls = new WeakMap();
  const buttonArtworkPages = new WeakMap();
  const appliedButtonShades = (samePlay && previousPlay.appliedButtonShades) || new Map();
  const treeClick = (samePlay && previousPlay.treeClick) || {};
  const hoverTargets = new Map();
  const hoverControls = new WeakMap();
  if (!playing) previewControllers.delete(mount);
  // A controller can detach a component from the display list while its gear records stay alive.
  const nextControllers = new Map([...previousControllers ?? []].filter(([, value]) =>
    playing && value.state?.size || value.positions || value.responsive || value.groupLook || value.radioDepth ||
    value.buttonProperties || value.loaderSizes?.size || value.loaderLayout));
  const visibleControllers = new Map();
  const nextMotion = new Map();
  const nextGears = new Map();
  let advancePositions, applyObservedPositions;
  const visibleGears = new Map();
  const assignedCombos = new Set();
  const pendingSounds = [];
  const stageSounds = new Map();
  const variantStageSounds = new WeakMap();
  const compiledTransitions = new WeakMap();
  const playNow = () => (doc.defaultView?.performance?.now() ?? Date.now()) / 1000;
  const playTime = Number.isFinite(options.playTime) ? options.playTime : playNow();
  const motionEvents = new Map();
  for (const event of options.motionEvents ?? []) {
    if (!motionEvents.has(event.scope)) motionEvents.set(event.scope, []);
    motionEvents.get(event.scope).push(event);
  }
  const focusTargets = new Map();
  const resetInputs = new Set();
  const releasedLoaders = new Set();
  function releasedLoaderScope(key) {
    for (const scope of releasedLoaders) if (key === scope || key.startsWith(scope + "/")) return true;
    return false;
  }
  const comboPopupKey = "root:combo-popup";
  const openCombo = playing ? options.interactions?.get(comboPopupKey) : undefined;
  let comboPopup;
  let serial = 0;
  const prefix = "fairy-" + ++renderSerial + "-";
  const nextId = () => prefix + ++serial;
  const inertArtwork = doc.defaultView?.CSS?.supports("interactivity", "inert");
  const create = (tag, attrs = {}) => {
    const node = doc.createElementNS(svgNamespace, tag);
    for (const [name, value] of Object.entries(attrs)) {
      if (value != null) node.setAttribute(name, value);
    }
    // Legacy SVG engines let explicit hit descendants override pointer-events on <use>.
    const pointer = attrs["pointer-events"];
    if (!inertArtwork && pointer && pointer !== "none") node.style.pointerEvents = `var(--fairy-clip-pointer, ${pointer})`;
    return node;
  };
  const issueKeys = new Set();
  const diagnostics = [];
  const issue = (code, message, node) => {
    const key = node?.key ?? null;
    const id = [code, message, key].join("|");
    if (issueKeys.has(id) || diagnostics.length >= 200) return;
    diagnostics.push({ code, message, key });
    issueKeys.add(id);
  };
  const branch = options.branch ?? catalog?.resources?.find((resource) => resource.path === component?.path)?.branch;
  const index = indexResources(catalog, branch);
  const componentCache = new Map();
  const displayedMedia = measureFrom && previewMedia.get(measureFrom);
  let media = displayedMedia?.owner === playOwner ? displayedMedia : previewMedia.get(mount);
  if (media?.owner !== playOwner) {
    const reusable = assetsFrom?.ownerDocument === doc && previewMedia.get(assetsFrom);
    const assets = reusable?.owner === playOwner ? reusable.assets
      : { images: new Map(), movies: new Map(), skeletons: new Map(), textures: new WeakMap(), straightMovieTextures: new WeakMap() };
    // A staging canvas can reuse decoded assets while the visible canvas keeps its own playback clocks.
    media = { owner: playOwner, assets, clocks: new Map() };
    previewMedia.set(mount, media);
  }
  const { images: imageCache, movies: movieCache, skeletons: skeletonCache, textures: movieTextures, straightMovieTextures } = media.assets;
  const nextMovieClocks = new Map();
  const movieDraws = [];
  const movieNow = () => doc.defaultView?.performance?.now() ?? Date.now();
  const movieEpoch = () => Number.isFinite(doc.defaultView?.performance?.timeOrigin)
    ? Math.floor(doc.defaultView.performance.timeOrigin + movieNow()) : Date.now();
  const movieElapsed = (at) => options.movieAge?.(at) ?? movieEpoch() - at;
  const urlCache = assetUrls ?? new Map();
  const fontCache = loadedFonts.get(doc) ?? new Map();
  loadedFonts.set(doc, fontCache);
  const textContext = doc.createElement("canvas").getContext("2d");
  const measureBrowserText = browserTextMeasure(doc, textContext);
  const glyphWidths = new Map();
  const fontAdvances = new Map();
  const fontCoverage = new Map();
  const trueTypeGeometry = new Map();
  const bitmapFonts = new Map();
  const externalFonts = new Set();
  let editorDefaultFace;
  let fontAtlasPending;
  const defs = create("defs");
  const glyphTileDefinitions = new Map();
  let gradientImages, bitmapGradientFilters;
  let glyphTileClip;
  const componentHitClips = new WeakMap();
  const paintPadding = new WeakMap();
  let hasClipExemptArtwork = false;
  let hasBlendArtwork = false;
  let blendArtwork, blendInput, blendDefinitions;
  let blendPlacements = new Map();
  let sourceCaptureMasks = new Map();
  let inputCaptureClips = new Map();
  const straightBlendArtwork = new WeakMap();
  const blendCaptures = new WeakMap();
  const filteredCaptures = new WeakMap();
  const directBlurCaptures = new WeakSet();
  const blurPictures = new WeakMap();
  const blurSources = new WeakMap();
  let hasBlurCaptures = false, blurFramePending = false, blurFrameDirty = false;
  const stencilLayers = new WeakMap();
  const rectangularClips = new WeakMap();
  const cfg = catalog?.settings ?? {};
  const unityText = catalog?.engine?.toLowerCase() === "unity";
  const sourceSize = previewSourceSize(component?.root);
  const safeAreaDisabled = options.safeArea === false;
  const viewport = catalogPreviewViewport(sourceSize, catalog, options);
  const { size, safeArea: safeAreaOutline } = viewport;
  const publish = cfg.Publish ?? cfg["Publish.json"] ?? {};
  const densityMask = publishedDensityMask(publish);
  const textureLevel = Math.min(densityMask === 1 ? 2 : 4, Math.ceil(viewport.scale));
  const useDensityTexture = textureLevel > 1 && densityMask !== 0 && index.imageVariants.size > 0;
  const safeArea = safeAreaDisabled ? undefined : safeAreaOutline;
  const safeAreaActive = Boolean(safeArea?.some((axis, index) => Math.abs(axis - (index < 2 ? 0 : 1)) > 1e-6));
  const common = cfg.Common ?? cfg["Common.json"] ?? {};
  const tooltipTemplate = playing && !options.tooltipContent && index.url(common.tipsRes);
  const tooltipTargets = tooltipTemplate?.kind === "component" ? new Map() : null;
  const unityPlay = unityText && playing;
  // Unity reads unspecified fonts from UIConfig, which is outside the FairyGUI project.
  const defaultFont = typeof common.font === "string" ? common.font : "";
  // TestView uses the Editor's one-texel atlas floor for its smallest text.
  const editorFontMetrics = (size) => !unityPlay || Math.trunc(numeric(size, Infinity)) <= 1;
  const metadata = { sourceSize, size, physicalSize: viewport.physicalSize, orientation: viewport.orientation,
    safeAreaPixels: viewport.safeAreaPixels, safeAreaActive, controllers: [], actions: [], transitions: [], elements: [], diagnostics,
    activeTransitions: [], animating: false, committed: false };
  const budget = { entries: previewEntryLimit };
  const colorFilters = new Map();
  const blurAssets = new Map();
  const viewportClips = new Map();
  const reverseStencils = new Map();
  let inputPlaneStyle;
  const art = create("svg", {
    class: "fairy-preview-svg",
    viewBox: "0 0 " + size.join(" "),
    width: size[0],
    height: size[1],
    role: "group",
    "pointer-events": playing ? "none" : undefined,
    "aria-label": t("FairyGUI önizlemesi", "FairyGUI preview")
  });
  const thumbnailFonts = options.staticThumbnail ? new Map() : undefined;
  if (thumbnailFonts) thumbnailFontsByArt.set(art, thumbnailFonts);
  faceAlphaArtwork.set(art, false);
  previewStage.set(art, metadata);
  const responding = () => current() || art.parentNode === mount;
  art.addEventListener?.("error", ({ target }) => {
    if (!responding() || target?.localName !== "image") return;
    const href = target.getAttribute("href");
    for (const [path, url] of urlCache) {
      if (!href || url !== href) continue;
      const before = diagnostics.length;
      issue("image-read", t("Görsel okunamadı: ", "Could not read image: ") + path);
      if (diagnostics.length !== before) options.onDiagnosticsChange?.(diagnostics);
      break;
    }
  }, true);

  function playComponentOptions(root, path, instanceOptions) {
    const scope = instanceOptions.scrollKey ?? "root";
    const released = releasedLoaderScope(scope);
    const livePages = new Map();
    if (playing && scope !== "root" && !released) {
      for (const controller of nodesOf(root, "controller")) {
        const name = attrsOf(controller).name;
        const value = options.interactions?.get(controllerKey(scope, name));
        if (typeof value === "string" || value?.type === "page") livePages.set(name, value);
      }
    }
    const remembered = !released && previousControllers?.get(scope);
    const instanceId = attrsOf(instanceOptions.instance).id ?? instanceOptions.instance?.key;
    const previous = !remembered?.path || remembered.path === path && remembered.instanceId === instanceId ? remembered : undefined;
    return { ...instanceOptions, livePages, previousPages: previous?.state, previousInputs: previous?.inputs,
      previousNested: previous?.nested, previousPositions: previous?.positions, previousResponsive: previous?.responsive,
      previousCaptionLayout: previous?.captionLayout,
      previousGroupLook: previous?.groupLook, previousRadioDepth: previous?.radioDepth,
      previousButtonProperties: previous?.buttonProperties, previousLoaderSizes: previous?.loaderSizes,
      previousLoaderLayout: previous?.loaderLayout, controllerSteps: released ? undefined : controllerSteps.get(scope) };
  }

  function changePage(context, controller, page, edit = {}, previous = context.state.get(controller), source) {
    if (page !== undefined && previous !== page &&
        context.choices.get(controller)?.some((choice) => choice.id === page)) {
      if (controller === "expanded" && context.treeRow?.setExpanded) {
        if (edit.key !== undefined) options.onInteraction({ ...edit, refresh: false });
        context.treeRow.setExpanded(page === context.choices.get(controller)[1]?.id);
        return;
      }
      // A controller action may have changed the page since the last explicit click.
      context.inputs.delete(controller);
      if (context.scrollKey === "root") options.onInteraction({ ...edit, controller, page }, source);
      else if (edit.button !== undefined) options.onInteraction({ ...edit, controller, page, scope: context.scrollKey });
      else if (edit.key === undefined) options.onInteraction({ key: controllerKey(context.scrollKey, controller), value: page }, source);
      else {
        options.onInteraction({ key: controllerKey(context.scrollKey, controller), value: page, refresh: false });
        options.onInteraction(edit);
      }
    } else if (edit.key !== undefined) options.onInteraction(edit);
  }
  art.append(defs);

  function hrefFor(resource, node) {
    if (!resource) return "";
    if (!urlCache.has(resource.path)) {
      let href = "";
      try {
        href = normalizeAssetUrl(assetUrl(resource.path), doc);
      } catch {
        // The renderer can still show the rest of the document.
      }
      urlCache.set(resource.path, href);
    }
    const href = urlCache.get(resource.path);
    if (!href) issue("asset-url", t("Kaynak adresi önizlemeye uygun değil: ", "Resource address cannot be used in the preview: ") + resource.path, node);
    return href;
  }

  function soundResource(url, node) {
    const resource = index.url(url);
    if (resource?.kind === "sound") return resource;
    if (url) issue("sound-resource", t("Ses kaynağı önizlenemiyor: ", "Sound resource cannot be previewed: ") + url, node);
    return null;
  }

  function playSound(sound, volume, node) {
    if (!playing || !options.onSound || !(volume > 0)) return;
    const resource = soundResource(sound, node);
    const url = hrefFor(resource, node);
    if (url) options.onSound({ url, volume, name: resource.name });
  }

  function hasStageSound(entry) {
    if (entry.child) {
      const { showSound, hideSound } = attrsOf(entry.child.root);
      return showSound || hideSound || index.stageSoundPaths.has(entry.child.path);
    }
    if (!index.stageSoundPaths.size || !["list", "tree"].includes(entry.node.tag)) return false;
    return nodesOf(entry.node, "item").some((item) =>
      index.stageSoundPaths.has(index.url(attrsOf(item).url || entry.a.defaultItem)?.path));
  }

  function drawControlVariant(contents, size, lineage, instanceOptions) {
    const capture = options.onSound && index.stageSoundPaths.has(contents.path) ? new Map() : undefined;
    const drawing = drawComponent(contents, size, lineage, { ...instanceOptions, stageSounds: capture });
    return capture ? drawing.then((appearance) => {
      if (appearance) variantStageSounds.set(appearance, capture);
      return appearance;
    }) : drawing;
  }

  function updateControlStageSounds(group, scope, appearance, initial) {
    if (!options.onSound || art.parentNode !== mount || !art.contains(group)) return;
    const runtime = previewControllers.get(mount);
    if (!runtime?.stageSounds || runtime.session !== options.playSession) return;
    const source = variantStageSounds.get(appearance) ?? initial ?? stageSounds;
    if (!runtime.stageSounds.size && !source.size) return;
    const branch = (sounds) => [...sounds].filter(([, sound]) => sound.scope === scope || sound.scope.startsWith(scope + "/"));
    const before = new Map(branch(runtime.stageSounds));
    const after = orderStageSounds(branch(source));
    if (!before.size && !after.size) return;
    for (const key of before.keys()) runtime.stageSounds.delete(key);
    for (const [key, sound] of after) runtime.stageSounds.set(key, sound);
    runtime.stageSounds = orderStageSounds(runtime.stageSounds);
    playStageChanges(before, after);
  }

  function previewInstanceSound(group, key, node, type) {
    const { sound, volume } = attrsOf(nodeOf(node, type));
    const gain = numeric(volume, 100) / 100;
    if (!sound || !(gain > 0)) return;
    group.setAttribute("data-fairy-play-sound", key);
    if (!options.onSound) return;
    const view = doc.defaultView;
    const hasButtonPress = (event) => buttonControls.has(event.target?.closest?.("[data-fairy-play-key]"));
    group.addEventListener("pointerdown", (event) => {
      if (!view || !event.isTrusted || event.button !== 0 || event.isPrimary === false || hasButtonPress(event)) return;
      const click = trackPlayClick(art, event);
      const listeners = new AbortController();
      const capture = { capture: true, signal: listeners.signal };
      view.addEventListener("pointermove", (move) => { if (move.pointerId === event.pointerId) click(move); }, capture);
      for (const type of ["pointerup", "pointercancel", "blur"]) view.addEventListener(type, (up) => {
        if (up.type === "blur" ? up.target !== view : up.pointerId !== event.pointerId) return;
        listeners.abort();
        // FairyGUI dispatches to a surviving press target even across its edge.
        if (up.type === "pointerup" && up.isTrusted && !up.defaultPrevented && !mount.hasPointerCapture?.(up.pointerId) &&
            mount.contains(group) && click(up)) playSound(sound, gain, node);
      }, capture);
    });
    group.addEventListener("click", (event) => {
      if (responding() && !event.defaultPrevented && event.button === 0 && (!event.isTrusted || !event.detail)) playSound(sound, gain, node);
    });
  }

  function readComponent(resource, node) {
    if (!resource || resource.kind !== "component" && fileExtension(resource) !== "xml") return null;
    if (resource.path === component.path) return component;
    if (!componentCache.has(resource.path)) {
      componentCache.set(resource.path, Promise.resolve().then(() => loadComponent(resource.path)).then((contents) => {
        if (contents?.root?.tag !== "component") throw new Error("Invalid component");
        return contents;
      }).catch(() => {
        issue("component-read", t("Bileşen açılamadı: ", "Could not open component: ") + resource.path, node);
        return null;
      }));
    }
    return componentCache.get(resource.path);
  }

  function imageRecord(href) {
    if (!imageCache.has(href)) {
      imageCache.set(href, { tiles: new Map() });
    }
    return imageCache.get(href);
  }

  async function decodeImage(href) {
    const entry = imageRecord(href);
    try {
      if (!entry.ready) {
        entry.image = doc.createElement("img");
        entry.image.src = href;
        entry.ready = entry.image.decode();
      }
      await entry.ready;
      return entry;
    } catch (error) {
      if (imageCache.get(href) === entry) imageCache.delete(href);
      throw error;
    }
  }

  async function imageSize(resource, node, { pixels = false } = {}) {
    const href = hrefFor(resource, node);
    if (!href) return [0, 0];
    const vectorSize = fileExtension(resource) === "svg" ? svgRasterSize(resource.attrs) : null;
    if (!pixels && vectorSize && withinImagePreviewLimit(...vectorSize)) return vectorSize;
    const intrinsic = !vectorSize && catalogPixelSize(resource);
    // Geometry can use the immutable PNG dimensions while SVG loads its visible artwork.
    if (intrinsic && !pixels) return intrinsic;
    try {
      const { image } = await decodeImage(href);
      const intrinsicSize = [image.naturalWidth, image.naturalHeight];
      const rasterSize = vectorSize?.map((value, axis) => value ?? intrinsicSize[axis]);
      return rasterSize && withinImagePreviewLimit(...rasterSize) ? rasterSize : intrinsicSize;
    } catch {
      issue("image-read", t("Görsel okunamadı: ", "Could not read image: ") + resource.path, node);
      return [0, 0];
    }
  }

  async function pictureTexture(resource, natural, node) {
    // The branch-resolved image owns the layout size. Device density can replace its texture.
    if (useDensityTexture && resource.kind === "image") {
      const variants = index.imageVariants.get(highResolutionImageStem(resource.path));
      // The publisher emits a single slot for a 2x-only resource; Unity clamps to that slot.
      const level = textureLevel > 2 && !variants?.some(({ scale }) => scale > 2 && (densityMask & (1 << (scale - 2))))
        ? 2 : textureLevel;
      const variant = (densityMask & (1 << (level - 2))) && variants?.findLast(({ scale }) => scale === level)?.resource;
      if (variant) {
        const pixels = await imageSize(variant, node);
        if (pixels.every(Boolean)) {
          return { resource: variant, url: hrefFor(variant, node), natural, density: pixels.map((value, axis) => value / natural[axis]) };
        }
      }
    }
    return { resource, url: hrefFor(resource, node), natural };
  }

  async function opaqueImage(href) {
    const view = doc.defaultView;
    if (href && view?.fetch) {
      const asset = imageRecord(href);
      const pending = asset.straightTexture ??= (async () => {
        const response = await view.fetch(href, { credentials: "same-origin", redirect: "error" });
        return response.ok ? straightPngUrl(new Uint8Array(await response.arrayBuffer())) : null;
      })().catch(() => null);
      const source = await pending;
      if (source) return source;
      if (asset.straightTexture === pending) asset.straightTexture = undefined;
    }
    return null;
  }

  async function straightTexture(resource, href, node) {
    const extension = fileExtension(resource);
    if (extension === "jpg" || extension === "jpeg") return href;
    const source = (extension === "png" || extension === "tga") && await opaqueImage(href);
    if (source) return source;
    issue("straight-image-read", t("Görselin saydam piksellerindeki renkler okunamadı.",
      "Could not read colors in transparent image pixels."), node);
    return null;
  }

  async function linearImage(href) {
    if (!href) return null;
    const asset = imageRecord(href);
    return asset.linearImage ??= (async () => {
      const opaque = await opaqueImage(href);
      if (!opaque) return null;
      const image = doc.createElement("img");
      image.src = opaque;
      await image.decode();
      const canvas = doc.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext("2d", { alpha: false, willReadFrequently: true });
      if (!context) return null;
      context.drawImage(image, 0, 0);
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
      const table = Uint8Array.from({ length: 256 }, (_, channel) => Math.round(255 * toLinearColor(channel / 255)));
      for (let index = 0; index < pixels.data.length; index += 4) {
        pixels.data[index] = table[pixels.data[index]];
        pixels.data[index + 1] = table[pixels.data[index + 1]];
        pixels.data[index + 2] = table[pixels.data[index + 2]];
      }
      context.putImageData(pixels, 0, 0);
      const texture = canvas.toDataURL();
      return texture === "data:," ? null : texture;
    })().catch(() => null);
  }

  async function straightPngUrl(bytes) {
    const opaque = await opaquePng(bytes);
    return opaque ? imageDataUrl(opaque, doc.defaultView?.FileReader) : null;
  }

  async function componentHitArea(entry, root, path, source, viewSize) {
    if (entry?.node.tag === "graph") return { outline: hitOutline(entry), geometry: entry.geometry };
    const packageId = index.byPath.get(path)?.packageId;
    const resource = entry?.resource;
    if (entry?.node.tag === "image" && resource?.kind === "image" && (!packageId || resource.packageId === packageId)) {
      const xy = entry.raw.xy ?? "0,0";
      const offset = xy.split(",").map(Number);
      if (!/^\s*[+-]?\d+\s*,\s*[+-]?\d+\s*$/.test(xy) || offset.some((value) => value < -2147483648 || value > 2147483647)) {
        issue("hit-test-position", t("Piksel tıklama alanının X ve Y konumu tam sayı olmalı.", "A pixel hit area's X and Y position must be integers."), root);
        return null;
      }
      const href = hrefFor(resource, entry.node);
      const [width, height] = await imageSize(resource, entry.node, { pixels: true });
      const cached = imageCache.get(href);
      if (cached && width && height && source.every((extent) => extent > 0)) {
        if (cached.hitRuns === undefined) {
          try {
            const canvas = doc.createElement("canvas");
            canvas.width = width;
            canvas.height = Math.min(128, height);
            const context = canvas.getContext("2d", { willReadFrequently: true });
            const runs = [];
            for (let top = 0; top < height; top += canvas.height) {
              const rows = Math.min(canvas.height, height - top);
              context.clearRect(0, 0, width, rows);
              context.drawImage(cached.image, 0, top, width, rows, 0, 0, width, rows);
              const pixels = context.getImageData(0, 0, width, rows).data;
              for (const run of pixelHitRuns(pixels, width, rows, top)) runs.push(run);
            }
            cached.hitRuns = runs;
          } catch {
            cached.hitRuns = null;
          }
        }
        if (cached.hitRuns) {
          const outline = pixelHitPath(cached.hitRuns, offset, source);
          return { outline, geometry: { width: source[0], height: source[1], matrix: [viewSize[0] / source[0], 0, 0, viewSize[1] / source[1], 0, 0] } };
        }
      }
    }
    issue("hit-test-source", t("Tıklama alanı önizlenemedi: ", "The hit area could not be previewed: ") + attrsOf(root).hitTest, root);
    return null;
  }

  async function readMovie(resource, node) {
    const href = hrefFor(resource, node);
    if (!href) return null;
    if (!movieCache.has(href)) {
      const loading = Promise.resolve().then(async () => {
        const fetchAsset = doc.defaultView?.fetch?.bind(doc.defaultView) ?? globalThis.fetch;
        const response = await fetchAsset(href, { credentials: "same-origin", redirect: "error" });
        return readJtaResponse(response);
      });
      movieCache.set(href, loading);
    }
    const pending = movieCache.get(href);
    try { return await pending; }
    catch (error) {
      if (movieCache.get(href) === pending) movieCache.delete(href);
      issue("movieclip-read", (resource.name || resource.path) + " · " + error.message, node);
      return null;
    }
  }

  async function readSkeleton(resource, node) {
    const href = hrefFor(resource, node);
    if (!href) return null;
    if (!skeletonCache.has(href)) {
      const loading = readSkeletonAsset(resource, async (path, binary) => {
        const file = hrefFor(index.byPath.get(path), node);
        if (!file) throw new Error("Missing skeleton file: " + path);
        const fetchAsset = doc.defaultView?.fetch?.bind(doc.defaultView) ?? globalThis.fetch;
        const response = await fetchAsset(file, { credentials: "same-origin", redirect: "error" });
        if (!response.ok) throw new Error("Could not read skeleton file: " + path);
        return binary ? response.arrayBuffer() : response.text();
      }).then(async ({ model, textures }) => {
        const pages = await Promise.all([...textures].map(async ([page, path]) => {
          const texture = index.byPath.get(path);
          const [width, height] = texture?.kind === "image" ? await imageSize(texture, node, { pixels: true }) : [0, 0];
          if (!width || !height) throw new Error("Could not load skeleton texture: " + page);
          let href = hrefFor(texture, node);
          const premultiplied = resource.attrs?.pma;
          if (!usesImageShader(resource) && (premultiplied === undefined ? model.premultipliedPages?.has(page) : flag(premultiplied))) {
            const cached = imageCache.get(href);
            if (cached.straightAtlas === undefined) {
              const canvas = doc.createElement("canvas");
              canvas.width = width;
              canvas.height = height;
              const context = canvas.getContext("2d", { willReadFrequently: true });
              context.drawImage(cached.image, 0, 0);
              const pixels = context.getImageData(0, 0, width, height);
              unpremultiplyAtlas(pixels.data);
              context.putImageData(pixels, 0, 0);
              const straight = canvas.toDataURL();
              if (straight === "data:,") throw new Error("Skeleton texture exceeds canvas dimensions: " + page);
              cached.straightAtlas = straight;
            }
            href = cached.straightAtlas;
          }
          return [page, { width, height, href, smoothing: !no(texture.attrs?.smoothing) }];
        }));
        return { model, pages: new Map(pages) };
      });
      skeletonCache.set(href, loading);
    }
    const pending = skeletonCache.get(href);
    try {
      return await pending;
    } catch (error) {
      if (skeletonCache.get(href) === pending) skeletonCache.delete(href);
      issue("skeleton-read", (resource.name || resource.path) + " · " + error.message, node);
      return null;
    }
  }

  async function loadBitmapFont(resource, href, node) {
    const response = await doc.defaultView.fetch(href, { credentials: "same-origin", redirect: "error" });
    if (!response.ok) throw new Error("Bitmap font resource unavailable");
    const font = parseBitmapFont(await response.text());
    if (!font) throw new Error("Invalid bitmap font");
    const imageReference = (id) => {
      const value = id?.startsWith("ui://") ? index.url(id) : index.source({ src: id, pkg: resource.packageId }, resource.path);
      return value?.kind === "image" && value.packageId === resource.packageId ? value : undefined;
    };
    const perImage = font.kind === "images";
    const texture = async (image) => {
      if (!image) return undefined;
      const [width, height] = await imageSize(image, node);
      if (!(width && height)) return undefined;
      const { resource: source, url } = perImage ? await pictureTexture(image, [width, height], node)
        : { resource: image, url: hrefFor(image, node) };
      const straightHref = font.hasChannel ? await straightTexture(source, url, node) : undefined;
      return { image: source, href: url, width, height, straightHref, smooth: !no(source.attrs?.smoothing) };
    };
    let atlas;
    const textures = new Map();
    if (perImage) {
      const ids = new Set([...font.glyphs.values()].map(({ image }) => image));
      await Promise.all([...ids].map(async (id) => { textures.set(id, await texture(imageReference(id))); }));
    } else {
      const registered = resource.attrs?.texture;
      const page = font.atlasFile ?? [...font.pages.values()].at(-1);
      const validPage = page && page.split("/").every((part) => part && !part.startsWith(".") && !/[<>:"\\|?*\x00-\x1f\x7f]/.test(part));
      const path = validPage && resource.path.slice(0, resource.path.lastIndexOf("/") + 1) + page;
      const image = registered ? imageReference(registered) : path && (index.byPath.get(path) ?? { path });
      atlas = await texture(image);
    }
    if (perImage ? [...textures.values()].some((image) => !image) : !atlas) {
      issue("bitmap-font-image", t("Bitmap font görseli bulunamadı: ", "Bitmap font image unavailable: ") + resource.name, node);
    }
    const glyphs = new Map();
    let size = font.size;
    for (const [code, glyph] of font.glyphs) {
      const image = perImage ? textures.get(glyph.image) : atlas;
      const width = perImage ? image?.width ?? glyph.width : glyph.width;
      const height = perImage ? image?.height ?? glyph.height : glyph.height;
      if (perImage && !size) size = height;
      const lineHeight = perImage ? Math.max(size, height + Math.max(glyph.yoffset, 0)) : font.lineHeight;
      const advance = perImage ? glyph.xadvance || font.xadvance || glyph.xoffset + width : glyph.xadvance;
      const region = perImage ? undefined : [glyph.x, glyph.y, width, height];
      const fits = perImage || image && glyph.x + width <= image.width && glyph.y + height <= image.height;
      const picture = image && fits && width > 0 && height > 0 ? {
        ...image, region, tint: font.canTint, channel: font.hasChannel ? glyph.channel : undefined,
      } : undefined;
      glyphs.set(code, { width, height, lineHeight, advance, xoffset: glyph.xoffset, yoffset: glyph.yoffset, picture });
    }
    return { size, resizable: font.resizable && size > 0, lineHeight: glyphs.values().next().value.lineHeight, glyphs };
  }

  async function fontFor(value, node, editor = !unityPlay) {
    const requested = value || (editor ? defaultFont : "");
    const family = requested || "Arial";
    const stock = editor && (!requested || ["_sans", "UIDefault", "EditorUIFont"].includes(requested));
    if (stock && !doc.defaultView?.FontFace) return "Arial, sans-serif";
    const resource = stock ? editorDefaultFont : index.url(family);
    if (!resource) {
      if (family.startsWith("ui://")) {
        // The project catalog reports a missing Common font at its source.
        if (value) issue("font-reference", t("Yazı tipi bulunamadı: ", "Font not found: ") + family, node);
        return "Arial, sans-serif";
      }
      const names = family.split(",").map((name) => name.trim()).filter((name) => /^[^\p{Cc}\p{Cs}]{1,80}$/u.test(name));
      return [...names.map((name) => JSON.stringify(name)), "Arial", "sans-serif"].join(", ");
    }
    const href = stock ? new URL(resource.path, import.meta.url).href : hrefFor(resource, node);
    const extension = fileExtension(resource);
    const collection = extension === "ttc";
    const external = collection || extension === "ttf" || extension === "otf";
    if (!href || !external && !["woff", "woff2", "fnt"].includes(extension)) {
      issue("font-format", t("Önizlenemeyen yazı tipi: ", "Font format cannot be previewed: ") + resource.name, node);
      return "Arial, sans-serif";
    }
    const readMetrics = external && typeof doc.defaultView?.fetch === "function";
    const cacheKey = extension === "fnt"
      ? JSON.stringify([href, branch, useDensityTexture ? densityMask : 0, useDensityTexture ? textureLevel : 1]) : href;
    if (!fontCache.has(cacheKey)) {
      const fontFamily = nextId() + "-font";
      const pending = Promise.resolve().then(async () => {
        const family = fontFamily + ", Arial, sans-serif";
        if (extension === "fnt") return { family, bitmap: await loadBitmapFont(resource, href, node) };
        let source = collection ? undefined : "url(" + JSON.stringify(href) + ")";
        let metrics;
        if (readMetrics) {
          try {
            const response = await doc.defaultView.fetch(href, { credentials: "same-origin", redirect: "error" });
            if (response.ok) {
              const bytes = await response.arrayBuffer();
              metrics = readOpenTypeFont(bytes, { cffAdvances: stock });
              source = metrics.source ?? (collection ? undefined : bytes);
            }
          } catch { /* Fall back to loading the original font URL. */ }
        }
        if (!source) throw new Error("Invalid font collection");
        const face = new doc.defaultView.FontFace(fontFamily, source);
        await face.load();
        doc.fonts.add(face);
        const browserMetrics = browserTextMetrics.get(doc);
        if (browserMetrics) {
          browserMetrics.clear();
          browserMetrics.fontCount = doc.fonts.size;
        }
        return { family, advance: metrics?.advance, hasGlyph: metrics?.hasGlyph, geometry: metrics?.glyphBounds && metrics,
          glyphSource: metrics?.glyphBounds && source, thumbnailFont: thumbnailFonts && {
            family: fontFamily, href, data: typeof source === "string" ? undefined : source, type: "font/" + extension,
          } };
      }).catch(() => {
        fontCache.delete(cacheKey);
        return null;
      });
      fontCache.set(cacheKey, pending);
    }
    const resolved = await fontCache.get(cacheKey);
    if (resolved) {
      if (resolved.thumbnailFont) thumbnailFonts?.set(resolved.thumbnailFont.family, resolved.thumbnailFont);
      if (stock && resolved.advance) editorDefaultFace = { family: resolved.family, advance: (code, pixels) => resolved.advance(code, pixels) };
      if (unityText && resolved.advance) fontAdvances.set(resolved.family, resolved.advance);
      if (resolved.hasGlyph) fontCoverage.set(resolved.family, resolved.hasGlyph);
      if (unityText && resolved.geometry) {
        const mode = imageOption(resource.attrs?.renderMode);
        const editorSmooth = !mode || mode === "smooth" || mode === "4117" || mode === "raster";
        const atlas = editor && editorSmooth && textContext?.putImageData
          ? await (fontAtlasPending ??= loadFontAtlas(doc.defaultView)) : trueTypeGeometry.get(resolved.family)?.atlas;
        trueTypeGeometry.set(resolved.family, { ...resolved.geometry, editorSmooth, atlas, glyphSource: resolved.glyphSource,
          samplePointSize: Math.max(1, Math.trunc(numeric(resource.attrs?.samplePointSize, 16))) });
      }
      if (resolved.bitmap) bitmapFonts.set(resolved.family, resolved.bitmap);
      if (external && (!stock || resolved.advance)) externalFonts.add(resolved.family);
      return resolved.family;
    }
    issue("font-read", t("Yazı tipi yüklenemedi: ", "Could not load font: ") + resource.name, node);
    return "Arial, sans-serif";
  }

  function clip(target, width, height, x = 0, y = 0) {
    const id = nextId();
    const path = create("clipPath", { id });
    const rectangle = create("rect", { x, y, width, height });
    path.append(rectangle);
    defs.append(path);
    target.setAttribute("clip-path", "url(#" + id + ")");
    return rectangle;
  }

  function hitRectangle(width, height, component, attrs = {}) {
    const hit = componentHitClips.get(component);
    return create("rect", { width, height, fill: "transparent", "pointer-events": "all", ...attrs,
      ...hit?.bounds, "clip-path": hit?.clip });
  }

  function opaqueHitRectangle([width, height], component, attrs) {
    if (attrs.overflow !== "hidden") return hitRectangle(width, height, component);
    const [top, bottom, left, right] = numbers(attrs.margin, [0, 0, 0, 0]);
    const x = Math.max(0, left), y = Math.max(0, top);
    return hitRectangle(Math.max(0, Math.min(width, width - right) - x), Math.max(0, Math.min(height, height - bottom) - y), component, { x, y });
  }

  function hitOutline({ node, a, geometry: { width, height } }) {
    if (!(width > 0 && height > 0)) return "";
    if (node.tag !== "graph") return `M0 0H${width}V${height}H0Z`;
    if (!a.type || a.type === "empty") return "";
    if (a.type === "ellipse" || a.type === "eclipse") {
      const rx = width / 2, ry = height / 2;
      return `M${width} ${ry}A${rx} ${ry} 0 1 1 0 ${ry}A${rx} ${ry} 0 1 1 ${width} ${ry}Z`;
    }
    if (a.type !== "polygon") return `M0 0H${width}V${height}H0Z`;
    let points = polygonPoints(a.points, width, height);
    // Unity's PolygonMesh also rejects points outside its content rectangle.
    for (const [axis, edge, sign] of [[0, 0, 1], [0, width, -1], [1, 0, 1], [1, height, -1]]) {
      if (!points.length) break;
      const clipped = [];
      let before = points.at(-1);
      for (const after of points) {
        const enters = (after[axis] - edge) * sign >= 0;
        if (enters !== ((before[axis] - edge) * sign >= 0)) {
          const part = (edge - before[axis]) / (after[axis] - before[axis]);
          const crossing = before.map((value, index) => value + (after[index] - value) * part);
          crossing[axis] = edge;
          clipped.push(crossing);
        }
        if (enters) clipped.push(after);
        before = after;
      }
      points = clipped;
    }
    return points.length >= 3 ? "M" + points.map((point) => point.join(" ")).join("L") + "Z" : "";
  }

  function maskHitClip(outline, geometry, [width, height], reverse, constraint) {
    const id = nextId();
    const clipPath = create("clipPath", { id, clipPathUnits: "userSpaceOnUse", "clip-path": constraint });
    const reference = "url(#" + id + ")";
    const [a, b, c, d, x, y] = geometry.matrix;
    const determinant = a * d - b * c;
    if (!outline || !Number.isFinite(determinant) || Math.abs(determinant) < 1e-12) {
      if (reverse) return null;
      defs.append(clipPath);
      return reference;
    }
    let path = outline;
    if (reverse) {
      const frame = [[0, 0], [width, 0], [width, height], [0, height]].map(([px, py]) => [
        (d * (px - x) - c * (py - y)) / determinant,
        (a * (py - y) - b * (px - x)) / determinant
      ]);
      const xs = frame.map(([px]) => px), ys = frame.map(([, py]) => py);
      // Enclose the full hole before subtraction, including masks that cross a viewport edge.
      const left = Math.min(0, ...xs), top = Math.min(0, ...ys);
      const right = Math.max(geometry.width, ...xs), bottom = Math.max(geometry.height, ...ys);
      path = `M${left} ${top}H${right}V${bottom}H${left}Z${outline}`;
    }
    clipPath.append(create("path", { d: path, transform: svgMatrix(geometry.matrix), "clip-rule": "evenodd", "fill-rule": "evenodd" }));
    defs.append(clipPath);
    return reference;
  }

  function createInputPlane(keepChrome = false) {
    if (!inputPlaneStyle) {
      inputPlaneStyle = create("style");
      // Keep native inputs on the interactive plane for focus, carets and IME.
      inputPlaneStyle.textContent = `[data-fairy-input-plane="${prefix}"] :is(ellipse, image, path, polygon, rect, text, use):not(foreignObject *, [data-fairy-viewport-input] .fairy-visual-outline, [data-fairy-viewport-input] .fairy-type-notch *) { opacity: 0 !important; }`;
      defs.append(inputPlaneStyle);
    }
    return create("g", { "data-fairy-input-plane": prefix, "data-fairy-viewport-input": keepChrome ? "" : undefined });
  }

  function copyArtwork(content) {
    let id = content.getAttribute("id");
    if (!id) {
      id = nextId();
      content.setAttribute("id", id);
    }
    const copy = create("use", { href: "#" + id, "aria-hidden": "true", "pointer-events": "none", tabindex: "-1" });
    artworkCopies.set(copy, content);
    copy.style.interactivity = "inert";
    copy.style.setProperty("--fairy-projected-input", "none");
    if (!inertArtwork) copy.style.setProperty("--fairy-clip-pointer", "none");
    return copy;
  }

  function placeBlendArtwork(node) {
    for (const wrapper of blendPlacements.get(node) ?? []) {
      for (const name of ["transform", "clip-path", "mask", "filter", "opacity", "display", "visibility", "data-fairy-group-dim"]) {
        const value = node.getAttribute(name);
        if (value === wrapper.getAttribute(name)) continue;
        if (value == null) wrapper.removeAttribute(name);
        else wrapper.setAttribute(name, value);
      }
      for (const name of ["clipPath", "display", "filter", "isolation", "mask", "opacity", "transform", "visibility"]) {
        const value = node.style[name] || "";
        if (wrapper.style[name] !== value) wrapper.style[name] = value;
      }
    }
    const mask = node.getAttribute("mask");
    for (const fragment of sourceCaptureMasks.get(node) ?? []) {
      if (mask === fragment.getAttribute("mask")) continue;
      if (mask == null) fragment.removeAttribute("mask");
      else fragment.setAttribute("mask", mask);
    }
  }

  function exemptFromRectangle(node) {
    node.setAttribute("data-fairy-rect-exempt", "");
    rectangularClipExempt.add(node);
    hasClipExemptArtwork = true;
  }

  function straightBlendClip(node) {
    exemptFromRectangle(node);
    node.setAttribute("data-fairy-blend", "none");
    hasBlendArtwork = true;
  }

  function markDrawableBlend(node, mode, straight, additiveFragments = false) {
    if (mode === "none") {
      if (!straight) return;
      if (additiveFragments && straight.childElementCount > 1) {
        straight.setAttribute("data-fairy-blend-fragments", "");
        straight.style.isolation = "isolate";
        for (const fragment of straight.children) fragment.style.mixBlendMode = "plus-lighter";
      }
      straightBlendArtwork.set(node, straight);
      straightBlendClip(node);
    } else if (mode) {
      node.setAttribute("data-fairy-blend", mode);
      hasBlendArtwork = true;
    }
  }

  function refreshBlendArtwork() {
    if (!linearScreen && !hasBlendArtwork) return;
    const roots = [...(blendInput ?? art).children].filter(node => node !== defs && !node.hasAttribute("data-fairy-preview-chrome"));
    const isInput = node => node.hasAttribute("data-fairy-input-plane") || node.localName === "foreignObject";
    const children = node => artworkCopies.has(node) ? [artworkCopies.get(node)] : [...node.children];
    const cache = new WeakMap();
    function includesBlend(node) {
      if (cache.has(node)) return cache.get(node);
      const result = !isInput(node) && (directBlurCaptures.has(node) || node.hasAttribute("data-fairy-blend") || children(node).some(includesBlend));
      cache.set(node, result);
      return result;
    }
    if (!roots.length || !linearScreen && !blendInput && !roots.some(includesBlend)) return;

    blendPlacements = new Map();
    sourceCaptureMasks = new Map();
    inputCaptureClips = new Map();
    const definitions = create("defs");
    const filteredArtwork = new WeakMap();
    function mirror(node, paint) {
      const wrapper = create("g");
      const mirrors = blendPlacements.get(node) ?? [];
      mirrors.push(wrapper);
      blendPlacements.set(node, mirrors);
      wrapper.append(...paint);
      return wrapper;
    }
    function stack(parts, bounds, backing, cssAdd = false) {
      let paint = create("g");
      if (backing.length) {
        paint.style.isolation = "isolate";
        paint.append(...backing);
      }
      for (const { nodes, mode } of parts) {
        if (!mode || mode === "normal" && backing.length) {
          paint.append(...nodes);
          continue;
        }
        const source = create("g");
        source.append(...nodes);
        // Screen and Multiply use the same RGB factors as FairyGUI over an opaque backing.
        const cssMode = (mode === "none" || cssAdd && mode === "add") ? plusLighter && "plus-lighter"
          : linear && (mode === "screen" || mode === "multiply") && mode;
        if (cssMode && (backing.length || cssAdd)) {
          paint.style.isolation = "isolate";
          source.style.mixBlendMode = cssMode;
          paint.append(source);
          continue;
        }
        const composed = composeBlend(create, nextId, definitions, bounds, paint, source, mode);
        composed.setAttribute("data-fairy-blend-composite", mode);
        paint = create("g");
        if (backing.length) paint.style.isolation = "isolate";
        paint.append(composed);
      }
      return paint;
    }
    function capturePaint(node, [width, height], opaque = true) {
      const bounds = { x: 0, y: 0, width, height };
      const id = nextId();
      const path = create("clipPath", { id });
      path.append(create("rect", bounds));
      definitions.append(path);
      const capture = create("g", { "clip-path": `url(#${id})`, "data-fairy-blend-capture": "" });
      // Black carries the capture's stored RGB without dividing it by its alpha.
      const backing = opaque ? [create("rect", { ...bounds, fill: "black" })] : [];
      capture.append(stack(slices(children(node)), bounds, backing));
      return capture;
    }
    function paintFilteredDrawable(node, { width, height, rgb, alpha, matrix, type, normalSource, isolated, input }, blocked) {
      if (filteredArtwork.has(node)) return filteredArtwork.get(node);
      const bounds = { x: 0, y: 0, width, height };
      const id = nextId();
      const straightPainter = node.getAttribute("data-fairy-blend") === "none";
      let inputClip;
      if (input && !blocked) {
        const clipId = nextId();
        const path = create("clipPath", { id: clipId });
        const outline = create("polygon");
        path.append(outline);
        definitions.append(path);
        inputClip = `url(#${clipId})`;
        // Re-entering the input's hard clip intersects the inherited rectangles, without their softness.
        const update = () => {
          const inner = { x: textGutter, y: textGutter, width: width - 2 * textGutter, height: height - 2 * textGutter };
          const rectangles = [[node, inner]];
          for (let ancestor = node.parentNode; ancestor && ancestor !== art; ancestor = ancestor.parentNode) {
            const bounds = rectangularClips.get(ancestor)?.bounds;
            if (bounds) rectangles.push([ancestor, bounds]);
          }
          outline.setAttribute("points", paintingClipPoints(node, art, rectangles).map((point) => point.join(",")).join(" "));
        };
        update();
        inputCaptureClips.set(node, update);
      }
      // Softness multiplies each source alpha before it is added, and the painter receives the same fade again.
      function withSourceClip(path) {
        if (inputClip) {
          const clip = create("g", { "clip-path": inputClip });
          const paint = input.ink ? mirror(input.ink, [path]) : path;
          clip.append(paint);
          return clip;
        }
        if (isolated) return path;
        const fragment = create("g");
        fragment.append(path);
        return fragment;
      }
      const colors = blocked ? [] : normalSource ? rgb.map(withSourceClip) : rgb;
      const coverage = straightPainter || blocked ? [] : alpha.map(({ node, mode }) => ({ nodes: [withSourceClip(node)], mode }));
      if (!isolated) {
        const masks = coverage.flatMap(({ nodes }) => nodes);
        sourceCaptureMasks.set(node, normalSource ? [...colors, ...masks] : masks);
      }
      let mask, crop;
      if (straightPainter) {
        crop = create("clipPath", { id });
        crop.append(create("rect", bounds));
        definitions.append(crop);
      } else {
        mask = create("mask", { id, maskUnits: "userSpaceOnUse", maskContentUnits: "userSpaceOnUse", "mask-type": "alpha", ...bounds });
        mask.append(stack(coverage, bounds, [], !normalSource));
        definitions.append(mask);
      }
      const painter = create("g", { mask: mask && `url(#${id})`, "clip-path": crop && `url(#${id})`, [`data-fairy-${type}-filter-capture`]: "" });
      // shortcut: Raster precision follows the SVG viewport. Use a fixed local target for resampled fractional edges.
      painter.append(stack(colors.map((node) => ({ nodes: [node], mode: normalSource ? undefined : "none" })), bounds,
        [create("rect", { ...bounds, fill: "black" })]));
      applyColorMatrix(painter, matrix);
      definitions.append(painter);
      filteredArtwork.set(node, painter);
      return painter;
    }
    function slices(nodes, stencil) {
      const result = [];
      function push(paint, mode) {
        const previous = result.at(-1);
        if (!mode && previous && !previous.mode) previous.nodes.push(paint);
        else result.push({ nodes: [paint], mode });
      }
      for (const node of nodes) {
        if (isInput(node)) continue;
        const mode = node.getAttribute("data-fairy-blend");
        const straight = straightBlendArtwork.get(node);
        const capture = blendCaptures.get(node);
        const filtered = filteredCaptures.get(node);
        const stencilRejectsClear = stencil && (stencil.compare & (stencil.reference * 2 - 1) & 255) !== 0;
        if (directBlurCaptures.has(node) && stencilRejectsClear) {
          continue;
        } else if (filtered) {
          // Direct graphics retain their clipping material and test the cleared stencil in the capture target.
          const blocked = (!filtered.isolated || filtered.input) && stencilRejectsClear;
          const drawn = (!blocked || filtered.input && mode === "none") && roundToEven(filtered.width) > 0 && roundToEven(filtered.height) > 0;
          push(mirror(node, drawn ? [copyArtwork(paintFilteredDrawable(node, filtered, blocked))] : []), mode);
        } else if (straight) {
          definitions.append(straight);
          // shortcut: Packed fragments can round fractional edges, use one raster target for exact fallback.
          const fragments = !plusLighter && straight.hasAttribute("data-fairy-blend-fragments") ? straight.children : [straight];
          for (const fragment of fragments) push(mirror(node, [copyArtwork(fragment)]), mode);
        } else if (capture) push(mirror(node, [capturePaint(node, capture)]), mode);
        else if (mode || !includesBlend(node)) push(copyArtwork(node), mode);
        else if (rectangularPaintBoundaries.has(node)) {
          const size = rectangularPaintBoundaries.get(node);
          // Apply the owner's filter once, after its children draw into their local capture.
          const local = size.every((axis) => roundToEven(axis) > 0) ? [capturePaint(node, size, false)] : [];
          push(mirror(node, local));
        } else {
          const reversed = stencilLayers.get(node);
          let active = stencil;
          if (reversed !== undefined) {
            const reference = stencil ? stencil.reference * 2 : 1;
            const compare = reversed ? (stencil?.reversed ? reference / 2 : reference) - 1 : reference * 2 - 1;
            active = { reference, compare, reversed };
          }
          for (const part of slices(children(node), active)) {
            // Slices keep their live source geometry and the ancestor's presentation attributes.
            push(mirror(node, part.nodes), part.mode);
          }
        }
      }
      return result;
    }

    if (!blendInput) {
      const css = create("style");
      css.textContent = `[data-fairy-blend-input="${prefix}"] :is(circle, ellipse, image, line, path, polygon, polyline, rect, text, use):not(foreignObject *, .fairy-visual-outline, .fairy-type-notch *) { opacity: 0 !important; }`;
      defs.append(css);
      blendInput = create("g", { "data-fairy-blend-input": prefix });
      blendArtwork = create("g", { "data-fairy-blend-layer": "", "pointer-events": "none", "aria-hidden": "true" });
      blendArtwork.style.setProperty("--canvas-chrome-display", "none");
      roots[0].before(blendArtwork, blendInput);
      blendInput.append(...roots);
    }
    const [width, height] = metadata.size;
    const [top, right, bottom, left] = metadata.editorOverflow ?? [0, 0, 0, 0];
    const bounds = { x: -left, y: -top, width: width + left + right, height: height + top + bottom };
    const parts = slices(roots);
    const camera = linearScreen || !options.workingColorSpace && parts.some(({ mode }) => mode === "none" || mode === "normal");
    const backing = [];
    if (camera) {
      const a = attrsOf(component.root);
      const canvas = flag(a.bgColorEnabled) ? a.bgColor : "#999999";
      backing.push(create("rect", { ...bounds, fill: sceneColor("#666666"), "data-fairy-camera-background": "" }));
      if (!roots.some(node => node.hasAttribute("data-fairy-design-background"))) {
        backing.push(create("rect", { width, height, fill: sceneColor(canvas, "#ffffff"), "data-fairy-canvas-background": "" }));
      }
    }
    const paint = stack(parts, bounds, backing);
    for (const node of blendPlacements.keys()) placeBlendArtwork(node);
    if (linearScreen) {
      const id = nextId();
      const encode = create("filter", { id, "color-interpolation-filters": "sRGB" });
      encode.append(createColorTransfer(create, "screen"));
      definitions.append(encode);
      paint.setAttribute("filter", `url(#${id})`);
    }
    blendDefinitions?.remove();
    blendDefinitions = definitions;
    defs.append(definitions);
    blendArtwork.replaceChildren(paint);
  }

  function clipViewport(target, content, [width, height], attrs, {
    scrolling = false, insetX = 0, origin = [0, 0], movingContent = content, artworkOnly = false,
  } = {}) {
    const flags = scrolling ? Number(attrs.scrollBarFlags) | 0 : 0;
    if (flags & 512) return;
    const [top, bottom, left, right] = flags & 2048 ? [0, 0, 0, 0] : numbers(attrs.margin, [0, 0, 0, 0]);
    const bounds = { x: left + insetX, y: top, width: Math.max(0, width - left - right), height: Math.max(0, height - top - bottom) };
    const layout = { bounds };
    rectangularClips.set(target, layout);
    const rectangle = clip(target, bounds.width, bounds.height, bounds.x, top);
    const reference = target.getAttribute("clip-path");
    let branches, split = false;
    let artworkHost, hitPlane, hitBackdrop, inputViewport, artwork;

    function applyViewportClip() {
      if (split && !artworkOnly && !artwork) {
        separateArtwork();
        return;
      }
      const host = artworkOnly ? artworkHost : artwork ?? target;
      if (artwork) target.removeAttribute("clip-path");
      if (host) {
        if (split) host.removeAttribute("clip-path");
        else if (host.getAttribute("clip-path") !== reference) host.setAttribute("clip-path", reference);
      }
      if (split) (hitPlane ?? inputViewport)?.style.setProperty(branches.paintVariable, "none");
      if (split && hitBackdrop && !hitBackdrop.hasAttribute("clip-path")) {
        clip(hitBackdrop, bounds.width, bounds.height, bounds.x, bounds.y);
      }
    }

    layout.syncBranches = () => {
      if (!hasClipExemptArtwork) return;
      branches ??= createRectPaintBranches({ viewport: target, content, rectangle, create, nextId,
        appendDefinition: (path) => defs.append(path), copies: artworkCopies, exempt: rectangularClipExempt,
        wrapped: rectangularPaintWrappers, boundaries: rectangularPaintBoundaries });
      split = branches.reconcile();
      applyViewportClip();
    };
    layout.bindArtwork = (artwork, input) => {
      artworkHost = artwork;
      hitPlane = input;
      target.removeAttribute("clip-path");
      applyViewportClip();
    };
    layout.bindBackdrop = (node) => { hitBackdrop = node; applyViewportClip(); };
    layout.placeBranches = () => { if (split) branches.position(); };
    layout.branchTransformChanged = (node) => split && branches.watches(node);
    layout.branchStructureChanged = ({ target: parent, addedNodes }) => hasClipExemptArtwork && target.contains(parent) &&
      (branches?.watches(parent) || [...addedNodes].some((node) => rectangularClipExempt.has(node) || node.querySelector?.("[data-fairy-rect-exempt]")));
    // The input plane moves existing children without changing their local transforms.
    layout.movesArtwork = ({ addedNodes, removedNodes }) => artwork && (addedNodes.length
      ? [...addedNodes].every((node) => node === artwork || node === inputViewport)
      : removedNodes.length && [...removedNodes].every((node) => node.parentNode === inputViewport));
    layout.syncBranches();
    if (!bounds.width || !bounds.height) return;

    const softness = numbers(attrs.clipSoftness, [0, 0]);
    const soft = softness.some((amount) => amount > 0);
    const shade = soft ? create("g", { id: nextId() }) : null;
    if (shade) shade.style.isolation = "isolate";
    const gradients = [];
    for (const [axis, pixels] of softness.entries()) {
      if (pixels <= 0) continue;
      const gradientId = nextId();
      const gradient = create("linearGradient", { id: gradientId, gradientUnits: "userSpaceOnUse",
        x1: bounds.x, y1: top, x2: bounds.x + (axis === 0 ? bounds.width : 0), y2: top + (axis === 1 ? bounds.height : 0),
        "color-interpolation": "sRGB" });
      const stops = Array.from({ length: 4 }, () => create("stop"));
      gradient.append(...stops);
      defs.append(gradient);
      const rectangle = create("rect", { ...bounds, fill: "url(#" + gradientId + ")" });
      // FairyGUI uses the smaller of the horizontal and vertical fades at a corner.
      if (gradients.length) rectangle.style.mixBlendMode = "darken";
      shade.append(rectangle);
      gradients.push({ axis, pixels, gradient, rectangle, stops, last: "" });
    }
    if (shade) defs.append(shade);

    let position = [0, 0];
    let limit = [0, 0];
    let fadeBounds, stageToViewport, viewportToStage;
    let hardClip;
    const paints = new Map();
    const allowLeading = !no(common.allowSoftnessOnTopOrLeftSide);
    function update(next = position, maximum = limit) {
      position = next;
      limit = maximum;
      if (!fadeBounds || !stageToViewport) return;
      const fadeEdges = [];
      for (const fade of gradients) {
        const { axis, pixels, stops } = fade;
        const extent = axis === 0 ? fadeBounds.width : fadeBounds.height;
        if (extent <= 0) continue;
        const leading = !scrolling || allowLeading && position[axis] > 0;
        const trailing = !scrolling || position[axis] < limit[axis];
        const reach = pixels / (viewport.scale * extent);
        const start = axis === 0 ? fadeBounds.x : fadeBounds.y;
        if (leading) fadeEdges.push([axis, start, start + extent * reach]);
        if (trailing) fadeEdges.push([axis, start + extent * (1 - reach), start + extent]);
        const signature = [leading, trailing, reach].join(",");
        if (signature === fade.last) continue;
        fade.last = signature;
        const boundary = Math.min(.5, reach);
        const gray = Math.round(255 * Math.min(1, .5 / reach));
        const values = [[0, leading ? 0 : 255], [leading ? boundary : .5, leading ? gray : 255],
          [trailing ? 1 - boundary : .5, trailing ? gray : 255], [1, trailing ? 0 : 255]];
        values.forEach(([offset, level], index) => {
          stops[index].setAttribute("offset", offset);
          stops[index].setAttribute("stop-color", "rgb(" + [level, level, level].join(",") + ")");
        });
      }
      const shift = origin.map((value, axis) => value - position[axis]);
      const { a, b, c, d, e, f } = stageToViewport;
      // All masks share one moving gradient. Only artwork touching a fade needs a mask.
      shade.setAttribute("transform", svgMatrix([a, b, c, d, e - shift[0], f - shift[1]]));
      const displacement = new DOMPoint(...shift).matrixTransform(viewportToStage);
      for (const [element, paint] of paints) {
        const active = fadeEdges.some(([axis, start, end]) => !paint.bounds ||
          paint.bounds[axis] + (axis ? displacement.y : displacement.x) < end &&
          paint.bounds[axis + 2] + (axis ? displacement.y : displacement.x) > start);
        if (active === paint.active) continue;
        paint.active = active;
        if (active) {
          if (!paint.mask) {
            paint.mask = create("mask", { id: nextId(), x: "-50%", y: "-50%", width: "200%", height: "200%",
              "mask-type": "luminance", "color-interpolation": "sRGB" });
            paint.use = create("use", { href: "#" + shade.id, transform: paint.transform });
            paint.mask.append(paint.use);
            defs.append(paint.mask);
          }
          element.setAttribute("mask", "url(#" + paint.mask.id + ")");
        } else element.removeAttribute("mask");
        placeBlendArtwork(element);
      }
    }

    function projectRect({ x, y, width, height }, matrix) {
      const { a, b, c, d, e, f } = matrix;
      return visualBounds({ width, height, matrix: [a, b, c, d, a * x + c * y + e, b * x + d * y + f] });
    }

    function separateArtwork() {
      if (artworkOnly || artwork) return;
      // Stage paint can be rotated or pixel-snapped independently of the native local hit rectangle.
      inputViewport = createInputPlane(true);
      clip(inputViewport, bounds.width, bounds.height, bounds.x, bounds.y);
      artwork = copyArtwork(content);
      artwork.style.setProperty("--canvas-chrome-display", "none");
      inputViewport.append(...target.children);
      target.append(artwork, inputViewport);
      applyViewportClip();
    }

    function setClip(next, matrix) {
      for (const [key, value] of Object.entries(next)) if (rectangle.getAttribute(key) !== String(value)) rectangle.setAttribute(key, value);
      if (matrix) {
        const transform = svgMatrix([matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f]);
        if (rectangle.getAttribute("transform") !== transform) rectangle.setAttribute("transform", transform);
      } else if (rectangle.hasAttribute("transform")) rectangle.removeAttribute("transform");
      layout.placeBranches();
    }

    if (!soft) layout.paintPixels = (matrix, ratio, writes) => {
      if (!hardClip) return refresh(matrix.inverse(), true, writes);
      if (writes) {
        writes.push(() => layout.paintPixels(matrix, ratio));
        return;
      }
      const { projected, inverse, tilted } = hardClip;
      const pixels = wholePixelViewport(projected, matrix, ratio);
      if (!options.staticThumbnail && (tilted || pixels && Object.keys(pixels).some((key) => Math.abs(pixels[key] - projected[key]) > 1e-8))) separateArtwork();
      setClip(pixels ?? (tilted ? projected : bounds), pixels || tilted ? inverse : undefined);
    };

    function refresh(fromScreen = art.getScreenCTM()?.inverse(), measurePaint = true, writes) {
      const write = (apply) => writes ? writes.push(apply) : apply();
      const transform = target.getScreenCTM();
      if (!transform || !fromScreen) return;
      const local = fromScreen.multiply(transform);
      const inverse = local.inverse();
      if (!Number.isFinite(inverse.a)) return;
      const projected = projectRect(bounds, local);
      const tilted = !axisAligned(local.a, local.b, local.c, local.d);
      if (!soft) {
        hardClip = { projected, inverse, tilted };
        write(() => layout.paintPixels(fromScreen.inverse(), doc.defaultView?.devicePixelRatio || 1));
        return;
      }
      write(() => {
        if (tilted && !options.staticThumbnail) separateArtwork();
        setClip(tilted ? projected : bounds, tilted ? inverse : undefined);
      });
      const changedAxes = !viewportToStage || ["a", "b", "c", "d"].some((key) => Math.abs(viewportToStage[key] - local[key]) > 1e-8);
      viewportToStage = local;
      stageToViewport = inverse;
      let { x: left, y: top, width, height } = projected;
      let right = left + width, bottom = top + height;
      for (let parent = target.parentElement; parent && parent !== art && !paintPadding.has(parent); parent = parent.parentElement) {
        const outer = rectangularClips.get(parent)?.bounds;
        if (!outer) continue;
        const screen = parent.getScreenCTM();
        if (!screen) continue;
        const boundary = projectRect(outer, fromScreen.multiply(screen));
        left = Math.max(left, boundary.x);
        top = Math.max(top, boundary.y);
        right = Math.min(right, boundary.x + boundary.width);
        bottom = Math.min(bottom, boundary.y + boundary.height);
      }
      const nextBounds = { x: left, y: top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
      if (!fadeBounds || Object.keys(nextBounds).some((key) => nextBounds[key] !== fadeBounds[key])) {
        fadeBounds = nextBounds;
        write(() => {
          for (const { axis, gradient, rectangle } of gradients) {
            for (const [key, value] of Object.entries(nextBounds)) rectangle.setAttribute(key, value);
            gradient.setAttribute("x1", left);
            gradient.setAttribute("y1", top);
            gradient.setAttribute("x2", left + (axis === 0 ? nextBounds.width : 0));
            gradient.setAttribute("y2", top + (axis === 1 ? nextBounds.height : 0));
          }
        });
      }
      if (!measurePaint && !changedAxes) { write(() => update()); return; }
      const toContent = movingContent.getScreenCTM()?.inverse();
      if (!Number.isFinite(toContent?.a)) return;
      const stageAxes = new DOMMatrix([local.a, local.b, local.c, local.d, 0, 0]);
      const visited = new Set();
      function collect(element) {
        if (rectangularClips.has(element) || rectangularClipExempt.has(element)) return;
        if (!paintPadding.has(element) || split && branches.mixed(element)) {
          for (const child of element.children) collect(child);
          return;
        }
        const screen = element.getScreenCTM();
        if (!screen) return;
        const matrix = toContent.multiply(screen);
        const inverse = matrix.inverse();
        if (!Number.isFinite(inverse.a)) return;
        const paint = paints.get(element) ?? { active: false };
        paint.transform = svgMatrix([inverse.a, inverse.b, inverse.c, inverse.d, inverse.e, inverse.f]);
        if (paint.use) write(() => paint.use.setAttribute("transform", paint.transform));
        const padding = paintPadding.get(element);
        if (padding != null) {
          const { x, y, width, height } = element.getBBox();
          const p = padding + 2;
          const box = projectRect({ x: x - p, y: y - p, width: width + 2 * p, height: height + 2 * p }, stageAxes.multiply(matrix));
          paint.bounds = [box.x, box.y, box.x + box.width, box.y + box.height];
        }
        visited.add(element);
        paints.set(element, paint);
      }
      for (const child of content.children) collect(child);
      for (const [element, paint] of paints) if (!visited.has(element)) {
        write(() => {
          if (paint.active) {
            element.removeAttribute("mask");
            placeBlendArtwork(element);
          }
          paint.mask?.remove();
        });
        paints.delete(element);
      }
      write(() => update());
    }
    if (soft) {
      const observer = new doc.defaultView.MutationObserver((records) => {
        if (target.isConnected && records.some((change) => {
          if (change.type !== "childList" && change.target === movingContent) return false;
          if (change.type === "childList" && rectangularClips.get(change.target)?.movesArtwork(change)) return false;
          for (let node = change.target; node && node !== content; node = node.parentNode) {
            if (rectangularClipExempt.has(node)) return false;
          }
          return true;
        })) refresh();
      });
      observer.observe(content, { subtree: true, childList: true, attributeFilter: ["transform"] });
    }
    layout.refresh = refresh;
    if (!art.isConnected) viewportClips.set(target, refresh);
    return soft ? update : undefined;
  }

  async function prepareScroll(attrs, size, direction, node) {
    const flags = Number(attrs.scrollBarFlags) | 0;
    const defaults = common.scrollBars ?? {};
    const display = !attrs.scrollBar || attrs.scrollBar === "default" ? defaults.defaultDisplay : attrs.scrollBar;
    const [vertical, horizontal] = csv(attrs.scrollBarRes);
    const urls = [horizontal || defaults.horizontal, vertical || defaults.vertical];
    const barsPromise = Promise.all(urls.map(async (url, axis) => {
      if (!url || display === "hidden" || direction === (axis === 0 ? "vertical" : "horizontal")) return null;
      const contents = await readComponent(index.url(url), node);
      const root = contents?.root;
      const a = attrsOf(root);
      const parts = nodesOf(nodeOf(root, "displayList"));
      if ((a.extention ?? a.extension) !== "ScrollBar" ||
          !["bar", "grip"].every((name) => parts.some((part) => attrsOf(part).name === name))) {
        issue("scrollbar-template", t("Kaydırma çubuğu şablonu okunamadı: ", "Invalid ScrollBar template: ") + url, node);
        return null;
      }
      return { contents, thickness: Math.max(0, numbers(a.size, [0, 0])[1 - axis]) };
    }));
    const refreshUrls = playing && attrs.ptrRes ? csv(attrs.ptrRes).slice(0, 2) : [];
    const refreshPromise = Promise.all(refreshUrls.map(async (url) => {
      if (!url) return null;
      const contents = await readComponent(index.url(url), node);
      if (!contents) {
        issue("scroll-refresh-template", t("Yenileme bileşeni açılamadı: ", "Could not open scroll refresh component: ") + url, node);
      }
      return contents;
    }));
    const [bars, refresh] = await Promise.all([barsPromise, refreshPromise]);
    const thickness = [bars[1]?.thickness ?? 0, bars[0]?.thickness ?? 0];
    const reserved = flags & 1024 ? [0, 0] : thickness;
    const layoutSize = size.map((extent, axis) => Math.max(0, extent - reserved[axis]));
    const margins = numbers(attrs.margin, [0, 0, 0, 0]);
    const marginSize = [margins[2] + margins[3], margins[0] + margins[1]];
    const extent = size.map((value, axis) => Math.max(1, value - reserved[axis] - marginSize[axis]));
    return { attrs, size, direction, flags, display, bars, thickness, reserved, layoutSize, margins, marginSize, extent, refresh };
  }

  function scrollRefreshArtwork(component, edge, axis, syncBranches) {
    const holder = create("g", { "data-fairy-scroll-refresh": edge, "pointer-events": "none", "aria-hidden": "true", inert: "", display: "none" });
    holder.style.setProperty("--fairy-clip-pointer", "none");
    let playSession = Symbol();
    const [resolutionX, resolutionY] = viewport.physicalSize;
    const artworkCatalog = { ...catalog, settings: { ...cfg, Adaptation: {
      scaleMode: "ConstantPixelSize", constantScaleFactor: viewport.scale,
    } } };
    const device = { resolutionX, resolutionY };
    let requested, size, painted, painting;
    let frame, animating = false, exemptArtwork = false;
    const view = doc.defaultView;
    async function paint(advance) {
      // Keep one scene in flight because changing the size runs the component's Relations.
      while (requested && (advance || requested !== painted) && current()) {
        const signature = requested;
        const result = await renderPreview({ mount: holder, component, catalog: artworkCatalog, loadComponent, assetUrl, options: {
          branch, size, device, orientation: viewport.orientation, safeArea: [0, 0, resolutionX, resolutionY],
          colorSpace: options.colorSpace, workingColorSpace: true, playSession, publishedControllerHomes: true, onInteraction() {},
        } });
        if (holder.firstElementChild) {
          holder.firstElementChild.setAttribute("overflow", "visible");
          const hasExemption = Boolean(holder.firstElementChild.querySelector?.("[data-fairy-rect-exempt]"));
          hasClipExemptArtwork ||= hasExemption;
          if (hasExemption || exemptArtwork) syncBranches();
          exemptArtwork = hasExemption;
        }
        painted = signature;
        animating = result.animating;
        advance = false;
      }
    }
    function requestPaint(advance = false) {
      if (painting) return painting;
      painting = paint(advance).catch(() => {
        animating = false;
        issue("scroll-refresh-template", t("Yenileme bileşeni çizilemedi.", "Could not draw scroll refresh component."), component.root);
      }).finally(() => {
        painting = undefined;
        if (frame === undefined && animating && requested && current()) frame = view?.requestAnimationFrame?.(() => {
          frame = undefined;
          if (requested && current()) requestPaint(true);
        });
      });
      return painting;
    }
    return {
      holder,
      update(box, origin, extent) {
        if (!box || !(box.size > 0)) {
          if (requested) playSession = Symbol();
          requested = undefined;
          if (frame !== undefined) view?.cancelAnimationFrame?.(frame);
          frame = undefined;
          holder.setAttribute("display", "none");
          return painting;
        }
        const offset = origin.slice();
        offset[axis] += box.start;
        holder.setAttribute("transform", "translate(" + offset.join(" ") + ")");
        holder.removeAttribute("display");
        const dims = extent.slice();
        dims[axis] = box.size;
        size = limitedSize(dims, attrsOf(component.root).restrictSize);
        const opening = !requested;
        requested = size.join(",");
        return requested === painted && !opening ? painting : requestPaint(opening);
      },
    };
  }

  async function drawScrollBar(bar, box, axis, state, pane, context) {
    const placement = create("g", { transform: "translate(" + box.slice(0, 2).join(" ") + ")",
      "data-fairy-scrollbar": axis === 0 ? "horizontal" : "vertical" });
    const key = pane.key + ":bar:" + axis;
    const parts = new Map();
    const scene = await drawComponent(bar.contents, box.slice(2), context.lineage, {
      scrollKey: key, allowInteraction: pane.interactive, budget: context.budget, transient: context.transient,
      ancestorAlpha: context.alpha, tilted: context.tilted,
      scrollBar: { axis, state, parts, step: (amount) => pane.step(axis, amount) },
    });
    const track = parts.get("bar");
    const grip = parts.get("grip");
    const arrows = [parts.get("arrow1"), parts.get("arrow2")];
    const minimum = arrows.reduce((sum, arrow) => sum + (arrow?.entry.box[axis + 2] ?? 0), 0);
    if (!scene || !track || !grip || state.extent <= minimum) return null;
    placement.append(scene);
    const start = track.entry.box[axis];
    const f32 = Math.fround;
    const travel = f32(f32(track.entry.box[axis + 2]) - f32(grip.entry.box[axis + 2]));
    const shift = () => {
      const percent = state.limit ? f32(clamp(f32(pane.position[axis]) / f32(state.limit), 0, 1)) : 0;
      const position = f32(f32(start) + f32(travel * percent));
      return unityPlay ? roundToEven(position) : position;
    };
    const thumb = grip.group;
    const moveGrip = () => {
      if (!thumb) return;
      const offset = shift() - grip.entry.box[axis];
      const xy = axis === 0 ? [offset, 0] : [0, offset];
      thumb.setAttribute("transform", "translate(" + xy.join(" ") + ") " + grip.entry.geometry.transform);
      if (thumb.getAttribute("role") === "scrollbar") {
        thumb.setAttribute("aria-valuenow", Math.round(clamp(pane.position[axis], 0, state.limit)));
      }
    };
    if (!pane.interactive || !state.limit) return { placement, moveGrip };
    art.style.touchAction = "none";
    const hit = (width, height) => create("rect", { width, height, fill: "transparent", "pointer-events": "visible" });
    const coordinate = ([x, y]) => {
      const matrix = placement.getScreenCTM()?.inverse();
      if (!matrix) return NaN;
      return axis === 0 ? matrix.a * x + matrix.c * y + matrix.e : matrix.b * x + matrix.d * y + matrix.f;
    };
    const pressTrack = (point) => {
      const value = coordinate(point);
      if (!responding() || !Number.isFinite(value)) return NaN;
      pane.step(axis, value < shift() ? -4 : 4);
      return 0;
    };
    placement.setAttribute("data-fairy-scrollbar-track", "");
    if (!context.transient) {
      const trackKey = key + ":track";
      placement.setAttribute("data-fairy-scroll-gesture", trackKey);
      if (scrollPlayback) nextScrollBars.set(trackKey, { node: placement, grab: pressTrack });
    }
    placement.addEventListener("pointerdown", (event) => {
      if (event.isTrusted === false || !responding() || event.button !== 0 || event.isPrimary === false ||
          event.defaultPrevented || event.composedPath().some((node) => node.matches?.('[data-fairy-scrollbar-arrow], [role="scrollbar"]'))) return;
      scrollPlayback?.cancelRemote();
      if (Number.isFinite(pressTrack([event.clientX, event.clientY]))) event.stopPropagation();
    });
    if (!thumb || no(grip.entry.a.touchable)) return { placement, moveGrip };
    const { width, height } = grip.entry.geometry;
    thumb.prepend(hit(width, height));
    const gripKey = key + ":grip";
    registerFocus(thumb, gripKey);
    thumb.setAttribute("tabindex", "0");
    thumb.setAttribute("role", "scrollbar");
    thumb.setAttribute("aria-label", axis === 0 ? t("Yatay kaydırma", "Horizontal scroll") : t("Dikey kaydırma", "Vertical scroll"));
    thumb.setAttribute("aria-orientation", axis === 0 ? "horizontal" : "vertical");
    thumb.setAttribute("aria-controls", pane.viewportId);
    thumb.setAttribute("aria-valuemin", "0");
    thumb.setAttribute("aria-valuemax", state.limit);
    thumb.style.cursor = "grab";
    thumb.style.touchAction = "none";
    const grab = (point) => responding() ? coordinate(point) - shift() : NaN;
    const pull = (point, offset) => {
      const value = coordinate(point) - offset - start;
      if (responding() && Number.isFinite(value)) pane.set(axis, travel > 0 ? value / travel * state.limit : 0);
    };
    if (!context.transient) {
      thumb.setAttribute("data-fairy-scroll-gesture", gripKey);
      if (scrollPlayback) nextScrollBars.set(gripKey, { node: thumb, grab, move: pull });
    }
    thumb.addEventListener("keydown", (event) => {
      if (event.target !== thumb || !responding() || event.defaultPrevented) return;
      const [back, forward] = axis === 0 ? ["ArrowLeft", "ArrowRight"] : ["ArrowUp", "ArrowDown"];
      const amount = { [back]: -1, [forward]: 1, PageUp: -4, PageDown: 4 }[event.key];
      if (!amount && event.key !== "Home" && event.key !== "End") return;
      event.preventDefault();
      if (amount) pane.step(axis, amount);
      else pane.set(axis, event.key === "Home" ? 0 : state.limit);
    });
    let drag;
    thumb.addEventListener("pointerdown", (event) => {
      if (event.isTrusted === false || drag || event.button !== 0 || event.isPrimary === false) return;
      const offset = grab([event.clientX, event.clientY]);
      if (!Number.isFinite(offset)) return;
      try { thumb.setPointerCapture(event.pointerId); }
      catch { return; }
      scrollPlayback?.claimBar(thumb);
      event.preventDefault();
      event.stopPropagation();
      thumb.focus({ preventScroll: true });
      thumb.style.cursor = "grabbing";
      drag = { id: event.pointerId, offset };
    });
    thumb.addEventListener("pointermove", (event) => {
      if (drag?.id === event.pointerId) pull([event.clientX, event.clientY], drag.offset);
    });
    thumb.addEventListener("lostpointercapture", (event) => {
      if (drag?.id !== event.pointerId) return;
      drag = undefined;
      thumb.style.cursor = "grab";
      scrollPlayback?.releaseBar(thumb);
    });
    return { placement, moveGrip };
  }

  async function scrollPane(target, content, key, layout, context, {
    contentSize, acceptsWheel, origin = [0, 0], alignment = [0, 0], items = [], revealItems = false,
  }) {
    const { attrs, size, direction, flags, display, bars, thickness, reserved, layoutSize, margins, marginSize, extent, refresh } = layout;
    const [marginTop, , marginLeft] = margins;
    const contentLength = contentSize.map((length, axis) => Math.max(0, length - marginSize[axis]));
    const limit = extent.map((value, axis) => direction === (axis === 0 ? "vertical" : "horizontal")
      ? 0 : Math.ceil(Math.max(0, contentLength[axis] - value)));
    const show = bars.map((bar, axis) => Boolean(bar && (!(flags & 4) || limit[axis])));
    const clipSize = extent.map((value, axis) => value + marginSize[axis] + (show[1 - axis] ? 0 : thickness[axis]));
    const insetX = flags & 1 ? reserved[0] : 0;
    const viewportId = nextId();
    const viewport = create("g", { id: viewportId });
    const contentOrigin = [origin[0] + insetX, origin[1]];
    const pageAxis = direction === "horizontal" ? 0 : 1;
    const indicator = refresh.some(Boolean) ? [0, 1].map(side =>
      refresh[side] && scrollRefreshArtwork(refresh[side], side ? "footer" : "header", pageAxis,
        () => viewportClip?.syncBranches())) : null;
    const refreshOrigin = [marginLeft + alignment[0] + insetX, marginTop + alignment[1]];
    const pullLimits = indicator && indicator.map((_, side) => {
      const bounds = numbers(attrsOf(refresh[side]?.root).restrictSize, [0, 0, 0, 0]);
      return extent.map((span, axis) => bounds[axis * 2 + 1] > 0 ? bounds[axis * 2 + 1] : span / 2);
    });
    const artwork = indicator ? create("g") : content;
    if (indicator) artwork.append(...indicator.filter(Boolean).map(({ holder }) => holder), content);
    viewport.append(artwork);
    target.append(viewport);
    const fade = clipViewport(viewport, artwork, clipSize, attrs, {
      scrolling: true, insetX, origin: contentOrigin, movingContent: content,
    });
    const viewportClip = rectangularClips.get(viewport);

    const { pageMode, touch, bounce, inertia } = scrollMotionOptions(flags, common);
    const pages = playing && pageMode ? context.choices.get(attrs.pageController) : undefined;
    const pageBinding = pages && { controller: attrs.pageController, axis: pageAxis, id: context.state.get(attrs.pageController) };
    const selectedPage = Math.max(0, pages?.findIndex((page) => page.id === pageBinding.id) ?? -1);
    const readPosition = (offset) => (offset ?? [0, 0]).map((value, axis) => {
      const overshoot = playing && observation && bounce;
      const fromPage = pages && axis === pageAxis && (!observation || offset === undefined);
      return clamp(fromPage ? Math.trunc(Math.fround(selectedPage * extent[axis])) : value,
        overshoot ? -(pullLimits?.[0][axis] ?? extent[axis] / 2) : 0,
        limit[axis] + (overshoot ? pullLimits?.[1][axis] ?? extent[axis] / 2 : 0));
    });
    const position = readPosition(offsets.get(key));
    const axes = [direction !== "vertical", direction !== "horizontal"];
    const canDrag = playing && acceptsWheel && touch && !context.transient;
    const canWheel = acceptsWheel && limit.some(Boolean) && (!playing || display !== "hidden");
    const canRevealItem = scrollPlayback && revealItems && acceptsWheel && limit.some(Boolean) && !context.transient;
    const pageThreshold = clamp(numeric(common.defaultScrollPagingThreshold, .3), 0, 1);
    const itemThreshold = clamp(numeric(common.defaultScrollSnappingThreshold, .5), 0, 1);
    const updates = [];
    const updateRefresh = () => {
      if (!indicator) return [];
      const boxes = scrollRefreshGeometry(pageAxis, position, extent, contentLength, limit);
      return indicator.map((entry, side) => entry?.update(boxes[side], refreshOrigin, extent));
    };
    const update = () => {
      content.setAttribute("transform", `translate(${contentOrigin[0] - position[0]} ${contentOrigin[1] - position[1]})`);
      viewportClip?.placeBranches();
      fade?.(position, limit);
      for (const move of updates) move();
      return updateRefresh();
    };
    const align = (values, initial, released) => {
      if (pageMode) return values.map((value, axis) => value <= 0 || value >= limit[axis] && initial === undefined ? value
        : alignScrollPage(value, extent[axis], limit[axis], contentLength[axis], pageThreshold,
          initial?.[axis] ?? position[axis], released?.[axis]));
      if (!items.length) return values;
      const snapped = snapScrollItems(items, values, itemThreshold, initial);
      return values.map((value, axis) => value <= 0 || value >= limit[axis] ? value : clamp(snapped[axis], 0, limit[axis]));
    };
    let reveal, hide;
    const observe = () => offsets.set(key, position.slice());
    const reportPage = (values) => {
      if (!pageBinding) return;
      const value = clamp(values[pageAxis], 0, limit[pageAxis]);
      const size = extent[pageAxis];
      const index = Math.floor(value / size);
      const page = pages[index + Number(value - index * size > size / 2)]?.id;
      if (page !== undefined && page !== pageBinding.id) {
        const previous = pageBinding.id;
        pageBinding.id = page;
        changePage(context, pageBinding.controller, page, {}, previous, "scroll");
      }
    };
    const move = (values, report = true) => {
      const changed = values.some((value, axis) => value !== position[axis]);
      if (changed) {
        [position[0], position[1]] = values;
        observe();
        update();
        (options.onScrollChange ?? options.onObservationChange)?.();
      }
      if (report) reportPage(position);
      if (changed || scrollPlayback?.moving(key)) reveal?.();
      return changed;
    };
    const stop = () => {
      if (scrollPlayback?.stopMotion(key, true)) move(position.map((value, axis) => clamp(value, 0, limit[axis])), false);
    };
    const set = (axis, value, settle = true) => {
      stop();
      const next = position.slice();
      next[axis] = clamp(value, 0, limit[axis]);
      if (settle) next[axis] = clamp(align(next)[axis], 0, limit[axis]);
      return move(next, settle);
    };
    const revealBox = ([x, y, w, h]) => {
      const start = [x - marginLeft, y - marginTop];
      for (const [axis, length] of [w, h].entries()) {
        const end = start[axis] + length - extent[axis];
        if (start[axis] < position[axis]) set(axis, start[axis]);
        else if (end > position[axis]) set(axis, Math.min(start[axis], end));
      }
    };
    const requestedPosition = () => scrollPlayback?.destination(key) ?? position;
    const scrollToItem = ([x, y, w, h]) => {
      const rect = [x - marginLeft, y - marginTop, w, h];
      const requested = requestedPosition();
      const next = listItemScrollPosition(requested, extent, limit, rect, pageMode, unityPlay);
      if (!next.some((value, axis) => value !== requested[axis])) return;
      const destination = align(next).map((value, axis) => clamp(value, 0, limit[axis]));
      if (scrollPlayback?.animateTo(key, destination)) reportPage(destination);
      else move(destination);
    };
    const step = (axis, amount) => {
      const size = pageMode ? extent[axis] : Math.max(1, numeric(common.scrollStep, 25));
      return set(axis, requestedPosition()[axis] + amount * size);
    };
    const pane = { key, viewport, viewportId, position, set, step, interactive: playing && acceptsWheel };
    const [top, bottom, left, right] = numbers(attrs.scrollBarMargin, [0, 0, 0, 0]);
    const [width, height] = size;
    const boxes = [
      [left + (flags & 1 ? thickness[0] : 0), height - thickness[1], width - left - right - (show[1] ? thickness[0] : 0), thickness[1]],
      [flags & 1 ? 0 : width - thickness[0], top, thickness[0], height - top - bottom - (show[0] ? thickness[1] : 0)],
    ];
    const rendered = (await Promise.all(bars.map((bar, axis) => {
      if (!show[axis] || boxes[axis][axis + 2] <= 0) return null;
      const length = contentLength[axis];
      const fraction = length > 0 ? Math.min(1, Math.fround(Math.fround(extent[axis]) / Math.fround(length))) : 0;
      return drawScrollBar(bar, boxes[axis], axis, {
        extent: extent[axis], limit: limit[axis], fraction,
      }, pane, context);
    }))).filter(Boolean);
    if (rendered.length) {
      const skins = create("g");
      for (const { placement, moveGrip } of rendered) {
        skins.append(placement);
        updates.push(moveGrip);
      }
      target.append(skins);
      if (display === "auto" && playing) {
        skins.style.visibility = "hidden";
        hide = () => {
          if (target.matches(":hover") || skins.contains(doc.activeElement) || scrollPlayback?.moving(key)) return;
          skins.style.transition = "opacity .5s .5s, visibility 0s 1s";
          skins.style.visibility = "hidden";
          skins.style.opacity = "0";
        };
        reveal = () => {
          skins.style.transition = "none";
          skins.style.visibility = "visible";
          skins.style.opacity = "1";
        };
        for (const hit of skins.querySelectorAll('[pointer-events="all"]')) {
          hit.setAttribute("pointer-events", "visible");
          if (!inertArtwork) hit.style.pointerEvents = "var(--fairy-clip-pointer, visible)";
        }
        target.addEventListener("pointerenter", reveal);
        target.addEventListener("pointerleave", hide);
        target.addEventListener("focusout", () => queueMicrotask(hide));
      }
    }
    const initialRefresh = update();
    if (indicator) await Promise.all(initialRefresh);
    if (observedScrollPanes && !indicator && !context.transient && !context.detached && !context.stageOnly) {
      observedScrollPanes.set(key, { viewport, apply(offset) {
        const [x, y] = readPosition(offset);
        if (x === position[0] && y === position[1]) return;
        [position[0], position[1]] = [x, y];
        update();
      } });
    }
    if (canWheel || canDrag) {
      viewport.setAttribute("data-fairy-scroll", direction);
      const backdrop = create("rect", { x: insetX, width: clipSize[0], height: clipSize[1], fill: "transparent", "pointer-events": "all" });
      viewport.prepend(backdrop);
      viewportClip?.bindBackdrop(backdrop);
    }
    if (canDrag) viewport.setAttribute("data-fairy-scroll-gesture", key);
    if (canDrag || canRevealItem) art.style.touchAction = "none";
    if (scrollPlayback && (canDrag || canRevealItem || pageBinding && !context.transient)) {
      const dragPane = {
        ...pane, extent, limit, axes, bounce, pageMode, align, move, observe, pageBinding, inertia, pullLimits, idle: () => hide?.(),
        deceleration: clamp(numeric(common.defaultScrollDecelerationRate, .967), .01, .9999),
        touchSensitivity: Math.max(0, numeric(common.touchScrollSensitivity, 20)),
        touchStageScale: () => {
          const { width, height } = art.getBoundingClientRect();
          return 1136 / Math.max(1, width, height);
        },
      };
      if (canDrag) scrollPlayback.attach(dragPane);
      nextScrollPanes.set(key, dragPane);
    }
    if (!canWheel) return { revealBox, scrollToItem };
    if (playing) target.setAttribute("data-fairy-scroll-key", key);
    target.addEventListener("wheel", (event) => {
      if (!responding() || event.ctrlKey || event.metaKey) return;
      const horizontal = direction === "horizontal" || event.shiftKey && limit[0] > 0;
      const mode = event.deltaMode;
      const scale = scrollScreenScale(target);
      const deltas = [event.deltaX || (horizontal ? event.deltaY : 0), horizontal ? 0 : event.deltaY];
      const changed = deltas.map((delta, axis) => {
        if (!Number.isFinite(delta) || !delta || !limit[axis]) return false;
        if (!pageMode) return set(axis, requestedPosition()[axis] + delta *
          (mode === 2 ? layoutSize[axis] : (mode === 1 ? 16 : 1) / scale[axis]));
        if (mode !== 2) return step(axis, Math.sign(delta));
        return set(axis, requestedPosition()[axis] + delta * extent[axis]);
      });
      if (!changed.some(Boolean)) return;
      reveal?.();
      event.preventDefault();
      if (!playing) event.stopPropagation();
    }, { passive: false });
    return { revealBox, scrollToItem };
  }

  function applyColorMatrix(node, matrix, decode = false) {
    if (!matrix && !decode) return;
    const values = matrix?.join(" ");
    const key = decode ? "linear:" + (values ?? "") : values;
    let id = colorFilters.get(key);
    if (!id) {
      id = nextId();
      colorFilters.set(key, id);
      const filter = create("filter", { id, "color-interpolation-filters": "sRGB" });
      // shortcut: SVG decodes after texture sampling, use a linear texture sampler for native texel interpolation.
      if (decode) filter.append(createColorTransfer(create, "linear"));
      if (values) filter.append(create("feColorMatrix", { type: "matrix", values }));
      defs.append(filter);
    }
    node.setAttribute("filter", "url(#" + id + ")");
  }

  function filterImage(node, a, opacity, straight, decoded = false) {
    // Texture and vertex tint are combined before grayscale and the color filter.
    const tint = tintMatrix(a.color, flag(a.grayed), 1, linear);
    if (straight && tint) tint[18] = 1;
    else if (opacity !== 1) {
      if (tint) tint[18] = colorChannels(a.color, opacity)?.[3] ?? vertexOpacity(255, opacity);
      else node.setAttribute("opacity", vertexOpacity(255, opacity));
    }
    applyColorMatrix(node, composeColorMatrices(fairyColorMatrix(a), tint), linear && !decoded);
  }

  function filterContents(group, matrix, paintSize) {
    if (!matrix || !group.childElementCount) return;
    const visual = create("g");
    applyColorMatrix(visual, matrix);
    if (paintSize) rectangularPaintBoundaries.set(visual, paintSize);
    visual.append(...group.children);
    group.append(visual);
  }

  function blurSourceClip(group) {
    const rectangles = [];
    let stage = art;
    for (let parent = group.parentNode; parent && parent !== art; parent = parent.parentNode) {
      // A container capture starts its own clipping context.
      if (blurSources.has(parent) || blendCaptures.has(parent) || rectangularPaintBoundaries.has(parent)) {
        stage = parent;
        break;
      }
      const bounds = rectangularClips.get(parent)?.bounds;
      if (bounds) rectangles.push([parent, bounds]);
    }
    if (rectangles.length) return paintingClipPoints(group, stage, rectangles);
  }

  async function refreshBlurCaptures() {
    // Parents sample the updated pictures of all their descendants.
    for (const picture of [...art.querySelectorAll("[data-fairy-blur]")].reverse()) {
      const job = blurPictures.get(picture);
      if (!job || !art.contains(picture) || !responding()) continue;
      const points = job.direct ? blurSourceClip(job.group) : undefined;
      let inside = points && blurClipPredicate(points, job.bounds, job.width, job.height);
      if (inside && inside(0, 0) && inside(job.width - 1, 0) &&
          inside(0, job.height - 1) && inside(job.width - 1, job.height - 1)) inside = undefined;
      const signature = inside ? points.flat().map((value) => value.toFixed(7)).join(",") : undefined;
      if (!job.dirty && signature === job.signature) continue;
      job.signature = signature;
      job.dirty = false;
      if (!await job.paint(inside) || !art.contains(picture)) continue;
      for (let parent = job.group.parentNode; parent && parent !== art; parent = parent.parentNode) {
        const owner = blurSources.get(parent);
        if (owner) { owner.dirty = true; break; }
      }
    }
  }

  function scheduleBlurRefresh() {
    const view = doc.defaultView;
    if (!hasBlurCaptures || !art.isConnected || !view?.requestAnimationFrame) return;
    blurFrameDirty = true;
    if (blurFramePending) return;
    blurFramePending = true;
    view.requestAnimationFrame(async () => {
      blurFrameDirty = false;
      try {
        if (art.isConnected) await refreshBlurCaptures();
      } finally {
        blurFramePending = false;
        if (blurFrameDirty) scheduleBlurRefresh();
      }
    });
  }

  async function blurContents(group, { x = 0, y = 0, width, height }, node, {
    opacity = 1, straight, coverage, additivePainter = false, direct = false,
  } = {}) {
    if (!group.childElementCount || measureFrom) return;
    const view = doc.defaultView;
    const w = roundToEven(width), h = roundToEven(height);
    // shortcut: Keep oversized captures on the original artwork until the blur uses a tiled render target.
    if (w < 8 || h < 8 || w * h > 8_388_608 || !view?.XMLSerializer) return;
    const source = create("g", { "data-fairy-input-plane": prefix });
    const picture = create("image", { x, y, width, height, preserveAspectRatio: "none", "pointer-events": "none", "data-fairy-blur": "" });
    // Decode after PNG sampling so translucent colors do not lose precision twice in linear bytes.
    applyColorMatrix(picture, undefined, linear && !additivePainter);
    source.append(...group.children);
    group.append(picture, source);

    async function rasterize(ctx, children, { opaque = false, opacity } = {}) {
      const target = create("svg", { width: w, height: h, viewBox: `${x} ${y} ${width} ${height}`, preserveAspectRatio: "none" });
      const references = create("defs");
      const copy = create("g", { opacity });
      if (opaque) copy.style.isolation = "isolate";
      copy.append(...[...children].map((child) => child.cloneNode(true)));
      for (const input of copy.querySelectorAll("[data-fairy-input-plane], foreignObject")) input.remove();
      target.append(references, copy);
      if (opaque) copy.prepend(create("rect", { x, y, width, height, fill: "black" }));
      const ids = new Set([...copy.querySelectorAll("[id]")].map(({ id }) => id));
      const textures = [];
      function collect(parent) {
        for (const element of [parent, ...parent.querySelectorAll("*")]) {
          for (const { name, value } of element.attributes) {
            const fragments = [...value.matchAll(/url\(["']?#([^"'()\s]+)/g)].map((match) => match[1]);
            if (name === "href" && value.startsWith("#")) fragments.push(value.slice(1));
            for (const id of fragments) {
              if (ids.has(id)) continue;
              ids.add(id);
              const definition = defs.querySelector("#" + view.CSS.escape(id)) ?? group.querySelector("#" + view.CSS.escape(id));
              if (definition) {
                const clone = definition.cloneNode(true);
                for (const child of clone.querySelectorAll("[id]")) ids.add(child.id);
                references.append(clone);
                collect(clone);
              }
            }
          }
          const href = element.getAttribute("href");
          if (["image", "feImage"].includes(element.localName) && href && !href.startsWith("#") && !href.startsWith("data:")) {
            textures.push(element);
          }
        }
      }
      collect(copy);
      await Promise.all(textures.map(async (element) => {
        const url = normalizeAssetUrl(element.getAttribute("href"), doc);
        if (!url) throw new Error("Invalid blur texture");
        if (!blurAssets.has(url)) blurAssets.set(url, readRasterDataUrl(view, url));
        element.setAttribute("href", await blurAssets.get(url));
      }));
      const image = doc.createElement("img");
      image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new view.XMLSerializer().serializeToString(target));
      await image.decode();
      if (!responding()) return null;
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(image, 0, 0);
      return ctx.getImageData(0, 0, w, h);
    }

    async function capture(inside) {
      const canvas = doc.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      const pixels = await rasterize(ctx, coverage ? [coverage] : source.children, { opacity });
      if (!pixels) return null;
      const rgb = straight && await rasterize(ctx, [straight], { opaque: true });
      if (straight && !rgb) return null;
      // None draws straight RGB into the capture and still writes independent coverage.
      for (let i = 0; i < pixels.data.length; i += 4) {
        if (inside && !inside((i / 4) % w, Math.floor(i / (4 * w)))) pixels.data[i + 3] = 0;
        const alpha = pixels.data[i + 3] / 255;
        for (let channel = i; channel < i + 3; channel++) {
          const value = (rgb ? rgb.data[channel] : pixels.data[channel] * alpha) / 255;
          pixels.data[channel] = (linear ? toScreenColor(value) : value) * 255;
        }
      }
      pixels.data.set(fairyBlurPixels(pixels.data, w, h, { colorSpace: linear ? "linear" : "gamma" }));
      if (additivePainter) {
        for (let i = 0; i < pixels.data.length; i += 4) {
          if (linear) {
            for (let channel = i; channel < i + 3; channel++) pixels.data[channel] = toLinearColor(pixels.data[channel] / 255) * 255;
          }
          pixels.data[i + 3] = 255;
        }
      }
      ctx.putImageData(pixels, 0, 0);
      return canvas.toDataURL();
    }

    function restore() {
      group.append(...source.children);
      source.remove();
      picture.remove();
    }
    async function paint(inside) {
      try {
        const url = await capture(inside);
        if (url && picture.getAttribute("href") !== url) {
          picture.setAttribute("href", url);
          return true;
        }
      } catch {
        issue("blur-capture", t("Bulanıklık çizimi oluşturulamadı.", "Could not render the blur capture."), node);
      }
      return false;
    }
    if (!await paint()) { restore(); return; }
    source.style.opacity = "0";
    const job = { group, direct, paint, bounds: { x, y, width, height }, width: w, height: h, dirty: false };
    blurPictures.set(picture, job);
    blurSources.set(source, job);
    hasBlurCaptures = true;
    if (view.MutationObserver) new view.MutationObserver((records) => {
      if (records.every(({ target, attributeName }) => attributeName === "href" && blurPictures.has(target))) return;
      job.dirty = true;
      scheduleBlurRefresh();
    }).observe(source, { subtree: true, childList: true, attributes: true, characterData: true });
    return true;
  }

  async function picture({ resource, url, natural, density }, width, height, a, filled, tilted, opacity = 1, straight = false) {
    const sampling = linear && (a.blend === "screen" || a.blend === "multiply") && fileExtension(resource) === "png"
      ? await linearImage(url) : null;
    const artwork = await pictureArtwork(resource, sampling || url, natural, density, width, height, a, filled, tilted);
    if (!sampling) {
      filterImage(artwork, a, opacity, straight);
      return artwork;
    }
    // FairyGUI samples straight RGB and alpha independently before applying the blend mode.
    const id = nextId();
    const coverage = create("mask", { id, x: 0, y: 0, width, height, maskUnits: "userSpaceOnUse", "mask-type": "alpha" });
    coverage.append(await pictureArtwork(resource, url, natural, density, width, height, a, filled, tilted));
    defs.append(coverage);
    artwork.setAttribute("mask", "url(#" + id + ")");
    const result = create("g");
    result.append(artwork);
    filterImage(result, a, opacity, straight, true);
    return result;
  }

  async function pictureArtwork(resource, url, natural, density, width, height, a, filled, tilted) {
    const result = create("g");
    const [iw, ih] = natural;
    const attrs = resource.attrs ?? {};
    const flip = imageFlips.get(imageOption(a.flip)) ?? 0;
    const flipX = (flip & 1) !== 0;
    const flipY = (flip & 2) !== 0;
    const smoothing = no(attrs.smoothing) ? "pixelated" : undefined;
    const f32 = Math.fround;
    const scaleX = f32(density?.[0] ?? 1), scaleY = f32(density?.[1] ?? 1);
    const logicalX = (value) => f32(value / scaleX), logicalY = (value) => f32(value / scaleY);

    function texture(w, h, x = 0, y = 0) {
      return create("image", {
        href: url, width: w, height: h, preserveAspectRatio: "none", "image-rendering": smoothing,
        transform: x || y || flip ? "translate(" + [x + (flipX ? w : 0), y + (flipY ? h : 0)].join(" ") + ")" +
          (flip ? " scale(" + [flipX ? -1 : 1, flipY ? -1 : 1].join(" ") + ")" : "") : undefined,
      });
    }

    function maskSlice(section, [x, y, w, h]) {
      const id = nextId();
      const mask = create("mask", { id, x: 0, y: 0, width, height, "mask-type": "alpha",
        maskUnits: "userSpaceOnUse", maskContentUnits: "userSpaceOnUse" });
      // Blink antialiases a clipPath even where adjacent Slice quads share a raster edge.
      mask.append(create("rect", { x, y, width: w, height: h, fill: "#fff", "shape-rendering": "crispEdges" }));
      defs.append(mask);
      section.setAttribute("mask", "url(#" + id + ")");
    }

    function slice([sourceX, sourceY, sourceW, sourceH], target, sampled) {
      const [x, y, w, h] = target;
      const scaleX = sourceW ? w / sourceW : 0, scaleY = sourceH ? h / sourceH : 0;
      const section = create("g");
      maskSlice(section, target);
      section.append(sampled ? create("image", {
        href: sampled, x: x - sourceX * scaleX, y: y - sourceY * scaleY,
        width: sourceW ? iw * scaleX : w, height: sourceH ? ih * scaleY : h,
        preserveAspectRatio: "none", "image-rendering": smoothing,
      }) : texture(iw * scaleX, ih * scaleY, x - sourceX * scaleX, y - sourceY * scaleY));
      return section;
    }

    async function sliceAtConstantUV(source, target) {
      const bitmap = await decodeImage(url).catch(() => null);
      const pixels = bitmap && [bitmap.image.naturalWidth, bitmap.image.naturalHeight];
      if (pixels?.every(Boolean)) {
        const bounds = [0, 0, ...pixels];
        for (const axis of [0, 1]) {
          if (source[axis + 2]) continue;
          bounds[axis] = clamp(source[axis] * pixels[axis] / natural[axis] - .5, 0, pixels[axis] - 1);
          bounds[axis + 2] = 1;
        }
        const key = JSON.stringify(["slice-sample", bounds, flip, smoothing]);
        if (!bitmap.tiles.has(key)) bitmap.tiles.set(key, tileTexture(doc, bitmap.image, bounds, flip, !smoothing).catch(() => null));
        const sampled = await bitmap.tiles.get(key);
        if (sampled) return slice(source, target, sampled);
      }
      const fallback = source.slice();
      for (const axis of [0, 1]) {
        if (fallback[axis + 2]) continue;
        const texel = Math.min(natural[axis], 1 / (density?.[axis] ?? 1));
        fallback[axis] = clamp(source[axis] - texel / 2, 0, natural[axis] - texel);
        fallback[axis + 2] = texel;
      }
      return slice(fallback, target);
    }

    async function tile(source, [px, py, pw, ph], periodX, periodY) {
      const x = logicalX(px), y = logicalY(py);
      const w = logicalX(f32(px + pw)) - x, h = logicalY(f32(py + ph)) - y;
      const tileWidth = logicalX(periodX), tileHeight = logicalY(periodY);
      const id = nextId();
      const columns = Math.ceil(f32(pw / periodX)), rows = Math.ceil(f32(ph / periodY));
      const tileCell = () => source ? slice(source, [0, 0, tileWidth, tileHeight]) : texture(tileWidth, tileHeight);
      // Native tiles sample the texture at each logical quad. A browser pattern
      // can rasterize a single cell at a rounded scale and repeat that result.
      if (columns * rows <= 256) {
        const field = create("g");
        const cell = tileCell();
        cell.setAttribute("id", id);
        defs.append(cell);
        for (let row = 0; row < rows; row++) {
          for (let column = 0; column < columns; column++) {
            field.append(create("use", { href: "#" + id,
              x: logicalX(f32(px + f32(column * periodX))), y: logicalY(f32(py + f32(row * periodY))) }));
          }
        }
        if (pw !== f32(columns * periodX) || ph !== f32(rows * periodY)) {
          if (source) maskSlice(field, [x, y, w, h]);
          else clip(field, w, h, x, y);
        }
        return field;
      }
      const canRasterize = !tilted && urlCache.get(resource.path) === url;
      if (canRasterize && !supportsTiledSvg.has(doc)) supportsTiledSvg.set(doc, canPaintEmbeddedHtml(doc));
      const bitmap = canRasterize && await supportsTiledSvg.get(doc) ? await decodeImage(url).catch(() => null) : null;
      // shortcut: Keep large tilted fields on vector patterns until repeated textures can be sampled under an affine transform.
      if (bitmap) {
        const pixels = source && density ? source.map((value, axis) => value * density[axis % 2]) : source;
        const tileKey = JSON.stringify([pixels, flip, smoothing]);
        if (!bitmap.tiles.has(tileKey)) bitmap.tiles.set(tileKey, tileTexture(doc, bitmap.image, pixels, flip, !smoothing).catch(() => null));
        const image = await bitmap.tiles.get(tileKey);
        if (image) {
          // CSS repeats at the destination scale. The SVG image keeps it drawable through viewport masks and copies.
          const href = previewSvgUrl(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
            `<foreignObject width="${w}" height="${h}"><div xmlns="http://www.w3.org/1999/xhtml" style="width:100%;height:100%;` +
            `background-image:url(${image});background-size:${tileWidth}px ${tileHeight}px;${smoothing ? "image-rendering:pixelated;" : ""}"/>` +
            "</foreignObject></svg>");
          return create("image", { x, y, width: w, height: h, href, preserveAspectRatio: "none", "data-fairy-tile-image": "" });
        }
      }
      const pattern = create("pattern", {
        id, x, y, width: tileWidth, height: tileHeight, patternUnits: "userSpaceOnUse",
        viewBox: [0, 0, tileWidth, tileHeight].join(" "), preserveAspectRatio: "none"
      });
      pattern.append(tileCell());
      defs.append(pattern);
      return create("rect", { x, y, width: w, height: h, fill: "url(#" + id + ")" });
    }

    const scale = imageOption(attrs.scale);
    const fields = csv(attrs.scale9grid ?? attrs.scale9Grid).map(Number);
    const grid = fields.length === 4 && fields.every(Number.isFinite) && (fields[2] || fields[3]) ? fields : [0, 0, 0, 0];
    const tileMask = Math.max(0, Math.trunc(numeric(attrs.gridTile)));
    if (filled) {
      // A native fill uses its own mesh before resource slicing or tiling.
      result.append(texture(width, height));
    } else if (scale === "tile") {
      result.append(await tile(null, [0, 0, f32(f32(width) * scaleX), f32(f32(height) * scaleY)],
        f32(iw * scaleX), f32(ih * scaleY)));
    } else if (scale === "9grid" && (width !== iw || height !== ih || tileMask !== 0)) {
      const [x, y, w, h] = grid;
      const { source: sourceX, target: pixelX, period: periodX } = sliceAxis(iw, width, x, w, flipX, scaleX);
      const { source: sourceY, target: pixelY, period: periodY } = sliceAxis(ih, height, y, h, flipY, scaleY);
      const targetX = pixelX.map(logicalX), targetY = pixelY.map(logicalY);
      const parts = [];
      for (let row = 0; row < 3; row++) {
        for (let col = 0; col < 3; col++) {
          const sourceW = sourceX[col + 1] - sourceX[col];
          const sourceH = sourceY[row + 1] - sourceY[row];
          const destW = targetX[col + 1] - targetX[col];
          const destH = targetY[row + 1] - targetY[row];
          if (!(destW > 0 && destH > 0)) continue;
          const source = [sourceX[col], sourceY[row], sourceW, sourceH];
          const target = [targetX[col], targetY[row], destW, destH];
          const tiled = (tileMask & tiledSliceBits[row * 3 + col]) !== 0;
          if (tiled) {
            const pixelWidth = f32(pixelX[col + 1] - pixelX[col]);
            const pixelHeight = f32(pixelY[row + 1] - pixelY[row]);
            const tileWidth = col === 1 ? periodX : pixelWidth;
            const tileHeight = row === 1 ? periodY : pixelHeight;
            if (tileWidth > 0 && tileHeight > 0) {
              parts.push(tile(source, [pixelX[col], pixelY[row], pixelWidth, pixelHeight], tileWidth, tileHeight));
            }
          } else parts.push(sourceW && sourceH ? slice(source, target) : sliceAtConstantUV(source, target));
        }
      }
      result.append(...await Promise.all(parts));
    } else {
      // At the original size, a non-tiled grid maps one-to-one to the texture.
      // One image avoids antialiasing where separate SVG viewports would meet.
      result.append(texture(width, height));
    }
    return result;
  }

  function clipImageFill(node, a, method, amount, width, height) {
    const origin = readXmlInt32(a.fillOrigin) ?? 0;
    if (amount === 0) return clip(node, 0, 0);
    if (method === "hz" || method === "vt") {
      const f32 = Math.fround;
      const ratio = f32(amount);
      if (ratio === 1) return;
      const horizontal = method === "hz";
      const extent = f32(horizontal ? width : height);
      const fromEnd = origin === 1;
      const span = f32(extent * ratio);
      const start = fromEnd ? f32(extent - span) : 0;
      // Match the Rect's far edge after FairyGUI adds the span in single precision.
      const length = f32(start + span) - start;
      if (horizontal) clip(node, length, f32(height), start, 0);
      else clip(node, f32(width), length, 0, start);
    } else {
      const clockwise = !no(imageOption(a.fillClockwise));
      const points = radialFillPoints(method, origin, amount, clockwise, width, height);
      if (!points.length) return clip(node, 0, 0);
      if (amount === 1) return;
      const id = nextId();
      const path = create("clipPath", { id, clipPathUnits: "userSpaceOnUse" });
      path.append(create("polygon", { points: points.map((point) => point.join(",")).join(" ") }));
      defs.append(path);
      node.setAttribute("clip-path", "url(#" + id + ")");
    }
  }

  function resizeBox(node, attrs, box, size) {
    const delta = size.map((value, axis) => value - box[axis + 2]);
    if (!delta.some(Boolean)) return;
    const offset = selfResizeOffset(node, attrs, delta);
    const pivot = flag(attrs.anchor) ? numbers(attrs.pivot, [0, 0]) : [0, 0];
    for (let axis = 0; axis < 2; axis++) {
      box[axis] += offset[axis] - pivot[axis] * delta[axis];
      box[axis + 2] = size[axis];
    }
  }

  function resizeTreeIndent(treeRow, entry) {
    if (treeRow && entry.raw.name === "indent") {
      resizeBox(entry.node, entry.a, entry.box, limitedSize([treeRow.indent, entry.box[3]], entry.a.restrictSize));
    }
  }

  function loaderGearSize(node, size, authored, sourceOwner, fittedOwner) {
    if (!sourceOwner) return size;
    const relations = nodesOf(node, "relation");
    if (relations.length !== 1 || attrsOf(relations[0]).target) return size;
    const rules = new Set(csv(attrsOf(relations[0]).sidePair).map(canonicalRelationRule));
    const relative = [rules.has("width-width%") && rules.has("center-center%"),
      rules.has("height-height%") && rules.has("middle-middle%")];
    return size.map((value, axis) => {
      const ratio = fittedOwner[axis] / sourceOwner[axis];
      // An instance's resize updates every native GearSize page by the current page's size delta.
      return relative[axis] && Number.isFinite(ratio) && ratio > .000001
        ? Math.max(0, authored[axis] + (value - authored[axis]) / ratio) : value;
    });
  }

  function fitLoader(a, width, height, natural, skeleton = false) {
    // The Editor stretches unknown XML fill names, while the Unity publisher writes FillType.None.
    const fill = skeleton ? skeletonFillModes.get(imageOption(a.fill)) ?? "none" : loaderFillModes.includes(a.fill) ? a.fill :
      a.fill === undefined || unityPlay ? "none" : "scaleFree";
    const enabled = skeleton ? flag : readXmlBoolean;
    const f32 = Math.fround;
    width = f32(width);
    height = f32(height);
    const [iw, ih] = natural.map((value) => f32(Math.max(0, value)));
    if (enabled(a.autoSize) && width === (iw || 50) && height === (ih || 30)) {
      return { x: 0, y: 0, width, height, scaleX: 1, scaleY: 1 };
    }
    const rw = iw > 0 ? f32(width / iw) : 1;
    const rh = ih > 0 ? f32(height / ih) : 1;
    let scaleX = 1;
    let scaleY = 1;
    if (fill === "scale") scaleX = scaleY = iw && ih ? Math.min(rw, rh) : iw ? rw : rh;
    else if (fill === "scaleMatchHeight") scaleX = scaleY = rh;
    else if (fill === "scaleMatchWidth") scaleX = scaleY = rw;
    else if (fill === "scaleFree") {
      scaleX = rw;
      scaleY = rh;
    } else if (fill === "scaleNoBorder") scaleX = scaleY = iw && ih ? Math.max(rw, rh) : iw ? rw : rh;
    if (enabled(a.shrinkOnly)) {
      scaleX = Math.min(1, scaleX);
      scaleY = Math.min(1, scaleY);
    }
    const drawnWidth = f32(iw * scaleX);
    const drawnHeight = f32(ih * scaleY);
    const align = skeleton ? imageOption(a.align) : a.align;
    const vAlign = skeleton ? imageOption(a.vAlign) : a.vAlign;
    const remainingX = f32(width - drawnWidth);
    const remainingY = f32(height - drawnHeight);
    // FairyGUI Editor floors centered offsets. Unity GLoader preserves fractional positions.
    const center = playing ? f32 : Math.floor;
    const x = align === "center" || skeleton && align === "1" ? center(remainingX / 2) : align === "right" || skeleton && align === "2" ? remainingX : 0;
    const y = vAlign === "middle" || skeleton && vAlign === "1" ? center(remainingY / 2) : vAlign === "bottom" || skeleton && vAlign === "2" ? remainingY : 0;
    return { x, y, width: drawnWidth, height: drawnHeight, scaleX, scaleY };
  }

  function movieTextureUrl(texture) {
    if (!movieTextures.has(texture)) {
      let raw = "";
      for (let offset = 0; offset < texture.bytes.length; offset += 16384) {
        raw += String.fromCharCode(...texture.bytes.subarray(offset, offset + 16384));
      }
      movieTextures.set(texture, "data:" + texture.mediaType + ";base64," + btoa(raw));
    }
    return movieTextures.get(texture);
  }

  async function drawMovie(entry, width, height, animate, key, opacity, straight) {
    const { a, movie, natural, resource, movieSeek, moviePlayback } = entry;
    const loader = entry.node.tag === "loader";
    const { x, y, width: w, height: h } = loader ? fitLoader(a, width, height, natural) : { x: 0, y: 0, width, height };
    const transform = "translate(" + [x, y].join(" ") + ")";
    const visual = create("g", { transform });
    if (!movie.frames.length || !w || !h) return { visual };
    const method = loader && imageFillMethod(a.fillMethod);
    if (method) clipImageFill(visual, a, method, imageFillRatio(a.fillAmount), w, h);
    const authoredFrame = a.frame === undefined ? undefined : clamp(Math.trunc(numeric(a.frame)), 0, movie.frames.length - 1);
    const useClock = animate && !movieSeek;
    const session = playing ? options.playSession ?? true : false;
    const previous = media.clocks.get(key);
    const sameClock = useClock && previous?.movie === movie && previous.session === session;
    const observed = playing && useClock && observedMovies.get(key);
    const sample = observed && observed.path === resource.path && Number.isInteger(observed.frame) &&
      observed.frame >= 0 && observed.frame < movie.frames.length ? observed : undefined;
    const inherited = sameClock && (moviePlayback ? previous.playback !== undefined
      : sample ? previous.observed === sample
        : !previous.playback && !previous.observed && previous.authoredFrame === authoredFrame);
    let live;
    if (useClock && moviePlayback) {
      const prior = inherited ? previous.playback : undefined;
      const { tracks, ...source } = moviePlayback;
      const commands = moviePlaybackCommands(tracks, prior?.through);
      live = { ...applyJtaPlayCommands(movie, prior, source, commands, loader), through: playTime };
    }
    const moviePlaying = sample ? sample.at !== undefined : live?.playing ?? !no(a.playing);
    const active = useClock && options.animateMovies !== false && moviePlaying && movie.frames.length > 1 &&
      !doc.defaultView?.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    const clock = live?.clock ?? (inherited ? previous.clock : sample ? restoreJtaPlayback(movie, sample,
      active ? movieElapsed(sample.at) : 0)
      : movieSeek ? createJtaTimelinePlayback(movie, movieSeek.frame, movieSeek.steps)
      : createJtaPlayback(movie, authoredFrame ?? 0));
    let straightUrls, artwork;
    if (straight) {
      straightUrls = new Map();
      const frames = active || inherited ? movie.frames : [movie.frames[clock.frame]];
      for (const { textureIndex } of frames) {
        const texture = movie.textures[textureIndex];
        if (!texture || straightUrls.has(texture)) continue;
        if (!straightMovieTextures.has(texture)) straightMovieTextures.set(texture, texture.mediaType === "image/jpeg" ? movieTextureUrl(texture)
          : straightPngUrl(texture.bytes).catch(() => null));
        const url = await straightMovieTextures.get(texture);
        if (!url) {
          issue("straight-movie-frame", t("None kipi için MovieClip dokusu okunamadı.", "Could not read the MovieClip texture for None mode."), entry.node);
          straightUrls = null;
          break;
        }
        straightUrls.set(texture, url);
      }
      if (straightUrls) artwork = create("g", { transform, "clip-path": visual.getAttribute("clip-path") });
    }
    const layers = [];
    for (const layer of [visual, artwork]) {
      if (!layer) continue;
      const image = create("image", { preserveAspectRatio: "none", "image-rendering": no(resource.attrs?.smoothing) ? "pixelated" : undefined });
      layer.append(image);
      filterImage(layer, a, layer === artwork ? 1 : opacity, layer === artwork);
      layers.push(image);
    }
    let index = -1;
    const [sx, sy] = [w / (movie.bounds.width || 1), h / (movie.bounds.height || 1)];
    function show(frameIndex) {
      if (index === frameIndex) return;
      index = frameIndex;
      const frame = movie.frames[index];
      const texture = movie.textures[frame.textureIndex];
      // FillMesh uses the frame's UV region across the entire fitted rectangle.
      const geometry = method ? [0, 0, w, h] : [(frame.x - movie.bounds.left) * sx, (frame.y - movie.bounds.top) * sy,
        frame.width * sx, frame.height * sy];
      for (const [layerIndex, image] of layers.entries()) {
        image.setAttribute("visibility", texture ? "visible" : "hidden");
        if (!texture) continue;
        image.setAttribute("href", layerIndex ? straightUrls.get(texture) : movieTextureUrl(texture));
        for (const [axis, attr] of ["x", "y", "width", "height"].entries()) image.setAttribute(attr, geometry[axis]);
      }
    }
    if (useClock) {
      const timing = active && (inherited && previous.clock === clock && previous.timing || {});
      const state = { movie, authoredFrame, session, clock, playback: live, observed: sample, timing };
      let recoveredAt = inherited ? previous.recoveredAt : undefined;
      let recover = inherited && previous.recover;
      nextMovieClocks.set(key, state);
      const checkpoint = (at) => ({ path: resource.path, ...clock.snapshot(), ...(active && { at }) });
      movieDraws.push({
        paint: () => {
          if (timing) timing.last ??= movieNow();
          if (live) {
            const previousSample = inherited && previous.movieSample;
            // A free-running clip should not change the live scene on every animation frame.
            state.movieSample = previousSample && previous.clock === clock && (previousSample.at !== undefined) === active
              ? previousSample : checkpoint(active ? movieEpoch() : undefined);
          }
          show(clock.frame);
        },
        // GMovieClip uses Unity unscaled time, while a stock GLoader's clip uses scaled time.
        tick: active ? (time) => {
          // An SVG redraw can reuse the movie clock between two animation callbacks.
          const elapsed = Math.max(0, time - timing.last);
          timing.last = time;
          show(clock.advance(loader ? elapsed : Math.min(100, elapsed)));
          if (live && (elapsed > 100 || recover) && options.onObservationChange) {
            const at = movieEpoch();
            // A stalled presenter may have advanced only one frame while the viewer kept playing.
            recover = at - (recoveredAt ?? -Infinity) < 1000;
            state.recover = recover;
            if (!recover) {
              recoveredAt = state.recoveredAt = at;
              state.movieSample = checkpoint(at);
              options.onObservationChange();
            }
          }
        } : undefined,
      });
    }
    show(clock.frame);
    return { visual, artwork };
  }

  function drawSkeleton(entry, width, height, animate, key, opacity) {
    const { a, skeleton, natural, resource, animationSeek } = entry;
    const { model, pages } = skeleton;
    const imageShader = usesImageShader(resource);
    const { x, y, scaleX, scaleY } = natural.every((axis) => axis > 0) ? fitLoader(a, width, height, natural, true)
      : { x: 0, y: 0, scaleX: 1, scaleY: 1 };
    const inner = create("g", { transform: "translate(" + numbers(resource.attrs?.anchor, [0, 0]).join(" ") + ")" });
    const result = create("g", {
      transform: `translate(${x} ${y}) scale(${scaleX} ${scaleY})`, "data-fairy-skeleton": resource.kind, "pointer-events": "none",
    });
    const colorMatrix = fairyColorMatrix(a, { keepIdentity: true });
    if (colorMatrix) {
      // A native ColorFilter captures the wrapped skeleton before the viewport clips it.
      applyColorMatrix(result, colorMatrix);
      rectangularPaintBoundaries.set(result, natural);
    } else if (!imageShader) {
      result.setAttribute("data-fairy-rect-exempt", "");
      rectangularClipExempt.add(result);
      hasClipExemptArtwork = true;
    }
    result.append(inner);
    const tint = colorChannels(a.color)?.slice(0, 3).map((channel) => channel / 255);
    const animationName = a.animationName ?? "";
    const spine = resource.kind === "spine";
    const skinName = !spine && playing && catalog?.engine?.toLowerCase() === "unity" ? undefined : a.skinName;
    const duration = Object.hasOwn(model.animations, animationName) ? model.animations[animationName] : 0;
    const paused = no(a.playing);
    const observed = playing && animate && !options.transition && observedSkeletons.get(key);
    const sample = observed && observed.path === resource.path && observed.animation === animationName &&
      Number.isFinite(observed.time) && observed.time >= 0 ? observed : undefined;
    const advance = animate && !animationSeek && options.animateMovies !== false && !paused && duration > 0 &&
      (!sample || sample.at !== undefined) && !doc.defaultView?.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    const loop = flag(a.loop);
    const session = playing ? options.playSession ?? true : false;
    const previous = media.clocks.get(key);
    const sameClip = previous?.model === model && previous.animationName === animationName && previous.session === session;
    const resumed = sameClip && !previous.manual && previous.observed === sample && (spine || !previous.paused && previous.loop === loop);
    const elapsed = animationSeek ? animationSeek.milliseconds / 1000 : 0;
    // Clearing a Spine track in the editor leaves the displayed pose in place.
    const retained = animationSeek && spine && !animationName && previous?.model === model && previous.session === session ? previous : undefined;
    const poseAnimation = retained?.poseAnimation ?? animationName;
    const sampledAt = sample && !resumed && advance ? movieNow() : undefined;
    const playbackTime = (time) => loop ? time % duration : Math.min(duration, time);
    let time = resumed ? previous.phase.time : 0;
    if (sample && !resumed) {
      time = advance ? playbackTime(sample.time + Math.max(0, movieElapsed(sample.at)) / 1000) : sample.time;
    }
    else if (retained) time = retained.phase.time;
    else if (spine && duration > 0 && elapsed > 0) {
      const end = Math.fround(duration);
      time = Math.min(end, Math.fround(elapsed));
      if (loop && time === end) time = 0;
    }
    else if (!sample && (paused || animationSeek)) time = skeletonFrameTime(model, resource.kind, animationName, a.frame);
    const phase = advance && resumed && previous.phase.last !== undefined && previous.loop === loop ? previous.phase
      : { time, last: sampledAt };
    const clock = { model, animationName, session, paused, loop,
      manual: Boolean(animationSeek), poseAnimation, phase, observed: sample };
    const slots = [];
    const masks = [];
    let paintedTime;
    function paint() {
      if (paintedTime === phase.time) return;
      paintedTime = phase.time;
      let samples;
      try {
        samples = model.sample({ animationName: poseAnimation, skinName, time: phase.time, loop: loop && (spine || !paused) });
      } catch (error) {
        issue("skeleton-pose", (resource.name || resource.path) + " · " + error.message, entry.node);
        return false;
      }
      // shortcut: isolated SVG faces are expensive during playback; use indexed rasterization before enabling this for moving meshes.
      const combineStaticFaces = plusLighter && (!advance || !loop && phase.time >= duration);
      let index = 0, maskIndex = 0;
      let activeClip, activeMask;
      for (const sample of samples) {
        const additive = sample.blend === "additive";
        // FairyGUI/Image multiplies by the zero vertex alpha of PMA additive slots.
        const texture = pages.get(sample.page);
        if (!texture || imageShader && additive) continue;
        let slot = slots[index++];
        if (!slot) {
          const group = create("g");
          inner.append(group);
          slot = { group, patches: [], combinesCoverage: false };
          slots.push(slot);
        }
        if (sample.clip !== activeClip) {
          activeClip = sample.clip;
          activeMask = undefined;
          if (activeClip) {
            activeMask = masks[maskIndex];
            if (!activeMask) {
              const id = nextId();
              const path = create("clipPath", { id });
              const outline = create("polygon");
              path.append(outline);
              defs.append(path);
              activeMask = masks[maskIndex] = { outline, reference: "url(#" + id + ")" };
            }
            maskIndex++;
            activeMask.outline.setAttribute("points", activeClip.map(point => point.join(",")).join(" "));
          }
        }
        const mask = activeMask?.reference;
        if (mask !== slot.mask) {
          if (mask) slot.group.setAttribute("clip-path", mask);
          else slot.group.removeAttribute("clip-path");
          slot.mask = mask;
        }
        if (slot.hidden) {
          slot.hidden = false;
          slot.group.removeAttribute("display");
        }
        const alpha = (sample.alpha ?? 1) * opacity;
        if (slot.alpha !== alpha) {
          slot.alpha = alpha;
          slot.group.setAttribute("opacity", alpha);
        }
        // The Editor uses the atlas material for Multiply and Screen slots.
        if (slot.additive !== additive) {
          slot.additive = additive;
          slot.group.style.mixBlendMode = additive ? "plus-lighter" : "";
        }
        const light = linear ? [0, 1, 2].map(channel => toLinearColor((sample.color?.[channel] ?? 1) * (tint?.[channel] ?? 1))) : sample.color;
        const dark = imageShader ? undefined : linear ? sample.dark?.map(toLinearColor) : sample.dark;
        const color = skeletonColorMatrix(light, dark, linear ? undefined : tint);
        if (color) {
          if (!slot.color) {
            const id = nextId();
            const filter = create("filter", { id, "color-interpolation-filters": "sRGB" });
            slot.color = create("feColorMatrix", { type: "matrix" });
            if (linear) filter.append(createColorTransfer(create, "linear"));
            filter.append(slot.color);
            defs.append(filter);
            slot.filter = "url(#" + id + ")";
          }
          const values = color.join(" ");
          if (slot.colorValues !== values) {
            slot.colorValues = values;
            slot.color.setAttribute("values", values);
          }
        }
        if (Boolean(color) !== slot.tinted) {
          slot.tinted = Boolean(color);
          if (color) slot.group.setAttribute("filter", slot.filter);
          else if (linear) applyColorMatrix(slot.group, undefined, true);
          else if (slot.color) slot.group.removeAttribute("filter");
        }
        let patchIndex = 0;
        for (const { points, matrix } of skeletonPatches(sample)) {
          const atlasClip = points.length === 3;
          let patch = slot.patches[patchIndex++];
          if (!patch) {
            const id = nextId();
            const clip = create("clipPath", { id });
            const outline = create("polygon");
            const wrapper = create("g");
            const image = create("image", { preserveAspectRatio: "none" });
            clip.append(outline);
            defs.append(clip);
            wrapper.append(image);
            if (slot.combinesCoverage) wrapper.style.mixBlendMode = "plus-lighter";
            slot.group.append(wrapper);
            patch = { outline, wrapper, image, reference: "url(#" + id + ")" };
            slot.patches.push(patch);
          }
          if (patch.atlasClip !== atlasClip) {
            const target = atlasClip ? patch.image : patch.wrapper;
            if (patch.atlasClip !== undefined) {
              const previous = atlasClip ? patch.wrapper : patch.image;
              previous.removeAttribute("clip-path");
            }
            target.setAttribute("clip-path", patch.reference);
            patch.atlasClip = atlasClip;
            patch.points = undefined;
          }
          if (patch.texture !== texture) {
            patch.texture = texture;
            for (const name of ["href", "width", "height"]) patch.image.setAttribute(name, texture[name]);
            patch.image.setAttribute("image-rendering", texture.smoothing ? "auto" : "pixelated");
          }
          if (patch.hidden) {
            patch.hidden = false;
            patch.wrapper.removeAttribute("display");
          }
          // The image transform carries a triangle's atlas outline with it as the mesh deforms.
          const axis = atlasClip ? 2 : 0;
          if (!patch.points || !points.every((point, index) =>
            point[axis] === patch.points[index][axis] && point[axis + 1] === patch.points[index][axis + 1])) {
            patch.points = points;
            patch.outline.setAttribute("points", points.map((point) => `${point[axis]},${point[axis + 1]}`).join(" "));
          }
          const transform = "matrix(" + matrix.join(" ") + ")";
          if (patch.transform !== transform) {
            patch.transform = transform;
            patch.image.setAttribute("transform", transform);
          }
        }
        const combinesCoverage = Boolean(combineStaticFaces && patchIndex > 1 && canCombineSkeletonPatches(sample));
        if (combinesCoverage !== slot.combinesCoverage) {
          // Add disjoint face coverage before applying the attachment's opacity, tint and blend.
          slot.combinesCoverage = combinesCoverage;
          slot.group.style.isolation = combinesCoverage ? "isolate" : "";
          for (const { wrapper } of slot.patches) wrapper.style.mixBlendMode = combinesCoverage ? "plus-lighter" : "";
        }
        for (; patchIndex < slot.patches.length; patchIndex++) {
          const patch = slot.patches[patchIndex];
          if (!patch.hidden) {
            patch.hidden = true;
            patch.wrapper.setAttribute("display", "none");
          }
        }
      }
      for (; index < slots.length; index++) {
        const slot = slots[index];
        if (!slot.hidden) {
          slot.hidden = true;
          slot.group.setAttribute("display", "none");
        }
      }
    }
    if (paint() === false) return playing ? result : placeholder(width, height);
    if (animate) {
      const publish = playing && !observation && !options.transition;
      const checkpoint = (at) => ({ path: resource.path, animation: animationName, time: phase.time, ...(at !== undefined && { at }) });
      nextMovieClocks.set(key, clock);
      if (advance || publish) movieDraws.push({
        paint() {
          if (advance) phase.last ??= movieNow();
          if (publish) {
            const running = advance && (loop || phase.time < duration);
            const prior = sameClip && previous.skeletonSample;
            clock.skeletonSample = prior && (running ? phase === previous.phase && prior.at !== undefined
              : prior.at === undefined && prior.time === phase.time) ? prior : checkpoint(running ? movieEpoch() : undefined);
          }
          return paint();
        },
        tick: advance ? (now) => {
          phase.time = playbackTime(phase.time + Math.max(0, now - phase.last) / 1000);
          phase.last = now;
          if (paint() === false) return false;
          if (loop || phase.time < duration) return true;
          if (publish && clock.skeletonSample.at !== undefined) {
            clock.skeletonSample = checkpoint();
            options.onObservationChange?.();
          }
          return false;
        } : undefined,
      });
    }
    return result;
  }

  function placeholder(width, height) {
    return create("rect", { width, height, fill: "transparent", stroke: linear ? sceneColor("#8392a2") : "#8392a2", "stroke-dasharray": "4 4" });
  }

  function setProps(effective, extra, tag) {
    if (!extra) return;
    for (const key of ["text", "color", "strokeColor", "fontSize", "prompt"]) {
      if (extra[key] !== undefined) effective[key] = extra[key];
    }
    if (extra.icon !== undefined) effective[tag === "image" ? "customPreviewIcon" : "url"] = extra.icon;
  }

  function useTransitionTracks(attrs, tracks, node, zone, textScope) {
    let shakeX = 0, shakeY = 0;
    let textFrame;
    for (const { name, items, time, active, began, manual } of tracks ?? []) {
      sampleTransition(attrs, items, time, (item) => issue("transition-preview", t("Geçiş yaklaşık veya desteklenmiyor: ", "Transition item is approximated or unsupported: ") + item.type, node), {
        ...zone, shakeSeed: manual ? 0 : Math.floor((began ?? 0) * 1e3),
        // A Text keyframe makes a single write per playback pass, including same-value writes.
        onText: textScope === undefined ? undefined : (order) => {
          textFrame = JSON.stringify([textScope, name, manual ? null : Math.round((began ?? 0) * 1e6), order]);
        },
      });
      if (active && attrs.shakeOffset) {
        shakeX += attrs.shakeOffset[0];
        shakeY += attrs.shakeOffset[1];
      }
      if (attrs.positionPercent && items.some((item) => item.type === "XY" && time >= item.start)) attrs.positionPercent = false;
    }
    if (shakeX || shakeY) attrs.shakeOffset = [shakeX, shakeY];
    else delete attrs.shakeOffset;
    return textFrame;
  }

  function inputValueText(value, password, template = false) {
    const raw = String(value ?? "");
    const text = template ? expandTextTemplate(raw) : raw;
    return password ? text.replace(/[^\n]/gu, "*") : text;
  }

  async function prepareTextRuns(node, attrs, drawImages = true, editing = false) {
    const input = inputText(node, attrs);
    const value = inputValueText(attrs.text, input && flag(attrs.password), flag(attrs.vars) && (!input || !playing));
    const showPrompt = input && !value && !editing;
    const text = showPrompt ? String(attrs.prompt ?? "") : value;
    const ubb = showPrompt || !input && flag(attrs.ubb);
    const rich = node.tag === "richtext";
    if (!ubb && !rich) return [{ text, style: {} }];
    const runs = styledRuns(text, ubb, rich, rich || showPrompt);
    // Unity applies inline size and color using the text field's own font face.
    const formats = unityText ? [] : [...new Set(runs.map(({ style }) => style))].filter(({ font }) => font)
      .map(async (style) => { style.family = await fontFor(style.font, node); });
    const pictures = runs.filter(({ image }) => image).map(async ({ image }) => {
      const resource = index.url(image.src);
      const href = resource && (resource.kind === "image" || imageTypes.has(fileExtension(resource))) ? hrefFor(resource, node) : "";
      const natural = href ? await imageSize(resource, node) : [0, 0];
      if (image.src && !href) issue("rich-image-resource", t("Metin içi görsel bulunamadı: ", "Inline image unavailable: ") + image.src, node);
      const width = inlineImageExtent(image.width, natural[0], 5);
      const height = inlineImageExtent(image.height, natural[1], 10);
      const visual = drawImages && href && natural.every(Boolean) && width && height
        ? await picture(await pictureTexture(resource, natural, node), width, height, {}) : null;
      Object.assign(image, { visual, width, height });
    });
    await Promise.all([...formats, ...pictures]);
    return runs;
  }

  async function prepareCaptionRuns(node, attrs, shownRuns, context, prompt = false, propertyValues) {
    const field = prompt ? "prompt" : "text";
    const shown = inputValueText(attrs[field], false);
    const variants = new Set([inputValueText(attrsOf(node)[field], false)]);
    for (const { attrs: gear } of prompt ? [] : nodesOf(node, "gearText")) {
      for (const value of [gear.default, ...(gear.values?.split("|") ?? [])]) if (value !== undefined) {
        variants.add(inputValueText(value, false));
      }
    }
    for (const { value } of propertyValues ?? []) variants.add(inputValueText(value, false));
    context.previousCaptionText ??= responsiveHistory(context.previousResponsive).captions;
    for (const value of context.previousCaptionText.get(node.key) ?? []) variants.add(value);
    if (shownRuns) variants.delete(shown);
    else variants.add(shown);
    const prepared = await Promise.all([...variants].filter((value) => /[<\[\\&]/.test(value)).map(async (value) =>
      [value, await prepareTextRuns(node, { ...attrs, text: "", [field]: value }, false)]));
    return new Map([[shown, shownRuns], ...prepared]);
  }

  function measureTextLayout(attrs, box, font, runs, input) {
    // Device profiles change the available space. Measure the text in the same design units on each profile.
    const editorMetrics = editorFontMetrics(attrs.fontSize);
    return fairyTextLayout(runs, attrs, {
      width: box[2], height: box[3], input, published: playing,
      allowFontFallback: !editorMetrics,
      editorSystemFont: unityText && editorMetrics && !externalFonts.has(font),
      bitmapFor: bitmapFonts.size ? (style) => bitmapFonts.get(style.family ?? font) : undefined,
      externalFontFor: (editorDefaultFace || trueTypeGeometry.size) ? (style) => {
        const family = style.family ?? font;
        if (editorDefaultFace?.family === family) return editorDefaultFace;
        const face = trueTypeGeometry.get(family);
        return face?.editorSmooth && face.advance ? face : undefined;
      } : undefined,
      hasGlyph: fontCoverage.size ? (character, style) => fontCoverage.get(style.family ?? font)?.(character.codePointAt(0)) : undefined,
      measure(character, pixels, style) {
        const family = style.family ?? font;
        const key = canvasFont(family, pixels, style.bold || flag(attrs.bold), style.italic || flag(attrs.italic));
        const advance = fontAdvances.get(family);
        if (advance) {
          if (!glyphWidths.has(key)) glyphWidths.set(key, new Map());
          const widths = glyphWidths.get(key);
          if (!widths.has(character)) widths.set(character, advance(character.codePointAt(0), pixels));
          const width = widths.get(character);
          if (width !== undefined) return width;
        }
        return measureBrowserText?.(key, character).width ?? pixels * .54;
      },
    });
  }

  function textGeometry(node, attrs, box, font, runs, fixed = false) {
    const input = inputText(node, attrs);
    const layout = measureTextLayout(attrs, box, font, runs, input);
    // Native Height keeps the initial bounds of an empty caption for relations.
    const emptyCaption = !input && !attrsOf(node).text && layout.textHeight === 0;
    const inputDisplay = input && ["both", "height"].includes(layout.mode) ? layout.suggestedSize : undefined;
    if (!inputDisplay && !fixed && (layout.mode === "both" || layout.mode === "height" && !emptyCaption)) {
      const next = limitedSize(layout.suggestedSize, attrs.restrictSize);
      if (layout.mode === "height") next[0] = box[2];
      resizeBox(node, attrs, box, next);
    }
    // A Play text mesh can reflow independently of the bounds used by Relations.
    const displaySize = inputDisplay ?? (unityPlay && !input && (layout.mode === "both" ||
      layout.mode === "height" && !emptyCaption) ? layout.suggestedSize : undefined);
    const [width, height] = displaySize ?? box.slice(2);
    const family = attrs.font || defaultFont;
    const editor = editorFontMetrics(attrs.fontSize);
    const externalDefault = editor && (!family || family === "_sans" || family === "UIDefault");
    // The editor uses software bold for its packaged fonts and built-in default face.
    const projection = projectFairyText(layout, attrs, width, height, input, (style) =>
      (editor || !trueTypeGeometry.has(style.family ?? font)) &&
      (style.family ? externalFonts.has(style.family) : externalDefault || externalFonts.has(font)));
    return { fontSize: layout.fontSize, lineHeight: layout.lineHeight, spacing: layout.spacing,
      textWidth: layout.textWidth,
      passwordAdvance: input && flag(attrs.password) ? layout.glyph("*", {}).advance : undefined,
      bitmap: layout.bitmap, canDecorate: layout.canDecorate, displaySize, sourceRuns: runs, ...projection };
  }

  function reflowContainer(entry, extents) {
    const fit = entry.containerFit;
    const [width, height] = extents;
    if (!fit || width === fit.width) return extents;
    // Measure only the height change caused by the new width.
    const previous = fit.measure([fit.width, height], [fit.width])[1];
    const measured = fit.measure([width, height], [width])[1];
    const next = limitedSize([width, height + measured - previous], entry.a.restrictSize);
    return [width, Math.max(1, next[1])];
  }

  function reflowLayout(entry, fixed) {
    if (entry.text) entry.text = textGeometry(entry.node, entry.a, entry.box, entry.font, entry.textRuns, fixed);
    // Unity absorbs the nested size callback while this instance handles its width Relation.
    if (entry.containerFit && !unityPlay) resizeBox(entry.node, entry.a, entry.box, reflowContainer(entry, entry.box.slice(2)));
  }

  const constructionSizesByResource = new WeakMap();
  const containerRelationsByTemplate = new WeakMap();
  function relationConstructionSize(contents, source, context) {
    const measure = async () => {
      const fit = await prepareContainerMeasure(contents, source, context.lineage, { construction: true,
        scrollKey: "@source/" + contents.path });
      return fit?.(source) ?? source;
    };
    // Recursive construction retains its own lineage for the existing circular-resource guard.
    if (context.construction) return measure();
    if (!constructionSizesByResource.has(contents.root)) constructionSizesByResource.set(contents.root, measure());
    return constructionSizesByResource.get(contents.root);
  }

  async function prepareContainerMeasure(contents, size, lineage, instanceOptions) {
    const { path } = contents;
    const root = playing ? publishedGroupSource(contents.root) : contents.root;
    if (lineage.length >= 25 || lineage.includes(path)) return null;
    if (!containerRelationsByTemplate.has(root)) {
      const display = nodesOf(nodeOf(root, "displayList"));
      const targets = containerRelationTargets(root, display);
      containerRelationsByTemplate.set(root, { display, targets });
    }
    const { display, targets } = containerRelationsByTemplate.get(root);
    if (!targets.size) return null;
    const { construction } = instanceOptions;
    const measureOptions = construction ? instanceOptions : playComponentOptions(root, path, instanceOptions);
    const { inspected, context } = setupComponent(root, measureOptions, false);
    context.previousResponsive = measureOptions.previousResponsive;
    context.lineage = [...lineage, path];
    context.scrollKey = instanceOptions.scrollKey;
    context.sourceSize = numbers(attrsOf(root).size, size);
    context.construction = construction;
    context.transient = construction || instanceOptions.transient;
    context.relationTargets = siblingRelationTargets(display.filter((node) => targets.has(attrsOf(node).id)));
    context.previousLoaderSizes = measureOptions.previousLoaderSizes;
    context.observedLoaderSizes = new Map(observedLoaderSizes.get(instanceOptions.scrollKey));
    context.measuringGears = true;
    const entries = (await Promise.all(display.filter((node) => targets.has(attrsOf(node).id))
      .map((node) => recognize(node, path, context, inspected.content, false, null, size)))).filter(Boolean);
    if (!current()) return null;
    const instanceAttrs = attrsOf(instanceOptions.instance);
    const constructionSizes = new Map();
    let hasSizeDriver = false;
    if (instanceOptions.instance?.tag === "component" && instanceAttrs.size) {
      const gearTargets = entries.filter(({ node }) => nodeOf(node, "gearSize"));
      hasSizeDriver = gearTargets.length > 0 || entries.some(({ caption }) => caption?.propertyValues?.gearText || caption?.propertyValues?.fontSize);
      if (gearTargets.length) {
        const variables = cfg.CustomProperties ?? {};
        const bindings = instanceControllerBindings(instanceOptions.instance, root);
        const constructionPages = (overrides) => controllerState(root, new Map(), branch, undefined, undefined, undefined,
          variables, undefined, undefined, undefined, true, overrides).state;
        const defaults = constructionPages();
        const authored = bindings.length ? constructionPages(bindings) : defaults;
        for (const entry of gearTargets) {
          const original = entry.source.slice(2);
          const before = numbers(gearAppearance(entry.node, defaults, entry.raw).effective.size, original);
          const after = numbers(gearAppearance(entry.node, authored, entry.raw).effective.size, original);
          const gearChanged = before.some((extent, axis) => extent !== after[axis]);
          if (gearChanged || before.some((extent, axis) => extent !== original[axis])) {
            constructionSizes.set(entry.raw.id, { priorGearSize: before, gearChanged });
          }
        }
      }
      for (const entry of entries) {
        if (!entry.text) continue;
        const props = objectProperties(inspected.content, entry.node);
        const changedText = props?.text !== undefined && props.text !== entry.raw.text;
        const changedFontSize = props?.fontSize !== undefined && numeric(props.fontSize) !== numeric(entry.raw.fontSize ?? common.fontSize) ||
          props?.propertyValues?.fontSize?.some(({ value }) => numeric(value) !== numeric(entry.raw.fontSize ?? common.fontSize));
        if (!changedText && !changedFontSize) continue;
        const mode = entry.a.autoSize || "both";
        if (mode === "both" || mode === "height") constructionSizes.set(entry.raw.id, {
          ...constructionSizes.get(entry.raw.id), captionAxes: mode === "both" ? 3 : 2,
        });
      }
    }
    const measured = new Map();
    const requests = new Map();
    const sizingRules = nodesOf(root, "relation").filter(({ attrs }) => attrs.target).flatMap(relation =>
      relationRuleList(relation).rules.filter(Boolean));
    const eventDriven = sizingRules.some(trailingContainerEdge) ||
      entries.some(({ caption, node, raw }) => caption || node.tag === "group" && groupLayoutAxis(raw) !== null);
    const measuredAxes = new Set(sizingRules.map(({ axis }) => axis));
    const observedSize = new Map(observedLayouts.get(instanceOptions.scrollKey)).get(root.key)?.slice(2);
    function measure(extent, fixedSize = [], duringConstruction = false) {
      const constructed = duringConstruction && constructionSizes.size ? constructionSizes : undefined;
      const placedSize = duringConstruction && hasSizeDriver;
      const key = extent.join(",") + ":" + fixedSize.join(",") + (constructed || placedSize ? ":construction" : "");
      if (!measured.has(key)) {
        let result;
        const fixedMeasurement = fixedSize.some((value, axis) => value !== undefined && measuredAxes.has(axis));
        if (observedSize && !construction && fixedSize.every((value, axis) => value === undefined || value === observedSize[axis])) {
          result = observedSize;
        } else if ((placedSize || eventDriven && !duringConstruction) && !instanceOptions.treeRow && !fixedMeasurement) {
          const input = placedSize ? numbers(instanceAttrs.size, extent) : extent;
          const requested = input.map((value, axis) => !placedSize && measuredAxes.has(axis) ? size[axis] : fixedSize[axis] ?? value);
          result = controllerResponsiveRelations(entries, context.sourceSize, requested,
            { ...context, placedSize, placedLimits: instanceAttrs.restrictSize }, playing && !construction,
            measureOptions.previousResponsive, root, playTime)?.containerSize;
          if (result) requests.set(result.join(","), { size: requested, placedSize });
        }
        measured.set(key, result ?? sizeFromContainerRelations(root, entries, context.sourceSize, extent, issue, reflowLayout,
          fixedSize, instanceOptions.treeRow && ((entry) => resizeTreeIndent(instanceOptions.treeRow, entry)), constructed));
      }
      return measured.get(key);
    }
    measure.requests = requests;
    return measure;
  }

  async function intrinsicGearSize(node, raw, source, template) {
    if (node.tag === "component") return numbers(template.size, [0, 0]);
    if (isSkeletonLoader(node.tag) && flag(raw.autoSize)) {
      const { width, height } = index.url(raw.url)?.attrs ?? {};
      const size = numbers([width, height], [0, 0]);
      return size.every((axis) => axis > 0) ? size : [0, 0];
    }
    const resource = node.tag === "loader" ? index.url(raw.url) : source;
    if (node.tag === "loader" && resource?.kind === "component") {
      const loaded = await readComponent(resource, node);
      return numbers(attrsOf(loaded?.root).size, [0, 0]);
    }
    if (fileExtension(resource) === "jta") {
      const movie = await readMovie(resource, node);
      if (movie) return [movie.bounds.width, movie.bounds.height];
    }
    if (resource && (imageTypes.has(fileExtension(resource)) || resource.kind === "image")) return imageSize(resource, node);
    return [0, 0];
  }

  async function gearMotion(node, path, context, raw, source, template) {
    const tweening = (node.children ?? []).filter(({ tag, attrs }) =>
      tweenableGears.has(tag) && flag(attrs?.tween) && context.state.has(attrs.controller));
    if (!tweening.length) return undefined;
    const baseSize = tweening.some(({ tag }) => tag === "gearSize") && numbers(raw.size, [NaN, NaN]).some(Number.isNaN)
      ? await intrinsicGearSize(node, raw, source, template) : [0, 0];
    const extension = nodesOf(node).find(({ tag }) => ["Button", "Label", "ComboBox"].includes(tag));
    const colorAttribute = node.tag === "graph" ? "fillColor" : "color";
    const defaultColor = textTags.has(node.tag) ? common.textColor ?? "#000000" : attrsOf(extension).titleColor ?? raw.color;
    return {
      sourceSize: context.sourceSize, colorAttribute, baseColor: colorChannels(defaultColor) ?? [255, 255, 255, 1], baseSize,
      pageChanges: context.pageChanges,
      sample(tag, attrs, page, target, base) {
        const key = JSON.stringify([context.scrollKey, path, node.key, tag, attrs.controller]);
        const observed = observedGears.get(key);
        if (observed) return observed;
        let previous = releasedLoaderScope(context.scrollKey) ? undefined : previousGears?.get(key);
        if (previous && base) {
          for (const intermediate of context.pageChanges.get(attrs.controller).slice(0, -1)) {
            const appearance = { ...base };
            applyGearPage(tag, attrs, intermediate, node.tag, appearance);
            previous = tweenGear(previous, gearTweenChannels(tag, appearance, this), intermediate, attrs, playTime).state;
          }
        }
        const { state, sample } = tweenGear(previous, target, page, attrs, playTime);
        if (!context.measuringGears) {
          nextGears.set(key, state);
          if (sample && !context.detached) visibleGears.set(key, { sample, displayLock: Boolean(state.clock?.displayLock) });
          metadata.animating ||= Boolean(state.clock);
        }
        return { sample, displayLock: state.clock?.displayLock };
      },
    };
  }

  async function recognize(node, path, context, content, isRoot, tracks, ownerSize) {
    const declared = attrsOf(node);
    const source = ["image", "component", "movieclip", "jta"].includes(node.tag) ? index.source(declared, path) : null;
    const instanceDefinition = node.tag === "component" ? await readComponent(source, node) : null;
    if (!current()) return null;
    const template = attrsOf(instanceDefinition?.root);
    const raw = instanceDefinition ? {
      ...declared,
      pivot: declared.pivot ?? template.pivot,
      anchor: declared.anchor ?? (declared.pivot === undefined ? template.anchor : undefined),
      restrictSize: declared.restrictSize ?? template.restrictSize,
    } : declared;
    const motion = playing && !context.transient ? await gearMotion(node, path, context, raw, source, template) : undefined;
    if (!current()) return null;
    const observedLook = observedGears.size ? observedGears.get(groupLookKey(context.scrollKey, path, node.key)) : undefined;
    const groupLook = observedLook?.sample?.length === 4 ? observedLook : context.groupLooks?.get(node.key);
    const fallbackProps = objectProperties(content, node);
    const propertyValues = fallbackProps?.propertyValues;
    const { effective: a, shown } = gearAppearance(node, context.state, raw, motion, groupLook, propertyValues);
    const input = inputText(node, a);
    // The Editor keeps InputText's authored box in Both mode. The published input can auto-size.
    if (input && !playing && (!a.autoSize || a.autoSize === "both")) a.autoSize = "none";
    const captionMode = a.autoSize || "both";
    const autoCaption = textTags.has(node.tag) && ["height", "both"].includes(captionMode);
    const inputTemplate = input && !playing && flag(a.vars);
    const normalize = (value) => inputValueText(value, input && flag(a.password), inputTemplate);
    const readCaption = (attr) => ({ text: normalize(attr.text), fontSize: numeric(attr.fontSize, numeric(common.fontSize, 12)) });
    const trackedCaption = autoCaption || textTags.has(node.tag) && propertyValues?.fontSize?.length;
    const controlledCaption = trackedCaption && readCaption(a);
    const gearLayout = { size: a.size, xy: a.xy, pivot: a.pivot, anchor: a.anchor };
    const skeletonLoader = isSkeletonLoader(node.tag);
    const loaderGear = isFittedLoader(node.tag) ? gearLayout : null;
    const key = node.key;
    const name = raw.name ?? "";
    setProps(a, fallbackProps, node.tag);
    if (input && fallbackProps?.labelInput) Object.assign(a, fallbackProps.labelInput);
    // Unity GImage has no icon setter. Temporary preview samples are applied below.
    if (unityPlay && node.tag === "image" && fallbackProps?.icon !== undefined) delete a.customPreviewIcon;
    if (context.buttonShade) {
      const type = template.extention ?? template.extension;
      const caption = node.tag === "component" && ["Button", "Label"].includes(type);
      if (node.tag === "graph") a.fillColor = context.buttonShade;
      else if (["image", "loader", "movieclip", "jta", "loader3d", "loader3D"].includes(node.tag) ||
          caption) {
        const titleColor = caption && context.initialButtonShade ? fallbackProps?.color : undefined;
        a.color = titleColor ?? context.buttonShade;
      }
    }
    const positionMotionBase = playing && isRoot && tracks?.length && !a.positionPercent ? { xy: a.xy } : undefined;
    const sourceFrame = a.frame;
    const sourcePlaying = a.playing;
    const textScope = input || node.tag === "component" ? context.scrollKey : undefined;
    const transitionTextFrame = useTransitionTracks(a, tracks, node, { ownerSize, targetType: node.tag }, textScope);
    if (groupLook) a.alpha = groupLook.sample[0];
    const sampleValues = context.construction ? {} : options.sampleValues ?? {};
    const namedSample = Object.hasOwn(sampleValues, name) ? sampleValues[name] : undefined;
    const keyedSample = isRoot && Object.hasOwn(sampleValues, key) ? sampleValues[key] : undefined;
    setProps(a, namedSample, node.tag);
    setProps(a, keyedSample, node.tag);
    const programmaticCaption = trackedCaption && readCaption(a);
    const sampledText = namedSample?.text !== undefined || keyedSample?.text !== undefined;
    const textFrame = sampledText ? undefined : transitionTextFrame ?? fallbackProps?.textFrame;
    const assignText = input && (fallbackProps?.text !== undefined || sampledText || textFrame !== undefined);
    let typed, editing = false, reassigned = false;
    if (playing && !context.construction && input) {
      const inputKey = context.scrollKey + "/" + key;
      const textPage = context.state.get(attrsOf(nodeOf(node, "gearText")).controller);
      const assignedPage = propertyValues?.gearText?.some(({ page }) => page === textPage);
      const programmed = assignText || assignedPage ? String(a.text ?? "") : undefined;
      const previous = priorInputAssignments?.get(inputKey);
      reassigned = !observation && priorInputAssignments && (programmed !== previous?.value || textFrame !== previous?.textFrame);
      // Compare the actual value locally, including password assignments with the same rendered length.
      if (!context.transient && !context.measuringGears) {
        if (programmed !== undefined) inputAssignments.set(inputKey, { value: programmed, textFrame });
        else inputAssignments.delete(inputKey);
      }
      const edited = options.interactions?.get(inputKey);
      editing = doc.activeElement?.getAttribute?.("data-fairy-play-key") === inputKey;
      if (typeof edited === "string") {
        const controller = attrsOf(nodeOf(node, "gearText")).controller;
        const previous = previousControllers?.get(context.scrollKey)?.state;
        // GearText assigns the new page's text even while the input has focus.
        const pageChanged = previous?.has(controller) && (context.pageChanges.has(controller) ||
          context.state.get(controller) !== previous.get(controller));
        if (pageChanged || reassigned) {
          if (!context.measuringGears) resetInputs.add(inputKey);
        } else {
          a.text = edited;
          typed = normalize(edited);
        }
      }
    }
    const override = a.customPreviewIcon ?? (loaderGear ? a.url : undefined);
    const resource = override !== undefined ? index.url(override) : source;
    const child = node.tag === "loader" && resource?.kind === "component" ? await readComponent(resource, node) : instanceDefinition;
    const componentProps = child && node.tag === "component" ? {
      title: a.text, icon: a.url, titleColor: a.color, titleStrokeColor: a.strokeColor,
      titleFontSize: a.fontSize, prompt: a.prompt, grayed: a.grayed, labelInput: fallbackProps?.labelInput, textFrame
    } : undefined;
    if (!current()) return null;
    const image = !skeletonLoader && resource && (imageTypes.has(fileExtension(resource)) || resource.kind === "image");
    const movie = resource && ["movieclip", "jta", "loader"].includes(node.tag) && fileExtension(resource) === "jta"
      ? await readMovie(resource, node) : null;
    const steps = movie && options.transition && tracks?.length ? movieTimelineSteps(tracks) : undefined;
    const movieSeek = steps && { frame: Math.trunc(numeric(sourceFrame)), steps };
    const moviePlayback = movie && playing && !options.transition && !observation
      ? { frame: Math.trunc(numeric(sourceFrame)), playing: !no(sourcePlaying), tracks } : undefined;
    const skeletonResource = skeletonLoader && (resource?.kind === "spine" || resource?.kind === "dragonbones");
    const animationTrack = skeletonResource && options.transition && tracks?.findLast(({ manual, items, time }) => manual &&
      items.some((item) => item.type === "Animation" && item.start <= time && (item.value ?? item.endValue ?? item.startValue) !== undefined));
    const animationSeek = animationTrack && seekTransitionAnimation(animationTrack.items, animationTrack.time,
      Math.trunc(numeric(sourceFrame)));
    const skeleton = skeletonResource ? await readSkeleton(resource, node) : null;
    const childSize = child ? numbers(attrsOf(child.root).size, [0, 0]) : null;
    const natural = childSize ? (loaderGear ? childSize.map((axis) => Math.max(0, axis)) : childSize)
      : skeletonResource ? numbers([resource.attrs?.width, resource.attrs?.height], [0, 0])
        : movie ? [movie.bounds.width, movie.bounds.height] : image ? await imageSize(resource, node) : [0, 0];
    if (!current()) return null;
    const intrinsicSize = source && resource === source && (node.tag !== "component" || instanceDefinition) &&
      natural.every((axis) => Number.isFinite(axis) && axis > 0) ? natural : undefined;
    const knownSkeletonSize = skeletonResource && natural.every((axis) => axis > 0);
    // The editor uses a placeholder for a nonempty Loader3D URL it cannot measure.
    const skeletonAutoSize = knownSkeletonSize ? natural : skeletonLoader && a.url && !playing ? [50, 30] : undefined;
    const knownLoaderContent = child || movie || skeletonAutoSize || image && natural.every((axis) => axis > 0);
    const loadedAutoSize = Boolean(loaderGear && (skeletonLoader ? flag(a.autoSize) : readXmlBoolean(a.autoSize)) && knownLoaderContent);
    const autoSize2D = node.tag === "loader" && readXmlBoolean(raw.autoSize);
    const signature = autoSize2D && JSON.stringify([raw.url, raw.size, raw.restrictSize]);
    const previousSize = autoSize2D && context.previousLoaderSizes?.get(key);
    const originalResourceSize = autoSize2D && raw.url && (raw.url === override
      ? knownLoaderContent && natural : await intrinsicGearSize(node, raw, source, template));
    if (!current()) return null;
    const initialSize = originalResourceSize && (originalResourceSize.some(Boolean) || raw.url === override)
      ? originalResourceSize.map((extent, axis) => extent || [50, 30][axis]) : undefined;
    const retainedSize = autoSize2D && !loadedAutoSize && a.size === raw.size &&
      (context.observedLoaderSizes?.get(key) ?? (!observation && previousSize?.signature === signature ? previousSize.size : initialSize));
    const fittedAutoSize = Boolean(loadedAutoSize || retainedSize);
    const fallback = skeletonLoader || autoSize2D ? [0, 0] : natural;
    const base = bounds(raw, fallback);
    let relationSource;
    const inspecting = isRoot && !playing && typeof onSelect === "function";
    let box = bounds(instanceDefinition && a.size && a.restrictSize ?
      { ...a, size: limitedSize(numbers(a.size, fallback), a.restrictSize, inspecting) } : a, fallback);
    if (loaderGear) {
      const authoredSize = base.slice(2);
      const sizeGear = attrsOf(nodeOf(node, "gearSize")).controller;
      const ignorePivot = Boolean(sizeGear && sizeGear === attrsOf(nodeOf(node, "gearXY")).controller);
      const gearRequest = bounds(loaderGear, fallback).slice(2);
      // Native construction reads the original size before its limits; SetSize only clamps a changed request.
      const geared = gearRequest.some((axis, index) => axis !== authoredSize[index])
        ? limitedSize(gearRequest, a.restrictSize) : authoredSize;
      const sizedByGear = !fittedAutoSize && sizeGear && a.size === loaderGear.size;
      const request = retainedSize || (loadedAutoSize
        ? skeletonLoader ? skeletonAutoSize : [natural[0] || 50, natural[1] || 30] : box.slice(2));
      const size = request.some((axis, index) => axis !== gearRequest[index])
        ? limitedSize(request, a.restrictSize) : geared;
      const settled = sizedByGear && !isRoot && !a.restrictSize
        ? loaderGearSize(node, size, authoredSize, context.sourceSize, ownerSize) : size;
      if (autoSize2D && fittedAutoSize) context.loaderSizes?.set(key, { signature, size: settled, held: Boolean(retainedSize) });
      box = bounds({ ...a, size: settled }, fallback);
      const initial = initialSize?.some((extent, axis) => extent !== authoredSize[axis])
        ? limitedSize(initialSize, raw.restrictSize) : initialSize;
      const pivot = numbers(raw.pivot, [0, 0]);
      const initialDelta = initial?.map((extent, axis) => extent - authoredSize[axis]);
      // The authored Loader URL is loaded before Relations start watching the object.
      if (initialDelta) relationSource = [...base.slice(0, 2).map((position, axis) => position - pivot[axis] * initialDelta[axis]), ...initial];
      if (a.xy === loaderGear.xy) {
        const gearSize = sizedByGear ? settled : initial && a.size === raw.size ? initial : geared;
        const startSize = initial ?? authoredSize;
        const gearShift = selfResizeOffset(node, loaderGear, gearSize.map((axis, index) => axis - startSize[index]), ignorePivot);
        const layoutShift = selfResizeOffset(node, a, settled.map((axis, index) => axis - gearSize[index]));
        const offset = gearShift.map((axis, index) => axis + layoutShift[index] -
          (initialDelta && a.xy === raw.xy && !flag(raw.anchor) ? pivot[index] * initialDelta[index] : 0));
        box[0] += offset[0];
        box[1] += offset[1];
        if (a.positionPercent && offset.some(Boolean)) {
          const reference = context.sourceSize ?? ownerSize;
          const saved = numbers(a.xy, [0, 0]).map((axis, index) => axis / (reference[index] || 1));
          a.positionRatio = numbers(a.positionRatio, saved).map((axis, index) => axis + offset[index] / (ownerSize[index] || 1));
        }
      }
    } else if (gearLayout.size !== raw.size && a.size === gearLayout.size && a.xy === gearLayout.xy) {
      const gear = nodesOf(node, "gearSize").findLast(({ attrs }) => context.state.has(attrs.controller));
      if (gear) {
        const ignorePivot = nodesOf(node, "gearXY").some(({ attrs }) => attrs.controller === gear.attrs.controller);
        const delta = box.slice(2).map((extent, axis) => extent - base[axis + 2]);
        // GearSize changes the owner's size before its siblings' relations are resolved.
        const offset = selfResizeOffset(node, gearLayout, delta, ignorePivot);
        box[0] += offset[0];
        box[1] += offset[1];
        if (a.positionPercent && offset.some(Boolean)) {
          const reference = context.sourceSize ?? ownerSize;
          const saved = numbers(a.xy, [0, 0]).map((axis, index) => axis / (reference[index] || 1));
          a.positionRatio = numbers(a.positionRatio, saved).map((axis, index) => axis + offset[index] / (ownerSize[index] || 1));
        }
      }
    }
    let font;
    let text;
    let textRuns;
    let caption;
    let containerFit;
    if (node.tag === "component" && child) {
      const childKey = context.scrollKey + "/" + key;
      const size = box.slice(2);
      const measure = await prepareContainerMeasure(child, size, context.lineage, {
        instance: node, parentController: context.state, parentChoices: context.choices,
        selected: playing && !context.construction ? options.interactions?.get(childKey) : undefined,
        controllerOverrides: context.nested.get(raw.id), parentControllerSteps: context.nestedSteps.get(raw.id),
        props: componentProps, descendantProperties: fallbackProps?.descendants, scrollKey: childKey,
        transient: context.transient, construction: context.construction,
      });
      if (!current()) return null;
      if (measure) {
        const explicit = declared.size && a.size === declared.size &&
          !nodesOf(node, "gearSize").some(({ attrs }) => context.state.has(attrs.controller));
        const measured = measure(size, [], Boolean(explicit));
        containerFit = { measure, width: measured[0] };
        if (!declared.size && context.relationTargets?.has(raw.id)) {
          const nativeSize = await relationConstructionSize(child, childSize, context);
          if (!current()) return null;
          relationSource = bounds(raw, nativeSize);
          if (!a.size) box = bounds(a, nativeSize);
        }
        resizeBox(node, a, box, measured);
      }
    }
    if (textTags.has(node.tag)) {
      a.fontSize ??= common.fontSize;
      [font, textRuns] = await Promise.all([fontFor(a.font, node, editorFontMetrics(a.fontSize)), prepareTextRuns(node, a, true, editing)]);
      if (!current()) return null;
      a.color ??= common.textColor;
      text = textGeometry(node, a, box, font, textRuns);
      if (trackedCaption) {
        const formatted = !input && (flag(a.ubb) || node.tag === "richtext");
        const variables = !input && flag(a.vars);
        const shownPrompt = input && !normalize(a.text) && !editing ? textRuns : undefined;
        const prepared = input ? await prepareCaptionRuns(node, a, shownPrompt, context, true)
          : formatted ? await prepareCaptionRuns(node, a, textRuns, context, false, propertyValues?.gearText) : undefined;
        if (!current()) return null;
        caption = {
          mode: captionMode, base: readCaption(raw), controlled: controlledCaption,
          propertyValues,
          format: [font, formatted, variables || inputTemplate, a.ubb, a.leading, a.letterSpacing, a.bold, a.italic, a.singleLine, input && flag(a.password)],
          override: assignText || programmaticCaption.text !== controlledCaption.text || programmaticCaption.fontSize !== controlledCaption.fontSize
            ? !propertyValues?.fontSize ? { ...programmaticCaption, ...(assignText && { assignText }) }
            : { ...(assignText || programmaticCaption.text !== controlledCaption.text ? { text: programmaticCaption.text } : {}),
              ...(programmaticCaption.fontSize !== controlledCaption.fontSize && { fontSize: programmaticCaption.fontSize }),
              ...(assignText && { assignText }) } : undefined,
          ...(input && { normalize, reassigned, baseView: { prompt: inputValueText(raw.prompt, false) },
            view: { text: typed, prompt: inputValueText(a.prompt, false), editing } }),
          measure(content, [width, height], view) {
            const value = view?.text ?? content.text;
            const text = input && !value && !view?.editing ? view?.prompt ?? "" : value;
            const runs = !input || text !== value ? prepared?.get(text) : undefined;
            return measureTextLayout({ ...a, fontSize: content.fontSize }, [0, 0, width, height], font,
              runs ?? [{ text: variables ? expandTextTemplate(text) : text, style: {} }], input).suggestedSize;
          },
        };
      }
    }
    const attached = shown || Boolean(tracks?.some((track) => track.locked));
    const skipResponsiveLayout = Boolean(containerFit || text && ["both", "height"].includes(captionMode) && !caption || fittedAutoSize ||
      tracks?.some(({ items }) => items.some(({ type }) => type === "XY" || type === "Size" || type === "Scale" || caption && type === "Text")));
    const groupVisibility = (isRoot ? options.objectVisibility : options.visibilityByScope?.get(context.scrollKey))?.get(raw.id)?.visible;
    return { node, raw, a, source: base, relationSource, box, font, text, textRuns, resource, image, movie, movieSeek, moviePlayback,
      animationSeek, skeleton, natural, intrinsicSize, child, componentProps,
      descendantProperties: fallbackProps?.descendants, skipResponsiveLayout, fittedAutoSize, loadedAutoSize: autoSize2D && loadedAutoSize,
      caption, containerFit, positionMotionBase, attached, groupVisibility, shown: attached && !no(a.visible) };
  }

  function safeObjectPlacement(a, [x, y, width, height], mode) {
    const [ox, oy, rx, ry] = safeArea;
    const [scaleX, scaleY] = numbers(a.scale, [1, 1]);
    const [pivotX, pivotY] = numbers(a.pivot, [0, 0]);
    const scale = Math.min(rx * scaleX, ry * scaleY);
    return [mode === 3 ? x : ox * size[0] + x * rx - pivotX * width * (1 - scale),
      mode === 2 ? y : oy * size[1] + y * ry - pivotY * height * (1 - scale), scale];
  }

  function safeDisplayBox(a, box) {
    const { matrix, sx, sy } = objectGeometry(a, box, undefined, true);
    const [px, py] = numbers(a.pivot, [0, 0]);
    return [matrix[4] - px * box[2] * (1 - sx), matrix[5] - py * box[3] * (1 - sy), box[2], box[3]];
  }

  function applySafeArea(entries, byId, saved, shared) {
    if (!safeAreaActive) return;
    const [ox, oy, rx, ry] = safeArea;
    let members;
    function groupMembers(entry, seen = new Set()) {
      if (!entry.raw.id || seen.has(entry.raw.id)) return [];
      seen.add(entry.raw.id);
      members ??= Map.groupBy(entries, (entry) => entry.raw.group);
      return (members.get(entry.raw.id) ?? []).flatMap((member) => member.node.tag === "group" ?
        groupMembers(member, seen) : [member]);
    }

    const targets = [];
    for (const entry of entries) {
      const { mode, children } = safeMode(entry.a);
      const group = entry.node.tag === "group";
      if (!group) entry.safeChildren = children && entry.attached;
      if (mode !== 1 && mode !== 2 && mode !== 3) continue;
      if (group ? groupMembers(entry).some((member) => member.attached) : entry.attached) targets.push([entry, mode]);
    }

    function place(move, groupPosition, start) {
      for (const [entry, mode] of targets) {
        if (entry.node.tag === "group") {
          const [x, y] = groupPosition(entry);
          move(entry, [mode === 3 ? 0 : ox * size[0] + x * (rx - 1), mode === 2 ? 0 : oy * size[1] + y * (ry - 1)], true);
        } else {
          const [x, y, scale] = safeObjectPlacement(entry.a, start ? start.get(entry) : entry.box, mode);
          entry.safeScale = scale;
          move(entry, [x, y]);
        }
        entry.safePlacement = [mode === 3 ? 1 : rx, mode === 2 ? 1 : ry];
      }
    }

    if (playing) {
      let boxes;
      if (shared) {
        place(() => {}, (entry) => entry.box);
        boxes = shared;
      } else {
        const state = new Map();
        const resolvedProjection = { records: new Map(saved.responsive?.records), fit: reflowContainer, place };
        const projected = controllerResponsiveRelations(entries, size, size,
          { state, layoutBefore: state, layoutStart: [], layoutSteps: [], resolvedProjection }, true);
        boxes = projected.boxes;
        if (projected.needsSnapshot) saved.safeLayout = boxes;
      }
      const result = new Map(boxes);
      for (const entry of entries) {
        const resolved = result.get(entry.node.key);
        if (!resolved) continue;
        const resized = entry.box[2] !== resolved[2] || entry.box[3] !== resolved[3];
        entry.box.splice(0, 4, ...resolved);
        if (resized && entry.text) entry.text = textGeometry(entry.node, entry.a, entry.box, entry.font, entry.textRuns, true);
      }
      return result;
    }

    if (!targets.length) return;
    // The Editor extension's display-only move applies its positional relations.
    const original = new Map(entries.map((entry) => [entry, entry.box.slice()]));
    const followers = new Map();
    for (const entry of entries) for (const relation of nodesOf(entry.node, "relation")) {
      const { target } = attrsOf(relation);
      const source = byId.get(target);
      if (!source || source === entry) continue;
      let mask = 0;
      for (const rule of relationRuleList(relation).rules) {
        if (rule && !rule.extension && !rule.sizing) mask |= 1 << rule.axis;
      }
      if (!mask) continue;
      if (!followers.has(source)) followers.set(source, new Map());
      const related = followers.get(source);
      related.set(entry, (related.get(entry) ?? 0) | mask);
    }

    function projectPositions(start, positions) {
      const touched = new Set();
      function translate(entry, dx, dy) {
        const box = positions.get(entry);
        box[0] += dx;
        box[1] += dy;
        touched.add(entry);
      }

      function propagate(entry, dx, dy, chain = new Set(), excluded) {
        if ((!dx && !dy) || chain.has(entry) || chain.size > 16) return;
        chain.add(entry);
        for (const [follower, mask] of followers.get(entry) ?? []) {
          if (excluded?.has(follower)) continue;
          const x = mask & 1 ? dx : 0;
          const y = mask & 2 ? dy : 0;
          if (!x && !y) continue;
          if (follower.node.tag === "group") moveGroup(follower, x, y, chain);
          else {
            if (follower.attached) translate(follower, x, y);
            propagate(follower, x, y, chain);
          }
        }
      }

      function moveGroup(entry, dx, dy, chain) {
        if (!dx && !dy) return;
        const leaves = groupMembers(entry);
        const excluded = new Set(leaves);
        translate(entry, dx, dy);
        for (const member of leaves) if (member.attached) translate(member, dx, dy);
        // A direct Editor Safe Area pass starts from the group's display objects.
        for (const member of leaves) if (chain || member.attached) propagate(member, dx, dy, chain, excluded);
        propagate(entry, dx, dy, chain, excluded);
      }

      function groupOrigin(entry, chain = new Set()) {
        const position = start.get(entry).slice(0, 2);
        if (chain.has(entry) || chain.size > 16) return position;
        chain.add(entry);
        const targets = new Set(nodesOf(entry.node, "relation").map(({ attrs }) => byId.get(attrs.target)));
        for (const target of targets) {
          const mask = followers.get(target)?.get(entry);
          if (!mask) continue;
          const from = start.get(target);
          const to = target.node.tag === "group" ? groupOrigin(target, chain) : positions.get(target);
          if (mask & 1) position[0] += to[0] - from[0];
          if (mask & 2) position[1] += to[1] - from[1];
        }
        chain.delete(entry);
        return position;
      }

      place((entry, [x, y], relative) => {
        if (relative) moveGroup(entry, x, y);
        else {
          const box = positions.get(entry);
          const dx = x - box[0], dy = y - box[1];
          translate(entry, dx, dy);
          propagate(entry, dx, dy);
        }
      }, groupOrigin, start);
      return touched;
    }

    let displayPositions = new Map(entries.map((entry) => [entry, entry.box]));
    let touched = projectPositions(original, displayPositions);
    // The Editor plugin starts with the already drawn position and removes the authored pivot offset.
    let displayStart;
    for (const [entry, box] of original) {
      if (entry.node.tag === "group" || !entry.attached) continue;
      const displayed = safeDisplayBox(entry.a, box);
      if (!Object.is(box[0], displayed[0]) || !Object.is(box[1], displayed[1])) {
        displayStart ??= new Map(original);
        displayStart.set(entry, displayed);
      }
    }
    if (displayStart) {
      displayPositions = new Map([...displayStart].map(([entry, box]) => [entry, box.slice()]));
      touched = projectPositions(displayStart, displayPositions);
    }
    for (const entry of touched) {
      if (entry.node.tag === "group") continue;
      const [x, y, width, height] = displayPositions.get(entry);
      const [sx, sy] = entry.safeScale === undefined ? numbers(entry.a.scale, [1, 1]) : [entry.safeScale, entry.safeScale];
      const [px, py] = numbers(entry.a.pivot, [0, 0]);
      entry.safeDisplayPosition = [x + px * width * (1 - sx), y + py * height * (1 - sy)];
    }
  }

  function bitmapGlyphBounds(run, baseline) {
    const { record, scale } = run.bitmap;
    const x = Math.fround(run.x + Math.fround(record.xoffset * scale));
    const y = Math.fround(baseline - Math.fround((record.lineHeight - record.yoffset) * scale));
    const width = Math.fround(record.width * scale), height = Math.fround(record.height * scale);
    return { x, y, width, height };
  }

  function externalGlyphTile(font, character, rasterSize, quad) {
    const Path = doc.defaultView?.Path2D;
    if ((!Path && !font.atlas) || !font.glyphContours) return;
    let tiles = externalGlyphTiles.get(font.glyphContours);
    if (!tiles) {
      tiles = new Map();
      externalGlyphTiles.set(font.glyphContours, tiles);
    }
    const key = `${font.atlas ? "native" : "canvas"}:${rasterSize}:${character}`;
    if (tiles.has(key)) return tiles.get(key);
    try {
      const [x, y, outlineWidth, outlineHeight] = externalGlyphRasterBounds(quad);
      if (outlineWidth * outlineHeight > 65536) return;
      const raster = font.atlas?.glyph(font.glyphSource, character, rasterSize);
      const width = raster?.width ?? outlineWidth;
      const height = raster?.height ?? outlineHeight;
      if (!(width > 0 && height > 0) || width * height > 65536) return;
      const canvas = doc.createElement("canvas");
      canvas.width = width + 2;
      canvas.height = height + 2;
      const context = canvas.getContext("2d");
      if (raster) {
        const image = context.createImageData(canvas.width, canvas.height);
        for (let row = 0; row < height; row++) {
          let destination = ((row + 1) * canvas.width + 1) * 4;
          for (let source = row * raster.pitch; source < row * raster.pitch + width; source++) {
            image.data[destination++] = 255;
            image.data[destination++] = 255;
            image.data[destination++] = 255;
            image.data[destination++] = raster.alpha[source];
          }
        }
        context.putImageData(image, 0, 0);
      } else {
        // shortcut: Canvas approximates atlas coverage when WebAssembly is unavailable.
        const contour = Path && trueTypeGlyphInk(font, character, rasterSize);
        if (!contour) return;
        context.translate(1 - x, 1 - y);
        context.fillStyle = "white";
        context.fill(new Path(contour));
      }
      const href = canvas.toDataURL();
      if (href === "data:,") return;
      if (tiles.size >= 128) tiles.delete(tiles.keys().next().value);
      const tile = { href, width, height };
      tiles.set(key, tile);
      return tile;
    } catch { /* Keep vector glyphs in renderers without an available canvas. */ }
  }

  function glyphTileUse(tile, left, top, width, height, topShift = 0, bottomShift = 0) {
    let id = glyphTileDefinitions.get(tile);
    if (!id) {
      if (!glyphTileClip) {
        glyphTileClip = nextId();
        const aperture = create("clipPath", { id: glyphTileClip });
        aperture.append(create("rect", { width: 1, height: 1, "shape-rendering": "crispEdges" }));
        defs.append(aperture);
      }
      id = nextId();
      glyphTileDefinitions.set(tile, id);
      const group = create("g", { id, "clip-path": `url(#${glyphTileClip})` });
      // Gradient samples include both endpoints. Glyph atlas tiles carry a full padding texel.
      const edge = tile.size && 0.5 / (tile.size - 1);
      const texelX = edge ?? 1 / tile.width, texelY = edge ?? 1 / tile.height;
      group.append(create("image", { href: tile.href, x: -texelX, y: -texelY,
        width: 1 + 2 * texelX, height: 1 + 2 * texelY, preserveAspectRatio: "none" }));
      defs.append(group);
    }
    return create("use", { href: "#" + id,
      transform: svgMatrix([width, 0, bottomShift - topShift, height, left + topShift, top]),
      "aria-hidden": "true", "pointer-events": "none" });
  }

  function textCoverage(quad, dx, dy, fill) {
    const { x, y, width, height, topShift, bottomShift, ink } = quad;
    if (ink?.tile) return glyphTileUse(ink.tile, x + dx, y + dy, width, height, topShift, bottomShift);
    if (ink) return create("path", { d: ink.d, fill, transform: `translate(${ink.x + dx} ${ink.y + dy})` });
    return create("rect", { x: x + dx, y: y + dy, width, height, fill, "shape-rendering": "crispEdges" });
  }

  function gradientCoverage(tile, quad, dx = 0, dy = 0) {
    const { x, y, width, height, topShift = 0, bottomShift = 0 } = quad;
    const id = nextId();
    const mask = create("mask", { id, "mask-type": "alpha", maskUnits: "userSpaceOnUse",
      x: x + dx + Math.min(topShift, bottomShift), y: y + dy, width: width + Math.abs(topShift - bottomShift), height });
    mask.append(textCoverage(quad, dx, dy, "white"));
    defs.append(mask);
    const group = create("g", { mask: `url(#${id})`, "data-fairy-text-gradient": "" });
    group.append(glyphTileUse(tile, x + dx, y + dy, width, height, topShift, bottomShift));
    return group;
  }

  function gradientImage(tile) {
    const edge = 0.5 / (tile.size - 1);
    return { href: tile.href, x: -edge, y: -edge, width: 1 + 2 * edge, height: 1 + 2 * edge, preserveAspectRatio: "none" };
  }

  function gradientPattern(tile, x, y, width, height) {
    gradientImages ??= new WeakMap();
    let imageId = gradientImages.get(tile);
    if (!imageId) {
      imageId = nextId();
      gradientImages.set(tile, imageId);
      defs.append(create("image", { id: imageId, ...gradientImage(tile) }));
    }
    const id = nextId();
    const pattern = create("pattern", { id, patternUnits: "userSpaceOnUse", x, y, width, height,
      viewBox: "0 0 1 1", preserveAspectRatio: "none", "data-fairy-text-gradient": "" });
    pattern.append(create("use", { href: "#" + imageId }));
    defs.append(pattern);
    return `url(#${id})`;
  }

  function multiplyBitmapGradient(glyph, tile) {
    if (!glyph) return glyph;
    bitmapGradientFilters ??= new WeakMap();
    let id = bitmapGradientFilters.get(tile);
    if (!id) {
      id = nextId();
      const filter = create("filter", { id, x: 0, y: 0, width: 1, height: 1, primitiveUnits: "objectBoundingBox",
        "color-interpolation-filters": "sRGB" });
      filter.append(create("feImage", { ...gradientImage(tile), result: "vertexColor" }),
        create("feComposite", { in: "SourceGraphic", in2: "vertexColor", operator: "arithmetic", k1: 1 }));
      defs.append(filter);
      bitmapGradientFilters.set(tile, id);
    }
    const group = create("g", { filter: `url(#${id})`, "data-fairy-text-gradient": "" });
    group.append(glyph);
    return group;
  }

  function canvasFont(family, size, bold, italic) {
    return (italic ? "italic " : "") + (bold ? "bold " : "") + size + "px " + family;
  }

  function measuredStencilQuad(character, family, rasterSize, scale, { editor, bold, italic }) {
    // shortcut: Browser ink bounds approximate system font control boxes until native outline metrics are available.
    const font = canvasFont(family, rasterSize, !editor && bold, !editor && italic);
    const { actualBoundingBoxLeft, actualBoundingBoxAscent, actualBoundingBoxRight, actualBoundingBoxDescent } = measureBrowserText(font, character);
    const bounds = [-actualBoundingBoxLeft, -actualBoundingBoxAscent, actualBoundingBoxRight, actualBoundingBoxDescent];
    if (!bounds.every(Number.isFinite)) return;
    if (editor) return bounds.map((value) => Math.fround(value * scale));
    const [left, top, right, bottom] = bounds;
    return [Math.floor(left) - 1, Math.floor(top) - 1, Math.ceil(right) + 1, Math.ceil(bottom) + 1]
      .map((value) => Math.fround(value * scale));
  }

  function textDecorationQuad(entry, decoration, baseline, stencil = false) {
    const { x, width, size, underline, style } = decoration;
    const family = style.family ?? entry.font;
    const font = trueTypeGeometry.get(family);
    const color = style.color ?? entry.a.color ?? "#000000";
    let height, offset;
    if (!editorFontMetrics(entry.a.fontSize)) {
      const underscore = font ? trueTypeGlyphQuad(font, "_", 50) : stencil && textContext &&
        measuredStencilQuad("_", family, 50, 1, {});
      if (!underscore) return undefined;
      height = Math.max(1, size / 16);
      offset = roundToEven(Math.fround(underline ? -underscore[3] * size / 50 + height : size * .4));
    } else {
      const line = font && externalTextDecoration(font, size, underline);
      if (!line) return undefined;
      ({ height, offset } = line);
    }
    return { x, width, y: Math.fround(baseline - offset), height, color, gradient: style.gradient };
  }

  function textMeshQuads(entry, { captureInk = false, requireTiles = false, stencil = false } = {}) {
    const { a, text } = entry;
    const editorMetrics = editorFontMetrics(a.fontSize);
    const directNone = !stencil && a.blend === "none" && entry.node.tag !== "richtext" && !inputText(entry.node, a);
    const quads = [];
    function appendQuad(quad, softwareBold) {
      quads.push(quad);
      if (softwareBold) for (const [dx, dy] of [[-.5, 0], [.5, 0], [0, .5], [0, -.5]]) {
        const ink = quad.ink && { ...quad.ink, x: Math.fround(quad.ink.x + dx), y: Math.fround(quad.ink.y + dy) };
        quads.push({ ...quad, x: Math.fround(quad.x + dx), y: Math.fround(quad.y + dy), ink });
      }
    }
    for (const { runs, y, decorations = [] } of text.lines) {
      for (const run of runs) {
        const color = run.style?.color ?? a.color ?? "#000000";
        const gradient = run.style?.gradient;
        if (captureInk && run.image) continue;
        if (run.bitmap) {
          const { picture } = run.bitmap.record;
          const packed = picture.channel != null;
          if (stencil && !packed) return null;
          if (directNone && !packed && !picture.straightHref) return null;
          quads.push({ ...bitmapGlyphBounds(run, y), color: picture.tint ? color : undefined, gradient: picture.tint ? gradient : undefined,
            bitmap: (captureInk || !packed) && { run, baseline: y, packed } });
          continue;
        }
        if (!run.positions) return null;
        const { style } = run;
        const family = style.family ?? entry.font;
        const font = trueTypeGeometry.get(family);
        const bold = flag(a.bold) || Boolean(style.bold);
        const italic = flag(a.italic) || Boolean(style.italic);
        const editor = Boolean(run.editorRaster);
        const measureStencil = stencil && unityText && textContext && (!font || editorMetrics && !editor);
        if (!measureStencil && (!font || editorMetrics && !editor) || captureInk && !editorMetrics && bold) return null;
        const editorSystem = editorMetrics && !externalFonts.has(family);
        const rasterSize = run.editorRaster ?? Math.round(run.size * (editorSystem ? 1.25 : 1));
        const measuredScale = editor || editorSystem ? .8 : 1;
        const options = { bold, editor, italic };
        const baseline = y + (run.offsetY ?? 0);
        const glyphs = new Map();
        const inkPaths = captureInk && new Map();
        let index = 0;
        for (const glyph of run.text) {
          const ox = run.positions[index++];
          const character = glyph === "\t" ? " " : glyph;
          if (!glyphs.has(character)) glyphs.set(character, measureStencil
            ? measuredStencilQuad(character, family, rasterSize, measuredScale, options)
            : editor ? externalGlyphQuad(font, character, rasterSize) : trueTypeGlyphQuad(font, character, rasterSize, options));
          const bounds = glyphs.get(character);
          if (!bounds) return null;
          const [left, top, right, bottom] = bounds;
          if (right <= left || bottom <= top) continue;
          const x = Math.fround(ox + left), upper = Math.fround(baseline + top);
          const quad = { x, y: upper, width: Math.fround(ox + right) - x, height: Math.fround(baseline + bottom) - upper, color, gradient };
          if (editor && italic) {
            quad.topShift = Math.fround(-top * .35);
            quad.bottomShift = Math.fround(-bottom * .35);
          }
          if (inkPaths) {
            if (!inkPaths.has(character)) {
              const tile = editor && externalGlyphTile(font, character, rasterSize, bounds);
              if (requireTiles && !tile) return null;
              const d = tile ? undefined : trueTypeGlyphInk(font, character, rasterSize, options);
              inkPaths.set(character, { tile, d });
            }
            const ink = inkPaths.get(character);
            if (!ink.tile && ink.d === undefined) return null;
            quad.ink = { ...ink, x: ox, y: baseline };
          }
          appendQuad(quad, editor && bold);
        }
      }
      for (const decoration of decorations) {
        const quad = textDecorationQuad(entry, decoration, y, stencil);
        if (!quad) return null;
        appendQuad(quad, editorMetrics && (flag(a.bold) || decoration.style.bold));
      }
    }
    return quads;
  }

  function textMeshEffects(entry) {
    const { a, text: { vertices } } = entry;
    const stroke = fairyTextOutline(entry.raw);
    // The editor attempts four contour copies before budgeting a shadow of the resulting mesh.
    const outline = vertices && stroke && vertices * 5 <= textMeshVertexLimit
      ? [[-stroke, 0], [stroke, 0], [0, stroke], [0, -stroke]] : [];
    const outlinedVertices = vertices * (outline.length + 1);
    const [shadowX, shadowY] = a.shadowColor === undefined ? [0, 0] : numbers(a.shadowOffset ?? "1,1", [0, 0]);
    const shadowColor = a.shadowColor === "" ? "#000000" : a.shadowColor;
    const shadowChannels = vertices && outlinedVertices * 2 <= textMeshVertexLimit &&
      (shadowX || shadowY) && colorChannels(shadowColor);
    const shadowOffsets = shadowChannels ? [...outline, [0, 0]].map(([x, y]) => [x + shadowX, y + shadowY]) : [];
    return { outline, shadowColor, shadowOffsets, shadow: shadowChannels?.[3] };
  }

  function textQuadCorners({ x, y, width, height, topShift = 0, bottomShift = 0 }, dx, dy) {
    const left = x + dx, top = y + dy;
    return [[left + topShift, top], [left + topShift + width, top],
      [left + bottomShift + width, top + height], [left + bottomShift, top + height]];
  }

  function textStencil(entry) {
    const quads = textMeshQuads(entry, { stencil: true });
    if (!quads) return;
    const { outline, shadowOffsets } = textMeshEffects(entry);
    const { matrix: [a, b, c, d, dx, dy], transform } = entry.geometry;
    const paths = [];
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (const [x, y] of [...shadowOffsets, ...outline, [0, 0]]) for (const quad of quads) {
      const points = textQuadCorners(quad, x, y);
      paths.push(graphPath(points));
      for (const [px, py] of points) {
        const tx = a * px + c * py + dx, ty = b * px + d * py + dy;
        left = Math.min(left, tx);
        right = Math.max(right, tx);
        top = Math.min(top, ty);
        bottom = Math.max(bottom, ty);
      }
    }
    const group = create("g", { transform });
    if (!paths.length) return { group };
    group.append(create("path", { d: paths.join(""), fill: "white", "shape-rendering": "crispEdges", "data-fairy-text-stencil": "" }));
    return { group, bounds: { x: left, y: top, width: right - left, height: bottom - top } };
  }

  function drawBitmapGlyph(run, baseline, color, opacity, forceTint = false, straight = false) {
    const { record, scale } = run.bitmap;
    if (!(scale > 0)) return null;
    const { href, straightHref, region, smooth, tint, channel } = record.picture;
    const bounds = bitmapGlyphBounds(run, baseline);
    // The stock BMFont shader reads UV0.z. Its 2D UV0 leaves red selected, while the mesh writes glyph channels to UV1.
    const packedChannel = channel == null ? undefined : !playing || unityText ? 0 : { 0: 0, 1: 2, 2: 1, 3: 3, 4: 0, 8: 3 }[channel];
    const sampled = straight || packedChannel < 3 ? straightHref ?? href : href;
    const image = create("image", {
      href: sampled, preserveAspectRatio: "none", "image-rendering": smooth ? undefined : "pixelated",
      ...(region ? { width: record.picture.width, height: record.picture.height } : bounds),
    });
    const node = region ? create("svg", { ...bounds, viewBox: region.join(" "),
      preserveAspectRatio: "none", overflow: "hidden" }) : image;
    if (region) node.append(image);
    const ink = tint || forceTint ? color : undefined;
    if (packedChannel !== undefined) {
      const [r, g, b, alpha] = colorChannels(ink, opacity) ?? [255, 255, 255, vertexOpacity(255, opacity)];
      const coverage = [0, 0, 0, 0, 0];
      coverage[packedChannel] = alpha;
      applyColorMatrix(node, [...[r, g, b].flatMap((value) => [0, 0, 0, 0, linear ? toLinearVertexColor(value / 255) : value / 255]), ...coverage], linear && packedChannel < 3);
    } else {
      const matrix = tintMatrix(ink, false, straight ? 1 : opacity, linear);
      if (straight && matrix) matrix[18] = 1;
      applyColorMatrix(node, matrix, linear);
    }
    return node;
  }

  function rememberTextMeshes(container) {
    if (!hasDrawnTextMeshes) return false;
    let changed = false;
    for (const visual of container.querySelectorAll?.("[data-fairy-text-mesh]") ?? []) {
      const record = drawnTextMeshes.get(visual);
      if (!record) continue;
      textMeshes.delete(record.key);
      if (record.opacity !== 1 || record.fallback) textMeshes.set(record.key, record);
      if (textMeshes.size > previewEntryLimit) textMeshes.delete(textMeshes.keys().next().value);
      changed ||= record.signature !== undefined;
    }
    return changed;
  }

  function hasStatefulText(container) {
    return hasDrawnTextMeshes && [...container.querySelectorAll("[data-fairy-text-mesh]")]
      .some((node) => drawnTextMeshes.get(node)?.signature !== undefined);
  }

  function drawText(entry, opacity, key, clipInput = true, straightPaint, stencil = false) {
    const a = entry.a;
    const { bitmap, canDecorate, fontSize, lines, sourceRuns } = entry.text;
    const { outline, shadowColor, shadowOffsets, shadow } = textMeshEffects(entry);
    const effects = outline.length || shadow;
    const translucent = !outline.length && !shadowOffsets.length && (translucentTextColor(a.color) ||
      sourceRuns.some(({ style }) => translucentTextColor(style.color) || style.gradient?.some((color) => color[3] < 1)));
    const signature = translucent ? JSON.stringify([entry.font, entry.text.displaySize ?? entry.box.slice(2),
      textMeshFields.map((name) => a[name]), sourceRuns.map(({ text, style, image }) =>
        image ? [image.src, image.width, image.height] : [text, style])]) : undefined;
    const prior = textMeshes.get(key);
    // FairyGUI redraws first, then an alpha change replaces unsaved vertex alpha with 255.
    const fallback = translucent && (observedTextAlpha ? observedTextAlpha.has(key) :
      (prior?.opacity ?? 1) !== opacity || prior?.fallback && prior.signature === signature);
    const faceColor = (color) => fallback && translucentTextColor(color) ? "#" + color.trim().slice(-6) : color;
    let gradients;
    function tileFor(gradient, opaque = false, gray = false) {
      if (!gradient) return;
      gradients ??= new Map();
      if (!gradients.has(gradient)) gradients.set(gradient, new Map());
      const tiles = gradients.get(gradient);
      const key = Number(opaque) + 2 * Number(gray);
      if (!tiles.has(key)) tiles.set(key, gradientTexture(doc, gradient.map(([red, green, blue, alpha]) => {
        const rgb = [red, green, blue].map((channel) => linear ? 255 * toLinearVertexColor(channel / 255) : channel);
        if (gray) rgb.fill(rgb.reduce((sum, channel, index) => sum + channel * rgbLuminance[index], 0));
        return [...rgb, opaque ? 1 : vertexOpacity(fallback ? 255 : Math.round(alpha * 255), opacity)];
      })));
      return tiles.get(key);
    }
    function paintBitmap(run, y, effectColor, straight = false) {
      const tile = effectColor === undefined && run.bitmap.record.picture.tint ? tileFor(run.style.gradient, straight) : undefined;
      return tile ? multiplyBitmapGradient(drawBitmapGlyph(run, y, "#ffffff", 1, false, straight), tile) :
        drawBitmapGlyph(run, y, effectColor ?? faceColor(run.style.color ?? a.color ?? "#000000"), opacity, Boolean(effectColor), straight);
    }
    const editorMetrics = editorFontMetrics(a.fontSize);
    const atlasQuads = editorMetrics && !stencil && !straightPaint && !bitmap && trueTypeGeometry.size &&
      (!a.blend || a.blend === "normal") && textMeshQuads(entry, { captureInk: true, requireTiles: true });
    const lineQuads = !editorMetrics && !stencil && lines.flatMap(({ y, decorations = [] }) =>
      decorations.map((decoration) => textDecorationQuad(entry, decoration, y)));
    const drawDecorations = lineQuads && lineQuads.length > 0 && lineQuads.every(Boolean);
    const lineRects = (effectColor) => drawDecorations ? lineQuads.map(({ x, y, width, height, color, gradient }) => {
      const tile = effectColor === undefined && tileFor(gradient);
      return tile ? glyphTileUse(tile, x, y, width, height) :
        create("rect", { x, y, width, height, fill: sceneColor(effectColor ?? faceColor(color), undefined, opacity) });
    }) : [];
    const label = !atlasQuads && create("text", {
      "font-family": entry.font,
      "font-size": fontSize,
      "font-weight": flag(a.bold) ? "bold" : undefined,
      "font-style": flag(a.italic) ? "italic" : undefined,
      "text-decoration": !drawDecorations && canDecorate({})
        ? [flag(a.underline) && "underline", flag(a.strike) && "line-through"].filter(Boolean).join(" ") || undefined : undefined,
      "font-kerning": "none",
      // Match the logical placement even when the device profile changes the SVG scale.
      "text-rendering": "geometricPrecision",
      "dominant-baseline": "alphabetic",
      fill: sceneColor(faceColor(a.color), `rgba(0,0,0,${vertexOpacity(255, opacity)})`, opacity)
    });
    if (label) {
      label.style.whiteSpace = "pre";
      label.style.fontVariantLigatures = "none";
    }
    const images = [];
    const inlineImages = [];
    const bitmapGlyphs = [];
    function tintPlatformGlyph(node, color) {
      const [red, green, blue, alpha] = color === "none" ? [0, 0, 0, 0]
        : colorChannels(color, opacity) ?? [0, 0, 0, vertexOpacity(255, opacity)];
      // FairyGUI's DynamicFont uses atlas coverage and takes the RGB from the text format.
      // shortcut: Keep browser glyph coverage until the native platform outlines can be rasterized.
      const rgb = [red, green, blue].flatMap((channel) => [0, 0, 0, 0, linear ? toLinearColor(channel / 255) : channel / 255]);
      node.setAttribute("fill", "#000000");
      applyColorMatrix(node, [...rgb, 0, 0, 0, alpha, 0]);
    }
    function appendRun(span, run, y, text, positions, fill) {
      const { style } = run;
      const child = create("tspan", {
        x: positions.join(" "),
        y: run.offsetY ? y + run.offsetY : undefined,
        "font-size": run.size,
        "font-family": style.family,
        "font-weight": style.bold ? "bold" : undefined,
        "font-style": style.italic ? "italic" : undefined,
        "text-decoration": !drawDecorations && canDecorate(style)
          ? [style.underline && "underline", style.strike && "line-through"].filter(Boolean).join(" ") || undefined : undefined,
        fill: fill ?? sceneColor(faceColor(style.color), undefined, opacity)
      });
      if (run.platformFallback) {
        child.setAttribute("data-fairy-platform-glyph", "");
        if (!fill) tintPlatformGlyph(child, faceColor(style.color ?? a.color));
      }
      child.textContent = text;
      span.append(child);
    }
    for (const { x, y, runs } of lines) {
      const span = label && create("tspan", { x, y });
      for (const run of runs) {
        if (run.bitmap) {
          const glyph = paintBitmap(run, y);
          if (glyph) {
            images.push(glyph);
            if (effects) bitmapGlyphs.push([run, y]);
          }
          continue;
        }
        if (run.image) {
          if (run.image.visual) {
            const position = [run.x, Math.fround(y - run.ascent)].map((value) => unityPlay ? value : Math.trunc(value));
            const icon = create("g", {
              transform: "translate(" + position.join(" ") + ")", opacity: vertexOpacity(255, opacity),
            });
            icon.append(run.image.visual.cloneNode(true));
            images.push(icon);
            if (straightPaint?.capture) inlineImages.push(icon);
          }
          continue;
        }
        if (!span) continue;
        const style = run.style;
        const tile = tileFor(style.gradient);
        if (tile && textContext) {
          const font = canvasFont(style.family ?? entry.font, run.size, flag(a.bold) || style.bold, flag(a.italic) || style.italic);
          let index = 0;
          for (const character of run.text) {
            const x = run.positions[index++];
            const bounds = measureBrowserText(font, character);
            const left = bounds.actualBoundingBoxLeft ?? 0, right = bounds.actualBoundingBoxRight ?? bounds.width;
            const ascent = bounds.actualBoundingBoxAscent ?? run.size, descent = bounds.actualBoundingBoxDescent ?? 0;
            const width = left + right, height = ascent + descent;
            appendRun(span, run, y, character, [x], width > 0 && height > 0 && Number.isFinite(x) ?
              gradientPattern(tile, x - left, y + (run.offsetY ?? 0) - ascent, width, height) : undefined);
          }
        } else {
          appendRun(span, run, y, run.text, run.positions);
        }
      }
      if (span) label.append(span);
    }
    const result = !label || bitmap || images.length || effects || drawDecorations ? create("g") : label;
    if (fallback) {
      faceAlphaArtwork.set(art, true);
      result.setAttribute("data-fairy-face-alpha", key);
    }
    if (!observation && entry.shown && (prior || opacity !== 1 || translucent)) {
      hasDrawnTextMeshes = true;
      result.setAttribute("data-fairy-text-mesh", "");
      drawnTextMeshes.set(result, { key, opacity, signature, fallback });
    }
    if ((bitmap || atlasQuads) && !inputText(entry.node, a)) {
      const value = entry.textRuns.map(({ text }) => text).join("");
      if (value) {
        result.setAttribute("role", "img");
        result.setAttribute("aria-label", value);
      }
    }
    if (atlasQuads) {
      const base = faceColor(a.color);
      const baseColor = base === "none" || colorChannels(base) ? base : "#000000";
      function paintAtlas(offsets, effectColor) {
        for (const [dx, dy] of offsets) for (const quad of atlasQuads) {
          const tile = effectColor === undefined && tileFor(quad.gradient);
          if (tile) { result.append(gradientCoverage(tile, quad, dx, dy)); continue; }
          const requested = effectColor ?? faceColor(quad.color);
          const color = requested === "none" || colorChannels(requested) ? requested : baseColor;
          if (color === "none") continue;
          const fragment = textCoverage(quad, dx, dy, sceneColor(color, undefined, opacity));
          if (quad.ink?.tile) {
            fragment.setAttribute("opacity", colorChannels(color, opacity)?.[3] ?? vertexOpacity(255, opacity));
            const tint = tintMatrix(color, false, 1, linear);
            if (tint) tint[18] = 1;
            applyColorMatrix(fragment, tint);
          }
          result.append(fragment);
        }
      }
      if (shadow) paintAtlas(shadowOffsets, shadowColor);
      if (outline.length) paintAtlas(outline, colorChannels(a.strokeColor) ? a.strokeColor : "#000000");
      paintAtlas([[0, 0]]);
    } else if (effects) {
      const glyphs = create("defs");
      result.append(glyphs);
      function paintGlyphCopies(color, offsets) {
        const id = nextId();
        const source = create("g", { id });
        const ink = label.cloneNode(true);
        ink.setAttribute("fill", sceneColor(color, undefined, opacity));
        for (const run of ink.querySelectorAll("[fill]")) {
          if (run.hasAttribute("data-fairy-platform-glyph")) tintPlatformGlyph(run, color);
          else run.removeAttribute("fill");
        }
        source.append(ink, ...lineRects(color), ...bitmapGlyphs.map(([run, y]) => drawBitmapGlyph(run, y, color, opacity, true)));
        glyphs.append(source);
        for (const [x, y] of offsets) {
          result.append(create("use", { href: "#" + id, x, y, "aria-hidden": "true", "pointer-events": "none" }));
        }
      }
      if (shadow) paintGlyphCopies(shadowColor, shadowOffsets);
      if (outline.length) paintGlyphCopies(colorChannels(a.strokeColor) ? a.strokeColor : "#000000", outline);
    }
    if (straightPaint) {
      const { artwork, quads, capture } = straightPaint;
      // Text and packed BMFont sample glyph coverage into alpha. None adds RGB across each quad.
      function addGlyphQuads(offsets, effectColor) {
        for (const [dx, dy] of offsets) for (const quad of quads) {
          const { x, y, width, height, color, topShift, bottomShift, ink, bitmap } = quad;
          if (bitmap) {
            const glyph = (straight) => {
              const image = paintBitmap(bitmap.run, bitmap.baseline, effectColor, straight);
              const layer = create("g", { transform: dx || dy ? `translate(${dx} ${dy})` : undefined });
              if (flag(a.grayed)) applyColorMatrix(layer, tintMatrix(undefined, true));
              if (image) layer.append(image);
              return layer;
            };
            if (capture && !capture.painterNone) capture.alpha.push({ node: glyph(false), mode: capture.normalSource && bitmap.packed ? "text-alpha" : "add" });
            if (!bitmap.packed || capture?.normalSource) {
              artwork.append(glyph(!capture?.normalSource));
              continue;
            }
          }
          const gradient = effectColor === undefined && quad.gradient;
          if (gradient) {
            const gray = flag(a.grayed);
            const face = capture && !bitmap && tileFor(gradient, false, gray);
            if (face && (!ink || ink.d || ink.tile)) {
              const fragment = gradientCoverage(face, quad, dx, dy);
              if (!capture.painterNone) capture.alpha.push({ node: fragment.cloneNode(true), mode: capture.normalSource ? "text-alpha" : "add" });
              if (capture.normalSource) { artwork.append(fragment); continue; }
            }
            const rgb = !capture?.normalSource && tileFor(gradient, true, gray);
            if (rgb) { artwork.append(glyphTileUse(rgb, x + dx, y + dy, width, height, topShift, bottomShift)); continue; }
          }
          const fill = straightVertexPaint(effectColor ?? color, [255, 255, 255], linear, flag(a.grayed));
          const left = x + dx, top = y + dy;
          if (capture) {
            const opacityByte = colorChannels(effectColor ?? faceColor(color), opacity)?.[3] ?? vertexOpacity(255, opacity);
            if (!bitmap && opacityByte && (!ink || ink.d || ink.tile)) {
              const fragment = (fill) => {
                const node = textCoverage({ x, y, width, height, topShift, bottomShift, ink }, dx, dy, fill);
                node.setAttribute("opacity", opacityByte);
                return node;
              };
              if (!capture.painterNone) {
                // The Text shader uses SrcAlpha for alpha too, so an isolated normal glyph contributes A².
                capture.alpha.push({ node: fragment("white"), mode: capture.normalSource ? "text-alpha" : "add" });
              }
              if (capture.normalSource) {
                const source = fragment(fill);
                if (ink?.tile) {
                  const tint = tintMatrix(effectColor ?? color, flag(a.grayed), 1, linear);
                  if (tint) tint[18] = 1;
                  applyColorMatrix(source, tint);
                }
                artwork.append(source);
              }
            }
            if (capture.normalSource) continue;
          }
          const attrs = { fill, "shape-rendering": "crispEdges" };
          if (topShift || bottomShift) {
            const d = graphPath(textQuadCorners({ x, y, width, height, topShift, bottomShift }, dx, dy));
            artwork.append(create("path", { ...attrs, d }));
          } else artwork.append(create("rect", { ...attrs, x: left, y: top, width, height }));
        }
      }
      if (shadowOffsets.length) addGlyphQuads(shadowOffsets, shadowColor);
      if (outline.length) addGlyphQuads(outline, colorChannels(a.strokeColor) ? a.strokeColor : "#000000");
      addGlyphQuads([[0, 0]]);
      if (capture) for (const image of inlineImages) {
        // RichText draws the text mesh first, then each inline Image with additive alpha.
        const layer = image.cloneNode(true);
        if (flag(a.grayed)) applyColorMatrix(layer, tintMatrix(undefined, true));
        artwork.append(layer);
        if (!capture.painterNone) capture.alpha.push({ node: image.cloneNode(true), mode: "add" });
      }
    }
    if (result !== label) result.append(...(label ? [label] : []), ...lineRects(), ...images);
    if (clipInput && inputText(entry.node, a)) {
      const [width, height] = entry.text.displaySize ?? entry.box.slice(2);
      clip(result, Math.max(0, width - 2 * textGutter), Math.max(0, height - 2 * textGutter), textGutter, textGutter);
    }
    return result;
  }

  function drawInputCapture(entry, opacity, textKey, baseSize, filter, input = {}) {
    const [width, height] = entry.text.displaySize ?? baseSize;
    const painterNone = entry.a.blend === "none";
    const artwork = create("g");
    const capture = { width, height, alpha: [], matrix: filter.matrix, type: "input", normalSource: true,
      isolated: true, painterNone, input };
    const quads = textMeshQuads(entry, { captureInk: true });
    const visual = drawText(entry, opacity, textKey, false, quads && { artwork, quads, capture });
    if (quads) capture.rgb = [...artwork.children];
    else {
      // shortcut: Treat platform font text as one coverage layer when its glyph masks are unavailable.
      const fallback = visual.cloneNode(true);
      if (flag(entry.a.grayed)) applyColorMatrix(fallback, tintMatrix(undefined, true));
      capture.rgb = [fallback];
      if (!painterNone) capture.alpha = [{ node: visual.cloneNode(true), mode: "text-alpha" }];
    }
    if (input.caret) {
      capture.rgb.unshift(copyArtwork(input.selection));
      capture.rgb.push(copyArtwork(input.caret));
      if (!painterNone) {
        capture.alpha.unshift({ node: copyArtwork(input.selection), mode: "add" });
        capture.alpha.push({ node: copyArtwork(input.caret), mode: "add" });
      }
    }
    filteredCaptures.set(filter.owner, capture);
    if (painterNone) straightBlendClip(filter.owner);
    else markDrawableBlend(filter.owner, "normal");
    return visual;
  }

  function drawInput(entry, width, height, key, opacity, textKey, filter) {
    const a = entry.a;
    const password = flag(a.password);
    const following = typeof options.onSharedInput === "function";
    const restriction = inputRestriction(a.restrict);
    if (a.restrict && !restriction) {
      issue("input-restrict", t("Metin filtresi önizlemede desteklenmiyor.", "Text restriction is unsupported in preview."), entry.node);
    }
    const writable = !no(a.editable) && !flag(a.readOnly) && !(following && password) && (!a.restrict || Boolean(restriction));
    const multiline = !flag(a.singleLine) && !password;
    const result = create("g");
    const display = create("g", { "aria-hidden": "true", "pointer-events": "none", "data-fairy-input-text": "" });
    const aperture = clip(display, Math.max(0, width - 2 * textGutter), Math.max(0, height - 2 * textGutter), textGutter, textGutter);
    const ink = create("g", { "data-fairy-input-capture-ink": filter ? "" : undefined });
    const input = filter && { ink, selection: create("g", { "data-fairy-input-filter-selection": "" }),
      caret: create("g", { "data-fairy-input-filter-caret": "" }) };
    if (input) defs.append(input.selection, input.caret);
    display.append(ink);
    const frame = create("foreignObject", { width, height, "pointer-events": "all", opacity });
    frame.style.display = "var(--fairy-projected-input, inline)";
    const control = doc.createElement(multiline ? "textarea" : "input");
    if (!multiline) control.type = password ? "password" : "text";
    control.value = a.text ?? "";
    let committedValue = control.value;
    let inputSelection;
    const prompt = styledRuns(String(a.prompt ?? ""), true, false, true).map(({ text }) => text).join("");
    control.placeholder = prompt;
    control.readOnly = !writable;
    if (following && password) control.tabIndex = -1;
    const maxLength = Math.trunc(numeric(a.maxLength));
    // Unity opens NamePhonePad for 6, which has no dedicated HTML input mode.
    const keyboard = { 3: "url", 4: "numeric", 5: "tel", 6: "text", 7: "email", 10: "search", 11: "decimal" }[a.keyboardType];
    if (keyboard) control.inputMode = keyboard;
    control.autocomplete = "off";
    control.spellcheck = false;
    const inkColor = paint(a.color, "#000");
    control.setAttribute("data-fairy-input-control", "");
    if (filter) control.setAttribute("data-fairy-input-filter-control", "");
    control.style.webkitTextFillColor = "transparent";
    Object.assign(control.style, {
      pointerEvents: "auto",
      boxSizing: "border-box",
      width: "100%",
      height: "100%",
      margin: "0",
      padding: "0 " + textGutter + "px",
      border: "0",
      outline: "none",
      borderRadius: "0",
      background: "transparent",
      opacity: "0",
      resize: "none",
      scrollbarWidth: "none",
      color: "transparent",
      caretColor: filter ? "transparent" : inkColor,
      fontFamily: entry.font,
      fontWeight: flag(a.bold) ? "bold" : "normal",
      fontStyle: flag(a.italic) ? "italic" : "normal",
      fontKerning: "none",
      fontVariantLigatures: "none",
      textAlign: ["left", "center", "right"].includes(a.align) ? a.align : "left"
    });
    control.setAttribute("aria-label", prompt || a.name || t("Metin girişi", "Text input"));
    registerFocus(control, key);
    let displayed = control.value || null;
    let promptLayout = displayed === null && doc.activeElement?.getAttribute?.("data-fairy-play-key") !== key ? entry.text : undefined;
    let layout;
    function paintSelection() {
      if (!input || !layout?.inputLines) return;
      const editing = doc.activeElement === control && !control.hasAttribute("data-fairy-composing");
      if (!editing) {
        input.selection.replaceChildren();
        input.caret.replaceChildren();
        return;
      }
      const fieldWidth = layout.displaySize?.[0] ?? width;
      const { selectionStart, selectionEnd, selectionDirection } = control;
      const { caret, selection } = inputSelectionGeometry(layout.inputLines, control.value,
        selectionStart, selectionEnd, selectionDirection === "backward", fieldWidth, a.align !== "center" && a.align !== "right", textGutter);
      const highlight = sceneColor(unityPlay ? "#80ffdf8d" : "#466ab0", undefined, opacity);
      input.selection.replaceChildren(...selection.map((rect) => create("rect", { ...rect, fill: highlight, "shape-rendering": "crispEdges" })));
      const caretWidth = unityPlay ? Math.max(1, 1 / viewport.scale) : 1;
      const color = sceneColor(a.color, `rgba(0,0,0,${vertexOpacity(255, opacity)})`, opacity);
      input.caret.replaceChildren(...(writable ? [create("rect", { ...caret, width: caretWidth, fill: color,
        "shape-rendering": "crispEdges", "data-fairy-input-blink": "" })] : []));
    }
    function scrollInk() {
      const editing = doc.activeElement === control;
      const overflow = control.scrollWidth - control.clientWidth;
      const displayedWidth = layout.displaySize?.[0] ?? width;
      const left = editing && overflow > 0 ? control.scrollLeft / overflow * Math.max(0, layout.textWidth - displayedWidth) : 0;
      const top = editing ? control.scrollTop : 0;
      ink.setAttribute("transform", `translate(${-left} ${-top})`);
      if (input) {
        placeBlendArtwork(ink);
        paintSelection();
      }
    }
    function paintInput(text) {
      layout = text;
      const displayedHeight = text.displaySize?.[1] ?? height;
      if (text.displaySize) {
        const [displayedWidth] = text.displaySize;
        frame.setAttribute("width", displayedWidth);
        frame.setAttribute("height", displayedHeight);
        aperture.setAttribute("width", Math.max(0, displayedWidth - 2 * textGutter));
        aperture.setAttribute("height", Math.max(0, displayedHeight - 2 * textGutter));
      }
      const value = { ...entry, text };
      const visual = filter ? drawInputCapture(value, opacity, textKey, [width, height], filter, input)
        : drawText(value, opacity, textKey, false);
      ink.replaceChildren(visual);
      if (art.parentNode === mount && rememberTextMeshes(ink)) options.onObservationChange?.();
      const line = Math.max(1, text.lineHeight);
      control.style.fontSize = text.fontSize + "px";
      control.style.letterSpacing = text.spacing + "px";
      control.style.lineHeight = line + "px";
      if (textContext && text.lines.length) {
        const font = [control.style.fontStyle, control.style.fontWeight, control.style.fontSize, entry.font].join(" ");
        if (password) {
          // Match the browser's password caret advance to the rendered asterisks.
          control.style.letterSpacing = text.spacing + text.passwordAdvance - measureBrowserText(font, "•").width + "px";
        }
        const { fontBoundingBoxAscent: ascent, fontBoundingBoxDescent: descent } = measureBrowserText(font, "M");
        const firstLine = text.lines[0];
        const baseline = firstLine.y + (firstLine.runs.length ? 0 : text.fontSize);
        const offset = baseline - (ascent + (line - ascent - descent) / 2 + (multiline ? 0 : (displayedHeight - line) / 2));
        if (Number.isFinite(offset)) {
          control.style.paddingTop = Math.max(0, offset * (multiline ? 1 : 2)) + "px";
          control.style.paddingBottom = Math.max(0, multiline ? textGutter : -offset * 2) + "px";
        }
      }
      scrollInk();
      if (filter && art.parentNode === mount) refreshBlendArtwork();
    }
    function paintValue() {
      if (control.value === displayed) return;
      displayed = control.value;
      const runs = [{ text: inputValueText(displayed, password), style: {} }];
      paintInput(textGeometry(entry.node, a, entry.box.slice(), entry.font, runs));
    }
    function composition(active) {
      control.toggleAttribute("data-fairy-composing", active);
      control.style.color = control.style.webkitTextFillColor = active ? inkColor : "transparent";
      if (active) ink.setAttribute("visibility", "hidden"); else ink.removeAttribute("visibility");
      if (input) {
        control.style.caretColor = active ? inkColor : "transparent";
        placeBlendArtwork(ink);
        paintSelection();
      }
    }
    const publishValue = (edit) => following
      ? options.onSharedInput(key, control.value, edit)
      : options.onInteraction({ key, value: control.value, refresh: false, sensitive: password });
    function restrictedValue(edit) {
      const inserted = restriction(inputFieldValue(edit.text, multiline, 0, following));
      return {
        text: edit.before.slice(0, edit.start) + inserted + edit.before.slice(edit.end),
        caret: edit.start + inserted.length,
      };
    }
    function commitInput(publish = true, edit) {
      if (!responding() || control.hasAttribute("data-fairy-composing")) return false;
      if (publish && restriction) edit ??= inputFieldEdit(committedValue, control.value, inputSelection);
      const session = following && inputEditStarts.get(control)?.session;
      if (edit && session) edit = { ...edit, session };
      inputSelection = undefined;
      const accepted = edit && restrictedValue(edit);
      const tooLarge = following && edit && !validSharedInputEdit(edit);
      const replacement = tooLarge ? { text: committedValue }
        : inputFieldReplacement(accepted?.text ?? control.value, multiline, maxLength, following,
          publish ? accepted?.caret ?? control.selectionStart : undefined);
      let limited = replacement.text;
      const sendEdit = following && publish && restriction && edit;
      const queued = !sendEdit || limited === committedValue || options.onSharedInput(key, limited, edit);
      if (!queued) limited = committedValue;
      const changed = committedValue !== limited;
      committedValue = limited;
      if (changed) inputEditCheckpoints.delete(key);
      if (limited !== control.value) {
        const { selectionStart, selectionEnd, selectionDirection } = control;
        control.value = limited;
        const nextCaret = tooLarge || !queued ? edit.start : replacement.caret ?? accepted?.caret;
        if (nextCaret !== undefined) {
          const caret = Math.min(nextCaret, limited.length);
          control.setSelectionRange(caret, caret);
        } else control.setSelectionRange(selectionStart, selectionEnd, selectionDirection);
      }
      if (control.value !== displayed) paintValue();
      else if (input) paintSelection();
      if (publish && changed && !sendEdit) publishValue(edit);
      return true;
    }
    function restoreValue(original) {
      control.value = original;
      committedValue = control.value;
      inputEditCheckpoints.delete(key);
      paintValue();
      publishValue();
    }
    paintInput(entry.text);
    control.addEventListener("focus", () => {
      inputEditStarts.set(control, { value: control.value, session: following && restriction ? ++sharedInputSession : undefined });
      control.style.opacity = "1";
      control.placeholder = "";
      paintValue();
      scrollInk();
    });
    async function paintIdleInput() {
      if (control.value || !a.prompt) {
        paintValue();
        return;
      }
      if (!promptLayout) {
        const attrs = { ...a, text: "" };
        const runs = await prepareTextRuns(entry.node, attrs);
        promptLayout = textGeometry(entry.node, attrs, entry.box.slice(), entry.font, runs);
      }
      if (!responding() || control.value || doc.activeElement === control) return;
      displayed = null;
      paintInput(promptLayout);
    }
    control.addEventListener("blur", () => {
      control.style.opacity = "0";
      control.placeholder = prompt;
      composition(false);
      scrollInk();
      void paintIdleInput();
    });
    control.addEventListener("scroll", scrollInk);
    if (input) for (const event of ["select", "selectionchange", "keyup", "pointerup"]) control.addEventListener(event, paintSelection);
    control.addEventListener("keydown", (event) => {
      if (!responding() || event.isComposing || control.hasAttribute("data-fairy-composing")) return;
      if (event.key !== "Escape" && (event.key !== "Enter" || multiline)) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Escape") {
        const start = inputEditStarts.get(control);
        if (start && start.value !== control.value) {
          if (following && restriction) {
            options.onSharedInput(key, start.value, { before: committedValue, session: start.session, restore: true });
          } else restoreValue(start.value);
        }
      }
      control.blur();
    });
    if (writable) {
      if (restriction) control.addEventListener("beforeinput", () => {
        if (!control.hasAttribute("data-fairy-composing")) inputSelection = [control.selectionStart, control.selectionEnd];
      });
      if (!password) {
        control.setAttribute("data-fairy-shared-input", "");
        sharedInputControls.set(control, (value, publish, origin) => {
          if (!responding() || control.readOnly || control.hasAttribute("data-fairy-composing")) return false;
          const edit = typeof value === "object" ? value : undefined;
          if (edit ? !restriction || edit.before !== committedValue : publish && restriction) return false;
          const previous = inputEditCheckpoints.get(key);
          const continued = origin && edit?.session && previous?.origin === origin &&
            previous.session === edit.session && previous.textKey === textKey && previous.after === committedValue;
          if (edit?.restore && (!publish || !continued)) return false;
          const focused = doc.activeElement === control;
          const { selectionStart, selectionEnd, selectionDirection } = control;
          if (!edit) {
            const limited = inputFieldValue(value, multiline, maxLength, following);
            if (limited === control.value) return true;
            control.value = limited;
          }
          const before = committedValue;
          if (edit?.restore) restoreValue(previous.original);
          else {
            if (!commitInput(publish, edit)) return false;
            if (publish && origin && edit?.session && committedValue !== before) {
              inputEditCheckpoints.set(key, { origin, session: edit.session, textKey, after: committedValue,
                original: continued ? previous.original : before });
            }
          }
          if (focused && typeof selectionStart === "number") {
            control.setSelectionRange(selectionStart, selectionEnd, selectionDirection);
            scrollInk();
          }
          if (!focused && !control.value) void paintIdleInput();
          return true;
        });
      }
      control.addEventListener("compositionstart", () => {
        if (restriction) inputSelection = [control.selectionStart, control.selectionEnd];
        composition(true);
      });
      control.addEventListener("compositionend", () => {
        composition(false);
        commitInput();
      });
      control.addEventListener("input", (event) => {
        if (!event.isComposing) commitInput();
      });
    }
    frame.append(control);
    result.append(display, frame);
    return result;
  }

  const renderWindow = doc.defaultView;
  const renderClock = renderWindow?.performance;
  const listWorkMs = playing ? 5 : 8;
  let listWorkDeadline = renderClock ? renderClock.now() + listWorkMs : 0;
  let listPause;

  async function mapListRows(rows, draw, batchSize = 16) {
    if (!current()) return null;
    if (rows.length < batchSize * 4 || !renderClock || !renderWindow.setTimeout) return Promise.all(rows.map(draw));
    const result = [];
    for (let start = 0; start < rows.length; start += batchSize) {
      if (listPause || renderClock.now() >= listWorkDeadline) {
        // Give input a task boundary while leaving the last committed scene visible.
        listPause ??= (renderWindow.scheduler?.yield?.() ??
          new Promise(resolve => renderWindow.setTimeout(resolve, 0))).then(() => {
          listWorkDeadline = renderClock.now() + listWorkMs;
          listPause = undefined;
        });
        await listPause;
        if (!current()) return null;
      }
      const batch = await Promise.all(rows.slice(start, start + batchSize).map((row, index) => draw(row, start + index)));
      if (!current()) return null;
      result.push(...batch);
    }
    return result;
  }

  async function drawList(entry, width, height, context) {
    const { node, a } = entry;
    const rowNavigation = !playing && context.lineage.length === 1 && typeof onOpen === "function";
    const listTemplate = index.url(a.defaultItem);
    const combo = context.comboPopup?.list === node ? context.comboPopup : undefined;
    const direction = a.scroll ?? (["pagination", "row", "flow_vt"].includes(a.layout) ? "horizontal" : "vertical");
    const scroll = a.overflow === "scroll" ? prepareScroll(a, [width, height], direction, node) : null;
    const revealOnClick = Boolean(scroll && !no(a.scrollItemToViewOnClick));
    const sourceItems = nodesOf(node, "item");
    const available = Math.max(0, context.budget.entries);
    const all = sourceItems.length > available ? sourceItems.slice(0, available) : sourceItems;
    if (all.length !== sourceItems.length) issue("preview-limit", t("Önizleme öğe sınırına ulaşıldı.", "Preview element limit reached."), node);
    const rowProperties = entry.descendantProperties && new Map();
    if (rowProperties) routeInstanceProperties(rowProperties, all, entry.descendantProperties);
    const noteRowKey = (item) => {
      const { id, name } = attrsOf(item);
      return id ? "id:" + id : name ? "name:" + name : undefined;
    };
    const noteRows = context.noteScope && entry.raw.id ? new Map() : null;
    if (noteRows) for (const item of all) {
      const key = noteRowKey(item);
      if (key) noteRows.set(key, noteRows.has(key) ? null : item);
    }
    const hierarchy = isTreeList(node) ? treeRows(all) : null;
    if (hierarchy?.some((row) => row.level !== row.sourceLevel)) {
      issue("tree-level", t("Ağaçta ebeveyni olmayan veya seviye atlayan düğüm var.", "The tree has an orphan or skips a level."), node);
    }
    const group = create("g");
    const items = await mapListRows(all, async (item, order) => {
      const url = attrsOf(item).url;
      const resource = url ? index.url(url) : listTemplate;
      const contents = await readComponent(resource, item);
      if (!resource || !contents) {
        issue("list-template", t("Liste şablonu bulunamadı: ", "List template not found: ") + (url || a.defaultItem || t("satır şablonu", "row template")), node);
        return null;
      }
      const custom = rowProperties?.get(item.key);
      const props = custom && { title: custom.text, icon: custom.icon };
      const fields = attrsOf(item);
      // FairyGUI's published GList skips empty title and icon overrides.
      const display = combo ? fields : listItemDisplayAttrs(fields);
      const instance = display === fields ? item : { ...item, attrs: display };
      const { type, values } = extensionProps(contents.root, instance, undefined, undefined, props);
      const button = type === "Button";
      const common = (values.mode ?? "Common") === "Common";
      const attrs = attrsOf(contents.root);
      return { contents, resource, item, instance, order, button, common, values, props, descendantProperties: custom?.descendants,
        size: numbers(attrs.size, [0, 0]), restrictSize: attrs.restrictSize };
    });
    if (!items || !current()) return group;
    const controllerIndex = (name) => context.choices.get(name)?.findIndex((page) => page.id === context.state.get(name)) ?? -1;
    const controllerSelection = combo || a.selectionMode === "none" ? -1 : controllerIndex(a.selectionController);
    const content = create("g");
    const key = context.scrollKey + "/" + node.key;
    const controllerPages = context.choices.get(a.selectionController);
    const controllerPage = context.state.get(a.selectionController);
    const getListState = () => playing ? options.interactions?.get(key) : undefined;
    const listState = getListState();
    const visible = items.filter((item, order) => {
      if (!hierarchy) return Boolean(item);
      const row = hierarchy[order];
      const expanded = nodesOf(item?.contents.root, "controller").find((controller) => attrsOf(controller).name === "expanded");
      const pages = [...pairMap(attrsOf(expanded).pages).keys()];
      const authored = instanceControllerBindings(row.item, item?.contents.root).findLast(([name]) => name === "expanded")?.[1];
      row.expanded = row.folder && (listState?.expanded?.[order] ?? (pages[0] === undefined || authored !== pages[0]));
      row.visible = Boolean(item && (!row.parent || row.parent.visible && row.parent.expanded));
      return row.visible;
    });
    const controllerItem = visible[controllerSelection];
    const selected = controllerItem?.order ?? -1;
    const initialRows = controllerItem?.button && !controllerItem.common ? [selected] : [];
    const rowsForPage = (state) => !controllerPages || state?.controllerPage === controllerPage ? state?.rows : undefined;
    const selectedRows = new Set(rowsForPage(listState) ?? initialRows);
    const multiple = a.selectionMode?.startsWith("multiple");
    const allowInteraction = context.allowInteraction && !no(a.touchable);
    const canSelect = allowInteraction && a.selectionMode !== "none" && items.some((item) => item?.button && !item.common);
    if (hierarchy && allowInteraction) {
      content.setAttribute("role", "tree");
      content.setAttribute("aria-label", a.name || t("Ağaç listesi", "Tree list"));
      if (multiple) content.setAttribute("aria-multiselectable", "true");
    }
    function withoutTreeDescendants(rows, order) {
      const level = hierarchy[order].level;
      let end = order + 1;
      while (end < hierarchy.length && hierarchy[end].level > level) end++;
      return [...rows].filter((index) => index <= order || index >= end);
    }
    function expansion(order, expanded, rows) {
      const state = getListState();
      // GTree removes collapsed cells; GList.AddChildAt clears their selection on reinsertion.
      return { expanded: { ...state?.expanded, [order]: expanded },
        rows: withoutTreeDescendants(rows ?? rowsForPage(state) ?? initialRows, order), controllerPage };
    }
    const fold = flag(a.foldInvisibleItems);
    const measured = await mapListRows(visible, async (item) => {
      const rowKey = key + "/" + item.order;
      const itemSelected = combo ? combo.index === item.order : playing || selected >= 0 ? selectedRows.has(item.order) : undefined;
      const touchable = !no(attrsOf(item.item).touchable);
      const rowEnabled = allowInteraction && touchable;
      const row = hierarchy?.[item.order];
      const noteKey = noteRows && noteRowKey(item.item);
      const safeRow = entry.safeChildren && safeMode(attrsOf(item.instance));
      const instanceOptions = {
        instance: item.instance,
        props: item.props,
        descendantProperties: item.descendantProperties,
        parentController: context.state,
        selected: itemSelected,
        buttonState: rowEnabled && item.button ? liveButtonState(item.contents.root, rowKey, !item.common && itemSelected, undefined, item.contents.path) : undefined,
        scrollKey: rowKey,
        safeChildren: safeRow?.children,
        allowInteraction: rowEnabled,
        allowHit: context.allowHit && touchable,
        ancestorAlpha: context.alpha,
        tilted: context.tilted,
        budget: context.budget,
        transient: context.transient,
        stageOnly: context.stageOnly,
        stageSounds: context.stageSounds,
        noteScope: noteRows?.get(noteKey) === item.item && item.resource.key
          ? [...context.noteScope, [entry.raw.id, noteKey, item.resource.key]] : undefined
      };
      if (row) instanceOptions.treeRow = {
        folder: row.folder, expanded: row.expanded, indent: row.level * Math.max(0, numeric(a.indent, 30)),
        setExpanded: row.folder && rowEnabled ? (expanded) => options.onInteraction({
          key, value: { ...getListState(), ...expansion(item.order, expanded) },
        }) : undefined,
      };
      const root = playing && publishedGroupSource(item.contents.root);
      const path = item.contents.path;
      let hidden = false;
      if (root && !context.detached && !context.lineage.includes(path) && context.lineage.length < 25 && transitionsOf(root).some(({ items }) =>
        items.some(({ type, target }) => type === "Visible" && !target))) {
        // Owner transitions can hide a row without changing its selection index.
        const componentOptions = playComponentOptions(root, path, instanceOptions);
        const prepared = setupComponent(root, componentOptions, false);
        Object.assign(prepared.context, { scrollKey: rowKey, transient: context.transient });
        const tracks = await timelineTracks(root, path, prepared.context, false);
        const visibility = {};
        for (const { items, time } of tracks.get("") ?? []) {
          sampleTransition(visibility, items.filter(({ type }) => type === "Visible"), time);
        }
        hidden = no(visibility.visible);
        instanceOptions.preparedComponent = { ...prepared, componentOptions, tracks };
        if (hidden) Object.assign(instanceOptions, { stageOnly: true, allowInteraction: false, allowHit: false });
      }
      const measure = hidden && fold ? null : await prepareContainerMeasure(item.contents, item.size, context.lineage, instanceOptions);
      if (measure) instanceOptions.containerMeasured = true;
      return { ...item, rowKey, itemSelected, rowEnabled: rowEnabled && !hidden, hidden, measure, instanceOptions, safeRow };
    });
    if (!measured || !current()) return group;
    const scrollLayout = await scroll;
    if (!current()) return group;
    const { items: laidOut, contentSize, alignment } = listPositions(measured, a, width, height, unityPlay, scrollLayout?.extent);
    const [top, bottom, left, right] = numbers(a.margin, [0, 0, 0, 0]);
    const rowOrigin = [left + alignment[0], top + alignment[1]];
    if ((scrollLayout?.flags & 4) && !no(a.autoItemSize ?? a.autoResizeItem)) {
      const axis = a.layout === "row" ? 1 : !a.layout || a.layout === "column" ? 0 : -1;
      const hiddenBar = scrollLayout.thickness[axis];
      if (hiddenBar && contentSize[1 - axis] - scrollLayout.marginSize[1 - axis] <= scrollLayout.extent[1 - axis]) {
        const widened = scrollLayout.extent[axis] + hiddenBar;
        // FairyGUI resizes the items after measuring content and keeps the original scroll bounds.
        for (const item of laidOut) {
          const size = [item.width, item.height];
          size[axis] = widened;
          [item.width, item.height] = limitedSize(size, item.restrictSize);
        }
      }
    }
    let listScroll;
    const revealClickedRow = ({ x, y, width, height }) => {
      if (revealOnClick) listScroll?.scrollToItem([x, y, width, height]);
    };
    function listenForRowRightClick(target, rowKey, action) {
      target.setAttribute("data-fairy-list-right-click", rowKey);
      const accepts = (event) => event.button === 2 && responding() && !event.defaultPrevented &&
        !event.target?.closest?.("input,textarea,[contenteditable]");
      target.addEventListener("contextmenu", (event) => {
        if (accepts(event)) event.preventDefault();
      });
      target.addEventListener("auxclick", (event) => {
        if (!accepts(event)) return;
        event.preventDefault();
        if (event.isTrusted) treeClick.last = undefined;
        action(event);
      });
    }
    const treeElements = new Map();
    const activeRow = doc.activeElement?.getAttribute("data-fairy-play-key");
    const tabRow = hierarchy && (laidOut.find((row) => row.rowEnabled && row.rowKey === activeRow) ??
      laidOut.find((row) => row.rowEnabled && row.itemSelected) ?? laidOut.find((row) => row.rowEnabled));
    const clickMode = numeric(a.clickToExpand);
    function shouldExpand(event, row) {
      if (!row?.folder) return false;
      if (clickMode === 1) return true;
      if (clickMode !== 2 || event.type !== "click" || event.button !== 0 || !event.detail) return false;
      return (event.isTrusted ? treeClickCount(treeClick, art, event) : event.detail) === 2;
    }
    const folded = fold ? measured.filter(({ hidden }) => hidden) : [];
    function rowTransform(item) {
      const mode = item.safeRow?.mode;
      if (![1, 2, 3].includes(mode) || item.hidden) return `translate(${item.x} ${item.y})`;
      const a = attrsOf(item.contents.root);
      const [width, height] = [item.width, item.height];
      const [px, py] = numbers(a.pivot, [0, 0]);
      const anchor = Number(flag(a.anchor));
      const box = [item.x - rowOrigin[0] - anchor * px * width, item.y - rowOrigin[1] - anchor * py * height, width, height];
      const [x, y, scale] = safeObjectPlacement(a, playing ? box : safeDisplayBox(a, box), mode);
      // Keep the list's settled extent. FairyGUI moves the row within its content container.
      item.x = x + rowOrigin[0] + anchor * px * width;
      item.y = y + rowOrigin[1] + anchor * py * height;
      const display = playing ? undefined : [x + px * width * (1 - scale), y + py * height * (1 - scale)];
      const { matrix } = objectGeometry(a, [x, y, width, height], scale, false, undefined, display);
      matrix[4] += rowOrigin[0];
      matrix[5] += rowOrigin[1];
      return svgMatrix(matrix);
    }
    // Keep template loading parallel. During Play, yield between smaller batches
    // of component trees when a page change requires fresh artwork.
    const paintBatchSize = playing ? 4 : 16;
    const children = await mapListRows([...folded, ...laidOut], async (item, index) => {
      if (index < folded.length) return drawComponent(item.contents, item.size, context.lineage, item.instanceOptions);
      const size = [item.width, item.height];
      const { rowKey, itemSelected, rowEnabled, instanceOptions } = item;
      instanceOptions.containerRequest = item.measure?.requests.get(size.join(","));
      const selectable = rowEnabled && item.button && canSelect;
      const child = await drawComponent(item.contents, size, context.lineage, instanceOptions);
      if (!child) return null;
      const transform = rowTransform(item);
      if (combo && rowEnabled) {
        const row = create("g", { transform });
        const label = attrsOf(item.item).title || t("Liste öğesi ", "List item ") + (item.order + 1);
        const action = () => {
          revealClickedRow(item);
          combo.select(item.order);
        };
        if (item.button) {
          previewButton(row, { key: rowKey, label, checked: item.common ? undefined : itemSelected, action, child, contents: item.contents,
            size, context, instanceOptions, values: item.values });
        } else {
          row.append(child);
          previewControl(row, rowKey, label, undefined, action);
        }
        row.setAttribute("role", "option");
        row.removeAttribute("aria-pressed");
        row.setAttribute("aria-selected", String(Boolean(itemSelected)));
        row.setAttribute("data-fairy-option-value", attrsOf(item.item).name ?? "");
        return row;
      }
      if (rowEnabled && (item.button || hierarchy)) {
        const row = create("g", { transform });
        const treeNode = hierarchy?.[item.order];
        const label = (itemSelected ? item.values.selectedTitle : undefined) || item.values.title ||
          (treeNode && attrsOf(item.item).name) || t("Liste öğesi ", "List item ") + (item.order + 1);
        const action = selectable || treeNode || revealOnClick ? (event) => {
            const toggled = shouldExpand(event, treeNode);
            const nextExpanded = toggled ? !(getListState()?.expanded?.[item.order] ?? treeNode.expanded) : undefined;
            revealClickedRow(item);
            if (!selectable) {
              if (toggled) instanceOptions.treeRow.setExpanded(nextExpanded);
              return;
            }
            const state = getListState();
            const liveRows = rowsForPage(state);
            const rows = new Set(multiple ? liveRows ?? initialRows : []);
            const index = visible.findIndex((candidate) => candidate.order === item.order);
            const first = liveRows ? state.anchor : selected >= 0 ? controllerSelection : -1;
            const extend = multiple && event.shiftKey && first >= 0 && !rows.has(item.order);
            if (multiple && event.shiftKey) {
              const range = extend ? visible.slice(Math.min(first, index), Math.max(first, index) + 1) : [item];
              for (const candidate of range) if (candidate.button && !candidate.common) rows.add(candidate.order);
            } else if (multiple && (event.ctrlKey || event.metaKey || a.selectionMode === "multipleSingleClick")) {
              if (rows.has(item.order)) rows.delete(item.order);
              else if (!item.common) rows.add(item.order);
            } else if (event.button !== 2 || !rows.has(item.order)) {
              rows.clear();
              if (!item.common) rows.add(item.order);
            }
            const page = rows.has(item.order) ? controllerPages?.[index]?.id : undefined;
            const selection = toggled ? expansion(item.order, nextExpanded, rows) : { rows: [...rows] };
            changePage(context, a.selectionController, page, {
              key, value: {
                ...state, ...selection,
                anchor: extend ? first : index, controllerPage: page ?? controllerPage,
              }
            });
          } : undefined;
        if (item.button) previewButton(row, {
          key: rowKey, label, checked: item.common ? undefined : itemSelected, child, contents: item.contents,
          size, context, instanceOptions, values: item.values, action,
        });
        else {
          row.append(child);
          previewControl(row, rowKey, label, undefined, action);
        }
        if (action) listenForRowRightClick(row, rowKey, action);
        if (!treeNode && action) row.addEventListener("click", (event) => {
          const target = event.target?.closest?.("[data-fairy-play-key]");
          if (responding() && !event.defaultPrevented && target !== row && buttonControls.has(target) &&
              !(event.isTrusted && event.detail > 0)) action(event);
        });
        if (treeNode) {
          row.setAttribute("role", "treeitem");
          row.setAttribute("data-fairy-tree-row", item.order);
          row.setAttribute("tabindex", item === tabRow ? "0" : "-1");
          row.setAttribute("aria-level", treeNode.level + 1);
          row.removeAttribute("aria-pressed");
          if (treeNode.folder) row.setAttribute("aria-expanded", treeNode.expanded);
          if (treeNode.folder && clickMode === 2) row.setAttribute("data-fairy-tree-double-click", "");
          if (selectable && !item.common) row.setAttribute("aria-selected", String(itemSelected));
          treeElements.set(item.order, { row, item });
          row.addEventListener("keydown", (event) => {
            if (event.target !== row || !responding() || event.defaultPrevented ||
                !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
            event.preventDefault();
            const orders = [...treeElements.keys()].sort((a, b) => a - b);
            const index = orders.indexOf(item.order);
            let next;
            if (event.key === "ArrowRight" && treeNode.folder) {
              if (!treeNode.expanded) instanceOptions.treeRow.setExpanded(true);
              else next = treeNode.children.find(({ order }) => treeElements.has(order))?.order;
            } else if (event.key === "ArrowLeft") {
              if (treeNode.expanded) instanceOptions.treeRow.setExpanded(false);
              else next = treeNode.parent?.order;
            } else if (event.key === "ArrowUp") next = orders[index - 1];
            else if (event.key === "ArrowDown") next = orders[index + 1];
            else if (event.key === "Home") next = orders[0];
            else if (event.key === "End") next = orders.at(-1);
            const target = treeElements.get(next);
            if (!target) return;
            content.querySelector(':scope > [data-fairy-tree-row][tabindex="0"]')?.setAttribute("tabindex", "-1");
            target.row.setAttribute("tabindex", "0");
            const box = target.item;
            listScroll?.revealBox([box.x, box.y, box.width, box.height]);
            target.row.focus({ preventScroll: true });
          });
        }
        return row;
      }
      child.setAttribute("transform", transform);
      if (rowNavigation) {
        child.setAttribute("data-fairy-list-item", item.item.key);
        child.prepend(hitRectangle(...size, child));
      }
      if (rowEnabled && revealOnClick) {
        child.addEventListener("click", (event) => {
          if (responding() && !event.defaultPrevented) revealClickedRow(item);
        });
        listenForRowRightClick(child, rowKey, () => revealClickedRow(item));
      }
      return child;
    }, paintBatchSize);
    if (!children || !current()) return group;
    content.append(...children.filter(Boolean));
    if (scrollLayout) {
      const items = scrollLayout.flags & 2 ? laidOut.toSorted((a, b) => a.order - b.order)
        .map((item) => [item.x - left, item.y - top, item.width, item.height]) : [];
      listScroll = await scrollPane(group, content, key, scrollLayout, context, {
        contentSize, alignment, items, acceptsWheel: !playing || allowInteraction, revealItems: revealOnClick,
      });
    } else {
      group.append(content);
      if (a.overflow === "hidden") clipViewport(group, content, [width, height], a);
    }
    return group;
  }

  function registerFocus(control, key) {
    control.setAttribute("data-fairy-play-key", key);
    focusTargets.set(key, control);
  }

  async function drawComboPopup({ key, contents, size: [width], context, values, combo, select }) {
    const dropdown = await readComponent(index.url(values.dropdown), contents.root);
    const display = nodeOf(dropdown?.root, "displayList");
    const list = nodesOf(display, "list").find((entry) => attrsOf(entry).name === "list");
    if (!dropdown || !list) {
      issue("combobox-dropdown", t("Açılır liste, ‘list’ adlı bir GList içermelidir: ", "ComboBox dropdown must contain a GList named ‘list’: ") + values.dropdown, contents.root);
      return null;
    }
    const a = attrsOf(list);
    const sourceSize = numbers(attrsOf(dropdown.root).size, [width, 0]);
    const listSize = numbers(a.size, [0, 0]);
    const [top, bottom, left, right] = numbers(a.margin, [0, 0, 0, 0]);
    const rows = combo.rows.slice(0, 251).map((row, order) => ({ tag: "item", key: list.key + "/option/" + order,
      attrs: { title: row.title ?? "", name: row.value ?? "", icon: row.icon ?? "" }, children: [] }));
    const template = rows.length ? await readComponent(index.url(a.defaultItem), list) : null;
    const rowSource = numbers(attrsOf(template?.root).size, [0, 0]);
    const visibleItemCount = Math.trunc(numeric(values.visibleItemCount));
    const count = visibleItemCount > 0 ? Math.min(250, visibleItemCount) : 10;
    const lineage = [...context.lineage, contents.path];
    const scrollKey = key + ":popup";
    const measured = template ? await Promise.all(rows.slice(0, count).map(async (instance, order) => {
      const measure = await prepareContainerMeasure(template, rowSource, [...lineage, dropdown.path], { instance, scrollKey: scrollKey + "/" + list.key + "/" + order });
      return { size: rowSource, restrictSize: attrsOf(template.root).restrictSize, measure };
    })) : [];
    const { items: fitted } = listPositions(measured, { ...a, align: "left", vAlign: "top" }, ...listSize);
    const vertical = a.layout == null || a.layout === "column" || a.layout === "flow_hz";
    const fittedSize = vertical ? [listSize[0], Math.max(top + bottom, ...fitted.map((row) => row.y + row.height + bottom))]
      : [Math.max(left + right, ...fitted.map((row) => row.x + row.width + right)), listSize[1]];

    // GComboBox makes the authored list follow the popup width and fits the popup height to the list.
    const listChildren = nodesOf(list).filter((node) => node.tag !== "item").flatMap((node) => {
      if (node.tag !== "relation" || node.attrs.target) return [node];
      const pairs = csv(node.attrs.sidePair).filter((pair) => !/^height(?:-height)?%?$/.test(pair));
      return pairs.length ? [{ ...node, attrs: { ...node.attrs, sidePair: pairs.join(",") } }] : [];
    });
    if (!listChildren.some((node) => node.tag === "relation" && !node.attrs.target &&
      csv(node.attrs.sidePair).some((pair) => /^width(?:-width)?%?$/.test(pair)))) {
      listChildren.push({ tag: "relation", attrs: { target: "", sidePair: "width" }, children: [] });
    }
    const liveList = { ...list, attrs: { ...a, size: fittedSize.join(",") }, children: [...listChildren, ...rows] };
    const liveDisplay = { ...display, children: display.children.map((node) => node === list ? liveList : node) };
    const root = { ...dropdown.root, children: dropdown.root.children.map((node) => node === display ? liveDisplay : node) };
    const popupSize = limitedSize([width, Math.max(0, sourceSize[1] + fittedSize[1] - listSize[1])], attrsOf(root).restrictSize);
    const scene = await drawComponent({ ...dropdown, root }, popupSize, lineage, {
      scrollKey, containerMeasured: true, budget: context.budget,
      comboPopup: { list: liveList, index: (a.selectionMode ?? "single") === "single" ? -1 : combo.index, select },
    });
    return scene && { scene, popupSize };
  }

  function previewComboHover(group, visual, child, contents, size, context, instanceOptions) {
    if (instanceOptions.buttonState || ![...buttonPages(contents.root).values()].includes("over")) return;
    const scope = instanceOptions.scrollKey ?? "root";
    let inside = false;
    let hover;
    group.addEventListener("pointerenter", async () => {
      inside = true;
      hover ??= drawControlVariant(contents, size, context.lineage, { ...instanceOptions, buttonState: "over",
        allowInteraction: false, allowHit: true, transient: true, budget: { entries: 4500 } });
      const state = await hover;
      if (inside && state && responding() && !group.hasAttribute("data-fairy-pressed")) {
        visual.replaceChildren(state);
        updateControlStageSounds(group, scope, state, instanceOptions.stageSounds);
      }
    });
    group.addEventListener("pointerleave", () => {
      inside = false;
      visual.replaceChildren(child);
      updateControlStageSounds(group, scope, child, instanceOptions.stageSounds);
    });
  }

  async function previewComboBox(group, { key, label, child, contents, size, context, instanceOptions, values, combo }) {
    const open = openCombo === key;
    const visual = create("g");
    visual.append(child);
    group.append(visual);
    const toggle = () => {
      group.focus?.({ preventScroll: true });
      const shown = options.interactions ? options.interactions.get(comboPopupKey) === key : open;
      options.onInteraction({ key: comboPopupKey, value: shown ? null : key });
    };
    const control = { key, path: contents.path, group, update() {
      group.toggleAttribute("data-fairy-pressed", Boolean(heldButton(key, contents.path)));
    } };
    buttonControls.set(group, control);
    control.update();
    previewControl(group, key, label, undefined, (event) => {
      if (!event.detail) toggle();
      playSound(values.sound, numeric(values.volume, 100) / 100, contents.root);
    }, control);
    group.setAttribute("data-fairy-combo-trigger", "");
    group.addEventListener("pointerdown", (event) => {
      if (responding() && event.button === 0 && event.isPrimary !== false && !event.defaultPrevented &&
          event.target.closest?.("[data-fairy-play-key]") === group && !event.target.closest?.("input, textarea, [contenteditable]")) toggle();
    });
    group.setAttribute("aria-haspopup", "listbox");
    group.setAttribute("aria-expanded", String(open));
    if (!open) {
      previewComboHover(group, visual, child, contents, size, context, instanceOptions);
      return;
    }
    const dropdown = await drawComboPopup({ key, contents, size, context, values, combo, select(index) {
      group.focus?.({ preventScroll: true });
      options.onInteraction({ key: comboPopupKey, value: null, refresh: false });
      const page = combo.pages?.[index]?.id;
      const selection = { index, controllerPage: page ?? combo.controllerPage, value: combo.rows[index]?.value ?? "" };
      if (page !== undefined) changePage(context, combo.controller, page, { key, value: selection });
      else options.onInteraction({ key, value: selection });
    } });
    if (!dropdown) return;
    const popup = create("g", { id: nextId(), role: "listbox", "aria-label": label, "data-fairy-combo-popup": "" });
    popup.append(dropdown.scene);
    group.setAttribute("aria-controls", popup.getAttribute("id"));
    comboPopup = { element: popup, trigger: group, size: dropdown.popupSize, anchorSize: size, direction: values.direction };
  }

  function attachComboPopup() {
    const { element, trigger, anchorSize: [width, height], size: [popupWidth, popupHeight], direction } = comboPopup;
    const rootMatrix = art.getScreenCTM?.();
    const anchorMatrix = trigger.getScreenCTM?.();
    if (rootMatrix && anchorMatrix) {
      const matrix = rootMatrix.inverse().multiply(anchorMatrix);
      const spanX = matrix.a * width + matrix.c * height;
      const spanY = matrix.b * width + matrix.d * height;
      let x = matrix.e;
      let y = matrix.f + spanY;
      if (x + popupWidth > metadata.size[0]) x += spanX - popupWidth;
      if (direction === "up" || direction !== "down" && y + popupHeight > metadata.size[1]) {
        y = matrix.f - popupHeight - 1;
        if (y < 0) {
          y = 0;
          x += spanX / 2;
        }
      }
      element.setAttribute("transform", `translate(${roundToEven(Math.fround(x))} ${roundToEven(Math.fround(y))})`);
    }
    const dismiss = () => {
      if (!responding() || options.interactions && options.interactions.get(comboPopupKey) !== openCombo) return false;
      options.onInteraction({ key: comboPopupKey, value: null });
      return true;
    };
    previewPopupClosers.set(art, dismiss);
    art.querySelector(`[data-fairy-play-key="${previewPopupDismissKey}"]`)?.addEventListener("click", dismiss);
    art.addEventListener("pointerdown", (event) => {
      if (event.button === 0 && event.isPrimary !== false && !element.contains(event.target) &&
          !event.target.closest?.("[data-fairy-combo-trigger]")) dismiss();
    }, true);
    art.addEventListener("keydown", (event) => {
      if (!responding() || event.key !== "Escape") return;
      event.preventDefault();
      trigger.focus?.({ preventScroll: true });
      dismiss();
    });
  }

  function heldButton(key, path) {
    for (const press of buttonPresses.values()) {
      const control = press.controls.get(key);
      if (control?.path === path) return control;
    }
  }

  function trackButtonPress(button, input, keyboard, start) {
    const view = doc.defaultView;
    if (!view || buttonPresses.has(input)) return;
    const controls = new Map();
    for (let group = button.group; group && group !== mount; group = group.parentElement) {
      const control = buttonControls.get(group);
      if (control) controls.set(control.key, { ...control, state: group.dataset.fairyButtonState });
      if (keyboard) break;
    }
    const checkClick = !keyboard && trackPlayClick(art, start);
    const soundOrigin = !keyboard && start.target?.closest?.(previewSoundTarget);
    const soundKey = soundOrigin && button.group.contains(soundOrigin) && soundOrigin.dataset.fairyPlaySound;
    const listeners = new AbortController();
    const press = {
      controls,
      cancel() {
        buttonPresses.delete(input);
        listeners.abort();
      },
    };
    buttonPresses.set(input, press);
    const capture = { capture: true, signal: listeners.signal };
    const finish = (event) => {
      if (event.type === "blur" ? event.target !== view : (keyboard ? event.key : event.pointerId) !== input) return;
      press.cancel();
      const runtime = previewControllers.get(mount);
      if (runtime?.buttonPresses !== buttonPresses) return;
      function active(control) {
        if (mount.contains(control.group)) return control;
        const group = mount.querySelector?.(`[data-fairy-play-key=${JSON.stringify(control.key)}]`);
        const replacement = runtime.buttonControls.get(group);
        if (replacement?.path === control.path) return replacement;
      }
      const focused = event.target?.closest?.("[data-fairy-play-key]")?.getAttribute("data-fairy-play-key");
      const origin = active(button);
      for (const control of controls.values()) active(control)?.update();
      const released = !event.defaultPrevented && (keyboard ? event.type === "keyup" && focused === button.key
        : event.type === "pointerup" && event.isTrusted && !mount.hasPointerCapture?.(input) && checkClick(event));
      if (!released || !origin) {
        if (!keyboard && start.isTrusted) treeClick.last = undefined;
        return;
      }
      const target = active(button);
      if (!target) return;
      if (keyboard) event.preventDefault();
      // Restoring the unpressed artwork can replace the SVG element hit on release.
      const { clientX, clientY, screenX, screenY, altKey, ctrlKey, metaKey, shiftKey } = event;
      const clickTarget = soundKey && target.group.querySelector(`[data-fairy-play-sound=${JSON.stringify(soundKey)}]`) || target.group;
      const tree = !keyboard && target.group.hasAttribute("data-fairy-tree-double-click");
      if (!tree && !keyboard) treeClick.last = undefined;
      const detail = tree ? treeClickCount(treeClick, mount.firstElementChild, event) : keyboard ? 0 : 1;
      clickTarget.dispatchEvent(new view.MouseEvent("click", {
        bubbles: true, cancelable: true, detail, clientX, clientY, screenX, screenY, altKey, ctrlKey, metaKey, shiftKey,
      }));
    };
    view.addEventListener(keyboard ? "keyup" : "pointerup", finish, capture);
    if (!keyboard) {
      view.addEventListener("pointercancel", finish, capture);
      view.addEventListener("pointermove", (event) => { if (event.pointerId === input) checkClick(event); }, capture);
    }
    view.addEventListener("blur", finish, capture);
    for (const control of controls.values()) control.update();
  }

  function previewControl(group, key, label, checked, action, button) {
    registerFocus(group, key);
    group.style.cursor = "pointer";
    group.setAttribute("role", "button");
    group.setAttribute("tabindex", "0");
    group.setAttribute("aria-label", label);
    if (checked !== undefined) group.setAttribute("aria-pressed", checked);
    const accepts = (event) => responding() && !event.defaultPrevented &&
      event.target?.closest?.("[data-fairy-play-key]") === group;
    group.addEventListener("click", (event) => {
      if (accepts(event) && !(button && event.isTrusted && event.detail > 0)) action?.(event);
    });
    group.addEventListener("keydown", (event) => {
      if (!accepts(event) || ![" ", "Enter"].includes(event.key)) return;
      event.preventDefault();
      if (event.repeat) return;
      if (button) trackButtonPress(button, event.key, true, event);
    });
    if (button) {
      group.setAttribute("data-fairy-button-template", button.path);
      group.addEventListener("pointerdown", (event) => {
        if (accepts(event) && event.button === 0 && event.isPrimary !== false) trackButtonPress(button, event.pointerId, false, event);
      });
      return;
    }
    group.addEventListener("keyup", (event) => {
      if (!accepts(event) || ![" ", "Enter"].includes(event.key)) return;
      event.preventDefault();
      action?.(event);
    });
  }

  function previewRangeControl(scene, range, context, grip, barTravel, label, instanceId) {
    const slider = range.type === "Slider";
    scene.setAttribute("role", slider ? "slider" : "progressbar");
    scene.setAttribute("aria-label", label);
    const { min, max } = range;
    scene.setAttribute("aria-valuemin", min);
    scene.setAttribute("aria-valuemax", Math.max(min, max));
    scene.setAttribute("aria-valuenow", clamp(range.value, min, Math.max(min, max)));
    scene.setAttribute("aria-valuetext", range.title);
    if (!slider) return;
    if (!context.allowInteraction || max <= min) {
      scene.setAttribute("aria-disabled", "true");
      return;
    }
    const key = context.scrollKey === "root" ? "root:slider" : context.scrollKey;
    registerFocus(scene, key);
    scene.setAttribute("tabindex", "0");
    const dragAxis = barTravel[0] !== undefined ? 0 : 1;
    scene.setAttribute("aria-orientation", dragAxis === 0 ? "horizontal" : "vertical");
    scene.style.touchAction = "none";
    if (range.changeOnClick) scene.style.cursor = "pointer";
    if (grip) {
      grip.style.cursor = "grab";
      grip.prepend(create("rect", { width: context.rangeGrip.geometry.width, height: context.rangeGrip.geometry.height,
        fill: "transparent", "pointer-events": "all" }));
    }
    const settled = (value) => clamp(range.wholeNumbers ? roundToEven(value) : value, min, max);
    const f32 = Math.fround;
    const fromFraction = (fraction) => settled(min + (max - min) * f32(clamp(fraction, 0, 1)));
    const save = (value) => options.onInteraction({ key, value });
    function keyValue(key) {
      const step = range.wholeNumbers ? 1 : (max - min) / 100;
      const amounts = { ArrowLeft: -step, ArrowDown: -step, ArrowRight: step, ArrowUp: step, PageDown: -step * 10, PageUp: step * 10 };
      if (key === "Home") return min;
      if (key === "End") return max;
      if (Object.hasOwn(amounts, key)) return settled(range.value + amounts[key]);
    }
    function coordinate(target, axis, pointer) {
      const matrix = target.getScreenCTM?.()?.inverse();
      if (!matrix) return;
      const position = f32(axis === 0 ? matrix.a * pointer.clientX + matrix.c * pointer.clientY + matrix.e
        : matrix.b * pointer.clientX + matrix.d * pointer.clientY + matrix.f);
      if (Number.isFinite(position)) return position;
    }
    function movedFraction(position, origin, axis, initialPercent) {
      const delta = f32(f32(position - origin) / barTravel[axis]);
      const fraction = f32(initialPercent + (range.reverse ? -delta : delta));
      if (!Number.isNaN(fraction)) return clamp(fraction, 0, 1);
    }
    function pointer(event) {
      if (!responding() || !grip || event.target?.closest?.("[data-fairy-play-key]") !== scene) return;
      const onGrip = grip.contains(event.target);
      const axis = onGrip ? dragAxis : barTravel[1] !== undefined ? 1 : 0;
      if (barTravel[axis] === undefined || !onGrip && !range.changeOnClick) return;
      const position = coordinate(onGrip ? scene : grip, axis, event);
      if (position === undefined) return;
      if (!onGrip) {
        const { width, height } = context.rangeGrip.geometry;
        const fraction = movedFraction(position, (axis === 0 ? width : height) / 2, axis, range.percent);
        return { drag: false, fraction: () => fraction };
      }
      // FairyGUI keeps the press position in local space, then reads the live transform and bar on each move.
      let live = control;
      return {
        drag: true,
        fraction(sample) {
          return live.dragFraction(sample, position, range.percent);
        },
        rebind(next) {
          if (!next?.canDrag || next.identity !== control.identity || next.axis !== dragAxis) return false;
          live = next;
          return true;
        },
      };
    }
    function applyFraction(fraction, previous = range.value) {
      if (!responding() || !Number.isFinite(fraction) || fraction < 0 || fraction > 1) return previous;
      const value = fromFraction(fraction);
      if (value !== previous) save(value);
      return value;
    }
    function applyKey(key) {
      if (!responding()) return false;
      const value = keyValue(key);
      if (value === undefined) return false;
      if (value !== range.value) save(value);
      return true;
    }
    const control = {
      pointer, applyFraction, applyKey,
      acceptsKey: (key) => keyValue(key) !== undefined,
      identity: JSON.stringify([context.lineage, instanceId, context.rangeGrip?.raw.id]),
      axis: dragAxis, canDrag: Boolean(grip) && barTravel[dragAxis] !== undefined, value: range.value,
      dragFraction(sample, origin, percent) {
        return movedFraction(coordinate(scene, dragAxis, sample), origin, dragAxis, percent);
      },
    };
    previewSliderControls.set(scene, control);
    scene.addEventListener("keydown", (event) => {
      if (event.target === scene && !event.defaultPrevented && applyKey(event.key)) event.preventDefault();
    });
    scene.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || event.isPrimary === false || event.defaultPrevented || previewSliderDrags.has(mount)) return;
      const gesture = pointer(event);
      if (!gesture) return;
      event.preventDefault();
      scene.focus?.({ preventScroll: true });
      if (!gesture.drag) {
        applyFraction(gesture.fraction(event));
        return;
      }

      // Capture on the mount so refreshing the slider SVG during a drag cannot detach its pointer handlers.
      const pointerId = event.pointerId;
      const window = doc.defaultView;
      const listeners = new AbortController();
      let live = control;
      let pending;
      let sent = range.value;
      let frame;
      const flush = () => {
        frame = undefined;
        if (pending === undefined) return;
        const fraction = pending;
        pending = undefined;
        sent = live.applyFraction(fraction, sent);
      };
      const finish = (commit) => {
        if (frame !== undefined) window?.cancelAnimationFrame?.(frame);
        listeners.abort();
        previewSliderDrags.delete(mount);
        if (mount.hasPointerCapture?.(pointerId)) mount.releasePointerCapture(pointerId);
        if (commit) flush();
      };
      try { mount.setPointerCapture(pointerId); }
      catch { return; }
      previewSliderDrags.set(mount, {
        key, owner: playOwner, session: options.playSession, cancel: () => finish(false),
        rebind(next) {
          if (!gesture.rebind(next)) return finish(false);
          live = next;
          sent = next.value;
        },
      });
      const listenerOptions = { signal: listeners.signal };
      mount.addEventListener("pointermove", (pointer) => {
        if (pointer.pointerId !== pointerId) return;
        const fraction = gesture.fraction(pointer);
        if (fraction === undefined) return;
        pending = fraction;
        if (frame === undefined) {
          if (window?.requestAnimationFrame) frame = window.requestAnimationFrame(flush);
          else flush();
        }
      }, listenerOptions);
      for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
        mount.addEventListener(type, (pointer) => { if (pointer.pointerId === pointerId) finish(true); }, listenerOptions);
      }
      window?.addEventListener?.("blur", () => finish(true), listenerOptions);
    });
  }

  function liveButtonState(root, key, checked, idle, path) {
    const snapshot = observedButtons.get(key);
    const observed = snapshot?.state ?? snapshot;
    if (["up", "over", "down", "selectedOver", "disabled", "selectedDisabled"].includes(observed)) return observed;
    const held = heldButton(key, path);
    if (held?.common) return idle === "disabled" || idle === "selectedDisabled" ? "selectedDisabled" : "down";
    if (held && held.checked === checked && held.idle === (idle ?? (checked ? "down" : "up"))) return held.state;
    if (buttonHover.has(key) && idle !== "disabled" && idle !== "selectedDisabled" && [...buttonPages(root).values()].includes("over")) {
      return checked ? "selectedOver" : "over";
    }
    return idle;
  }

  const buttonEffectDown = (state) => ["down", "selectedOver", "selectedDisabled"].includes(state);

  function buttonShadeApplied(key, path, state, applied) {
    if (applied || state !== "up") return true;
    const snapshot = observedButtons.get(key);
    if (snapshot !== undefined) return snapshot?.shadeApplied === true;
    return appliedButtonShades.get(key) === path;
  }

  function previewButton(group, { key, label, checked, action, child, contents, size, hitSize = size, context, instanceOptions, idleState, values }) {
    const visual = create("g", { "pointer-events": "none" });
    group.append(visual);
    visual.append(child);
    const amount = clamp(numeric(values.downEffectValue, .8), 0, 4);
    const activate = (event) => {
      playSound(values.sound ?? common.buttonClickSound, numeric(values.volume, 100) / 100, contents.root);
      action?.(event);
    };
    const effect = (active) => {
      if (values.downEffect === "scale") {
        const x = (1 - amount) * hitSize[0] / 2;
        const y = (1 - amount) * hitSize[1] / 2;
        visual.setAttribute("transform", active ? `translate(${x} ${y}) scale(${amount})` : "");
      }
    };
    const authoredPages = new Map([...buttonPages(contents.root)].map(([id, name]) => [name, id]));
    const idle = idleState ?? (checked ? "down" : "up");
    const disabled = idle === "disabled" || idle === "selectedDisabled";
    const commonButton = checked === undefined;
    const initial = instanceOptions.buttonState ?? idle;
    const scope = instanceOptions.scrollKey ?? "root";
    const firstPage = authoredPages.values().next().value;
    const pageFor = (name) => authoredPages.get(name) ?? firstPage;
    const initialPage = buttonArtworkPages.get(child) ?? pageFor(initial);
    const dark = values.downEffect === "dark";
    const applied = dark && buttonShadeApplied(key, contents.path, initial, instanceOptions.buttonShadeApplied);
    const appearanceKey = (page, name, shadeApplied = true) => dark ? JSON.stringify([page, buttonEffectDown(name), shadeApplied]) : page;
    const initialAppearance = appearanceKey(initialPage, initial, applied);
    const description = scope === "root" ? metadata.controllers.find(({ name }) => name === "button") : undefined;
    const buttonController = nodesOf(contents.root, "controller").find((entry) => attrsOf(entry).name === "button");
    const actions = nodesOf(buttonController, "action").filter((entry) => attrsOf(entry).type === "play_transition");
    const variants = new Map();
    let state = initial, page = initialPage;
    let artwork = initialAppearance;
    let pressed = Boolean(heldButton(key, contents.path));
    let nestedPress, pendingAppearance;
    group.dataset.fairyButtonState = state;
    if (applied) group.setAttribute("data-fairy-button-shade-applied", "");
    if (pressed) group.setAttribute("data-fairy-pressed", "");
    effect(buttonEffectDown(state));

    const display = (appearance, selectedArtwork) => {
      if (!responding() || artwork !== selectedArtwork || !appearance || appearance === visual.firstElementChild) return;
      if (nestedPress) {
        pendingAppearance = [appearance, selectedArtwork];
        return;
      }
      const previousTextState = hasStatefulText(visual);
      const active = doc.activeElement;
      const focusKey = active && visual.contains(active) && active.getAttribute("data-fairy-play-key");
      const restore = focusKey && (active.hasAttribute("data-fairy-shared-input") ? preservePreviewInputFocus(active)
        : (next) => next.focus?.({ preventScroll: true }));
      visual.replaceChildren(appearance);
      updateControlStageSounds(group, scope, appearance, instanceOptions.stageSounds);
      if (playing) for (const control of appearance.querySelectorAll('[data-fairy-button-template]')) {
        if (!visual.contains(control)) continue;
        const hover = hoverControls.get(control);
        if (hover && mount.contains(control)) hoverTargets.set(control.dataset.fairyPlayKey, hover);
        buttonControls.get(control)?.update(false);
      }
      if (restore) {
        const next = [...appearance.querySelectorAll("[data-fairy-play-key]")].find((control) =>
          control.getAttribute("data-fairy-play-key") === focusKey);
        if (next) restore(next);
      }
      if (art.parentNode === mount && (rememberTextMeshes(visual) || previousTextState)) options.onObservationChange?.();
    };
    group.addEventListener("pointerdown", (event) => {
      const view = doc.defaultView;
      if (!view || event.button !== 0 || nestedPress || !visual.contains(event.target) ||
          buttonControls.has(event.target.closest?.("[data-fairy-play-key]"))) return;
      const listeners = nestedPress = new AbortController();
      const capture = { capture: true, signal: listeners.signal };
      const finish = (up) => {
        if (up.type === "blur" ? up.target !== view : up.pointerId !== event.pointerId) return;
        listeners.abort();
        nestedPress = null;
        const next = pendingAppearance;
        pendingAppearance = null;
        if (next) view.setTimeout(() => display(...next), 0);
      };
      for (const type of ["pointerup", "pointercancel", "blur"]) view.addEventListener(type, finish, capture);
    }, true);

    function showState(next, trigger = true) {
      if (!responding() || state === next) return;
      const before = page, after = pageFor(next);
      state = next;
      page = after;
      artwork = appearanceKey(after, next);
      group.dataset.fairyButtonState = state;
      if (dark) {
        group.setAttribute("data-fairy-button-shade-applied", "");
        appliedButtonShades.set(key, contents.path);
      }
      effect(buttonEffectDown(state));
      options.onObservationChange?.();
      if (description && after !== undefined && description.selected !== after) {
        description.selected = after;
        options.onControllerState?.();
      }
      if (trigger && actions.length && before !== undefined && after !== undefined && before !== after) {
        const triggers = actions.map((entry) => {
          const from = csv(entry.attrs.fromPage), to = csv(entry.attrs.toPage);
          return transitionAction(entry, "button", (!from.length || from.includes(before)) && (!to.length || to.includes(after)));
        }).filter(Boolean);
        if (triggers.length) options.onInteraction({
          motion: { scope, path: contents.path, actions: triggers, at: Number.isFinite(options.playTime) ? options.playTime : playNow() },
        });
      }
      const selectedArtwork = artwork;
      if (selectedArtwork === initialAppearance && !hasStatefulText(child)) { display(child, selectedArtwork); return; }
      if (!variants.has(selectedArtwork)) {
        variants.set(selectedArtwork, drawControlVariant(contents, size, context.lineage, {
          ...instanceOptions, buttonState: next, buttonShadeApplied: dark,
          allowHit: true, transient: true, budget: { entries: 4500 }
        }).catch(() => null));
      }
      const pending = variants.get(selectedArtwork);
      pending.then((variant) => {
        if (variant && variants.get(selectedArtwork) === pending && hasStatefulText(variant)) variants.delete(selectedArtwork);
        display(variant, selectedArtwork);
      });
    }

    const update = (trigger = true) => {
      if (pressed && !commonButton) return;
      const next = pressed ? (disabled ? "selectedDisabled" : "down") : liveButtonState(contents.root, key, checked, idle, contents.path);
      showState(next, trigger);
    };
    const button = {
      key, path: contents.path, common: commonButton, checked, idle, group,
      canObserveHover(next) {
        return !pressed && !nestedPress && !pendingAppearance && ["up", "over"].includes(state) &&
          ["up", "over"].includes(next.state) && authoredPages.has(next.state) &&
          (!dark || next.shadeApplied && state !== next.state) &&
          !nodesOf(buttonController, "action").length && !index.stageSoundPaths.has(contents.path) &&
          !hasStatefulText(visual) && !visual.querySelector("[data-fairy-shared-input]") &&
          !visual.querySelector("[data-fairy-button-template]");
      },
      observeHover(next) { showState(next.state, false); },
      update(trigger) {
        const active = Boolean(heldButton(key, contents.path));
        if (pressed !== active) group.toggleAttribute("data-fairy-pressed", active);
        pressed = active;
        update(trigger);
      },
    };
    buttonControls.set(group, button);
    if (!context.transient) buttonTargets.set(key, button);
    previewControl(group, key, label, checked, activate, button);
    if (disabled || !authoredPages.has("over")) return;
    const control = { group, update };
    hoverControls.set(group, control);
    if (!context.transient) hoverTargets.set(key, control);
  }

  function svgMatrix(values) {
    return "matrix(" + values.join(" ") + ")";
  }

  function objectGeometry(a, box, safeScale, snapEditorPosition = false, displaySize, safeDisplayPosition) {
    const [x, y, layoutWidth, layoutHeight] = box;
    const [width, height] = displaySize ?? [layoutWidth, layoutHeight];
    const [pivotX, pivotY] = numbers(a.pivot, [0, 0]);
    const px = pivotX * width, py = pivotY * height;
    const [shakeX, shakeY] = numbers(a.shakeOffset, [0, 0]);
    const [sx, sy] = safeScale === undefined ? numbers(a.scale, [1, 1]) : [safeScale, safeScale];
    const rotation = numeric(a.rotation);
    const angle = rotation * Math.PI / 180;
    const [skewX, skewY] = numbers(a.skew, [0, 0]).map((axis) => axis % 360 * Math.PI / 180);
    const skewed = skewX !== 0 || skewY !== 0;
    // Unity defines these axes in y-up coordinates. The SVG y-down matrix follows the rotated axes.
    const [ka, kb, kc, kd] = [Math.cos(skewY), Math.sin(skewY), -Math.sin(skewX), Math.cos(skewX)];
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const ma = cos * sx * ka - sin * sy * kb;
    const mb = sin * sx * ka + cos * sy * kb;
    const mc = cos * sx * kc - sin * sy * kd;
    const md = sin * sx * kc + cos * sy * kd;
    let left = x + shakeX + pivotX * layoutWidth;
    let top = y + shakeY + pivotY * layoutHeight;
    if (safeDisplayPosition) {
      // Safe Area writes the display position directly, then the Editor snaps that position.
      const [paintX, paintY] = safeDisplayPosition.map(Math.fround);
      left = (rotation === 0 ? roundToEven(paintX) : paintX) + ma * px + mc * py;
      top = (rotation === 0 ? roundToEven(paintY) : paintY) + mb * px + md * py;
    } else if (snapEditorPosition && !skewed) {
      // The Editor truncates the pivot position and snaps the unrotated painted origin.
      left = Math.trunc(Math.fround(left));
      top = Math.trunc(Math.fround(top));
      if (rotation === 0) {
        left = roundToEven(left - Math.fround(ma * px)) + ma * px;
        top = roundToEven(top - Math.fround(md * py)) + md * py;
      }
    }
    const matrix = [ma, mb, mc, md, left - ma * px - mc * py, top - mb * px - md * py];
    const skew = skewed ? " " + svgMatrix([ka, kb, kc, kd, 0, 0]) : "";
    const transform = "translate(" + [left, top].join(" ") + ") rotate(" + rotation + ") scale(" +
      [sx, sy].join(" ") + ")" + skew + " translate(" + [-px, -py].join(" ") + ")";
    return { matrix, transform, width, height, sx, sy, skewed };
  }

  function inOwnerFrame(owner, local) {
    if (!owner) return local;
    const [a, b, c, d, x, y] = owner;
    const [e, f, g, h, u, v] = local;
    return [a * e + c * f, b * e + d * f, a * g + c * h, b * g + d * h, a * u + c * v + x, b * u + d * v + y];
  }

  function visualBounds(geometry, owner) {
    const { width, height, matrix } = geometry;
    const [ma, mb, mc, md, x, y] = inOwnerFrame(owner, matrix);
    const wx = ma * width, wy = mb * width;
    const hx = mc * height, hy = md * height;
    return {
      x: x + Math.min(0, wx) + Math.min(0, hx),
      y: y + Math.min(0, wy) + Math.min(0, hy),
      width: Math.abs(wx) + Math.abs(hx), height: Math.abs(wy) + Math.abs(hy)
    };
  }

  function typeNotch(geometry, owner, type, label) {
    const { sx, sy, height, width, matrix } = geometry;
    if (Math.abs(sx) < .001 || Math.abs(sy) < .001) return null;
    const [a, b, c, d, , top] = inOwnerFrame(owner, matrix);
    const determinant = a * d - b * c;
    if (Math.abs(determinant) < 1e-6) return null;
    const right = type === "Button";
    const edge = right === (sx > 0) ? width : 0;
    const y = sy < 0 ? height : 0;
    const undo = svgMatrix([d / determinant, -b / determinant, -c / determinant, a / determinant, 0, 0]);
    const notch = create("g", {
      class: "fairy-type-notch", "aria-hidden": "true", "pointer-events": "none", "data-notch-top": top + b * edge + d * y,
      transform: "translate(" + [edge, y].join(" ") + ") " + undo,
    });
    const scale = create("g", { class: "fairy-type-notch-zoom" });
    const captionWidth = Math.ceil(label.length * 6.5) + 13;
    const anchor = create("g", { transform: "translate(" + (right ? -captionWidth : 0) + " 0)" });
    const tab = create("g", { class: "fairy-type-notch-body" });
    const path = right
      ? "M0 17V5L5 0H" + captionWidth + "V17Z"
      : "M0 0H" + (captionWidth - 5) + "L" + captionWidth + " 5V17H0Z";
    const caption = create("text", { x: 6, y: 12 });
    caption.textContent = label;
    tab.append(create("path", { d: path }), caption);
    anchor.append(tab);
    scale.append(anchor);
    notch.append(scale);
    return notch;
  }

  function releaseReplacedLoader(entry, context) {
    if (entry.node.tag !== "loader" || context.transient || observation) return;
    const key = context.scrollKey + "/" + entry.node.key;
    const previous = previousControllers?.get(key)?.loaderLayout;
    if (!previous || entry.child && previous.url === entry.a.url) return;
    releasedLoaders.add(key);
    for (const scope of nextControllers.keys()) if (releasedLoaderScope(scope)) nextControllers.delete(scope);
    for (const input of options.interactions?.keys() ?? []) {
      if (input.startsWith(key + "/") || input.startsWith(key + ":")) resetInputs.add(input);
    }
  }

  async function drawEntry(entry, context, stencil) {
    const { node, a, geometry, resource } = entry;
    const { width, height, transform } = geometry;
    const tilted = context.tilted || !axisAligned(...geometry.matrix);
    const key = context.scrollKey + "/" + node.key;
    const scrollParts = context.scrollBar?.parts;
    const scrollArrow = scrollParts?.get("arrow1")?.entry === entry ? -1 : scrollParts?.get("arrow2")?.entry === entry ? 1 : 0;
    const scrollLabel = scrollArrow && (scrollArrow < 0 ? t("Geri kaydır", "Scroll back") : t("İleri kaydır", "Scroll forward"));
    const activateScrollArrow = scrollArrow && ((event) => {
      if (!event.detail) context.scrollBar.step(scrollArrow);
    });
    const [hitWidth, hitHeight] = entry.text?.displaySize ?? [width, height];
    const allowHit = context.allowHit && entry.shown && !no(a.touchable) && hitWidth > 0 && hitHeight > 0;
    const allowInteraction = context.allowInteraction && allowHit && entry !== context.rangeGrip && entry !== scrollParts?.get("grip")?.entry;
    const alpha = Math.fround(context.alpha * entry.alpha);
    const straightGraph = node.tag === "graph" && a.blend === "none" && !stencil;
    const packedGraphBlur = node.tag === "graph" && a.filter === "blur" && !straightGraph && !stencil;
    // A FairyGUI container gives its alpha to each drawable before they overlap.
    const childContainer = entry.child || node.tag === "list" || node.tag === "tree";
    const bitmap = entry.skeleton || entry.movie || entry.image && entry.natural.every(Boolean);
    // Text and bitmaps apply packed vertex alpha within their own paint.
    const vertexOpacity = childContainer || entry.text || bitmap || straightGraph || packedGraphBlur ? 1 : alpha;
    const editorOpacity = entry.shown ? 1 : .33;
    const group = create("g", { transform, opacity: vertexOpacity * editorOpacity });
    let blurCoverage;
    if (allowHit && (isFittedLoader(node.tag) || ["list", "tree"].includes(node.tag))) group.append(opaqueHitRectangle([width, height], group, a));
    const noteScope = entry.child && context.noteScope && entry.raw.id && resource?.key
      ? [...context.noteScope, [entry.raw.id, resource.key]] : undefined;
    const nativeImageBlend = (entry.movie || entry.image && entry.natural.every(Boolean)) && imageBlendModes.has(a.blend);
    const bitmapBlend = nativeImageBlend && !stencil ? a.blend : undefined;
    if (!nativeImageBlend && ["multiply", "screen", "overlay", "darken", "lighten", "difference"].includes(a.blend)) group.style.mixBlendMode = a.blend;
    // A Loader with a component URL keeps the native image filter on its bitmap slot.
    const colorMatrix = entry.image || entry.movie || entry.skeleton || node.tag === "loader" && entry.child ? null
      : fairyColorMatrix(a, { keepIdentity: Boolean(childContainer || straightGraph || entry.text) });
    let gray = false;
    if (flag(a.grayed) && !entry.image && !entry.movie && !entry.skeleton) {
      const childType = attrsOf(entry.child?.root).extention ?? attrsOf(entry.child?.root).extension;
      const nativeButton = childType === "Button" || childType === "ComboBox";
      gray = !nativeButton || ![...buttonPages(entry.child.root).values()].includes("disabled");
    }
    if (node.tag === "component" && entry.child) {
      const selected = playing ? options.interactions?.get(key) : undefined;
      const state = previouslyAssignedCombos?.has(key) ? { ...selected, assigned: true } : selected;
      const props = entry.componentProps;
      const { type, values, checked, combo } = extensionProps(entry.child.root, node, state, context.state, props, context.choices);
      if (playing && !context.transient && combo?.assigned) assignedCombos.add(key);
      const mode = values.mode ?? "Common";
      const disabled = (type === "Button" || combo) && flag(a.grayed) && [...buttonPages(entry.child.root).values()].includes("disabled");
      const idleState = disabled ? (checked ? "selectedDisabled" : "disabled")
        : combo && allowInteraction && key === openCombo ? "down" : undefined;
      const buttonState = allowInteraction && type === "Button" ? liveButtonState(entry.child.root, key, checked, idleState, entry.child.path) : idleState;
      const size = [width, height];
      const capture = a.blend === "none" && !stencil;
      const instanceOptions = {
        instance: node,
        parentController: context.state,
        parentChoices: context.choices,
        selected: state,
        controllerOverrides: context.nested.get(entry.raw.id),
        parentControllerSteps: context.nestedSteps.get(entry.raw.id),
        nestedMotion: context.childMotion?.get(node.key),
        props,
        descendantProperties: entry.descendantProperties,
        scrollKey: key,
        safeChildren: entry.safeChildren,
        buttonState,
        allowInteraction,
        allowHit,
        ancestorAlpha: context.alpha,
        alpha: entry.alpha,
        containerMeasured: Boolean(entry.containerFit),
        containerRequest: entry.containerFit?.measure.requests.get(size.join(",")),
        budget: context.budget,
        transient: context.transient,
        stageOnly: context.stageOnly,
        stageSounds: context.stageSounds,
        detached: context.detached,
        tilted,
        noteScope, capture
      };
      const child = await drawComponent(entry.child, size, context.lineage, instanceOptions);
      if (child && capture) exemptFromRectangle(group);
      const childHit = componentHitClips.get(child);
      if (childHit) componentHitClips.set(group, childHit);
      if (child && allowInteraction && type === "Button") {
        previewButton(group, {
          key, label: scrollArrow ? scrollLabel : (checked ? values.selectedTitle : undefined) || values.title || a.name || t("Düğme", "Button"),
          checked: mode === "Common" ? undefined : checked, child, contents: entry.child, size, context, instanceOptions, idleState, values,
          action(event) {
            if (scrollArrow) return activateScrollArrow(event);
            const choices = context.choices.get(values.controller);
            const relatedIndex = choices?.findIndex((choice) => choice.id === values.page) ?? -1;
            if (mode === "Common") {
              changePage(context, values.controller, values.page);
              return;
            }
            if (no(values.changeStateOnClick) || mode === "Radio" && checked) return;
            const next = mode === "Check" ? !checked : true;
            const page = next ? values.page : choices?.[relatedIndex > 0 ? 0 : 1]?.id;
            if (relatedIndex >= 0) changePage(context, values.controller, page,
              next && context.autoRadioDepth?.has(values.controller) ? { button: node.key } : undefined);
            else options.onInteraction({ key, value: next });
          }
        });
      } else if (child && allowInteraction && combo && values.dropdown) {
        await previewComboBox(group, { key, label: values.title || a.name || t("Açılır kutu", "Combo box"), child,
          contents: entry.child, size, context, instanceOptions, values, combo });
      } else if (child) {
        group.append(child);
        if (allowInteraction && (type === "Label" || type === "ProgressBar")) previewInstanceSound(group, key, node, type);
      }
    } else if (node.tag === "loader" && entry.child) {
      const fitted = fitLoader(a, width, height, entry.natural);
      const resize = readXmlBoolean(a.useResize);
      const childAttrs = attrsOf(entry.child.root);
      const loaderLayout = { url: a.url, published: unityPlay,
        request: resize ? [fitted.width, fitted.height] : !unityPlay ? entry.natural : undefined,
        key: JSON.stringify([a.size, width, height, a.fill, a.align, a.vAlign, a.shrinkOnly, a.autoSize, resize, entry.natural]) };
      const [sx, sy] = resize ? [1, 1] : [fitted.scaleX, fitted.scaleY];
      const child = await drawComponent(entry.child, entry.natural, context.lineage, {
        scrollKey: key, allowInteraction, allowHit, ancestorAlpha: alpha,
        budget: context.budget, transient: context.transient, stageOnly: context.stageOnly, stageSounds: context.stageSounds, tilted, noteScope, loaderLayout,
      });
      if (child) {
        const size = loaderLayout.size ?? entry.natural;
        const [px, py] = flag(childAttrs.anchor) ? numbers(childAttrs.pivot, [0, 0]) : [0, 0];
        const xy = [fitted.x - px * size[0] * sx, fitted.y - py * size[1] * sy];
        const scale = resize ? "" : " scale(" + [sx, sy].join(" ") + ")";
        const placement = create("g", { transform: "translate(" + xy.join(" ") + ")" + scale });
        placement.append(child);
        group.append(placement);
      }
    } else if (entry.movie) {
      const { visual, artwork } = await drawMovie(entry, width, height, !context.transient, key, alpha, bitmapBlend === "none");
      group.append(visual);
      if (visual.childElementCount) markDrawableBlend(group, bitmapBlend, artwork);
    } else if (entry.image && entry.natural.every(Boolean)) {
      const { x, y, width: w, height: h } = node.tag === "loader" ? fitLoader(a, width, height, entry.natural)
        : { x: 0, y: 0, width, height };
      const method = imageFillMethod(a.fillMethod);
      const amount = imageFillRatio(a.fillAmount);
      if (w > 0 && h > 0 && (!method || amount > 0)) {
        const texture = await pictureTexture(resource, entry.natural, node);
        async function placedPicture(url, straight) {
          const positioning = create("g", { transform: "translate(" + [x, y].join(" ") + ")" });
          positioning.append(await picture({ ...texture, url }, w, h, a, Boolean(method), tilted, straight ? 1 : alpha, straight));
          if (method) clipImageFill(positioning, a, method, amount, w, h);
          return positioning;
        }
        group.append(await placedPicture(texture.url, false));
        const rgb = bitmapBlend === "none" && await straightTexture(texture.resource, texture.url, node);
        markDrawableBlend(group, bitmapBlend, rgb && await placedPicture(rgb, true));
      }
    } else if (entry.text) {
      const textKey = JSON.stringify([context.scrollKey, context.lineage.at(-1), node.tag, entry.raw.id ?? node.key]);
      const input = inputText(node, a);
      const rich = node.tag === "richtext";
      const captureFilter = !stencil && (colorMatrix || (rich || input) && a.blend === "none") && (!a.blend || a.blend === "normal" || a.blend === "none");
      if (entry.text.bitmap && !input && !rich && !stencil && a.blend === "none") {
        const pictures = new Set(entry.text.lines.flatMap(({ runs }) => runs.flatMap(({ bitmap }) =>
          bitmap && bitmap.record.picture.channel == null ? [bitmap.record.picture] : [])));
        await Promise.all([...pictures].map(async (picture) => {
          picture.straightHref ??= await straightTexture(picture.image, picture.href, node);
        }));
      }
      if (input) {
        const filter = captureFilter ? { owner: group, matrix: colorMatrix } : undefined;
        if (allowInteraction) group.append(drawInput(entry, width, height, key, alpha, textKey, filter));
        else if (filter) group.append(drawInputCapture(entry, alpha, textKey, [width, height], filter));
        else group.append(drawText(entry, alpha, textKey, true, undefined, stencil));
      } else {
        const painterNone = captureFilter && rich && a.blend === "none";
        const quads = captureFilter || node.tag === "text" && !stencil && a.blend === "none"
          ? textMeshQuads(entry, { captureInk: Boolean(captureFilter) }) : null;
        const artwork = quads && (quads.length || captureFilter) ? create("g") : null;
        const capture = artwork && captureFilter ? { width, height, alpha: [], matrix: colorMatrix, type: "text",
          normalSource: rich || a.blend !== "none", isolated: rich, painterNone } : null;
        group.append(drawText(entry, alpha, textKey, true, artwork && { artwork, quads, capture }, stencil));
        if (capture && (artwork.childElementCount || painterNone)) {
          capture.rgb = [...artwork.children];
          filteredCaptures.set(group, capture);
          if (painterNone) straightBlendClip(group);
          else markDrawableBlend(group, "normal");
        } else if (artwork?.childElementCount) markDrawableBlend(group, "none", artwork, true);
      }
    } else if (node.tag === "graph") {
      const lineWidth = Math.max(0, graphInteger(a.lineSize, 1));
      const polygon = a.type === "polygon" ? polygonMesh(a.points, width, height, lineWidth) : undefined;
      const paintGraph = (plane, opacity) => graphicShape(create, a, width, height, lineWidth, linear, polygon, plane, opacity);
      const graph = paintGraph(undefined, packedGraphBlur ? alpha : 1);
      if (graph) {
        if (allowHit) group.append(create("path", { d: hitOutline(entry), fill: "transparent", "fill-rule": "evenodd", "pointer-events": "fill" }));
        group.append(graph);
        if (straightGraph) {
          if (alpha !== 1) graph.setAttribute("opacity", alpha);
          const artwork = paintGraph("rgb");
          // Unity's single-sample Graph mesh adds each fragment at the pixel center.
          const rgb = graphPaintFragments(artwork);
          for (const fragment of rgb) fragment.setAttribute("shape-rendering", "crispEdges");
          if (a.filter === "blur") {
            blurCoverage = paintGraph("alpha", alpha);
            blurCoverage.style.isolation = "isolate";
            for (const fragment of graphPaintFragments(blurCoverage)) {
              fragment.setAttribute("shape-rendering", "crispEdges");
              fragment.style.mixBlendMode = "plus-lighter";
            }
          }
          if (colorMatrix) {
            const coverage = paintGraph("alpha", alpha);
            const fragments = graphPaintFragments(coverage);
            for (const fragment of fragments) fragment.setAttribute("shape-rendering", "crispEdges");
            filteredCaptures.set(group, { width, height, rgb, alpha: fragments.map((node) => ({ node, mode: "add" })), matrix: colorMatrix, type: "graph" });
            markDrawableBlend(group, "normal");
          } else markDrawableBlend(group, "none", artwork, true);
        }
      }
    } else if (node.tag === "list" || node.tag === "tree") {
      group.append(await drawList(entry, width, height, { ...context, allowInteraction, allowHit, alpha, tilted }));
    } else if (isSkeletonLoader(node.tag)) {
      if (entry.skeleton) group.append(drawSkeleton(entry, width, height, !context.transient, key, alpha));
      else if (a.url) {
        if (resource?.kind !== "spine" && resource?.kind !== "dragonbones") {
          issue("skeleton-resource", t("İskelet kaynağı bulunamadı: ", "Skeleton resource not found: ") + a.url, node);
        }
        if (!playing) group.append(placeholder(width, height));
      }
    } else if (node.tag !== "group" && (node.tag !== "loader" || a.url)) {
      issue("resource", t("Kaynak önizlenemiyor: ", "Resource cannot be previewed: ") + (a.url || a.fileName || a.name || node.tag), node);
      group.append(placeholder(width, height));
    }
    if ((colorMatrix || gray) && !straightGraph && !filteredCaptures.has(group)) {
      filterContents(group, composeColorMatrices(colorMatrix, tintMatrix(undefined, gray)), colorMatrix && childContainer ? [width, height] : undefined);
    }
    if (group.childElementCount && (!childContainer || colorMatrix || group.style.mixBlendMode)) {
      const stroke = entry.text ? fairyTextOutline(entry.raw) :
        node.tag === "graph" ? Math.max(0, numeric(a.lineSize, 1) / 2) : 0;
      paintPadding.set(group, childContainer || entry.movie || entry.skeleton ? null : stroke);
    }
    if (allowInteraction && scrollArrow) {
      group.setAttribute("data-fairy-scrollbar-arrow", a.name);
      group.addEventListener("pointerdown", (event) => {
        if (!responding() || event.defaultPrevented || event.button !== 0 || event.isPrimary === false) return;
        event.stopPropagation();
        context.scrollBar.step(scrollArrow);
      });
      if (!group.hasAttribute("data-fairy-play-key")) {
        group.prepend(hitRectangle(width, height, group));
        previewControl(group, key, scrollLabel, undefined, activateScrollArrow);
      }
    }
    if (tooltipTargets && allowHit && !stencil && a.tooltips && !["image", "movieclip", "group"].includes(node.tag) &&
        (node.tag !== "text" || inputText(node, a))) {
      group.setAttribute("data-fairy-tooltip-target", key);
      tooltipTargets.set(key, a.tooltips);
      if (node.tag === "richtext") group.prepend(hitRectangle(hitWidth, hitHeight, group));
    }
    if (a.filter === "blur" && !stencil && !filteredCaptures.has(group) && (node.tag !== "loader" || entry.image || entry.movie)) {
      const straight = straightBlendArtwork.get(group);
      const bounds = node.tag === "loader" ? fitLoader(a, width, height, entry.natural) : { width, height };
      const additivePainter = node.tag === "component" && entry.child && a.blend === "none";
      const direct = node.tag === "graph" || Boolean(entry.image || entry.movie);
      if (await blurContents(group, bounds, node, { opacity: vertexOpacity, straight, coverage: blurCoverage, additivePainter, direct })) {
        group.setAttribute("opacity", editorOpacity);
        if (direct) {
          // A standalone graphics capture still uses the stencil material of its source.
          directBlurCaptures.add(group);
          hasBlendArtwork = true;
        }
        if (additivePainter) straightBlendClip(group);
        if (straight) {
          straightBlendArtwork.delete(group);
          rectangularClipExempt.delete(group);
          group.removeAttribute("data-fairy-rect-exempt");
          markDrawableBlend(group, "normal");
        }
      }
    }
    return group;
  }

  function setupComponent(root, instanceOptions, top) {
    const instance = instanceOptions.instance;
    const inspected = extensionProps(root, instance, instanceOptions.selected, instanceOptions.parentController, instanceOptions.props,
      instanceOptions.parentChoices, playing);
    const bindings = instanceControllerBindings(instance, root);
    const inputs = new Map(bindings);
    if (top) {
      for (const [name, id] of pageInputs) inputs.set(name, id?.type === "page" ? id : String(id));
    }
    if ((inspected.type === "Button" || inspected.type === "ComboBox") &&
      (instanceOptions.buttonState || !top && !inputs.has("button"))) {
      const states = [...buttonPages(root)];
      const idForState = (name) => states.find(([, state]) => state === name)?.[0];
      const normal = inspected.checked ? "down" : "up";
      const disabled = flag(inspected.values.grayed ?? attrsOf(instance).grayed) && idForState("disabled") !== undefined;
      const stateName = instanceOptions.buttonState ?? (disabled ? (inspected.checked ? "selectedDisabled" : "disabled") : normal);
      const id = idForState(stateName) ?? (inspected.type === "Button" ? states[0]?.[0] : idForState(normal));
      if (id !== undefined) inputs.set("button", id);
    }
    for (const [name, id] of instanceOptions.livePages ?? []) inputs.set(name, id);
    const treeBindings = unityPlay && instanceOptions.treeRow ? [] : undefined;
    if (instanceOptions.treeRow) {
      const { expanded, folder } = instanceOptions.treeRow;
      for (const [name, index] of [["expanded", Number(expanded)], ["leaf", Number(!folder)]]) {
        const controller = nodesOf(root, "controller").find((node) => attrsOf(node).name === name);
        const pages = [...pairMap(attrsOf(controller).pages).keys()];
        const id = pages[index];
        if (id !== undefined && (!inputs.has(name) || name === "expanded" && folder)) inputs.set(name, id);
        // Unity initializes the cell before GList.SetupItem applies row overrides.
        const initial = pages[name === "expanded" ? Number(folder) : index];
        if (treeBindings && initial !== undefined) treeBindings.push([name, initial]);
      }
    }
    if (["Slider", "ProgressBar"].includes(inspected.type) && (!top || playing)) {
      const selection = playing ? options.interactions?.get(top ? "root:slider" : instanceOptions.scrollKey) : undefined;
      inspected.range = rangeControl(inspected.type, inspected.values, instance, selection);
      // The Editor binds an FTextField. Unity writes to the title child's virtual text property.
      const title = nodesOf(nodeOf(root, "displayList")).find((node) => attrsOf(node).name === "title");
      if (textTags.has(title?.tag) || unityPlay && title?.tag === "component") {
        inspected.content.set(title.key, { text: inspected.range.title });
      }
    }
    const observed = observedControllers.get(instanceOptions.scrollKey ?? "root");
    const resolved = observed && new Map(observed);
    // Hover and press can redraw a button between full renders, so use its current appearance.
    if (resolved && instanceOptions.buttonState && inputs.has("button")) resolved.set("button", inputs.get("button"));
    // Restore the observed result without firing the actions that originally produced it.
    const context = resolved
      ? controllerState(root, inputs, branch, resolved, inputs, undefined, cfg.CustomProperties ?? {})
      : controllerState(root, inputs, branch, instanceOptions.previousPages, instanceOptions.previousInputs,
        instanceOptions.controllerOverrides, cfg.CustomProperties ?? {}, !instanceOptions.transient ? instanceOptions.controllerSteps : undefined,
        instanceOptions.previousNested, !instanceOptions.transient && !instanceOptions.construction ? instanceOptions.parentControllerSteps : undefined,
        !top || options.publishedControllerHomes, bindings);
    context.componentInstance = instance?.tag === "component";
    const properties = instancePropertyWrites(root, instance, unityPlay);
    const extensionWrites = extensionPropertyWrites(root, instance, inspected, instanceOptions.props, unityPlay);
    const inherited = instanceOptions.descendantProperties ?? [];
    if (properties.length || extensionWrites.length || inherited.length) {
      const variables = cfg.CustomProperties ?? {};
      const empty = new Map();
      const earlyExtension = extensionWrites.length && (!unityPlay || instance?.tag === "item");
      const initialBindings = earlyExtension ? treeBindings ?? [] : treeBindings ? treeBindings.concat(bindings) : bindings;
      const initial = controllerState(root, empty, branch, undefined, undefined, undefined, variables,
        undefined, undefined, undefined, true, initialBindings);
      const phases = [{ ...initial, properties: earlyExtension ? extensionWrites : properties }];
      const addPhase = (writes, steps) => {
        const before = phases.at(-1).state;
        const phase = steps?.length ? controllerState(root, empty, branch, before, undefined, undefined, variables,
          undefined, undefined, steps, true) : { state: before, layoutSteps: [] };
        phases.push({ ...phase, properties: writes });
      };
      const variants = extensionWrites.filter(({ selected }) => selected !== undefined);
      const button = attrsOf(nodeOf(instance, "Button"));
      const initiallyChecked = variants.length > 0 && instance?.tag === "component" && flag(button.checked ?? button.selected);
      if (!earlyExtension && extensionWrites.length) addPhase(extensionWrites);
      if (initiallyChecked) {
        const states = [...buttonPages(root)];
        const disabled = flag(attrsOf(instance).grayed) && states.some(([, name]) => name === "disabled");
        const id = states.find(([, name]) => name === (disabled ? "selectedDisabled" : "down"))?.[0];
        addPhase(variants.map((write) => ({ ...write, value: write.selected })), id === undefined ? undefined : [["button", id]]);
      }
      if (earlyExtension) addPhase(properties, bindings);
      const own = phases.length - 1;
      for (const next of inherited) addPhase(next.properties, next.steps);
      context.propertyLayout = { phases: phases.map(({ layoutSteps }) => layoutSteps), home: initial.homeLayoutSteps,
        own, published: unityPlay, component: instance?.tag === "component" };
      const entries = nodesOf(nodeOf(root, "displayList"));
      routeInstanceProperties(inspected.content, entries, phases);
      if (unityPlay && variants.length) {
        const observed = observedButtonProperties.get(instanceOptions.scrollKey ?? "root");
        const previous = observed ?? instanceOptions.previousButtonProperties;
        const checked = Boolean(inspected.checked);
        const pages = previous?.pages.slice() ?? [];
        const changed = new Set();
        if (!observation && checked !== (previous?.checked ?? initiallyChecked)) {
          for (const { field, controller } of variants) {
            const page = context.state.get(controller);
            if (typeof page !== "string") continue;
            const index = pages.findIndex(([name, id]) => name === field && id === page);
            const write = [field, page, checked];
            if (index < 0) pages.push(write); else pages[index] = write;
            changed.add(write);
          }
        }
        context.buttonProperties = { checked, pages };
        const writes = pages.flatMap((record) => {
          const [field, page, selected] = record;
          const write = variants.find((entry) => entry.field === field);
          return write ? [{ ...write, page, value: selected ? write.selected : write.value, live: true, changed: changed.has(record) }] : [];
        });
        if (writes.length) routeInstanceProperties(inspected.content, entries, [{ state: context.state, properties: writes }]);
      }
    }
    return { inspected, context };
  }

  async function compileTransition(root, path, definition, ancestors) {
    const invocations = [];
    const previous = new Map();
    const children = nodesOf(nodeOf(root, "displayList"));
    for (const item of definition.items) {
      if (item.type === "Sound" && item.cue?.sound) soundResource(item.cue.sound, root);
      if (item.type !== "Transition" || !item.cue?.name) continue;
      const { name, playTimes } = item.cue;
      const key = (item.target ?? "") + "/" + name;
      const prior = previous.get(key);
      if (prior) {
        prior.stopAfter = Math.min(prior.stopAfter ?? Infinity, item.start - prior.start);
        if (playTimes === 0) continue;
      }
      const child = item.target && children.find((node) => attrsOf(node).id === item.target);
      const owner = !item.target ? { root, path } : child?.tag === "component" && await readComponent(index.source(attrsOf(child), path), child);
      const called = owner && transitionsOf(owner.root).find((animation) => animation.name === name);
      if (!called) {
        issue("nested-transition-target", t("İç geçiş bulunamadı: ", "Nested transition not found: ") + name, root);
        continue;
      }
      if (ancestors.includes(called) || ancestors.length >= 25) {
        issue("nested-transition-cycle", t("İç geçiş döngüsü veya derinlik sınırı: ", "Nested transition cycle or depth limit: ") + name, root);
        continue;
      }
      const model = await compileTransition(owner.root, owner.path, called, [...ancestors, called]);
      const invocation = { targetKey: child?.key, model, start: item.start, playTimes, stopAfter: playTimes === 0 ? 0 : undefined };
      invocations.push(invocation);
      if (playTimes !== 0) previous.set(key, invocation);
    }
    return attachTransitionCues(definition, invocations);
  }

  function transitionModels(root, path) {
    const definitions = transitionsOf(root);
    if (!definitions.some(({ items }) => items.some(({ cue }) => cue))) return definitions;
    if (!compiledTransitions.has(root)) {
      compiledTransitions.set(root, Promise.all(definitions.map((definition) => compileTransition(root, path, definition, [definition]))));
    }
    return compiledTransitions.get(root);
  }

  function transitionTracks(own) {
    const tracks = new Map();
    for (const { transition, time, active, began, manual, movieTime, movieOrder, stoppedAt } of own) {
      let byTarget = transitionTargets.get(transition.items);
      if (!byTarget) {
        byTarget = new Map();
        for (const item of transition.items) {
          if (item.cue) continue;
          const target = item.target ?? "";
          if (!byTarget.has(target)) byTarget.set(target, []);
          byTarget.get(target).push(item);
        }
        transitionTargets.set(transition.items, byTarget);
      }
      for (const [target, items] of byTarget) {
        if (!tracks.has(target)) tracks.set(target, []);
        tracks.get(target).push({ name: transition.name, time, items, active, began, manual, movieTime, movieOrder, stoppedAt,
          locked: Boolean(active && transition.ignoreDisplayController) });
      }
    }
    return tracks;
  }

  function orderTransitionFrames(frames) {
    return frames.sort((a, b) => (a.began ?? 0) - (b.began ?? 0));
  }

  function precedingTransitionCycle(frame) {
    const duration = frame.transition.duration;
    return { ...frame, time: duration, movieTime: duration, cycle: 0, active: false, began: frame.began - duration };
  }

  function observedTransitionFrames(samples, definitions) {
    return (samples ?? []).flatMap((sample) => {
      const transition = definitions.find(({ name }) => name === sample.name);
      return transition ? [{ ...sample, transition }] : [];
    });
  }

  async function timelineTracks(root, path, context, top) {
    const definitions = top || playing ? await transitionModels(root, path) : transitionsOf(root);
    if (top && playing) context.positionTransitions = definitions;
    if (!context.transient && top) {
      metadata.controllers = context.descriptions;
      metadata.actions = context.actions;
      metadata.transitions = definitions.map((model) => {
        const { name, duration, finiteDuration, frameRate } = model;
        const reversed = reverseTransitionTimeline(model);
        return { name, duration, finiteDuration, frameRate,
          reverseDuration: reversed.duration, reverseFiniteDuration: reversed.finiteDuration };
      });
    }
    let frames = context.nestedMotion ?? [];
    if (observation && playing) {
      frames = [...frames, ...observedTransitionFrames(observedFrames.get(context.scrollKey), definitions)];
    } else if (playing && (definitions.length || context.actions.length)) {
      const scope = context.scrollKey;
      const previous = releasedLoaderScope(scope) ? undefined : previousMotion?.get(scope);
      if (context.transient) {
        const live = nextMotion.get(scope) ?? previous;
        if (live?.path === path) frames = [...frames, ...live.samples];
      } else {
        const queued = [];
        for (const pending of motionEvents.get(scope) ?? []) {
          if (pending.path !== path) continue;
          for (const action of pending.actions) queued.push({ ...action, at: pending.at });
        }
        // The full render also sees the controller page change already reported by the Button.
        const events = [...context.actions.filter((action) => !queued.some(({ key }) => key === action.key)), ...queued];
        const live = advanceTransitions(definitions, previous?.path === path ? previous : undefined, events, playTime);
        nextMotion.set(scope, { ...live, path });
        for (const cue of live.sounds) pendingSounds.push({ ...cue, root });
        metadata.animating ||= live.active;
        for (const frame of live.samples) {
          if (frame.active) metadata.activeTransitions.push({ scope, name: frame.transition.name, time: frame.time });
        }
        for (const name of live.missing) issue("transition-target", t("Controller geçişi bulunamadı: ", "Controller transition not found: ") + name, root);
        frames = [...frames, ...live.samples];
      }
    }
    const manual = top && definitions.find(({ name }) => name === options.transition?.name);
    if (manual) {
      const transition = options.transition.reverse === true ? reverseTransitionTimeline(manual) : manual;
      frames = [...frames, { transition, time: Math.max(0, numeric(options.transition.time)), active: true, began: playTime, manual: true }];
    }
    const own = [];
    const child = new Map();
    let movieOrder = 0;
    function addFrame(frame) {
      if (frame.cycle > 0) addFrame(precedingTransitionCycle(frame));
      if (frame.manual) frame = { ...frame };
      if (frame.manual && (frame.movieTime ?? frame.time) <= 1e-9) frame.movieOrder = movieOrder++;
      own.push(frame);
      for (const nested of nestedFrames(frame)) {
        if (nested.targetKey === undefined) addFrame(nested);
        else {
          if (!child.has(nested.targetKey)) child.set(nested.targetKey, []);
          child.get(nested.targetKey).push(nested);
        }
      }
      // At a positive seek, the editor applies the owner's skipped movie keys after child calls.
      if (frame.manual && frame.movieOrder === undefined) frame.movieOrder = movieOrder++;
    }
    for (const frame of frames) addFrame(frame);
    context.childMotion = child;
    context.groupLookFrames = orderTransitionFrames(own);
    return transitionTracks(own);
  }

  async function drawComponent(contents, viewSize, lineage, instanceOptions) {
    const { path } = contents;
    const root = playing ? publishedGroupSource(contents.root) : contents.root;
    const top = !lineage.length;
    if (!current()) return null;
    if (lineage.includes(path) || lineage.length >= 25) {
      issue("component-cycle", t("Bileşen döngüsü veya iç içe bileşen sınırı: ", "Circular component reference or nesting limit: ") + path, root);
      return null;
    }
    const listItem = instanceOptions.instance?.tag === "item";
    const renderBudget = instanceOptions.budget ?? budget;
    const allowed = Math.max(0, renderBudget.entries);
    if (listItem && !allowed) {
      issue("preview-limit", t("Önizleme öğe sınırına ulaşıldı.", "Preview element limit reached."), root);
      return null;
    }
    const children = nodesOf(nodeOf(root, "displayList"));
    // Reserve the available entries before concurrent row draws start awaiting their templates and transitions.
    renderBudget.entries -= listItem ? Math.max(1, children.length) : children.length;
    if (children.length > allowed) issue("preview-limit", t("Önizleme öğe sınırına ulaşıldı.", "Preview element limit reached."), root);
    const prepared = instanceOptions.preparedComponent;
    if (prepared) delete instanceOptions.preparedComponent;
    const componentOptions = prepared?.componentOptions ?? playComponentOptions(root, path, instanceOptions);
    const { inspected, context } = prepared ?? setupComponent(root, componentOptions, top);
    const loaderLayout = context.loaderLayout = instanceOptions.loaderLayout;
    const fromOtherRuntime = loaderLayout && componentOptions.previousLoaderLayout &&
      loaderLayout.published !== componentOptions.previousLoaderLayout.published;
    if (loaderLayout) {
      const previous = !fromOtherRuntime && componentOptions.previousLoaderLayout;
      loaderLayout.root = root.key;
      loaderLayout.changed = loaderLayout.key !== previous?.key;
      viewSize = loaderLayout.request && loaderLayout.changed
        ? limitedSize(loaderLayout.request, attrsOf(root).restrictSize) : previous?.size ?? viewSize;
    }
    const depthControllers = playing && nodesOf(root, "controller").filter((node) => flag(attrsOf(node).autoRadioGroupDepth));
    if (depthControllers?.length) context.autoRadioDepth = new Set(depthControllers.map((node) => attrsOf(node).name));
    context.previousResponsive = componentOptions.previousResponsive;
    if (playing && inspected.type === "Button" && inspected.values.downEffect === "dark") {
      const state = instanceOptions.buttonState ?? (inspected.checked ? "down" : "up");
      const value = buttonEffectDown(state) ? clamp(numeric(inspected.values.downEffectValue, .8), 0, 1) : 1;
      context.buttonShade = "#" + Math.round(value * 255).toString(16).padStart(2, "0").repeat(3);
      // The first UP tint is set before the parent assigns the instance's title color.
      context.initialButtonShade = !buttonShadeApplied(top ? "root:button" : instanceOptions.scrollKey,
        path, state, instanceOptions.buttonShadeApplied);
    }
    context.lineage = [...lineage, path];
    context.scrollKey = instanceOptions.scrollKey ?? "root";
    context.previousLoaderSizes = componentOptions.previousLoaderSizes;
    context.observedLoaderSizes = new Map(observedLoaderSizes.get(context.scrollKey));
    if (!instanceOptions.transient) context.loaderSizes = new Map();
    context.noteScope = top && !playing && !measureFrom && typeof onSelect === "function" ? [] : instanceOptions.noteScope;
    const touchable = playing && (!top || !no(attrsOf(root).touchable));
    context.allowInteraction = touchable && instanceOptions.allowInteraction !== false;
    context.allowHit = touchable && (instanceOptions.allowHit ?? context.allowInteraction);
    context.budget = renderBudget;
    context.transient = instanceOptions.transient;
    context.detached = instanceOptions.detached;
    context.stageOnly = instanceOptions.stageOnly;
    if (playing && options.onSound && !measureFrom && !context.detached) {
      context.stageSounds = instanceOptions.stageSounds ?? (!context.transient ? stageSounds : undefined);
    }
    context.nestedMotion = instanceOptions.nestedMotion;
    context.comboPopup = instanceOptions.comboPopup;
    context.scrollBar = instanceOptions.scrollBar;
    context.treeRow = instanceOptions.treeRow;
    const saved = { state: context.state, inputs: context.inputs, nested: context.nested, path,
      instanceId: attrsOf(instanceOptions.instance).id ?? instanceOptions.instance?.key, buttonProperties: context.buttonProperties,
      loaderSizes: context.loaderSizes, loaderLayout };
    if (context.stageSounds) {
      const { showSound, hideSound } = attrsOf(root);
      if (showSound || hideSound) context.stageSounds.set(JSON.stringify([context.scrollKey, path, saved.instanceId]), {
        scope: context.scrollKey,
        show: showSound ? () => playSound(showSound, 1, root) : undefined,
        hide: hideSound ? () => playSound(hideSound, 1, root) : undefined,
      });
    }
    if (!context.transient && (playing || controllerView)) {
      if (playing) {
        nextControllers.set(context.scrollKey, saved);
        if (!context.detached && !context.stageOnly) visibleControllers.set(context.scrollKey, saved);
      }
      else {
        if (top) nextEdit = saved;
        if (saved.state.size || loaderLayout) nextEditObservation.set(context.scrollKey, saved);
      }
    }
    const source = numbers(attrsOf(root).size, viewSize);
    context.sourceSize = source;
    const tracks = prepared?.tracks ?? (context.detached ? new Map() : await timelineTracks(root, path, context, top));
    if (!current()) return null;
    const ownerTracks = tracks.get("");
    const ownAlpha = instanceOptions.alpha ?? (top ? numeric(attrsOf(root).alpha, 1) : 1);
    let ownerMotion;
    if (ownerTracks) {
      ownerMotion = { ...attrsOf(root), alpha: ownAlpha, size: viewSize.join(","), xy: "0,0" };
      const captionExtension = ["Button", "Label", "ComboBox"].includes(inspected.type);
      const textFrame = useTransitionTracks(ownerMotion, ownerTracks, root,
        { ownerSize: viewSize, ownerTarget: true, ownerBasePosition: [0, 0], targetType: "component" },
        captionExtension ? context.scrollKey : undefined);
      viewSize = limitedSize(numbers(ownerMotion.size, viewSize), ownerMotion.restrictSize);
      if (captionExtension) {
        const writes = [["title", "text", ownerMotion.text, inspected.values.selectedTitle],
          ["icon", "icon", ownerMotion.url, inspected.values.selectedIcon]];
        for (const [role, field, value, selected] of writes) {
          if (value === undefined || (inspected.checked && selected != null)) continue;
          const target = children.find((entry) => attrsOf(entry).name === role);
          if (target) inspected.content.set(target.key, { ...objectProperties(inspected.content, target), [field]: value,
            ...(field === "text" && { textFrame }) });
        }
      }
    }
    context.alpha = Math.fround((instanceOptions.ancestorAlpha ?? 1) * Math.fround(clamp(numeric(ownerMotion?.alpha, ownAlpha), 0, 1)));
    context.relationTargets = siblingRelationTargets(children);
    const display = children.slice(0, allowed);
    saved.groupLook = groupLooks(display, context.groupLookFrames, context, componentOptions.previousGroupLook, playing, playTime);
    if (saved.groupLook) {
      context.groupLooks = new Map(saved.groupLook.values);
      metadata.animating ||= saved.groupLook.animating;
      if (!playing && controllerView && !context.transient) nextEditObservation.set(context.scrollKey, saved);
    }
    const entries = (await Promise.all(display.map((node) => {
      if (!tags.has(node.tag)) {
        issue("element-type", t("Önizlenemeyen öğe türü: ", "Element type cannot be previewed: ") + node.tag, node);
        return null;
      }
      return recognize(node, path, context, inspected.content, top, tracks.get(attrsOf(node).id), viewSize);
    }))).filter(Boolean);
    if (!current()) return null;
    if (!playing && controllerView && context.loaderSizes?.size) nextEditObservation.set(context.scrollKey, saved);
    const baseViewSize = viewSize;
    const indentEntry = context.treeRow && ((entry) => resizeTreeIndent(context.treeRow, entry));
    // The Editor's internal FLoader ignores root-to-child sizing. Published Unity keeps those Relations active.
    const hasContainerRelations = (!loaderLayout || unityPlay) && nodesOf(root, "relation").some((relation) => attrsOf(relation).target);
    const replayOwner = hasContainerRelations && (!instanceOptions.containerMeasured || instanceOptions.containerRequest) && !ownerMotion ? root : undefined;
    const requestedSize = instanceOptions.containerRequest?.size ?? viewSize;
    context.placedSize = instanceOptions.containerRequest?.placedSize;
    context.placedLimits = attrsOf(instanceOptions.instance).restrictSize;
    saved.responsive = observation || hasContainerRelations && !replayOwner ? undefined
      : controllerResponsiveRelations(entries, source, requestedSize, context, playing,
        fromOtherRuntime ? undefined : componentOptions.previousResponsive, replayOwner, playTime);
    if (!observation && !saved.responsive && entries.some(({ caption }) => caption?.propertyValues?.fontSize)) {
      // A measured instance keeps its owner's geometry but still replays its one-time title formatting.
      saved.captionLayout = controllerResponsiveRelations(entries, source, requestedSize, context, playing,
        fromOtherRuntime ? undefined : componentOptions.previousCaptionLayout, undefined, playTime);
    }
    const responsive = new Map(observation ? observedLayouts.get(context.scrollKey) : saved.responsive?.boxes);
    if (responsive.has(root.key)) viewSize = responsive.get(root.key).slice(2);
    else if (!instanceOptions.containerMeasured && hasContainerRelations && !(loaderLayout?.request && loaderLayout.changed)) {
      const homeSize = top && viewport.hasViewportSize && hasContainerRelations
        ? await relationConstructionSize(contents, source, { lineage }) : source;
      if (!current()) return null;
      viewSize = sizeFromContainerRelations(root, entries, source, viewSize, issue, reflowLayout, [], indentEntry, undefined, homeSize);
    }
    if (loaderLayout) {
      loaderLayout.size = viewSize.slice();
      loaderLayout.retained = !loaderLayout.request && viewSize.some((extent, axis) => extent !== source[axis]);
    }
    let formats = observedFontSizes.has(context.scrollKey) ? new Map(observedFontSizes.get(context.scrollKey)) : undefined;
    if (observation && !observation.fontSizes) for (const entry of entries) {
      const write = entry.caption?.propertyValues?.fontSize?.at(-1);
      if (write) (formats ??= new Map()).set(entry.node.key, fairyFontSize(Math.max(1, Math.trunc(numeric(write.value))), 12));
    }
    if (saved.captionLayout) {
      const trackedFonts = new Set(entries.filter(({ caption }) => caption?.propertyValues?.fontSize).map(({ node }) => node.key));
      for (const [key, frame] of saved.captionLayout.records) {
        if (frame.content && trackedFonts.has(key)) (formats ??= new Map()).set(key, fairyFontSize(Math.max(1, Math.trunc(frame.content.fontSize)), 12));
      }
    }
    if (saved.responsive) {
      if (!playing && controllerView && !context.transient) nextEditObservation.set(context.scrollKey, saved);
      metadata.animating ||= saved.responsive.animating;
      const tracked = new Map(saved.responsive.records);
      for (const entry of entries) {
        const frame = tracked.get(entry.node.key);
        if (entry.caption?.propertyValues?.fontSize?.length && frame?.content) {
          (formats ??= new Map()).set(entry.node.key, fairyFontSize(Math.max(1, Math.trunc(frame.content.fontSize)), 12));
        }
        if (!frame?.sizeGear) continue;
        entry.a.scale = frame.actualScale.join(",");
        if (!playing || context.transient || context.detached || !frame.sizeMotion) continue;
        const { controller } = attrsOf(nodeOf(entry.node, "gearSize"));
        const key = JSON.stringify([context.scrollKey, path, entry.node.key, "gearSize", controller]);
        visibleGears.set(key, { sample: [...frame.actualSize, ...frame.actualScale],
          displayLock: visibleGears.get(key)?.displayLock ?? false });
      }
    }
    if (formats?.size) saved.fontSizes = [...formats];
    for (const entry of entries) if (entry.text && formats?.has(entry.node.key)) {
      entry.a.fontSize = formats.get(entry.node.key);
      entry.text = textGeometry(entry.node, entry.a, entry.box, entry.font, entry.text.sourceRuns, true);
    }
    const { range } = inspected;
    const bars = range && ["bar", "bar_v"].map((name) => entries.find((entry) => entry.a.name === name));
    if (range?.type === "Slider") context.rangeGrip = entries.find((entry) => entry.a.name === "grip");
    const indicator = range?.type === "ProgressBar" ? entries.find(({ a }) => a.name === "ani") : undefined;
    if (indicator?.node.tag === "movieclip" || indicator?.node.tag === "jta") {
      const frame = roundToEven(Math.fround(range.percent * 100));
      indicator.a.frame = frame;
      if (indicator.moviePlayback) indicator.moviePlayback.frame = frame;
      if (indicator.movieSeek) indicator.movieSeek.frame = frame;
    }
    const barTravel = bars?.map((bar, axis) => bar && Math.max(0, bar.source[axis + 2] + viewSize[axis] - source[axis]));
    const resizeBar = range && ((entry) => {
      const axis = bars.indexOf(entry);
      if (axis < 0) return;
      const { percent, reverse } = range;
      if (["image", "loader"].includes(entry.node.tag) && imageFillMethod(entry.a.fillMethod)) {
        entry.a.fillAmount = (reverse ? 1 - percent : percent) * 100;
        return;
      }
      const full = barTravel[axis];
      const extent = entry.box.slice(2);
      extent[axis] = roundToEven(Math.fround(full * percent));
      resizeBox(entry.node, entry.a, entry.box, limitedSize(extent, entry.a.restrictSize));
      if (reverse) {
        const start = numbers(entry.raw.xy, [0, 0])[axis];
        const pivot = flag(entry.a.anchor) ? numbers(entry.a.pivot, [0, 0])[axis] : 0;
        entry.box[axis] = start + full - entry.box[axis + 2] * (1 + pivot);
      }
    });
    const finishEntry = indentEntry && resizeBar ? (entry) => { indentEntry(entry); resizeBar(entry); } : indentEntry ?? resizeBar;
    const byId = resolveRelations(entries, source, viewSize, issue, reflowLayout, finishEntry, responsive);
    saved.positions = observation ? undefined : controllerPositionRelations(root, context, playing,
      componentOptions.previousPositions, playTime, top ? baseViewSize : undefined);
    const corrections = observation ? observedPositions.get(context.scrollKey) : saved.positions?.corrections;
    if (corrections?.length) {
      const offsets = new Map(corrections);
      for (const entry of entries) {
        const offset = offsets.get(entry.node.key);
        if (offset && !responsive.has(entry.node.key)) {
          entry.box[0] += offset[0];
          entry.box[1] += offset[1];
        }
      }
    }
    const a = attrsOf(root);
    const definedMask = a.mask && byId.get(a.mask);
    const textMask = Boolean(definedMask?.text);
    const textWrapperMask = textMask && (definedMask.node.tag === "richtext" || inputText(definedMask.node, definedMask.a));
    const reverseMask = flag(a.reversedMask);
    const visibility = top ? options.objectVisibility : options.visibilityByScope?.get(context.scrollKey);
    const editorChrome = top && !playing && typeof onSelect === "function";
    const inspecting = editorChrome && !options.transition;
    let maskVisible = definedMask && (visibility?.get(a.mask)?.visible ?? !no(definedMask.a.visible));
    if (top || visibility) for (const entry of entries) {
      const id = entry.raw.id;
      const visible = visibility?.get(id)?.visible;
      // A layer shown through the hierarchy uses the same Safe Area as when its controller displays it.
      if (visible === true) entry.attached = true;
      const shown = inspecting && !options.visibilityByScope && id !== a.mask ? entry.attached : entry.shown;
      entry.shown = visible ?? (shown && (!top || id === a.mask || !options.hiddenIds?.has(id)));
    }
    for (const entry of entries) {
      const ancestorIds = new Set();
      let group = byId.get(entry.raw.group);
      entry.alpha = Math.fround(clamp(numeric(entry.a.alpha, 1), 0, 1));
      while (group?.node.tag === "group" && !ancestorIds.has(group.raw.id)) {
        ancestorIds.add(group.raw.id);
        entry.attached = entry.attached && group.attached;
        entry.shown = entry.shown && group.shown;
        if (entry === definedMask) maskVisible &&= visibility?.get(group.raw.id)?.visible ??
          (inspecting ? group.shown : !no(group.a.visible));
        group = byId.get(group.raw.group);
      }
    }
    const editorLayout = editorChrome ? new Map(entries.map((entry) => [entry, entry.box.slice()])) : null;
    const beforeSafeMotion = top && playing && safeAreaActive && new Map(entries
      .filter(({ positionMotionBase }) => positionMotionBase).map((entry) => [entry, entry.box.slice()]));
    if (top || instanceOptions.safeChildren) applySafeArea(entries, byId, saved, observedSafeLayouts.get(context.scrollKey));
    const owner = ownerMotion ?? a;
    const ownerGeometry = objectGeometry(owner, [...numbers(ownerMotion?.xy, [0, 0]), ...viewSize]);
    const ownerMatrix = ownerMotion || ownerGeometry.skewed ? ownerGeometry.matrix : null;
    const [marginTop, marginBottom, marginLeft, marginRight] = numbers(a.margin, [0, 0, 0, 0]);
    // The standalone document leaves its child container unshifted and unclipped.
    const documentRoot = top && !playing;
    const overflow = documentRoot ? "visible" : a.overflow;
    const contentOrigin = documentRoot ? [0, 0] : [marginLeft, marginTop];
    const offsetContent = contentOrigin.some(Boolean);
    const contentFrame = offsetContent ? inOwnerFrame(ownerMatrix, [1, 0, 0, 1, ...contentOrigin]) : ownerMatrix;
    context.tilted = instanceOptions.tilted || ownerMatrix && !axisAligned(...ownerMatrix);
    const ownerColorMatrix = fairyColorMatrix(owner, { keepIdentity: true });
    if (context.scrollBar) {
      const { axis, state, parts } = context.scrollBar;
      for (const entry of entries) {
        if (["bar", "grip", "arrow1", "arrow2"].includes(entry.a.name)) parts.set(entry.a.name, { entry });
      }
      const track = parts.get("bar")?.entry;
      const grip = parts.get("grip")?.entry;
      if (track && grip) {
        grip.shown = grip.attached && state.fraction > 0 && state.fraction < 1;
        if (!flag(attrsOf(nodeOf(root, "ScrollBar")).fixedGripSize)) {
          const size = grip.box.slice(2);
          size[axis] = Math.floor(Math.fround(state.fraction * Math.fround(track.box[axis + 2])));
          resizeBox(grip.node, grip.a, grip.box, limitedSize(size, grip.a.restrictSize));
        }
      }
    }
    for (const entry of entries) {
      const displaySize = entry.text?.displaySize && !inputText(entry.node, entry.a) ? entry.text.displaySize : undefined;
      entry.geometry = objectGeometry(entry.a, entry.box, entry.safeScale, !playing && entry.node.tag !== "group", displaySize, entry.safeDisplayPosition);
    }
    if (top && !context.transient) {
      metadata.containerSize = viewSize.slice();
      if (options.measureFitSize && editorLayout && entries.length) {
        const min = [Infinity, Infinity], max = [-Infinity, -Infinity];
        // The Editor fits the authored positions and signed scale without using painted bounds.
        for (const entry of entries) {
          const attrs = entry.a;
          const [px, py] = flag(attrs.anchor) ? numbers(attrs.pivot, [0, 0]) : [0, 0];
          const [sx, sy] = numbers(attrs.scale, [1, 1]);
          const [x, y, width, height] = editorLayout.get(entry);
          for (const [axis, start, extent, pivot, scale] of [[0, x, width, px, sx], [1, y, height, py, sy]]) {
            const position = Math.fround(start + extent * pivot);
            min[axis] = Math.min(min[axis], position);
            max[axis] = Math.max(max[axis], Math.fround(position + Math.fround(extent * scale)));
          }
        }
        const boundsSize = max.map((end, axis) => Math.fround(end - min[axis]));
        if (boundsSize.every((extent) => Number.isFinite(extent) && extent !== 0)) {
          metadata.fitContentSize = boundsSize.map((extent, axis) => Math.fround(min[axis] + extent));
        }
      }
      // A shrinking Play component can still draw fading children inside the original frame.
      const frameSize = viewSize.map((extent, axis) => Math.max(1, extent, playing ? size[axis] : 0));
      if (!ownerMotion && !options.device && !options.size && !safeArea &&
          frameSize.some((extent, axis) => extent !== size[axis])) {
        metadata.size = metadata.physicalSize = frameSize;
        art.setAttribute("viewBox", "0 0 " + frameSize.join(" "));
        art.setAttribute("width", frameSize[0]);
        art.setAttribute("height", frameSize[1]);
      }
      metadata.elements = entries.map((entry) => {
        const [x, y, width, height] = entry.box;
        const authored = entry.source;
        const layout = editorLayout?.get(entry);
        const responsiveEdit = layout && saved.responsive && responsive.has(entry.node.key);
        const textMode = textTags.has(entry.node.tag) ? entry.a.autoSize || "both" : undefined;
        return {
          key: entry.node.key, id: entry.raw.id ?? "", name: entry.raw.name ?? "",
          tag: entry.node.tag, visible: entry.shown, bounds: { x, y, width, height },
          ...(entry.node.tag === "loader" && { resourcePath: entry.resource?.path ?? null, resourceId: entry.resource?.id ?? null }),
          ...(entry.node.tag === "group" && { attached: entry.attached }),
          ...(entry.intrinsicSize ? { intrinsicSize: entry.intrinsicSize.slice() } : {}),
          ...(layout && entry.node.tag === "group" && entry.raw.id && {
            measureGroupEdits(requests, locked) {
              const tracked = new Map(saved.responsive?.records);
              const history = requests.every(({ key }) => tracked.has(key)) ? saved.responsive : undefined;
              const layoutSteps = history ? [] : [...context.state];
              const settled = { ...context, layoutBefore: context.state, layoutStart: [], layoutSteps, initialLayoutSteps: layoutSteps.length };
              const result = controllerResponsiveRelations(entries, source, requestedSize, settled, playing, history, replayOwner, playTime,
                { requests, locked });
              if (result?.beforeResize) return { before: result.beforeResize, after: result.records };
            },
          }),
          ...(responsiveEdit ? {
            measureResponsive(node) {
              const raw = { ...entry.raw, ...attrsOf(node) };
              const draft = { ...entry, node, raw, source: bounds(raw, entry.source.slice(2)) };
              const settled = { ...context, layoutBefore: context.state, layoutStart: [], layoutSteps: [] };
              const edited = entries.map((candidate) => candidate === entry ? draft : candidate);
              return controllerResponsiveRelations(edited, source, requestedSize, settled, playing, saved.responsive, replayOwner, playTime)
                ?.boxes.find(([key]) => key === node.key)?.[1];
            },
          } : {}),
          ...(layout ? { sourceBounds: { x: authored[0], y: authored[1], width: authored[2], height: authored[3] },
            layoutBounds: { x: layout[0], y: layout[1], width: layout[2], height: layout[3] },
            editTransform: {
              matrix: inOwnerFrame(contentFrame, entry.geometry.matrix),
              owner: ownerMatrix?.slice(0, 4) ?? [1, 0, 0, 1], placement: entry.safePlacement ?? [1, 1],
              pivot: entry.raw.pivot, anchor: entry.raw.anchor, restrictSize: entry.raw.restrictSize,
              aspect: flag(entry.raw.aspect),
              fixedSize: entry.fittedAutoSize || textMode === "both",
              fixedHeight: textMode === "height",
            } } : {}),
          visualBounds: visualBounds(entry.geometry, contentFrame)
        };
      });
    }
    if (top && (measureFrom || options.approveLayout?.(metadata) === false)) return null;
    const scene = create("g");
    if (context.autoRadioDepth?.size) {
      saved.radioDepth = radioDepthOrder(entries, context, componentOptions.previousRadioDepth,
        observation ? observedOrders.get(context.scrollKey) ?? [] : undefined, () => {
          // The Test view builds on Home before it applies the current document pages.
          const variables = cfg.CustomProperties ?? {};
          const pages = controllerState(root, new Map(), branch, undefined, undefined, undefined, variables, [], undefined, [], true).state;
          const copy = new Map(context.layoutStart);
          if (top) {
            const documentPages = new Map([...context.layoutBefore, ...context.layoutSteps.slice(0, context.initialLayoutSteps)]);
            for (const node of nodesOf(root, "controller")) {
              const { name, homePageType = "default" } = attrsOf(node);
              if (homePageType === "default" || options.transition) copy.set(name, documentPages.get(name));
              else copy.delete(name);
            }
          }
          const steps = [...copy].map(([name, page]) => [name, page === null ? { type: "index", value: -1 } : page]);
          const applied = controllerState(root, new Map(), branch, pages, undefined, undefined, variables, steps);
          return { pages, steps: applied.layoutSteps };
        });
    }
    const byKey = saved.radioDepth?.changed && new Map(entries.map((entry) => [entry.node.key, entry]));
    const drawingOrder = byKey ? saved.radioDepth.keys.map((key) => byKey.get(key)) : entries;
    const images = await Promise.all(drawingOrder.map(async (entry) => {
      releaseReplacedLoader(entry, context);
      const key = entry.node.key;
      const editing = editorChrome;
      const selected = editing && (selection === key || selection?.has?.(key));
      const hiddenPreview = top && options.showHidden && !entry.shown && options.objectVisibility?.get(entry.raw.id)?.visible !== false;
      const groupOnly = entry.node.tag === "group";
      if (context.detached || context.stageOnly || !entry.shown && !hiddenPreview || groupOnly && !editing) {
        // An invisible object stays on stage until GearDisplay disconnects it.
        if (context.stageSounds && entry.attached && hasStageSound(entry)) {
          await drawEntry(entry, { ...context, allowHit: false, allowInteraction: false, stageOnly: true }, false);
        } else if (playing && !observation && !context.transient && entry.node.tag === "component" &&
            entry.child && context.nestedSteps.has(entry.raw.id)) {
          // Controller actions still reach children removed from the native display list.
          await drawEntry(entry, { ...context, allowHit: false, allowInteraction: false, detached: true }, false);
        }
        return null;
      }
      const writingMask = entry === definedMask;
      const textStencilPaint = writingMask && textMask && !textWrapperMask ? textStencil(entry) : undefined;
      // Container-backed rich text and input have no graphics to write to the stencil.
      const writingWrapper = writingMask && textWrapperMask;
      const paintContext = writingWrapper ? { ...context, allowHit: false, allowInteraction: false } : context;
      const visual = textStencilPaint?.group ?? (writingWrapper && !reverseMask ? create("g") :
        await drawEntry(entry, paintContext, writingMask && !writingWrapper));
      if (!top && context.noteScope && entry.raw.id && entry.raw.id !== a.mask && entry.geometry.width > 0 && entry.geometry.height > 0) {
        // Store authored identities, which survive display-list and list-row reordering.
        const id = JSON.stringify([...context.noteScope, entry.raw.id]);
        if (id.length <= 256) {
          visual.setAttribute("data-fairy-note-id", id);
          visual.setAttribute("data-fairy-note-size", [entry.geometry.width, entry.geometry.height].join(","));
        }
      }
      const scrollPart = context.scrollBar?.parts.get(entry.a.name);
      if (scrollPart?.entry === entry) scrollPart.group = visual;
      if (editing && entry.raw.id !== a.mask) filterContents(visual, ownerColorMatrix, true);
      let group = visual;
      if (editing && key !== undefined && entry.raw.id !== a.mask) {
        // The artwork and controls share a transform, while only the artwork uses native opacity and filters.
        group = create("g", { transform: entry.geometry.transform });
        visual.removeAttribute("transform");
        group.append(visual);
        const [, , width, height] = entry.box;
        const templateType = entry.child ? fairyObjectType(entry.child.root) : entry.resource?.extension;
        const type = fairyObjectType(entry.node, templateType, entry.a);
        group.setAttribute("data-fairy-key", key);
        if (entry.raw.id) group.setAttribute("data-fairy-object-id", entry.raw.id);
        group.setAttribute("data-fairy-type", type);
        if (no(entry.a.touchable)) group.setAttribute("data-fairy-untouchable", "");
        if (context.alpha * entry.alpha === 0) group.setAttribute("data-fairy-alpha-zero", "");
        if (selected) group.setAttribute("data-fairy-selected", "");
        group.style.cursor = "pointer";
        group.setAttribute("role", "button");
        group.setAttribute("tabindex", selected ? "0" : "-1");
        group.setAttribute("aria-label", entry.raw.name || entry.raw.id || entry.node.tag);
        if (!groupOnly) {
          const hit = hitRectangle(width, height, visual, { "data-fairy-hit": "" });
          if (componentHitClips.has(visual)) visual.setAttribute("pointer-events", "none");
          group.prepend(hit);
        }
        group.addEventListener("click", (event) => {
          if (current()) onSelect(editCanvasHit(event).closest("[data-fairy-key]").dataset.fairyKey, event.shiftKey);
        });
        group.addEventListener("dblclick", (event) => {
          if (!current() || event.shiftKey || event.altKey) return;
          const hit = editCanvasHit(event);
          const layer = hit.closest("[data-fairy-key]");
          const row = hit.closest("[data-fairy-list-item]");
          onOpen?.(row && layer.contains(row) ? row.dataset.fairyListItem : layer.dataset.fairyKey);
        });
        group.addEventListener("keydown", (event) => {
          if (current() && [" ", "Enter"].includes(event.key)) {
            event.preventDefault();
            if (event.shiftKey && event.key === "Enter") onOpen?.(key);
            else onSelect(key, event.shiftKey);
          }
        });
        const outlined = outlineTypes.has(type);
        group.append(create("rect", {
          width, height, class: "fairy-visual-outline", ...(outlined ? { "data-type-outline": "" } : {}),
          fill: "none", stroke: "#268cff", "stroke-dasharray": groupOnly ? "5 3" : undefined,
          "vector-effect": "non-scaling-stroke", "pointer-events": groupOnly ? "stroke" : "none",
        }));
        const notch = typeNotch(entry.geometry, ownerMatrix, type, outlineTypes.get(type) ?? type);
        if (notch && !outlined) notch.setAttribute("data-selected-only", "");
        if (notch) group.append(notch);
      }
      return { entry, group, stencilBounds: textStencilPaint?.bounds };
    }));
    if (!current() || context.stageOnly) return null;
    // shortcut: reuse SVG for independent root XY tracks, use the full renderer when movement can change layout or paint.
    const { scrollKey: scope, positionTransitions } = context;
    const observedPositionsOnly = observation && observedFrames.size === 1 && observedFrames.get(scope)?.length;
    if (top && playing && !options.transition && !ownerMotion &&
        !hasContainerRelations && !finishEntry && !a.mask && !a.hitTest && overflow !== "scroll" &&
        (observedPositionsOnly || nextMotion.get(scope)?.active)) {
      const bindings = new Map();
      const elements = new Map(metadata.elements.map((element) => [element.key, element]));
      const positionCorrections = new Map(corrections);
      const layoutAt = (entry, xy, sharedLayout) => {
        const beforeSafe = beforeSafeMotion && beforeSafeMotion.get(entry);
        const size = (beforeSafe || entry.box).slice(2);
        const attrs = { ...entry.a, xy };
        const box = bounds({ ...attrs, size }, size);
        const candidate = { ...entry, a: attrs, box, safeScale: undefined };
        resolveRelations([candidate], source, viewSize, () => {});
        // These entries have no sibling or group dependencies, so the native projection also works in isolation.
        const projected = beforeSafe
          ? applySafeArea([candidate], byId, { responsive: saved.responsive }, sharedLayout) : undefined;
        return { box, safeScale: candidate.safeScale, sharedBox: projected?.get(entry.node.key) };
      };
      for (const { entry, group } of images.filter(Boolean)) {
        const { id, group: parent } = entry.raw;
        // A measured component's inner layout moves with it while the placed size stays fixed.
        if (!entry.positionMotionBase || !id || parent || entry.node.tag === "group" ||
            entry.fittedAutoSize || entry.safeChildren || context.relationTargets.has(id) || responsive.has(entry.node.key) ||
            positionCorrections.has(entry.node.key) || nodesOf(entry.node, "relation").some((relation) =>
              attrsOf(relation).target || csv(attrsOf(relation).sidePair).some((rule) => {
                const axis = responsiveRelationRule(rule);
                return !axis || axis.sizing || axis.extension;
              }))) continue;
        const element = elements.get(entry.node.key);
        const layout = layoutAt(entry, entry.a.xy, observedSafeLayouts.get(scope));
        if (element && group.getAttribute("transform") === entry.geometry.transform &&
            layout.safeScale === entry.safeScale && layout.box.every((value, axis) => value === entry.box[axis])) {
          bindings.set(id, { entry, group, element });
        }
      }
      function positionUpdates(sourceRoot, samples, sharedLayout) {
        if (!current() || !metadata.committed || sourceRoot !== component.root || art.parentNode !== mount ||
            blendInput || hasBlurCaptures || hasClipExemptArtwork || reverseStencils.size ||
            samples.some(({ transition }) => transition.ignoreDisplayController ||
            transition.invocations?.length || transition.items.some((item) => item.cue || item.type !== "XY" ||
              !bindings.has(item.target)))) return;
        const frames = samples.flatMap((frame) => frame.cycle > 0 ? [precedingTransitionCycle(frame), frame] : [frame]);
        const targetTracks = transitionTracks(orderTransitionFrames(frames));
        const updates = [];
        for (const [id, binding] of bindings) {
          const { entry } = binding;
          const position = { ...entry.positionMotionBase };
          useTransitionTracks(position, targetTracks.get(id), entry.node, { ownerSize: viewSize, targetType: entry.node.tag });
          if (!sharedLayout && position.xy === entry.a.xy) continue;
          const layout = layoutAt(entry, position.xy, sharedLayout);
          if (layout.box[2] !== entry.box[2] || layout.box[3] !== entry.box[3] || layout.safeScale !== entry.safeScale) return;
          updates.push({ ...binding, ...layout, xy: position.xy });
        }
        return updates;
      }
      function paintPositions(updates) {
        if (!updates) return;
        const shared = updates.length && saved.safeLayout && new Map(saved.safeLayout);
        for (const { entry, group, element, box, safeScale, sharedBox, xy } of updates) {
          const displaySize = entry.text?.displaySize && !inputText(entry.node, entry.a) ? entry.text.displaySize : undefined;
          const geometry = objectGeometry(entry.a, box, safeScale, false, displaySize);
          const [x, y, width, height] = box;
          entry.a.xy = xy;
          entry.box.splice(0, 4, ...box);
          entry.geometry = geometry;
          if (group.getAttribute("transform") !== geometry.transform) group.setAttribute("transform", geometry.transform);
          element.bounds = { x, y, width, height };
          element.visualBounds = visualBounds(geometry, contentFrame);
          if (shared) {
            if (sharedBox) shared.set(entry.node.key, sharedBox);
            else shared.delete(entry.node.key);
          }
        }
        if (shared) saved.safeLayout = entries.flatMap(({ node }) => shared.has(node.key) ? [[node.key, shared.get(node.key)]] : []);
        const point = buttonHover.values().next().value;
        if (point && art.isConnected) updateButtonHover(mount, doc.elementFromPoint(...point), point, false);
        return metadata;
      }
      if (bindings.size && observedPositionsOnly && !observation.movies?.length && !observation.skeletons?.length) {
        const original = observedFrames.get(scope);
        const movingKeys = new Set([...bindings.values()].map(({ entry }) => entry.node.key));
        const stableLayouts = (layouts) => JSON.stringify([...layouts].map(([key, rows]) =>
          [key, key === scope ? rows.filter(([id]) => !movingKeys.has(id)) : rows]));
        const originalLayout = stableLayouts(observedSafeLayouts);
        const targetOwners = new Map();
        const definitions = observedTransitionFrames(original, positionTransitions);
        const independent = definitions.map(({ transition }) => transition.items.every((item) =>
          item.tween && item.length > 0 && (!item.repeats || flag(item.yoyo))));
        for (const [index, { transition }] of definitions.entries()) for (const { target } of transition.items) {
          const previous = targetOwners.get(target);
          if (previous === undefined) targetOwners.set(target, index);
          else if (previous !== index) {
            independent[previous] = false;
            independent[index] = false;
          }
        }
        let lastSamples = original.map((frame) => ({ frame, time: frame.time }));
        applyObservedPositions = (sourceRoot, { frames, safeLayouts } = {}, canAdvance) => {
          const previous = lastSamples;
          lastSamples = undefined;
          if (frames?.length !== 1 || frames[0][0] !== scope) return;
          const samples = frames[0][1];
          if (!samples || original.length !== samples.length ||
              original.some(({ name }, index) => name !== samples[index].name)) return;
          const resolved = observedTransitionFrames(samples, positionTransitions);
          const layouts = new Map(safeLayouts);
          if (resolved.length !== samples.length || stableLayouts(layouts) !== originalLayout) return;
          const window = doc.defaultView;
          const sharedLayout = layouts.get(scope);
          const exact = sharedLayout && positionUpdates(sourceRoot, resolved, sharedLayout);
          if (sharedLayout && !exact) return;
          const canProject = canAdvance && window?.requestAnimationFrame &&
            !doc.hidden && !window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches &&
            (!layouts.size || safeAreaActive && exact?.every(({ entry, xy, box, safeScale, sharedBox }) => {
              const local = layoutAt(entry, xy);
              return Boolean(local.sharedBox) === Boolean(sharedBox) && local.safeScale === safeScale &&
                local.box.every((value, axis) => value === box[axis]);
            }));
          const motion = resolved.map((frame, index) => {
            const prior = previous?.[index];
            const sameRun = frame.active === true && prior?.frame.active === true && frame.cycle === prior.frame.cycle &&
              frame.began === prior.frame.began && Number.isFinite(prior.frame.time) && prior.frame.time >= 0 && frame.time > prior.frame.time;
            let until = frame.time;
            if (canProject && independent[index] && sameRun && Number.isFinite(frame.time) && frame.time >= 0 &&
                Number.isFinite(frame.began) && Number.isSafeInteger(frame.cycle) && frame.cycle >= 0) {
              // shortcut: predict at most one publication interval and stop before a new tween or cycle, until a shared play clock is available.
              until = Math.min(frame.time + .05, frame.transition.duration - 1e-7);
              for (const item of frame.transition.items) if (item.start > frame.time) until = Math.min(until, item.start - 1e-7);
            }
            const time = until > frame.time ? Math.min(until, Math.max(frame.time, prior.time)) : frame.time;
            return { frame, time, until };
          });
          const paint = () => paintPositions(motion.some(({ frame, time }) => time > frame.time)
            ? positionUpdates(sourceRoot, motion.map(({ frame, time }) => time === frame.time ? frame : { ...frame, time }))
            : exact ?? positionUpdates(sourceRoot, resolved, sharedLayout));
          const result = paint();
          if (!result) return;
          lastSamples = motion;
          const advancing = () => motion.some(({ time, until }) => time < until);
          if (advancing()) {
            const receivedAt = window.performance.now();
            const tick = (now) => {
              if (lastSamples !== motion || doc.hidden || !canAdvance() || now - receivedAt > 100) return;
              const elapsed = (now - receivedAt) / 1000;
              let changed = false;
              for (const sample of motion) {
                const next = Math.min(sample.until, sample.frame.time + elapsed);
                if (next > sample.time) {
                  sample.time = next;
                  changed = true;
                }
              }
              if (changed && !paint()) return;
              if (advancing()) window.requestAnimationFrame(tick);
            };
            window.requestAnimationFrame(tick);
          }
          return result;
        };
      }
      if (bindings.size && !observation) advancePositions = (sourceRoot, now = playNow()) => {
        if ([...nextGears.values()].some((gear) => gear.clock) ||
            [...nextControllers.values()].some(({ groupLook, responsive }) => groupLook?.animating || responsive?.animating) ||
            [...nextMotion].some(([key, state]) => key !== scope && state.active)) return;
        const previous = nextMotion.get(scope);
        if (!previous.active) return;
        const live = advanceTransitions(positionTransitions, previous, [], now);
        if (live.sounds.length || !paintPositions(positionUpdates(sourceRoot, live.samples))) return;
        nextMotion.set(scope, { ...live, path });
        metadata.animating = live.active;
        metadata.activeTransitions = live.samples.flatMap(({ active, transition, time }) =>
          active ? [{ scope, name: transition.name, time }] : []);
        return metadata;
      };
    }
    const maskEntry = definedMask && images.find((item) => item?.entry === definedMask);
    const hitArea = playing && context.allowHit && a.hitTest
      ? await componentHitArea(byId.get(a.hitTest), root, path, source, viewSize) : null;
    if (!current()) return null;
    const layer = create("g");
    if (offsetContent && overflow !== "scroll") layer.setAttribute("transform", `translate(${contentOrigin.join(" ")})`);
    let content = layer;
    const clips = ["hidden", "scroll"].includes(overflow);
    // Clipped or offset content has a separate container from the owner hit rectangle.
    const maskClipsOwner = !clips && !marginTop && !marginLeft;
    let rootHit;
    if (maskEntry) {
      const id = nextId();
      const stencilBounds = maskEntry.stencilBounds ?? visualBounds(maskEntry.entry.geometry);
      const margin = maskEntry.stencilBounds ? 1 : maskEntry.entry.node.tag === "graph" ? Math.max(0, numeric(maskEntry.entry.a.lineSize, 1)) : 0;
      const geometry = { x: stencilBounds.x - margin, y: stencilBounds.y - margin,
        width: stencilBounds.width + 2 * margin, height: stencilBounds.height + 2 * margin };
      const mask = create("mask", { id, "mask-type": "alpha", maskUnits: "objectBoundingBox", maskContentUnits: "userSpaceOnUse",
        x: 0, y: 0, width: 1, height: 1 });
      const filterId = nextId();
      const filter = create("filter", { id: filterId, filterUnits: "userSpaceOnUse", ...geometry });
      // Image masks use the texture alpha threshold. Text mesh writers supply opaque quads here.
      const coverage = create("feComponentTransfer", { in: "SourceAlpha", result: "coverage" });
      coverage.append(create("feFuncA", { type: "discrete", tableValues: "0" + " 1".repeat(999) }));
      filter.append(coverage);
      if (reverseMask) {
        filter.append(
          create("feFlood", { "flood-color": "#fff", result: "full" }),
          create("feComposite", { in: "full", in2: "coverage", operator: "out" })
        );
        // The inverse stencil paints outside its shape up to the stage boundary.
        reverseStencils.set(layer, () => {
          const [width, height] = metadata.size;
          const [top, right, bottom, left] = metadata.editorOverflow ?? [0, 0, 0, 0];
          const bounds = viewportBoundsIn(layer, art, { x: -left, y: -top, width: width + left + right, height: height + top + bottom });
          if (!bounds) return;
          for (const [name, value] of Object.entries(bounds)) if (filter.getAttribute(name) !== String(value)) filter.setAttribute(name, value);
        });
      }
      const stencil = create("g", { filter: "url(#" + filterId + ")" });
      if (!textWrapperMask) stencil.append(maskEntry.group);
      mask.append(stencil);
      defs.append(filter, mask);
      layer.setAttribute("mask", "url(#" + id + ")");
      stencilLayers.set(layer, reverseMask);
    } else if (definedMask && !reverseMask) {
      // A controller can detach the mask's paint while its native shape still takes part in hit testing.
      if (maskVisible) layer.setAttribute("opacity", "0");
      else layer.setAttribute("display", "none");
    } else if (a.mask && !definedMask) {
      issue("component-mask", t("Bileşen maskesi önizlenemedi: ", "Component mask cannot be previewed: ") + a.mask, root);
    }
    if (definedMask && (textMask || ["graph", "image"].includes(definedMask.node.tag))) {
      const { geometry } = definedMask;
      const outline = maskVisible ? hitOutline(definedMask) : "";
      const hit = maskHitClip(outline, geometry, viewSize, reverseMask);
      if (hit && !reverseMask && !textMask) layer.setAttribute("clip-path", hit);
      else if (hit && (playing || editorChrome)) {
        // A stencil can leave paint in areas where FairyGUI passes clicks through.
        const input = createInputPlane();
        input.setAttribute("clip-path", hit);
        content = create("g");
        input.append(content);
        layer.append(copyArtwork(content), input);
      }
      if (hit && maskClipsOwner) {
        componentHitClips.set(scene, { clip: hit });
        rootHit = { outline, geometry };
      }
    }
    const drawn = images.filter((item) => item && (item !== maskEntry || textWrapperMask && reverseMask));
    content.append(...drawn.map(({ group }) => group));
    if (editorChrome && !context.transient && !options.device && !options.size && !clips && !maskEntry) {
      const [width, height] = metadata.size;
      const insets = [0, 0, 0, 0];
      for (const { entry } of drawn) {
        if (entry.node.tag === "group") continue;
        const bounds = visualBounds(entry.geometry, contentFrame);
        insets[0] = Math.max(insets[0], -bounds.y);
        insets[1] = Math.max(insets[1], bounds.x + bounds.width - width);
        insets[2] = Math.max(insets[2], bounds.y + bounds.height - height);
        insets[3] = Math.max(insets[3], -bounds.x);
      }
      if (insets.some((amount) => amount > .01)) {
        metadata.editorOverflow = insets;
        art.setAttribute("data-editor-overflow", "");
      }
    }
    let viewportPaintClip;
    if (overflow === "scroll") {
      const { items, contentSize: [contentWidth, contentHeight] } = componentScrollGeometry(entries, unityPlay);
      const contentViewport = create("g");
      const scroll = await prepareScroll(a, viewSize, a.scroll ?? "vertical", root);
      await scrollPane(contentViewport, layer, context.scrollKey + ":component", scroll, context, {
        contentSize: [contentWidth + marginLeft + marginRight, contentHeight + marginTop + marginBottom],
        acceptsWheel: !playing || context.allowInteraction && !no(a.touchable), origin: contentOrigin,
        items: scroll.flags & 2 ? items : [],
      });
      scene.append(contentViewport);
    } else if (overflow === "hidden") {
      const contentViewport = create("g");
      contentViewport.append(layer);
      clipViewport(contentViewport, layer, viewSize, a, { origin: contentOrigin, artworkOnly: Boolean(hitArea) });
      if (hitArea) {
        // A native hit area takes precedence over this component's rectangular hit clip.
        viewportPaintClip = rectangularClips.get(contentViewport);
        contentViewport.removeAttribute("clip-path");
      }
      scene.append(contentViewport);
    } else scene.append(layer);
    const areaClip = hitArea && maskHitClip(hitArea.outline, hitArea.geometry, viewSize, false);
    if (hitArea) {
      const mask = componentHitClips.get(scene)?.clip;
      const clip = mask ? maskHitClip(hitArea.outline, hitArea.geometry, viewSize, false, mask) : areaClip;
      componentHitClips.set(scene, { clip, bounds: visualBounds(hitArea.geometry) });
    }
    if (context.allowHit && !no(a.opaque)) scene.prepend(opaqueHitRectangle(viewSize, scene, a));
    if (playing && range) {
      const gripEntry = images.find((item) => item?.entry && item.entry === context.rangeGrip && !no(item.entry.a.touchable));
      const grip = gripEntry !== maskEntry ? gripEntry?.group : undefined;
      if (grip) grip.setAttribute("data-fairy-slider-grip", "");
      const label = attrsOf(instanceOptions.instance).name || (range.type === "Slider" ? t("Sürgü", "Slider") : t("İlerleme çubuğu", "Progress bar"));
      previewRangeControl(scene, range, context, grip, barTravel, label, saved.instanceId);
    }
    if (!editorChrome && ownerColorMatrix) {
      applyColorMatrix(scene, ownerColorMatrix);
      rectangularPaintBoundaries.set(scene, viewSize);
      paintPadding.set(scene, null);
    }
    let result = scene;
    if (hitArea) {
      const plane = createInputPlane();
      plane.setAttribute("clip-path", areaClip);
      plane.setAttribute("data-fairy-hit-test", a.hitTest);
      plane.append(scene);
      const artwork = copyArtwork(scene);
      viewportPaintClip?.bindArtwork(artwork, plane);
      result = create("g");
      result.append(artwork, plane);
      componentHitClips.set(result, componentHitClips.get(scene));
    }
    if (instanceOptions.capture && viewSize.every(value => value > 0)) {
      blendCaptures.set(result, viewSize);
      straightBlendClip(result);
    }
    const buttonPage = playing && inspected.type === "Button" ? context.state.get("button") : undefined;
    if (!ownerMatrix) {
      if (buttonPage !== undefined) buttonArtworkPages.set(result, buttonPage);
      return result;
    }
    result.setAttribute("transform", ownerGeometry.transform);
    if (ownerMotion && no(ownerMotion.visible)) result.setAttribute("display", "none");
    const wrapper = create("g");
    wrapper.append(result);
    if (buttonPage !== undefined) buttonArtworkPages.set(wrapper, buttonPage);
    const projectedClip = (area, reverse, constraint) => area && maskHitClip(area.outline,
      { ...area.geometry, matrix: inOwnerFrame(ownerMatrix, area.geometry.matrix) }, viewSize, reverse, constraint);
    const mask = projectedClip(rootHit, reverseMask);
    if (hitArea) componentHitClips.set(wrapper, { clip: projectedClip(hitArea, false, mask), bounds: visualBounds(hitArea.geometry, ownerMatrix) });
    else if (mask) componentHitClips.set(wrapper, { clip: mask });
    return wrapper;
  }

  if (component?.root?.tag === "component") {
    const a = attrsOf(component.root);
    const editing = !playing && typeof onSelect === "function";
    const inspected = playing && !options.tooltipContent && !no(a.touchable) ? extensionProps(component.root) : null;
    const rootButton = inspected?.type === "Button";
    const rootCombo = inspected?.combo && inspected.values.dropdown;
    const rootComboKey = "root:combobox";
    const rootKey = "root:button";
    const saved = rootButton ? options.interactions?.get(rootKey) : undefined;
    const mode = inspected?.values.mode ?? "Common";
    const buttonInput = pageInputs.get("button");
    const manual = rootButton ? buttonPages(component.root).get(buttonInput?.type === "page" ? buttonInput.value : buttonInput) : undefined;
    const rootChecked = mode !== "Common" && (saved ?? (manual ? ["down", "selectedOver", "selectedDisabled"].includes(manual) : inspected?.checked));
    const idleState = rootButton ? (saved === undefined && manual) || (rootChecked ? "down" : "up") : undefined;
    const instanceOptions = rootButton ? { selected: rootChecked, buttonState: liveButtonState(component.root, rootKey, rootChecked, idleState, component.path) }
      : rootCombo ? { selected: options.interactions?.get(rootComboKey), buttonState: openCombo === rootComboKey ? "down" : undefined } : {};
    if (options.tooltipContent) Object.assign(instanceOptions, { props: { title: options.tooltipContent }, allowHit: false, allowInteraction: false });
    const scene = await drawComponent(component, rootCombo ? sourceSize : size, [], instanceOptions);
    if (!scene || !current()) return metadata;
    if (!linearScreen && (editing || playing) && flag(a.bgColorEnabled)) {
      const [width, height] = metadata.containerSize ?? size;
      art.append(create("rect", { width, height, fill: sceneColor(a.bgColor, "#ffffff"),
        "data-fairy-design-background": "", "pointer-events": "none", "aria-hidden": "true" }));
    }
    let designImage;
    if ((editing || playing && flag(a.designImageForTest)) && a.designImage) {
      const resource = index.url(a.designImage);
      if (resource?.kind === "image") {
        const href = hrefFor(resource, component.root);
        const [width, height] = href ? await imageSize(resource, component.root) : [0, 0];
        if (!current()) return metadata;
        if (width && height) {
          const x = Math.trunc(numeric(a.designImageOffsetX, 0));
          const y = Math.trunc(numeric(a.designImageOffsetY, 0));
          designImage = create("image", { href, x, y, width, height, opacity: clamp(numeric(a.designImageAlpha, 50), 0, 100) / 100,
            "data-fairy-design-image": "", "pointer-events": "none", "aria-hidden": "true" });
          applyColorMatrix(designImage, undefined, linear);
          if (editing && !options.device && !options.size) {
            const previous = metadata.editorOverflow ?? [0, 0, 0, 0];
            const bounds = [-y, x + width - size[0], y + height - size[1], -x];
            const overflow = bounds.map((value, index) => Math.max(value, previous[index]));
            if (overflow.some((value) => value > 0)) {
              metadata.editorOverflow = overflow;
              art.setAttribute("data-editor-overflow", "");
            }
          }
        }
      } else if (resource) issue("design-image", t("Tasarım referansı bir görsel olmalı.", "The design reference must be an image."), component.root);
    }
    const front = a.designImageLayer === "1";
    if (designImage && !front) art.append(designImage);
    if (scene && rootButton) {
      const group = create("g");
      previewButton(group, {
        key: rootKey, label: (rootChecked ? inspected.values.selectedTitle : undefined) || inspected.values.title || t("Düğme", "Button"),
        checked: mode === "Common" ? undefined : rootChecked, child: scene, contents: component, size, context: { lineage: [] },
        hitSize: metadata.containerSize ?? size,
        instanceOptions, idleState, values: inspected.values,
        action() {
          if (mode === "Common" || no(inspected.values.changeStateOnClick) || mode === "Radio" && rootChecked) return;
          options.onInteraction({ key: rootKey, value: mode === "Radio" || !rootChecked });
        }
      });
      art.append(group);
    } else if (scene && rootCombo) {
      const group = create("g");
      const { values, combo } = extensionProps(component.root, undefined, instanceOptions.selected);
      await previewComboBox(group, { key: rootComboKey, label: values.title || t("Açılır kutu", "Combo box"), child: scene,
        contents: component, size: metadata.containerSize ?? sourceSize, context: { lineage: [], budget }, instanceOptions, values, combo });
      if (!current()) return metadata;
      if (comboPopup && !options.device && !options.size) {
        const [popupWidth, popupHeight] = comboPopup.size;
        const above = comboPopup.direction === "up";
        if (above) group.setAttribute("transform", `translate(0 ${popupHeight + 1})`);
        metadata.size = [Math.max(size[0], popupWidth), size[1] + popupHeight + Number(above)];
        art.setAttribute("viewBox", "0 0 " + metadata.size.join(" "));
        art.setAttribute("width", metadata.size[0]);
        art.setAttribute("height", metadata.size[1]);
      }
      art.append(group);
    } else if (scene) art.append(scene);
    if (designImage && front) art.append(designImage);
  } else issue("component-root", t("Bu belgede FairyGUI bileşen kökü bulunamadı.", "No FairyGUI component root found in this document."), component?.root);
  let safeAreaGuide;
  function simpleHoverPath(group) {
    // Only the changing control and its ancestors can clip its replacement.
    // A hard ScrollPane clip stays in place, including its pixel-snapped input plane.
    if (group.querySelector("[mask], [clip-path]")) return false;
    for (let node = group; node !== art; node = node.parentNode) {
      if (node.hasAttribute("mask")) return false;
      if (!node.hasAttribute("clip-path")) continue;
      if (node.parentNode === art && node.dataset.fairyLiveFrame === "") continue;
      if (rectangularClips.get(node)?.paintPixels) continue;
      if (node.hasAttribute("data-fairy-viewport-input") && rectangularClips.get(node.parentNode)?.paintPixels) continue;
      return false;
    }
    return true;
  }

  function applyObservedButtons(root, rows, scroll) {
    if (!observation || !current() || !metadata.committed || root !== component.root || art.parentNode !== mount ||
        buttonPresses.size || blendInput || hasBlurCaptures || hasClipExemptArtwork || reverseStencils.size || comboPopup ||
        !Array.isArray(rows) || rows.length !== observedButtons.size) return;
    const next = new Map();
    const scalar = value => {
      if (typeof value === "string") return { state: value, shadeApplied: false };
      if (!value || typeof value !== "object" || Array.isArray(value) ||
          Object.keys(value).some(key => !["state", "shadeApplied"].includes(key)) ||
          typeof value.state !== "string" || value.shadeApplied !== undefined && typeof value.shadeApplied !== "boolean") return;
      return { state: value.state, shadeApplied: value.shadeApplied === true };
    };
    const changes = [];
    for (const row of rows) {
      if (!Array.isArray(row) || row.length !== 2 || typeof row[0] !== "string" || next.has(row[0])) return;
      const [key, value] = row;
      const before = scalar(observedButtons.get(key)), after = scalar(value);
      if (!before || !after) return;
      next.set(key, value);
      if (before.state === after.state && before.shadeApplied === after.shadeApplied) continue;
      const button = buttonTargets.get(key);
      if (!button || !art.contains(button.group) || !button.canObserveHover(after) || !simpleHoverPath(button.group)) return;
      changes.push([button, after]);
    }
    // Validate both parts before changing any button. Scroll also preflights every pane.
    if (scroll !== undefined && !applyObservedScroll(root, scroll)) return;
    observedButtons = next;
    for (const [button, value] of changes) button.observeHover(value);
    return metadata;
  }
  function applyObservedScroll(root, rows) {
    if (!observedScrollPanes?.size || !current() || !metadata.committed || root !== component.root || art.parentNode !== mount ||
        blendInput || hasBlurCaptures || hasClipExemptArtwork || reverseStencils.size || comboPopup) return;
    const next = new Map(rows);
    const changes = [];
    for (const key of new Set([...offsets.keys(), ...next.keys()])) {
      const before = offsets.get(key), after = next.get(key);
      if (before === after || before && after && before[0] === after[0] && before[1] === after[1]) continue;
      const pane = observedScrollPanes.get(key);
      if (!pane || !art.contains(pane.viewport)) return;
      changes.push([pane, after]);
    }
    for (const [pane, offset] of changes) pane.apply(offset);
    offsets.clear();
    for (const [key, offset] of next) offsets.set(key, offset);
    return metadata;
  }

  const refreshSafeAreaGuide = (show) => {
    if (show && safeAreaOutline && !safeAreaGuide) {
      const [x, y, width, height] = safeAreaOutline;
      safeAreaGuide = create("rect", {
        x: x * size[0], y: y * size[1], width: width * size[0], height: height * size[1],
        fill: "none", stroke: "#ffd36c", "stroke-width": 2, "stroke-dasharray": "6 4", "vector-effect": "non-scaling-stroke", "pointer-events": "none",
        "data-fairy-preview-chrome": "", "data-fairy-safe-area-guide": ""
      });
      const container = art.querySelector?.(":scope > [data-fairy-live-frame]") ?? art;
      if (comboPopup?.element.parentNode === container) container.insertBefore(safeAreaGuide, comboPopup.element);
      else container.append(safeAreaGuide);
    }
    if (safeAreaGuide) safeAreaGuide.style.display = show ? "" : "none";
  };
  previewSafeAreaGuides.set(art, refreshSafeAreaGuide);
  refreshSafeAreaGuide(options.showSafeArea);
  if (comboPopup) {
    art.prepend(create("rect", { width: metadata.size[0], height: metadata.size[1], fill: "transparent", "pointer-events": "all",
      role: "button", "aria-hidden": "true", "data-fairy-play-key": previewPopupDismissKey, "data-fairy-preview-chrome": "" }));
    art.append(comboPopup.element);
  }
  if (current()) {
    const active = doc.activeElement;
    const focused = playing && mount.contains(active) ? active.getAttribute("data-fairy-play-key") : null;
    const restoreInput = focused && !resetInputs.has(focused);
    const inputStart = samePlay && restoreInput ? inputEditStarts.get(active) : undefined;
    const selection = restoreInput && typeof active.selectionStart === "number"
      ? { range: [active.selectionStart, active.selectionEnd, active.selectionDirection],
          left: active.scrollLeft, top: active.scrollTop } : null;
    const playingMovies = [];
    for (const { paint, tick } of movieDraws) {
      paint();
      if (tick) playingMovies.push(tick);
    }
    for (const [layer, refresh] of reverseStencils) if (art.contains(layer)) refresh();
    if (hasBlurCaptures) {
      await refreshBlurCaptures();
      if (!current()) return metadata;
    }
    refreshBlendArtwork();
    options.prepareArtwork?.(art, metadata);
    initialClipObservers.get(mount.firstElementChild)?.();
    mount.replaceChildren(art);
    commitPreviewTooltips(mount, tooltipTargets && { art, targets: tooltipTargets, owner: playOwner, session: options.playSession,
      changed: options.onObservationChange,
      async build(text, holder) {
        const template = await readComponent(tooltipTemplate, component.root);
        if (!template) return;
        await renderPreview({ mount: holder, component: template, loadComponent, catalog, assetUrl,
          options: { branch, colorSpace: options.colorSpace, animateMovies: false, tooltipContent: text, onInteraction() {} } });
        return holder.firstElementChild;
      },
    });
    const sliderDrag = previewSliderDrags.get(mount);
    if (sliderDrag) {
      const target = focusTargets.get(sliderDrag.key);
      sliderDrag.rebind(art.contains(target) ? previewSliderControl(target) : undefined);
    }
    rememberTextMeshes(art);
    const textState = { owner: playOwner, playing, session: options.playSession, meshes: textMeshes };
    previewTextMeshes.set(mount, textState);
    if (textView !== mount) previewTextMeshes.set(textView, textState);
    scrollPlayback?.commit(nextScrollPanes, nextScrollBars);
    if (art.isConnected) {
      const view = doc.defaultView;
      let lastClipPixels;
      function readClipPixels(writes) {
        if (!art.isConnected) return;
        const matrix = art.getScreenCTM();
        if (!matrix) return;
        const ratio = view.devicePixelRatio || 1;
        // Scrolling by whole physical pixels leaves static thumbnail clips unchanged.
        if (options.staticThumbnail && sameClipPixels(lastClipPixels, matrix, ratio)) return;
        lastClipPixels = { matrix, ratio };
        for (const target of viewportClips.keys()) rectangularClips.get(target)?.paintPixels?.(matrix, ratio, writes);
      }
      function enablePixelRefresh() {
        if (clipPixelRefresh.has(art)) return;
        art.setAttribute("data-fairy-pixel-clips", "");
        if (options.staticThumbnail) thumbnailClipsByArt.set(art, (width, height) => {
          const screen = lastClipPixels;
          if (!screen) return;
          const box = art.viewBox.baseVal;
          const scale = Math.min(width / box.width, height / box.height);
          const bitmap = { a: scale, b: 0, c: 0, d: scale,
            e: (width - box.width * scale) / 2 - box.x * scale,
            f: (height - box.height * scale) / 2 - box.y * scale };
          const clips = [...viewportClips.keys()].map((target) => rectangularClips.get(target)).filter((layout) => layout?.paintPixels);
          // Round to the output bitmap's pixels independently of the card's location.
          try {
            for (const layout of clips) layout.paintPixels(bitmap, 1);
            return art.cloneNode(true);
          } finally {
            for (const layout of clips) layout.paintPixels(screen.matrix, screen.ratio);
          }
        });
        clipPixelRefresh.set(art, () => {
          if (!initialClipObservers.has(art)) queueClipPixelRefresh(view, readClipPixels);
        });
        if (!clipPixelDocuments.has(doc)) {
          clipPixelDocuments.add(doc);
          doc.addEventListener?.("scroll", (event) => refreshPreviewClips(event.target), { capture: true, passive: true });
          view.addEventListener?.("resize", () => refreshPreviewClips(doc), { passive: true });
        }
      }
      // Measuring every clip first avoids recalculating SVG layout for each viewport.
      const clipWrites = [];
      let fromScreen;
      for (const [target, refreshClip] of viewportClips) {
        if (!art.contains(target)) viewportClips.delete(target);
        else if (rectangularClips.get(target)?.paintPixels && view.requestAnimationFrame) {
          enablePixelRefresh();
        } else {
          fromScreen ??= art.getScreenCTM()?.inverse();
          if (fromScreen) refreshClip(fromScreen, true, clipWrites);
        }
      }
      for (const write of clipWrites) write();
      const refreshPixels = clipPixelRefresh.get(art);
      if (refreshPixels && view.ResizeObserver && options.prepareArtwork && !options.staticThumbnail) {
        // Read the fitted SVG after the browser lays it out, before its first paint.
        const observer = new view.ResizeObserver(() => {
          if (!initialClipObservers.has(art)) return;
          stop();
          const writes = [];
          readClipPixels(writes);
          for (const write of writes) write();
        });
        const stop = () => {
          observer.disconnect();
          initialClipObservers.delete(art);
        };
        initialClipObservers.set(art, stop);
        observer.observe(art);
      } else refreshPixels?.();
      const clipObserver = new view.MutationObserver((records) => {
        const changed = [];
        const structures = [];
        function attachClips(node) {
          const layout = rectangularClips.get(node);
          if (layout?.refresh) viewportClips.set(node, layout.refresh);
          if (layout?.paintPixels) enablePixelRefresh();
          for (const child of node.children) attachClips(child);
        }
        for (const record of records) {
          if (defs.contains(record.target) || blendArtwork?.contains(record.target)) continue;
          if (blendPlacements.has(record.target)) placeBlendArtwork(record.target);
          if (record.attributeName === "style") {
            if (record.target === art) refreshPreviewClips(art);
            continue;
          }
          if (record.type === "attributes") {
            if (record.attributeName === "transform") changed.push(record.target);
          }
          else {
            if (rectangularClips.get(record.target)?.movesArtwork(record)) continue;
            structures.push(record);
            for (const node of record.addedNodes) {
              if (node.nodeType !== 1 || !art.contains(node)) continue;
              changed.push(node);
              attachClips(node);
            }
          }
        }
        let stage;
        const writes = [];
        for (const [target, refreshClip] of viewportClips) {
          if (!art.contains(target)) viewportClips.delete(target);
          else {
            const layout = rectangularClips.get(target);
            if (hasClipExemptArtwork && structures.some(layout.branchStructureChanged)) layout.syncBranches();
            if (changed.some((parent) => parent.contains(target))) {
              stage ??= art.getScreenCTM()?.inverse();
              if (stage) refreshClip(stage, false, writes);
            } else if (hasClipExemptArtwork && changed.some(layout.branchTransformChanged)) layout.placeBranches();
          }
        }
        for (const write of writes) write();
        for (const [layer, refresh] of reverseStencils) {
          if (!art.contains(layer)) reverseStencils.delete(layer);
          else if (changed.some((parent) => parent.contains(layer))) refresh();
        }
        for (const [node, refresh] of inputCaptureClips) {
          if (changed.some((parent) => parent.contains(node))) refresh();
        }
        if (changed.length || structures.length) {
          lastClipPixels = undefined;
          scheduleBlurRefresh();
        }
        const affectsBlend = node => node.nodeType === 1 &&
          (node.hasAttribute("data-fairy-blend") || node.querySelector?.("[data-fairy-blend]"));
        if (hasBlendArtwork && structures.some(({ target, addedNodes, removedNodes }) =>
          !target.hasAttribute("data-fairy-input-capture-ink") && (blendInput ? blendInput.contains(target) : art.contains(target)) &&
          (blendPlacements.has(target) || [...addedNodes, ...removedNodes].some(affectsBlend)))) refreshBlendArtwork();
      });
      clipObserver.observe(art, { subtree: true, childList: true, attributeFilter: [
        "transform", "style", "clip-path", "mask", "filter", "opacity", "display", "visibility", "data-fairy-group-dim",
      ] });
    }
    if (nextEdit && mount.isConnected) {
      const scopes = new Map([...priorEditScopes ?? []].filter(([scope, value]) => !releasedLoaderScope(scope) &&
        (value.positions || value.responsive || value.groupLook || value.loaderSizes?.size || value.loaderLayout)));
      for (const [scope, saved] of nextEditObservation) scopes.set(scope, saved);
      editorControllers.set(controllerView, { owner: editorOwner, state: nextEdit, scopes });
    }
    if (nextEditObservation) {
      // Async asset loading can change the order in which nested components finish.
      const scopes = [...nextEditObservation].sort(([left], [right]) => left.localeCompare(right));
      previewEditorObservation.set(mount, scopes);
    } else previewEditorObservation.delete(mount);
    if (comboPopup) attachComboPopup();
    else if (openCombo) options.onInteraction({ key: comboPopupKey, value: null, refresh: false });
    for (const [key, { after }] of inputEditCheckpoints) {
      const target = focusTargets.get(key);
      if (resetInputs.has(key) || target?.value !== after || !target.hasAttribute("data-fairy-shared-input") || !art.contains(target)) {
        inputEditCheckpoints.delete(key);
      }
    }
    for (const key of resetInputs) options.onInteraction({ key, value: null, refresh: false });
    media.clocks = nextMovieClocks;
    if (playing) {
      for (const [scope, motion] of previousMotion ?? []) {
        if (!nextMotion.has(scope) && !releasedLoaderScope(scope)) {
          nextMotion.set(scope, { ...detachTransitions(motion, playTime), path: motion.path, samples: [] });
        }
      }
      // A GearDisplay change can detach an instance while its GearSize clock keeps running.
      for (const [key, gear] of previousGears ?? []) {
        if (nextGears.has(key)) continue;
        const [scope, path] = JSON.parse(key);
        if (!visibleControllers.has(scope) && nextControllers.get(scope)?.path === path) nextGears.set(key, gear);
      }
      const staged = orderStageSounds(stageSounds);
      const previousStage = samePlay ? previousPlay.stageSounds : undefined;
      previewControllers.set(mount, { owner: playOwner, session: options.playSession, states: nextControllers, visibleControllers, stageSounds: staged,
        transitions: nextMotion, advancePositions, applyObservedPositions, applyObservedScroll, applyObservedButtons, gears: nextGears, visibleGears, assignedCombos, inputAssignments, inputEditCheckpoints,
        buttonHover, hoverTargets, hoverControls, buttonControls,
        buttonPresses, buttonTargets, appliedButtonShades, treeClick });
      playStageChanges(previousStage, staged);
      for (const button of buttonTargets.values()) {
        if (button.group.hasAttribute("data-fairy-button-shade-applied")) appliedButtonShades.set(button.key, button.path);
        button.update(false);
      }
      if (hoverTargets.size) observeButtonHover(mount);
      if (buttonHover.size) doc.defaultView?.requestAnimationFrame?.(() => {
        const point = buttonHover.values().next().value;
        if (current() && art.isConnected && point) updateButtonHover(mount, doc.elementFromPoint(...point), point, false);
      });
      for (const { sound, volume, root } of pendingSounds.sort((a, b) => a.at - b.at)) playSound(sound, volume, root);
      if (focused) {
        const target = focusTargets.get(focused);
        const edited = selection && options.interactions?.get(focused);
        if (target && typeof edited === "string" && target.value !== edited) target.value = edited;
        target?.focus?.({ preventScroll: true });
        if (selection && target?.setSelectionRange) {
          if (inputStart !== undefined) inputEditStarts.set(target, inputStart);
          target.setSelectionRange(...selection.range);
          target.scrollLeft = selection.left;
          target.scrollTop = selection.top;
        }
      }
    }
    metadata.committed = true;
    const window = doc.defaultView;
    if (playingMovies.length && window?.requestAnimationFrame && !window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) {
      const tick = () => {
        if (!responding() || !art.isConnected) return;
        const time = movieNow();
        for (let index = playingMovies.length - 1; index >= 0; index -= 1) {
          if (playingMovies[index](time) === false) playingMovies.splice(index, 1);
        }
        if (playingMovies.length) window.requestAnimationFrame(tick);
      };
      window.requestAnimationFrame(tick);
    }
  }
  return metadata;
}

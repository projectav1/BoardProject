import { createJtaPlayback, readJtaResponse } from "./fairy-jta.mjs";
import { advanceTransitions, attachTransitionCues, detachTransitions, nestedFrames, reverseTransitionTimeline } from "./fairy-playback.mjs";
import { readTransition, sampleEasing, sampleTransition } from "./fairy-transition.mjs";
import { t } from "./fairy-i18n.mjs";
import { alignScrollPage, createScrollPlayback, listItemScrollPosition, scrollMotionOptions, snapScrollItems } from "./fairy-scroll.mjs";
import { fairyTextLayout, fairyTextLines, textGutter } from "./fairy-text.mjs";
import { isTreeList, treeRows } from "./fairy-tree.mjs";

const svgNamespace = "http://www.w3.org/2000/svg";
const renderRequests = new WeakMap();
const loadedFonts = new WeakMap();
const previewScroll = new WeakMap();
const previewControllers = new WeakMap();
const inputEditStarts = new WeakMap();
const editorControllers = new WeakMap();
const previewEditorObservation = new WeakMap();
const observedHover = new WeakSet();
const previewSliderDrags = new WeakMap();
const previewMedia = new WeakMap();
const transitionDefinitions = new WeakMap();
const resourceIndexes = new WeakMap();
let renderSerial = 0;

const tags = new Set(["image", "loader", "component", "text", "richtext", "inputtext", "graph", "group", "list", "tree", "movieclip", "jta", "loader3d", "loader3D"]);
const imageTypes = new Set(["png", "jpg", "jpeg", "webp", "gif", "bmp", "svg", "ico", "avif"]);
const imageFlips = new Map([
  ["hz", 1], ["horizontal", 1], ["1", 1], ["vt", 2], ["vertical", 2], ["2", 2], ["both", 3], ["3", 3]
]);
const imageFillMethods = new Map([
  ["hz", "hz"], ["horizontal", "hz"], ["1", "hz"], ["vt", "vt"], ["vertical", "vt"], ["2", "vt"],
  ["radial90", "radial90"], ["3", "radial90"], ["radial180", "radial180"], ["4", "radial180"],
  ["radial360", "radial360"], ["5", "radial360"]
]);
// The radial centers are relative to the image. Angles are clockwise quarter-turns in screen coordinates.
const radialFills = {
  radial90: {
    turns: 1, origins: ["topleft", "topright", "bottomleft", "bottomright"],
    centers: [[0, 0, 0], [1, 0, 1], [0, 1, 3], [1, 1, 2]]
  },
  radial180: {
    turns: 2, origins: ["top", "bottom", "left", "right"],
    centers: [[.5, 0, 0], [.5, 1, 2], [0, .5, 3], [1, .5, 1]]
  },
  radial360: {
    turns: 4, origins: ["top", "bottom", "left", "right"],
    centers: [[.5, .5, 3], [.5, .5, 1], [.5, .5, 2], [.5, .5, 0]]
  }
};
// Unity's tiled-slice mask uses these display cells in row order.
const tiledSliceBits = [0, 1, 0, 4, 16, 8, 0, 2, 0];
const textTags = new Set(["text", "richtext", "inputtext"]);
const inputText = (node, attrs) => node.tag === "inputtext" || node.tag === "text" && flag(attrs.input);
export const controllerKey = (scope, name) => scope + ":controller:" + name;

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
    hoverTargets.get(previous)?.update(trigger);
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
  const { state, inputs, nested } = cached.state;
  return {
    owner: cached.owner,
    state: [...state],
    inputs: [...inputs].map(([name, value]) => [name, value, value === pages.get(name)]),
    nested: [...nested].map(([id, overrides]) => [id, [...overrides]]),
  };
}

export function readEditorControllerView(saved, pages) {
  const view = {};
  if (typeof saved?.owner !== "string") return view;
  try {
    const state = new Map(saved.state);
    // Unchanged editor inputs keep their identity so restoring a view does not replay their actions.
    const inputs = new Map(saved.inputs.map(([name, value, usesPage]) => [name, usesPage ? pages.get(name) : value]));
    const nested = new Map(saved.nested.map(([id, overrides]) => [id, new Map(overrides)]));
    editorControllers.set(view, { owner: saved.owner, state: { state, inputs, nested } });
  } catch {}
  return view;
}

export function previewObservation(mount) {
  const runtime = previewControllers.get(mount);
  const controllers = runtime?.states ?? previewEditorObservation.get(mount);
  return {
    scroll: [...previewScroll.get(mount)?.offsets ?? []],
    controllers: [...controllers ?? []].map(([scope, { state }]) => [scope, [...state]]),
    buttons: [...mount.querySelectorAll("[data-fairy-play-key][data-fairy-button-state]")]
      .map(({ dataset }) => [dataset.fairyPlayKey, dataset.fairyButtonState]),
    frames: runtime ? [...runtime.transitions].map(([scope, { samples }]) => [scope, samples.map((frame) => ({
      name: frame.transition.name, time: frame.time, active: frame.active, cycle: frame.cycle, began: frame.began,
    }))]) : [],
    gears: [...runtime?.visibleGears ?? []],
  };
}
const outlineTypes = new Map([
  ["Button", "Button"], ["GList", "List"], ["GTree", "Tree"], ["Group", "Group"], ["Label", "Label"], ["Component", "Component"],
  ["Loader", t("Yükleyici", "Loader")],
  ["ComboBox", "ComboBox"], ["Slider", "Slider"], ["ProgressBar", "ProgressBar"], ["ScrollBar", "ScrollBar"]
]);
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
const imageFillMethod = (value) => imageFillMethods.get(imageOption(value));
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

function colorChannels(value) {
  const hex = typeof value === "string" ? value.trim().replace(/^#/, "") : "";
  if (!/^(?:[\da-f]{6}|[\da-f]{8})$/i.test(hex)) return null;
  const rgb = hex.slice(-6).match(/../g).map((pair) => parseInt(pair, 16));
  return [...rgb, hex.length === 8 ? parseInt(hex.slice(0, 2), 16) / 255 : 1];
}

function paint(value, fallback) {
  if (value === "none") return "none";
  const rgba = colorChannels(value);
  return rgba ? "rgba(" + rgba.join(",") + ")" : fallback;
}

const rgbLuminance = [.299, .587, .114];
const keepAlpha = [0, 0, 0, 1, 0];

function fairyColorMatrix(a) {
  const filter = imageOption(a.filter);
  const source = a.colorFilter ?? (filter === "color" || filter === "1" ? a.filterData : undefined);
  const parts = Array.isArray(source) ? source : csv(source);
  if (parts.length !== 4) return null;
  const [brightness, contrast, saturation, hue] = parts.map((part) => numeric(part));
  if (brightness === 0 && contrast === 0 && saturation === 0 && hue === 0) return null;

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

function tintMatrix(color, gray) {
  const [red, green, blue, alpha] = colorChannels(color) ?? [255, 255, 255, 1];
  if (!gray && red === 255 && green === 255 && blue === 255 && alpha === 1) return null;
  const [r, g, b] = [red / 255, green / 255, blue / 255];
  const luminance = [rgbLuminance[0] * r, rgbLuminance[1] * g, rgbLuminance[2] * b, 0, 0];
  const rgb = gray ? [...luminance, ...luminance, ...luminance] : [r, 0, 0, 0, 0, 0, g, 0, 0, 0, 0, 0, b, 0, 0];
  return [...rgb, 0, 0, 0, alpha, 0];
}

function fileExtension(resource) {
  return (resource?.extension || resource?.path?.split(".").at(-1) || "").replace(/^\./, "").toLowerCase();
}

function radialFillPoints(method, origin, amount, clockwise, width, height) {
  const { turns, origins, centers } = radialFills[method];
  const index = /^[0-3]$/.test(origin) ? Number(origin) : Math.max(0, origins.indexOf(origin));
  const [x, y, quarter] = centers[index];
  const cx = x * width;
  const cy = y * height;
  const turn = Math.PI / 2;
  const full = Math.PI * 2;
  const start = (quarter + (!clockwise && turns < 4 ? turns : 0)) * turn;
  const direction = clockwise ? 1 : -1;
  const sweep = turns * turn * amount;
  const epsilon = 1e-10;

  function edge(angle) {
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    const tx = Math.abs(dx) < epsilon ? Infinity : ((dx > 0 ? width : 0) - cx) / dx;
    const ty = Math.abs(dy) < epsilon ? Infinity : ((dy > 0 ? height : 0) - cy) / dy;
    const distance = Math.min(tx, ty);
    return [clamp(cx + distance * dx, 0, width), clamp(cy + distance * dy, 0, height)];
  }

  const crossedCorners = [[0, 0], [width, 0], [width, height], [0, height]]
    .filter(([px, py]) => px !== cx || py !== cy)
    .map((point) => {
      const angle = Math.atan2(point[1] - cy, point[0] - cx);
      return { point, offset: ((angle - start) * direction + full * 2) % full };
    })
    .filter(({ offset }) => offset > epsilon && offset < sweep - epsilon)
    .sort((left, right) => left.offset - right.offset)
    .map(({ point }) => point);
  return [[cx, cy], edge(start), ...crossedCorners, edge(start + direction * sweep)];
}

function sliceAxis(sourceSize, targetSize, gridStart, gridEnd, flipped) {
  const first = clamp(gridStart, 0, sourceSize);
  const last = clamp(gridEnd, first, sourceSize);
  const leading = flipped ? sourceSize - last : first;
  const trailing = flipped ? first : sourceSize - last;
  const total = leading + trailing;
  const compressed = total > targetSize;
  const split = compressed ? leading * targetSize / total : leading;
  return {
    source: [0, leading, sourceSize - trailing, sourceSize],
    target: [0, split, compressed ? split : targetSize - trailing, targetSize]
  };
}

function indexResources(catalog, branch) {
  const previous = catalog && resourceIndexes.get(catalog);
  if (previous && previous.branch === branch && previous.resources === catalog.resources) return previous.index;
  const byPath = new Map();
  const byUrl = new Map();
  const byPackageName = new Map();
  const normalBranch = (value) => value === "main" ? "" : value || "";
  const branchKey = normalBranch(branch);
  const addUrl = (key, resource) => {
    const layer = normalBranch(resource.branch);
    if (layer && layer !== branchKey) return;
    const previous = byUrl.get(key);
    if (!previous || layer === branchKey && layer !== normalBranch(previous.branch)) byUrl.set(key, resource);
  };
  for (const resource of catalog?.resources ?? []) {
    if (!resource.path) continue;
    byPath.set(resource.path, resource);
    byPackageName.set(resource.packageName, resource.packageId);
    addUrl(resource.packageId + resource.id, resource);
    addUrl(resource.packageName + "/" + resource.name, resource);
    addUrl(resource.packageName + "/" + resource.name?.replace(/\.[^.]+$/, ""), resource);
  }
  const packageId = (path) => byPath.get(path)?.packageId ?? byPackageName.get(path?.split("/")[1]);
  const index = {
    byPath,
    url(value) {
      return typeof value === "string" && value.startsWith("ui://") ? byUrl.get(value.slice(5)) : undefined;
    },
    source(attrs, path) {
      const id = attrs.pkg || packageId(path);
      const direct = attrs.src && byUrl.get(id + attrs.src);
      if (direct || !attrs.fileName) return direct;
      const packageName = [...byPackageName].find(([, pkg]) => pkg === id)?.[0] ?? path.split("/")[1];
      return byPath.get("assets/" + packageName + "/" + attrs.fileName.replace(/^\//, ""));
    }
  };
  if (catalog) resourceIndexes.set(catalog, { branch, resources: catalog.resources, index });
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

export function previewViewport(source, adaptation = {}, profiles = [], options = {}) {
  const supplied = options.device;
  const key = deviceKey(typeof supplied === "string" ? supplied : supplied?.name);
  const fullScreen = fullScreenDevices.get(key);
  const preset = (key && Array.isArray(adaptation.devices) ? adaptation.devices.find((item) => deviceKey(item.name) === key) : undefined) ?? fullScreen;
  const profile = Array.isArray(supplied?.orientations) ? supplied : fullScreen ? undefined : findDeviceProfile(profiles, key);
  const customDimensions = [numeric(supplied?.resolutionX), numeric(supplied?.resolutionY)].every((axis) => axis > 0);
  const device = customDimensions ? supplied : profile ?? preset;
  const dimensions = [numeric(device?.resolutionX), numeric(device?.resolutionY)];
  const validDevice = dimensions.every((axis) => axis > 0);
  const requestedSize = Array.isArray(options.size) && numbers(options.size, source).map((axis) => Math.max(1, axis));
  const requested = options.orientation ?? supplied?.orientation ?? device?.orientation;
  const orientationName = typeof requested === "string" ? requested.toLowerCase().replace(/\s/g, "") : "";
  const candidate = Object.hasOwn(orientationNames, orientationName) ? orientationNames[orientationName] : numeric(requested);
  const inferred = preset ? [preset.resolutionX, preset.resolutionY] : customDimensions && !profile ? dimensions : requestedSize || source;
  const explicit = orientationIds.includes(candidate);
  const preferred = explicit ? candidate : inferred[0] > inferred[1] ? 3 : 1;
  const landscape = preferred >= 3;
  const profileOrientation = (explicit ? profile?.orientations?.find((item) => item.orientation === preferred) : undefined) ??
    profile?.orientations?.find((item) => orientationIds.includes(item.orientation) && (item.orientation >= 3) === landscape);
  const orientation = profileOrientation?.orientation ?? preferred;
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
  return { size, physicalSize, orientation, scale, safeArea, safeAreaPixels };
}

function controllerPage(pages, selector) {
  if (selector?.type === "page") selector = selector.value;
  if (selector?.type === "index") return selector.value === -1 && pages.length
    ? null : pages[selector.value]?.id;
  if (selector?.type === "name") return (pages.find((page) => page.name === selector.value) ?? pages[0])?.id;
  return pages.find((page) => page.id === selector)?.id;
}

function controllerState(component, inputs, branch, previous, previousInputs, parentOverrides, variables, steps = [], previousNested) {
  const defaults = new Map();
  const state = new Map();
  const nested = new Map([...(previousNested ?? [])].map(([id, overrides]) => [id, new Map(overrides)]));
  const actions = [];
  const commands = new Map();
  const choices = new Map();
  for (const node of nodesOf(component, "controller")) {
    const attrs = attrsOf(node);
    if (!attrs.name) continue;
    const entries = [...pairMap(attrs.pages)].map(([id, name]) => ({ id, name }));
    const authored = attrs.selected === undefined || attrs.selected === "" ? undefined : Number(attrs.selected);
    const variable = attrs.homePageType === "variable" && attrs.homePage && Object.hasOwn(variables, attrs.homePage) ? variables[attrs.homePage] : undefined;
    const homeName = attrs.homePageType === "branch" ? branch : variable == null ? undefined : String(variable);
    const home = (attrs.homePageType === "specific" ? controllerPage(entries, attrs.homePage)
      : homeName && entries.find((page) => page.name === homeName)?.id) || entries[0]?.id;
    const initial = authored === -1 ? null : entries[authored]?.id ?? home;
    const prior = previous?.get(attrs.name);
    choices.set(attrs.name, entries);
    defaults.set(attrs.name, { initial, home });
    commands.set(attrs.name, nodesOf(node, "action"));
    const restored = prior === null ? null : controllerPage(entries, prior);
    state.set(attrs.name, restored !== undefined ? restored : initial);
  }
  const changing = new Set();
  function run(name, before) {
    changing.add(name);
    const current = state.get(name);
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
        if (!nested.has(command.objectId)) nested.set(command.objectId, new Map());
        nested.get(command.objectId).set(command.controller, selector);
        continue;
      }
      select(command.controller, selector);
    }
    changing.delete(name);
  }
  function select(name, selector) {
    if (!choices.has(name) || changing.has(name)) return;
    const before = state.get(name);
    const id = controllerPage(choices.get(name), selector);
    if (id === undefined || id === before) return;
    state.set(name, id);
    run(name, before);
  }
  for (const name of choices.keys()) {
    if (!previous?.has(name)) run(name, undefined);
  }
  const ordered = [...choices.keys()].filter((name) => inputs.get(name)?.type !== "page");
  ordered.push(...[...inputs].filter(([name, input]) => choices.has(name) && input?.type === "page").map(([name]) => name));
  const stepped = new Set(steps.map(([name]) => name));
  for (const name of ordered) {
    if (stepped.has(name)) continue;
    const input = inputs.get(name);
    const changed = inputs.has(name) && (!previous?.has(name) || !previousInputs?.has(name) || input !== previousInputs.get(name));
    if (changed && input?.type === "page") select(name, input);
    else if (parentOverrides?.has(name)) select(name, parentOverrides.get(name));
    else if (changed) select(name, input);
  }
  for (const [name, input] of steps) select(name, input);
  const descriptions = [...choices].map(([name, entries]) => ({
    name, pages: entries, selected: state.get(name) ?? "", source: defaults.get(name).initial,
    home: defaults.get(name).home,
  }));
  return { state, descriptions, nested, choices, inputs, actions };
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

function gearAppearance(node, controllers, attributes, motion) {
  const effective = { ...attributes };
  let shown = true;
  let primaryController;
  let secondary = null;
  let displayLocks;
  for (const { tag, attrs } of node.children ?? []) {
    if (!tag.startsWith("gear") || !controllers.has(attrs?.controller)) continue;
    const page = controllers.get(attrs.controller);
    const pages = csv(attrs.pages);
    const index = pages.indexOf(page);
    if (tag === "gearDisplay") {
      shown = !pages.length || index >= 0;
      primaryController = attrs.controller;
      continue;
    }
    if (tag === "gearDisplay2") {
      secondary = { shown: !pages.length || index >= 0, or: numeric(attrs.condition) !== 0 || attrs.condition === "or" };
      continue;
    }
    const isString = tag === "gearText" || tag === "gearIcon";
    const pageValue = index >= 0 ? attrs.values?.split("|")[index] : undefined;
    const valid = (value) => value !== undefined && (isString || value !== "-" && value !== "");
    const value = valid(pageValue) ? pageValue : attrs.default;
    if (tag === "gearXY" && flag(attrs.positionsInPercent)) effective.positionPercent = true;
    const tween = motion && tweenableGears.has(tag) && flag(attrs.tween);
    const parts = csv(value);
    if (!valid(value)) {
      if (!tween) continue;
    } else if (tag === "gearXY") {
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
      if (parts[0]) effective[node.tag === "graph" ? "fillColor" : "color"] = parts[0];
      if (colorChannels(parts[1])?.[3] > 0) effective.strokeColor = parts[1];
    } else if (tag === "gearAni" || tag === "gearAnimation") {
      effective.frame = parts[0];
      effective.playing = parts[1] === "p";
      if (parts.length > 2) effective.animationName = parts[2];
      if (parts.length > 3) effective.skinName = parts[3];
    } else if (tag === "gearIcon") effective.url = value;
    else if (tag === "gearText") effective.text = value;
    else if (tag === "gearFontSize") effective.fontSize = value;
    if (tween) {
      const channels = gearTweenChannels(tag, effective, motion);
      const { sample, displayLock } = motion.sample(tag, attrs, page, channels);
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

function limitedSize(size, restrictSize) {
  if (!restrictSize) return size;
  const limits = numbers(restrictSize, [0, 0, 0, 0]);
  return size.map((value, axis) => {
    const min = Math.max(0, limits[axis * 2]);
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

function relationPair(box, oldTarget, newTarget, expression, originalSize) {
  const proportional = expression.endsWith("%");
  const [first, second = first] = expression.toLowerCase().replace(/%/g, "").split("-");
  const dimension = first === "width" && second === "width" ? 2 : first === "height" && second === "height" ? 3 : 0;
  if (dimension) {
    const previous = oldTarget[dimension];
    const current = newTarget[dimension];
    if (proportional && previous === 0) {
      if (oldTarget[2] !== newTarget[2] || oldTarget[3] !== newTarget[3]) box[dimension] = Math.max(0, current);
    } else {
      box[dimension] = Math.max(0, proportional ? box[dimension] * current / previous : box[dimension] + current - previous);
    }
    return true;
  }
  const extension = first.endsWith("ext");
  const side = first.replace(/ext$/, "");
  const own = Object.hasOwn(axes, side) ? axes[side] : null;
  const target = Object.hasOwn(axes, second) ? axes[second] : null;
  if (!own || !target || own[0] !== target[0]) return false;
  const [axis, factor] = own;
  const extent = axis + 2;
  const oldPosition = oldTarget[axis] + oldTarget[extent] * target[1];
  const newPosition = newTarget[axis] + newTarget[extent] * target[1];
  // Keep earlier position changes while accounting for any change in the owner's extent.
  const reference = box[axis] + (originalSize?.[axis] ?? box[extent]) * factor;
  const ownerPosition = box[axis] + box[extent] * factor;
  let delta = reference - ownerPosition + newPosition - oldPosition;
  if (proportional && oldTarget[extent]) {
    const distance = reference - oldPosition;
    delta += distance * (newTarget[extent] / oldTarget[extent] - 1);
  }
  if (extension) {
    if (factor === 0) {
      const step = Math.min(box[extent], delta);
      box[axis] += step;
      box[extent] -= step;
    } else box[extent] = Math.max(0, box[extent] + delta);
  } else box[axis] += delta;
  return true;
}

function resolveRelations(entries, original, size, issue, afterResize, finishEntry) {
  const byId = new Map(entries.filter((entry) => entry.raw.id).map((entry) => [entry.raw.id, entry]));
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
    const oldSize = box.slice(2);
    for (const relation of nodesOf(entry.node, "relation")) {
      const attrs = attrsOf(relation);
      const target = attrs.target ? byId.get(attrs.target) : null;
      if (attrs.target && !target) {
        issue("relation-target", t("İlişki hedefi bulunamadı: ", "Relation target not found: ") + attrs.target, entry.node);
        continue;
      }
      const from = target?.relationSource ?? target?.source ?? base;
      const to = target ? resolve(target) : parent;
      const rules = csv(attrs.sidePair);
      const sizing = /^(?:width|height)(?:-|%?$)/i;
      const ordered = [...rules.filter((rule) => sizing.test(rule)), ...rules.filter((rule) => !sizing.test(rule))];
      for (const rule of ordered) {
        const [x, y, width, height] = box;
        if (!relationPair(box, from, to, rule)) issue("relation-rule", t("Önizlenemeyen ilişki: ", "Unsupported relation: ") + rule, entry.node);
        if (entry.a.restrictSize && (box[2] !== width || box[3] !== height)) {
          const [w, h] = limitedSize(box.slice(2), entry.a.restrictSize);
          if (box[0] !== x && w !== box[2]) box[0] += box[2] - w;
          if (box[1] !== y && h !== box[3]) box[1] += box[3] - h;
          box[2] = w;
          box[3] = h;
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
    if (entry.a.positionPercent) {
      const [px, py] = flag(entry.a.anchor) ? numbers(entry.a.pivot, [0, 0]) : [0, 0];
      const xy = numbers(entry.a.xy, [0, 0]);
      const ratios = numbers(entry.a.positionRatio, xy.map((position, axis) => position / (original[axis] || 1)));
      box[0] = ratios[0] * size[0] - px * box[2];
      box[1] = ratios[1] * size[1] - py * box[3];
    }
    finishEntry?.(entry);
    if (box[2] !== oldSize[0] || box[3] !== oldSize[1]) afterResize?.(entry);
    visiting.delete(entry);
    done.add(entry);
    return box;
  }
  entries.forEach(resolve);
  return byId;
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
    for (const relation of nodesOf(byId.get(id), "relation")) {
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

function sizeFromContainerRelations(component, entries, sourceSize, viewSize, issue, reflow, fixedSize = [], finishEntry, constructionSizes) {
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
            ? [...entry.source.slice(0, 2), ...construction.priorGearSize] : entry.source;
          if (!relationPair(box, from, entry.box, pair, before)) unsupported(relation, pair);
        }
      }
    }
    box[axis + 2] = Math.max(1, limitedSize(box.slice(2), limits)[axis]);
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

function styledRuns(text, ubb, html, inlineImages = false) {
  const tokens = /\\([\[\\])|\[img(?:=[^\]]*)?\]([\s\S]*?)\[\/img\]|\[(\/?)(b|i|u|s|color|size|url|font|align|br)(?:\s*=\s*([^\]\r\n]*))?\s*\]|<(\/?)(b|strong|i|em|u|s|font|a|br|img)(?=[\s/>])((?:"[^"]*"|'[^']*'|[^"'<>])*)>/gi;
  const runs = [];
  const active = [{ tag: "", style: {} }];
  const addImage = (src, width, height) => {
    if (inlineImages) runs.push({ text: "", style: active.at(-1).style, image: { src, width, height } });
  };
  const emit = (value) => {
    if (!value) return;
    if (html) {
      const entities = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0" };
      value = value.replace(/&(#x[\da-f]{1,6}|#\d{1,7}|amp|lt|gt|quot|apos|nbsp);/gi, (entity, code) => {
        const name = code.toLowerCase();
        if (Object.hasOwn(entities, name)) return entities[name];
        const point = name.startsWith("#x") ? parseInt(name.slice(2), 16) : Number(name.slice(1));
        return point > 0 && point <= 0x10ffff && (point < 0xd800 || point > 0xdfff) ? String.fromCodePoint(point) : entity;
      });
    }
    const style = active.at(-1).style;
    const last = runs.at(-1);
    if (!last?.image && last?.style === style) last.text += value;
    else runs.push({ text: value, style });
  };
  let cursor = 0;
  for (const token of text.matchAll(tokens)) {
    emit(text.slice(cursor, token.index));
    cursor = token.index + token[0].length;
    const [, escape, ubbImage, ubbClose, ubbTag, ubbValue, htmlClose, htmlTag, htmlAttrs] = token;
    if (ubb && escape) {
      emit(escape);
      continue;
    }
    if (ubbImage !== undefined) {
      if (ubb) addImage(ubbImage.trim());
      else emit(token[0]);
      continue;
    }
    if (ubbTag && !ubb || htmlTag && !html || escape) {
      emit(token[0]);
      continue;
    }
    const raw = (ubbTag ?? htmlTag).toLowerCase();
    const tag = raw === "strong" ? "b" : raw === "em" ? "i" : raw === "a" ? "url" : raw;
    if (tag === "br") {
      emit("\n");
      continue;
    }
    if (tag === "img") {
      if (!htmlClose) {
        const image = {};
        for (const field of htmlAttrs.matchAll(/\s(src|width|height)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
          image[field[1].toLowerCase()] = field[2] ?? field[3] ?? field[4];
        }
        addImage(image.src, image.width, image.height);
      }
      continue;
    }
    if (ubbClose || htmlClose) {
      const i = active.findLastIndex((frame) => frame.tag === tag);
      if (i > 0) active.length = i;
      continue;
    }
    const style = { ...active.at(-1).style };
    if (tag === "b") style.bold = true;
    if (tag === "i") style.italic = true;
    if (tag === "u") style.underline = true;
    if (tag === "s") style.strike = true;
    if (tag === "color" && colorChannels(ubbValue)) style.color = ubbValue;
    if (tag === "size" && numeric(ubbValue) > 0) style.size = clamp(numeric(ubbValue), 1, 512);
    if (tag === "font" && ubbTag && ubbValue) style.font = ubbValue.trim().replace(/^("|')(.*)\1$/, "$2");
    if (tag === "font" && htmlTag) {
      for (const attribute of htmlAttrs.matchAll(/\s(color|size|face)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s/>]+))/gi)) {
        const name = attribute[1].toLowerCase();
        const value = attribute[2] ?? attribute[3] ?? attribute[4];
        if (name === "color" && colorChannels(value)) style.color = value;
        if (name === "size" && numeric(value) > 0) style.size = clamp(numeric(value), 1, 512);
        if (name === "face" && value) style.font = value;
      }
    }
    active.push({ tag, style });
  }
  emit(text.slice(cursor));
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

function graphicShape(create, a, width, height) {
  if (!a.type || a.type === "empty") return null;
  const attrs = {
    fill: paint(a.fillColor, "rgba(255,255,255,1)"),
    stroke: paint(a.lineColor, "rgba(0,0,0,1)"),
    "stroke-width": Math.max(0, numeric(a.lineSize, 1))
  };
  if (["ellipse", "eclipse"].includes(a.type)) {
    const [cx, cy] = [width / 2, height / 2];
    if (!(cx > 0 && cy > 0)) return null;
    const ellipse = { cx, cy, rx: cx, ry: cy };
    const line = Math.min(attrs["stroke-width"], cx, cy);
    if (!line) return create("ellipse", { ...attrs, ...ellipse });
    const [innerX, innerY] = [cx - line, cy - line];
    // shortcut: A border that exceeds a radius fills the ellipse. Use the native mesh for overlapping triangles.
    if (!innerX || !innerY) return create("ellipse", { ...ellipse, fill: attrs.stroke });

    // FairyGUI meshes put the border inside the ellipse and do not paint the fill beneath it.
    const outline = (rx, ry) => `M${cx + rx} ${cy}A${rx} ${ry} 0 1 1 ${cx - rx} ${cy}` +
      `A${rx} ${ry} 0 1 1 ${cx + rx} ${cy}Z`;
    const shape = create("g");
    shape.append(
      create("ellipse", { ...ellipse, rx: innerX, ry: innerY, fill: attrs.fill }),
      create("path", { d: outline(cx, cy) + outline(innerX, innerY), fill: attrs.stroke, "fill-rule": "evenodd" })
    );
    return shape;
  }
  if (a.type === "polygon") {
    const points = csv(a.points).map((value) => numeric(value));
    return points.length >= 6 ? create("polygon", { ...attrs, points: points.join(" ") }) : null;
  }
  return create("rect", { ...attrs, width, height, rx: Math.max(0, numeric(csv(a.corner)[0])) });
}

function comboBoxSelection(definition, instance, values, selection, parentController, parentChoices) {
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
  } else if (values.title == null) values.title = rows[index]?.title;
  return { rows, index, controller, pages, controllerPage, assigned };
}

function roundToEven(value) {
  const nearest = Math.round(value);
  return value === nearest - .5 && nearest % 2 ? nearest - 1 : nearest;
}

function rangeControl(type, values, instance, selection) {
  const declared = nodeOf(instance, type);
  const min = numeric(attrsOf(declared).min);
  const max = declared ? numeric(attrsOf(declared).max) : 100;
  const authored = declared ? numeric(attrsOf(declared).value) : 50;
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

function extensionProps(root, instance, selected, parentController, props, parentChoices) {
  const type = attrsOf(root).extention ?? attrsOf(root).extension;
  const definition = nodeOf(root, type);
  const actual = nodeOf(instance, type);
  const item = instance?.tag === "item" ? attrsOf(instance) : {};
  const values = { ...attrsOf(definition), ...item, ...attrsOf(actual) };
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value !== undefined) values[key] = value;
  }
  const checked = type === "Button" && values.mode !== undefined && values.mode !== "Common" &&
    (selected ?? (values.controller && values.page != null
    ? parentController?.get(values.controller) === values.page
    : flag(values.checked ?? values.selected)));
  const combo = type === "ComboBox" ? comboBoxSelection(definition, actual, values, selected, parentController, parentChoices) : undefined;
  const content = new Map();
  if (["Button", "Label", "ComboBox"].includes(type)) {
    const title = checked ? values.selectedTitle ?? values.title : values.title;
    const icon = checked ? values.selectedIcon ?? values.icon : values.icon;
    if (title != null || values.titleColor || values.titleStrokeColor || values.titleFontSize != null || values.prompt != null) {
      content.set("title", { text: title, color: values.titleColor, strokeColor: values.titleStrokeColor,
        fontSize: values.titleFontSize, prompt: values.prompt });
    }
    if (icon != null) content.set("icon", { icon });
  }
  return { type, values, checked, content, combo };
}

function buttonPages(root) {
  const controller = nodesOf(root, "controller").find((node) => attrsOf(node).name === "button");
  return pairMap(attrsOf(controller).pages);
}

function listPositions(items, a, width, height, pageIndex) {
  const [top, bottom, left, right] = numbers(a.margin, [0, 0, 0, 0]);
  const innerW = Math.max(0, width - left - right);
  const innerH = Math.max(0, height - top - bottom);
  const colGap = numeric(a.colGap ?? a.columnGap);
  const lineGap = numeric(a.lineGap);
  const mode = a.layout ?? "column";
  const count = Math.max(0, Math.trunc(numeric(a.lineItemCount)));
  const rows = Math.max(0, Math.trunc(numeric(a.lineItemCount2)));
  const layout = [];
  let lineLength = 0;
  let cross = 0;
  let run = 0;
  let row = 0;
  let block = 0;
  let page = 0;
  const vertical = mode === "flow_vt" || mode === "column";
  const flow = ["flow_hz", "flow_vt", "pagination"].includes(mode);
  const scrollPages = mode === "pagination" && a.overflow === "scroll";
  const limit = vertical ? innerH : innerW;
  const autoSize = a.autoItemSize ?? a.autoResizeItem;
  const fitAxis = flag(autoSize) && flow && count > 0 ? (vertical ? 1 : 0) : -1;
  const gap = vertical ? lineGap : colGap;
  const fixedWidth = !no(autoSize) && mode === "column" ? innerW : undefined;
  const fixedHeight = !no(autoSize) && mode === "row" ? innerH : flag(autoSize) && mode === "pagination" && rows
    ? Math.max(0, Math.floor((innerH - (rows - 1) * lineGap) / rows)) : undefined;
  const roundedAdvance = fitAxis < 0 && mode !== "flow_vt";
  let spaceLeft = 0;
  let weightLeft = 0;
  for (const [index, item] of items.entries()) {
    const fixedSize = [fixedWidth, fixedHeight];
    if (fitAxis >= 0) {
      const first = index - index % count;
      const end = Math.min(first + count, items.length);
      if (index === first) {
        spaceLeft = limit - (end - first - 1) * gap;
        weightLeft = items.slice(first, end).reduce((sum, row) => sum + Math.max(0, row.size[fitAxis]), 0);
      }
      const weight = Math.max(0, item.size[fitAxis]);
      const share = weightLeft > 0 ? weight / weightLeft : 1 / (end - index);
      fixedSize[fitAxis] = Math.max(0, roundToEven(share * spaceLeft));
      weightLeft -= weight;
    }
    // The list assigns its fitted axes after the item's own controller relations.
    const requested = fixedSize.some((extent) => extent !== undefined)
      ? limitedSize(item.size.map((extent, axis) => fixedSize[axis] ?? extent), item.restrictSize) : item.size;
    const fitted = item.measure?.(item.size, fixedSize) ?? requested;
    if (fitAxis >= 0) spaceLeft -= fitted[fitAxis];
    const [w, h] = fitted;
    const advance = vertical ? h : w;
    if (flow && run && (count ? run >= count : lineLength + advance > limit)) {
      lineLength = 0;
      cross += (mode === "pagination" && fitAxis < 0 ? block : Math.ceil(block)) + (vertical ? colGap : lineGap);
      run = 0;
      row++;
      block = 0;
    }
    if (mode === "pagination" && row && (rows ? row >= rows : cross + h > innerH) && run === 0) {
      row = 0;
      cross = 0;
      page++;
    }
    const x = left + (vertical ? cross : lineLength) + (scrollPages ? page * innerW : 0);
    const y = top + (vertical ? lineLength : cross);
    if (mode !== "pagination" || scrollPages || page === pageIndex) layout.push({ ...item, x, y, width: w, height: h, page });
    run++;
    lineLength += (roundedAdvance ? Math.ceil(advance) : advance) + gap;
    block = Math.max(block, vertical ? w : h);
  }
  // FairyGUI's fitted flow advances after the final line as well as between lines.
  const fittedFlow = fitAxis >= 0 && mode !== "pagination";
  const flowExtent = layout.length ? Math.max(0, cross + Math.ceil(block) + (vertical ? colGap : lineGap)) : 0;
  const usedWidth = fitAxis === 0 || mode === "pagination" ? innerW : fittedFlow ? flowExtent
    : Math.ceil(Math.max(0, ...layout.map((item) => item.x + item.width - left)));
  const usedHeight = fitAxis === 1 || mode === "pagination" && page > 0 ? innerH : fittedFlow ? flowExtent
    : Math.ceil(Math.max(0, ...layout.map((item) => item.y + item.height - top)));
  const spareWidth = Math.max(0, innerW - usedWidth);
  const spareHeight = Math.max(0, innerH - usedHeight);
  const dx = a.align === "right" ? spareWidth : a.align === "center" ? Math.trunc(spareWidth / 2) : 0;
  const dy = a.vAlign === "bottom" ? spareHeight : a.vAlign === "middle" ? Math.trunc(spareHeight / 2) : 0;
  for (const item of layout) {
    item.x += dx;
    item.y += dy;
  }
  if (a.renderOrder === "descent") layout.reverse();
  if (a.renderOrder === "arch") {
    const apex = clamp(Math.trunc(numeric(a.apex)), 0, Math.max(0, layout.length - 1));
    layout.splice(apex, layout.length, ...layout.slice(apex + 1).reverse(), ...layout.slice(apex, apex + 1));
  }
  const contentSize = fittedFlow ? [usedWidth + left + right, usedHeight + top + bottom] : [
    mode === "pagination" ? (layout.length ? 1 + Math.max(...layout.map((item) => item.page)) : 0) * innerW + left + right
      : Math.max(0, ...layout.map((item) => item.x + item.width + right)),
    Math.max(0, ...layout.map((item) => item.y + item.height + bottom)),
  ];
  return { items: layout, contentSize };
}

export async function renderPreview({ mount, component, loadComponent, catalog, assetUrl, selection, onSelect, onOpen, measureFrom, options = {} }) {
  const doc = mount.ownerDocument;
  const token = Symbol();
  renderRequests.set(mount, token);
  const current = () => renderRequests.get(mount) === token;
  const playing = typeof options.onInteraction === "function";
  const observation = options.observation;
  const observedControllers = new Map(observation?.controllers);
  const observedButtons = new Map(observation?.buttons);
  const observedFrames = new Map(observation?.frames);
  const observedGears = new Map(observation?.gears);
  const pageInputs = options.pages instanceof Map ? options.pages : new Map(Object.entries(options.pages ?? {}));
  const scrollOwner = JSON.stringify([catalog?.workspaceId ?? catalog?.id, component?.path, options.branch]);
  const previousScroll = previewScroll.get(mount);
  const playOwner = JSON.stringify([scrollOwner, component?.revision]);
  const scroll = previousScroll?.owner === scrollOwner ? previousScroll : { owner: scrollOwner, offsets: new Map() };
  if (observation) scroll.offsets = new Map(observation.scroll);
  if (!playing || scroll !== previousScroll || scroll.revision !== playOwner || scroll.session !== options.playSession) {
    previousScroll?.playback?.dispose();
    scroll.playback = playing ? createScrollPlayback(mount) : null;
    scroll.revision = playOwner;
    scroll.session = options.playSession;
  }
  previewScroll.set(mount, scroll);
  const { offsets, playback: scrollPlayback } = scroll;
  const nextScrollPanes = new Map();
  const controllerView = !playing && options.controllerView;
  const editorOwner = controllerView && JSON.stringify([playOwner, nodesOf(component?.root, "controller")]);
  const lastEdit = controllerView && editorControllers.get(controllerView);
  const previousEdit = lastEdit && lastEdit.owner === editorOwner ? lastEdit.state : undefined;
  const nextEditObservation = controllerView ? new Map() : undefined;
  let nextEdit;
  const sliderDrag = previewSliderDrags.get(mount);
  if (sliderDrag && (!playing || sliderDrag.owner !== playOwner || sliderDrag.session !== options.playSession)) sliderDrag.cancel();
  const previousPlay = previewControllers.get(mount);
  const samePlay = playing && previousPlay?.owner === playOwner && previousPlay.session === options.playSession;
  const previousControllers = samePlay ? previousPlay.states : undefined;
  const previousMotion = samePlay ? previousPlay.transitions : undefined;
  const previousGears = samePlay ? previousPlay.gears : undefined;
  const previouslyAssignedCombos = samePlay ? previousPlay.assignedCombos : undefined;
  const buttonHover = (samePlay && previousPlay.buttonHover) || new Map();
  const buttonPresses = (samePlay && previousPlay.buttonPresses) || new Map();
  if (!samePlay) for (const press of previousPlay?.buttonPresses?.values() ?? []) press.cancel();
  const buttonTargets = new Map();
  const treeClick = (samePlay && previousPlay.treeClick) || {};
  const hoverTargets = new Map();
  const hoverControls = new WeakMap();
  if (!playing) previewControllers.delete(mount);
  const nextControllers = new Map();
  const nextMotion = new Map();
  const nextGears = new Map();
  const visibleGears = new Map();
  const assignedCombos = new Set();
  const pendingSounds = [];
  const compiledTransitions = new WeakMap();
  const playNow = () => (doc.defaultView?.performance?.now() ?? Date.now()) / 1000;
  const playTime = Number.isFinite(options.playTime) ? options.playTime : playNow();
  const motionEvents = new Map();
  for (const event of options.motionEvents ?? []) {
    if (!motionEvents.has(event.scope)) motionEvents.set(event.scope, []);
    motionEvents.get(event.scope).push(event);
  }
  const focusTargets = new Map();
  const comboPopupKey = "root:combo-popup";
  const openCombo = playing ? options.interactions?.get(comboPopupKey) : undefined;
  let comboPopup;
  let serial = 0;
  const prefix = "fairy-" + ++renderSerial + "-";
  const nextId = () => prefix + ++serial;
  const create = (tag, attrs = {}) => {
    const node = doc.createElementNS(svgNamespace, tag);
    for (const [name, value] of Object.entries(attrs)) {
      if (value != null) node.setAttribute(name, value);
    }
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
    media = { owner: playOwner, images: new Map(), movies: new Map(), textures: new WeakMap(), clocks: new Map() };
    previewMedia.set(mount, media);
  }
  const { images: imageCache, movies: movieCache, textures: movieTextures } = media;
  const nextMovieClocks = new Map();
  const movieDraws = [];
  const movieNow = () => doc.defaultView?.performance?.now() ?? Date.now();
  const urlCache = new Map();
  const fontCache = loadedFonts.get(doc) ?? new Map();
  loadedFonts.set(doc, fontCache);
  const textContext = doc.createElement("canvas").getContext("2d");
  const glyphWidths = new Map();
  const defs = create("defs");
  const componentHitClips = new WeakMap();
  const paintPadding = new WeakMap();
  const rectangularClips = new WeakMap();
  const cfg = catalog?.settings ?? {};
  const sourceSize = numbers(attrsOf(component?.root).size, [800, 600]).map((n) => Math.max(1, n));
  const viewport = previewViewport(sourceSize, cfg.Adaptation ?? cfg["Adaptation.json"] ?? {},
    catalog?.deviceProfiles ?? [], options);
  const { size, safeArea } = viewport;
  const safeAreaActive = Boolean(safeArea?.some((axis, index) => Math.abs(axis - (index < 2 ? 0 : 1)) > 1e-6));
  const common = cfg.Common ?? cfg["Common.json"] ?? {};
  const metadata = { sourceSize, size, physicalSize: viewport.physicalSize, orientation: viewport.orientation,
    safeAreaPixels: viewport.safeAreaPixels, safeAreaActive, controllers: [], actions: [], transitions: [], elements: [], diagnostics,
    activeTransitions: [], animating: false, committed: false };
  const budget = { entries: 4500 };
  const colorFilters = new Map();
  const viewportFades = [];
  const art = create("svg", {
    class: "fairy-preview-svg",
    viewBox: "0 0 " + size.join(" "),
    width: size[0],
    height: size[1],
    role: "group",
    "pointer-events": playing ? "none" : undefined,
    "aria-label": t("FairyGUI önizlemesi", "FairyGUI preview")
  });
  const responding = () => current() || art.parentNode === mount;

  function playComponentOptions(root, instanceOptions, top = false) {
    if (!playing) return top && previousEdit ? {
      ...instanceOptions, previousPages: previousEdit.state, previousInputs: previousEdit.inputs, previousNested: previousEdit.nested,
    } : instanceOptions;
    const scope = instanceOptions.scrollKey ?? "root";
    const livePages = new Map();
    if (scope !== "root") {
      for (const controller of nodesOf(root, "controller")) {
        const name = attrsOf(controller).name;
        const value = options.interactions?.get(controllerKey(scope, name));
        if (typeof value === "string" || value?.type === "page") livePages.set(name, value);
      }
    }
    const previous = previousControllers?.get(scope);
    return { ...instanceOptions, livePages, previousPages: previous?.state, previousInputs: previous?.inputs, previousNested: previous?.nested };
  }

  function changePage(context, controller, page, edit = {}, previous = context.state.get(controller)) {
    if (page !== undefined && previous !== page &&
        context.choices.get(controller)?.some((choice) => choice.id === page)) {
      if (controller === "expanded" && context.treeRow?.setExpanded) {
        if (edit.key !== undefined) options.onInteraction({ ...edit, refresh: false });
        context.treeRow.setExpanded(page === context.choices.get(controller)[1]?.id);
        return;
      }
      // A controller action may have changed the page since the last explicit click.
      context.inputs.delete(controller);
      if (context.scrollKey === "root") options.onInteraction({ ...edit, controller, page });
      else if (edit.key === undefined) options.onInteraction({ key: controllerKey(context.scrollKey, controller), value: page });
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

  async function imageSize(resource, node) {
    const href = hrefFor(resource, node);
    if (!href) return [0, 0];
    if (!imageCache.has(href)) {
      const image = doc.createElement("img");
      image.src = href;
      imageCache.set(href, image.decode().then(() => [image.naturalWidth, image.naturalHeight]));
    }
    const pending = imageCache.get(href);
    try { return await pending; }
    catch {
      if (imageCache.get(href) === pending) imageCache.delete(href);
      issue("image-read", t("Görsel okunamadı: ", "Could not read image: ") + resource.path, node);
      return [0, 0];
    }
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

  async function fontFor(value, node) {
    const family = value || common.font || "Arial";
    const resource = index.url(family);
    if (!resource) {
      if (family.startsWith("ui://")) issue("font-reference", t("Yazı tipi bulunamadı: ", "Font not found: ") + family, node);
      return !family.startsWith("ui://") && /^[\p{L}\p{N}\s_-]{1,80}$/u.test(family) ? JSON.stringify(family) + ", Arial, sans-serif" : "Arial, sans-serif";
    }
    const href = hrefFor(resource, node);
    if (!href || !["ttf", "otf", "woff", "woff2"].includes(fileExtension(resource))) {
      issue("font-format", t("Önizlenemeyen yazı tipi: ", "Font format cannot be previewed: ") + resource.name, node);
      return "Arial, sans-serif";
    }
    if (!fontCache.has(href)) {
      const fontFamily = nextId() + "-font";
      const pending = Promise.resolve().then(async () => {
        const face = new doc.defaultView.FontFace(fontFamily, "url(" + JSON.stringify(href) + ")");
        await face.load();
        doc.fonts.add(face);
        return fontFamily + ", Arial, sans-serif";
      }).catch(() => {
        fontCache.delete(href);
        return null;
      });
      fontCache.set(href, pending);
    }
    const resolved = await fontCache.get(href);
    if (resolved) return resolved;
    issue("font-read", t("Yazı tipi yüklenemedi: ", "Could not load font: ") + resource.name, node);
    return "Arial, sans-serif";
  }

  function clip(target, width, height, x = 0, y = 0) {
    const id = nextId();
    const path = create("clipPath", { id });
    path.append(create("rect", { x, y, width, height }));
    defs.append(path);
    target.setAttribute("clip-path", "url(#" + id + ")");
  }

  function setComponentHitClip(target, component) {
    const reference = componentHitClips.get(component);
    if (reference) target.setAttribute("clip-path", reference);
    else if (target.getAttribute("clip-path")) target.removeAttribute("clip-path");
  }

  function hitRectangle(width, height, component, attrs = {}) {
    const rect = create("rect", { width, height, fill: "transparent", "pointer-events": "all", ...attrs });
    setComponentHitClip(rect, component);
    return rect;
  }

  function maskOutline({ node, a, geometry: { width, height } }) {
    if (!(width > 0 && height > 0)) return "";
    if (node.tag !== "graph") return `M0 0H${width}V${height}H0Z`;
    if (!a.type || a.type === "empty") return "";
    if (a.type === "ellipse" || a.type === "eclipse") {
      const rx = width / 2, ry = height / 2;
      return `M${width} ${ry}A${rx} ${ry} 0 1 1 0 ${ry}A${rx} ${ry} 0 1 1 ${width} ${ry}Z`;
    }
    if (a.type !== "polygon") return `M0 0H${width}V${height}H0Z`;
    const values = csv(a.points).map((value) => numeric(value));
    let points = [];
    for (let index = 0; index + 1 < values.length; index += 2) points.push(values.slice(index, index + 2));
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

  function maskHitClip(outline, geometry, [width, height], reverse) {
    const id = nextId();
    const clipPath = create("clipPath", { id, clipPathUnits: "userSpaceOnUse" });
    const reference = "url(#" + id + ")";
    const [a, b, c, d, x, y] = geometry.matrix;
    const determinant = a * d - b * c;
    if (!outline || !Number.isFinite(determinant) || Math.abs(determinant) < 1e-12) {
      if (reverse) return null;
      defs.append(clipPath);
      return { reference };
    }
    const toLocal = (px, py) => [(d * (px - x) - c * (py - y)) / determinant,
      (a * (py - y) - b * (px - x)) / determinant];
    let path = outline;
    if (reverse) {
      const frame = [[0, 0], [width, 0], [width, height], [0, height]].map(([px, py]) => toLocal(px, py));
      const xs = frame.map(([px]) => px), ys = frame.map(([, py]) => py);
      // Enclose the full hole before subtraction, including masks that cross a viewport edge.
      const left = Math.min(0, ...xs), top = Math.min(0, ...ys);
      const right = Math.max(geometry.width, ...xs), bottom = Math.max(geometry.height, ...ys);
      path = `M${left} ${top}H${right}V${bottom}H${left}Z${outline}`;
    }
    const shape = create("path", { d: path, transform: svgMatrix(geometry.matrix), "clip-rule": "evenodd", "fill-rule": "evenodd" });
    clipPath.append(shape);
    defs.append(clipPath);
    return { reference, shape, toLocal };
  }

  function applyMaskHitClip(layer, hit, preservesPaint) {
    if (!hit) return;
    if (preservesPaint || !hit.shape) {
      layer.setAttribute("clip-path", hit.reference);
      return;
    }
    // shortcut: Preserve a reversed bitmap or hollow graph's paint and suppress masked child actions.
    // A capture listener cannot send the blocked pointer event to underlying elements.
    const check = (event) => {
      if (!Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) return;
      if (event.type === "click" && event.detail === 0) return;
      const matrix = layer.getScreenCTM()?.inverse();
      if (!matrix || typeof hit.shape.isPointInFill !== "function") return;
      const { x, y } = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix);
      if (hit.shape.isPointInFill(new DOMPoint(...hit.toLocal(x, y)))) return;
      if (event.cancelable) event.preventDefault();
      event.stopPropagation();
    };
    for (const event of ["pointerdown", "click", "dblclick", "wheel", "contextmenu"]) {
      layer.addEventListener(event, check, { capture: true, passive: false });
    }
  }

  function clipViewport(target, content, [width, height], attrs, { scrolling = false, insetX = 0, origin = [0, 0] } = {}) {
    const flags = scrolling ? Number(attrs.scrollBarFlags) | 0 : 0;
    if (flags & 512) return;
    const [top, bottom, left, right] = flags & 2048 ? [0, 0, 0, 0] : numbers(attrs.margin, [0, 0, 0, 0]);
    const bounds = { x: left + insetX, y: top, width: Math.max(0, width - left - right), height: Math.max(0, height - top - bottom) };
    rectangularClips.set(target, bounds);
    clip(target, bounds.width, bounds.height, bounds.x, top);

    const softness = numbers(attrs.clipSoftness, [0, 0]);
    if (!bounds.width || !bounds.height || !softness.some((amount) => amount > 0)) return;
    const id = nextId();
    const shade = create("g", { id });
    shade.style.isolation = "isolate";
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
    defs.append(shade);

    let position = [0, 0];
    let limit = [0, 0];
    let scale = [1, 1];
    let fadeBounds = bounds;
    const paints = new Map();
    const allowLeading = !no(common.allowSoftnessOnTopOrLeftSide);
    function update(next = position, maximum = limit) {
      position = next;
      limit = maximum;
      const fadeEdges = [];
      for (const fade of gradients) {
        const { axis, pixels, stops } = fade;
        const extent = axis === 0 ? fadeBounds.width : fadeBounds.height;
        if (extent <= 0) continue;
        const leading = !scrolling || allowLeading && position[axis] > 0;
        const trailing = !scrolling || position[axis] < limit[axis];
        const reach = pixels / (viewport.scale * scale[axis] * extent);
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
      // All masks share one moving gradient. Only artwork touching a fade needs a mask.
      shade.setAttribute("transform", `translate(${-shift[0]} ${-shift[1]})`);
      for (const [element, paint] of paints) {
        const active = fadeEdges.some(([axis, start, end]) => !paint.bounds ||
          paint.bounds[axis] + shift[axis] < end && paint.bounds[axis + 2] + shift[axis] > start);
        if (active === paint.active) continue;
        paint.active = active;
        if (active) {
          if (!paint.mask) {
            paint.mask = create("mask", { id: nextId(), x: "-50%", y: "-50%", width: "200%", height: "200%",
              "mask-type": "luminance", "color-interpolation": "sRGB" });
            paint.use = create("use", { href: "#" + id, transform: paint.transform });
            paint.mask.append(paint.use);
            defs.append(paint.mask);
          }
          element.setAttribute("mask", "url(#" + paint.mask.id + ")");
        } else element.removeAttribute("mask");
      }
    }

    function projectRect({ x, y, width, height }, matrix) {
      const { a, b, c, d, e, f } = matrix;
      return visualBounds({ width, height, matrix: [a, b, c, d, a * x + c * y + e, b * x + d * y + f] });
    }

    function refresh(fromScreen = art.getScreenCTM()?.inverse(), measurePaint = true) {
      const transform = target.getScreenCTM();
      const toContent = content.getScreenCTM()?.inverse();
      if (!transform || !fromScreen || !toContent) return;
      const toViewport = transform.inverse();
      if (!Number.isFinite(toViewport.a) || !Number.isFinite(toContent.a)) return;
      const local = fromScreen.multiply(transform);
      scale = [Math.hypot(local.a, local.b), Math.hypot(local.c, local.d)]
        .map((amount) => amount > 0 && Number.isFinite(amount) ? amount : 1);
      let [left, top, right, bottom] = [bounds.x, bounds.y, bounds.x + bounds.width, bounds.y + bounds.height];
      const ancestors = [];
      for (let parent = target.parentElement; parent && parent !== art && !paintPadding.has(parent); parent = parent.parentElement) {
        ancestors.push(parent);
        const outer = rectangularClips.get(parent);
        if (!outer) continue;
        const screen = parent.getScreenCTM();
        if (!screen) continue;
        const relative = toViewport.multiply(screen);
        // shortcut: Rotated rectangular clips retain their SVG geometry, refine their intersection when testing tilted viewports.
        if (Math.abs(relative.b) > 1e-6 || Math.abs(relative.c) > 1e-6) continue;
        const projected = projectRect(outer, relative);
        left = Math.max(left, projected.x);
        top = Math.max(top, projected.y);
        right = Math.min(right, projected.x + projected.width);
        bottom = Math.min(bottom, projected.y + projected.height);
        for (const ancestor of ancestors.splice(0)) observer.observe(ancestor, { attributeFilter: ["transform"] });
      }
      const nextBounds = { x: left, y: top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
      if (Object.keys(nextBounds).some((key) => nextBounds[key] !== fadeBounds[key])) {
        fadeBounds = nextBounds;
        for (const { axis, gradient, rectangle } of gradients) {
          for (const [key, value] of Object.entries(fadeBounds)) rectangle.setAttribute(key, value);
          gradient.setAttribute("x1", left);
          gradient.setAttribute("y1", top);
          gradient.setAttribute("x2", left + (axis === 0 ? fadeBounds.width : 0));
          gradient.setAttribute("y2", top + (axis === 1 ? fadeBounds.height : 0));
        }
      }
      if (!measurePaint) { update(); return; }
      const visited = new Set();
      function collect(element) {
        if (rectangularClips.has(element)) return;
        if (!paintPadding.has(element)) {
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
        paint.use?.setAttribute("transform", paint.transform);
        const padding = paintPadding.get(element);
        if (padding != null) {
          const { x, y, width, height } = element.getBBox();
          const p = padding + 2;
          const box = projectRect({ x: x - p, y: y - p, width: width + 2 * p, height: height + 2 * p }, matrix);
          paint.bounds = [box.x, box.y, box.x + box.width, box.y + box.height];
        }
        visited.add(element);
        paints.set(element, paint);
      }
      for (const child of content.children) collect(child);
      for (const [element, paint] of paints) if (!visited.has(element)) {
        if (paint.active) element.removeAttribute("mask");
        paint.mask?.remove();
        paints.delete(element);
      }
      update();
    }
    viewportFades.push(refresh);
    const observer = new doc.defaultView.MutationObserver((records) => {
      if (!target.isConnected || !records.some((change) => change.type === "childList" || change.target !== content || !scrolling)) return;
      const measurePaint = records.some((change) => change.type === "childList" || change.target !== content && content.contains(change.target));
      refresh(undefined, measurePaint);
    });
    observer.observe(content, { subtree: true, childList: true, attributeFilter: ["transform"] });
    if (art.isConnected) {
      const attach = new doc.defaultView.MutationObserver(() => {
        if (!art.isConnected || target.isConnected) attach.disconnect();
        if (target.isConnected) refresh();
      });
      attach.observe(mount, { subtree: true, childList: true });
    }
    return update;
  }

  async function prepareScroll(attrs, size, direction, node) {
    const flags = Number(attrs.scrollBarFlags) | 0;
    const defaults = common.scrollBars ?? {};
    const display = !attrs.scrollBar || attrs.scrollBar === "default" ? defaults.defaultDisplay : attrs.scrollBar;
    const [vertical, horizontal] = csv(attrs.scrollBarRes);
    const urls = [horizontal || defaults.horizontal, vertical || defaults.vertical];
    const bars = await Promise.all(urls.map(async (url, axis) => {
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
    const thickness = [bars[1]?.thickness ?? 0, bars[0]?.thickness ?? 0];
    const reserved = flags & 1024 ? [0, 0] : thickness;
    const layoutSize = size.map((extent, axis) => Math.max(0, extent - reserved[axis]));
    return { attrs, size, direction, flags, display, bars, thickness, reserved, layoutSize };
  }

  async function drawScrollBar(bar, box, axis, state, pane, context) {
    const placement = create("g", { transform: "translate(" + box.slice(0, 2).join(" ") + ")",
      "data-fairy-scrollbar": axis === 0 ? "horizontal" : "vertical" });
    const key = pane.key + ":bar:" + axis;
    const parts = new Map();
    const scene = await drawComponent(bar.contents, box.slice(2), context.lineage, {
      scrollKey: key, allowInteraction: pane.interactive, budget: context.budget, transient: context.transient,
      ancestorAlpha: context.alpha,
      scrollBar: { axis, state, parts, step: (amount) => pane.step(axis, amount) },
    });
    const track = parts.get("bar");
    const grip = parts.get("grip");
    const arrows = [parts.get("arrow1"), parts.get("arrow2")];
    const minimum = arrows.reduce((sum, arrow) => sum + (arrow?.entry.box[axis + 2] ?? 0), 0);
    if (!scene || !track || !grip || state.extent <= minimum) return null;
    placement.append(scene);
    const start = track.entry.box[axis];
    const travel = track.entry.box[axis + 2] - grip.entry.box[axis + 2];
    const shift = () => {
      const percent = state.limit ? clamp(pane.position[axis] / state.limit, 0, 1) : 0;
      return roundToEven(start + travel * percent);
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
    const hit = (width, height, attrs = {}) => create("rect", { width, height, fill: "transparent", "pointer-events": "visible", ...attrs });
    const coordinate = (event) => {
      const matrix = placement.getScreenCTM()?.inverse();
      if (!matrix) return NaN;
      return axis === 0 ? matrix.a * event.clientX + matrix.c * event.clientY + matrix.e
        : matrix.b * event.clientX + matrix.d * event.clientY + matrix.f;
    };
    if (track.entry.shown && !no(track.entry.a.touchable)) {
      const [x, y, width, height] = track.entry.box;
      const rail = hit(width, height, { x, y, "data-fairy-scrollbar-track": "" });
      rail.addEventListener("pointerdown", (event) => {
        if (!responding() || event.button !== 0 || event.isPrimary === false) return;
        const value = coordinate(event);
        if (!Number.isFinite(value)) return;
        event.stopPropagation();
        pane.step(axis, value < shift() ? -4 : 4);
      });
      placement.prepend(rail);
    }
    if (!thumb || no(grip.entry.a.touchable) || grip.entry.groupInactive) return { placement, moveGrip };
    const { width, height } = grip.entry.geometry;
    thumb.prepend(hit(width, height));
    registerFocus(thumb, key + ":grip");
    thumb.setAttribute("tabindex", "0");
    thumb.setAttribute("role", "scrollbar");
    thumb.setAttribute("aria-label", axis === 0 ? t("Yatay kaydırma", "Horizontal scroll") : t("Dikey kaydırma", "Vertical scroll"));
    thumb.setAttribute("aria-orientation", axis === 0 ? "horizontal" : "vertical");
    thumb.setAttribute("aria-controls", pane.viewportId);
    thumb.setAttribute("aria-valuemin", "0");
    thumb.setAttribute("aria-valuemax", state.limit);
    thumb.style.cursor = "grab";
    thumb.style.touchAction = "none";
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
      if (!responding() || drag || travel <= 0 || event.button !== 0 || event.isPrimary === false) return;
      const point = coordinate(event);
      if (!Number.isFinite(point)) return;
      try { thumb.setPointerCapture(event.pointerId); }
      catch { return; }
      pane.stop();
      event.preventDefault();
      event.stopPropagation();
      thumb.focus({ preventScroll: true });
      thumb.style.cursor = "grabbing";
      drag = { id: event.pointerId, point, position: pane.position[axis] };
    });
    thumb.addEventListener("pointermove", (event) => {
      if (drag?.id !== event.pointerId || !responding()) return;
      const point = coordinate(event);
      if (Number.isFinite(point)) pane.set(axis, drag.position + (point - drag.point) / travel * state.limit, false);
    });
    thumb.addEventListener("lostpointercapture", (event) => {
      if (drag?.id !== event.pointerId) return;
      drag = undefined;
      thumb.style.cursor = "grab";
      if (responding()) pane.set(axis, pane.position[axis]);
    });
    return { placement, moveGrip };
  }

  async function scrollPane(target, content, key, layout, context, { contentSize, paginated = false, acceptsWheel, origin = [0, 0], items = [], revealItems = false }) {
    const { attrs, size, direction, flags, display, bars, thickness, reserved, layoutSize } = layout;
    const [marginTop, marginBottom, marginLeft, marginRight] = numbers(attrs.margin, [0, 0, 0, 0]);
    const marginSize = [marginLeft + marginRight, marginTop + marginBottom];
    const extent = layoutSize.map((value, axis) => Math.max(1, value - marginSize[axis]));
    const limit = layoutSize.map((value, axis) => direction === (axis === 0 ? "vertical" : "horizontal")
      ? 0 : Math.ceil(Math.max(0, contentSize[axis] - value)));
    const show = bars.map((bar, axis) => Boolean(bar && (!(flags & 4) || limit[axis])));
    const clipSize = layoutSize.map((value, axis) => value + (show[1 - axis] ? 0 : reserved[axis]));
    const insetX = flags & 1 ? reserved[0] : 0;
    const viewportId = nextId();
    const viewport = create("g", { id: viewportId });
    const contentOrigin = [origin[0] + insetX, origin[1]];
    const fade = clipViewport(viewport, content, clipSize, attrs, { scrolling: true, insetX, origin: contentOrigin });
    viewport.append(content);
    target.append(viewport);

    const { pageMode, touch, bounce, inertia } = scrollMotionOptions(flags, common);
    const pageAxis = direction === "horizontal" || paginated ? 0 : 1;
    const pages = pageMode || paginated ? context.choices.get(attrs.pageController) : undefined;
    let reportedPage = context.state.get(attrs.pageController);
    const selectedPage = Math.max(0, pages?.findIndex((page) => page.id === reportedPage) ?? -1);
    if (pages && !pageMode) key += ":" + selectedPage;
    const start = offsets.get(key) ?? [0, 0];
    const position = start.map((value, axis) => clamp(pages && axis === pageAxis && (!observation && pageMode || !offsets.has(key))
      ? selectedPage * extent[axis] : value, 0, limit[axis]));
    const axes = limit.map((value, axis) => direction !== (axis === 0 ? "vertical" : "horizontal") && (value > 0 || bounce));
    const canDrag = playing && acceptsWheel && touch && axes.some(Boolean) && !context.transient;
    const canWheel = acceptsWheel && limit.some(Boolean) && (!playing || display !== "hidden");
    const canRevealItem = playing && revealItems && acceptsWheel && limit.some(Boolean) && !context.transient;
    const pageThreshold = clamp(numeric(common.defaultScrollPagingThreshold, .3), 0, 1);
    const itemThreshold = clamp(numeric(common.defaultScrollSnappingThreshold, .5), 0, 1);
    const updates = [];
    const update = () => {
      content.setAttribute("transform", `translate(${contentOrigin[0] - position[0]} ${contentOrigin[1] - position[1]})`);
      fade?.(position, limit);
      for (const move of updates) move();
    };
    const align = (values, initial, released) => {
      if (pageMode) return values.map((value, axis) => value <= 0 || value >= limit[axis] && initial === undefined ? value
        : alignScrollPage(value, extent[axis], limit[axis], pageThreshold, initial?.[axis], released?.[axis]));
      if (!items.length) return values;
      const snapped = snapScrollItems(items, values, itemThreshold, initial);
      return values.map((value, axis) => value <= 0 || value >= limit[axis] ? value : clamp(snapped[axis], 0, limit[axis]));
    };
    let reveal, hide;
    const move = (values, report = true) => {
      const changed = values.some((value, axis) => value !== position[axis]);
      if (changed) {
        [position[0], position[1]] = values;
        offsets.set(key, position.map((value, axis) => clamp(value, 0, limit[axis])));
        update();
        options.onObservationChange?.();
      }
      if (report && pageMode && pages && playing) {
        const value = clamp(position[pageAxis], 0, limit[pageAxis]);
        const page = pages[Math.round(value / extent[pageAxis])]?.id;
        if (page !== undefined && page !== reportedPage) {
          changePage(context, attrs.pageController, page, {}, reportedPage);
          reportedPage = page;
        }
      }
      if (changed || scrollPlayback?.moving(key)) reveal?.();
      return changed;
    };
    const stop = () => {
      if (scrollPlayback?.stopMotion(key)) move(position.map((value, axis) => clamp(value, 0, limit[axis])), false);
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
    const scrollToItem = ([x, y, w, h]) => {
      const rect = [x - marginLeft, y - marginTop, w, h];
      const next = listItemScrollPosition(position, extent, limit, rect, pageMode);
      if (!next.some((value, axis) => value !== position[axis])) return;
      const destination = align(next).map((value, axis) => clamp(value, 0, limit[axis]));
      if (!scrollPlayback?.animateTo(key, destination)) move(destination);
    };
    const step = (axis, amount) => {
      const size = pageMode ? extent[axis] : Math.max(1, numeric(common.scrollStep, 25));
      return set(axis, position[axis] + amount * size);
    };
    const pane = { key, viewport, viewportId, position, set, step, stop, interactive: playing && acceptsWheel };
    const [top, bottom, left, right] = numbers(attrs.scrollBarMargin, [0, 0, 0, 0]);
    const [width, height] = size;
    const boxes = [
      [left + (flags & 1 ? thickness[0] : 0), height - thickness[1], width - left - right - (show[1] ? thickness[0] : 0), thickness[1]],
      [flags & 1 ? 0 : width - thickness[0], top, thickness[0], height - top - bottom - (show[0] ? thickness[1] : 0)],
    ];
    const rendered = (await Promise.all(bars.map((bar, axis) => {
      if (!show[axis] || boxes[axis][axis + 2] <= 0) return null;
      const length = contentSize[axis] - marginSize[axis];
      return drawScrollBar(bar, boxes[axis], axis, {
        extent: extent[axis], limit: limit[axis], fraction: length > 0 ? Math.min(1, extent[axis] / length) : 0,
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
        for (const hit of skins.querySelectorAll('[pointer-events="all"]')) hit.setAttribute("pointer-events", "visible");
        target.addEventListener("pointerenter", reveal);
        target.addEventListener("pointerleave", hide);
        target.addEventListener("focusout", () => queueMicrotask(hide));
      }
    }
    update();
    if (canWheel || canDrag) {
      viewport.setAttribute("data-fairy-scroll", direction);
      viewport.prepend(create("rect", { x: insetX, width: clipSize[0], height: clipSize[1], fill: "transparent", "pointer-events": "all" }));
    }
    if (canDrag || canRevealItem) {
      const dragPane = {
        ...pane, extent, limit, axes, bounce, pageMode, align, move, inertia, idle: () => hide?.(),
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
    target.addEventListener("wheel", (event) => {
      if (!responding() || event.ctrlKey || event.metaKey) return;
      const horizontal = direction === "horizontal" || event.shiftKey && limit[0] > 0;
      const matrix = target.getScreenCTM();
      const scale = [matrix && Math.hypot(matrix.a, matrix.b) || 1, matrix && Math.hypot(matrix.c, matrix.d) || 1];
      const deltas = [event.deltaX || (horizontal ? event.deltaY : 0), horizontal ? 0 : event.deltaY];
      const changed = deltas.map((delta, axis) => delta !== 0 && limit[axis] > 0 && (pageMode ? step(axis, Math.sign(delta))
        : set(axis, position[axis] + delta * (event.deltaMode === 2 ? layoutSize[axis] : (event.deltaMode === 1 ? 16 : 1) / scale[axis]))));
      if (!changed.some(Boolean)) return;
      reveal?.();
      event.preventDefault();
      event.stopPropagation();
    }, { passive: false });
    return { revealBox, scrollToItem };
  }

  function applyColorMatrix(node, matrix) {
    if (!matrix) return;
    const values = matrix.join(" ");
    let id = colorFilters.get(values);
    if (!id) {
      id = nextId();
      colorFilters.set(values, id);
      const filter = create("filter", { id, "color-interpolation-filters": "sRGB" });
      filter.append(create("feColorMatrix", { type: "matrix", values }));
      defs.append(filter);
    }
    node.setAttribute("filter", "url(#" + id + ")");
  }

  function filterImage(node, a) {
    // Texture and vertex tint are combined before grayscale and the color filter.
    applyColorMatrix(node, composeColorMatrices(fairyColorMatrix(a), tintMatrix(a.color, flag(a.grayed))));
  }

  function filterContents(group, matrix) {
    if (!matrix || !group.childElementCount) return;
    const visual = create("g");
    applyColorMatrix(visual, matrix);
    visual.append(...group.children);
    group.append(visual);
  }

  function picture(resource, url, natural, width, height, a, filled) {
    const result = create("g");
    const [iw, ih] = natural;
    const attrs = resource.attrs ?? {};
    const flip = imageFlips.get(imageOption(a.flip)) ?? 0;
    const flipX = (flip & 1) !== 0;
    const flipY = (flip & 2) !== 0;
    const smoothing = no(attrs.smoothing) ? "pixelated" : undefined;

    function texture(w, h) {
      return create("image", {
        href: url, width: w, height: h, preserveAspectRatio: "none", "image-rendering": smoothing,
        transform: flip ? "translate(" + [flipX ? w : 0, flipY ? h : 0].join(" ") + ") scale(" +
          [flipX ? -1 : 1, flipY ? -1 : 1].join(" ") + ")" : undefined
      });
    }

    function slice(source, [x, y, w, h]) {
      const section = create("svg", { x, y, width: w, height: h, viewBox: source.join(" "), preserveAspectRatio: "none", overflow: "hidden" });
      section.append(texture(iw, ih));
      return section;
    }

    function tile(source, [x, y, w, h], tileWidth, tileHeight) {
      const id = nextId();
      const columns = Math.ceil(w / tileWidth), rows = Math.ceil(h / tileHeight);
      const cell = source ? slice(source, [0, 0, tileWidth, tileHeight]) : texture(tileWidth, tileHeight);
      // Native tiles sample the texture at each logical quad. A browser pattern
      // can rasterize a single cell at a rounded scale and repeat that result.
      if (columns * rows <= 64) {
        const field = create("g");
        cell.setAttribute("id", id);
        defs.append(cell);
        for (let row = 0; row < rows; row++) {
          for (let column = 0; column < columns; column++) {
            field.append(create("use", { href: "#" + id, x: x + column * tileWidth, y: y + row * tileHeight }));
          }
        }
        if (w !== columns * tileWidth || h !== rows * tileHeight) clip(field, w, h, x, y);
        return field;
      }
      const pattern = create("pattern", {
        id, x, y, width: tileWidth, height: tileHeight, patternUnits: "userSpaceOnUse",
        viewBox: [0, 0, tileWidth, tileHeight].join(" "), preserveAspectRatio: "none"
      });
      pattern.append(cell);
      defs.append(pattern);
      return create("rect", { x, y, width: w, height: h, fill: "url(#" + id + ")" });
    }

    const scale = imageOption(attrs.scale);
    const grid = csv(attrs.scale9grid ?? attrs.scale9Grid).map(Number);
    // FairyGUI can retain slice coordinates on an image whose scale mode is None.
    const hasGrid = scale === "9grid" && grid.length === 4 && grid.every(Number.isFinite);
    const tileMask = Math.max(0, Math.trunc(numeric(attrs.gridTile)));
    if (filled) {
      // A native fill uses its own mesh before resource slicing or tiling.
      result.append(texture(width, height));
    } else if (scale === "tile") {
      result.append(tile(null, [0, 0, width, height], iw, ih));
    } else if (hasGrid && (width !== iw || height !== ih || tileMask !== 0)) {
      const [x, y, w, h] = grid;
      const { source: sourceX, target: targetX } = sliceAxis(iw, width, x, x + w, flipX);
      const { source: sourceY, target: targetY } = sliceAxis(ih, height, y, y + h, flipY);
      for (let row = 0; row < 3; row++) {
        for (let col = 0; col < 3; col++) {
          const sourceW = sourceX[col + 1] - sourceX[col];
          const sourceH = sourceY[row + 1] - sourceY[row];
          const destW = targetX[col + 1] - targetX[col];
          const destH = targetY[row + 1] - targetY[row];
          if (!(destW > 0 && destH > 0 && sourceW > 0 && sourceH > 0)) continue;
          const source = [sourceX[col], sourceY[row], sourceW, sourceH];
          const target = [targetX[col], targetY[row], destW, destH];
          const tiled = (tileMask & tiledSliceBits[row * 3 + col]) !== 0;
          result.append(tiled ? tile(source, target, col === 1 ? sourceW : destW, row === 1 ? sourceH : destH) : slice(source, target));
        }
      }
    } else {
      // At the original size, a non-tiled grid maps one-to-one to the texture.
      // One image avoids antialiasing where separate SVG viewports would meet.
      result.append(texture(width, height));
    }
    filterImage(result, a);
    return result;
  }

  function clipImageFill(node, a, method, amount, width, height) {
    const origin = imageOption(a.fillOrigin).replace(/[-_\s]/g, "");
    if (method === "hz") {
      const fromRight = origin === "right" || origin === "1" || origin === "3";
      const fillWidth = width * amount;
      clip(node, fillWidth, height, fromRight ? width - fillWidth : 0, 0);
    } else if (method === "vt") {
      const fromBottom = origin === "bottom" || origin === "1";
      const fillHeight = height * amount;
      clip(node, width, fillHeight, 0, fromBottom ? height - fillHeight : 0);
    } else {
      const id = nextId();
      const path = create("clipPath", { id, clipPathUnits: "userSpaceOnUse" });
      const clockwise = !no(imageOption(a.fillClockwise));
      const points = radialFillPoints(method, origin, amount, clockwise, width, height);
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
    const rules = new Set(csv(attrsOf(relations[0]).sidePair));
    const relative = [rules.has("width-width%") && rules.has("center-center%"),
      rules.has("height-height%") && rules.has("middle-middle%")];
    return size.map((value, axis) => {
      const ratio = fittedOwner[axis] / sourceOwner[axis];
      // An instance's resize updates every native GearSize page by the current page's size delta.
      return relative[axis] && Number.isFinite(ratio) && ratio > .000001
        ? Math.max(0, authored[axis] + (value - authored[axis]) / ratio) : value;
    });
  }

  function fitLoader(a, width, height, natural) {
    const fill = imageOption(a.fill);
    const [iw, ih] = natural.map((value) => Math.max(0, value));
    if (flag(a.autoSize) && width === (iw || 50) && height === (ih || 30)) {
      return { x: 0, y: 0, width, height, scaleX: 1, scaleY: 1 };
    }
    const rw = iw > 0 ? width / iw : 1;
    const rh = ih > 0 ? height / ih : 1;
    let scaleX = 1;
    let scaleY = 1;
    if (fill === "scale" || fill === "1") scaleX = scaleY = iw && ih ? Math.min(rw, rh) : iw ? rw : rh;
    else if (fill === "scalematchheight" || fill === "2") scaleX = scaleY = rh;
    else if (fill === "scalematchwidth" || fill === "3") scaleX = scaleY = rw;
    else if (fill === "scalefree" || fill === "4") {
      scaleX = rw;
      scaleY = rh;
    } else if (fill === "scalenoborder" || fill === "5") scaleX = scaleY = iw && ih ? Math.max(rw, rh) : iw ? rw : rh;
    if (flag(a.shrinkOnly)) {
      scaleX = Math.min(1, scaleX);
      scaleY = Math.min(1, scaleY);
    }
    const drawnWidth = iw * scaleX;
    const drawnHeight = ih * scaleY;
    const align = imageOption(a.align);
    const vAlign = imageOption(a.vAlign);
    const x = (width - drawnWidth) * (align === "center" || align === "1" ? .5 : align === "right" || align === "2" ? 1 : 0);
    const y = (height - drawnHeight) * (vAlign === "middle" || vAlign === "1" ? .5 : vAlign === "bottom" || vAlign === "2" ? 1 : 0);
    return { x, y, width: drawnWidth, height: drawnHeight, scaleX, scaleY };
  }

  function drawMovie(entry, width, height, animate, key) {
    const { a, movie, natural, resource } = entry;
    const loader = entry.node.tag === "loader";
    const { x, y, width: w, height: h } = loader ? fitLoader(a, width, height, natural) : { x: 0, y: 0, width, height };
    const result = create("g", { transform: "translate(" + [x, y].join(" ") + ")" });
    if (!movie.frames.length || !w || !h) return result;
    if (loader) {
      const method = imageFillMethod(a.fillMethod);
      const amount = clamp(numeric(a.fillAmount, 100) / 100, 0, 1);
      if (method && amount === 0) clip(result, 0, 0);
      else if (method && amount < 1) clipImageFill(result, a, method, amount, w, h);
    }
    let index = -1;
    const [sx, sy] = [w / (movie.bounds.width || 1), h / (movie.bounds.height || 1)];
    const image = create("image", { preserveAspectRatio: "none", "image-rendering": no(resource.attrs?.smoothing) ? "pixelated" : undefined });
    result.append(image);
    filterImage(result, a);
    function show(frameIndex) {
      if (index === frameIndex) return;
      index = frameIndex;
      const frame = movie.frames[index];
      const texture = movie.textures[frame.textureIndex];
      if (!texture) {
        image.setAttribute("visibility", "hidden");
        return;
      }
      if (!movieTextures.has(texture)) {
        let raw = "";
        for (let offset = 0; offset < texture.bytes.length; offset += 16384) {
          raw += String.fromCharCode(...texture.bytes.subarray(offset, offset + 16384));
        }
        movieTextures.set(texture, "data:" + texture.mediaType + ";base64," + btoa(raw));
      }
      image.setAttribute("href", movieTextures.get(texture));
      image.setAttribute("x", (frame.x - movie.bounds.left) * sx);
      image.setAttribute("y", (frame.y - movie.bounds.top) * sy);
      image.setAttribute("width", frame.width * sx);
      image.setAttribute("height", frame.height * sy);
      image.setAttribute("visibility", "visible");
    }
    const authoredFrame = a.frame === undefined ? undefined : clamp(Math.trunc(numeric(a.frame)), 0, movie.frames.length - 1);
    const active = animate && options.animateMovies !== false && !no(a.playing) && movie.frames.length > 1 &&
      !doc.defaultView?.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    const session = playing ? options.playSession ?? true : false;
    const previous = media.clocks.get(key);
    const inherited = animate && previous?.movie === movie && previous.authoredFrame === authoredFrame && previous.session === session;
    const clock = inherited ? previous.clock : createJtaPlayback(movie, authoredFrame ?? 0);
    if (animate) {
      nextMovieClocks.set(key, { movie, authoredFrame, session, clock });
      movieDraws.push({
        paint: () => show(clock.frame),
        // GMovieClip uses Unity unscaled time, while a stock GLoader's clip uses scaled time.
        tick: active ? (elapsed) => show(clock.advance(loader ? elapsed : Math.min(100, elapsed))) : undefined,
      });
    }
    show(clock.frame);
    return result;
  }

  function placeholder(width, height) {
    return create("rect", { width, height, fill: "transparent", stroke: "#8392a2", "stroke-dasharray": "4 4" });
  }

  function setProps(effective, extra, tag) {
    if (!extra) return;
    for (const key of ["text", "color", "strokeColor", "fontSize", "prompt"]) {
      if (extra[key] !== undefined) effective[key] = extra[key];
    }
    if (extra.icon !== undefined) effective[tag === "image" ? "customPreviewIcon" : "url"] = extra.icon;
  }

  function useTransitionTracks(attrs, tracks, node, zone) {
    let shakeX = 0, shakeY = 0;
    for (const { items, time, active, began, manual } of tracks ?? []) {
      sampleTransition(attrs, items, time, (item) => issue("transition-preview", t("Geçiş yaklaşık veya desteklenmiyor: ", "Transition item is approximated or unsupported: ") + item.type, node), {
        ...zone, shakeSeed: manual ? 0 : Math.floor((began ?? 0) * 1e3),
      });
      if (active && attrs.shakeOffset) {
        shakeX += attrs.shakeOffset[0];
        shakeY += attrs.shakeOffset[1];
      }
      if (attrs.positionPercent && items.some((item) => item.type === "XY" && time >= item.start)) attrs.positionPercent = false;
    }
    if (shakeX || shakeY) attrs.shakeOffset = [shakeX, shakeY];
    else delete attrs.shakeOffset;
  }

  function inputValueText(value, password) {
    const text = String(value ?? "").slice(0, 5000);
    return password ? text.replace(/\r\n?/g, "\n").replace(/[^\n]/gu, "*") : text;
  }

  async function prepareTextRuns(node, attrs) {
    const input = inputText(node, attrs);
    const value = inputValueText(attrs.text, input && flag(attrs.password));
    const showPrompt = input && !value;
    const text = showPrompt ? String(attrs.prompt ?? "").slice(0, 5000) : value;
    const ubb = showPrompt || !input && flag(attrs.ubb);
    const rich = node.tag === "richtext";
    const runs = ubb || rich ? styledRuns(text, ubb, rich, rich || showPrompt) : [{ text, style: {} }];
    const faces = new Map();
    for (const { style } of runs) {
      if (style.font && !faces.has(style.font)) faces.set(style.font, fontFor(style.font, node));
    }
    const formats = [...new Set(runs.map(({ style }) => style))].map(async (style) => {
      if (style.font) style.family = await faces.get(style.font);
    });
    const pictures = runs.filter(({ image }) => image).map(async ({ image }) => {
      const resource = index.url(image.src);
      const href = resource && (resource.kind === "image" || imageTypes.has(fileExtension(resource))) ? hrefFor(resource, node) : "";
      const natural = href ? await imageSize(resource, node) : [0, 0];
      if (image.src && !href) issue("rich-image-resource", t("Metin içi görsel bulunamadı: ", "Inline image unavailable: ") + image.src, node);
      const width = Math.max(0, Math.trunc(numeric(image.width, natural[0])) || 5);
      const height = Math.max(0, Math.trunc(numeric(image.height, natural[1])) || 10);
      Object.assign(image, { resource, href, natural, width, height });
    });
    await Promise.all([...formats, ...pictures]);
    return runs;
  }

  function textGeometry(node, attrs, box, font, runs) {
    const input = inputText(node, attrs);
    // FairyGUI Editor applies the device ratio to its preview holder, so measure text in logical canvas units.
    const layout = fairyTextLayout(runs, attrs, {
      width: box[2], height: box[3], input,
      measure(character, pixels, style) {
        if (!textContext) return pixels * .54;
        const key = (style.italic || flag(attrs.italic) ? "italic " : "") +
          (style.bold || flag(attrs.bold) ? "bold " : "") + pixels + "px " + (style.family ?? font);
        if (!glyphWidths.has(key)) glyphWidths.set(key, new Map());
        const widths = glyphWidths.get(key);
        if (!widths.has(character)) {
          textContext.font = key;
          widths.set(character, textContext.measureText(character).width);
        }
        return widths.get(character);
      },
    });
    // Native Height keeps the initial bounds of an empty caption for relations.
    const emptyCaption = !input && !attrsOf(node).text && layout.textHeight === 0;
    if (layout.mode === "both" || layout.mode === "height" && !emptyCaption) {
      const next = limitedSize(layout.suggestedSize, attrs.restrictSize);
      if (layout.mode === "height") next[0] = box[2];
      resizeBox(node, attrs, box, next);
    }
    return { fontSize: layout.fontSize, lineHeight: layout.lineHeight, spacing: layout.spacing,
      textWidth: layout.textWidth,
      passwordAdvance: input && flag(attrs.password) ? layout.glyph("*", {}).advance : undefined,
      lines: fairyTextLines(layout, attrs, box[2], box[3], input) };
  }

  function reflowLayout(entry) {
    if (entry.text) entry.text = textGeometry(entry.node, entry.a, entry.box, entry.font, entry.textRuns);
    const fit = entry.containerFit;
    if (!fit || entry.box[2] === fit.width) return;
    const [, , width, height] = entry.box;
    // Measure only the height change caused by the new width.
    const previous = fit.measure([fit.width, height], [fit.width])[1];
    const measured = fit.measure([width, height], [width])[1];
    const next = limitedSize([width, height + measured - previous], entry.a.restrictSize);
    resizeBox(entry.node, entry.a, entry.box, [width, Math.max(1, next[1])]);
  }

  const constructionSizesByResource = new WeakMap();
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
    const { root, path } = contents;
    if (lineage.length >= 25 || lineage.includes(path)) return null;
    const display = nodesOf(nodeOf(root, "displayList"));
    const targets = containerRelationTargets(root, display);
    if (!targets.size) return null;
    // Compiled resources apply published Home pages before the enclosing component installs relations.
    const { construction } = instanceOptions;
    const setupRoot = construction ? { ...root, children: nodesOf(root).map((node) => node.tag === "controller"
      ? { ...node, attrs: { ...attrsOf(node), selected: undefined } } : node) } : root;
    const { inspected, context } = setupComponent(setupRoot, construction ? instanceOptions : playComponentOptions(root, instanceOptions), false);
    context.lineage = [...lineage, path];
    context.scrollKey = instanceOptions.scrollKey;
    context.sourceSize = numbers(attrsOf(root).size, size);
    context.construction = construction;
    context.transient = construction || instanceOptions.transient;
    context.relationTargets = siblingRelationTargets(display.filter((node) => targets.has(attrsOf(node).id)));
    context.measuringGears = true;
    const entries = (await Promise.all(display.filter((node) => targets.has(attrsOf(node).id))
      .map((node) => recognize(node, path, context, inspected.content, false, null, size)))).filter(Boolean);
    if (!current()) return null;
    const constructionSizes = new Map();
    if (instanceOptions.instance?.tag === "component" && attrsOf(instanceOptions.instance).size) {
      const { controllers, controller } = attrsOf(instanceOptions.instance);
      const inputs = pairMap(controllers ?? controller);
      const gearTargets = entries.filter(({ node }) => nodeOf(node, "gearSize"));
      if (gearTargets.length) {
        const variables = cfg.CustomProperties ?? {};
        const defaults = controllerState(root, new Map(), branch, undefined, undefined, undefined, variables).state;
        const authored = inputs.size ? controllerState(root, inputs, branch, undefined, undefined, undefined, variables).state : defaults;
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
        const props = inspected.content.get(entry.raw.id) ?? inspected.content.get(entry.raw.name);
        const changedText = props?.text !== undefined && props.text !== entry.raw.text;
        const changedFontSize = props?.fontSize !== undefined && numeric(props.fontSize) !== numeric(entry.raw.fontSize ?? common.fontSize);
        if (!changedText && !changedFontSize) continue;
        const mode = entry.a.autoSize || "both";
        if (mode === "both" || mode === "height") constructionSizes.set(entry.raw.id, {
          ...constructionSizes.get(entry.raw.id), captionAxes: mode === "both" ? 3 : 2,
        });
      }
    }
    const measured = new Map();
    return (extent, fixedSize = [], duringConstruction = false) => {
      const constructed = duringConstruction && constructionSizes.size ? constructionSizes : undefined;
      const key = extent.join(",") + ":" + fixedSize.join(",") + (constructed ? ":construction" : "");
      if (!measured.has(key)) {
        measured.set(key, sizeFromContainerRelations(root, entries, context.sourceSize, extent, issue, reflowLayout,
           fixedSize, instanceOptions.treeRow && ((entry) => resizeTreeIndent(instanceOptions.treeRow, entry)), constructed));
      }
      return measured.get(key);
    };
  }

  async function intrinsicGearSize(node, raw, source, template) {
    if (node.tag === "component") return numbers(template.size, [0, 0]);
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
    return node.tag === "loader" && flag(raw.autoSize) ? [50, 30] : [0, 0];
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
      sample(tag, attrs, page, target) {
        const key = JSON.stringify([context.scrollKey, path, node.key, tag, attrs.controller]);
        const observed = observedGears.get(key);
        if (observed) return observed;
        const { state, sample } = tweenGear(previousGears?.get(key), target, page, attrs, playTime);
        if (!context.measuringGears) {
          nextGears.set(key, state);
          if (sample) visibleGears.set(key, { sample, displayLock: Boolean(state.clock?.displayLock) });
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
    const { effective: a, shown } = gearAppearance(node, context.state, raw, motion);
    const gearLayout = { size: a.size, xy: a.xy, pivot: a.pivot, anchor: a.anchor };
    const loaderGear = node.tag === "loader" ? gearLayout : null;
    const key = node.key;
    const name = raw.name ?? "";
    const fallbackProps = content.get(raw.id) ?? content.get(name);
    setProps(a, fallbackProps, node.tag);
    if (context.buttonShade) {
      const type = template.extention ?? template.extension;
      if (node.tag === "graph") a.fillColor = context.buttonShade;
      else if (["image", "loader", "movieclip", "jta", "loader3d", "loader3D"].includes(node.tag) ||
          node.tag === "component" && ["Button", "Label"].includes(type)) a.color = context.buttonShade;
    }
    useTransitionTracks(a, tracks, node, { ownerSize, targetType: node.tag });
    const sampleValues = context.construction ? {} : options.sampleValues ?? {};
    if (Object.hasOwn(sampleValues, name)) setProps(a, sampleValues[name], node.tag);
    if (isRoot && Object.hasOwn(sampleValues, key)) setProps(a, sampleValues[key], node.tag);
    if (playing && !context.construction && inputText(node, a)) {
      const edited = options.interactions?.get(context.scrollKey + "/" + key);
      if (typeof edited === "string") a.text = edited;
    }
    const override = a.customPreviewIcon ?? (node.tag === "loader" ? a.url : undefined);
    const resource = override !== undefined ? index.url(override) : source;
    const child = node.tag === "loader" && resource?.kind === "component" ? await readComponent(resource, node) : instanceDefinition;
    const componentProps = child && node.tag === "component" ? {
      title: a.text, icon: a.url, titleColor: a.color, titleStrokeColor: a.strokeColor,
      titleFontSize: a.fontSize, prompt: a.prompt, grayed: a.grayed
    } : undefined;
    if (!current()) return null;
    const image = resource && (imageTypes.has(fileExtension(resource)) || resource.kind === "image");
    const movie = resource && ["movieclip", "jta", "loader"].includes(node.tag) && fileExtension(resource) === "jta"
      ? await readMovie(resource, node) : null;
    const childSize = child ? numbers(attrsOf(child.root).size, [0, 0]) : null;
    const natural = childSize ? (loaderGear ? childSize.map((axis) => Math.max(0, axis)) : childSize)
      : movie ? [movie.bounds.width, movie.bounds.height] : image ? await imageSize(resource, node) : [0, 0];
    if (!current()) return null;
    const intrinsicSize = source && resource === source && (node.tag !== "component" || instanceDefinition) &&
      natural.every((axis) => Number.isFinite(axis) && axis > 0) ? natural : undefined;
    const fallback = loaderGear && flag(a.autoSize) ? [natural[0] || 50, natural[1] || 30] : natural;
    const base = bounds(raw, fallback);
    let box = bounds(instanceDefinition && a.size && a.restrictSize ?
      { ...a, size: limitedSize(numbers(a.size, fallback), a.restrictSize) } : a, fallback);
    if (loaderGear) {
      const authoredSize = base.slice(2);
      const sizeGear = attrsOf(nodeOf(node, "gearSize")).controller;
      const ignorePivot = Boolean(sizeGear && sizeGear === attrsOf(nodeOf(node, "gearXY")).controller);
      const gearRequest = bounds(loaderGear, fallback).slice(2);
      // Native construction reads the original size before its limits; SetSize only clamps a changed request.
      const geared = gearRequest.some((axis, index) => axis !== authoredSize[index])
        ? limitedSize(gearRequest, a.restrictSize) : authoredSize;
      const knownContent = child || movie || image && natural.every((axis) => axis > 0);
      const autoSize = flag(a.autoSize) && knownContent;
      const sizedByGear = !autoSize && sizeGear && a.size === loaderGear.size;
      const request = autoSize ? fallback : box.slice(2);
      const size = request.some((axis, index) => axis !== gearRequest[index])
        ? limitedSize(request, a.restrictSize) : geared;
      const settled = sizedByGear && !isRoot && !a.restrictSize
        ? loaderGearSize(node, size, authoredSize, context.sourceSize, ownerSize) : size;
      box = bounds({ ...a, size: settled }, fallback);
      if (a.xy === loaderGear.xy) {
        const gearSize = sizedByGear ? settled : geared;
        const gearShift = selfResizeOffset(node, loaderGear, gearSize.map((axis, index) => axis - authoredSize[index]), ignorePivot);
        const layoutShift = selfResizeOffset(node, a, settled.map((axis, index) => axis - gearSize[index]));
        const offset = gearShift.map((axis, index) => axis + layoutShift[index]);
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
    let containerFit;
    let relationSource;
    if (node.tag === "component" && child) {
      const childKey = context.scrollKey + "/" + key;
      const size = box.slice(2);
      const measure = await prepareContainerMeasure(child, size, context.lineage, {
        instance: node, parentController: context.state, parentChoices: context.choices,
        selected: playing && !context.construction ? options.interactions?.get(childKey) : undefined,
        controllerOverrides: context.nested.get(raw.id), props: componentProps, scrollKey: childKey,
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
      [font, textRuns] = await Promise.all([fontFor(a.font, node), prepareTextRuns(node, a)]);
      if (!current()) return null;
      a.fontSize ??= common.fontSize;
      a.color ??= common.textColor;
      text = textGeometry(node, a, box, font, textRuns);
    }
    const attached = shown || Boolean(tracks?.some((track) => track.locked));
    return { node, raw, a, source: base, relationSource, box, font, text, textRuns, resource, image, movie, natural, intrinsicSize, child, componentProps,
      containerFit, attached, shown: attached && !no(a.visible) };
  }

  function applySafeArea(entries, byId) {
    if (!safeAreaActive) return;
    const original = new Map(entries.map((entry) => [entry, entry.box.slice()]));
    const [ox, oy, rx, ry] = safeArea;
    const members = new Map();
    const followers = new Map();
    for (const entry of entries) {
      if (entry.raw.group) {
        if (!members.has(entry.raw.group)) members.set(entry.raw.group, []);
        members.get(entry.raw.group).push(entry);
      }
      for (const relation of nodesOf(entry.node, "relation")) {
        const { target, sidePair } = attrsOf(relation);
        const source = byId.get(target);
        if (!source || source === entry) continue;
        let mask = 0;
        for (const pair of csv(sidePair)) {
          const [from, to = from] = pair.toLowerCase().replace(/%$/, "").split("-");
          const axis = axes[from]?.[0];
          if (axis !== undefined && axes[to]?.[0] === axis) mask |= 1 << axis;
        }
        if (!mask) continue;
        if (!followers.has(source)) followers.set(source, new Map());
        const related = followers.get(source);
        related.set(entry, (related.get(entry) ?? 0) | mask);
      }
    }

    function groupMembers(entry, seen = new Set()) {
      if (!entry.raw.id || seen.has(entry.raw.id)) return [];
      seen.add(entry.raw.id);
      return (members.get(entry.raw.id) ?? []).flatMap((member) => member.node.tag === "group" ?
        groupMembers(member, seen) : [member]);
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
          if (follower.attached) {
            follower.box[0] += x;
            follower.box[1] += y;
          }
          propagate(follower, x, y, chain);
        }
      }
    }

    function moveGroup(entry, dx, dy, chain) {
      const leaves = groupMembers(entry);
      if ((!dx && !dy) || !chain && !leaves.some((member) => member.attached)) return;
      const excluded = new Set(leaves);
      entry.box[0] += dx;
      entry.box[1] += dy;
      for (const member of leaves) {
        if (!member.attached) continue;
        member.box[0] += dx;
        member.box[1] += dy;
      }
      for (const member of leaves) propagate(member, dx, dy, chain, excluded);
      propagate(entry, dx, dy, chain, excluded);
    }

    function groupOrigin(entry, chain = new Set()) {
      const position = original.get(entry).slice(0, 2);
      if (chain.has(entry) || chain.size > 16) return position;
      chain.add(entry);
      const targets = new Set(nodesOf(entry.node, "relation").map(({ attrs }) => byId.get(attrs.target)));
      for (const target of targets) {
        const mask = followers.get(target)?.get(entry);
        if (!mask) continue;
        const from = original.get(target);
        const to = target.node.tag === "group" ? groupOrigin(target, chain) : target.box;
        if (mask & 1) position[0] += to[0] - from[0];
        if (mask & 2) position[1] += to[1] - from[1];
      }
      chain.delete(entry);
      return position;
    }

    for (const entry of entries) {
      const { mode, children } = safeMode(entry.a);
      if (entry.node.tag === "group") {
        if (![1, 2, 3].includes(mode)) continue;
        // Use the group's current sibling relations to translate its leaves without scaling them.
        const [x, y] = groupOrigin(entry);
        moveGroup(entry, mode === 3 ? 0 : ox * size[0] + x * (rx - 1), mode === 2 ? 0 : oy * size[1] + y * (ry - 1));
        entry.safePlacement = [mode === 3 ? 1 : rx, mode === 2 ? 1 : ry];
        continue;
      }
      entry.safeChildren = children && entry.attached;
      if (![1, 2, 3].includes(mode) || !entry.attached) continue;
      const [x, y, width, height] = original.get(entry);
      let targetX = mode === 3 ? x : ox * size[0] + x * rx;
      let targetY = mode === 2 ? y : oy * size[1] + y * ry;
      const [scaleX, scaleY] = numbers(entry.a.scale, [1, 1]);
      const [pivotX, pivotY] = numbers(entry.a.pivot, [0, 0]);
      const scale = Math.min(rx * scaleX, ry * scaleY);
      // Convert visual placement to the logical position used by relations.
      if (mode !== 3) targetX -= pivotX * width * (1 - scale);
      if (mode !== 2) targetY -= pivotY * height * (1 - scale);
      entry.safeScale = scale;
      const dx = targetX - entry.box[0], dy = targetY - entry.box[1];
      entry.box[0] = targetX;
      entry.box[1] = targetY;
      entry.safePlacement = [mode === 3 ? 1 : rx, mode === 2 ? 1 : ry];
      propagate(entry, dx, dy);
    }
  }

  function drawText(entry, clipInput = true) {
    const a = entry.a;
    const { fontSize, lines } = entry.text;
    const stroke = Math.max(0, numeric(a.stroke ?? a.strokeSize));
    const label = create("text", {
      "font-family": entry.font,
      "font-size": fontSize,
      "font-weight": flag(a.bold) ? "bold" : undefined,
      "font-style": flag(a.italic) ? "italic" : undefined,
      "text-decoration": flag(a.underline) ? "underline" : undefined,
      "font-kerning": "none",
      // Match the logical placement even when the device profile changes the SVG scale.
      "text-rendering": "geometricPrecision",
      "dominant-baseline": "alphabetic",
      fill: paint(a.color, "#000"),
      stroke: stroke ? paint(a.strokeColor, "#000") : undefined,
      "stroke-width": stroke ? 2 * stroke : undefined,
      "stroke-linejoin": "round",
      "paint-order": "stroke"
    });
    label.style.whiteSpace = "pre";
    label.style.fontVariantLigatures = "none";
    const images = [];
    for (const { x, y, runs } of lines) {
      const span = create("tspan", { x, y });
      for (const run of runs) {
        if (run.image) {
          const { href, resource, natural, width, height } = run.image;
          if (href && natural.every(Boolean) && width && height) {
            const icon = create("g", { transform: "translate(" + [run.x, y - run.ascent].join(" ") + ")" });
            icon.append(picture(resource, href, natural, width, height, {}));
            images.push(icon);
          }
          continue;
        }
        const style = run.style;
        const child = create("tspan", {
          x: run.positions.join(" "),
          "font-size": run.size,
          "font-family": style.family,
          "font-weight": style.bold ? "bold" : undefined,
          "font-style": style.italic ? "italic" : undefined,
          "text-decoration": [style.underline && "underline", style.strike && "line-through"].filter(Boolean).join(" ") || undefined,
          fill: paint(style.color)
        });
        child.textContent = run.text;
        span.append(child);
      }
      label.append(span);
    }
    const result = images.length ? create("g") : label;
    if (images.length) result.append(label, ...images);
    if (clipInput && inputText(entry.node, a)) {
      const [width, height] = entry.box.slice(2);
      clip(result, Math.max(0, width - 2 * textGutter), Math.max(0, height - 2 * textGutter), textGutter, textGutter);
    }
    return result;
  }

  function drawInput(entry, width, height, key) {
    const a = entry.a;
    const writable = !no(a.editable) && !flag(a.readOnly);
    const password = flag(a.password);
    const multiline = !flag(a.singleLine) && !password;
    const result = create("g");
    const display = create("g", { "aria-hidden": "true", "pointer-events": "none", "data-fairy-input-text": "" });
    clip(display, Math.max(0, width - 2 * textGutter), Math.max(0, height - 2 * textGutter), textGutter, textGutter);
    const ink = create("g");
    display.append(ink);
    const frame = create("foreignObject", { width, height, "pointer-events": "all" });
    const control = doc.createElement(multiline ? "textarea" : "input");
    if (!multiline) control.type = password ? "password" : "text";
    control.value = a.text ?? "";
    const prompt = styledRuns(String(a.prompt ?? ""), true, false).map(({ text }) => text).join("");
    control.placeholder = prompt;
    control.readOnly = !writable;
    const maxLength = Math.trunc(numeric(a.maxLength));
    const keyboard = { 3: "url", 4: "numeric", 5: "tel", 7: "email", 10: "search", 11: "decimal" }[a.keyboardType];
    if (keyboard) control.inputMode = keyboard;
    control.autocomplete = "off";
    control.spellcheck = false;
    const inkColor = paint(a.color, "#000");
    control.setAttribute("data-fairy-input-control", "");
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
      caretColor: inkColor,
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
    let promptLayout = displayed === null ? entry.text : undefined;
    let layout;
    function scrollInk() {
      const editing = doc.activeElement === control;
      const overflow = control.scrollWidth - control.clientWidth;
      const left = editing && overflow > 0 ? control.scrollLeft / overflow * Math.max(0, layout.textWidth - width) : 0;
      const top = editing ? control.scrollTop : 0;
      ink.setAttribute("transform", `translate(${-left} ${-top})`);
    }
    function paintInput(text) {
      layout = text;
      ink.replaceChildren(drawText({ ...entry, text }, false));
      const line = Math.max(1, text.lineHeight);
      control.style.fontSize = text.fontSize + "px";
      control.style.letterSpacing = text.spacing + "px";
      control.style.lineHeight = line + "px";
      if (textContext && text.lines.length) {
        textContext.font = [control.style.fontStyle, control.style.fontWeight, control.style.fontSize, entry.font].join(" ");
        if (password) {
          // Match the browser's password caret advance to the rendered asterisks.
          control.style.letterSpacing = text.spacing + text.passwordAdvance - textContext.measureText("•").width + "px";
        }
        const { fontBoundingBoxAscent: ascent, fontBoundingBoxDescent: descent } = textContext.measureText("M");
        const offset = text.lines[0].y - (ascent + (line - ascent - descent) / 2 + (multiline ? 0 : (height - line) / 2));
        if (Number.isFinite(offset)) {
          control.style.paddingTop = Math.max(0, offset * (multiline ? 1 : 2)) + "px";
          control.style.paddingBottom = Math.max(0, multiline ? textGutter : -offset * 2) + "px";
        }
      }
      scrollInk();
    }
    function paintValue() {
      if (control.value === displayed) return;
      displayed = control.value;
      const runs = [{ text: inputValueText(displayed, password) || " ", style: {} }];
      paintInput(textGeometry(entry.node, a, entry.box.slice(), entry.font, runs));
    }
    function composition(active) {
      control.toggleAttribute("data-fairy-composing", active);
      control.style.color = control.style.webkitTextFillColor = active ? inkColor : "transparent";
      if (active) display.setAttribute("visibility", "hidden"); else display.removeAttribute("visibility");
    }
    const publishValue = () => options.onInteraction({ key, value: control.value, refresh: false, sensitive: password });
    function commitInput() {
      if (!responding() || control.hasAttribute("data-fairy-composing")) return;
      if (maxLength > 0 && control.value.length > maxLength) {
        // FairyGUI counts Unicode code points, while HTML maxlength counts UTF-16 units.
        const limited = [...control.value].slice(0, maxLength).join("");
        if (limited !== control.value) {
          const { selectionStart, selectionEnd, selectionDirection } = control;
          control.value = limited;
          control.setSelectionRange(selectionStart, selectionEnd, selectionDirection);
        }
      }
      if (control.value !== displayed) {
        paintValue();
        publishValue();
      }
    }
    paintInput(entry.text);
    control.addEventListener("focus", () => {
      inputEditStarts.set(control, control.value);
      control.style.opacity = "1";
      control.placeholder = "";
      paintValue();
      scrollInk();
    });
    control.addEventListener("blur", async () => {
      control.style.opacity = "0";
      control.placeholder = prompt;
      composition(false);
      scrollInk();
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
    });
    control.addEventListener("scroll", scrollInk);
    control.addEventListener("keydown", (event) => {
      if (!responding() || event.isComposing || control.hasAttribute("data-fairy-composing")) return;
      if (event.key !== "Escape" && (event.key !== "Enter" || multiline)) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Escape") {
        const original = inputEditStarts.get(control);
        if (original !== undefined && original !== control.value) {
          control.value = original;
          publishValue();
        }
      }
      control.blur();
    });
    if (writable) {
      control.addEventListener("compositionstart", () => composition(true));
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

  async function drawList(entry, width, height, context) {
    const { node, a } = entry;
    const rowNavigation = !playing && context.lineage.length === 1 && typeof onOpen === "function";
    const listTemplate = rowNavigation ? index.url(a.defaultItem) : null;
    const combo = context.comboPopup?.list === node ? context.comboPopup : undefined;
    const direction = a.scroll ?? (["pagination", "row", "flow_vt"].includes(a.layout) ? "horizontal" : "vertical");
    const scroll = a.overflow === "scroll" ? prepareScroll(a, [width, height], direction, node) : null;
    const revealOnClick = Boolean(scroll && !no(a.scrollItemToViewOnClick));
    const all = nodesOf(node, "item");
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
    if (all.length > 250) issue("list-limit", t("Listenin ilk 250 öğesi gösteriliyor.", "Showing the first 250 list items."), node);
    const items = await Promise.all(all.slice(0, 250).map(async (item, order) => {
      const url = attrsOf(item).url || a.defaultItem;
      const resource = index.url(url);
      const contents = await readComponent(resource, item);
      if (!resource || !contents) {
        issue("list-template", t("Liste şablonu bulunamadı: ", "List template not found: ") + (url || t("satır şablonu", "row template")), node);
        return null;
      }
      const { type, values } = extensionProps(contents.root, item);
      const button = type === "Button";
      const common = (values.mode ?? "Common") === "Common";
      const attrs = attrsOf(contents.root);
      return { contents, resource, item, order, button, common, values, size: numbers(attrs.size, [0, 0]), restrictSize: attrs.restrictSize };
    }));
    const controllerIndex = (name) => context.choices.get(name)?.findIndex((page) => page.id === context.state.get(name)) ?? -1;
    const pageIndex = Math.max(0, controllerIndex(a.pageController));
    const controllerSelection = combo || a.selectionMode === "none" ? -1 : controllerIndex(a.selectionController);
    const group = create("g");
    const content = create("g");
    if (a.overflow !== "scroll" && (a.overflow === "hidden" || a.layout === "pagination" && a.overflow !== "visible")) {
      clipViewport(group, content, [width, height], a);
    }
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
      const authored = pairMap(attrsOf(row.item).controllers ?? attrsOf(row.item).controller).get("expanded");
      row.expanded = row.folder && (listState?.expanded?.[order] ?? (pages[0] === undefined || authored !== pages[0]));
      row.visible = Boolean(item && (!row.parent || row.parent.visible && row.parent.expanded));
      return row.visible;
    });
    const visibleIndex = hierarchy && new Map(visible.map(({ order }, index) => [order, index]));
    const selected = hierarchy ? visible[controllerSelection]?.order ?? -1 : controllerSelection;
    const liveRows = listState && (!controllerPages || listState.controllerPage === controllerPage) ? listState.rows : undefined;
    const selectedRows = new Set(liveRows ?? (selected >= 0 ? [selected] : []));
    const multiple = a.selectionMode?.startsWith("multiple");
    const allowInteraction = context.allowInteraction && !no(a.touchable);
    const canSelect = allowInteraction && a.selectionMode !== "none";
    if (hierarchy && allowInteraction) {
      content.setAttribute("role", "tree");
      content.setAttribute("aria-label", a.name || t("Ağaç listesi", "Tree list"));
      if (multiple) content.setAttribute("aria-multiselectable", "true");
    }
    function expansion(order, expanded) {
      return { expanded: { ...getListState()?.expanded, [order]: expanded } };
    }
    const measured = await Promise.all(visible.map(async (item) => {
      const rowKey = key + "/" + item.order;
      const itemSelected = combo ? combo.index === item.order : playing || selected >= 0 ? selectedRows.has(item.order) : undefined;
      const rowEnabled = allowInteraction && !no(attrsOf(item.item).touchable);
      const row = hierarchy?.[item.order];
      const noteKey = noteRows && noteRowKey(item.item);
      const instanceOptions = {
        instance: item.item,
        parentController: context.state,
        selected: itemSelected,
        buttonState: rowEnabled && item.button ? liveButtonState(item.contents.root, rowKey, !item.common && itemSelected, undefined, item.contents.path) : undefined,
        scrollKey: rowKey,
        safeChildren: entry.safeChildren,
        allowInteraction: rowEnabled,
        ancestorAlpha: context.alpha,
        budget: context.budget,
        transient: context.transient,
        noteScope: noteRows?.get(noteKey) === item.item && item.resource.key
          ? [...context.noteScope, [entry.raw.id, noteKey, item.resource.key]] : undefined
      };
      if (row) instanceOptions.treeRow = {
        folder: row.folder, expanded: row.expanded, indent: row.level * Math.max(0, numeric(a.indent, 30)),
        setExpanded: row.folder && rowEnabled ? (expanded) => options.onInteraction({
          key, value: { ...getListState(), ...expansion(item.order, expanded) },
        }) : undefined,
      };
      const measure = await prepareContainerMeasure(item.contents, item.size, context.lineage, instanceOptions);
      if (measure) instanceOptions.containerMeasured = true;
      return { ...item, rowKey, itemSelected, rowEnabled, measure, instanceOptions };
    }));
    const scrollLayout = await scroll;
    if (!current()) return group;
    const layoutSize = scrollLayout?.layoutSize ?? [width, height];
    let { items: laidOut, contentSize } = listPositions(measured, a, ...layoutSize, pageIndex);
    const [top, , left] = numbers(a.margin, [0, 0, 0, 0]);
    const paginated = a.layout === "pagination";
    if ((scrollLayout?.flags & 4) && !no(a.autoItemSize ?? a.autoResizeItem)) {
      const fitted = layoutSize.slice();
      if ((!a.layout || a.layout === "column") && contentSize[1] <= layoutSize[1]) fitted[0] += scrollLayout.reserved[0];
      if (a.layout === "row" && contentSize[0] <= layoutSize[0]) fitted[1] += scrollLayout.reserved[1];
      if (fitted.some((value, axis) => value !== layoutSize[axis])) {
        ({ items: laidOut, contentSize } = listPositions(measured, a, ...fitted, pageIndex));
      }
    }
    let listScroll;
    const revealClickedRow = ({ x, y, width, height }) => {
      if (revealOnClick) listScroll?.scrollToItem([x, y, width, height]);
    };
    const treeElements = new Map();
    const activeRow = doc.activeElement?.getAttribute("data-fairy-play-key");
    const tabRow = hierarchy && (laidOut.find((row) => row.rowEnabled && row.rowKey === activeRow) ??
      laidOut.find((row) => row.rowEnabled && row.itemSelected) ?? laidOut.find((row) => row.rowEnabled));
    const clickMode = numeric(a.clickToExpand);
    function shouldExpand(event, row, rowKey) {
      if (!row?.folder) return false;
      if (clickMode === 1) return true;
      if (clickMode !== 2 || event.type !== "click" || !event.detail) return false;
      const last = treeClick.last;
      const double = event.detail === 2 || event.detail === 1 && last?.key === rowKey && event.timeStamp - last.time < 450 &&
        Math.hypot(event.clientX - last.x, event.clientY - last.y) < 8;
      treeClick.last = !double && event.detail === 1 ? { key: rowKey, time: event.timeStamp, x: event.clientX, y: event.clientY } : undefined;
      return double;
    }
    const children = await Promise.all(laidOut.map(async (item) => {
      const size = [item.width, item.height];
      const { rowKey, itemSelected, rowEnabled, instanceOptions } = item;
      const selectable = rowEnabled && item.button && !item.common && canSelect;
      const child = await drawComponent(item.contents, size, context.lineage, instanceOptions);
      if (!child) return null;
      const transform = "translate(" + item.x + " " + item.y + ")";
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
          row.append(hitRectangle(...size, child), child);
          previewControl(row, rowKey, label, undefined, action);
        }
        row.setAttribute("role", "option");
        row.removeAttribute("aria-pressed");
        row.setAttribute("aria-selected", String(item.order === combo.index));
        row.setAttribute("data-fairy-option-value", attrsOf(item.item).name ?? "");
        return row;
      }
      if (rowEnabled && (item.button || hierarchy)) {
        const row = create("g", { transform });
        const treeNode = hierarchy?.[item.order];
        const label = (itemSelected ? item.values.selectedTitle : undefined) || item.values.title ||
          (treeNode && attrsOf(item.item).name) || t("Liste öğesi ", "List item ") + (item.order + 1);
        const action = selectable || treeNode || revealOnClick ? (event) => {
            const toggled = shouldExpand(event, treeNode, rowKey);
            const nextExpanded = toggled ? !(getListState()?.expanded?.[item.order] ?? treeNode.expanded) : undefined;
            revealClickedRow(item);
            if (!selectable) {
              if (toggled) instanceOptions.treeRow.setExpanded(nextExpanded);
              return;
            }
            const rows = new Set(multiple ? selectedRows : []);
            const first = liveRows ? listState.anchor : selected;
            const extend = multiple && event.shiftKey && first >= 0;
            if (multiple && event.shiftKey) {
              if (!rows.has(item.order)) {
                const start = extend ? Math.min(first, item.order) : item.order;
                const end = extend ? Math.max(first, item.order) : item.order;
                for (const candidate of visible) {
                  if (candidate?.button && !candidate.common && candidate.order >= start && candidate.order <= end) rows.add(candidate.order);
                }
              }
            } else if (multiple && (event.ctrlKey || event.metaKey || a.selectionMode === "multipleSingleClick")) {
              if (rows.has(item.order)) rows.delete(item.order);
              else rows.add(item.order);
            } else {
              rows.clear();
              rows.add(item.order);
            }
            const index = visibleIndex?.get(item.order) ?? item.order;
            const page = rows.has(item.order) ? controllerPages?.[index]?.id : undefined;
            changePage(context, a.selectionController, page, {
              key, value: {
                ...getListState(), ...(toggled ? expansion(item.order, nextExpanded) : {}),
                rows: [...rows], anchor: extend ? first : item.order, controllerPage: page ?? controllerPage,
              }
            });
          } : undefined;
        if (item.button) previewButton(row, {
          key: rowKey, label, checked: item.common ? undefined : itemSelected, child, contents: item.contents,
          size, context, instanceOptions, values: item.values, action,
        });
        else {
          row.append(hitRectangle(...size, child), child);
          previewControl(row, rowKey, label, undefined, action);
        }
        if (treeNode) {
          row.setAttribute("role", "treeitem");
          row.setAttribute("data-fairy-tree-row", item.order);
          row.setAttribute("tabindex", item === tabRow ? "0" : "-1");
          row.setAttribute("aria-level", treeNode.level + 1);
          row.removeAttribute("aria-pressed");
          if (treeNode.folder) row.setAttribute("aria-expanded", treeNode.expanded);
          if (selectable) row.setAttribute("aria-selected", String(itemSelected));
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
      if (rowNavigation && item.resource !== listTemplate) {
        child.setAttribute("data-fairy-list-item", item.item.key);
        child.prepend(hitRectangle(...size, child));
      }
      if (rowEnabled && revealOnClick) child.addEventListener("click", (event) => {
        if (responding() && !event.defaultPrevented) revealClickedRow(item);
      });
      return child;
    }));
    content.append(...children.filter(Boolean));
    if (scrollLayout) {
      const items = scrollLayout.flags & 2 ? laidOut.toSorted((a, b) => a.order - b.order)
        .map((item) => [item.x - left, item.y - top, item.width, item.height]) : [];
      listScroll = await scrollPane(group, content, key, scrollLayout, context, {
        contentSize, paginated, items, acceptsWheel: !playing || allowInteraction, revealItems: revealOnClick,
      });
    } else group.append(content);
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
    const { items: fitted } = listPositions(measured, { ...a, align: "left", vAlign: "top" }, ...listSize, 0);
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
      scrollKey, containerMeasured: true, budget: context.budget, comboPopup: { list: liveList, index: combo.index, select },
    });
    return scene && { scene, popupSize };
  }

  function previewComboHover(group, visual, hit, child, contents, size, context, instanceOptions) {
    if (instanceOptions.buttonState || ![...buttonPages(contents.root).values()].includes("over")) return;
    let inside = false;
    let hover;
    group.addEventListener("pointerenter", async () => {
      inside = true;
      hover ??= drawComponent(contents, size, context.lineage, { ...instanceOptions, buttonState: "over",
        allowInteraction: false, transient: true, budget: { entries: 4500 } });
      const state = await hover;
      if (inside && state && responding() && !group.hasAttribute("data-fairy-pressed")) {
        setComponentHitClip(hit, state);
        visual.replaceChildren(state);
      }
    });
    group.addEventListener("pointerleave", () => {
      inside = false;
      setComponentHitClip(hit, child);
      visual.replaceChildren(child);
    });
  }

  async function previewComboBox(group, { key, label, child, contents, size, context, instanceOptions, values, combo }) {
    const open = openCombo === key;
    const hit = hitRectangle(...size, child);
    group.append(hit);
    const visual = create("g");
    visual.append(child);
    group.append(visual);
    previewControl(group, key, label, undefined, () => {
      group.focus?.({ preventScroll: true });
      playSound(values.sound, numeric(values.volume, 100) / 100, contents.root);
      options.onInteraction({ key: comboPopupKey, value: open ? null : key });
    });
    group.setAttribute("aria-haspopup", "listbox");
    group.setAttribute("aria-expanded", String(open));
    if (!open) {
      previewComboHover(group, visual, hit, child, contents, size, context, instanceOptions);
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
    const popup = create("g", { id: nextId(), role: "listbox", "aria-label": label });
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
    const dismiss = () => options.onInteraction({ key: comboPopupKey, value: null });
    art.addEventListener("click", (event) => {
      if (responding() && !trigger.contains(event.target) && !element.contains(event.target)) dismiss();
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
      if (press.key === key && press.path === path) return press;
    }
  }

  function trackButtonPress(button, input, keyboard) {
    const view = doc.defaultView;
    if (!view || buttonPresses.has(input)) return;
    const listeners = new AbortController();
    const press = {
      key: button.key, path: button.path, common: button.common,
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
      const target = runtime?.buttonPresses === buttonPresses && runtime.buttonTargets.get(button.key);
      if (!target || target.path !== press.path) return;
      target.update();
      if (event.defaultPrevented) return;
      if (event.type === "keyup" && event.target.closest?.("[data-fairy-play-key]") === target.group) {
        event.preventDefault();
        target.activate(event);
      }
      if (event.type !== "pointerup" || !event.isTrusted || mount.hasPointerCapture?.(input)) return;
      const hit = doc.elementFromPoint ? doc.elementFromPoint(event.clientX, event.clientY) : event.target;
      if (hit?.closest?.("[data-fairy-play-key]") !== target.group) return;
      // A native click is tied to the old SVG element. Dispatch against the release hit instead.
      const { clientX, clientY, screenX, screenY, altKey, ctrlKey, metaKey, shiftKey } = event;
      hit.dispatchEvent(new view.MouseEvent("click", {
        bubbles: true, cancelable: true, detail: 1, clientX, clientY, screenX, screenY, altKey, ctrlKey, metaKey, shiftKey,
      }));
    };
    view.addEventListener(keyboard ? "keyup" : "pointerup", finish, capture);
    if (!keyboard) view.addEventListener("pointercancel", finish, capture);
    view.addEventListener("blur", finish, capture);
    button.update();
  }

  function previewControl(group, key, label, checked, action, setPressed, button) {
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
      if (button) trackButtonPress(button, event.key, true);
      else setPressed?.(true);
    });
    if (button) {
      group.setAttribute("data-fairy-button-template", button.path);
      group.addEventListener("pointerdown", (event) => {
        if (accepts(event) && event.button === 0 && event.isPrimary !== false) trackButtonPress(button, event.pointerId, false);
      });
      return;
    }
    group.addEventListener("keyup", (event) => {
      if (!accepts(event) || ![" ", "Enter"].includes(event.key)) return;
      event.preventDefault();
      setPressed?.(false);
      action?.(event);
    });
    if (!setPressed) return;
    let heldPointers;
    group.addEventListener("pointerdown", (event) => {
      if (!accepts(event) || event.button !== 0 || event.isPrimary === false) return;
      if (heldPointers) { heldPointers.add(event.pointerId); return; }
      heldPointers = new Set([event.pointerId]);
      const listeners = new AbortController();
      const capture = { capture: true, signal: listeners.signal };
      const finish = (up) => {
        if (up.type === "blur" ? up.target !== doc.defaultView : !heldPointers.delete(up.pointerId) || heldPointers.size) return;
        listeners.abort();
        heldPointers = undefined;
        setPressed(false);
      };
      for (const type of ["pointerup", "pointercancel", "blur"]) doc.defaultView?.addEventListener(type, finish, capture);
      setPressed(true);
    });
    group.addEventListener("blur", () => { if (!heldPointers) setPressed(false); });
  }

  function previewRangeControl(scene, range, context, size, grip, barTravel, label) {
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
    const dragAxis = barTravel[0] ? 0 : 1;
    scene.setAttribute("aria-orientation", dragAxis === 0 ? "horizontal" : "vertical");
    scene.style.touchAction = "none";
    if (range.changeOnClick) {
      scene.style.cursor = "pointer";
      scene.prepend(hitRectangle(...size, scene));
    }
    if (grip) {
      grip.style.cursor = "grab";
      grip.prepend(create("rect", { width: context.rangeGrip.geometry.width, height: context.rangeGrip.geometry.height,
        fill: "transparent", "pointer-events": "all" }));
    }
    const settled = (value) => clamp(range.wholeNumbers ? roundToEven(value) : value, min, max);
    const fromFraction = (fraction) => settled(min + (max - min) * Math.fround(clamp(fraction, 0, 1)));
    const save = (value) => options.onInteraction({ key, value });
    scene.addEventListener("keydown", (event) => {
      if (!responding() || event.target !== scene || event.defaultPrevented) return;
      const step = range.wholeNumbers ? 1 : (max - min) / 100;
      const amounts = { ArrowLeft: -step, ArrowDown: -step, ArrowRight: step, ArrowUp: step, PageDown: -step * 10, PageUp: step * 10 };
      if (event.key !== "Home" && event.key !== "End" && !Object.hasOwn(amounts, event.key)) return;
      event.preventDefault();
      const value = event.key === "Home" ? min : event.key === "End" ? max : settled(range.value + amounts[event.key]);
      if (value !== range.value) save(value);
    });
    scene.addEventListener("pointerdown", (event) => {
      if (!responding() || event.button !== 0 || event.isPrimary === false || event.defaultPrevented || !grip ||
          event.target?.closest?.("[data-fairy-play-key]") !== scene || previewSliderDrags.has(mount)) return;
      const onGrip = grip.contains(event.target);
      const axis = onGrip ? dragAxis : barTravel[1] ? 1 : 0;
      const travel = barTravel[axis];
      if (!travel || !onGrip && !range.changeOnClick) return;
      const transform = (onGrip ? scene : grip).getScreenCTM?.()?.inverse();
      if (!transform) return;
      const coordinate = (pointer) => Math.fround(axis === 0 ? transform.a * pointer.clientX + transform.c * pointer.clientY + transform.e
        : transform.b * pointer.clientX + transform.d * pointer.clientY + transform.f);
      const origin = coordinate(event);
      if (!Number.isFinite(origin)) return;
      event.preventDefault();
      scene.focus?.({ preventScroll: true });
      const sign = range.reverse ? -1 : 1;
      if (!onGrip) {
        const dimension = axis === 0 ? context.rangeGrip.geometry.width : context.rangeGrip.geometry.height;
        const value = fromFraction(range.percent + sign * (origin - dimension / 2) / travel);
        if (value !== range.value) save(value);
        return;
      }

      // Capture on the mount so refreshing the slider SVG during a drag cannot detach its pointer handlers.
      const pointerId = event.pointerId;
      const window = doc.defaultView;
      const listeners = new AbortController();
      let pending = range.value;
      let sent = pending;
      let frame;
      const flush = () => {
        frame = undefined;
        if (pending === sent) return;
        sent = pending;
        save(pending);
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
      previewSliderDrags.set(mount, { owner: playOwner, session: options.playSession, cancel: () => finish(false) });
      const listenerOptions = { signal: listeners.signal };
      mount.addEventListener("pointermove", (pointer) => {
        if (pointer.pointerId !== pointerId) return;
        const position = coordinate(pointer);
        if (!Number.isFinite(position)) return;
        pending = fromFraction(range.percent + sign * (position - origin) / travel);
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
    const observed = observedButtons.get(key);
    if (["up", "over", "down", "selectedOver", "disabled", "selectedDisabled"].includes(observed)) return observed;
    if (heldButton(key, path)?.common) return idle === "disabled" || idle === "selectedDisabled" ? "selectedDisabled" : "down";
    if (buttonHover.has(key) && idle !== "disabled" && idle !== "selectedDisabled" && [...buttonPages(root).values()].includes("over")) {
      return checked ? "selectedOver" : "over";
    }
    return idle;
  }

  const buttonEffectDown = (state) => ["down", "selectedOver", "selectedDisabled"].includes(state);

  function previewButton(group, { key, label, checked, action, child, contents, size, hitSize = size, context, instanceOptions, idleState, values }) {
    const hit = hitRectangle(...hitSize, child);
    group.append(hit);
    const visual = create("g", { "pointer-events": "none" });
    group.append(visual);
    visual.append(child);
    const amount = clamp(numeric(values.downEffectValue, 1), 0, 4);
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
    const initialPage = nextControllers.get(scope)?.state.get("button") ?? pageFor(initial);
    const appearanceKey = (page, name) => values.downEffect === "dark" ? JSON.stringify([page, buttonEffectDown(name)]) : page;
    const initialAppearance = appearanceKey(initialPage, initial);
    const description = scope === "root" ? metadata.controllers.find(({ name }) => name === "button") : undefined;
    const buttonController = nodesOf(contents.root, "controller").find((entry) => attrsOf(entry).name === "button");
    const actions = nodesOf(buttonController, "action").filter((entry) => attrsOf(entry).type === "play_transition");
    const variants = new Map();
    const keepControls = Boolean(instanceOptions.treeRow?.setExpanded && child.querySelector("[data-fairy-play-key]"));
    let state = initial, page = initialPage;
    let artwork = initialAppearance;
    let pressed = Boolean(!context.transient && heldButton(key, contents.path));
    let nestedPress, pendingAppearance;
    group.dataset.fairyButtonState = state;
    if (pressed) group.setAttribute("data-fairy-pressed", "");
    effect(buttonEffectDown(state));

    const display = (appearance, selectedArtwork) => {
      if (!responding() || artwork !== selectedArtwork || !appearance) return;
      if (nestedPress) {
        pendingAppearance = [appearance, selectedArtwork];
        return;
      }
      setComponentHitClip(hit, appearance);
      visual.replaceChildren(appearance);
    };
    if (keepControls) group.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || nestedPress || !visual.contains(event.target) ||
          event.target.closest("[data-fairy-play-key]") === group) return;
      const listeners = nestedPress = new AbortController();
      const capture = { capture: true, signal: listeners.signal };
      const finish = (up) => {
        if (up.type === "blur" ? up.target !== doc.defaultView : up.pointerId !== event.pointerId) return;
        listeners.abort();
        nestedPress = null;
        const next = pendingAppearance;
        pendingAppearance = null;
        if (next) doc.defaultView.setTimeout(() => display(...next), 0);
      };
      for (const type of ["pointerup", "pointercancel", "blur"]) doc.defaultView.addEventListener(type, finish, capture);
    }, true);

    function showState(next, trigger = true) {
      if (!responding() || state === next) return;
      const before = page, after = pageFor(next);
      state = next;
      page = after;
      artwork = appearanceKey(after, next);
      group.dataset.fairyButtonState = state;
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
      if (selectedArtwork === initialAppearance) { display(child, selectedArtwork); return; }
      if (!variants.has(selectedArtwork)) {
        variants.set(selectedArtwork, drawComponent(contents, size, context.lineage, {
          ...instanceOptions, buttonState: next, allowInteraction: keepControls, transient: true, budget: { entries: 4500 }
        }).catch(() => null));
      }
      variants.get(selectedArtwork).then((variant) => display(variant, selectedArtwork));
    }

    const update = (trigger = true) => {
      if (pressed && !commonButton) return;
      const next = pressed ? (disabled ? "selectedDisabled" : "down") : liveButtonState(contents.root, key, checked, idle, contents.path);
      showState(next, trigger);
    };
    const button = context.transient ? undefined : {
      key, path: contents.path, common: commonButton, group, activate,
      update(trigger) {
        const active = Boolean(heldButton(key, contents.path));
        if (pressed !== active) group.toggleAttribute("data-fairy-pressed", active);
        pressed = active;
        update(trigger);
      },
    };
    if (button) buttonTargets.set(key, button);
    previewControl(group, key, label, checked, activate, (active) => {
      if (!responding() || pressed === active) return;
      pressed = active;
      group.toggleAttribute("data-fairy-pressed", active);
      update();
    }, button);
    if (disabled || !authoredPages.has("over")) return;
    const control = { group, update };
    hoverControls.set(group, control);
    hoverTargets.set(key, control);
  }

  function svgMatrix(values) {
    return "matrix(" + values.join(" ") + ")";
  }

  function objectGeometry(a, box, safeScale) {
    const [x, y, width, height] = box;
    const [px, py] = numbers(a.pivot, [0, 0]).map((axis, index) => axis * box[index + 2]);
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
    const left = x + shakeX + px;
    const top = y + shakeY + py;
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

  async function drawEntry(entry, context) {
    const { node, a, geometry, resource } = entry;
    const { width, height, transform } = geometry;
    const key = context.scrollKey + "/" + node.key;
    const scrollParts = context.scrollBar?.parts;
    const scrollArrow = scrollParts?.get("arrow1")?.entry === entry ? -1 : scrollParts?.get("arrow2")?.entry === entry ? 1 : 0;
    const scrollLabel = scrollArrow && (scrollArrow < 0 ? t("Geri kaydır", "Scroll back") : t("İleri kaydır", "Scroll forward"));
    const allowInteraction = context.allowInteraction && entry !== context.rangeGrip && entry !== scrollParts?.get("grip")?.entry && entry.shown &&
      !no(a.touchable) && !entry.groupInactive && width > 0 && height > 0;
    const alpha = context.alpha * entry.alpha;
    // A FairyGUI container gives its alpha to each drawable before they overlap.
    const childContainer = entry.child || node.tag === "list" || node.tag === "tree";
    const group = create("g", { transform, opacity: (childContainer ? 1 : alpha) * (entry.shown ? 1 : .33) });
    const noteScope = entry.child && context.noteScope && entry.raw.id && resource?.key
      ? [...context.noteScope, [entry.raw.id, resource.key]] : undefined;
    if (["multiply", "screen", "overlay", "darken", "lighten", "difference"].includes(a.blend)) group.style.mixBlendMode = a.blend;
    // A Loader with a component URL keeps the native image filter on its bitmap slot.
    const colorMatrix = entry.image || entry.movie || node.tag === "loader" && entry.child ? null : fairyColorMatrix(a);
    let gray = false;
    if (flag(a.grayed) && !entry.image && !entry.movie) {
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
      const instanceOptions = {
        instance: node,
        parentController: context.state,
        parentChoices: context.choices,
        selected: state,
        controllerOverrides: context.nested.get(entry.raw.id),
        nestedMotion: context.childMotion?.get(node.key),
        props,
        scrollKey: key,
        safeChildren: entry.safeChildren,
        buttonState,
        allowInteraction,
        ancestorAlpha: context.alpha,
        alpha: entry.alpha,
        containerMeasured: Boolean(entry.containerFit),
        budget: context.budget,
        transient: context.transient,
        noteScope
      };
      const child = await drawComponent(entry.child, size, context.lineage, instanceOptions);
      const childHit = componentHitClips.get(child);
      if (childHit) componentHitClips.set(group, childHit);
      if (child && allowInteraction && type === "Button") {
        previewButton(group, {
          key, label: scrollArrow ? scrollLabel : (checked ? values.selectedTitle : undefined) || values.title || a.name || t("Düğme", "Button"),
          checked: mode === "Common" ? undefined : checked, child, contents: entry.child, size, context, instanceOptions, idleState, values,
          action() {
            if (scrollArrow) {
              context.scrollBar.step(scrollArrow);
              return;
            }
            const choices = context.choices.get(values.controller);
            const relatedIndex = choices?.findIndex((choice) => choice.id === values.page) ?? -1;
            if (mode === "Common") {
              changePage(context, values.controller, values.page);
              return;
            }
            if (no(values.changeStateOnClick) || mode === "Radio" && checked) return;
            const next = mode === "Check" ? !checked : true;
            const page = next ? values.page : choices?.[relatedIndex > 0 ? 0 : 1]?.id;
            if (relatedIndex >= 0) changePage(context, values.controller, page);
            else options.onInteraction({ key, value: next });
          }
        });
      } else if (child && allowInteraction && combo && values.dropdown) {
        await previewComboBox(group, { key, label: values.title || a.name || t("Açılır kutu", "Combo box"), child,
          contents: entry.child, size, context, instanceOptions, values, combo });
      } else if (child) group.append(child);
    } else if (node.tag === "loader" && entry.child) {
      const fitted = fitLoader(a, width, height, entry.natural);
      const resize = flag(a.useResize);
      const childAttrs = attrsOf(entry.child.root);
      const size = resize ? limitedSize([fitted.width, fitted.height], childAttrs.restrictSize) : entry.natural;
      const [sx, sy] = resize ? [1, 1] : [fitted.scaleX, fitted.scaleY];
      const child = await drawComponent(entry.child, size, context.lineage, {
        scrollKey: key, safeChildren: entry.safeChildren, allowInteraction, ancestorAlpha: alpha,
        budget: context.budget, transient: context.transient, noteScope
      });
      if (child) {
        const [px, py] = flag(childAttrs.anchor) ? numbers(childAttrs.pivot, [0, 0]) : [0, 0];
        const xy = [fitted.x - px * size[0] * sx, fitted.y - py * size[1] * sy];
        const scale = resize ? "" : " scale(" + [sx, sy].join(" ") + ")";
        const placement = create("g", { transform: "translate(" + xy.join(" ") + ")" + scale });
        placement.append(child);
        group.append(placement);
      }
    } else if (entry.movie) {
      group.append(drawMovie(entry, width, height, !context.transient, key));
    } else if (entry.image && entry.natural.every(Boolean)) {
      const href = hrefFor(resource, node);
      const { x, y, width: w, height: h } = node.tag === "loader" ? fitLoader(a, width, height, entry.natural)
        : { x: 0, y: 0, width, height };
      const method = imageFillMethod(a.fillMethod);
      const amount = clamp(numeric(a.fillAmount, 100) / 100, 0, 1);
      if (w > 0 && h > 0 && (!method || amount > 0)) {
        const positioning = create("g", { transform: "translate(" + [x, y].join(" ") + ")" });
        positioning.append(picture(resource, href, entry.natural, w, h, a, Boolean(method)));
        if (method && amount < 1) clipImageFill(positioning, a, method, amount, w, h);
        group.append(positioning);
      }
    } else if (entry.text) {
      group.append(allowInteraction && inputText(node, a) ? drawInput(entry, width, height, key) : drawText(entry));
    } else if (node.tag === "graph") {
      const graph = graphicShape(create, a, width, height);
      if (graph) group.append(graph);
    } else if (node.tag === "list" || node.tag === "tree") {
      group.append(await drawList(entry, width, height, { ...context, allowInteraction, alpha }));
    } else if (node.tag === "loader3d" || node.tag === "loader3D") {
      group.append(placeholder(width, height));
      if (a.url) issue("loader3d-preview", t("3B kaynak tuvalde oynatılamıyor: ", "3D resource playback is unavailable on the canvas: ") + a.url, node);
    } else if (node.tag !== "group" && (node.tag !== "loader" || a.url)) {
      issue("resource", t("Kaynak önizlenemiyor: ", "Resource cannot be previewed: ") + (a.url || a.fileName || a.name || node.tag), node);
      group.append(placeholder(width, height));
    }
    if (colorMatrix || gray) filterContents(group, composeColorMatrices(colorMatrix, tintMatrix(undefined, gray)));
    if (group.childElementCount && (!childContainer || colorMatrix || group.style.mixBlendMode)) {
      const stroke = Math.max(0, numeric(a.stroke ?? a.strokeSize), node.tag === "graph" ? numeric(a.lineSize, 1) / 2 : 0);
      paintPadding.set(group, childContainer || entry.movie ? null : stroke);
    }
    if (allowInteraction && scrollArrow) {
      group.setAttribute("data-fairy-scrollbar-arrow", a.name);
      if (!group.hasAttribute("data-fairy-play-key")) {
        group.prepend(hitRectangle(width, height, group));
        previewControl(group, key, scrollLabel, undefined, () => context.scrollBar.step(scrollArrow));
      }
    }
    return group;
  }

  function setupComponent(root, instanceOptions, top) {
    const instance = instanceOptions.instance;
    const inspected = extensionProps(root, instance, instanceOptions.selected, instanceOptions.parentController, instanceOptions.props,
      instanceOptions.parentChoices);
    const inputs = pairMap(attrsOf(instance).controllers ?? attrsOf(instance).controller);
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
    if (instanceOptions.treeRow) {
      const { expanded, folder } = instanceOptions.treeRow;
      for (const [name, index] of [["expanded", Number(expanded)], ["leaf", Number(!folder)]]) {
        const controller = nodesOf(root, "controller").find((node) => attrsOf(node).name === name);
        const id = [...pairMap(attrsOf(controller).pages).keys()][index];
        if (id !== undefined && (!inputs.has(name) || name === "expanded" && folder)) inputs.set(name, id);
      }
    }
    if (["Slider", "ProgressBar"].includes(inspected.type) && (!top || playing)) {
      const selection = playing ? options.interactions?.get(top ? "root:slider" : instanceOptions.scrollKey) : undefined;
      inspected.range = rangeControl(inspected.type, inspected.values, instance, selection);
      inspected.content.set("title", { text: inspected.range.title });
    }
    for (const property of nodesOf(instance, "property")) {
      const a = attrsOf(property);
      const field = a.propertyId === "0" ? "text" : a.propertyId === "1" ? "icon" : "";
      if (a.target && field) inspected.content.set(a.target, { ...inspected.content.get(a.target), [field]: a.value });
    }
    const observed = observedControllers.get(instanceOptions.scrollKey ?? "root");
    const resolved = observed && new Map(observed);
    // Hover and press can redraw a button between full renders, so use its current appearance.
    if (resolved && instanceOptions.buttonState && inputs.has("button")) resolved.set("button", inputs.get("button"));
    // Restore the observed result without firing the actions that originally produced it.
    const context = resolved
      ? controllerState(root, inputs, branch, resolved, inputs, undefined, cfg.CustomProperties ?? {})
      : controllerState(root, inputs, branch, instanceOptions.previousPages, instanceOptions.previousInputs,
        instanceOptions.controllerOverrides, cfg.CustomProperties ?? {}, top && !instanceOptions.transient ? options.controllerSteps : undefined,
        instanceOptions.previousNested);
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

  async function timelineTracks(root, path, context, top) {
    const definitions = top || playing ? await transitionModels(root, path) : transitionsOf(root);
    const tracks = new Map();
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
      for (const sample of observedFrames.get(context.scrollKey) ?? []) {
        const transition = definitions.find(({ name }) => name === sample.name);
        if (transition) frames = [...frames, { ...sample, transition }];
      }
    } else if (playing && (definitions.length || context.actions.length)) {
      const scope = context.scrollKey;
      const previous = previousMotion?.get(scope);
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
    function addFrame(frame) {
      if (frame.cycle > 0) {
        const duration = frame.transition.duration;
        addFrame({ ...frame, time: duration, cycle: 0, active: false, began: frame.began - duration });
      }
      own.push(frame);
      for (const nested of nestedFrames(frame)) {
        if (nested.targetKey === undefined) addFrame(nested);
        else {
          if (!child.has(nested.targetKey)) child.set(nested.targetKey, []);
          child.get(nested.targetKey).push(nested);
        }
      }
    }
    for (const frame of frames) addFrame(frame);
    context.childMotion = child;
    for (const { transition, time, active, began, manual } of own.sort((a, b) => (a.began ?? 0) - (b.began ?? 0))) {
      const byTarget = new Map();
      for (const item of transition.items) {
        if (item.cue) continue;
        const target = item.target ?? "";
        if (!byTarget.has(target)) byTarget.set(target, []);
        byTarget.get(target).push(item);
      }
      for (const [target, items] of byTarget) {
        if (!tracks.has(target)) tracks.set(target, []);
        tracks.get(target).push({ time, items, active, began, manual, locked: Boolean(active && transition.ignoreDisplayController) });
      }
    }
    return tracks;
  }

  async function drawComponent(contents, viewSize, lineage, instanceOptions) {
    const { root, path } = contents;
    const top = !lineage.length;
    if (!current()) return null;
    if (lineage.includes(path) || lineage.length >= 25) {
      issue("component-cycle", t("Bileşen döngüsü veya iç içe bileşen sınırı: ", "Circular component reference or nesting limit: ") + path, root);
      return null;
    }
    const { inspected, context } = setupComponent(root, playComponentOptions(root, instanceOptions, top), top);
    if (playing && inspected.type === "Button" && inspected.values.downEffect === "dark") {
      const state = instanceOptions.buttonState ?? (inspected.checked ? "down" : "up");
      const value = buttonEffectDown(state) ? clamp(numeric(inspected.values.downEffectValue, .8), 0, 1) : 1;
      context.buttonShade = "#" + Math.round(value * 255).toString(16).padStart(2, "0").repeat(3);
    }
    context.lineage = [...lineage, path];
    context.scrollKey = instanceOptions.scrollKey ?? "root";
    context.noteScope = top && !playing && !measureFrom && typeof onSelect === "function" ? [] : instanceOptions.noteScope;
    context.allowInteraction = playing && instanceOptions.allowInteraction !== false;
    context.budget = instanceOptions.budget ?? budget;
    context.transient = instanceOptions.transient;
    context.nestedMotion = instanceOptions.nestedMotion;
    context.comboPopup = instanceOptions.comboPopup;
    context.scrollBar = instanceOptions.scrollBar;
    context.treeRow = instanceOptions.treeRow;
    if (!context.transient && (playing || controllerView)) {
      const saved = { state: context.state, inputs: context.inputs, nested: context.nested };
      if (playing) nextControllers.set(context.scrollKey, saved);
      else {
        if (top) nextEdit = saved;
        if (saved.state.size) nextEditObservation.set(context.scrollKey, { state: saved.state });
      }
    }
    const source = numbers(attrsOf(root).size, viewSize);
    context.sourceSize = source;
    const tracks = await timelineTracks(root, path, context, top);
    if (!current()) return null;
    const ownerTracks = tracks.get("");
    const ownAlpha = instanceOptions.alpha ?? (top ? numeric(attrsOf(root).alpha, 1) : 1);
    let ownerMotion;
    if (ownerTracks) {
      ownerMotion = { ...attrsOf(root), alpha: ownAlpha, size: viewSize.join(","), xy: "0,0" };
      useTransitionTracks(ownerMotion, ownerTracks, root, { ownerSize: viewSize, ownerTarget: true, ownerBasePosition: [0, 0], targetType: "component" });
      viewSize = limitedSize(numbers(ownerMotion.size, viewSize), ownerMotion.restrictSize);
    }
    context.alpha = (instanceOptions.ancestorAlpha ?? 1) * clamp(numeric(ownerMotion?.alpha, ownAlpha), 0, 1);
    const children = nodesOf(nodeOf(root, "displayList"));
    context.relationTargets = siblingRelationTargets(children);
    const allowed = Math.max(0, context.budget.entries);
    context.budget.entries -= children.length;
    if (children.length > allowed) issue("preview-limit", t("Önizleme öğe sınırına ulaşıldı.", "Preview element limit reached."), root);
    const entries = (await Promise.all(children.slice(0, allowed).map((node) => {
      if (!tags.has(node.tag)) {
        issue("element-type", t("Önizlenemeyen öğe türü: ", "Element type cannot be previewed: ") + node.tag, node);
        return null;
      }
      return recognize(node, path, context, inspected.content, top, tracks.get(attrsOf(node).id), viewSize);
    }))).filter(Boolean);
    if (!current()) return null;
    const indentEntry = context.treeRow && ((entry) => resizeTreeIndent(context.treeRow, entry));
    if (!instanceOptions.containerMeasured) viewSize = sizeFromContainerRelations(root, entries, source, viewSize, issue, reflowLayout, [], indentEntry);
    const { range } = inspected;
    const bars = range && ["bar", "bar_v"].map((name) => entries.find((entry) => entry.a.name === name));
    if (range?.type === "Slider") context.rangeGrip = entries.find((entry) => entry.a.name === "grip");
    const movieIndicator = range?.type === "ProgressBar" && entries.find((entry) => entry.node.tag === "movieclip" && entry.a.name === "ani");
    if (movieIndicator) movieIndicator.a.frame = roundToEven(Math.fround(range.percent * 100));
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
    const byId = resolveRelations(entries, source, viewSize, issue, reflowLayout, finishEntry);
    const a = attrsOf(root);
    if (top) for (const entry of entries) {
      const id = entry.raw.id;
      entry.shown = options.objectVisibility?.get(id)?.visible ??
        (entry.shown && (id === a.mask || !options.hiddenIds?.has(id)));
    }
    for (const entry of entries) {
      const ancestorIds = new Set();
      let group = byId.get(entry.raw.group);
      entry.alpha = clamp(numeric(entry.a.alpha, 1), 0, 1);
      while (group && !ancestorIds.has(group.raw.id)) {
        ancestorIds.add(group.raw.id);
        entry.attached = entry.attached && group.attached;
        entry.shown = entry.shown && group.shown;
        if (no(group.a.touchable)) entry.groupInactive = true;
        entry.alpha *= clamp(numeric(group.a.alpha, 1), 0, 1);
        const oldXY = numbers(group.raw.xy, [0, 0]);
        const newXY = numbers(group.a.xy, oldXY);
        entry.box[0] += newXY[0] - oldXY[0];
        entry.box[1] += newXY[1] - oldXY[1];
        group = byId.get(group.raw.group);
      }
    }
    const editorLayout = top && !playing && typeof onSelect === "function"
      ? new Map(entries.map((entry) => [entry, entry.box.slice()])) : null;
    if (top || instanceOptions.safeChildren) applySafeArea(entries, byId);
    const editorChrome = top && !playing && typeof onSelect === "function";
    const owner = ownerMotion ?? a;
    const ownerGeometry = objectGeometry(owner, [...numbers(ownerMotion?.xy, [0, 0]), ...viewSize]);
    const ownerMatrix = ownerMotion || ownerGeometry.skewed ? ownerGeometry.matrix : null;
    const ownerColorMatrix = fairyColorMatrix(owner);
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
          size[axis] = Math.floor(state.fraction * track.box[axis + 2]);
          resizeBox(grip.node, grip.a, grip.box, limitedSize(size, grip.a.restrictSize));
        }
      }
    }
    for (const entry of entries) entry.geometry = objectGeometry(entry.a, entry.box, entry.safeScale);
    if (top && !context.transient) {
      metadata.containerSize = viewSize.slice();
      // A shrinking Play component can still draw fading children inside the original frame.
      const frameSize = playing ? size.map((extent, axis) => Math.max(extent, viewSize[axis])) : viewSize;
      if (!ownerMotion && !options.device && !options.size && !safeArea &&
          frameSize.some((extent, axis) => extent !== size[axis])) {
        metadata.size = metadata.physicalSize = frameSize;
        art.setAttribute("viewBox", "0 0 " + frameSize.join(" "));
        art.setAttribute("width", frameSize[0]);
        art.setAttribute("height", frameSize[1]);
      }
      metadata.elements = entries.map((entry) => {
        const [x, y, width, height] = entry.box;
        const saved = entry.source;
        const layout = editorLayout?.get(entry);
        const textMode = textTags.has(entry.node.tag) ? entry.a.autoSize || "both" : undefined;
        return {
          key: entry.node.key, id: entry.raw.id ?? "", name: entry.raw.name ?? "",
          tag: entry.node.tag, visible: entry.shown, bounds: { x, y, width, height },
          ...(entry.intrinsicSize ? { intrinsicSize: entry.intrinsicSize.slice() } : {}),
          ...(layout ? { sourceBounds: { x: saved[0], y: saved[1], width: saved[2], height: saved[3] },
            layoutBounds: { x: layout[0], y: layout[1], width: layout[2], height: layout[3] },
            editTransform: {
              matrix: inOwnerFrame(ownerMatrix, entry.geometry.matrix),
              owner: ownerMatrix?.slice(0, 4) ?? [1, 0, 0, 1], placement: entry.safePlacement ?? [1, 1],
              pivot: entry.raw.pivot, anchor: entry.raw.anchor, restrictSize: entry.raw.restrictSize,
              aspect: flag(entry.raw.aspect),
              fixedSize: entry.node.tag === "group" || entry.node.tag === "loader" && flag(entry.a.autoSize) || textMode === "both",
              fixedHeight: textMode === "height",
            } } : {}),
          visualBounds: visualBounds(entry.geometry, ownerMatrix)
        };
      });
    }
    if (top && measureFrom) return null;
    const scene = create("g");
    if (flag(a.bgColorEnabled) && a.bgColor) {
      const background = create("rect", { width: viewSize[0], height: viewSize[1], fill: paint(a.bgColor, "transparent"), opacity: context.alpha });
      if (editorChrome) applyColorMatrix(background, ownerColorMatrix);
      paintPadding.set(background, 0);
      scene.append(background);
    }
    const drawingOrder = entries.slice();
    for (const controller of nodesOf(root, "controller").filter((node) => flag(attrsOf(node).autoRadioGroupDepth))) {
      const name = attrsOf(controller).name;
      let last = -1, selected = -1;
      drawingOrder.forEach((entry, index) => {
        if (entry.node.tag !== "component" || !entry.child) return;
        const { values, type, checked } = extensionProps(entry.child.root, entry.node, undefined, context.state, entry.componentProps);
        if (type !== "Button" || values.controller !== name) return;
        last = index;
        if (checked) selected = index;
      });
      if (selected >= 0 && selected < last) [drawingOrder[selected], drawingOrder[last]] = [drawingOrder[last], drawingOrder[selected]];
    }
    const images = await Promise.all(drawingOrder.map(async (entry) => {
      const key = entry.node.key;
      const editing = editorChrome;
      const selected = editing && (selection === key || selection?.has?.(key));
      const hiddenPreview = top && options.showHidden && !entry.shown && options.objectVisibility?.get(entry.raw.id)?.visible !== false;
      const groupOnly = entry.node.tag === "group";
      if (!entry.shown && !hiddenPreview || groupOnly && !editing) return null;
      const visual = await drawEntry(entry, context);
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
      if (editing && entry.raw.id !== a.mask) filterContents(visual, ownerColorMatrix);
      let group = visual;
      if (editing && key !== undefined && entry.raw.id !== a.mask) {
        // The artwork and controls share a transform, while only the artwork uses native opacity and filters.
        group = create("g", { transform: entry.geometry.transform });
        visual.removeAttribute("transform");
        group.append(visual);
        const [, , width, height] = entry.box;
        const childRoot = attrsOf(entry.child?.root);
        const type = entry.node.tag === "component" ? childRoot.extention ?? childRoot.extension ?? "Component" : isTreeList(entry.node) ? "GTree" : ({
          list: "GList", tree: "GTree", group: "Group", image: "Image", loader: "Loader",
          text: "Text", richtext: "RichText", inputtext: "InputText", movieclip: "MovieClip", graph: "Graph",
        })[entry.node.tag] ?? entry.node.tag;
        group.setAttribute("data-fairy-key", key);
        if (entry.raw.id) group.setAttribute("data-fairy-object-id", entry.raw.id);
        group.setAttribute("data-fairy-type", type);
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
        group.addEventListener("click", (event) => { if (current()) onSelect(key, event.shiftKey); });
        group.addEventListener("dblclick", (event) => {
          if (!current() || event.shiftKey || event.altKey) return;
          const row = event.target.closest?.("[data-fairy-list-item]");
          onOpen?.(row && group.contains(row) ? row.dataset.fairyListItem : key);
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
      return { entry, group };
    }));
    if (!current()) return null;
    const maskEntry = a.mask ? images.find((item) => item?.entry.raw.id === a.mask) : undefined;
    const layer = create("g");
    const clips = ["hidden", "scroll"].includes(a.overflow);
    const reverseMask = flag(a.reversedMask);
    let rootHit;
    if (maskEntry) {
      const id = nextId();
      const geometry = { x: 0, y: 0, width: viewSize[0], height: viewSize[1] };
      const mask = create("mask", { id, "mask-type": "alpha", maskUnits: "userSpaceOnUse", ...geometry });
      const filterId = nextId();
      const filter = create("filter", { id: filterId, filterUnits: "userSpaceOnUse", ...geometry });
      // FairyGUI's stencil shader accepts fragments with alpha at least 0.001.
      const coverage = create("feComponentTransfer", { in: "SourceAlpha", result: "coverage" });
      coverage.append(create("feFuncA", { type: "discrete", tableValues: "0" + " 1".repeat(999) }));
      filter.append(coverage);
      if (reverseMask) {
        filter.append(
          create("feFlood", { "flood-color": "#fff", result: "full" }),
          create("feComposite", { in: "full", in2: "coverage", operator: "out" })
        );
      }
      const stencil = create("g", { filter: "url(#" + filterId + ")" });
      stencil.append(maskEntry.group);
      mask.append(stencil);
      defs.append(filter, mask);
      layer.setAttribute("mask", "url(#" + id + ")");
      const { entry } = maskEntry;
      if (entry.shown && ["graph", "image"].includes(entry.node.tag)) {
        const outline = maskOutline(entry);
        const hit = maskHitClip(outline, entry.geometry, viewSize, reverseMask);
        const fill = entry.a.fillColor === "none" ? 0 : colorChannels(entry.a.fillColor)?.[3] ?? 1;
        const filledGraph = entry.node.tag === "graph" && context.alpha * entry.alpha * fill >= .001 && !numeric(csv(entry.a.corner)[0]);
        applyMaskHitClip(layer, hit, !reverseMask || filledGraph);
        const [top, , left] = numbers(a.margin, [0, 0, 0, 0]);
        // Clipped or offset content lives in a separate native container. Its opaque owner keeps its own hit rectangle.
        if (hit && !clips && !top && !left) {
          componentHitClips.set(scene, hit.reference);
          rootHit = { outline, geometry: entry.geometry };
        }
      }
    } else if (a.mask && !byId.has(a.mask)) {
      issue("component-mask", t("Bileşen maskesi önizlenemedi: ", "Component mask cannot be previewed: ") + a.mask, root);
    }
    const drawn = images.filter((item) => item && item !== maskEntry);
    layer.append(...drawn.map(({ group }) => group));
    if (editorChrome && !context.transient && !options.device && !options.size && !clips && !maskEntry) {
      const [width, height] = metadata.size;
      const insets = [0, 0, 0, 0];
      for (const { entry } of drawn) {
        if (entry.node.tag === "group") continue;
        const bounds = visualBounds(entry.geometry, ownerMatrix);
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
    if (a.overflow === "scroll") {
      const [top, bottom, left, right] = numbers(a.margin, [0, 0, 0, 0]);
      const contentWidth = Math.max(0, ...drawn.map(({ entry }) => entry.box[0] + entry.box[2])) + left + right;
      const contentHeight = Math.max(0, ...drawn.map(({ entry }) => entry.box[1] + entry.box[3])) + top + bottom;
      const contentViewport = create("g");
      const scroll = await prepareScroll(a, viewSize, a.scroll ?? "vertical", root);
      await scrollPane(contentViewport, layer, context.scrollKey + ":component", scroll, context, {
        contentSize: [contentWidth, contentHeight], acceptsWheel: !playing || context.allowInteraction && !no(a.touchable), origin: [left, top],
        items: scroll.flags & 2 ? drawn.map(({ entry }) => entry.box) : [],
      });
      scene.append(contentViewport);
    } else if (a.overflow === "hidden") {
      const [top, , left] = numbers(a.margin, [0, 0, 0, 0]);
      const contentViewport = create("g");
      clipViewport(contentViewport, layer, viewSize, a, { origin: [left, top] });
      if (top || left) layer.setAttribute("transform", "translate(" + left + " " + top + ")");
      contentViewport.append(layer);
      scene.append(contentViewport);
    } else scene.append(layer);
    if (playing && range) {
      const gripEntry = images.find((item) => item?.entry && item.entry === context.rangeGrip && !no(item.entry.a.touchable));
      const grip = gripEntry !== maskEntry ? gripEntry?.group : undefined;
      if (grip) grip.setAttribute("data-fairy-slider-grip", "");
      if (top && no(a.touchable)) context.allowInteraction = false;
      const label = attrsOf(instanceOptions.instance).name || (range.type === "Slider" ? t("Sürgü", "Slider") : t("İlerleme çubuğu", "Progress bar"));
      previewRangeControl(scene, range, context, viewSize, grip, barTravel, label);
    }
    if (!editorChrome && ownerColorMatrix) {
      applyColorMatrix(scene, ownerColorMatrix);
      paintPadding.set(scene, null);
    }
    if (!ownerMatrix) return scene;
    scene.setAttribute("transform", ownerGeometry.transform);
    if (ownerMotion && no(ownerMotion.visible)) scene.setAttribute("display", "none");
    const wrapper = create("g");
    wrapper.append(scene);
    if (rootHit) {
      const { outline, geometry } = rootHit;
      const hit = maskHitClip(outline, { ...geometry, matrix: inOwnerFrame(ownerMatrix, geometry.matrix) }, viewSize, reverseMask);
      if (hit) componentHitClips.set(wrapper, hit.reference);
    }
    return wrapper;
  }

  if (component?.root?.tag === "component") {
    const inspected = playing && !no(attrsOf(component.root).touchable) ? extensionProps(component.root) : null;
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
    const scene = await drawComponent(component, rootCombo ? sourceSize : size, [], instanceOptions);
    if (measureFrom || !current()) return metadata;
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
  } else issue("component-root", t("Bu belgede FairyGUI bileşen kökü bulunamadı.", "No FairyGUI component root found in this document."), component?.root);
  if (options.showSafeArea && safeArea) {
    art.append(create("rect", {
      x: safeArea[0] * size[0], y: safeArea[1] * size[1], width: safeArea[2] * size[0], height: safeArea[3] * size[1],
      fill: "none", stroke: "#ffd36c", "stroke-width": 2, "stroke-dasharray": "6 4", "vector-effect": "non-scaling-stroke", "pointer-events": "none"
    }));
  }
  if (comboPopup) {
    art.prepend(create("rect", { width: metadata.size[0], height: metadata.size[1], fill: "transparent", "pointer-events": "all" }));
    art.append(comboPopup.element);
  }
  if (current()) {
    const active = doc.activeElement;
    const focused = playing && mount.contains(active) ? active.getAttribute("data-fairy-play-key") : null;
    const inputStart = samePlay && focused ? inputEditStarts.get(active) : undefined;
    const selection = focused && typeof active.selectionStart === "number"
      ? { range: [active.selectionStart, active.selectionEnd, active.selectionDirection],
          left: active.scrollLeft, top: active.scrollTop } : null;
    if (nextScrollPanes.size) art.style.touchAction = "none";
    const playingMovies = [];
    for (const { paint, tick } of movieDraws) {
      paint();
      if (tick) playingMovies.push(tick);
    }
    mount.replaceChildren(art);
    let lastMovieFrame = movieNow();
    scrollPlayback?.commit(nextScrollPanes);
    if (viewportFades.length && art.isConnected) {
      const fromScreen = art.getScreenCTM()?.inverse();
      if (fromScreen) for (const refreshFade of viewportFades) refreshFade(fromScreen);
    }
    if (nextEdit && mount.isConnected) editorControllers.set(controllerView, { owner: editorOwner, state: nextEdit });
    if (nextEditObservation) {
      // Async asset loading can change the order in which nested components finish.
      const scopes = [...nextEditObservation].sort(([left], [right]) => left.localeCompare(right));
      previewEditorObservation.set(mount, scopes);
    } else previewEditorObservation.delete(mount);
    if (comboPopup) attachComboPopup();
    else if (openCombo) options.onInteraction({ key: comboPopupKey, value: null, refresh: false });
    media.clocks = nextMovieClocks;
    if (playing) {
      for (const [scope, motion] of previousMotion ?? []) {
        if (!nextMotion.has(scope)) nextMotion.set(scope, { ...detachTransitions(motion, playTime), path: motion.path, samples: [] });
      }
      previewControllers.set(mount, { owner: playOwner, session: options.playSession, states: nextControllers,
        transitions: nextMotion, gears: nextGears, visibleGears, assignedCombos, buttonHover, hoverTargets, hoverControls, buttonPresses, buttonTargets, treeClick });
      for (const button of buttonTargets.values()) button.update(false);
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
        const elapsed = Math.max(0, time - lastMovieFrame);
        lastMovieFrame = time;
        for (const advance of playingMovies) advance(elapsed);
        window.requestAnimationFrame(tick);
      };
      window.requestAnimationFrame(tick);
    }
  }
  return metadata;
}

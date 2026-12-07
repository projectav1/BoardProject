import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { parseXml } from "../lib/fairy-project.mjs";
import { installFairyLiveView } from "../widgets/studio/fairy-live-view.mjs";
import { equivalentPreviewDevice, previewDeviceProfile, previewObservation, previewProfileOrientation, previewViewport, refreshPreviewClips, refreshPreviewSafeArea, renderPreview } from "../widgets/studio/fairy-preview.mjs";
import { sizeCanvasArtwork } from "../widgets/studio/fairy-viewport.mjs";

const source = [1920, 1080];
const name = "Apple iPhone X";
const profile = { name, resolutionX: 1125, resolutionY: 2436, dpi: 458, orientations: [
  { orientation: 1, safeArea: { x: 0, y: 132, width: 1125, height: 2202 } },
  { orientation: 3, safeArea: { x: 132, y: 0, width: 2172, height: 1062 } },
] };
const settings = { scaleMode: "ScaleWithScreenSize", designResolutionX: 1920, designResolutionY: 1080,
  devices: [{ name, resolutionX: 4872, resolutionY: 2250 }] };

test("a narrow team editing canvas reserves note focus clearance without refitting on note arrival", () => {
  const liveView = readFileSync(new URL("../widgets/studio/fairy-live-view.mjs", import.meta.url), "utf8");
  const code = liveView.slice(liveView.indexOf("  function fitArtwork("), liveView.indexOf("  function syncNotes()"));
  const svg = { viewBox: { baseVal: { width: 1920, height: 1080 } }, setAttribute() {}, style: {} };
  const mount = { firstElementChild: svg, offsetWidth: 310, offsetHeight: 170, style: {} };
  const shown = { mount, editing: true };
  let insets = [0, 0, 0, 0];
  const layout = runInNewContext(code + "\nlayoutCanvas", {
    shown, window: { innerWidth: 320 }, frame: { offsetWidth: 320, offsetHeight: 180, clientWidth: 310, clientHeight: 170 },
    fitReference: undefined, canvasNotes: { insets: () => insets, paint() {} }, sizeCanvasArtwork, refreshPreviewClips,
  });
  layout();
  const width = svg.style.width;
  assert.equal(mount.style.padding, "17px 17px 17px 17px", "classic scrollbar centering leaves room for the focus ring");
  insets = [0, 40, 0, 0];
  layout();
  assert.equal(svg.style.width, width);
  assert.equal(mount.style.padding, "17px 23px 17px 17px", "an outside anchor expands the scroll area at the current scale");
  shown.editing = false;
  insets = [0, 0, 0, 0];
  layout();
  assert.ok(parseFloat(svg.style.width) > parseFloat(width), "Preview retains its original narrow fit");
});

test("the device preview uses project dimensions and rescales the profile's oriented safe area", () => {
  const landscape = previewViewport(source, settings, [profile], { device: name, orientation: 3 });
  assert.deepEqual(landscape.physicalSize, [4872, 2250]);
  assert.deepEqual(landscape.size, [2339, 1080]);
  assert.deepEqual(landscape.safeAreaPixels, { x: 264, y: 0, width: 4344, height: 2124 });

  const portrait = previewViewport(source, settings, [profile], { device: name, orientation: 1 });
  assert.deepEqual(portrait.physicalSize, [2250, 4872]);
  assert.deepEqual(portrait.size, [1080, 2339]);
  assert.deepEqual(portrait.safeAreaPixels, { x: 0, y: 264, width: 2250, height: 4404 });
});

test("an explicit viewport still overrides the project preset and a malformed preset falls back to the device profile", () => {
  const device = { name, resolutionX: 1920, resolutionY: 1080 };
  const safeArea = { x: 24, y: 12, width: 1800, height: 1000 };
  const explicit = previewViewport(source, settings, [profile], { device, orientation: 3, safeArea });
  assert.deepEqual(explicit.physicalSize, [1920, 1080]);
  assert.deepEqual(explicit.safeAreaPixels, safeArea);

  const invalid = { ...settings, devices: [{ name, resolutionX: 0, resolutionY: 2250 }] };
  const fallback = previewViewport(source, invalid, [profile], { device: name, orientation: 3 });
  assert.deepEqual(fallback.physicalSize, [2436, 1125]);
  assert.deepEqual(fallback.safeAreaPixels, profile.orientations[1].safeArea);
});

test("Full frame shows the oriented safe area outline without applying its transform", async () => {
  const component = { root: parseXml(`<component size="1920,1080"><displayList>
    <graph id="hud" xy="50,60" size="110,30" customData='{"safeArea":1}'/>
  </displayList></component>`) };
  const catalog = { settings: { Adaptation: settings }, deviceProfiles: [profile] };
  async function preview(safeArea, showSafeArea) {
    const nodes = [];
    const ownerDocument = {
      createElement: () => ({ getContext: () => null }),
      createElementNS(_namespace, tag) {
        const attrs = new Map();
        nodes.push({ tag, attrs });
        return { style: {}, append() {}, querySelectorAll: () => [], setAttribute: (key, value) => attrs.set(key, value) };
      },
    };
    const result = await renderPreview({ mount: { ownerDocument, replaceChildren() {} }, component, catalog,
      options: { device: name, orientation: 3, safeArea, showSafeArea } });
    const guide = nodes.find(({ tag, attrs }) => tag === "rect" && attrs.get("stroke") === "#ffd36c");
    return { ...result, guide: guide && ["x", "y", "width", "height"].map((field) => guide.attrs.get(field)) };
  }
  const plain = await preview(false, false);
  const guided = await preview(false, true);
  const adapted = await preview(undefined, true);
  assert.equal(plain.guide, undefined);
  assert.ok(guided.guide);
  assert.deepEqual(guided.guide, adapted.guide);
  assert.deepEqual(guided.safeAreaPixels, { x: 264, y: 0, width: 4344, height: 2124 });
  assert.equal(guided.safeAreaActive, false);
  assert.equal(adapted.safeAreaActive, true);
  assert.deepEqual(guided.elements[0].visualBounds, plain.elements[0].visualBounds);
  assert.notDeepEqual(adapted.elements[0].visualBounds, plain.elements[0].visualBounds);
});

test("the Safe Area guide toggles in place from hidden Full frame without changing its scene or observation", async () => {
  const doc = {
    createElement: () => ({ getContext: () => null }),
    createElementNS(_namespace, tag) {
      const attrs = new Map();
      return { tag, attrs, style: {}, children: [], querySelectorAll: () => [],
        append(...nodes) { this.children.push(...nodes); },
        setAttribute: (key, value) => attrs.set(key, value),
      };
    },
  };
  const mount = { ownerDocument: doc, querySelectorAll: () => [], replaceChildren(art) { this.firstElementChild = art; } };
  assert.equal(refreshPreviewSafeArea(mount, true), false);
  const component = { root: parseXml('<component size="1920,1080"><displayList><graph id="hud" size="110,30"/></displayList></component>') };
  const result = await renderPreview({ mount, component, catalog: { settings: { Adaptation: settings }, deviceProfiles: [profile] },
    options: { device: name, orientation: 3, safeArea: false, showSafeArea: false } });
  const art = mount.firstElementChild;
  const scene = art.children.slice();
  const observed = previewObservation(mount);
  assert.equal(refreshPreviewSafeArea(mount, true), true);
  const guide = art.children.at(-1);
  assert.equal(guide.attrs.get("stroke"), "#ffd36c");
  const expected = [132 / 2436 * result.size[0], 0, 2172 / 2436 * result.size[0], 1062 / 1125 * result.size[1]];
  for (const [index, key] of ["x", "y", "width", "height"].entries()) {
    assert.ok(Math.abs(guide.attrs.get(key) - expected[index]) < 1e-9);
  }
  assert.equal(refreshPreviewSafeArea(mount, false), true);
  assert.equal(guide.style.display, "none");
  refreshPreviewSafeArea(mount, true);
  assert.equal(guide.style.display, "");
  assert.equal(mount.firstElementChild, art);
  assert.deepEqual(art.children.slice(0, -1), scene);
  assert.equal(art.children.at(-1), guide);
  assert.deepEqual(previewObservation(mount), observed);
});

const editor = readFileSync(new URL("../widgets/studio/fairy-editor.mjs", import.meta.url), "utf8");
const section = (start, end) => editor.slice(editor.indexOf(start), editor.indexOf(end, editor.indexOf(start)));

function canvasFixture({ orientation = "3", initialDevice = 0, phoneName = name, profiles = [profile] } = {}) {
  const devices = [{ name: "Apple iPhone 8", resolutionX: 1334, resolutionY: 750 },
    { name: "Apple iPhone 8 Plus", resolutionX: 1920, resolutionY: 1080 },
    { name: phoneName, resolutionX: 2436, resolutionY: 1125 }];
  const adaptation = { ...settings, devices };
  const select = (entries, value) => {
    const control = element();
    control.options = entries.map(([value]) => ({ value }));
    control.value = value;
    return control;
  };
  function element(_tag, _className, textContent = "") {
    const events = new Map();
    return {
      children: [],
      textContent,
      get childElementCount() { return this.children.length; },
      addEventListener(type, handle) { events.set(type, handle); },
      dispatchEvent(event) { events.get(event.type)?.(event); },
      append(...children) { this.children.push(...children); },
      prepend(child) { this.children.unshift(child); },
      replaceChildren() { this.children.length = 0; },
    };
  }
  const device = select(devices.map(({ name }) => [name]), devices[initialDevice].name);
  Object.defineProperty(device, "selectedIndex", {
    get: () => devices.findIndex(({ name }) => name === device.value),
    set: (index) => { device.value = devices[index].name; },
  });
  const viewport = { clientWidth: 1100, clientHeight: 780, clientLeft: 0, clientTop: 0, scrollLeft: 0, scrollTop: 0,
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
    scrollTo(x, y) { this.scrollLeft = x; this.scrollTop = y; },
  };
  const svg = {
    style: {}, attributes: new Map(), hasAttribute: () => false, toggleAttribute() {}, querySelectorAll: () => [],
    setAttribute(key, value) { this.attributes.set(key, value); },
    getBoundingClientRect() {
      const width = Number.parseFloat(this.style.width) || 0;
      const height = Number.parseFloat(this.style.height) || 0;
      return { left: Math.max(26, (viewport.clientWidth - width) / 2) - viewport.scrollLeft,
        top: Math.max(26, (viewport.clientHeight - height) / 2) - viewport.scrollTop, width, height };
    },
  };
  const scene = { style: {}, firstElementChild: svg, querySelector: () => svg };
  const strip = element();
  const controls = { scene, device, "device-prev": element(), "device-next": element(), "preview-strip": strip,
    "canvas-viewport": viewport, "zoom-level": { options: [{ value: "current" }] } };
  const noop = () => {};
  const safeArea = { mode: "device", orientation, insets: [0, 0, 0, 0], show: true };
  const state = {
    $: (id) => controls[id] ?? strip.children.find((child) => child.id === id),
    current: {}, canvasNudge: undefined, stripMode: "", safeArea, Event,
    previewRendering: false, previewResult: undefined, lastLivePaint: undefined,
    draws: 0, shares: 0, guideUpdates: 0,
    queueLiveCanvas() { state.shares++; },
    updateWorkspaceLinks: noop,
    refreshPreviewSafeArea() { state.guideUpdates++; return true; },
    catalog: { deviceProfiles: profiles }, element, options: select, t: (_tr, en) => en,
    previewDeviceProfile, previewProfileOrientation,
    isCanvasEdit: () => true, previewFit: true, zoom: 1, editorOverflow: [0, 0, 0, 0],
    canvasPan: { reset: noop, apply: noop }, canvasNotes: { insets: () => [], paint: noop },
    canvasPresence: { refresh: noop }, canvasLiveView: { refresh: noop }, paintResizeHandles: noop,
    zoomPercent: { format: String }, sizeCanvasArtwork,
    drawPreview(view) {
      state.draws++;
      state.viewport = previewViewport(source, adaptation, profiles, { device: device.value, orientation: safeArea.orientation });
      state.dimensions = state.viewport.size;
      state.previewResult = { committed: true, safeAreaPixels: { width: 100, height: 80 } };
      state.lastLivePaint = { owner: state.current, layout: { showSafeArea: state.safeArea.show } };
      state.commitFrame(view);
    },
  };
  const commit = section("    if (previewFit && !viewOrigin) fitCanvas(reuseFit); else applyZoom();", "    updateWarnings();");
  runInNewContext([
    section("function fittedCanvasZoom(", "function zoomCanvas("),
    section("function restoreCanvasOrigin(", "async function drawPreview("),
    section("function updateDeviceArrows()", "function renderCatalogFilters("),
    section("function showStrip(", "async function showHistory("),
    section('$("device").addEventListener(', '$("branch").addEventListener('),
    `function commitFrame({ viewOrigin, viewCenter } = {}) { const reuseFit = undefined; const art = $("scene").querySelector(":scope > svg"); ${commit} }`,
    "function fitFromLastCenter() { fitCanvas(centeredCanvas); }",
  ].join("\n"), state);
  state.drawPreview();
  return { state, device, strip, svg, viewport };
}

const centerOf = (svg) => {
  const { left, top, width, height } = svg.getBoundingClientRect();
  return [left + width / 2, top + height / 2];
};

test("an unchanged fitted view skips the canvas measurement and rechecks it when a note adds padding", () => {
  const { state, svg } = canvasFixture();
  const readRect = svg.getBoundingClientRect;
  let measurements = 0;
  svg.getBoundingClientRect = () => { measurements++; return readRect.call(svg); };

  state.fitFromLastCenter();
  assert.equal(measurements, 0);

  state.canvasNotes.insets = () => [96, 0, 0, 0];
  state.fitFromLastCenter();
  assert.equal(measurements, 1);
});

test("changing or stepping through devices keeps canvas zoom and center until explicit Fit", async () => {
  const { state, device, svg } = canvasFixture();
  const initialZoom = state.zoom;
  const initialCenter = centerOf(svg);
  assert.equal(initialZoom, 1045 / 1921);

  device.selectedIndex = 1;
  device.dispatchEvent(new Event("change"));
  assert.equal(state.zoom, initialZoom);
  assert.equal(svg.style.width, 1920 * initialZoom + "px");
  assert.equal(svg.attributes.get("preserveAspectRatio"), "none");
  assert.deepEqual(centerOf(svg), initialCenter);

  await state.stepDevice(1);
  state.drawPreview();
  assert.deepEqual(state.dimensions, [2339, 1080]);
  assert.equal(state.zoom, initialZoom);
  assert.equal(svg.style.width, 2339 * initialZoom + "px");
  assert.deepEqual(centerOf(svg), initialCenter);

  state.fitCanvas();
  assert.equal(state.previewFit, true);
  assert.equal(state.zoom, 1045 / 2339);
});

test("changing the device or orientation from the Safe Area strip keeps the displayed scale", () => {
  const { state, device, strip, svg } = canvasFixture();
  state.showStrip("safe");
  const initialZoom = state.zoom;
  const initialCenter = centerOf(svg);
  strip.children.at(-1).textContent = "1334 × 750 px safe area";

  device.selectedIndex = 2;
  device.dispatchEvent(new Event("change"));
  assert.equal(strip.children.at(-1).textContent, "1334 × 750 px safe area");
  const orientation = strip.children[1];
  orientation.value = "1";
  orientation.dispatchEvent(new Event("change"));

  assert.deepEqual(state.dimensions, [1080, 2339]);
  assert.equal(state.zoom, initialZoom);
  assert.equal(svg.style.height, 2339 * initialZoom + "px");
  assert.deepEqual(centerOf(svg), initialCenter);
});

test("changing to an aliased portrait-only device keeps the guide and menu on its supported orientation", () => {
  const { state, device, strip } = canvasFixture({
    phoneName: "Apple iPhone X (2436 x 1125)", profiles: [{ ...profile, orientations: profile.orientations.slice(0, 1) }],
  });
  state.showStrip("safe");
  device.selectedIndex = 2;
  device.dispatchEvent(new Event("change"));

  const orientation = strip.children[1];
  assert.equal(orientation.value, "1");
  assert.deepEqual(Array.from(orientation.options).filter(({ disabled }) => disabled).map(({ value }) => value), ["3", "4", "2"]);
  assert.equal(state.viewport.orientation, 1);
  assert.deepEqual(state.viewport.physicalSize, [1125, 2436]);
  assert.deepEqual(state.viewport.safeAreaPixels, profile.orientations[0].safeArea);

  device.selectedIndex = 0;
  device.dispatchEvent(new Event("change"));
  assert.equal(strip.children[1].value, "3");
  assert.equal(state.viewport.orientation, 3);
});

test("device changes reuse the canvas only when the resolution and Safe Area are identical", () => {
  const { state, device, strip, svg } = canvasFixture();
  const presets = ["Apple iPhone 8", "Equivalent preset", "Notched preset"].map(name => ({ name, resolutionX: 1334, resolutionY: 750 }));
  state.catalog.settings = { Adaptation: { ...settings, devices: presets } };
  state.catalog.deviceProfiles.push({ ...presets.at(-1), orientations: [
    { orientation: 3, safeArea: { x: 30, y: 0, width: 1304, height: 750 } },
  ] });
  Object.assign(state, { busy: false, opening: false, drag: undefined, numberEdit: undefined, numberCommit: undefined, equivalentPreviewDevice });
  Object.assign(state.lastLivePaint.layout, { device: device.value, orientation: "3" });
  state.lastLivePaint.sourceRoot = { attrs: { size: source.join(",") } };
  state.showStrip("safe");
  strip.children.at(-1).textContent = "1334 × 750 px safe area";
  const before = { draws: state.draws, shares: state.shares, center: centerOf(svg) };

  device.value = "Equivalent preset";
  device.dispatchEvent(new Event("change"));
  assert.equal(state.draws, before.draws);
  assert.equal(state.shares, before.shares + 1);
  assert.equal(state.lastLivePaint.layout.device, device.value);
  assert.deepEqual(centerOf(svg), before.center);
  assert.equal(strip.children.at(-1).textContent, "1334 × 750 px safe area");

  device.value = "Notched preset";
  device.dispatchEvent(new Event("change"));
  assert.equal(state.draws, before.draws + 1, "matching resolution does not bypass changed safe insets");
});

test("a rounded or clamped scroll keeps the fractional canvas origin when changing devices", () => {
  let writes = 0, reads = 0;
  const viewport = {
    get scrollLeft() { return 50; },
    set scrollLeft(_value) { writes++; },
    get scrollTop() { return 0; },
    set scrollTop(_value) { writes++; },
  };
  const target = [100.25, 200.75];
  const uncorrected = [100.125, 200.875];
  let offset = [0, 0];
  const svg = { getBoundingClientRect() {
    reads++;
    return { left: uncorrected[0] + offset[0], top: uncorrected[1] + offset[1] };
  } };
  const canvasPan = { offset: () => offset, restoreOffset: (value) => { offset = value; } };
  const controls = { scene: { querySelector: () => svg }, "canvas-viewport": viewport };
  const context = {
    $: (id) => controls[id], canvasPan,
    canvasNotes: { position() {} }, canvasPresence: { position() {} },
  };
  runInNewContext(section("function restoreCanvasOrigin(", "function preserveCanvasZoom("), context);
  context.restoreCanvasOrigin(target, { left: uncorrected[0], top: uncorrected[1] });
  assert.equal(reads, 1);
  assert.equal(writes, 2);
  const corrected = svg.getBoundingClientRect();
  assert.deepEqual(Object.values(corrected), target);
  context.restoreCanvasOrigin(target, corrected);
  assert.equal(reads, 2);
  assert.equal(writes, 2);
});

test("Safe Area controls keep the canvas scale when their toolbar uses more vertical space", () => {
  const { state, strip, svg, viewport } = canvasFixture({ orientation: "1", initialDevice: 2 });
  assert.equal(state.zoom, 725 / 2339);
  viewport.clientHeight = 728;
  state.showStrip("safe");
  assert.equal(state.zoom, 725 / 2339);
  assert.equal(svg.style.height, "725px");

  state.fitCanvas();
  const fitted = state.zoom;
  viewport.clientHeight = 680;
  const source = strip.children[0];
  source.value = "manual";
  source.dispatchEvent(new Event("change"));
  assert.equal(state.safeArea.mode, "manual");
  assert.equal(state.zoom, fitted);
  assert.equal(svg.style.height, "673px");
});

test("opening Safe Area and toggling its guide keep the scene and share the new guide option without a render", () => {
  const { state, strip, svg } = canvasFixture();
  const draws = state.draws;
  const center = centerOf(svg);
  state.showStrip("safe");
  const checkbox = strip.children[2].children[0];
  checkbox.checked = false;
  checkbox.dispatchEvent(new Event("change"));
  assert.equal(state.draws, draws);
  assert.equal(state.safeArea.show, false);
  assert.equal(state.lastLivePaint.layout.showSafeArea, false);
  assert.equal(state.shares, 2);
  assert.deepEqual(centerOf(svg), center);
  state.fitCanvas();
  state.previewRendering = true;
  checkbox.checked = true;
  checkbox.dispatchEvent(new Event("change"));
  assert.equal(state.draws, draws);
  assert.equal(state.previewFit, true);
  assert.equal(state.lastLivePaint.layout.showSafeArea, true);
});

test("a team follower keeps its canvas scale across device changes and fits a newly followed component", async () => {
  class Node {
    style = {};
    dataset = {};
    attributes = new Map();
    children = [];
    offsetWidth = 1100;
    offsetHeight = 780;
    clientWidth = 1100;
    clientHeight = 780;
    listeners = new Map();
    get firstElementChild() { return this.children[0]; }
    append(...nodes) { for (const node of nodes) node.parentElement = this; this.children.push(...nodes); }
    replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
    querySelector() { return null; }
    contains() { return false; }
    setAttribute(key, value) { this.attributes.set(key, value); }
    removeAttribute(key) { this.attributes.delete(key); }
    addEventListener(type, handle) { this.listeners.set(type, handle); }
  }
  const document = {
    defaultView: { innerWidth: 1100, matchMedia: () => ({ matches: false, addEventListener() {} }), addEventListener() {} },
    createElement: () => new Node(),
  };
  const page = new Node(), stage = new Node(), viewport = Object.assign(new Node(), { ownerDocument: document });
  page.append(stage);
  stage.append(viewport);
  const view = installFairyLiveView({
    viewport, context: () => ({ workspaceId: "team" }), watch() {}, move() {}, sendInteraction: () => true,
    render(mount, snapshot) {
      const [width, height] = snapshot.scene.options.size;
      if (width > 1921 && height === 1080) mount.offsetHeight = 770;
      mount.append(Object.assign(new Node(), { viewBox: { baseVal: { width, height } } }));
      return true;
    },
  });
  const picker = stage.children.find(node => node.id === "fairy-live-peer");
  const peer = { id: "a", name: "Presenter", path: "page.xml", revision: 1, version: 1 };
  view.update({ peers: [{ ...peer }] });
  picker.value = peer.id;
  picker.listeners.get("change")();
  async function show(size) {
    view.update({ peers: [{ ...peer }], view: { ...peer, scene: { editing: true, options: { size } } } });
    await Promise.resolve();
    return view.followedCanvas();
  }
  const first = await show([1921, 1080]);
  assert.equal(first.svg.style.width, "1060px");
  assert.equal(first.svg.attributes.get("preserveAspectRatio"), "none");
  const scale = 1060 / 1921;
  peer.version++;
  const ipad = await show([1920, 1440]);
  assert.equal(ipad.svg.style.height, 1440 * scale + "px");
  peer.version++;
  first.viewport.clientHeight = 770;
  const iphoneX = await show([2339, 1080]);
  assert.equal(iphoneX.svg.style.width, 2339 * scale + "px");
  assert.ok(parseFloat(iphoneX.svg.style.width) > iphoneX.viewport.offsetWidth);
  assert.equal(iphoneX.svg.parentElement.style.padding, "25px 20px 15px 20px");
  const wheel = iphoneX.svg.parentElement.parentElement.listeners.get("wheel");
  wheel({ type: "wheel", preventDefault() { assert.fail("Canvas scrolling must remain available"); } });
  first.viewport.clientHeight = 780;
  peer.version++;
  const returned = await show([1921, 1080]);
  assert.equal(returned.svg.parentElement.style.padding, "20px 20px 20px 20px");
  iphoneX.viewport.scrollLeft = 100;
  peer.path = "other.xml";
  peer.version++;
  const other = await show([2339, 1080]);
  assert.equal(other.svg.style.width, "1060px");
  assert.equal(other.viewport.scrollLeft, 0);
});

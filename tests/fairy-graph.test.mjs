import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { applyXmlOperations, parseXml } from "../lib/fairy-project.mjs";
import { advancePreviewPositions, applyObservedPreviewPositions, graphCornerRadii, previewObservation, renderPreview } from "../widgets/studio/fairy-preview.mjs";
import { editPolygon, polygonVertices, regularPolygonDistances } from "../widgets/studio/fairy-polygon.mjs";

class Element {
  constructor(tag) {
    this.tag = tag;
    this.attributes = new Map();
    this.children = [];
    this.style = {};
  }
  get childElementCount() { return this.children.length; }
  setAttribute(key, value) { this.attributes.set(key, String(value)); }
  getAttribute(key) { return this.attributes.get(key) ?? null; }
  hasAttribute(key) { return this.attributes.has(key); }
  removeAttribute(key) { this.attributes.delete(key); }
  contains(node) { return node === this || this.children.some((child) => child.contains(node)); }
  append(...children) { this.children.push(...children); }
  prepend(child) { this.children.unshift(child); }
  replaceChildren(...children) {
    this.children = children;
    for (const child of children) child.parentNode = this;
  }
  querySelectorAll() { return []; }
  *descendants() { for (const child of this.children) { yield child; yield* child.descendants(); } }
  addEventListener() {}
}

const component = { path: "assets/Test/Shapes.xml", root: parseXml(`<component size="400,100"><displayList>
  <graph id="rect" type="rect" size="30,20" lineSize="3" lineColor="#ffffff" fillColor="#123456"/>
  <graph id="round" type="rect" xy="35,0" size="100,50" corner="10,4,7,16" lineSize="4" lineColor="#fedcba" fillColor="#234567"/>
  <graph id="regular" type="regular_polygon" xy="137,0" size="100,60" sides="4" distances="1,.5,1,.5"
    lineSize="2" lineColor="#abcdef" fillColor="#345678"/>
</displayList></component>`) };

async function render(playing, source = component) {
  const mount = Object.assign(new Element("div"), { ownerDocument: {
    createElementNS: (_namespace, tag) => new Element(tag), createElement: () => ({ getContext: () => null }),
  } });
  const result = await renderPreview({ mount, component: source, catalog: { resources: [] },
    loadComponent: () => null, onSelect() {}, options: playing ? { onInteraction() {} } : {} });
  assert.equal(result.committed, true);
  assert.deepEqual(result.diagnostics, []);
  return [...mount.descendants()];
}

const pathPoints = (path) => [...path.matchAll(/[ML]([\d+eE.-]+) ([\d+eE.-]+)/g)]
  .map(([, x, y]) => [x, y].map((part) => Number(Number(part).toFixed(4))));

test("Play reuses SVG for independent XY transitions and samples the same poses as full rendering", async () => {
  const graph = (id, children, mode = 1, childrenSafe = false) => `<graph id="${id}" xy="42,19" size="24,17" pivot="0.3,0.6" anchor="true"
    customData='{"safeArea":${mode},"applyToChildren":${childrenSafe}}'
    type="rect" rotation="17" fillColor="#336699">${children}</graph>`;
  const notch = { x: 15, y: 7, width: 395, height: 91 };
  for (const [safeArea, modes, dependent, childrenSafe, sharedLayout] of [
    [undefined, [1, 1], false, false],
    [notch, [1, 2], false, false],
    [notch, [3, 0], false, false],
    [notch, [1, 2], false, false, true],
    [notch, [1, 1], true, false],
    [notch, [1, 1], false, true],
  ]) {
    const source = { path: "assets/Test/Motion.xml", root: parseXml(`<component size="400,100">
      <displayList>
        ${graph("left", '<relation target="" sidePair="center-center,top-top"/>', modes[0], childrenSafe)}
        ${graph("right", dependent ? '<relation target="left" sidePair="left-left"/>' : "", modes[1])}
        ${sharedLayout ? `
          <group id="fixed" xy="110,35" size="120,60" advanced="true" layout="hz" autoSizeDisabled="true">
            <relation target="" sidePair="width-width%"/>
          </group>
          <graph id="a" group="fixed" xy="110,35" size="40,20" type="rect"/>
          <graph id="b" group="fixed" xy="150,35" size="80,23" type="rect"/>
        ` : ""}
      </displayList>
      <transition name="move" autoPlay="true" autoPlayRepeat="2" frameRate="24">
        <item time="0" type="XY" target="left" tween="true" duration="12" startValue="42,-"
          endValue="62,-" ease="Quad.Out"/>
        <item time="5" type="XY" target="right" tween="true" duration="7" startValue="-,19"
          endValue="-,43" ease="Linear"/>
      </transition>
    </component>`) };
    const createMount = () => Object.assign(new Element("div"), { ownerDocument: {
      createElementNS: (_namespace, tag) => new Element(tag), createElement: () => ({ getContext: () => null }),
    } });
    const mount = createMount(), reference = createMount(), observer = createMount(), observedReference = createMount();
    const renderAt = (mount, playTime, observation) => renderPreview({ mount, component: source,
      options: { onInteraction() {}, playSession: "motion", playTime, size: [430, 110], safeArea, observation } });
    const first = await renderAt(mount, 0);
    await renderAt(reference, 0);
    assert.equal(first.animating, true);
    assert.equal(first.safeAreaActive, Boolean(safeArea));
    assert.equal(Boolean(previewObservation(reference).safeLayouts), Boolean(sharedLayout));
    const [artwork] = mount.children;
    assert.equal(advancePreviewPositions(mount, source.root, "stale", 0.1), undefined);
    assert.equal(advancePreviewPositions(mount, { ...source.root }, "motion", 0.1), undefined);
    if (dependent || childrenSafe) {
      assert.equal(advancePreviewPositions(mount, source.root, "motion", 0.25), undefined);
      assert.notDeepEqual((await renderAt(mount, 0.25)).elements[1].bounds, first.elements[1].bounds);
      continue;
    }
    const transforms = (mount) => [...mount.descendants()]
      .map((node) => node.getAttribute("transform")).filter(Boolean);
    const observed = await renderAt(observer, 20, previewObservation(reference));
    const [observedArt] = observer.children;
    for (const time of [0.125, 0.25, 0.5, 0.75, 1]) {
      const fast = advancePreviewPositions(mount, source.root, "motion", time);
      const full = await renderAt(reference, time);
      assert.equal(fast, first);
      assert.equal(mount.children[0], artwork);
      assert.deepEqual(fast.elements, full.elements);
      assert.deepEqual(transforms(mount), transforms(reference));
      assert.deepEqual(previewObservation(mount).frames, previewObservation(reference).frames);
      assert.deepEqual(fast.activeTransitions, full.activeTransitions);
      assert.equal(fast.animating, full.animating);
      const observation = previewObservation(reference);
      assert.deepEqual(previewObservation(mount).safeLayouts, observation.safeLayouts);
      const observedFull = await renderAt(observedReference, 20, observation);
      assert.equal(applyObservedPreviewPositions(observer, source.root, "motion", observation), observed);
      assert.equal(observer.children[0], observedArt);
      assert.deepEqual(observed.elements, observedFull.elements);
      assert.deepEqual(transforms(observer), transforms(observedReference));
    }
    assert.equal(first.animating, false);
    const end = transforms(observer);
    const observation = previewObservation(reference);
    assert.equal(applyObservedPreviewPositions(observer, source.root, "stale", observation), undefined);
    assert.equal(applyObservedPreviewPositions(observer, source.root, "motion",
      { ...observation, frames: [...observation.frames, ["root/nested", observation.frames[0][1]]] }), undefined);
    assert.equal(applyObservedPreviewPositions(observer, source.root, "motion", { ...observation, frames: [] }), undefined);
    if (sharedLayout) {
      const changed = structuredClone(observation);
      const boxes = changed.safeLayouts[0][1];
      const children = source.root.children[0].children;
      boxes.find(([key]) => key === children.find(({ attrs }) => attrs.id === "a").key)[1][0] += 10;
      assert.equal(applyObservedPreviewPositions(observer, source.root, "motion", changed), undefined);
      const resized = structuredClone(observation);
      resized.safeLayouts[0][1].find(([key]) => key === children[0].key)[1][2] += 5;
      assert.equal(applyObservedPreviewPositions(observer, source.root, "motion", resized), undefined);
      const shifted = structuredClone(observation);
      shifted.safeLayouts[0][1].find(([key]) => key === children[0].key)[1][0] += 0.25;
      const shiftedFull = await renderAt(observedReference, 20, shifted);
      assert.equal(applyObservedPreviewPositions(observer, source.root, "motion", shifted), observed);
      assert.deepEqual(observed.elements, shiftedFull.elements);
      assert.deepEqual(transforms(observer), transforms(observedReference));
      assert.equal(applyObservedPreviewPositions(observer, source.root, "motion", observation), observed);

      const viewer = createMount(), timeline = createMount();
      let now = 0;
      const animationFrames = [];
      viewer.ownerDocument.defaultView = { performance: { now: () => now },
        requestAnimationFrame: (callback) => animationFrames.push(callback) };
      const apply = (frame) => applyObservedPreviewPositions(viewer, source.root, "motion", frame, () => true);
      await renderAt(timeline, 0);
      const predicted = await renderAt(viewer, 20, previewObservation(timeline));
      const [initialArtwork] = viewer.children;
      await renderAt(timeline, .125);
      assert.equal(apply(previewObservation(timeline)), predicted);
      assert.equal(animationFrames.length, 1);
      now = 17;
      animationFrames.shift()(now);
      assert.deepEqual(predicted.elements, (await renderAt(timeline, .142)).elements);
      assert.deepEqual(transforms(viewer), transforms(timeline));

      const corrected = structuredClone(previewObservation(timeline));
      corrected.safeLayouts[0][1].find(([key]) => key === children[0].key)[1][0] += .25;
      assert.equal(apply(corrected), predicted);
      assert.deepEqual(predicted.elements, (await renderAt(observedReference, 20, corrected)).elements);
      assert.deepEqual(transforms(viewer), transforms(observedReference));
      assert.equal(viewer.children[0], initialArtwork);
      now = 34;
      animationFrames.shift()(now);
      assert.equal(animationFrames.length, 0, "a remote Safe Area correction disables prediction");
      assert.deepEqual(transforms(viewer), transforms(observedReference));
    }
    assert.deepEqual(transforms(observer), end);
  }
});

test("Team View samples the authored XY motion between confirmed positions and stops at the sample limit", async () => {
  const source = { path: "assets/Test/Motion.xml", root: parseXml(`<component size="700,100">
    <displayList><graph id="moving" type="rect" size="20,20"/></displayList>
    <transition name="move" frameRate="60" autoPlay="true" autoPlayRepeat="-1">
      <item time="0" type="XY" target="moving" tween="true" duration="60"
        startValue="0,0" endValue="600,0" ease="Linear"/>
    </transition>
  </component>`) };
  let now = 0, following = true;
  const queued = [];
  const ownerDocument = { createElementNS: (_namespace, tag) => new Element(tag),
    createElement: () => ({ getContext: () => null }),
    defaultView: { performance: { now: () => now }, requestAnimationFrame: (callback) => queued.push(callback) } };
  const mount = Object.assign(new Element("div"), { ownerDocument });
  const observe = (time, extra) => ({ frames: [["root", [{ name: "move", active: true, cycle: 0, began: 0, time, ...extra }]]] });
  const result = await renderPreview({ mount, component: source, options: {
    onInteraction() {}, playSession: "motion", observation: observe(0),
  } });
  const apply = (time, extra) => applyObservedPreviewPositions(mount, source.root, "motion", observe(time, extra), () => following);
  const tick = (time) => { now = time; for (const callback of queued.splice(0)) callback(now); };
  const x = () => result.elements[0].bounds.x;
  const [art] = mount.children;

  assert.equal(apply(.05), result);
  assert.equal(x(), 30);
  tick(16);
  assert.equal(x(), 39.6);
  tick(32);
  assert.equal(x(), 49.2);
  tick(50);
  assert.equal(x(), 60);
  assert.equal(queued.length, 0);

  assert.equal(apply(.09), result);
  assert.equal(x(), 60, "a late active sample does not rewind the same run");
  tick(66);
  assert.ok(Math.abs(x() - 63.6) < .0001);
  assert.equal(apply(.08, { active: false }), result);
  tick(82);
  assert.equal(x(), 48, "an authoritative stop applies immediately");
  assert.equal(queued.length, 0);

  assert.equal(apply(0, { began: 1 }), result);
  assert.equal(apply(.05, { began: 1 }), result);
  following = false;
  tick(98);
  assert.equal(x(), 30);
  assert.equal(queued.length, 0);

  following = true;
  assert.equal(apply(.98, { began: 1 }), result);
  tick(130);
  assert.ok(x() > 599.99 && x() <= 600, "local frames stop at the current cycle's edge");
  assert.equal(queued.length, 0);
  assert.equal(apply(.01, { cycle: 1, began: 2 }), result);
  assert.equal(x(), 6);
  assert.equal(queued.length, 0, "a new cycle first needs an authoritative pair");
  assert.equal(mount.children[0], art);
});

test("Team View advances independent transitions together and honors each authoritative stop", async () => {
  const observe = (left, right, rightActive = true) => ({ frames: [["root", [
    { name: "left", active: true, cycle: 0, began: 0, time: left },
    { name: "right", active: rightActive, cycle: 0, began: .25, time: right },
  ]]] });
  let now = 0;
  const queued = [];
  const ownerDocument = { createElementNS: (_namespace, tag) => new Element(tag),
    createElement: () => ({ getContext: () => null }),
    defaultView: { performance: { now: () => now }, requestAnimationFrame: (callback) => queued.push(callback) } };
  const open = async (rightTarget, observation) => {
    const component = { path: "assets/Test/ParallelMotion.xml", root: parseXml(`<component size="400,400">
      <displayList><graph id="a" type="rect" size="20,20"/><graph id="b" type="rect" size="20,20"/></displayList>
      <transition name="left" frameRate="60">
        <item time="0" type="XY" target="a" tween="true" duration="60" startValue="0,0" endValue="120,0" ease="Linear"/>
      </transition>
      <transition name="right" frameRate="60">
        <item time="0" type="XY" target="${rightTarget}" tween="true" duration="60" startValue="0,0" endValue="0,200" ease="Linear"/>
      </transition>
    </component>`) };
    const mount = Object.assign(new Element("div"), { ownerDocument });
    const result = await renderPreview({ mount, component, options: { onInteraction() {}, playSession: "motion", observation } });
    return { mount, result, apply: (observation) => applyObservedPreviewPositions(mount, component.root, "motion", observation, () => true) };
  };
  const tick = (time) => { now = time; for (const callback of queued.splice(0)) callback(now); };
  const viewer = await open("b", observe(0, 0));
  const poses = () => viewer.result.elements.map(({ bounds }) => [bounds.x, bounds.y].map((value) => Number(value.toFixed(6))));
  const [art] = viewer.mount.children;
  assert.equal(viewer.apply(observe(.05, .08)), viewer.result);
  assert.deepEqual(poses(), [[6, 0], [0, 16]]);
  assert.equal(queued.length, 1);
  tick(16);
  assert.deepEqual(poses(), [[7.92, 0], [0, 19.2]]);

  assert.equal(viewer.apply(observe(.06, .07, false)), viewer.result);
  assert.deepEqual(poses(), [[7.92, 0], [0, 14]]);
  tick(32);
  assert.deepEqual(poses(), [[9.12, 0], [0, 14]]);
  tick(66);
  assert.deepEqual(poses(), [[13.2, 0], [0, 14]]);
  assert.equal(viewer.mount.children[0], art);

  assert.equal(viewer.apply(observe(.12, .07, false)), viewer.result);
  const reordered = observe(.13, .07, false);
  reordered.frames[0][1].reverse();
  assert.equal(viewer.apply(reordered), undefined);
  tick(82);
  assert.deepEqual(poses(), [[14.4, 0], [0, 14]]);
  assert.equal(queued.length, 0);

  const overlap = await open("a", observe(0, 0));
  const authoritative = observe(.05, .08);
  const reference = await open("a", authoritative);
  assert.equal(overlap.apply(authoritative), overlap.result);
  assert.deepEqual(overlap.result.elements, reference.result.elements);
  assert.equal(queued.length, 0);
});

test("XY playback retains a component whose nested Relations determine its placed size", async () => {
  const card = { path: "assets/Test/MeasuredCard.xml", root: parseXml(`<component size="80,50">
    <controller name="mode" exported="true" pages="0,Compact,1,Expanded"/>
    <displayList>
      <graph id="surface" type="rect" size="80,50"><gearSize controller="mode" pages="1" values="110,75,1,1"/></graph>
      <graph id="corner" type="rect" xy="70,40" size="10,10"><relation target="" sidePair="right-right,bottom-bottom"/></graph>
    </displayList>
    <relation target="surface" sidePair="rightext-right,bottomext-bottom"/>
  </component>`) };
  const source = { path: "assets/Test/MeasuredMotion.xml", root: parseXml(`<component size="400,200">
    <displayList>
      <graph id="marker" type="rect" size="20,20"/>
      <component id="card" src="card" xy="50,20" controller="mode,1"><relation target="" sidePair="left-left,top-top"/></component>
    </displayList>
    <transition name="slide" frameRate="60" autoPlay="true">
      <item time="0" type="XY" target="card" tween="true" duration="60" startValue="50,20" endValue="150,50" ease="Linear"/>
    </transition>
    <transition name="mark" frameRate="60" autoPlay="true">
      <item time="0" type="XY" target="marker" tween="true" duration="30" startValue="0,0" endValue="20,0" ease="Linear"/>
    </transition>
  </component>`) };
  const ownerDocument = { createElementNS: (_namespace, tag) => new Element(tag), createElement: () => ({ getContext: () => null }) };
  const createMount = () => Object.assign(new Element("div"), { ownerDocument });
  const presenter = createMount(), observer = createMount(), full = createMount();
  const catalog = { resources: [{ path: card.path, packageName: "Test", packageId: "test", id: "card", kind: "component" }] };
  const renderAt = (mount, playTime, observation) => renderPreview({ mount, component: source, catalog,
    loadComponent: () => card, options: { onInteraction() {}, playSession: "motion", playTime, observation } });
  const local = await renderAt(presenter, 0);
  const watched = await renderAt(observer, 0, previewObservation(presenter));
  const [presentedArt] = presenter.children, [watchedArt] = observer.children;
  const transforms = (mount) => [...mount.descendants()].map((node) => node.getAttribute("transform"));
  assert.deepEqual(local.elements.find(({ id }) => id === "card").bounds, { x: 50, y: 20, width: 110, height: 75 });
  assert.equal(advancePreviewPositions(presenter, source.root, "motion", .25), local);
  const observation = previewObservation(presenter);
  assert.equal(applyObservedPreviewPositions(observer, source.root, "motion", observation), watched);
  const reference = await renderAt(full, 0, observation);
  assert.deepEqual(watched.elements, reference.elements);
  assert.deepEqual(local.elements, reference.elements);
  assert.deepEqual(transforms(observer), transforms(full));
  assert.deepEqual(transforms(presenter), transforms(full));
  assert.equal(presenter.children[0], presentedArt);
  assert.equal(observer.children[0], watchedArt);
});

test("FairyGUI corner tuples expand a scalar and keep independent authored corners", () => {
  assert.deepEqual(graphCornerRadii("14"), [14, 14, 14, 14]);
  assert.deepEqual(graphCornerRadii("12,4,0,7"), [12, 4, 0, 7]);
  assert.deepEqual(graphCornerRadii("12,4"), [12, 4, 0, 0]);
  assert.deepEqual(graphCornerRadii("0,2.5,-2,2147483648"), [0, 0, 0, 0]);
});

// The native FairyGUI Unity SDK includes this free polygon in Basics/Demo_Graph.xml.
const officialPolygon = '<component size="1136,570"><displayList><graph id="n9_ty2k" name="polygon" xy="493,243" size="154,127" ' +
  'type="polygon" lineSize="2" lineColor="#ff660033" fillColor="#ff66cccc" points="0,52,95,52,95,-2.5,154,64,95,127,94.5,81.5,0,82"/></displayList></component>';
const officialNode = parseXml(officialPolygon).children[0].children[0];

test("native polygon vertex edits preserve Graph placement and round-trip its authored points", () => {
  const size = [154, 127];
  const { attrs } = officialNode;
  const start = polygonVertices(attrs, size);
  assert.deepEqual(start[2], [95, -2.5]);
  const moved = editPolygon(attrs, size, { type: "move", index: 3, point: [169, 63] });
  assert.deepEqual(polygonVertices({ ...attrs, ...moved.attributes }, size)[3], [169, 63]);
  const locked = editPolygon(attrs, size, { type: "move", index: 3, point: [159, 62], locked: true });
  assert.deepEqual(polygonVertices({ ...attrs, ...locked.attributes }, size), start.map(([x, y]) => [x + 5, y - 2]));
  const inserted = editPolygon(attrs, size, { type: "add", point: [50, 52] });
  assert.equal(inserted.index, 1);
  assert.equal(editPolygon({ ...attrs, ...inserted.attributes }, size, { type: "remove", index: 1 }).attributes.points, attrs.points);
  assert.equal(editPolygon(attrs, size, { type: "add", point: [-4, 68] }).index, 0);
  assert.equal(editPolygon({ ...attrs, points: "0,0,20,0,20,20" }, size, { type: "remove", index: 0 }), null);
  assert.deepEqual(polygonVertices({ type: "polygon" }, [20, 40]), [[0, 0], [20, 0], [20, 40], [0, 40]]);
  const xml = applyXmlOperations(officialPolygon, [{ type: "set", key: officialNode.key, attribute: "points", value: moved.attributes.points }]);
  const result = parseXml(xml).children[0].children[0];
  assert.equal(result.attrs.xy, attrs.xy);
  assert.equal(result.attrs.size, attrs.size);
  assert.equal(result.attrs.points, moved.attributes.points);
});

test("regular polygon vertices keep their radial axis and update sides with distances", () => {
  const attrs = { type: "regular_polygon", sides: "6", distances: "0.57,0.82,0.7,0.78,0.61,0.47" };
  const size = [244, 244];
  const changed = editPolygon(attrs, size, { type: "move", index: 0, point: [122, 183] });
  assert.deepEqual(regularPolygonDistances({ ...attrs, ...changed.attributes }), [0.5, 0.82, 0.7, 0.78, 0.61, 0.47]);
  assert.deepEqual(polygonVertices({ ...attrs, ...changed.attributes }, size)[0], [183, 122]);
  const inserted = editPolygon(attrs, size, { type: "add", point: [175, 165] });
  assert.equal(inserted.attributes.sides, "7");
  assert.equal(regularPolygonDistances({ ...attrs, ...inserted.attributes })[inserted.index], 1);
  const removed = editPolygon({ ...attrs, ...inserted.attributes }, size, { type: "remove", index: inserted.index });
  assert.deepEqual(removed.attributes, { distances: attrs.distances + ",1" });
  assert.equal(regularPolygonDistances({ ...attrs, ...inserted.attributes, ...removed.attributes }).length, 7);
  assert.deepEqual(editPolygon(attrs, size, { type: "reset" }).attributes, { distances: null });
});

test("polygon canvas drag unprojects the pointer and stages one undoable XML update", () => {
  const editor = readFileSync(new URL("../widgets/studio/fairy-editor.mjs", import.meta.url), "utf8");
  const segment = (first, next) => editor.slice(editor.indexOf(first), editor.indexOf(next));
  const calls = [];
  const viewport = {
    focused: false, captured: new Set(),
    focus() { this.focused = true; },
    setPointerCapture(id) { this.captured.add(id); },
    releasePointerCapture(id) { this.captured.delete(id); },
    hasPointerCapture(id) { return this.captured.has(id); },
  };
  const undo = [];
  const layer = { isConnected: true, getScreenCTM: () => ({
    inverse: () => ({ a: 0, b: -0.5, c: 1 / 3, d: 0, e: -70 / 3, f: 20 }),
  }) };
  const state = {
    editPolygon, polygonVertices, polygonEdit: { index: undefined, locked: false }, polygonLayer: () => layer,
    polygonTarget: () => ({ node: officialNode, size: [154, 127] }), handToolActive: () => false,
    DOMPoint: class {
      constructor(x, y) { this.x = x; this.y = y; }
      matrixTransform({ a, b, c, d, e, f }) { return { x: a * this.x + c * this.y + e, y: b * this.x + d * this.y + f }; }
    },
    $: () => viewport, renderInspector() {}, paintPolygonHandles() {},
    draftState: () => ({ points: officialNode.attrs.points }),
    prepareSet: (key, attribute, value, _adapter, record) => (calls.push({ type: "set", key, attribute, value, record }), true),
    recordDraft: (before) => undo.push(before),
  };
  runInNewContext([
    segment("function toolPoint(", "function dragGeometry("),
    segment("function polygonOperation(", "function polygonInspector("),
    segment("function startPolygonDrag(", "function polygonContextMenu("),
  ].join("\n"), state);
  const pointer = (x, y) => ({
    pointerId: 1, clientX: 40 - y * 2, clientY: 70 + x * 3, button: 0,
    target: { closest: () => ({ dataset: { polygonVertex: "3" } }) },
    preventDefault() {}, stopImmediatePropagation() {},
  });
  state.startPolygonDrag(pointer(154, 64));
  state.movePolygonDrag(pointer(162, 60));
  assert.equal(calls.length, 0);
  state.finishPolygonDrag(pointer(162, 60));
  assert.ok(viewport.focused && !viewport.captured.size);
  assert.deepEqual(undo, [{ points: officialNode.attrs.points }]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].record, false);
  const after = applyXmlOperations(officialPolygon, calls.map(({ record, ...operation }) => operation));
  const changed = parseXml(after).children[0].children[0];
  assert.deepEqual(polygonVertices(changed.attrs, [154, 127])[3], [162, 60]);
  assert.equal(applyXmlOperations(after, [{ type: "set", key: changed.key, attribute: "points", value: undo[0].points }]), officialPolygon);
  state.startPolygonDrag(pointer(154, 64));
  state.movePolygonDrag(pointer(165, 48));
  state.finishPolygonDrag(pointer(165, 48), true);
  assert.equal(calls.length, 1);
});

for (const playing of [false, true]) {
  test(`${playing ? "Play" : "Edit"} draws Graph borders inside their bounds and uses the native polygon origin`, async () => {
    const artwork = await render(playing);
    const painted = (rgb) => artwork.filter((node) => node.getAttribute("fill") === `rgba(${rgb.join(",")},1)`);
    const inset = painted([18, 52, 86])[0];
    assert.equal(inset.tag, "rect");
    assert.deepEqual(["x", "y", "width", "height"].map((key) => Number(inset.getAttribute(key))), [3, 3, 24, 14]);
    const borders = painted([255, 255, 255]).filter((node) => node.tag === "path");
    assert.deepEqual(borders.map((node) => node.getAttribute("d")),
      ["M0 0h3v20h-3Z", "M27 0h3v20h-3Z", "M3 0h24v3h-24Z", "M3 17h24v3h-24Z"]);

    const contour = painted([254, 220, 186])[0].getAttribute("d").split("Z")[0];
    const round = pathPoints(contour);
    assert.equal(round.length, 20);
    for (const expected of [[100, 34], [84, 50], [7, 50], [0, 43], [0, 10], [10, 0], [96, 0], [100, 4]]) {
      assert.ok(round.some((point) => point[0] === expected[0] && point[1] === expected[1]), String(expected));
    }
    const regularBorder = painted([171, 205, 239])[0];
    const [outer, inner] = regularBorder.getAttribute("d").split("Z");
    assert.deepEqual(pathPoints(outer), [[60, 30], [30, 45], [0, 30], [30, 15]]);
    assert.deepEqual(pathPoints(inner), [[58, 30], [30, 43], [2, 30], [30, 17]]);
  });
}

test("Edit and Play paint the same native ellipse contours and keep the analytic hit shape", async () => {
  const source = { path: component.path, root: parseXml(`<component size="200,200" mask="viewport"><displayList>
    <graph id="viewport" type="eclipse" size="200,200" lineSize="0" fillColor="#ffffff" touchable="false"/>
    <graph id="status" type="eclipse" xy="70,70" size="56,56" lineSize="3" lineColor="#e7e7e7" fillColor="#3fb950"/>
    <graph id="notice" type="eclipse" size="20,20" lineSize="0" fillColor="#ff0000"/>
    <graph id="wideBorder" type="ellipse" size="20,12" lineSize="15" fillColor="#223344" lineColor="#556677"/>
  </displayList></component>`) };
  for (const playing of [false, true]) {
    const artwork = await render(playing, source);
    const pathsFor = (rgb) => artwork.filter((node) => node.getAttribute("fill") === `rgba(${rgb},1)`)
      .map((node) => node.getAttribute("d"));
    const [outer, inner] = pathsFor("231,231,231")[0].split("Z").map(pathPoints);
    assert.equal(outer.length, 44);
    assert.equal(inner.length, 44);
    assert.deepEqual(outer.slice(0, 3), [[56, 28], [55.715, 31.9848], [54.8658, 35.8885]]);
    assert.deepEqual(inner.slice(0, 3), [[53, 28], [52.7455, 31.5579], [51.9873, 35.0433]]);
    assert.deepEqual(pathPoints(pathsFor("63,185,80")[0]), inner);
    assert.equal(pathPoints(pathsFor("255,255,255")[0]).length, 158);
    assert.equal(pathPoints(pathsFor("255,0,0")[0]).length, 40);
    const fill = pathsFor("34,51,68").map(pathPoints);
    const border = pathsFor("85,102,119").map(pathPoints);
    assert.equal(fill.length, 40);
    assert.equal(border.length, 80);
    assert.deepEqual(fill[0], [[10, 6], [5, 6], [5.0616, 4.5921]]);
    assert.deepEqual(border[0], [[5, 6], [20, 6], [5.0616, 4.5921]]);
    assert.ok(artwork.some((node) => node.getAttribute("d") === "M200 100A100 100 0 1 1 0 100A100 100 0 1 1 200 100Z"));
  }
});

test("free Graph polygons paint FairyGUI fill triangles and bevel their stroke corners", async () => {
  const source = { path: component.path, root: parseXml(`<component size="100,100"><displayList>
    <graph id="reversed" type="polygon" size="100,100" points="0,0,0,100,100,100,100,0"
      lineSize="10" lineColor="#abcdef" fillColor="#345678"/>
  </displayList></component>`) };
  for (const playing of [false, true]) {
    const artwork = await render(playing, source);
    const pathsFor = (rgb) => artwork.filter((node) => node.getAttribute("fill") === `rgba(${rgb},1)`)
      .map((node) => pathPoints(node.getAttribute("d")));
    assert.deepEqual(pathsFor("52,86,120"), [[[0, 0], [0, 100], [100, 100]]]);
    const stroke = pathsFor("171,205,239");
    assert.equal(stroke.length, 12);
    assert.deepEqual(stroke[0], [[-5, 0], [5, 0], [5, 100], [-5, 100]]);
    assert.deepEqual(stroke.slice(-2), [[[0, -5], [0, 5], [5, 0]], [[0, -5], [5, 0], [-5, 0]]]);
    if (playing) assert.ok(artwork.some((node) => node.getAttribute("fill-rule") === "evenodd" &&
      node.getAttribute("d") === "M0 0L0 100L100 100L100 0Z"));
  }
});

import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { applyXmlOperations, parseXml } from "../lib/fairy-project.mjs";
import { graphCornerRadii, renderPreview } from "../widgets/studio/fairy-preview.mjs";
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
  replaceChildren(...children) { this.children = children; }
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

test("Play paints the native ellipse contours and keeps the analytic hit shape", async () => {
  const source = { path: component.path, root: parseXml(`<component size="200,200" mask="viewport"><displayList>
    <graph id="viewport" type="eclipse" size="200,200" lineSize="0" fillColor="#ffffff" touchable="false"/>
    <graph id="status" type="eclipse" xy="70,70" size="56,56" lineSize="3" lineColor="#e7e7e7" fillColor="#3fb950"/>
  </displayList></component>`) };
  const edit = await render(false, source);
  assert.equal(edit.filter((node) => node.tag === "ellipse").length, 2);

  const artwork = await render(true, source);
  const pathFor = (rgb) => artwork.find((node) => node.getAttribute("fill") === `rgba(${rgb},1)`).getAttribute("d");
  const [outer, inner] = pathFor("231,231,231").split("Z").map(pathPoints);
  assert.equal(outer.length, 44);
  assert.equal(inner.length, 44);
  assert.deepEqual(outer.slice(0, 3), [[56, 28], [55.715, 31.9848], [54.8658, 35.8885]]);
  assert.deepEqual(inner.slice(0, 3), [[53, 28], [52.7455, 31.5579], [51.9873, 35.0433]]);
  assert.deepEqual(pathPoints(pathFor("63,185,80")), inner);
  assert.equal(pathPoints(pathFor("255,255,255")).length, 158);
  assert.ok(artwork.some((node) => node.getAttribute("d") === "M200 100A100 100 0 1 1 0 100A100 100 0 1 1 200 100Z"));
});

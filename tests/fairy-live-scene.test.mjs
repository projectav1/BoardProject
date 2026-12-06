import assert from "node:assert/strict";
import test from "node:test";
import { createLiveSceneSnapshot, diffLiveScene, patchLiveScene } from "../widgets/studio/fairy-live-scene.mjs";

test("panel updates reuse the committed root without serializing or cloning it again", () => {
  let serializations = 0;
  const root = { toJSON() { serializations++; return { tag: "component", attrs: { size: "800,600" } }; } };
  const capture = createLiveSceneSnapshot();
  const first = capture({ root, editing: true, options: {}, panels: { inspector: "first" } });
  const second = capture({ root, editing: true, options: {}, panels: { inspector: "second" } });
  assert.equal(serializations, 1);
  assert.equal(second.root, first.root);
  assert.notEqual(second, first);
  assert.deepEqual(diffLiveScene(first, second), { inspector: "second" });
  assert.equal(capture({ ...second, root }), second);
  assert.equal(capture({ ...second, root: structuredClone(second.root) }), second);
  const changed = capture({ ...second, root: { tag: "component", attrs: { size: "900,600" } } });
  assert.notEqual(changed.root, second.root);
  assert.equal(changed.root.attrs.size, "900,600");
});

test("snapshots detach mutable options and preserve JSON normalization", () => {
  const capture = createLiveSceneSnapshot();
  const root = { tag: "component", attrs: {} };
  const scene = { root, options: { absent: undefined, value: NaN, sampleValues: { title: "first" }, array: [undefined] },
    panels: { popup: null }, selection: ["one"], editing: true };
  const first = capture(scene);
  assert.deepEqual(first, JSON.parse(JSON.stringify(scene)));
  scene.options.sampleValues.title = "second";
  scene.selection.push("two");
  const second = capture(scene);
  assert.equal(first.options.sampleValues.title, "first");
  assert.deepEqual(first.selection, ["one"]);
  assert.deepEqual(second, JSON.parse(JSON.stringify(scene)));
  assert.equal(second.root, first.root);
  for (const value of [undefined, null, { tag: "component" }, undefined]) {
    const sample = { root: value, options: {}, editing: undefined };
    assert.deepEqual(capture(sample), JSON.parse(JSON.stringify(sample)));
  }
});

test("a stable published panel snapshot is serialized once across animation updates", () => {
  let panelSerializations = 0;
  const panels = Object.freeze({
    hierarchy: "<div>Package tree</div>",
    layout: Object.freeze({ toJSON() { panelSerializations++; return { library: 320 }; } }),
  });
  const root = { tag: "component", attrs: {} };
  const capture = createLiveSceneSnapshot();
  const start = capture({ root, panels, options: { observation: { frames: [0] } } });
  const next = capture({ root, panels, options: { observation: { frames: [1] } } });
  assert.equal(panelSerializations, 1);
  assert.equal(next.root, start.root);
  assert.equal(next.panels, start.panels);
  assert.deepEqual(diffLiveScene(start, next), { options: { observation: { frames: [1] } } });

  const mutable = { scroll: { hierarchy: [0, 1] } };
  const initial = capture({ root, panels: mutable, options: {} });
  mutable.scroll.hierarchy[1] = 2;
  const changed = capture({ root, panels: mutable, options: {} });
  assert.equal(initial.panels.scroll.hierarchy[1], 1);
  assert.deepEqual(diffLiveScene(initial, changed), { scroll: { hierarchy: [0, 2] } });
  assert.deepEqual(diffLiveScene(changed, capture({ root, options: {} })), { panels: false, scroll: null });
});

function attributeScene() {
  return { root: { tag: "component", key: "0", attrs: { size: "800,600" }, children: [
    { tag: "displayList", key: "0:1", attrs: {}, children: [
      { tag: "image", key: "0:1:0", attrs: { id: "first", xy: "10,20", size: "30,40", color: "#fff" }, children: [] },
      { tag: "text", key: "0:1:1", attrs: { id: "second", text: "Unchanged ö😀 ".repeat(100) }, children: [] },
    ] },
  ] }, options: {}, selection: ["0:1:0"], editing: true, panels: { inspector: "unchanged" } };
}

test("negotiated root attribute deltas round-trip replacements, deletions and additions without mutating their base", () => {
  const before = attributeScene(), next = structuredClone(before);
  const attrs = next.root.children[0].children[0].attrs;
  attrs.xy = "12,24";
  delete attrs.color;
  attrs.name = "Yeni ö😀";
  const previousJSON = JSON.stringify(before);
  const changes = diffLiveScene(before, next, true);
  assert.equal(changes.root, undefined);
  assert.deepEqual(changes.rootAttrs, [
    ["0:1:0", "xy", "12,24"], ["0:1:0", "color", null], ["0:1:0", "name", "Yeni ö😀"],
  ]);
  const patched = patchLiveScene(before, changes);
  assert.equal(JSON.stringify(patched.root), JSON.stringify(next.root));
  assert.equal(JSON.stringify(before), previousJSON);
  assert.notEqual(patched.root, before.root);
  assert.notEqual(patched.root.children, before.root.children);
  assert.equal(patched.root.children[0].children[1], before.root.children[0].children[1]);
  assert.equal(patched.options, before.options);
  assert.equal(patched.panels, before.panels);
  assert.deepEqual(diffLiveScene(before, next), { root: next.root });
});

test("root attribute deltas compose with ordinary scene and panel fields", () => {
  const before = attributeScene(), next = structuredClone(before);
  next.root.attrs.size = "900,650";
  next.selection = [];
  next.options.device = "phone";
  next.panels.inspector = "changed";
  const changes = diffLiveScene(before, next, true);
  assert.deepEqual(changes.rootAttrs, [["0", "size", "900,650"]]);
  assert.deepEqual(patchLiveScene(before, changes), next);
  assert.deepEqual(patchLiveScene(before, { rootAttrs: [["0:1:0", "color", ""]] }).root.children[0].children[0].attrs.color, "");
  assert.equal(patchLiveScene(before, { rootAttrs: [["0:1:0", "color", "null"]] }).root.children[0].children[0].attrs.color, "null");
  const removed = patchLiveScene(before, { rootAttrs: [["0:1:0", "color", null]] });
  assert.equal(Object.hasOwn(removed.root.children[0].children[0].attrs, "color"), false);
  const unicode = patchLiveScene(before, { rootAttrs: [["0:1:0", "başlık", "ö😀"]] });
  assert.equal(unicode.root.children[0].children[0].attrs.başlık, "ö😀");
});

test("structural changes and unrepresentable attribute order use a full root", () => {
  const before = attributeScene();
  const variants = [
    root => { root.children[0].children.reverse(); },
    root => { root.children[0].children[0].tag = "text"; },
    root => { root.children[0].children[0].key = "0:1:2"; },
    root => { root.children[0].children.pop(); },
    root => { root.children[0].children.push({ tag: "image", key: "0:1:2", attrs: {}, children: [] }); },
    root => { root.children[0].children[0].attrs = { size: "30,40", id: "first", xy: "10,20", color: "#fff" }; },
    root => { root.children[0].children[0].attrs = { id: "first", name: "inserted", xy: "10,20", size: "30,40", color: "#fff" }; },
  ];
  for (const alter of variants) {
    const next = structuredClone(before); alter(next.root);
    const changes = diffLiveScene(before, next, true);
    assert.deepEqual(changes, { root: next.root });
    assert.equal(JSON.stringify(patchLiveScene(before, changes).root), JSON.stringify(next.root));
  }
});

test("root attribute deltas accept 64 operations and fall back to a full root at 65", () => {
  const before = attributeScene();
  before.root.attrs = Object.fromEntries(Array.from({ length: 65 }, (_, index) => ["a" + index, "before"]));
  for (const count of [64, 65]) {
    const next = structuredClone(before);
    for (let index = 0; index < count; index++) next.root.attrs["a" + index] = "after";
    const changes = diffLiveScene(before, next, true);
    if (count === 64) {
      assert.equal(changes.rootAttrs.length, 64);
      assert.equal(changes.root, undefined);
    } else assert.deepEqual(changes, { root: next.root });
    assert.equal(JSON.stringify(patchLiveScene(before, changes).root), JSON.stringify(next.root));
  }
});

test("invalid root attribute patches fail atomically and cannot pollute prototypes", () => {
  const before = attributeScene(), initial = JSON.stringify(before);
  const valid = ["0:1:0", "xy", "99,88"];
  for (const rootAttrs of [null, {}, "bad", [], [valid.slice(0, 2)], [[...valid, "extra"]],
    [["missing", "xy", "1,2"]], [valid, valid], [["0:1:0", "xy", 4]], [["0:1:0", "xy", {}]],
    [["0:1:0", "", "value"]], [["0:1:0", "invalid name", "value"]],
    [["0:1:0", "__proto__", "value"]], [["0:1:0", "constructor", null]], [["0:1:0", "prototype", "value"]],
    [valid, ["missing", "size", "1,2"]], Array.from({ length: 65 }, (_, i) => ["0", "a" + i, "value"])]) {
    assert.equal(patchLiveScene(before, { rootAttrs }), undefined, JSON.stringify(rootAttrs));
    assert.equal(JSON.stringify(before), initial);
  }
  assert.equal(patchLiveScene(before, { root: structuredClone(before.root), rootAttrs: [valid] }), undefined);
  assert.equal(patchLiveScene(before, { rootAttrs: [["0:1:0", "text", "x".repeat(65537)]] }), undefined);
  assert.equal(patchLiveScene(before, { rootAttrs: [["0:1:0", "text", "x".repeat(65536)]] })
    .root.children[0].children[0].attrs.text.length, 65536);
  assert.equal({}.polluted, undefined);
});

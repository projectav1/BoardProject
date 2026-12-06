import assert from "node:assert/strict";
import test from "node:test";
import { createLiveSceneSnapshot, diffLiveScene } from "../widgets/studio/fairy-live-scene.mjs";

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

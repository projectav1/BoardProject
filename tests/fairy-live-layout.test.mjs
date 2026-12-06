import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

const source = readFileSync(new URL("../widgets/studio/fairy-live-view.mjs", import.meta.url), "utf8");
const code = source.slice(source.indexOf("  function fitArtwork("), source.indexOf("  function syncNotes() {"));

function fixture() {
  const counts = { padding: 0, size: 0, clips: 0, notes: 0 };
  const style = {};
  Object.defineProperty(style, "padding", {
    get() { return this.value; },
    set(value) { counts.padding++; this.value = value; },
  });
  const svg = { viewBox: { baseVal: { width: 1920, height: 1500 } } };
  const mount = { firstElementChild: svg, style, offsetWidth: 550, offsetHeight: 400 };
  const state = {
    shown: { mount, editing: true, playing: false }, fitReference: [1920, 1080],
    frame: { offsetWidth: 700, offsetHeight: 319, clientWidth: 690, clientHeight: 319 },
    window: { innerWidth: 1440 }, insets: [0, 0, 0, 0],
    sizeCanvasArtwork() { counts.size++; }, refreshPreviewClips() { counts.clips++; },
  };
  state.canvasNotes = { insets: () => state.insets, paint() { counts.notes++; } };
  return { state, counts, style, run: runInNewContext(code + "\nlayoutCanvas", state) };
}

test("stable compensated scrollbar padding is retained while every live layout still updates clips and notes", () => {
  const { run, counts, style } = fixture();
  run();
  assert.equal(style.padding, "20px 17px 20px 23px");
  assert.equal(counts.padding, 2);
  for (let i = 0; i < 60; i++) run();
  assert.equal(counts.padding, 2);
  assert.deepEqual(counts, { padding: 2, size: 1, clips: 61, notes: 61 });
});

test("scrollbar disappearance, alternate axes, notes and mode changes recompute padding", () => {
  const { state, run, style } = fixture();
  run();
  state.frame.clientWidth = 700;
  run();
  assert.equal(style.padding, "20px 20px 20px 20px");
  state.frame.clientHeight = 309;
  state.shown.mount.offsetHeight = 250;
  run();
  assert.equal(style.padding, "23px 20px 17px 20px");
  state.frame.clientWidth = 690;
  run();
  assert.equal(style.padding, "23px 17px 17px 23px");
  state.shown.mount.offsetWidth = 800;
  state.shown.mount.offsetHeight = 500;
  run();
  assert.equal(style.padding, "20px 20px 20px 20px");
  state.insets = [10, 20, 30, 40];
  run();
  assert.equal(style.padding, "23px 26px 28px 31px");
  state.insets = [0, 0, 0, 0];
  state.shown.playing = true;
  state.shown.mount.offsetWidth = 550;
  run();
  assert.equal(style.padding, "20px 15px 20px 25px");
  state.shown.playing = false;
  run();
  assert.equal(style.padding, "20px 17px 20px 23px");
});

test("a prepared frame retains its fitted size through commit and adapts to a later resize", () => {
  const { state, counts, run, style } = fixture();
  state.fitReference = undefined;
  const { mount } = state.shown;
  state.fitArtwork(mount, mount.firstElementChild, state.shown);
  assert.equal(state.fitReference, undefined);
  assert.equal(counts.size, 1);
  assert.equal(style.padding, "20px 20px 20px 20px");
  run();
  assert.deepEqual(Array.from(state.fitReference), [1920, 1500]);
  assert.equal(counts.size, 1);
  assert.equal(style.padding, "20px 17px 20px 23px");
  state.frame.offsetHeight = state.frame.clientHeight = 400;
  run();
  assert.equal(counts.size, 2);
  assert.equal(counts.clips, 2);
});

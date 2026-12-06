import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import test from "node:test";

const notes = readFileSync(new URL("../widgets/studio/fairy-notes.mjs", import.meta.url), "utf8");
const position = notes.slice(notes.indexOf("  function position() {"), notes.indexOf("  function show("));

test("empty Canvas Notes do not measure the stage during pointer motion", () => {
  const run = runInNewContext(position + ";position", {
    layer: { isConnected: true }, markers: new Map(),
    stage() { assert.fail("An empty note layer needs no geometry"); },
  });
  run();
});

test("Canvas Notes read every moving anchor before writing marker positions", () => {
  const writes = [];
  const markers = new Map([1, 2].map((id) => [id, {
    note: { x: id * 100, y: id * 200 },
    marker: { style: new Proxy({}, { set(_target, key, value) { writes.push([id, key, value]); return true; } }) },
  }]));
  let popupCalls = 0;
  const run = runInNewContext(position + ";position", {
    layer: { isConnected: true, getBoundingClientRect: () => ({ left: 10, top: 20 }) }, markers,
    stage: () => ({ getScreenCTM: () => ({}) }),
    screenPoint(note) { assert.equal(writes.length, 0, "Geometry reads must precede marker writes"); return note; },
    placePopup() { popupCalls++; },
  });
  run();
  assert.deepEqual(writes, [[1, "left", "90px"], [1, "top", "180px"], [2, "left", "190px"], [2, "top", "380px"]]);
  assert.equal(popupCalls, 1);
});

test("restoring a canvas move updates anchored notes after restoring all connected layers", () => {
  const editor = readFileSync(new URL("../widgets/studio/fairy-editor.mjs", import.meta.url), "utf8");
  const source = editor.slice(editor.indexOf("function restoreMovedLayers(state) {"), editor.indexOf("async function commitMove(state)"));
  const calls = [];
  const run = runInNewContext(source + ";restoreMovedLayers", {
    canvasNotes: { position: () => calls.push("notes") }, paintResizeHandles: () => calls.push("handles"),
  });
  const connected = { isConnected: true, setAttribute: (key, value) => calls.push([key, value]) };
  const detached = { isConnected: false, setAttribute() { assert.fail("Detached layer"); } };
  run({ groups: new Map([[connected, "translate(10 20)"], [detached, "unused"]]) });
  assert.deepEqual(calls, [["transform", "translate(10 20)"], "notes", "handles"]);
});

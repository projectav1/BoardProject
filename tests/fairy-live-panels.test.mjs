import assert from "node:assert/strict";
import test from "node:test";
import { installFairyLivePanels } from "../widgets/studio/fairy-live-panels.mjs";

test("live panel snapshots reuse geometry until layout or a pane size changes", () => {
  let libraryWidth = 320;
  let inspectorWidth = 280;
  let measurements = 0;
  let mutation;
  let resize;
  const workspace = {};
  const library = { getBoundingClientRect() {
    measurements++;
    return { width: libraryWidth, height: 600 };
  } };
  const inspector = { getBoundingClientRect() {
    measurements++;
    return { width: inspectorWidth };
  } };
  const elements = { workspace, "left-panel": library, "right-panel": inspector };
  const observed = new Set();
  const win = {
    crypto: { randomUUID: () => "12345678-test" },
    MutationObserver: class {
      constructor(callback) { mutation = callback; }
      observe() {}
    },
    ResizeObserver: class {
      constructor(callback) { resize = callback; }
      observe(element) { observed.add(element); }
    },
    requestAnimationFrame: () => 1,
    addEventListener() {},
  };
  const panels = installFairyLivePanels({ document: {
    defaultView: win, getElementById: (id) => elements[id], querySelector: () => null, addEventListener() {},
  } });
  assert.deepEqual(observed, new Set([library, inspector]));
  assert.deepEqual(panels.snapshot().layout, { library: 320, inspector: 280, packages: 0, libraryOpen: true, inspectorOpen: true });
  assert.equal(panels.snapshot().layout.library, 320);
  assert.equal(measurements, 2);

  inspectorWidth = 360;
  resize();
  assert.equal(panels.snapshot().layout.inspector, 360);
  assert.equal(measurements, 4);

  libraryWidth = 0;
  mutation();
  assert.equal(panels.snapshot().layout.libraryOpen, false);
  assert.equal(measurements, 6);
});

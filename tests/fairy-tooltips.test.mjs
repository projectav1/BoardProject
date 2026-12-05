import assert from "node:assert/strict";
import test from "node:test";
import { commitPreviewTooltips, dismissPreviewTooltip, previewTooltipSnapshot, showPresentedTooltip } from "../widgets/studio/fairy-tooltips.mjs";

function setup() {
  const events = new Map();
  const timers = new Map();
  const build = [];
  let sequence = 0;
  const window = {
    setTimeout(action, delay) { timers.set(++sequence, { action, delay }); return sequence; },
    clearTimeout(id) { timers.delete(id); },
    DOMPoint: class {
      constructor(x, y) { this.x = x; this.y = y; }
      matrixTransform() { return this; }
    },
  };
  const mount = {
    ownerDocument: { defaultView: window, createElementNS: () => ({ attributes: new Map(),
      setAttribute(key, value) { this.attributes.set(key, value); }, remove() { this.removed = true; } }) },
    addEventListener: (type, action) => events.set(type, action),
  };
  const target = { getAttribute: () => "hot" };
  const node = { closest: () => target };
  const frame = () => ({ owner: "panel", session: 1, targets: new Map([["hot", "Hover text"]]),
    art: { isConnected: true, viewBox: { baseVal: { width: 150, height: 100 } }, overlays: [],
      contains: (element) => element === target,
      getScreenCTM: () => ({ inverse: () => ({ a: 1 }) }),
      append(overlay) { this.overlays.push(overlay); },
    },
    async build(text) {
      build.push(text);
      return { viewBox: { baseVal: { width: 40, height: 30 } }, setAttribute() {} };
    },
  });
  const move = (pointerType = "mouse", clientX = 70, clientY = 40) => events.get("pointermove")({ target: node, clientX, clientY, pointerType });
  async function advance() {
    for (const [id, { action, delay }] of timers) {
      timers.delete(id);
      assert.equal(delay, 100);
      await action();
    }
  }
  return { mount, events, move, advance, frame, build };
}

test("a Play tooltip survives the same scene redraw and closes when its target disappears", async () => {
  const { mount, frame, move, advance, build } = setup();
  const first = frame();
  commitPreviewTooltips(mount, first);
  move("touch");
  await advance();
  assert.deepEqual(build, []);
  move();
  assert.equal(first.art.overlays.length, 0);
  await advance();
  assert.deepEqual(build, ["Hover text"]);
  const [tooltip] = first.art.overlays;
  assert.equal(tooltip.attributes.get("transform"), "translate(80 60)");
  assert.deepEqual(previewTooltipSnapshot(mount), ["hot", [80, 60]]);
  const redraw = frame();
  commitPreviewTooltips(mount, redraw);
  assert.equal(redraw.art.overlays[0], tooltip);
  const hidden = frame();
  hidden.targets.clear();
  commitPreviewTooltips(mount, hidden);
  assert.equal(tooltip.removed, true);
  assert.equal(previewTooltipSnapshot(mount), null);
  assert.deepEqual(hidden.art.overlays, []);
});

test("the followed tooltip preserves its logical placement behind a local tooltip and across full frames", async () => {
  const { mount, frame, move, advance } = setup();
  const first = frame();
  commitPreviewTooltips(mount, first);
  const sample = ["hot", [110, 75]];
  await showPresentedTooltip(mount, sample);
  const [remote] = first.art.overlays;
  assert.equal(remote.attributes.get("transform"), "translate(110 75)");
  assert.equal(remote.attributes.get("data-fairy-tooltip-source"), "presenter");
  assert.equal(previewTooltipSnapshot(mount), null);
  move();
  await advance();
  assert.equal(remote.attributes.get("visibility"), "hidden");
  dismissPreviewTooltip(mount);
  assert.equal(remote.attributes.get("visibility"), "visible");
  const follower = setup();
  const redraw = follower.frame();
  commitPreviewTooltips(follower.mount, redraw);
  await showPresentedTooltip(follower.mount, sample, mount);
  assert.equal(redraw.art.overlays[0], remote);
  assert.deepEqual(follower.build, []);
  await showPresentedTooltip(follower.mount, null);
  assert.equal(remote.removed, true);
});

test("a late template response cannot show a cleared presented tooltip", async () => {
  const { mount, frame } = setup();
  const current = frame();
  let resolveTemplate;
  current.build = () => new Promise((resolve) => { resolveTemplate = resolve; });
  commitPreviewTooltips(mount, current);
  const pending = showPresentedTooltip(mount, ["hot", [110, 75]]);
  await showPresentedTooltip(mount, null);
  resolveTemplate({ setAttribute() {} });
  await pending;
  assert.deepEqual(current.art.overlays, []);
});

test("dismissal cancels a pending tooltip until the pointer leaves its owner", async () => {
  const { mount, events, frame, move, advance, build } = setup();
  const current = frame();
  commitPreviewTooltips(mount, current);
  move();
  dismissPreviewTooltip(mount);
  move();
  await advance();
  assert.deepEqual(build, []);
  events.get("pointerleave")();
  move("mouse", 145, 94);
  await advance();
  assert.deepEqual(build, ["Hover text"]);
  assert.equal(current.art.overlays[0].attributes.get("transform"), "translate(115 83)");
});

import assert from "node:assert/strict";
import test from "node:test";
import { installFairyLiveView } from "../widgets/studio/fairy-live-view.mjs";

function follower({ applyPositions, finishRender } = {}) {
  const counts = { render: 0, move: 0, layout: 0, panels: 0 };
  class Node {
    style = {};
    dataset = {};
    children = [];
    listeners = new Map();
    offsetWidth = 1100;
    offsetHeight = 780;
    clientWidth = 1100;
    clientHeight = 780;
    get firstElementChild() { return this.children[0]; }
    append(...nodes) { for (const node of nodes) node.parentElement = this; this.children.push(...nodes); }
    replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
    querySelector() { return null; }
    contains() { return false; }
    setAttribute(key) { if (key === "preserveAspectRatio") counts.layout++; }
    removeAttribute() {}
    addEventListener(type, handle) { this.listeners.set(type, handle); }
  }
  const document = {
    defaultView: { innerWidth: 1100, matchMedia: () => ({ matches: false, addEventListener() {} }), addEventListener() {} },
    createElement: () => new Node(),
  };
  const page = new Node(), stage = new Node(), viewport = Object.assign(new Node(), { ownerDocument: document });
  page.append(stage);
  stage.append(viewport);
  const moves = [];
  const view = installFairyLiveView({
    viewport, context: () => ({ workspaceId: "team" }), watch() {},
    move(_mount, gesture) { counts.move++; moves.push(gesture); },
    panels: { show() { counts.panels++; }, hide() {} },
    applyPositions,
    render(mount, snapshot) {
      counts.render++;
      const [width, height] = snapshot.scene.options.size;
      mount.append(Object.assign(new Node(), { viewBox: { baseVal: { width, height } } }));
      return finishRender?.(snapshot) ?? true;
    },
  });
  const peer = { id: "a", name: "Presenter", path: "page.xml", revision: 1, version: 1 };
  const picker = stage.children.find(node => node.id === "fairy-live-peer");
  view.update({ peers: [peer] });
  picker.value = peer.id;
  picker.listeners.get("change")();
  let version = 0;
  return { counts, moves, view, send({ gesture, panels, size = [1920, 1080], tooltip, scene, movieClock } = {}) {
    view.update({ view: { ...peer, version: ++version, gesture, tooltip, movieClock,
      scene: scene ?? { editing: true, options: { size }, ...(panels && { panels }) } } });
  } };
}

test("panel-only updates skip canvas movement and layout while applying every panel snapshot", async (t) => {
  const { counts, send } = follower();
  send();
  await Promise.resolve();
  const before = { ...counts };
  const start = performance.now();
  for (let i = 0; i < 2000; i++) send({ panels: { selected: String(i) } });
  t.diagnostic(`2000 panel-only updates: ${(performance.now() - start).toFixed(2)} ms; move=${counts.move - before.move}, layout=${counts.layout - before.layout}, render=${counts.render - before.render}`);
  assert.equal(counts.panels, 2000);
  assert.equal(counts.render, before.render);
  assert.equal(counts.move, before.move);
  assert.equal(counts.layout, before.layout);
});

test("frames that reuse the received canvas skip scene serialization", async () => {
  const { counts, send } = follower();
  let serialized = 0;
  const scene = {
    editing: true, options: { size: [1920, 1080] },
    root: { toJSON() { serialized++; return { tag: "component" }; } },
  };
  send({ scene });
  await Promise.resolve();
  send({ scene, gesture: { keys: ["node"], offset: [20, 40] } });
  send({ scene: { ...scene, panels: { library: "updated" } } });
  assert.equal(serialized, 1);
  assert.equal(counts.render, 1);
  assert.equal(counts.panels, 1);
  send({ scene: { ...scene, options: { size: [1080, 1920] } } });
  await Promise.resolve();
  assert.equal(serialized, 1);
  assert.equal(counts.render, 2);
});

test("Team View retains the committed canvas for motion samples and redraws until other state is committed", async () => {
  const applied = [];
  let unblock;
  const { counts, send, view } = follower({
    applyPositions(mount, root, session, observation) {
      applied.push({ mount, root, session, ...observation });
      return true;
    },
    finishRender(snapshot) {
      if (snapshot.scene.options.device === "new" && !unblock) return new Promise((resolve) => { unblock = resolve; });
    },
  });
  const root = { tag: "component" };
  const sample = (time, state = {}) => ({ root, editing: false, options: {
    playing: true, playSession: "play", size: [1920, 1080], ...state,
    observation: { frames: [["root", [{ name: "move", time }]]], scroll: state.scroll ?? [] },
  } });
  send({ scene: sample(0) });
  await Promise.resolve();
  const first = view.followedCanvas().svg;
  send({ scene: { ...sample(1), root: { ...root }, panels: { states: { open: true } } } });
  assert.equal(counts.render, 1);
  assert.equal(counts.panels, 1);
  assert.equal(view.followedCanvas().svg, first);
  assert.equal(applied[0].mount.firstElementChild, first);
  assert.equal(applied[0].root, root);
  assert.equal(applied[0].session, "play");
  assert.equal(applied[0].frames[0][1][0].time, 1);
  const shared = sample(1);
  shared.options.observation.safeLayouts = [["root", [["target", [0, 0, 10, 10]]]]];
  send({ scene: shared });
  assert.deepEqual(applied.pop().safeLayouts, shared.options.observation.safeLayouts);

  send({ scene: sample(2, { device: "new" }) });
  send({ scene: sample(3, { device: "new" }) });
  assert.equal(applied.length, 1);
  assert.equal(view.followedCanvas().svg, first);
  unblock(true);
  await Promise.resolve();
  assert.equal(counts.render, 2);
  assert.notEqual(view.followedCanvas().svg, first);
  assert.equal(applied[1].frames[0][1][0].time, 3);

  send({ scene: sample(4, { device: "new", scroll: [["pane", [0, 25]]] }) });
  await Promise.resolve();
  assert.equal(counts.render, 3);
  assert.equal(applied.length, 2);
  send({ scene: sample(5, { device: "new", playSession: "restart", scroll: [["pane", [0, 25]]] }) });
  await Promise.resolve();
  assert.equal(counts.render, 4);
  assert.equal(applied.length, 2);
});

test("MovieClip clock domains refresh an unchanged canvas once without rendering for offset jitter", async () => {
  const { counts, send } = follower();
  const scene = { editing: false, options: { playing: true, size: [1920, 1080] } };
  send({ scene });
  await Promise.resolve();
  send({ scene, movieClock: [1, -10_000] });
  await Promise.resolve();
  assert.equal(counts.render, 2);
  send({ scene, movieClock: [1, -9998] });
  await Promise.resolve();
  assert.equal(counts.render, 2);
  send({ scene, movieClock: [2, -9999] });
  await Promise.resolve();
  assert.equal(counts.render, 3);
});

test("gesture updates apply each changed offset, skip equal objects, and clear movement", async (t) => {
  const { counts, moves, send } = follower();
  send();
  await Promise.resolve();
  const before = { ...counts };
  const start = performance.now();
  for (let i = 0; i < 1000; i++) {
    send({ gesture: { keys: ["node"], offset: [i, 0] } });
    send({ gesture: { keys: ["node"], offset: [i, 0] }, panels: { selected: String(i) } });
  }
  send();
  t.diagnostic(`2001 gesture/matching-panel updates: ${(performance.now() - start).toFixed(2)} ms; move=${counts.move - before.move}, layout=${counts.layout - before.layout}, render=${counts.render - before.render}`);
  assert.equal(counts.move - before.move, 1001);
  assert.equal(counts.layout - before.layout, 1001);
  assert.equal(counts.render, before.render);
  assert.deepEqual(moves.at(-2), { keys: ["node"], offset: [999, 0] });
  assert.equal(moves.at(-1), null);
  send({ gesture: { keys: ["node"], offset: [999, 0] }, size: [1080, 1920] });
  await Promise.resolve();
  assert.equal(counts.render, before.render + 1);
  assert.deepEqual(moves.at(-1), { keys: ["node"], offset: [999, 0] });
});


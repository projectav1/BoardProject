import assert from "node:assert/strict";
import test from "node:test";
import { installFairyLiveView } from "../widgets/studio/fairy-live-view.mjs";

function follower() {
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
    render(mount, snapshot) {
      counts.render++;
      const [width, height] = snapshot.scene.options.size;
      mount.append(Object.assign(new Node(), { viewBox: { baseVal: { width, height } } }));
      return true;
    },
  });
  const peer = { id: "a", name: "Presenter", path: "page.xml", revision: 1, version: 1 };
  const picker = stage.children.find(node => node.id === "fairy-live-peer");
  view.update({ peers: [peer] });
  picker.value = peer.id;
  picker.listeners.get("change")();
  let version = 0;
  return { counts, moves, send({ gesture, panels, size = [1920, 1080], tooltip, scene } = {}) {
    view.update({ view: { ...peer, version: ++version, gesture, tooltip,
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
  assert.equal(serialized, 2);
  assert.equal(counts.render, 2);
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


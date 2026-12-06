import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { installFairyLiveView } from "../widgets/studio/fairy-live-view.mjs";
import { treeClickCount } from "../widgets/studio/fairy-preview.mjs";

test("the follower classifies tree double clicks before sending them and ignores keyboard and canceled releases", () => {
  const source = readFileSync(new URL("../widgets/studio/fairy-live-view.mjs", import.meta.url), "utf8");
  const code = source.slice(source.indexOf("  function playClickModifiers("), source.indexOf("  function releasePointer("));
  const actions = [];
  const state = {
    treeClickCount, treeClicks: {}, shown: { mount: { firstElementChild: {} } },
    window: { clearInterval() {} }, interact: (action) => actions.push(action), releasePointer() {},
  };
  const finishPress = runInNewContext(code + "\nfinishPlayPress", state);
  const release = (timeStamp, { click = true, keyboard = false } = {}) => {
    state.playPress = { key: "root/folder", treeFolder: true, pointerId: keyboard ? undefined : 2 };
    finishPress(click, { timeStamp, clientX: 50, clientY: 30, pointerType: "mouse" });
  };
  release(1000);
  release(1200);
  release(1250);
  release(1300, { click: false });
  release(1400);
  release(1500, { keyboard: true });
  release(1550, { keyboard: true });
  assert.deepEqual(JSON.parse(JSON.stringify(actions.map(({ value }) => value ?? null))), [
    "click", { shiftKey: false, ctrlKey: false, metaKey: false, doubleClick: true }, "click", null, "click", "click", "click",
  ]);
});

function follower({ applyPositions, applyScroll, applyButtons, finishRender, requestAnimationFrame,
  context = () => ({ workspaceId: "team" }), watch = () => {} } = {}) {
  const counts = { render: 0, move: 0, size: 0, panels: 0, canvasChange: 0, layoutReads: 0 };
  class Node {
    style = {};
    dataset = {};
    children = [];
    attributes = new Map();
    listeners = new Map();
    get offsetWidth() { counts.layoutReads++; return 1100; }
    offsetHeight = 780;
    clientWidth = 1100;
    clientHeight = 780;
    get firstElementChild() { return this.children[0]; }
    append(...nodes) { for (const node of nodes) node.parentElement = this; this.children.push(...nodes); }
    replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
    remove() {
      if (!this.parentElement) return;
      this.parentElement.children = this.parentElement.children.filter(node => node !== this);
      this.parentElement = undefined;
    }
    querySelector() { return null; }
    querySelectorAll(selector) {
      return this.children.flatMap(node => [
        ...(selector === "[data-fairy-key]" && node.dataset.fairyKey ? [node] : []), ...node.querySelectorAll(selector),
      ]);
    }
    contains() { return false; }
    setAttribute(key, value) {
      if (key === "preserveAspectRatio") counts.size++;
      this.attributes.set(key, String(value));
    }
    removeAttribute(key) { this.attributes.delete(key); }
    toggleAttribute(key, enabled) { if (enabled) this.setAttribute(key, ""); else this.removeAttribute(key); }
    addEventListener(type, handle) { this.listeners.set(type, handle); }
  }
  const document = {
    defaultView: { innerWidth: 1100, matchMedia: () => ({ matches: false, addEventListener() {} }), addEventListener() {}, requestAnimationFrame },
    createElement: () => new Node(),
  };
  const page = new Node(), stage = new Node(), viewport = Object.assign(new Node(), { ownerDocument: document });
  page.append(stage);
  stage.append(viewport);
  const moves = [];
  const stages = [];
  const view = installFairyLiveView({
    viewport, context, watch,
    move(_mount, gesture) { counts.move++; moves.push(gesture); },
    panels: { show() { counts.panels++; }, hide() {} },
    onCanvasChange() { counts.canvasChange++; },
    applyPositions,
    applyScroll,
    applyButtons,
    render(mount, snapshot, _onSharedInput, assetsFrom) {
      counts.render++;
      stages.push({ mount, assetsFrom });
      const [width, height] = snapshot.scene.options.size;
      const svg = Object.assign(new Node(), { viewBox: { baseVal: { width, height } } });
      mount.append(svg);
      for (const key of snapshot.scene.root?.testKeys ?? []) {
        const group = new Node();
        group.dataset.fairyKey = key;
        const selected = snapshot.scene.selection.includes(key);
        group.toggleAttribute("data-fairy-selected", selected);
        group.setAttribute("tabindex", selected ? "0" : "-1");
        svg.append(group);
      }
      return finishRender?.(snapshot) ?? true;
    },
  });
  const peer = { id: "a", name: "Presenter", path: "page.xml", revision: 1, version: 1 };
  const picker = stage.children.find(node => node.id === "fairy-live-peer");
  view.update({ peers: [peer] });
  picker.value = peer.id;
  picker.listeners.get("change")();
  let version = 0;
  return { counts, moves, stages, view, peer, send({ gesture, panels, size = [1920, 1080], tooltip, scene, movieClock } = {}) {
    view.update({ view: { ...peer, version: ++version, gesture, tooltip, movieClock,
      scene: scene ?? { editing: true, options: { size }, ...(panels && { panels }) } } });
  } };
}

test("an explicitly selected presenter follows newer component tabs before roster delivery without changing the local editor", async () => {
  const local = { workspaceId: "team", path: "local-draft.xml", revision: 31, draft: "unsaved" };
  const watches = [];
  const fixture = follower({ context: () => local, watch: id => watches.push(id) });
  fixture.send();
  await Promise.resolve();
  const before = fixture.view.followedCanvas().svg;
  const scene = { editing: true, selection: [], root: { testKeys: [] }, options: { size: [1920, 1080], branch: "main" },
    panels: { tabs: '<nav class="component-tabs"><div class="component-tab" data-active><button class="component-tab-open" aria-current="page">Second</button></div></nav>' } };
  fixture.view.update({ view: { ...fixture.peer, path: "second.xml", version: 2, scene } });
  await Promise.resolve();
  const after = fixture.view.followedCanvas().svg;
  assert.ok(after && after !== before);
  assert.equal(fixture.view.followTarget().peer.path, "second.xml");
  fixture.view.update({ peers: [fixture.peer] });
  assert.equal(fixture.view.followTarget().peer.path, "second.xml", "late roster cannot move the selected peer backwards");
  assert.deepEqual(watches, ["a"], "the same presenter watch is retained across tab transitions");
  assert.deepEqual(local, { workspaceId: "team", path: "local-draft.xml", revision: 31, draft: "unsaved" });
  fixture.view.showOwn();
  const rendered = fixture.counts.render;
  fixture.view.update({ view: { ...fixture.peer, path: "third.xml", version: 3, scene } });
  assert.equal(fixture.counts.render, rendered, "independent navigation is not followed without an explicit selection");
  assert.equal(fixture.view.followedCanvas(), undefined);
});

test("tab transitions discard obsolete staged canvases and wait for the roster's matching committed component", async () => {
  let finishSecond;
  const fixture = follower({ finishRender: snapshot => snapshot.path === "second.xml" ? new Promise(resolve => { finishSecond = resolve; }) : true });
  fixture.send();
  await Promise.resolve();
  const scene = { editing: true, selection: [], root: { testKeys: [] }, options: { size: [1920, 1080], branch: "main" } };
  fixture.view.update({ view: { ...fixture.peer, path: "second.xml", version: 2, scene } });
  assert.equal(fixture.view.followedCanvas().svg, undefined, "the former tab is not shown as the new component");
  fixture.view.update({ peers: [{ ...fixture.peer, path: "third.xml", version: 3 }] });
  finishSecond(true);
  await Promise.resolve();
  assert.equal(fixture.view.followedCanvas().svg, undefined, "an obsolete completed second-tab render cannot commit");
  const rendered = fixture.counts.render;
  fixture.view.update({ view: { ...fixture.peer, path: "second.xml", version: 3, scene } });
  assert.equal(fixture.counts.render, rendered, "an equal-version frame for a different path cannot override the roster");
  fixture.view.update({ view: { ...fixture.peer, path: "third.xml", version: 3, scene } });
  await Promise.resolve();
  assert.ok(fixture.view.followedCanvas().svg);
  assert.equal(fixture.view.followTarget().peer.path, "third.xml");
});

test("authorized reconnect restores the former follow target without restoring stale artwork", async () => {
  let workspaceId = "team";
  const watches = [];
  const { view, send } = follower({ context: () => workspaceId ? { workspaceId } : null,
    watch: id => watches.push(id) });
  send();
  await Promise.resolve();
  const target = view.followTarget();
  const oldSvg = view.followedCanvas().svg;
  assert.ok(oldSvg);
  assert.deepEqual(watches, ["a"]);

  workspaceId = null;
  view.update({ peers: [], view: null, participants: [] });
  assert.equal(view.followedCanvas(), undefined);
  assert.equal(view.interact({ kind: "play" }), false);
  assert.deepEqual(watches, ["a", null]);
  assert.equal(JSON.stringify(target).includes("svg"), false);

  workspaceId = "another-workspace";
  view.restoreFollow(target);
  assert.equal(view.followedCanvas(), undefined);
  assert.deepEqual(watches, ["a", null]);

  workspaceId = "team";
  view.restoreFollow(target);
  assert.equal(view.followedCanvas().id, "a");
  assert.equal(view.followedCanvas().svg, undefined);
  assert.deepEqual(watches, ["a", null, "a"]);
  view.update({ peers: [target.peer] });
  send();
  await Promise.resolve();
  assert.ok(view.followedCanvas().svg);
  assert.notEqual(view.followedCanvas().svg, oldSvg);
  view.showOwn();
  assert.deepEqual(watches, ["a", null, "a", null]);
});

test("panel-only updates skip canvas movement and layout while applying every panel snapshot", async (t) => {
  const { counts, send } = follower();
  send();
  await Promise.resolve();
  const before = { ...counts };
  const start = performance.now();
  for (let i = 0; i < 2000; i++) send({ panels: { selected: String(i) } });
  t.diagnostic(`2000 panel-only updates: ${(performance.now() - start).toFixed(2)} ms; move=${counts.move - before.move}, size=${counts.size - before.size}, render=${counts.render - before.render}`);
  assert.equal(counts.panels, 2000);
  assert.equal(counts.canvasChange - before.canvasChange, 2000);
  assert.equal(counts.render, before.render);
  assert.equal(counts.move, before.move);
  assert.equal(counts.size, before.size);
});

test("button-only observed hover retains the canvas while unrelated or unsupported changes render normally", async () => {
  let applied = 0;
  const { counts, send, view } = follower({ applyButtons(_mount, _root, _session, rows) {
    if (rows?.some(([, state]) => !["up", "over"].includes(state))) return;
    applied++;
    return true;
  } });
  const root = { tag: "component" };
  const scene = (state, options = {}, observation = {}) => ({ root, selection: [], editing: false, options: {
    size: [1920, 1080], playing: true, playSession: "play", ...options,
    observation: { frames: [], scroll: [], buttons: [["root:button", state]], ...observation },
  } });
  send({ scene: scene("up") }); await Promise.resolve();
  const first = view.followedCanvas().svg;
  for (let index = 0; index < 10; index++) {
    send({ scene: scene(index % 2 ? "up" : "over") }); await Promise.resolve();
    assert.equal(view.followedCanvas().svg, first);
  }
  assert.equal(counts.render, 1);
  assert.equal(applied, 10);
  const before = applied;
  for (const next of [scene("over", { device: "phone" }), scene("up", {}, { controllers: [["root", [["page", "1"]]]] }),
    scene("over", {}, { frames: [["root", [{ time: 1 }]]] }), scene("up", {}, { scroll: [["root", [0, 10]]] }),
    scene("over", { interactions: [["field", "value"]] })]) {
    send({ scene: next }); await Promise.resolve();
  }
  assert.equal(applied, before, "options, controllers, frame, scroll and interaction changes do not enter the hover path");
  const renders = counts.render;
  send({ scene: scene("down") }); await Promise.resolve();
  assert.equal(counts.render, renders + 1);
});

test("frames that reuse the received canvas skip scene serialization", async () => {
  const { counts, send, stages } = follower();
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
  assert.equal(stages[0].assetsFrom, undefined);
  assert.equal(stages[1].assetsFrom, stages[0].mount);
  assert.notEqual(stages[1].mount, stages[0].mount);
});

test("followed editor selection reuses the canvas for single, multiple and cleared selections", async () => {
  const { send, counts, view, stages } = follower();
  const base = { editing: true, root: { tag: "component", testKeys: ["0:0:1", "0:0:2", "0:0:3"] },
    options: { size: [1920, 1080] }, selection: ["0:0:1"] };
  send({ scene: base });
  await Promise.resolve();
  const first = view.followedCanvas().svg;
  const selected = () => first.children.filter(node => node.attributes.has("data-fairy-selected")).map(node => node.dataset.fairyKey);
  const tabStops = () => first.children.filter(node => node.attributes.get("tabindex") === "0").map(node => node.dataset.fairyKey);
  for (const selection of [["0:0:2"], ["0:0:1", "0:0:3"], []]) {
    send({ scene: { ...base, selection } });
    await Promise.resolve();
    assert.equal(view.followedCanvas().svg, first);
    assert.deepEqual(selected(), selection);
    assert.deepEqual(tabStops(), selection);
    assert.equal(stages[0].mount.attributes.has("data-object-selection"), selection.length > 0);
  }
  assert.equal(counts.render, 1);
  send({ scene: { ...base, root: { ...base.root, attrs: { name: "different" } }, selection: ["0:0:3"] } });
  await Promise.resolve();
  assert.equal(counts.render, 2);
  assert.notEqual(view.followedCanvas().svg, first);
  assert.equal(view.followedCanvas().svg.children[2].attributes.has("data-fairy-selected"), true);
});

test("Team View retains the committed canvas for motion samples and redraws until other state is committed", async () => {
  const applied = [];
  let unblock;
  const { counts, send, view } = follower({
    applyPositions(mount, root, session, observation, canAdvance) {
      applied.push({ mount, root, session, ...observation, canAdvance });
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
  assert.equal(applied[0].canAdvance(), true);
  const shared = sample(1);
  shared.options.observation.safeLayouts = [["root", [["target", [0, 0, 10, 10]]]]];
  send({ scene: shared });
  const sharedMotion = applied.pop();
  assert.deepEqual(sharedMotion.safeLayouts, shared.options.observation.safeLayouts);
  assert.equal(applied[0].canAdvance(), false);

  send({ scene: sample(2, { device: "new" }) });
  send({ scene: sample(3, { device: "new" }) });
  assert.equal(sharedMotion.canAdvance(), false);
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

const controllerScene = (page) => ({ editing: true, options: { size: [1920, 1080], pages: [["panel", page]] } });

test("returning to the displayed Controller page cancels staging and lets the next page render immediately", async () => {
  let finishB;
  const { counts, send, stages, view } = follower({ finishRender({ scene }) {
    if (scene.options.pages[0][1] === "B") return new Promise(resolve => { finishB = resolve; });
  } });
  send({ scene: controllerScene("A") });
  await Promise.resolve();
  const first = view.followedCanvas().svg;
  send({ scene: controllerScene("B") });
  send({ scene: controllerScene("A") });
  assert.equal(stages[1].mount.parentElement, undefined);
  assert.equal(view.followedCanvas().svg, first);
  send({ scene: controllerScene("C") });
  await Promise.resolve();
  assert.equal(counts.render, 3);
  const third = stages[2].mount.firstElementChild;
  assert.equal(view.followedCanvas().svg, third);
  finishB(true);
  await Promise.resolve();
  assert.equal(view.followedCanvas().svg, third);
  assert.equal(counts.move, 2);
});

test("a Controller burst drops one obsolete frame and still presents progress if updates continue", async () => {
  const finish = new Map();
  const { counts, send, stages, view } = follower({ finishRender({ scene }) {
    const page = scene.options.pages[0][1];
    if (page !== "A") return new Promise(resolve => finish.set(page, resolve));
  } });
  send({ scene: controllerScene("A") });
  await Promise.resolve();
  const first = view.followedCanvas().svg;
  send({ scene: controllerScene("B") });
  send({ scene: controllerScene("C") });
  finish.get("B")(true);
  await Promise.resolve();
  assert.equal(view.followedCanvas().svg, first);
  assert.equal(counts.render, 3);
  assert.equal(counts.move, 1);

  send({ scene: controllerScene("D") });
  finish.get("C")(true);
  await Promise.resolve();
  assert.equal(view.followedCanvas().svg, stages[2].mount.firstElementChild);
  assert.equal(counts.render, 4);
  finish.get("D")(true);
  await Promise.resolve();
  assert.equal(view.followedCanvas().svg, stages[3].mount.firstElementChild);
  assert.equal(counts.move, 3);
});

test("Team View preserves the displayed SVG for scroll-only samples and redraws for layout changes", async () => {
  const applied = [];
  const { counts, send, view } = follower({ applyScroll(mount, _root, session, scroll) {
    applied.push({ svg: mount.firstElementChild, session, scroll });
    return true;
  } });
  const scene = (offset, { frames = [], device } = {}) => ({
    editing: false, options: { size: [1920, 1080], playing: true, playSession: "play", device,
      observation: { scroll: [["root:component", [0, offset]]], frames } },
  });
  send({ scene: scene(0) });
  await Promise.resolve();
  const first = view.followedCanvas().svg;
  const before = { ...counts };
  send({ scene: scene(25) });
  send({ scene: scene(50) });
  assert.deepEqual(applied, [25, 50].map(offset => ({ svg: first, session: "play", scroll: [["root:component", [0, offset]]] })));
  assert.equal(view.followedCanvas().svg, first);
  assert.equal(counts.render, before.render);
  assert.equal(counts.size, before.size);
  assert.equal(counts.canvasChange, before.canvasChange);

  send({ scene: scene(65, { device: "phone" }) });
  await Promise.resolve();
  send({ scene: scene(70, { device: "phone", frames: [["root", [{ name: "move", time: 1 }]]] }) });
  await Promise.resolve();
  assert.equal(applied.length, 2);
  assert.equal(counts.render, before.render + 2);
});

test("ordered XY samples keep editor layout idle until the canvas or panel changes", async () => {
  let moved = 0;
  const { counts, send, view } = follower({ applyPositions() { moved++; return true; } });
  const panels = { inspector: "initial" };
  const root = { tag: "component" };
  const sample = (time) => ({ root, panels, editing: false, options: {
    playing: true, playSession: "play", size: [1920, 1080],
    observation: { frames: [["root", [{ name: "move", time }]]] },
  } });
  send({ scene: sample(0) });
  await Promise.resolve();
  const first = view.followedCanvas().svg;
  const before = { ...counts };
  for (let i = 1; i <= 2000; i++) send({ scene: sample(i) });
  assert.equal(moved, 2000);
  assert.equal(view.followedCanvas().svg, first);
  assert.equal(counts.canvasChange, before.canvasChange);

  const changed = { ...sample(2000), panels: { inspector: "new" } };
  send({ scene: changed });
  assert.equal(counts.canvasChange, before.canvasChange + 1);
  assert.equal(view.followedCanvas().svg, first);

  send({ scene: { ...changed, root: { ...root, attrs: { name: "changed" } } } });
  await Promise.resolve();
  assert.equal(moved, 2000);
  assert.equal(counts.render, before.render + 1);
  assert.equal(counts.canvasChange, before.canvasChange + 2);
  assert.notEqual(view.followedCanvas().svg, first);
});

test("Play applies the first observation immediately and coalesces the rest before repaint", async () => {
  for (const kind of ["position", "scroll", "button"]) {
    const frames = [], applied = [];
    const { counts, send, view } = follower({
      requestAnimationFrame(draw) { return frames.push(draw); },
      applyPositions: (_mount, _root, _session, observation) => applied.push(observation.frames[0][1][0].time),
      applyScroll: (_mount, _root, _session, scroll) => applied.push(scroll[0][1][1]),
      applyButtons: (_mount, _root, _session, buttons) => applied.push(buttons[0][1]),
    });
    const root = { tag: "component" };
    const observation = (value) => kind === "position" ? { frames: [["root", [{ name: "move", time: value }]]] } :
      kind === "scroll" ? { scroll: [["root:component", [0, value]]] } :
        { buttons: [["root:button", value % 2 ? "over" : "up"]] };
    const sample = (value, device) => ({ root, editing: false, options: {
      playing: true, playSession: "play", device, size: [1920, 1080], observation: observation(value),
    } });
    send({ scene: sample(0) });
    await Promise.resolve();
    const firstArt = view.followedCanvas().svg;
    for (let value = 1; value <= 2000; value++) send({ scene: sample(value) });
    assert.deepEqual(applied, [kind === "button" ? "over" : 1], kind);
    assert.equal(frames.length, 1, kind);
    frames.shift()();
    assert.deepEqual(applied, kind === "button" ? ["over", "up"] : [1, 2000], kind);
    assert.equal(view.followedCanvas().svg, firstArt, kind);
    assert.equal(counts.render, 1, kind);

    send({ scene: sample(2001) });
    send({ scene: sample(0, "phone") });
    await Promise.resolve();
    assert.equal(counts.render, 2, kind);
    assert.notEqual(view.followedCanvas().svg, firstArt, kind);
    frames.shift()();
    assert.equal(applied.length, 2, "a full redraw supersedes the queued " + kind + " sample");
  }
});

test("gesture updates change positions without resizing the SVG and clear movement", async (t) => {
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
  t.diagnostic(`2001 gesture/matching-panel updates: ${(performance.now() - start).toFixed(2)} ms; move=${counts.move - before.move}, size=${counts.size - before.size}, render=${counts.render - before.render}`);
  assert.equal(counts.move - before.move, 1001);
  assert.equal(counts.size, before.size);
  assert.equal(counts.render, before.render);
  assert.deepEqual(moves.at(-2), { keys: ["node"], offset: [999, 0] });
  assert.equal(moves.at(-1), null);
  send({ gesture: { keys: ["node"], offset: [999, 0] }, size: [1080, 1920] });
  await Promise.resolve();
  assert.equal(counts.render, before.render + 1);
  assert.equal(counts.size, before.size + 1);
  assert.deepEqual(moves.at(-1), { keys: ["node"], offset: [999, 0] });
});

test("the follower paints the latest drag sample once per frame and drops old tab gestures", async (t) => {
  const frames = [];
  const { counts, moves, send, peer, view } = follower({ requestAnimationFrame(draw) { return frames.push(draw); } });
  send();
  await Promise.resolve();
  const prepared = { ...counts };
  for (let i = 1; i <= 200; i++) send({ gesture: { keys: ["node"], offset: [i, 0] } });
  assert.equal(frames.length, 1);
  assert.equal(counts.move, prepared.move);
  assert.equal(counts.layoutReads, prepared.layoutReads);
  frames.shift()();
  assert.deepEqual(moves.at(-1), { keys: ["node"], offset: [200, 0] });
  assert.equal(counts.move, prepared.move + 1);
  assert.equal(counts.layoutReads, prepared.layoutReads + 1);
  assert.equal(counts.render, prepared.render);
  t.diagnostic("200 received samples, one SVG transform pass and one layout read");

  send({ gesture: { keys: ["node"], offset: [201, 0] } });
  send();
  assert.equal(frames.length, 1);
  frames.shift()();
  assert.equal(moves.at(-1), null, "the release wins over an older movement in the same frame");
  assert.equal(counts.move, prepared.move + 2);

  send({ gesture: { keys: ["node"], offset: [202, 0] } });
  const scene = { editing: true, selection: [], root: { tag: "component" }, options: { size: [400, 300] } };
  view.update({ view: { ...peer, path: "next.xml", version: 205, scene } });
  await Promise.resolve();
  assert.equal(view.followTarget().peer.path, "next.xml");
  const changedTab = { ...counts };
  frames.shift()();
  assert.deepEqual(counts, changedTab);
  assert.equal(moves.at(-1), null);
});


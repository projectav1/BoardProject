import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { patchLiveScene } from "../widgets/studio/fairy-live-scene.mjs";
import { installFairyLiveView } from "../widgets/studio/fairy-live-view.mjs";
import { equivalentPreviewDevice, treeClickCount } from "../widgets/studio/fairy-preview.mjs";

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

function follower({ applyPositions, applyScroll, applyButtons, finishRender, equivalentDevice, requestAnimationFrame, onCanvasChange, sendInteraction,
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
  const roster = new Node();
  page.append(stage);
  stage.append(viewport);
  const moves = [];
  const stages = [];
  const panelHides = [];
  const view = installFairyLiveView({
    viewport, roster, context, watch, equivalentDevice, sendInteraction,
    move(_mount, gesture) { counts.move++; moves.push(gesture); },
    panels: { show() { counts.panels++; }, hide(options) { panelHides.push(options); } },
    onCanvasChange(kind) { counts.canvasChange++; onCanvasChange?.(kind); },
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
  return { counts, moves, stages, view, peer, picker, roster, panelHides, send({ gesture, panels, size = [1920, 1080], tooltip, scene, movieClock } = {}) {
    view.update({ view: { ...peer, version: ++version, gesture, tooltip, movieClock,
      scene: scene ?? { editing: true, options: { size }, ...(panels && { panels }) } } });
  } };
}

test("equivalent follower devices reuse the SVG while actual device layout changes redraw", async () => {
  const root = { attrs: { size: "1920,1080" } };
  const phone = { resolutionX: 1920, resolutionY: 1080, dpi: 96 };
  const source = { settings: { Adaptation: { scaleMode: "ConstantPhysicalSize", defaultSpriteDPI: 96 } }, deviceProfiles: [
    { ...phone, name: "One" }, { ...phone, name: "Two" }, { ...phone, name: "Dense", dpi: 144 },
    { ...phone, name: "Notched", orientations: [{ orientation: 3, safeArea: { x: 20, y: 0, width: 1900, height: 1080 } }] },
  ] };
  const fixture = follower({ equivalentDevice: ({ scene }, before) => equivalentPreviewDevice(scene.root, source, scene.options, before) });
  const send = (device, options) => fixture.send({ scene: { root, editing: true, selection: [], options: { device, size: [1920, 1080], ...options } } });
  const svg = () => fixture.view.followedCanvas().svg;
  send("One");
  await Promise.resolve();
  const first = svg();
  send("Two");
  send("One");
  send("Two");
  await Promise.resolve();
  assert.equal(svg(), first);
  assert.equal(fixture.counts.render, 1);

  send("Two", { pages: [["mode", "1"]] });
  await Promise.resolve();
  assert.notEqual(svg(), first, "the active Controller page still redraws");
  assert.equal(fixture.counts.render, 2);
  send("Notched");
  await Promise.resolve();
  assert.equal(fixture.counts.render, 3, "Safe Area must match, even at identical physical resolution");
  send("Dense");
  await Promise.resolve();
  assert.equal(fixture.counts.render, 4, "physical scaling must match, even at identical physical resolution");
});

test("guide visibility can change while a follower render is pending without replacing its artwork", async () => {
  let finish;
  const fixture = follower({ finishRender: () => new Promise(resolve => { finish = resolve; }) });
  const send = (showSafeArea, safeArea) => fixture.send({ scene: { editing: true, selection: [],
    options: { size: [1920, 1080], device: "Phone", showSafeArea, safeArea } } });
  send(true);
  send(false);
  finish(true);
  await Promise.resolve();
  const svg = fixture.view.followedCanvas().svg;
  send(true);
  send(false);
  assert.equal(fixture.counts.render, 1);
  assert.equal(fixture.view.followedCanvas().svg, svg);

  send(false, [10, 0, 1910, 1080]);
  assert.equal(fixture.counts.render, 2);
  finish(true);
  await Promise.resolve();
  assert.notEqual(fixture.view.followedCanvas().svg, svg);
});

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

test("the watcher roster follows the committed tab immediately and older descriptors cannot roll it back", async () => {
  const { view, peer, picker, roster } = follower();
  const participants = [
    { id: "presenter", liveId: peer.id, canvasId: peer.id, name: peer.name, path: peer.path, revision: 1 },
    { id: "follower", canvasId: peer.id, name: "Viewer", path: peer.path, revision: 1 },
    { id: "new-page", name: "Second-page editor", path: "second.xml", revision: 1 },
    { id: "old-page", name: "First-page editor", path: peer.path, revision: 1 },
  ];
  const scene = { editing: true, selection: [], options: { size: [1920, 1080] } };
  const names = () => roster.children[1].children.map((row) => row.children[1].textContent);
  view.update({ participants, view: { ...peer, scene } });
  assert.deepEqual(names(), ["Presenter", "Viewer", "First-page editor"]);
  const second = { ...peer, version: 2, path: "second.xml", scene };
  view.update({ view: second });
  assert.equal(picker.children[1].textContent, "Presenter · second");
  assert.deepEqual(names(), ["Presenter", "Viewer", "Second-page editor"]);

  view.update({ view: { ...second, version: 4 } });
  await Promise.resolve();
  view.update({ peers: [{ ...peer, path: "third.xml", version: 3 }] });
  assert.equal(view.followTarget().peer.path, "second.xml");
  assert.ok(view.followedCanvas().svg);
});

test("temporary missing presenter panels preserve the viewer's panel visibility for the same follow target", async () => {
  const { view, send, panelHides, counts } = follower();
  const panels = { tabs: "<nav>Page</nav>" };
  send({ panels });
  await Promise.resolve();
  for (let frame = 0; frame < 500; frame++) send({ panels, gesture: { keys: ["node"], offset: [frame, 0] } });
  assert.equal(counts.panels, 1, "an identical panel snapshot is not applied again");
  send();
  assert.equal(panelHides.at(-1)?.preserveVisibility, true);
  send({ panels });
  view.update({ peers: [] });
  assert.equal(panelHides.at(-1)?.preserveVisibility, true);
  view.showOwn();
  assert.equal(panelHides.at(-1)?.preserveVisibility, false);
});

test("tab transitions discard obsolete staged canvases and wait for the roster's matching committed component", async () => {
  let finishSecond;
  const actions = [];
  const fixture = follower({
    sendInteraction(_id, action) { actions.push(action); return true; },
    finishRender: snapshot => snapshot.path === "second.xml" ? new Promise(resolve => { finishSecond = resolve; }) : true,
  });
  const scene = { editing: true, selection: [], root: { testKeys: [] }, options: { size: [1920, 1080], branch: "main" } };
  fixture.send({ scene });
  await Promise.resolve();
  const first = fixture.stages[0].mount;
  const artwork = first.parentElement;
  fixture.view.update({ view: { ...fixture.peer, path: "second.xml", version: 2, scene } });
  assert.equal(fixture.view.followedCanvas().svg, undefined, "the former tab is not shown as the new component");
  assert.equal(artwork.firstElementChild, first, "the last committed canvas stays visible while staging the next tab");
  assert.equal(artwork.inert, true);
  assert.equal(fixture.view.interact({ kind: "select-node", key: "0:0" }), false);
  assert.deepEqual(actions, []);
  fixture.view.update({ peers: [{ ...fixture.peer, path: "third.xml", version: 3 }] });
  finishSecond(true);
  await Promise.resolve();
  assert.equal(fixture.view.followedCanvas().svg, undefined, "an obsolete completed second-tab render cannot commit");
  assert.equal(artwork.firstElementChild, first);
  const rendered = fixture.counts.render;
  fixture.view.update({ view: { ...fixture.peer, path: "second.xml", version: 3, scene } });
  assert.equal(fixture.counts.render, rendered, "an equal-version frame for a different path cannot override the roster");
  fixture.view.update({ view: { ...fixture.peer, path: "third.xml", version: 3, scene } });
  await Promise.resolve();
  assert.ok(fixture.view.followedCanvas().svg);
  assert.equal(fixture.view.followTarget().peer.path, "third.xml");
  assert.notEqual(artwork.firstElementChild, first);
  assert.equal(artwork.inert, false);
  assert.equal(fixture.view.interact({ kind: "select-node", key: "0:0" }), true);
  assert.deepEqual(actions.map(({ path }) => path), ["third.xml"]);
});

test("a new revision with the same root replaces the retained canvas after a failed render", async () => {
  const { view, peer, send, counts, stages } = follower({ finishRender: snapshot => snapshot.version !== 2 });
  const scene = { editing: true, selection: [], root: { testKeys: [] }, options: { size: [1920, 1080] } };
  send({ scene });
  await Promise.resolve();
  const first = stages[0].mount;
  const artwork = first.parentElement;
  view.update({ view: { ...peer, revision: 2, version: 2, scene } });
  await Promise.resolve();
  assert.equal(counts.render, 2, "equal root XML can have different saved dependencies in the new revision");
  assert.equal(artwork.firstElementChild, first);
  assert.equal(view.followedCanvas().svg, undefined);
  view.update({ view: { ...peer, revision: 2, version: 3, scene } });
  await Promise.resolve();
  assert.equal(counts.render, 3);
  assert.equal(artwork.firstElementChild, stages[2].mount);
  assert.equal(view.followedCanvas().revision, 2);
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

test("branch navigation resumes the selected presenter only after they publish in the destination", async () => {
  let workspaceId = "team";
  const watches = [];
  const { view, peer, counts, picker } = follower({ context: () => workspaceId ? { workspaceId } : null,
    watch: id => watches.push(id) });
  const presenter = { ...peer, followKey: "same-presenter" };
  const scene = { root: { attrs: { size: "1920,1080" } }, editing: true, options: { size: [1920, 1080] },
    panels: { tabs: "parent tabs" } };
  view.update({ peers: [presenter], view: { ...presenter, scene } });
  await Promise.resolve();
  assert.ok(view.followedCanvas().svg);

  view.moveFollowToBranch("branch");
  workspaceId = null;
  view.update({ peers: [] });
  workspaceId = "branch";
  view.update({ peers: [{ ...presenter, id: "another-session", followKey: "different-presenter" }] });
  assert.equal(view.followedCanvas(), undefined);
  assert.deepEqual(watches, ["a", null]);

  const branchPresenter = { ...presenter, id: "branch-presenter", path: "new-tab.xml" };
  view.update({ peers: [branchPresenter] });
  assert.equal(picker.value, branchPresenter.id);
  assert.deepEqual(watches, ["a", null, branchPresenter.id]);
  view.update({ view: { ...branchPresenter, scene: { ...scene, panels: { tabs: "branch tabs" } } } });
  await Promise.resolve();
  assert.equal(counts.panels, 2);
  assert.equal(view.followedCanvas().path, "new-tab.xml");
  assert.ok(view.followedCanvas().svg);

  view.moveFollowToBranch("second-branch");
  workspaceId = "second-branch";
  view.update({ peers: [] });
  view.showOwn();
  view.update({ peers: [{ ...presenter, id: "second-branch-presenter" }] });
  assert.equal(view.followedCanvas(), undefined);
});

test("a missing presenter releases active gestures and resumes the selected presenter without stale commands", async () => {
  const source = readFileSync(new URL("../widgets/studio/fairy-live-view.mjs", import.meta.url), "utf8");
  const section = (start, end) => source.slice(source.indexOf(start), source.indexOf(end));
  const peer = { id: "presenter", path: "page.xml", revision: 1, version: 1 };
  const captures = new Set([2]), intervals = new Set([7, 8]), actions = [];
  const state = {
    workspaceId: "team", context: () => ({ workspaceId: "team" }), peers: new Map([[peer.id, peer]]), participants: [],
    followed: peer, latest: { view: { scene: { options: { playing: true, playSession: "play" } } } },
    shown: { playing: true, playSession: "play" }, pending: undefined, treeClicks: {},
    sliderGesture: { key: "slider", pointerId: 2 },
    scrollGesture: { key: "list", pointerId: 2, heartbeat: 7 },
    playPress: { key: "button", pointerId: 2, heartbeat: 8 },
    window: { clearInterval: id => intervals.delete(id) },
    artwork: { hasPointerCapture: id => captures.has(id), releasePointerCapture: id => captures.delete(id) },
    sendInteraction: (...args) => { actions.push(args); return true; },
    validPeer: () => true, follow: value => { state.followed = value; },
    clearArtwork: () => { state.latest = state.shown = undefined; },
    onCanvasChange() {}, label() {}, message() {}, options() {}, paintRoster() {}, t: (_tr, en) => en,
  };
  const refresh = runInNewContext(
    section("  function interact(action)", "  function sharedInputAt(") +
    section("  function playClickModifiers(", "  function handleSlider(") +
    section("  function scrollSample(", "  function options()") +
    section("  function refresh(nextPeers, nextParticipants)", "  function deferObservedFrame()") + "\nrefresh", state);
  refresh([]);
  assert.equal(intervals.size, 0);
  assert.equal(captures.size, 0);
  assert.equal(state.sliderGesture, undefined);
  assert.equal(state.scrollGesture, undefined);
  assert.equal(state.playPress, undefined);
  assert.equal(state.followed, peer);
  assert.deepEqual(actions, [], "an unavailable presenter receives no cancel or release retries");

  const watches = [];
  const fixture = follower({ watch: id => watches.push(id) });
  fixture.send();
  await Promise.resolve();
  const oldSvg = fixture.view.followedCanvas().svg;
  fixture.view.update({ peers: [], view: null });
  assert.equal(fixture.view.followTarget().peer.id, fixture.peer.id);
  assert.equal(fixture.view.followedCanvas().svg, undefined);
  fixture.view.update({ peers: [fixture.peer] });
  fixture.send();
  await Promise.resolve();
  assert.ok(fixture.view.followedCanvas().svg);
  assert.notEqual(fixture.view.followedCanvas().svg, oldSvg);
  assert.deepEqual(watches, [fixture.peer.id], "the explicit presenter selection survives temporary absence");
});

test("panel-only updates skip canvas movement and layout while applying every panel snapshot", async (t) => {
  const editor = readFileSync(new URL("../widgets/studio/fairy-editor.mjs", import.meta.url), "utf8");
  const begin = editor.indexOf("onCanvasChange: (kind)") + "onCanvasChange: ".length;
  const editorUpdates = { play: 0, group: 0, notes: 0, presence: 0 };
  const onCanvasChange = runInNewContext(editor.slice(begin, editor.indexOf("\n  },", begin) + 4), {
    paintPlay: () => editorUpdates.play++, paintGroupScope: () => editorUpdates.group++,
    canvasLiveView: { followedCanvas: () => true }, canvasNotes: { close: () => editorUpdates.notes++ },
    canvasPresence: { position: () => editorUpdates.presence++ },
  });
  const { counts, send } = follower({ onCanvasChange });
  send();
  await Promise.resolve();
  const before = { ...counts };
  const editorBefore = { ...editorUpdates };
  const start = performance.now();
  for (let i = 0; i < 2000; i++) send({ panels: { popup: "edit-menu", popupScroll: [i, .5] } });
  t.diagnostic(`2000 panel-only updates: ${(performance.now() - start).toFixed(2)} ms; move=${counts.move - before.move}, size=${counts.size - before.size}, render=${counts.render - before.render}`);
  assert.equal(counts.panels, 2000);
  assert.equal(counts.canvasChange - before.canvasChange, 2000);
  assert.equal(counts.render, before.render);
  assert.equal(counts.move, before.move);
  assert.equal(counts.size, before.size);
  assert.deepEqual(editorUpdates, { ...editorBefore, presence: editorBefore.presence + 2000 });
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
  assert.equal(serialized, 0);
  assert.equal(counts.render, 1);
  assert.equal(counts.panels, 1);
  send({ scene: { ...scene, options: { size: [1080, 1920] } } });
  await Promise.resolve();
  assert.equal(serialized, 0);
  assert.equal(counts.render, 2);
  assert.equal(stages[0].assetsFrom, undefined);
  assert.equal(stages[1].assetsFrom, stages[0].mount);
  assert.notEqual(stages[1].mount, stages[0].mount);
});

test("observation deltas reuse the committed template drafts and draw when a draft changes or is removed", async () => {
  let scrolled = 0;
  const { counts, send, view } = follower({ applyScroll() { scrolled++; return true; } });
  const draft = { tag: "component", key: "0", attrs: { size: "100,80" }, children: [] };
  const path = "assets/Package/Panel.xml";
  const root = { tag: "component" };
  let scene = { root, editing: false, options: {
    size: [1920, 1080], playing: true, playSession: "play",
    templateDrafts: [[path, "draft", draft]],
    observation: { scroll: [["root:component", [0, 0]]] },
  } };
  send({ scene });
  await Promise.resolve();
  const first = view.followedCanvas().svg;
  for (const offset of [10, 20, 30]) {
    scene = patchLiveScene(scene, { observationDelta: { scroll: [["root:component", [0, offset]]] } });
    send({ scene });
  }
  assert.equal(scrolled, 3);
  assert.equal(view.followedCanvas().svg, first);

  scene = { ...scene, options: { ...scene.options, templateDrafts: [[path, "draft", structuredClone(draft)]] } };
  send({ scene });
  assert.equal(counts.render, 1, "an equivalent draft in a new full frame retains the canvas");
  scene = { ...scene, options: { ...scene.options, templateDrafts: [[path, "draft", { ...draft, attrs: { size: "120,80" } }]] } };
  send({ scene });
  await Promise.resolve();
  assert.equal(counts.render, 2);
  assert.notEqual(view.followedCanvas().svg, first);
  assert.equal(scrolled, 3, "an XML edit cannot use the scroll-only path");

  const { templateDrafts, ...options } = scene.options;
  send({ scene: { ...scene, options } });
  await Promise.resolve();
  assert.equal(counts.render, 3);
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

test("a burst of XML updates skips one obsolete canvas and compares only changed source nodes", async () => {
  const finish = new Map();
  const { send, stages, view } = follower({ finishRender({ scene }) {
    const width = scene.root.attrs.size;
    if (width !== "A") return new Promise(resolve => finish.set(width, resolve));
  } });
  let textReads = 0;
  const source = { tag: "component", key: "0", attrs: { size: "A" }, children: [
    { tag: "text", key: "0:0", attrs: { get text() { textReads++; return "Kept in the scene"; } }, children: [] },
  ] };
  let scene = { ...controllerScene("A"), root: source, options: {
    ...controllerScene("A").options, templateDrafts: [["assets/Test/child.xml", "draft", source]],
  } };
  send({ scene });
  await Promise.resolve();
  const first = view.followedCanvas().svg;
  function update(width) {
    const edits = [["0", "size", width]];
    scene = patchLiveScene(scene, { rootAttrs: edits, templateAttrs: [[0, edits]] });
    send({ scene });
  }
  update("B");
  update("C");
  finish.get("B")(true);
  await Promise.resolve();
  assert.equal(view.followedCanvas().svg, first);
  assert.equal(stages[1].mount.parentElement, undefined);
  update("D");
  finish.get("C")(true);
  await Promise.resolve();
  assert.equal(view.followedCanvas().svg, stages[2].mount.firstElementChild);
  finish.get("D")(true);
  await Promise.resolve();
  assert.equal(view.followedCanvas().svg, stages[3].mount.firstElementChild);
  assert.equal(textReads, 0, "stable scene and template XML are never serialized during the update burst");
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

test("follower scrolling reuses artwork after a transition has finished", async () => {
  const scrollUpdates = [];
  const { counts, send, view } = follower({ applyScroll(_mount, _root, _session, scroll) {
    scrollUpdates.push(scroll[0][1][1]);
    return true;
  } });
  const root = { tag: "component" };
  const scene = (offset, { time = 1, active = false } = {}) => ({
    root, editing: false, options: { playing: true, playSession: "play", size: [960, 540], observation: {
      frames: [["root", [{ name: "slideIn", time, active, cycle: 0, began: 0 }]]],
      scroll: [["root:component", [0, offset]]],
    } },
  });
  send({ scene: scene(0) });
  await Promise.resolve();
  const artwork = view.followedCanvas().svg;
  for (const offset of [15, 30, 45]) {
    send({ scene: scene(offset) });
    await Promise.resolve();
  }
  assert.deepEqual(scrollUpdates, [15, 30, 45]);
  assert.equal(counts.render, 1);
  assert.equal(view.followedCanvas().svg, artwork);

  send({ scene: scene(50, { time: 2 }) });
  await Promise.resolve();
  send({ scene: scene(55, { time: 0.1, active: true }) });
  await Promise.resolve();
  send({ scene: scene(60, { time: 0.1, active: true }) });
  await Promise.resolve();
  assert.equal(counts.render, 4, "changed poses or active frames keep the normal render path");
  assert.deepEqual(scrollUpdates, [15, 30, 45]);
});

test("ordered XY samples keep editor layout idle until the canvas or panel changes", async () => {
  let moved = 0, layoutSerializations = 0;
  const { counts, send, view } = follower({ applyPositions() { moved++; return true; } });
  const panels = { inspector: "initial" };
  const root = { tag: "component" };
  const layouts = Object.assign([["root", [["0:1", [0, 0, 120, 80]]]]], {
    toJSON() { layoutSerializations++; return [...this]; },
  });
  let scene = { root, panels, editing: false, options: {
    playing: true, playSession: "play", size: [1920, 1080],
    observation: { layouts, frames: [["root", [{ name: "move", time: 0 }]]] },
  } };
  send({ scene });
  await Promise.resolve();
  const first = view.followedCanvas().svg;
  const before = { ...counts };
  for (let time = 1; time <= 2000; time++) {
    scene = patchLiveScene(scene, { observationDelta: { frames: [["root", [{ name: "move", time }]]] } });
    send({ scene });
  }
  assert.equal(moved, 2000);
  assert.equal(layoutSerializations, 1);
  assert.equal(view.followedCanvas().svg, first);
  assert.equal(counts.canvasChange, before.canvasChange);

  const changed = { ...scene, panels: { inspector: "new" } };
  send({ scene: changed });
  assert.equal(counts.canvasChange, before.canvasChange + 1);
  assert.equal(view.followedCanvas().svg, first);

  const changedRoot = { ...changed, root: { ...root, attrs: { name: "changed" } } };
  send({ scene: changedRoot });
  await Promise.resolve();
  assert.equal(moved, 2000);
  assert.equal(counts.render, before.render + 1);
  assert.equal(counts.canvasChange, before.canvasChange + 2);
  assert.notEqual(view.followedCanvas().svg, first);

  send({ scene: patchLiveScene(changedRoot, { observationDelta: { layouts: null } }) });
  await Promise.resolve();
  assert.equal(moved, 2000);
  assert.equal(counts.render, before.render + 2);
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


import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { gunzipSync } from "node:zlib";
import { diffLiveScene, isLatestSharedSample, patchLiveScene } from "../widgets/studio/fairy-live-scene.mjs";
import { toolbarCursorArea, toolbarCursorSelector, validPanelPopupCursorKey } from "../widgets/studio/fairy-cursor-controls.mjs";
import { panelCursorControl, panelPopupCursorAt, panelPopupCursorControl, validPanelCursorKey } from "../widgets/studio/fairy-live-panels.mjs";
import { browserUUID } from "../widgets/studio/fairy-uuid.mjs";

const moduleSource = readFileSync(new URL("../widgets/studio/fairy-presence.mjs", import.meta.url), "utf8")
  .replace(/^import [^\n]+\n/gm, "").replace(/^export /gm, "");
const followerSource = readFileSync(new URL("../widgets/studio/fairy-live-view.mjs", import.meta.url), "utf8");

function session(respond, rejectCompressed = false, openStream, timeOrigin) {
  let clock = 0, timer, appReads = 0;
  let context = "/api/workspaces/example/presence";
  const sent = [], received = [], encoding = [], views = [], liveUpdates = [], noteChanges = [], listeners = new Map();
  const document = {
      createElement: () => ({ setAttribute() {}, remove() {} }),
      querySelector() {}, getElementById() {}, elementFromPoint() {},
      addEventListener: (name, callback) => listeners.set(name, callback),
      documentElement: { get clientWidth() { appReads++; return 1000; }, clientHeight: 800, addEventListener() {} },
  };
  const install = runInNewContext(moduleSource + "\ninstallCanvasPresence", {
    document,
    window: { addEventListener: (name, callback) => listeners.set(name, callback) },
    crypto, browserUUID: () => browserUUID({ getRandomValues: bytes => crypto.getRandomValues(bytes) }),
    AbortController, AbortSignal, Blob, CompressionStream, Response, URLSearchParams, TextEncoder, TextDecoderStream, toolbarCursorArea,
    diffLiveScene, isLatestSharedSample, patchLiveScene, panelPopupCursorAt, panelPopupCursorControl, validPanelCursorKey, validPanelPopupCursorKey,
    performance: { now: () => clock, timeOrigin },
    setTimeout: (callback, delay) => { timer = { callback, delay }; },
    clearTimeout: () => { timer = undefined; },
  });
  const presence = install({
    viewport: { addEventListener() {} },
    context: () => context,
    request: async (url, { body, signal, headers }) => {
      if (body === undefined) return openStream(url, signal);
      const input = JSON.parse(typeof body === "string" ? body : gunzipSync(Buffer.from(await body.arrayBuffer())));
      sent.push(input);
      encoding.push(headers?.["Content-Encoding"]);
      if (rejectCompressed && headers?.["Content-Encoding"] === "gzip") throw Object.assign(new Error("Unsupported encoding"), { status: 415 });
      return { json: () => respond(input, sent.length, signal) };
    },
    onInteraction: (action) => received.push(action),
    onLive(update) {
      liveUpdates.push(update);
      if (update.view) views.push(update.view);
    },
    onNoteChanges: (paths) => noteChanges.push(Array.from(paths)),
  });
  presence.refresh();
  return { presence, sent, received, encoding, views, liveUpdates, noteChanges,
    get appReads() { return appReads; },
    get now() { return clock; },
    advance: (elapsed) => { clock += elapsed; },
    get delay() { return timer?.delay; },
    move: (x) => listeners.get("pointermove")({ clientX: x, clientY: 40, pointerId: 1 }),
    setHidden(hidden) { document.hidden = hidden; listeners.get("visibilitychange")(); },
    hide: () => listeners.get("pagehide")(),
    show: () => listeners.get("pageshow")(),
    changeContext(value) { context = value; presence.refresh(); },
    async poll() {
    const { callback, delay } = timer;
    timer = undefined;
    clock += delay;
    await callback();
  } };
}

test("a background presenter keeps its draft available and withdraws it on workspace departure", async () => {
  const client = session((input, call) => ({ presenceVersion: call, presenceSceneDelta: true, publishedVersion: input.live?.version ?? 1 }));
  const { presence, sent, poll } = client;
  const scene = { root: { tag: "component" }, options: {}, panels: { tabs: "branch tabs" } };
  presence.publishLive(scene, true);
  await poll();
  const base = sent.at(-1).live.version;

  client.setHidden(true);
  await poll();
  assert.equal(sent.at(-1).active, undefined, "hiding the tab does not retire the presentation");
  assert.equal(sent.at(-1).live, undefined);
  assert.equal(sent.at(-1).point, null);
  presence.publishLive({ ...scene, panels: { tabs: "latest branch tabs" } }, true);
  await poll();
  assert.equal(sent.at(-1).live.delta.base, base);
  assert.equal(sent.at(-1).live.delta.changes.tabs, "latest branch tabs");

  client.changeContext("/api/workspaces/example/presence?path=other.xml");
  presence.publishLive({ ...scene, panels: { tabs: "other tab active" } }, true);
  await poll();
  assert.equal(sent.at(-1).live.scene.panels.tabs, "other tab active");
  assert.equal(sent.at(-1).live.dirty, true);

  client.changeContext("/api/workspaces/other/presence");
  assert.equal(sent.at(-1).active, false);
  assert.equal(sent.at(-1).live, null);
  assert.equal(client.delay, undefined);
  client.setHidden(false);
  await poll();
  assert.equal(sent.at(-1).live, undefined, "a new branch never republishes the previous draft");
});

test("a streamed Play batch applies once, shares its POST acknowledgement, and stops on pagehide", async () => {
  const encoder = new TextEncoder();
  let streamSignal, stream;
  const interactions = [{ kind: "play", key: "root/first" }, { kind: "play", key: "root/second" }];
  const { presence, sent, received, poll, hide } = session((input, call) => ({
    presenceVersion: call, publishedVersion: input.live?.version ?? 1, interactionStream: true,
    interactions: call === 2 ? interactions : undefined, interactionVersion: call === 2 ? 1 : undefined,
  }), false, (url, signal) => {
    assert.match(url, /^\/api\/workspaces\/example\/presence\?session=[a-f0-9-]+$/);
    streamSignal = signal;
    return new Response(new ReadableStream({ start(controller) { stream = controller; } }), {
      headers: { "Content-Type": "application/x-ndjson; charset=utf-8" },
    });
  });
  presence.publishLive({ root: { tag: "component" }, options: {} });
  await poll();
  const frame = JSON.stringify({ interactions, interactionVersion: 1 });
  stream.enqueue(encoder.encode("\n" + frame.slice(0, 11)));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(received, []);
  stream.enqueue(encoder.encode(frame.slice(11) + "\n"));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(JSON.parse(JSON.stringify(received)), interactions);
  await poll();
  assert.equal(sent[1].interactionAck, 1);
  assert.equal(received.length, 2, "the fallback snapshot must not replay the stream batch");
  hide();
  assert.equal(streamSignal.aborted, true);
  stream.enqueue(encoder.encode(JSON.stringify({ interactions, interactionVersion: 2 }) + "\n"));
  stream.close();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(received.length, 2, "an old stream must stop delivering after pagehide");
});

test("a tree double-click is relayed as a single release and stays compatible with older servers", async () => {
  for (const supportsDoubleClick of [false, true]) {
    const { presence, sent, poll } = session(() => ({ playDoubleClick: supportsDoubleClick }));
    presence.watchLive("presenter");
    await poll();
    const value = { doubleClick: true, shiftKey: false, ctrlKey: false, metaKey: false };
    assert.ok(presence.interact("presenter", { kind: "play-release", key: "root/folder", value }));
    await poll();
    assert.deepEqual(sent[1].interaction, { kind: "play-release", key: "root/folder", value: supportsDoubleClick ? value : "click" });
  }
});

test("a role change discards an old publication and lets the editor publish again in the same room", async () => {
  let canPublish = false;
  const { presence, poll, sent } = session((input) => {
    if (input.live && !canPublish) throw Object.assign(new Error("Read only"), { status: 403 });
    return { publishedVersion: input.live?.version };
  });
  const oldScene = { root: { tag: "component", attrs: { name: "Old" } }, options: {} };
  presence.publishLive(oldScene);
  await poll();
  assert.equal(sent.at(-1).live.scene.root.attrs.name, "Old");
  presence.refresh({ roleChanged: true });
  await poll();
  assert.equal(sent.at(-1).live, undefined, "the viewer cannot send the former editor's scene");

  canPublish = true;
  const newScene = { root: { tag: "component", attrs: { name: "New" } }, options: {} };
  presence.refresh({ roleChanged: true });
  presence.publishLive(newScene);
  await poll();
  assert.equal(sent.at(-1).live.scene.root.attrs.name, "New");
});

test("cursor packets and layout changes share one placement using the latest geometry", async () => {
  const frames = [], requests = [];
  const listeners = new Map();
  let left = 80, measurements = 0, labelReads = 0, point = [0.25, 0.5], name = "Presenter";
  const box = (left, width, height) => ({ left, top: 0, width, height });
  const element = () => ({ children: [], style: { setProperty() {} }, setAttribute() {}, toggleAttribute() {},
    append(...nodes) { this.children.push(...nodes); }, remove() {}, namespaceURI: "svg",
    get scrollWidth() { labelReads++; return 70; }, get offsetHeight() { labelReads++; return 18; } });
  const viewport = { clientLeft: 0, clientTop: 0, clientWidth: 800, clientHeight: 600,
    getBoundingClientRect() { measurements++; return box(0, 800, 600); } };
  const body = element();
  const install = runInNewContext(moduleSource + "\ninstallCanvasPresence", {
    document: { body, createElement: element, createElementNS: element, querySelector() {}, getElementById() {}, addEventListener() {},
      fonts: { addEventListener(event, callback) { listeners.set(event, callback); } },
      documentElement: { clientWidth: 800, clientHeight: 600, addEventListener() {} } },
    window: { requestAnimationFrame(callback) { return frames.push(callback); },
      addEventListener(event, callback) { listeners.set(event, callback); } },
    crypto, browserUUID, AbortController, AbortSignal, URLSearchParams, toolbarCursorArea, performance,
    setTimeout(callback) { return requests.push(callback); }, clearTimeout() {},
  });
  const presence = install({ viewport, context: () => "/presence", scene: { querySelector: () => ({
    getScreenCTM: () => ({ a: 1, d: 1, e: left, f: 0 }), viewBox: { baseVal: { x: 0, y: 0, width: 200, height: 100 } },
  }) }, request: async () => ({ json: async () => ({ peers: [{ id: "presenter", name, color: "#112233", point }] }) }) });
  presence.refresh();
  await requests.shift()();
  point = [0.5, 0.5];
  await requests.shift()();
  left = 140;
  presence.position();
  presence.position();
  assert.equal(frames.length, 1);
  assert.equal(measurements, 0);
  frames.shift()();
  assert.equal(measurements, 1);
  assert.equal(labelReads, 2);
  assert.equal(body.children[0].children[0].style.transform, "translate(240px, 50px)");
  presence.position();
  frames.shift()();
  assert.equal(measurements, 2, "a later layout change can schedule a fresh placement");
  assert.equal(labelReads, 2, "repositioning a cursor should reuse its label size");
  name = "Renamed presenter";
  await requests.shift()();
  frames.shift()();
  assert.equal(labelReads, 4);
  listeners.get("resize")();
  frames.shift()();
  assert.equal(labelReads, 6);
  listeners.get("loadingdone")();
  frames.shift()();
  assert.equal(labelReads, 8);
});

test("followed scenes retain independent delta chains and ignore delayed absence or a switched stream", async () => {
  const id = "1".repeat(24);
  const peer = { id, followKey: "a".repeat(24) };
  const scene = { root: { tag: "component" }, options: {}, panels: { states: "Map" } };
  const initial = { ...peer, version: 1, sceneVersion: 1, scene };
  const delta = (version, base, changes) => ({ ...peer, version, sceneVersion: version, delta: { base, changes } });
  const oldAbsent = Promise.withResolvers();
  const newerSnapshot = Promise.withResolvers();
  const encoder = new TextEncoder();
  let stream, signal;
  const { presence, sent, views, liveUpdates, poll } = session((_input, call) => {
    if (call === 3) return oldAbsent.promise;
    if (call === 4) return newerSnapshot.promise;
    return { presenceVersion: call, presenceSceneStream: true, presenceSceneDelta: true, livePeers: [peer],
      liveView: call === 2 ? initial : undefined };
  }, false, (url, abortSignal) => {
    signal = abortSignal;
    const query = new URL(url, "http://localhost").searchParams;
    assert.equal(query.get("watch"), id);
    assert.equal(query.get("version"), "1");
    assert.equal(query.get("sceneVersion"), "1");
    return new Response(new ReadableStream({ start(controller) { stream = controller; } }), {
      headers: { "Content-Type": "application/x-ndjson" },
    });
  });
  async function frame(version, liveView) {
    stream.enqueue(encoder.encode(JSON.stringify({ presenceVersion: version, liveView }) + "\n"));
    await new Promise(resolve => setImmediate(resolve));
  }
  await poll();
  presence.watchLive(id);
  await poll();
  const absent = poll();
  await frame(3, delta(2, 1, { states: "Party" }));
  assert.equal(liveUpdates.at(-1).peers[0].followKey, peer.followKey, "a streamed frame retains the key used to resume following on branch switch");
  await frame(4, delta(3, 2, { options: { playing: true } }));
  oldAbsent.resolve({ presenceVersion: 3, livePeers: [], liveView: null });
  await absent;
  assert.equal(liveUpdates.at(-1).view, undefined);
  assert.equal(liveUpdates.at(-1).peers[0].id, id);
  assert.equal(views.at(-1).scene.panels.states, "Party");

  const snapshot = poll();
  await frame(5, delta(4, 3, { states: "Quest" }));
  newerSnapshot.resolve({ presenceVersion: 7, livePeers: [peer], liveView: delta(6, 3, { states: "Trade" }) });
  await snapshot;
  assert.equal(sent.at(-1).watch.sceneVersion, 3);
  assert.equal(views.at(-1).scene.panels.states, "Trade");
  await frame(6, delta(5, 4, { states: "Loading" }));
  await frame(8, delta(7, 5, { editing: true, states: "Gear" }));
  assert.deepEqual(views.map(view => view.version), [1, 2, 3, 4, 6, 7]);
  assert.equal(views.at(-1).scene.panels.states, "Gear");
  assert.equal(views.at(-1).scene.options.playing, true);

  presence.watchLive("2".repeat(24));
  assert.equal(signal.aborted, true);
  await frame(9, delta(8, 7, { states: "Stale" }));
  stream.close();
  assert.equal(views.at(-1).version, 7);
});

test("a decoded scene burst applies every delta and presents only the newest complete frame", async () => {
  const id = "1".repeat(24);
  const scene = { root: { tag: "component", key: "0", attrs: { size: "200,100" }, children: [] },
    options: { observation: { scroll: [] } }, panels: { states: "Map" } };
  const scroll = [["root:list", [0, 20]]];
  const initial = { id, version: 1, sceneVersion: 1, scene };
  let stream;
  const encoder = new TextEncoder();
  const { presence, views, sent, poll } = session((_input, call) => ({ presenceVersion: call, presenceSceneStream: true,
    presenceSceneDelta: true, presenceObservationDelta: true,
    livePeers: [{ id }], liveView: call === 1 ? initial : undefined }), false, () => new Response(
    new ReadableStream({ start(controller) { stream = controller; } }), { headers: { "Content-Type": "application/x-ndjson" } },
  ));
  presence.watchLive(id);
  await poll();
  const record = (version, changes) => JSON.stringify({ presenceVersion: version, liveView: {
    id, version, sceneVersion: version, delta: { base: version - 1, changes },
  } }) + "\n";
  const tail = record(4, { options: { playing: true } });
  stream.enqueue(encoder.encode(record(2, { rootAttrs: [["0", "size", "220,100"]] }) +
    record(3, { states: "Quest", observationDelta: { scroll } }) + tail.slice(0, 13)));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(views.map(({ version }) => version), [1, 3]);
  assert.equal(views.at(-1).scene.root.attrs.size, "220,100");
  assert.equal(views.at(-1).scene.panels.states, "Quest");
  assert.equal(JSON.stringify(views.at(-1).scene.options.observation.scroll), JSON.stringify(scroll));
  stream.enqueue(encoder.encode(tail.slice(13) + "invalid JSON\n"));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(views.map(({ version }) => version), [1, 3, 4]);
  assert.equal(views.at(-1).scene.options.playing, true);
  await poll();
  assert.equal(sent.at(-1).watch.sceneVersion, 4);
  stream.close();
});

test("a streamed disappearance clears the old presenter before a restarted scene in the same chunk", async () => {
  const id = "2".repeat(24);
  const scene = { root: { tag: "component" }, options: {} };
  let stream;
  const { presence, liveUpdates, poll } = session(() => ({ presenceVersion: 10, presenceSceneStream: true,
    livePeers: [{ id }], liveView: { id, version: 10, sceneVersion: 10, scene } }), false, () => new Response(
    new ReadableStream({ start(controller) { stream = controller; } }), { headers: { "Content-Type": "application/x-ndjson" } },
  ));
  presence.watchLive(id);
  await poll();
  const lines = [
    { presenceVersion: 11, liveView: { id, version: 11, sceneVersion: 10 } },
    { presenceVersion: 12, liveView: null },
    { presenceVersion: 13, liveView: { id, version: 1, sceneVersion: 1, scene: { ...scene, options: { playing: true } } } },
  ];
  stream.enqueue(new TextEncoder().encode(lines.map(line => JSON.stringify(line) + "\n").join("")));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(liveUpdates.slice(-3).map(({ view }) => view?.version ?? null), [10, null, 1]);
  assert.deepEqual(liveUpdates.at(-2).peers.map(({ id }) => id), []);
  assert.equal(liveUpdates.at(-1).view.scene.options.playing, true);
  stream.close();
});

test("presence does not force document geometry until a pointer is available", async () => {
  const idle = session(() => ({ presenceVersion: 1 }));
  await idle.poll();
  await idle.poll();
  assert.equal(idle.appReads, 0);
  idle.move(40);
  await idle.poll();
  assert.ok(idle.appReads > 0);
  assert.deepEqual(idle.sent.at(-1).point, [0.04, 0.05]);
});

test("presence refreshes only changed Canvas Note paths, including the followed component", async () => {
  const local = "assets/Test/Own.xml", watched = "assets/Test/Shared.xml";
  const hints = [
    [[local, 0], [watched, 0]],
    [[local, 0], [watched, 2]],
    [[local, 0], [watched, 2]],
    undefined,
    [[local, 4], [watched, 5]],
    [[local, -1], [watched, 5]],
  ];
  const { noteChanges, poll } = session((_input, call) => ({
    presenceVersion: call, noteVersions: hints[call - 1],
  }));
  for (const hint of hints) await poll();
  assert.deepEqual(noteChanges, [[watched], [local, watched]]);
});

test("the follower reuses a confirmed scene for gesture updates and can request a missing scene", async () => {
  const scene = { root: { tag: "component" }, options: {} };
  const edited = { ...scene, options: { playing: true } };
  const versions = [
    undefined,
    { version: 1, sceneVersion: 1, scene },
    { version: 2, sceneVersion: 1, gesture: { offset: [6, 8] } },
    { version: 3, sceneVersion: 3 },
    { version: 3, sceneVersion: 3, scene: edited },
    { version: 4, scene: edited },
  ];
  const id = "presenter";
  const { presence, sent, views, poll } = session((_input, call) => ({
    presenceVersion: call, livePeers: [{ id }],
    liveView: versions[call - 1] && { id, ...versions[call - 1] },
  }));
  await poll();
  presence.watchLive(id);
  for (let i = 1; i < versions.length; i++) await poll();
  assert.deepEqual(views.map(({ version }) => version), [1, 2, 3, 4]);
  assert.equal(views[1].scene, views[0].scene);
  assert.deepEqual(views[1].gesture.offset, [6, 8]);
  assert.equal(views[2].scene, edited);
  assert.deepEqual(sent[2].watch, { id, version: 1, sceneVersion: 1 });
  assert.deepEqual(sent[4].watch, { id, version: 2 });
  assert.equal(sent[4].since, undefined);
  assert.deepEqual(sent[5].watch, { id, version: 3, sceneVersion: 3 });
  await poll();
  assert.deepEqual(sent[6].watch, { id, version: 4 });
});

test("the publisher compresses negotiated large scenes and keeps cursor and older-server requests plain", async () => {
  for (const negotiated of [true, false]) {
    const { presence, sent, encoding, poll } = session(() => ({ presenceVersion: 1, presenceGzip: negotiated }));
    await poll();
    const scene = { root: { tag: "component", attrs: { remark: "Studio ".repeat(800) } }, options: {} };
    presence.publishLive(scene);
    await poll();
    assert.deepEqual(encoding, [undefined, negotiated ? "gzip" : undefined]);
    assert.deepEqual(sent[1].live.scene, scene);
  }
});

test("the publisher bases queued changes on the confirmed scene and resends a full scene if the server loses it", async () => {
  const root = { tag: "component" };
  const initial = { root, options: {}, panels: { inspector: "original", popup: "opened" } };
  const middle = { ...initial, panels: { inspector: "replacement ".repeat(480), popup: "opened" } };
  const newest = { ...middle, panels: { inspector: middle.panels.inspector } };
  let release, started;
  const inFlight = new Promise(resolve => { started = resolve; });
  const { presence, poll, sent, encoding } = session(({ live }, call) => {
    const response = { presenceSceneDelta: true, presenceGzip: true, publishedVersion: live?.version };
    if (call === 3) return new Promise(resolve => { release = () => resolve(response); started(); });
    if (call === 4) throw Object.assign(new Error("Missing base"), { status: 409, details: { error: "presence_scene_required" } });
    return response;
  });
  await poll();
  presence.publishLive(initial);
  await poll();
  presence.publishLive(middle);
  const posted = poll();
  await inFlight;
  presence.publishLive(newest);
  release();
  await posted;
  await poll();
  await poll();
  assert.deepEqual(sent[1].live.scene, initial);
  assert.deepEqual(sent[2].live.delta, { base: sent[1].live.version, changes: { inspector: middle.panels.inspector } });
  assert.equal(encoding[2], "gzip");
  assert.deepEqual(sent[3].live.delta, { base: sent[2].live.version, changes: { popup: null } });
  assert.deepEqual(sent[4].live.scene, newest);
  assert.equal(sent[4].live.delta, undefined);
});

test("the publisher sends compact root attributes only after the server advertises them", async () => {
  const initial = { root: { tag: "component", key: "0", attrs: { size: "200,100" }, children: [] }, options: {} };
  const resized = { ...initial, root: { ...initial.root, attrs: { size: "210,100" } } };
  for (const presenceRootAttrs of [undefined, true]) {
    const { presence, sent, poll } = session(input => ({ presenceSceneDelta: true, presenceRootAttrs,
      publishedVersion: input.live?.version ?? 1 }));
    presence.publishLive(initial);
    await poll();
    presence.publishLive(resized);
    await poll();
    assert.deepEqual(sent[0].live.scene, initial);
    assert.deepEqual(sent[1].live.delta, { base: sent[0].live.version, changes: presenceRootAttrs
      ? { rootAttrs: [["0", "size", "210,100"]] } : { root: resized.root } });
  }
});

test("the publisher sends transition samples without resending static options on a capable server", async () => {
  const root = { tag: "component", key: "0", attrs: { size: "200,100" }, children: [] };
  const sceneAt = time => ({ root, options: { device: "phone", observation: { scroll: [], frames: [["root", [{ name: "slide", time }]]] } } });
  for (const presenceObservationDelta of [undefined, true]) {
    const { presence, sent, poll } = session(input => ({ presenceSceneDelta: true, presenceObservationDelta,
      publishedVersion: input.live?.version ?? 1 }));
    const initial = sceneAt(1), next = sceneAt(2);
    presence.publishLive(initial);
    await poll();
    presence.publishLive(next);
    await poll();
    assert.deepEqual(sent[0].live.scene, initial);
    assert.deepEqual(sent[1].live.delta, { base: sent[0].live.version, changes: presenceObservationDelta
      ? { observationDelta: { frames: next.options.observation.frames } } : { options: next.options } });
  }
});

test("the publisher negotiates nested draft attribute deltas and uses full options on older servers", async () => {
  const root = { tag: "component", key: "0", attrs: { size: "200,100" }, children: [] };
  const path = "assets/Test/Child.xml", hash = "a".repeat(64);
  const snapshot = (size) => ({ root, options: { templateDrafts: [[path, hash, { ...root, attrs: { size } }]] } });
  const first = snapshot("201,100"), next = snapshot("210,100");
  for (const presenceTemplateAttrs of [undefined, true]) {
    const { presence, sent, poll } = session(input => ({ presenceSceneDelta: true, presenceTemplateAttrs,
      publishedVersion: input.live?.version ?? 1 }));
    presence.publishLive(first);
    await poll();
    presence.publishLive(next);
    await poll();
    assert.deepEqual(sent[0].live.scene, first);
    assert.deepEqual(sent[1].live.delta, { base: sent[0].live.version, changes: presenceTemplateAttrs
      ? { templateAttrs: [[0, [["0", "size", "210,100"]]]] } : { options: next.options } });
  }
});

test("the follower negotiates compact root and draft attributes on both paths and recovers a lost base", async () => {
  const id = "presenter";
  const root = { tag: "component", key: "0", attrs: { size: "200,100" }, children: [] };
  const scene = { root, options: { observation: { scroll: [] }, templateDrafts: [["assets/Test/Child.xml", "a".repeat(64), root]] } };
  const scroll = [["root:list", [0, 20]]];
  const updates = [
    { id, version: 1, sceneVersion: 1, scene },
    { id, version: 2, sceneVersion: 2, delta: { base: 1, changes: { rootAttrs: [["0", "size", "210,100"]],
      observationDelta: { scroll }, templateAttrs: [[0, [["0", "size", "310,100"]]]] } } },
    { id, version: 4, sceneVersion: 4, delta: { base: 3, changes: { rootAttrs: [["0", "size", "230,100"]] } } },
  ];
  let opened;
  const { presence, sent, views, poll } = session((_body, call) => ({ presenceVersion: call, presenceSceneStream: true,
    presenceSceneDelta: true, presenceRootAttrs: true, presenceObservationDelta: true, presenceTemplateAttrs: true,
    livePeers: [{ id }], liveView: updates[call - 1] }), false,
  url => { opened = new URL(url, "http://fixture.invalid"); return new Response(null, { status: 204 }); });
  presence.watchLive(id);
  await poll();
  assert.equal(opened.searchParams.get("rootAttrs"), "1");
  assert.equal(opened.searchParams.get("observationDelta"), "1");
  assert.equal(opened.searchParams.get("templateAttrs"), "1");
  await poll();
  assert.equal(sent[1].watch.rootAttrs, true);
  assert.equal(sent[1].watch.observationDelta, true);
  assert.equal(sent[1].watch.templateAttrs, true);
  assert.equal(views.at(-1).scene.root.attrs.size, "210,100");
  assert.equal(views.at(-1).scene.options.templateDrafts[0][2].attrs.size, "310,100");
  assert.deepEqual(views.at(-1).scene.options.observation.scroll, scroll);
  await poll();
  assert.equal(views.at(-1).version, 2);
  await poll();
  assert.equal(sent[3].watch.sceneVersion, undefined);
  assert.equal(sent[3].watch.rootAttrs, undefined);
  assert.equal(sent[3].watch.observationDelta, undefined);
  assert.equal(sent[3].watch.templateAttrs, undefined);
});

test("the follower merges cumulative panel changes while retaining the prior canvas", async () => {
  const scene = { root: { tag: "component" }, options: {}, panels: { library: "initial", popup: "open" } };
  const id = "presenter";
  const { presence, sent, poll, views } = session((_input, call) => ({
    presenceSceneDelta: true,
    livePeers: [{ id }],
    liveView: call === 2 ? { id, version: 1, sceneVersion: 1, scene } : call === 3 ? {
      id, version: 4, sceneVersion: 3, delta: { base: 1, changes: { library: "updated", popup: null } },
    } : undefined,
  }));
  await poll();
  presence.watchLive(id);
  await poll();
  await poll();
  assert.deepEqual(sent[2].watch, { id, version: 1, sceneVersion: 1, delta: true });
  assert.equal(views[1].scene.root, scene.root);
  assert.deepEqual(views[1].scene.panels, { library: "updated" });
  assert.equal(scene.panels.popup, "open");
});

test("the publisher resumes plain delivery through a proxy that rejects compressed requests", async () => {
  const { presence, sent, encoding, poll } = session(() => ({ presenceVersion: 1, presenceGzip: true }), true);
  const root = { tag: "component", attrs: { remark: "Studio ".repeat(800) } };
  await poll();
  presence.publishLive({ root, options: { playing: false } });
  await poll();
  presence.publishLive({ root, options: { playing: true } });
  await poll();
  assert.deepEqual(encoding, [undefined, "gzip", undefined, undefined]);
  assert.deepEqual(sent[1], sent[2]);
  assert.equal(sent[3].live.scene.options.playing, true);
});

for (const moving of [false, true]) test(`a ${moving ? "moving cursor request" : "held poll"} yields to a discrete Play command`, async () => {
  let aborted = false;
  const { presence, sent, poll, move } = session((input, call, signal) => {
    if (call === 3) return new Promise((_, reject) => {
      const stop = () => {
        aborted = true;
        reject(signal.reason);
      };
      if (signal.aborted) stop();
      else signal.addEventListener("abort", stop, { once: true });
    });
    return { presenceVersion: 14, interactionReliable: true, interactionSequence: input.interactionSequence };
  });
  await poll();
  presence.watchLive("presenter");
  await poll();
  if (moving) move(40);
  const held = poll();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(sent[2].since, moving ? undefined : 14);
  assert.ok(presence.interact("presenter", click("first")));
  await held;
  assert.equal(aborted, true);
  await poll();
  assert.equal(sent[3].interaction.key, "first");
  assert.equal(sent[3].since, undefined);
});

test("continued cursor motion coalesces while a request already carrying motion awaits its response", async (t) => {
  let release, aborted = false;
  const id = "presenter";
  const scene = { root: { tag: "component" }, options: {} };
  const client = session((_input, call, signal) => {
    if (call !== 3) return { presenceVersion: call, livePeers: [{ id }] };
    return new Promise((resolve, reject) => {
      release = () => resolve({ presenceVersion: 3, livePeers: [{ id }], liveView: { id, version: 3, scene } });
      signal.addEventListener("abort", () => { aborted = true; reject(signal.reason); }, { once: true });
    });
  });
  const { presence, sent, views, poll, move, advance } = client;
  await poll();
  presence.watchLive(id);
  await poll();
  move(35);
  const pending = poll();
  await new Promise(resolve => setImmediate(resolve));
  for (let x = 36; x <= 45; x++) {
    advance(16);
    move(x);
  }
  advance(20);
  release();
  await pending;
  assert.equal(aborted, false);
  assert.equal(sent[2].since, undefined);
  assert.equal(views.length, 1);
  assert.equal(views[0].scene, scene);
  assert.equal(client.delay, 0);
  await poll();
  assert.deepEqual(sent.slice(2).map(({ point }) => point[0]), [0.035, 0.045]);
  await poll();
  assert.equal(sent[4].since, 4);
  t.diagnostic("180 ms response with pointer samples every 16 ms: one scene received, zero request aborts, latest cursor queued with 0 ms extra delay; idle polling restored");
});

const click = (key) => ({ kind: "play", key, path: "assets/Test/Board.xml", revision: 1 });

test("a scene update can use its send slot while the initial or moving-cursor response is held", async () => {
  for (const negotiated of [false, true]) {
    let release, blockedSignal;
    const blocked = negotiated ? 2 : 1;
    const client = session((input, call, signal) => {
      if (call === blocked) return new Promise(resolve => { release = resolve; blockedSignal = signal; });
      return { presenceVersion: call, publishedVersion: input.live?.version };
    });
    const { presence, poll, sent, advance } = client;
    if (negotiated) { await poll(); client.move(40); }
    const pending = poll();
    await new Promise(setImmediate);
    advance(10);
    const scene = { root: { tag: "component" }, options: {} };
    presence.publishLive(scene);
    assert.equal(blockedSignal.aborted, true);
    assert.equal(client.delay, 0);
    await poll();
    assert.deepEqual(sent.at(-1).live.scene, scene);
    release({ presenceVersion: blocked });
    await pending;
    presence.publishLive({ ...scene, options: { playing: true } });
    assert.equal(client.delay, 50, "an actual publication still consumes its slot");
  }
});

test("new Play commands bypass a failed read's network retry while server rate limits still apply", async () => {
  for (const status of [undefined, 429]) {
    const id = "abcdefgh";
    let fail;
    const client = session((input, call) => {
      if (call === 2) return new Promise((_, reject) => { fail = reject; });
      return { presenceVersion: call, interactionReliable: true, interactionBatch: true,
        interactionSequence: input.interactionSequence, livePeers: [{ id }] };
    });
    const { presence, poll, sent, advance } = client;
    presence.watchLive(id);
    await poll();
    client.move(40);
    const pending = poll();
    await new Promise(setImmediate);
    advance(350);
    fail(Object.assign(new Error("Read request failed"), { status }));
    await pending;
    assert.equal(client.delay, 2000);

    advance(1);
    const action = click("root/play");
    assert.equal(presence.interact(id, action), true);
    assert.equal(client.delay, status ? 1999 : 0);
    await poll();
    assert.deepEqual(sent.at(-1).interaction, action);
    await poll();
    assert.equal(sent.at(-1).interaction, undefined, "the acknowledged command is not replayed");
  }
});

test("a failed background read keeps the confirmed scene delta base", async () => {
  const client = session((input, call) => {
    if (call === 2) throw new Error("Read response lost");
    return { presenceVersion: call, presenceSceneDelta: true, publishedVersion: input.live?.version ?? 1 };
  });
  const { presence, poll, sent, advance } = client;
  const scene = { root: { tag: "component" }, options: {}, panels: { library: "large markup".repeat(400) } };
  presence.publishLive(scene);
  await poll();
  const base = sent.at(-1).live.version;
  await poll();
  assert.equal(sent.at(-1).live, undefined);
  advance(1);
  const options = { playing: true };
  presence.publishLive({ ...scene, options });
  assert.equal(client.delay, 0);
  await poll();
  assert.deepEqual(sent.at(-1).live.delta, { base, changes: { options } });
  assert.equal(sent.at(-1).live.scene, undefined);
});

test("an idle poll yields immediately to panel changes without raising the publication rate", async () => {
  const client = session((input, call) => ({ presenceVersion: call, publishedVersion: input.live?.version }));
  const { presence, poll, sent } = client;
  const scene = { root: { tag: "component" }, options: {}, panels: { hierarchy: "Folder" } };
  await poll();
  await poll();
  assert.equal(sent.at(-1).since, 1);
  presence.publishLive(scene);
  assert.equal(client.delay, 0);
  await poll();
  assert.equal(sent.at(-1).live.scene.panels.hierarchy, "Folder");
  presence.publishLive({ ...scene, panels: { hierarchy: "Folder expanded" } });
  assert.equal(client.delay, 50);
  await poll();
  assert.equal(sent.at(-1).live.scene.panels.hierarchy, "Folder expanded");
  assert.equal(client.delay, 50);
});

test("motion samples read the latest scene once per send slot, including the trailing state", async () => {
  let release, started;
  const inFlight = new Promise(resolve => { started = resolve; });
  const client = session((input, call) => {
    const reply = { presenceVersion: call, publishedVersion: input.live?.version, tooltipPresence: true };
    if (call === 2) return new Promise(resolve => { release = () => resolve(reply); started(); });
    return reply;
  });
  const { presence, sent, poll } = client;
  const root = { tag: "component" };
  let frame, reads = 0, tooltip = { key: "root/item" };
  const read = () => {
    reads++;
    return [{ root, options: { playing: true, observation: { frame } } }, true, tooltip];
  };
  await poll();
  for (frame = 1; frame < 30; frame++) presence.queueLiveSample(read);
  assert.equal(reads, 0);
  assert.equal(client.delay, 50);
  const first = poll();
  await inFlight;
  assert.equal(reads, 1);
  assert.equal(sent[1].live.scene.options.observation.frame, 30);
  assert.deepEqual(sent[1].live.tooltip, tooltip);
  for (frame = 31; frame < 60; frame++) presence.queueLiveSample(read);
  tooltip = null;
  release();
  await first;
  assert.equal(reads, 1);
  assert.equal(client.delay, 50);
  await poll();
  assert.equal(reads, 2);
  assert.equal(sent[2].live.scene.options.observation.frame, 60);
  assert.equal(sent[2].live.tooltip, null);
  await poll();
  assert.equal(reads, 2);
  assert.equal(sent[3].live, undefined);
});

test("motion sampling cannot replace a discrete publication or cross a component scope", async () => {
  const client = session((input, call) => ({ presenceVersion: call, publishedVersion: input.live?.version }));
  const { presence, sent, poll } = client;
  const root = { tag: "component" };
  let oldReads = 0;
  const oldFrame = () => {
    oldReads++;
    return [{ root, options: { playing: true } }];
  };
  await poll();
  presence.queueLiveSample(oldFrame);
  presence.publishLive({ root, options: { playing: false } });
  await poll();
  assert.equal(sent.at(-1).live.scene.options.playing, false);
  presence.queueLiveSample(oldFrame);
  client.changeContext("/api/workspaces/example/presence?path=next.xml");
  await poll();
  assert.equal(sent.at(-1).live, undefined);
  presence.queueLiveSample(() => [{ root, options: { playing: true } }]);
  client.hide();
  assert.equal(client.delay, undefined);
  client.show();
  await poll();
  assert.equal(sent.at(-1).live.scene.options.playing, true);
  assert.equal(oldReads, 0);
});

test("Play retries an unconfirmed command in order and applies a repeated batch once", async () => {
  const inbound = [click("a"), click("b")];
  let batch;
  const { presence, sent, received, poll } = session((input, call) => {
    if (call === 2) throw new Error("Response lost");
    if (call === 3) batch = input.sequence;
    return {
      interactionReliable: true, interactionSequence: input.interactionSequence,
      ...([3, 4].includes(call) ? { interactions: inbound, interactionVersion: batch } : {}),
    };
  });
  await poll();
  presence.watchLive("presenter");
  assert.ok(presence.interact("presenter", click("first")));
  assert.ok(presence.interact("presenter", click("second")));
  await poll();
  await poll();
  await poll();
  await poll();
  assert.deepEqual(sent.slice(1, 4).map(({ interaction }) => interaction.key), ["first", "first", "second"]);
  assert.ok(sent[1].interactionSequence > 0);
  assert.equal(sent[1].interactionSequence, sent[2].interactionSequence);
  assert.ok(sent[3].interactionSequence > sent[2].interactionSequence);
  assert.ok(sent[2].sequence > sent[1].sequence);
  assert.deepEqual(received, inbound);
  assert.equal(sent[3].interactionAck, batch);
  assert.equal(sent[4].interaction, undefined);
});

test("a running older server gets the original one-shot Play behavior", async () => {
  const { presence, sent, poll } = session((_input, call) => {
    if (call === 2) throw new Error("Response lost");
    return {};
  });
  await poll();
  presence.watchLive("presenter");
  assert.ok(presence.interact("presenter", click("first")));
  assert.ok(presence.interact("presenter", click("second")));
  await poll();
  await poll();
  assert.deepEqual(sent.slice(1).map(({ interaction }) => interaction.key), ["first", "second"]);
  assert.ok(sent.every(({ interactionSequence }) => interactionSequence === undefined));
});

test("a Play scene publishes its session after the server advertises support", async () => {
  const playSession = crypto.randomUUID();
  const { presence, sent, poll } = session(({ live }) => ({ playSessionScoped: true, publishedVersion: live?.version }));
  presence.publishLive({ options: { playing: true, playSession } });
  await poll();
  await poll();
  assert.deepEqual(sent[0].live.scene.options, { playing: true });
  assert.deepEqual(sent[1].live.scene.options, { playing: true, playSession });
  assert.ok(sent[1].live.version > sent[0].live.version);
});

test("popup scroll negotiates with the server and sends only the latest menu position", async () => {
  const key = "edit-options";
  const scene = { options: {}, panels: { popup: key, popupScroll: [3, .5], inspector: "<aside>Menu</aside>" } };
  for (const supported of [false, true]) {
    const client = session(({ live, interactionSequence }) => ({
      presencePopupScroll: supported, presenceSceneDelta: true, publishedVersion: live?.version,
      interactionReliable: true, interactionSequence,
    }));
    client.presence.publishLive(scene);
    await client.poll();
    assert.equal(client.sent[0].live.scene.panels.popupScroll, undefined);
    if (supported) {
      await client.poll();
      assert.deepEqual(client.sent[1].live.scene.panels.popupScroll, [3, .5]);
      client.presence.publishLive({ ...scene, panels: { ...scene.panels, popupScroll: [4, .2] } });
      await client.poll();
      assert.deepEqual(client.sent[2].live.delta.changes, { popupScroll: [4, .2] });
    }
    client.presence.watchLive("presenter");
    for (const index of [6, 7, 8]) {
      assert.equal(client.presence.interact("presenter", { ...click(key), kind: "popup-scroll", value: [index, .1] }), supported);
    }
    await client.poll();
    assert.deepEqual(client.sent.at(-1).interaction?.value, supported ? [8, .1] : undefined);
  }
});

test("MovieClip sync negotiates before sending a checkpoint and keeps the fallback for older servers", async () => {
  const movies = [["root/0:0:0", { path: "assets/Test/Film.jta", frame: 2, elapsed: 16, reversed: false, repeated: false }]];
  const scene = { options: { playing: true, observation: { movies, frames: [] } } };
  for (const supported of [false, true]) {
    const { presence, sent, poll } = session(({ live }) => ({
      moviePlaybackPresence: supported || undefined, publishedVersion: live?.version, presenceSceneDelta: true,
    }));
    presence.publishLive(scene);
    await poll();
    assert.deepEqual(sent[0].live.scene.options.observation, { frames: [] });
    await poll();
    if (supported) {
      assert.deepEqual(sent[1].live.scene.options.observation, { movies, frames: [] });
      assert.ok(sent[1].live.version > sent[0].live.version);
      await poll();
      assert.equal(sent[2].live, undefined);
    } else assert.equal(sent[1].live, undefined);
  }
});

test("MovieClip age uses the common server clock across skew, held polls and server restarts", async () => {
  const presenterOrigin = 1_000_000;
  const viewerOrigin = presenterOrigin + 60_375;
  const serverOrigin = 9_000_000;
  const serverElapsed = 2000;
  const movies = [["root/0:0:0", { path: "clip.jta", frame: 2, elapsed: 0, reversed: false, repeated: false, at: viewerOrigin }]];
  const client = session(({ live }, call) => {
    const [origin, up, hold, down, action] = [
      [serverOrigin, 10, 650, 10],
      [serverOrigin, 70, 0, 5],
      [serverOrigin, 0, 0, 0, "bad"],
      [serverOrigin + 1, 10, 0, 10],
    ][call - 1];
    const entered = serverElapsed + client.now + up;
    client.advance(up + hold + down);
    return { moviePlaybackPresence: true, presenceVersion: call, publishedVersion: live?.version,
      presenceClock: [origin, entered, entered + (action === "bad" ? 400 : hold)] };
  }, false, undefined, viewerOrigin);
  const { presence, sent, poll } = client;
  const at = presenterOrigin + 100;
  const presenterClock = [serverOrigin, serverElapsed - presenterOrigin];
  assert.equal(presence.movieAge(at, presenterClock), 0);
  assert.equal(presence.movieAge(at, undefined), undefined);
  presence.publishLive({ options: { playing: true, observation: { movies } } });
  await poll();
  assert.equal(presence.movieAge(at, presenterClock), client.now - 100);
  await poll();
  assert.deepEqual(sent[1].live.movieClock, [serverOrigin, serverElapsed - viewerOrigin]);
  assert.equal(presence.movieAge(at, presenterClock), client.now - 100, "more asymmetric, slower samples do not replace the fit");
  await poll();
  assert.equal(presence.movieAge(at, presenterClock), client.now - 100, "invalid elapsed time is ignored");
  await poll();
  assert.equal(presence.movieAge(at, presenterClock), 0);
  assert.equal(presence.movieAge(at, [serverOrigin + 1, presenterClock[1]]), client.now - 100);
});

test("a Loader3D-only scene negotiates its checkpoint and shares the calibrated clock", async () => {
  const skeletons = [["root/0:0:0", { path: "assets/Test/rig.json", animation: "move", time: .5, at: 1800000000000 }]];
  const scene = { options: { playing: true, observation: { skeletons } } };
  for (const supported of [false, true]) {
    const { presence, sent, poll } = session(({ live }) => ({
      moviePlaybackPresence: true, skeletonPlaybackPresence: supported || undefined,
      presenceClock: [9000, 11, 11], publishedVersion: live?.version,
    }), false, undefined, 9000);
    presence.publishLive(scene);
    await poll();
    assert.deepEqual(sent[0].live.scene.options.observation, {});
    assert.equal(sent[0].live.movieClock, undefined);
    await poll();
    if (supported) {
      assert.deepEqual(sent[1].live.scene.options.observation.skeletons, skeletons);
      assert.deepEqual(sent[1].live.movieClock, [9000, -8989]);
    } else assert.equal(sent[1].live, undefined);
  }
});

test("presented tooltips update the same scene without resending its XML", async () => {
  const { presence, sent, poll } = session(({ live }) => ({ tooltipPresence: true, publishedVersion: live?.version }));
  const scene = { options: { playing: true } };
  const sample = ["root/0:0:0", [12, 30]];
  presence.publishLive(scene, false, sample);
  await poll();
  await poll();
  presence.publishLive(scene);
  await poll();
  assert.equal(sent[0].live.tooltip, undefined);
  assert.deepEqual(sent[1].live.tooltip, sample);
  assert.equal(sent[2].live.scene, undefined);
  assert.equal(sent[2].live.tooltip, null);
});

test("a viewer cannot send a Play action from a frame superseded by a restart", () => {
  const peer = { id: "presenter", path: "assets/Test/Board.xml", revision: 1 };
  const old = crypto.randomUUID(), current = crypto.randomUUID();
  const sent = [];
  const runtime = {
    followed: peer, peers: new Map([[peer.id, peer]]), shown: { playing: true, playSession: old },
    latest: { view: { scene: { options: { playing: true, playSession: old } } } },
    sendInteraction: (id, action) => { sent.push({ id, action }); return true; },
  };
  const interact = runInNewContext(followerSource.slice(followerSource.indexOf("  function interact(action)"),
    followerSource.indexOf("  function sharedInputAt(")) + "\ninteract", runtime);
  assert.ok(interact(click("first")));
  runtime.latest.view.scene.options.playSession = current;
  assert.equal(interact(click("stale")), false);
  runtime.shown.playSession = current;
  assert.ok(interact(click("latest")));
  assert.deepEqual(sent.map(({ action }) => [action.key, action.playSession]), [["first", old], ["latest", current]]);
});

for (const rtt of [120, 200]) for (const batching of [false, true]) test(`${rtt} ms queued Play commands retain order with ${batching ? "batched" : "legacy"} delivery and a lost acknowledgement`, async (t) => {
  let requests = 0;
  const c = session((input, call) => {
    if (input.interaction || input.interactionBatch) {
      requests++;
      c.advance(rtt);
      if (requests === 1) throw new Error("Acknowledgement lost");
    }
    return { presenceVersion: call, interactionReliable: true, interactionBatch: batching,
      interactionSequence: input.interactionSequence };
  });
  await c.poll();
  c.presence.watchLive("presenter");
  const start = c.now;
  c.move(40);
  for (const key of ["first", "second", "third"]) assert.ok(c.presence.interact("presenter", click(key)));
  await c.poll();
  c.move(50);
  await c.poll();
  if (!batching) { await c.poll(); await c.poll(); }
  const commands = c.sent.filter(input => input.interaction || input.interactionBatch);
  assert.equal(commands[0].point[0], 0.04);
  assert.equal(commands[1].point[0], 0.05);
  assert.equal(commands[0].interactionSequence, commands[1].interactionSequence);
  assert.deepEqual(commands[0].interactionBatch ?? commands[0].interaction, commands[1].interactionBatch ?? commands[1].interaction);
  assert.deepEqual(Array.from(commands.slice(1).flatMap(input => input.interactionBatch ?? [input.interaction]), action => action.key),
    ["first", "second", "third"]);
  assert.equal(requests, batching ? 2 : 4);
  assert.equal(c.now - start, 50 + requests * rtt + 250);
  t.diagnostic(`${rtt} ms RTT: three queued commands including a lost ack and retry take ${c.now - start} ms; successful POST time ${batching ? rtt : rtt * 3} ms`);
});

test("Play batches respect the UTF-8 byte cap and leave the remainder ordered", async () => {
  const c = session(input => ({ presenceVersion: 1, interactionReliable: true, interactionBatch: true,
    interactionSequence: input.interactionSequence }));
  await c.poll();
  c.presence.watchLive("presenter");
  for (let i = 0; i < 10; i++) c.presence.interact("presenter", { ...click("input-" + i), kind: "play-input", value: "\u754c".repeat(500) });
  for (let i = 0; i < 10 && c.sent.flatMap(input => input.interactionBatch ?? (input.interaction ? [input.interaction] : [])).length < 10; i++) await c.poll();
  const sent = c.sent.flatMap(input => input.interactionBatch ?? (input.interaction ? [input.interaction] : []));
  assert.deepEqual(Array.from(sent, action => action.key), Array.from({ length: 10 }, (_, i) => "input-" + i));
  for (const input of c.sent) if (input.interactionBatch) {
    assert.ok(new TextEncoder().encode(JSON.stringify(input.interactionBatch)).length <= 6 * 1024);
    assert.ok(input.interactionBatch.length <= 20);
  }
});

test("an expired unconfirmed Play batch yields to newer queued commands without replaying its actions", async () => {
  const c = session((input, call) => {
    if (call === 2) throw new Error("Acknowledgement lost");
    return { presenceVersion: call, interactionReliable: true, interactionBatch: true,
      interactionSequence: input.interactionSequence };
  });
  await c.poll();
  c.presence.watchLive("presenter");
  c.presence.interact("presenter", click("first"));
  c.presence.interact("presenter", click("second"));
  await c.poll();
  c.presence.interact("presenter", click("newer"));
  c.advance(4001);
  await c.poll();
  assert.equal(c.sent[2].interaction.key, "newer");
  assert.equal(c.sent[2].interactionBatch, undefined);
  assert.ok(c.sent[2].interactionSequence > c.sent[1].interactionSequence);
});

test("local canvas pointer samples read fresh geometry without searching the side panels", () => {
  const target = {}, pointer = { position: [300, 200], target };
  const view = { left: 0, top: 0, width: 1000, height: 800 };
  const art = { left: 100, top: 100, width: 400, height: 400 };
  const panel = { contains: () => false };
  const regions = new Map([["library", panel], ["inspector", panel], ["canvas", { contains: item => item === target }]]);
  let searches = 0;
  const source = moduleSource.slice(moduleSource.indexOf("  function coordinates()"), moduleSource.indexOf("  function schedule("));
  const coordinates = runInNewContext(source + "\ncoordinates", {
    pointer, regions, document: { elementFromPoint: () => target }, followedCanvas: () => null,
    appFrame: () => view, canvasFrame: () => view, regionFrame: () => art, within: () => true,
    regionElement(name) { if (name !== "canvas") searches++; return regions.get(name); },
    toolbarCursorArea, toolbarCursorSelector, panelPopupCursorAt,
  });
  assert.deepEqual(Array.from(coordinates().point), [.5, .25]);
  art.top = 150;
  assert.deepEqual(Array.from(coordinates().point), [.5, .125]);
  assert.equal(searches, 0);
});

test("closed follower side panels hide their cursors while central and toolbar screen fallbacks remain visible", () => {
  const workspace = { dataset: {} };
  const frame = { left: 0, top: 0, width: 1000, height: 800 };
  const cursors = new Map(["library", "hierarchy", "inspector", "tabs", "topbar", "canvas"].map(area => [area, {
    area, point: [.25, .25], screen: [.7, .6],
    marker: { style: {}, toggleAttribute() {} },
    label: { style: {}, scrollWidth: 80, offsetHeight: 18 },
  }]));
  const source = moduleSource.slice(moduleSource.indexOf("  function paintPositions()"), moduleSource.indexOf("  function paint(peers)"));
  const paint = runInNewContext(source + "\npaintPositions", {
    layer: { isConnected: true }, cursors, regions: new Map([["workspace", workspace]]),
    appFrame: () => frame, canvasFrame: () => frame, followedCanvas: () => undefined,
    regionFrame: area => area === "canvas" ? frame : null,
    toolbarCursorArea, panelCursorControl() {}, regionElement() {}, frameOf() {},
    within: ([x, y], box) => x >= box.left && x < box.left + box.width && y >= box.top && y < box.top + box.height,
    clamp: (value, min, max) => Math.max(min, Math.min(max, value)),
  });
  paint();
  assert.ok([...cursors.values()].every(({ marker }) => !marker.hidden));
  workspace.dataset.fairyLayoutLibrary = "closed";
  workspace.dataset.fairyLayoutInspector = "closed";
  paint();
  for (const area of ["library", "hierarchy", "inspector"]) assert.equal(cursors.get(area).marker.hidden, true, area);
  for (const area of ["tabs", "topbar", "canvas"]) assert.equal(cursors.get(area).marker.hidden, false, area);
  workspace.dataset.fairyLayoutLibrary = "open";
  paint();
  assert.equal(cursors.get("library").marker.hidden, false);
  assert.equal(cursors.get("hierarchy").marker.hidden, false);
  assert.equal(cursors.get("inspector").marker.hidden, true);
});

test("mirrored panel pointers keep their target on a resized pane and disappear when that row is scrolled out", () => {
  const view = { left: 0, top: 0, width: 1000, height: 800 };
  const panel = { box: { left: 30, top: 80, width: 220, height: 490 }, contains: () => true,
    matches: selector => selector === "[data-fairy-live-panel]" };
  const scroller = { box: { left: 30, top: 150, width: 220, height: 390 } };
  const control = { box: { left: 50, top: 178, width: 160, height: 20 },
    closest: selector => selector.includes(".component-list") ? scroller : undefined };
  panel.querySelector = () => control;
  const followed = { id: "presenter", path: "assets/Test/Shown.xml", revision: 4,
    viewport: { contains: () => false, getBoundingClientRect: () => assert.fail("panel cursors need no canvas measurement") } };
  const key = "view-presenter-1";
  const source = (start, end) => moduleSource.slice(moduleSource.indexOf(start), moduleSource.indexOf(end));
  const cursors = new Map();
  let reads = 0;
  const region = new Map([["library", panel]]);
  const state = {
    url: "/presence?path=assets%2FTest%2FGuest.xml", pointer: { position: [90, 188], target: control },
    document: { elementFromPoint: () => control }, artwork: {}, layer: { isConnected: true },
    followedCanvas: () => followed, watched: { id: followed.id }, sharesFollowedPanelCursors: true, appFrame: () => view, canvasFrame: () => view,
    mirroredAreas: new Set(["library"]), regions: region, regionElement: (name) => region.get(name),
    regionFrame: (name) => region.get(name)?.box, frameOf(node) { reads++; return node?.box; },
    toolbarCursorArea, toolbarCursorSelector, panelCursorAt: () => ({ key, control }),
    panelCursorControl, panelPopupCursorAt: () => null, validPanelPopupCursorKey, cursors,
    clamp: (value, min, max) => Math.max(min, Math.min(max, value)),
    within: ([x, y], box) => x >= box.left && x < box.left + box.width && y >= box.top && y < box.top + box.height,
  };
  runInNewContext(source("  function coordinates()", "  function schedule(") +
    source("  function paintPositions()", "  function paint(peers)"), state);
  const packet = JSON.parse(JSON.stringify(state.coordinates()));
  assert.deepEqual(packet.target, { key, point: [.25, .5] });
  assert.deepEqual(packet.watchedCanvas, [followed.path, followed.revision]);
  state.sharesFollowedPanelCursors = false;
  assert.equal(state.coordinates().watchedCanvas, undefined, "an older server still accepts the cursor packet");

  scroller.box.width = panel.box.width = 330;
  control.box = { left: 70, top: 195, width: 280, height: 32 };
  for (let index = 0; index < 8; index++) cursors.set(index, { ...packet, canvasId: followed.id, followedOnly: true,
    marker: { style: {}, toggleAttribute() {} }, label: { style: {}, scrollWidth: 60, offsetHeight: 18 } });
  reads = 0;
  state.paintPositions();
  assert.equal(reads, 2, "both rectangles are read once for all viewers on the same control");
  assert.equal(cursors.get(0).marker.style.transform, "translate(140px, 211px)");
  control.box.top = 105;
  state.paintPositions();
  assert.ok([...cursors.values()].every(({ marker }) => marker.hidden), "the panel header is outside the row's scroller");
});

test("moving over a followed canvas publishes its position and hides stale positions on a new tab", () => {
  const target = {};
  const clip = { left: 100, top: 30, width: 900, height: 700 };
  const svg = (scale, left, top) => ({
    viewBox: { baseVal: { x: 0, y: 0, width: 400, height: 240 } },
    getScreenCTM: () => ({ a: scale, d: scale, e: left, f: top }),
  });
  const followed = { id: "presenter", path: "assets/Test/Current.xml", revision: 7, svg: svg(2, 160, 75),
    viewport: { contains: (hit) => hit === target, getBoundingClientRect: () => clip } };
  const slice = (from, to) => moduleSource.slice(moduleSource.indexOf(from), moduleSource.indexOf(to));
  const pointer = { position: [360, 195], target };
  const app = { left: 0, top: 0, width: 1000, height: 800 };
  const ownSvg = svg(1, 50, 50);
  const area = new Map();
  const marker = { style: {}, toggleAttribute() {} };
  const canvasState = {
    document: { elementFromPoint: () => target }, followedCanvas: () => followed, panelPopupCursorAt, toolbarCursorArea,
    pointer, watched: { id: "presenter" }, sharesFollowedCursors: true, appFrame: () => app,
    art: () => ownSvg, regionFrame: () => app, canvasFrame: () => app, regions: new Map(), regionElement: () => null,
    layer: { isConnected: true }, cursors: area,
    clamp: (value, min, max) => Math.max(min, Math.min(max, value)),
    within: ([x, y], box) => x >= box.left && x < box.left + box.width && y >= box.top && y < box.top + box.height,
  };
  runInNewContext(slice("function artFrame(", "function installCanvasPresence(") +
    slice("  function coordinates()", "  function schedule(") + slice("  function paintPositions()", "  function paint(peers)"), canvasState);
  const location = JSON.parse(JSON.stringify(canvasState.coordinates()));
  assert.deepEqual(location, { area: "canvas", point: [.25, .25], watchedCanvas: [followed.path, followed.revision] });
  canvasState.sharesFollowedCursors = false;
  assert.equal(canvasState.coordinates(), null, "older servers do not get misprojected followed points");

  area.set("viewer", { ...location, canvasId: followed.id, liveId: "viewer", followedOnly: true,
    marker, label: { style: {}, scrollWidth: 70, offsetHeight: 18 } });
  followed.svg = svg(1, 180, 150);
  canvasState.paintPositions();
  assert.equal(marker.style.transform, "translate(280px, 210px)");
  assert.equal(marker.hidden, false);
  followed.path = "assets/Test/Other.xml";
  canvasState.paintPositions();
  assert.equal(marker.hidden, true);

  const optionKey = "popup:edit-token:2";
  const popupBox = { left: 290, top: 145, width: 110, height: 100 };
  const optionBox = { left: 300, top: 170, width: 100, height: 40 };
  const menu = {
    area: "inspector", key: optionKey, mirrored: true,
    viewport: { box: popupBox }, control: { box: optionBox },
  };
  canvasState.sharesPopupCursors = true;
  canvasState.panelPopupCursorAt = () => menu;
  canvasState.frameOf = (node) => node?.box;
  const popupLocation = JSON.parse(JSON.stringify(canvasState.coordinates()));
  assert.deepEqual(popupLocation, {
    area: "inspector", point: [.6, .625], target: { key: optionKey, point: [.6, .625] },
    watchedCanvas: [followed.path, followed.revision],
  });
  const workspace = { dataset: {} };
  canvasState.regions.set("workspace", workspace);
  canvasState.validPanelPopupCursorKey = validPanelPopupCursorKey;
  let popupVisible = true;
  canvasState.panelPopupCursorControl = () => popupVisible ? menu : undefined;
  area.set("viewer", { ...area.get("viewer"), ...popupLocation, screen: [.8, .8] });
  optionBox.left = 620;
  popupBox.left = 610;
  canvasState.paintPositions();
  assert.equal(marker.style.transform, "translate(680px, 195px)");
  workspace.dataset.fairyLayoutInspector = "closed";
  canvasState.paintPositions();
  assert.equal(marker.hidden, true);
  workspace.dataset.fairyLayoutInspector = "open";
  popupVisible = false;
  canvasState.paintPositions();
  assert.equal(marker.hidden, true, "a closed popup cannot place its cursor through the screen fallback");
  popupVisible = true;
  optionBox.top = 280;
  canvasState.paintPositions();
  assert.equal(marker.hidden, true, "a row outside the visible list cannot place its cursor");
});

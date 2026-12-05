import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { gunzipSync } from "node:zlib";
import { diffLiveScene, patchLiveScene } from "../widgets/studio/fairy-live-scene.mjs";

const moduleSource = readFileSync(new URL("../widgets/studio/fairy-presence.mjs", import.meta.url), "utf8")
  .replace(/^import [^\n]+\n/gm, "").replace(/^export /gm, "");
const followerSource = readFileSync(new URL("../widgets/studio/fairy-live-view.mjs", import.meta.url), "utf8");

function session(respond, rejectCompressed = false) {
  let clock = 0, timer;
  const sent = [], received = [], encoding = [], views = [];
  const install = runInNewContext(moduleSource + "\ninstallCanvasPresence", {
    document: {
      createElement: () => ({ setAttribute() {}, remove() {} }),
      querySelector() {}, getElementById() {}, addEventListener() {},
      documentElement: { clientWidth: 1000, clientHeight: 800, addEventListener() {} },
    },
    window: { addEventListener() {} },
    crypto, AbortController, AbortSignal, Blob, CompressionStream, Response, diffLiveScene, patchLiveScene,
    performance: { now: () => clock },
    setTimeout: (callback, delay) => { timer = { callback, delay }; },
    clearTimeout: () => { timer = undefined; },
  });
  const presence = install({
    viewport: { addEventListener() {} },
    context: () => "/api/workspaces/example/presence",
    request: async (_url, { body, signal, headers }) => {
      const input = JSON.parse(typeof body === "string" ? body : gunzipSync(Buffer.from(await body.arrayBuffer())));
      sent.push(input);
      encoding.push(headers?.["Content-Encoding"]);
      if (rejectCompressed && headers?.["Content-Encoding"] === "gzip") throw Object.assign(new Error("Unsupported encoding"), { status: 415 });
      return { json: () => respond(input, sent.length, signal) };
    },
    onInteraction: (action) => received.push(action),
    onLive: ({ view }) => { if (view) views.push(view); },
  });
  presence.refresh();
  return { presence, sent, received, encoding, views, async poll() {
    const { callback, delay } = timer;
    timer = undefined;
    clock += delay;
    await callback();
  } };
}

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

test("an idle presence poll yields immediately to a discrete Play command on a new server", async () => {
  let aborted = false;
  const { presence, sent, poll } = session((input, call, signal) => {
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
  const held = poll();
  await Promise.resolve();
  assert.equal(sent[2].since, 14);
  assert.ok(presence.interact("presenter", click("first")));
  await held;
  assert.equal(aborted, true);
  await poll();
  assert.equal(sent[3].interaction.key, "first");
  assert.equal(sent[3].since, undefined);
});

const click = (key) => ({ kind: "play", key, path: "assets/Test/Board.xml", revision: 1 });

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

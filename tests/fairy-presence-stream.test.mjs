import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { EventEmitter, once } from 'node:events';
import { readFileSync } from 'node:fs';
import { request } from 'node:http';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { createGunzip } from 'node:zlib';
import { setTimeout as delay } from 'node:timers/promises';
import { createServer } from '../server.mjs';
import { patchLiveScene } from '../widgets/studio/fairy-live-scene.mjs';

test('scene byte accounting caches unchanged panels and preserves exact UTF-8 sizes', () => {
  const source = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
  const code = source.slice(source.indexOf('const liveObjectLengths ='), source.indexOf('function validLiveDraft('));
  const serialized = [];
  const size = runInNewContext(code + '\nliveSceneBytes', {
    Buffer, JSON: { stringify(value) { serialized.push(value); return JSON.stringify(value); } },
  });
  const root = { tag: 'component', key: '0', attrs: {}, children: [] };
  for (const text of ['x', 'ş界😀', '"\\\n']) {
    const panels = { library: text.repeat(20000) };
    const scene = { root, panels, options: {}, selection: [], editing: true };
    for (const selection of [[], ['0'], []]) {
      const next = { ...scene, selection };
      assert.equal(size(next), Buffer.byteLength(JSON.stringify(next)));
    }
    assert.equal(serialized.filter(value => value === panels.library).length, 1);
    const replacement = { ...panels, inspector: 'ö' };
    const inspectorWrites = serialized.filter(value => value === replacement.inspector).length;
    assert.equal(size({ ...scene, panels: replacement }), Buffer.byteLength(JSON.stringify({ ...scene, panels: replacement })));
    assert.equal(serialized.filter(value => value === replacement.inspector).length, inspectorWrites + 1);
    const absent = { ...scene, panels: undefined };
    assert.equal(size(absent), Buffer.byteLength(JSON.stringify(absent)));
    const remaining = 1024 * 1024 - Buffer.byteLength(JSON.stringify({ ...scene, panels: { ...panels, inspector: '' } }));
    for (const excess of [0, 1]) {
      const boundary = { ...scene, panels: { ...panels, inspector: 'x'.repeat(remaining + excess) } };
      assert.equal(size(boundary), Buffer.byteLength(JSON.stringify(boundary)));
      assert.equal(size(boundary), 1024 * 1024 + excess);
    }
  }
  assert.equal(serialized.filter(value => value === root).length, 1);
});

test('panel scroll deltas reuse unchanged HTML byte lengths and count changed UTF-8 fields exactly', () => {
  const source = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
  const code = source.slice(source.indexOf('const liveObjectLengths ='), source.indexOf('function validLiveDraft('));
  let htmlWrites = 0;
  const size = runInNewContext(code + '\nliveSceneBytes', {
    Buffer, JSON: { stringify(value) {
      if (typeof value === 'string' && value.startsWith('<div>')) htmlWrites++;
      return JSON.stringify(value);
    } },
  });
  let scene = { root: { tag: 'component', key: '0', attrs: {}, children: [] }, options: {}, selection: [], editing: true,
    panels: { library: '<div>ş界😀"\\\n</div>'.repeat(2000), hierarchy: '<div>tree</div>'.repeat(2000) } };
  assert.equal(size(scene), Buffer.byteLength(JSON.stringify(scene)));
  assert.equal(htmlWrites, 2);
  for (let index = 0; index < 20; index++) {
    const next = { ...scene, panels: { ...scene.panels, scroll: { library: [0, index] }, popup: index ? 'ö"\\' : undefined } };
    assert.equal(size(next, scene), Buffer.byteLength(JSON.stringify(next)));
    scene = next;
  }
  assert.equal(htmlWrites, 2);
  for (const replacement of [{ library: '<div>replacement 😀</div>' }, { hierarchy: undefined }, {}]) {
    const next = { ...scene, panels: { ...scene.panels, ...replacement } };
    assert.equal(size(next, scene), Buffer.byteLength(JSON.stringify(next)));
    scene = next;
  }
  assert.equal(htmlWrites, 3);
});

async function fixture(t, { revocable = false } = {}) {
  const id = randomUUID();
  const path = 'assets/Test/main.xml';
  const store = { workspace: () => ({ id, revision: 1 }), file: () => ({ path }), close() {} };
  let revoked = false;
  const server = createServer({ store, ...(revocable && { authorize(request) {
    const name = request.headers['x-atolye-user'];
    return name === 'viewer' && revoked ? null : { id: name, name, role: name === 'presenter' ? 'editor' : 'viewer' };
  } }) });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); return new Promise(resolve => server.close(resolve)); });
  const url = `http://127.0.0.1:${server.address().port}/api/workspaces/${id}/presence?` + new URLSearchParams({ path, rev: '1' });
  const headers = name => ({ 'X-Atolye-User': name, 'X-Atolye-Role': name.startsWith('presenter') ? 'editor' : 'viewer' });
  const sessions = { presenter: randomUUID(), viewer: randomUUID() };
  const sequence = { presenter: 0, viewer: 0 };
  async function post(name, extra, status = 200) {
    sessions[name] ??= randomUUID();
    sequence[name] ??= 0;
    const response = await fetch(url, { method: 'POST', headers: { ...headers(name), 'Content-Type': 'application/json' },
      body: JSON.stringify({ session: sessions[name], sequence: ++sequence[name], point: null, interactionAck: 0, ...extra }) });
    assert.equal(response.status, status);
    return response.json();
  }
  const scene = { root: { tag: 'component', key: '0', attrs: { size: '1920,1080' }, children: [
    { tag: 'displayList', key: '0:0', attrs: {}, children: Array.from({ length: 460 }, (_, i) => ({
      tag: 'text', key: '0:0:' + i, attrs: { id: 'n' + i, xy: i * 13 % 1800 + ',' + i * 37 % 1000,
        size: '130,32', fontSize: '22', text: 'Item ' + i, color: '#f2dcb0' }, children: [],
    })) },
  ] }, editing: true, selection: [], options: {} };
  await post('presenter', { live: { version: 1, dirty: false, gesture: null, scene } });
  const [peer] = (await post('viewer')).livePeers;
  await post('viewer', { watch: { id: peer.id, version: 0 } });
  const streamUrl = url + '&' + new URLSearchParams({ session: sessions.viewer, watch: peer.id, version: '0' });
  return { streamUrl, headers: headers('viewer'), scene, peer, post, revoke() { revoked = true; },
    presenterStreamUrl: url + '&' + new URLSearchParams({ session: sessions.presenter }), presenterHeaders: headers('presenter') };
}

async function openStream(url, headers) {
  return new Promise((resolve, reject) => {
    const req = request(url, { headers }, response => {
      const decoded = response.headers['content-encoding'] === 'gzip' ? response.pipe(createGunzip()) : response;
      let rawBytes = 0, decodedBytes = 0, buffer = '';
      const lines = [], waiting = [];
      const closed = new Promise(resolve => response.once('close', resolve));
      response.on('data', bytes => { rawBytes += bytes.length; });
      decoded.setEncoding('utf8');
      decoded.on('data', chunk => {
        decodedBytes += Buffer.byteLength(chunk);
        buffer += chunk;
        let end;
        while ((end = buffer.indexOf('\n')) !== -1) {
          const line = buffer.slice(0, end);
          buffer = buffer.slice(end + 1);
          if (!line) continue;
          if (waiting.length) waiting.shift()(JSON.parse(line));
          else lines.push(JSON.parse(line));
        }
      });
      decoded.on('error', () => {});
      resolve({ response, lines, closed, get rawBytes() { return rawBytes; }, get decodedBytes() { return decodedBytes; },
        next: () => lines.length ? Promise.resolve(lines.shift()) : new Promise(resolve => waiting.push(resolve)),
        close() { req.destroy(); response.destroy(); if (decoded !== response) decoded.destroy(); } });
    });
    req.on('error', reject);
    req.end();
  });
}

test('scene-only bursts leave streamed and unrelated room reads pending, with immediate stream-close fallback', { timeout: 5000 }, async t => {
  const f = await fixture(t), stream = await openStream(f.streamUrl, f.headers);
  t.after(() => stream.close());
  await stream.next();
  await f.post('other');
  const watch = { id: f.peer.id, version: 1, sceneVersion: 1, delta: true };
  const version = (await f.post('viewer', { watch })).presenceVersion;
  let viewerDone = false, otherDone = false;
  const viewer = f.post('viewer', { since: version, watch }).then(value => { viewerDone = true; return value; });
  const other = f.post('other', { since: version }).then(value => { otherDone = true; return value; });
  await delay(25);
  for (let next = 2; next <= 4; next++) {
    const result = await f.post('presenter', { live: { version: next, dirty: false, gesture: null,
      delta: { base: next - 1, changes: { selection: ['0:0:' + next] } } } });
    const frame = await stream.next();
    assert.equal(frame.liveView.version, next);
    assert.ok(frame.presenceVersion > version);
    assert.equal(result.presenceVersion, frame.presenceVersion);
    await delay(15);
    assert.equal(viewerDone, false);
    assert.equal(otherDone, false);
  }
  stream.close();
  const fallback = await Promise.race([viewer, delay(250).then(() => null)]);
  assert.ok(fallback, 'closing the scene stream immediately wakes its pending POST fallback');
  assert.equal(fallback.liveView.version, 4);
  assert.equal(otherDone, false);
  let resumedDone = false;
  const resumed = f.post('viewer', { since: version, watch: { ...watch, version: 4, sceneVersion: 4 } })
    .then(value => { resumedDone = true; return value; });
  await delay(25);
  assert.equal(resumedDone, false, 'scene-only presence versions must not turn the next up-to-date read into a fast poll');
  await f.post('presenter', { point: [.2, .3] });
  await resumed;
  assert.deepEqual((await other).peers.find(peer => peer.name === 'presenter').point, [.2, .3]);
});

test('scene-only updates wake legacy followers and late fallback reads without waiting for the room timeout', { timeout: 5000 }, async t => {
  const f = await fixture(t), watch = { id: f.peer.id, version: 1, sceneVersion: 1, delta: true };
  const version = (await f.post('viewer', { watch })).presenceVersion;
  const waiting = f.post('viewer', { since: version, watch });
  await delay(25);
  await f.post('presenter', { live: { version: 2, dirty: false, gesture: null,
    delta: { base: 1, changes: { selection: ['0:0:2'] } } } });
  const received = await Promise.race([waiting, delay(250).then(() => null)]);
  assert.ok(received);
  assert.equal(received.liveView.version, 2);
  assert.ok(received.presenceVersion > version);
  const late = await Promise.race([f.post('viewer', { since: version, watch }), delay(250).then(() => null)]);
  assert.ok(late, 'a legacy follower already behind the live version must not enter the long poll');
  assert.equal(late.liveView.version, 2);
});

test('dirty descriptor changes still wake unrelated participants', { timeout: 5000 }, async t => {
  const f = await fixture(t);
  const version = (await f.post('other')).presenceVersion;
  const waiting = f.post('other', { since: version });
  await delay(25);
  await f.post('presenter', { live: { version: 2, dirty: true, gesture: null } });
  const received = await Promise.race([waiting, delay(250).then(() => null)]);
  assert.ok(received);
  assert.ok(received.presenceVersion > version);
  assert.equal(received.livePeers[0].dirty, true);
});

test('a previous publisher stream cannot suppress fallback when the followed publisher changes', { timeout: 5000 }, async t => {
  const f = await fixture(t), stream = await openStream(f.streamUrl, f.headers);
  t.after(() => stream.close());
  await stream.next();
  await f.post('presenter2', { live: { version: 1, dirty: false, gesture: null, scene: f.scene } });
  const second = (await f.post('viewer')).livePeers.find(peer => peer.name === 'presenter2');
  const watch = { id: second.id, version: 1, sceneVersion: 1, delta: true };
  const version = (await f.post('viewer', { watch })).presenceVersion;
  const waiting = f.post('viewer', { since: version, watch });
  await delay(25);
  await f.post('presenter2', { live: { version: 2, dirty: false, gesture: null,
    delta: { base: 1, changes: { selection: ['0:0:2'] } } } });
  const received = await Promise.race([waiting, delay(250).then(() => null)]);
  assert.ok(received);
  assert.equal(received.liveView.id, second.id);
  assert.equal(received.liveView.version, 2);
});

test('presence gzip flushes frame A before B on an open connection and reduces actual wire bytes', { timeout: 5000 }, async t => {
  const f = await fixture(t);
  const stream = await openStream(f.streamUrl, { ...f.headers, 'Accept-Encoding': 'gzip' });
  t.after(() => stream.close());
  assert.equal(stream.response.headers['content-encoding'], 'gzip');
  assert.equal(stream.response.headers.vary, 'Accept-Encoding');
  assert.equal(stream.response.headers['x-accel-buffering'], 'no');
  const first = await stream.next();
  assert.deepEqual(first.liveView.scene, f.scene);
  assert.equal(stream.response.complete, false);
  assert.ok(stream.rawBytes < stream.decodedBytes * .4, `${stream.rawBytes} wire / ${stream.decodedBytes} decoded bytes`);
  t.diagnostic(`${stream.rawBytes} gzip wire bytes / ${stream.decodedBytes} decoded bytes before frame B`);
  await f.post('presenter', { live: { version: 2, dirty: true, gesture: null, delta: { base: 1, changes: { selection: ['0:0:1'] } } } });
  const second = await stream.next();
  assert.equal(second.liveView.version, 2);
  assert.deepEqual(second.liveView.delta.changes.selection, ['0:0:1']);
  assert.equal(stream.response.complete, false);
});

test('nested matrix visibility travels with the shared scene and is validated on updates', { timeout: 5000 }, async t => {
  const f = await fixture(t);
  const entries = [['root/0:0:1', [['body', { visible: true }]]]];
  const publish = (visibilityByScope, status = 200) => f.post('presenter', {
    live: { version: 2, dirty: true, gesture: null, delta: { base: 1, changes: { options: { visibilityByScope } } } },
  }, status);
  await publish([['invalid-scope', entries[0][1]]], 400);
  await publish([[entries[0][0], [['body', { visible: 'true' }]]]], 400);
  await publish(entries);
  const view = await f.post('viewer', { watch: { id: f.peer.id, version: 0 } });
  assert.deepEqual(view.liveView.scene.options.visibilityByScope, entries);
});

test('root attribute deltas reach negotiated watchers and retain safe roots across lag and structural edits', { timeout: 5000 }, async t => {
  const f = await fixture(t);
  const stream = await openStream(f.streamUrl + '&rootAttrs=1', f.headers);
  t.after(() => stream.close());
  assert.deepEqual((await stream.next()).liveView.scene, f.scene);
  const watch = (version, rootAttrs) => f.post('viewer', {
    watch: { id: f.peer.id, version, sceneVersion: version, delta: true, rootAttrs },
  });
  const publish = (version, changes, base = version - 1, status = 200) => f.post('presenter', {
    live: { version, dirty: true, gesture: null, delta: { base, changes } },
  }, status);
  const first = { rootAttrs: [['0:0:1', 'xy', '14,18'], ['0:0:1', 'color', null]] };
  assert.equal((await publish(2, first)).presenceRootAttrs, true);
  assert.deepEqual((await stream.next()).liveView.delta, { base: 1, changes: first });
  const scene2 = patchLiveScene(f.scene, first);
  const selection = { selection: ['0:0:1'] };
  await publish(3, selection);
  assert.deepEqual((await stream.next()).liveView.delta, { base: 2, changes: selection });
  assert.deepEqual((await watch(1, true)).liveView.delta.changes, { ...first, ...selection });
  assert.deepEqual((await watch(1)).liveView.delta.changes, { root: scene2.root, ...selection });

  const next = { rootAttrs: [['0:0:1', 'size', '150,32']] };
  await publish(4, next);
  assert.deepEqual((await stream.next()).liveView.delta, { base: 3, changes: next });
  const scene4 = patchLiveScene(patchLiveScene(scene2, selection), next);
  assert.deepEqual((await watch(2, true)).liveView.delta.changes, { ...next, ...selection });
  assert.deepEqual((await watch(1, true)).liveView.delta.changes, { root: scene4.root, ...selection });
  assert.equal((await publish(5, next, 1, 409)).error, 'presence_scene_required');
  await publish(5, { rootAttrs: [['0:0:1', 'text', 'valid edit'], ['unknown', 'size', '1,1']] }, 4, 400);
  await publish(5, { root: scene4.root, ...next }, 4, 400);
  assert.deepEqual((await watch(3, true)).liveView.delta.changes, next);

  const structural = structuredClone(scene4.root);
  structural.children[0].children.pop();
  await publish(5, { root: structural });
  assert.deepEqual((await stream.next()).liveView.delta, { base: 4, changes: { root: structural } });
  assert.deepEqual((await watch(4, true)).liveView.delta.changes, { root: structural });
});

for (const encoding of [undefined, 'gzip;q=0, *;q=1', 'br']) {
  test(`presence streams retain plain fallback for ${encoding ?? 'no encoding header'}`, { timeout: 5000 }, async t => {
    const f = await fixture(t);
    const stream = await openStream(f.streamUrl, { ...f.headers, ...(encoding && { 'Accept-Encoding': encoding }) });
    t.after(() => stream.close());
    assert.equal(stream.response.headers['content-encoding'], undefined);
    assert.deepEqual((await stream.next()).liveView.scene, f.scene);
  });
}

test('small presenter interaction streams stay plain even when gzip is accepted', { timeout: 5000 }, async t => {
  const f = await fixture(t);
  const stream = await openStream(f.presenterStreamUrl, { ...f.presenterHeaders, 'Accept-Encoding': 'gzip' });
  t.after(() => stream.close());
  assert.equal(stream.response.headers['content-encoding'], undefined);
});

test('fetch automatically decodes gzip presence frames without waiting for connection close', { timeout: 5000 }, async t => {
  const f = await fixture(t);
  const controller = new AbortController();
  t.after(() => controller.abort());
  const response = await fetch(f.streamUrl, { headers: { ...f.headers, 'Accept-Encoding': 'gzip' }, signal: controller.signal });
  assert.equal(response.headers.get('content-encoding'), 'gzip');
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  while (!buffer.includes('"liveView"')) buffer += (await reader.read()).value;
  while (!buffer.trimEnd().endsWith('}')) buffer += (await reader.read()).value;
  assert.deepEqual(JSON.parse(buffer.trim()).liveView.scene, f.scene);
  controller.abort();
  await reader.cancel().catch(() => {});
});

test('compressed presence streams close before a new frame when authorization is revoked', { timeout: 5000 }, async t => {
  const f = await fixture(t, { revocable: true });
  const stream = await openStream(f.streamUrl, { ...f.headers, 'Accept-Encoding': 'gzip' });
  t.after(() => stream.close());
  assert.equal((await stream.next()).liveView.version, 1);
  f.revoke();
  await f.post('presenter', { live: { version: 2, dirty: true, gesture: null, delta: { base: 1, changes: { selection: ['0:0:1'] } } } });
  await stream.closed;
  assert.deepEqual(stream.lines, []);
});

test('a blocked compressed presence consumer retains only the latest pending scene and cleans up on disconnect', async () => {
  const source = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
  const code = source.slice(source.indexOf('  function streamPresence('), source.indexOf('  async function cursorPresence('));
  const actor = { identity: 'viewer', role: 'viewer' };
  const own = { active: true, watchId: 'a'.repeat(24), path: 'assets/Test/main.xml', revision: 1, seen: Date.now() };
  const publisher = { ...own, liveId: own.watchId, live: { version: 1 }, seen: Date.now() };
  let fallbackWakes = 0;
  const state = { room: new Map([['viewer', own], ['presenter', publisher]]), presenceReaders: new Map(),
    waiting: new Map([['viewer', () => fallbackWakes++]]), version: 1 };
  const response = new EventEmitter();
  Object.assign(response, { destroyed: false, writableNeedDrain: false, writeHead() {}, destroy() { this.destroyed = true; this.emit('close'); } });
  const output = new EventEmitter();
  const frames = [];
  Object.assign(output, { writableNeedDrain: false, pipe() {},
    write(frame) { frames.push(frame); }, destroy() { this.destroyed = true; }, end() { response.destroy(); } });
  let authCalls = 0, cleared = false;
  const start = runInNewContext(code + '\nstreamPresence', {
    cursors: new Map([['workspace', state]]), uuidPattern: /^[a-f0-9-]{36}$/,
    livePeerPattern: /^[a-f0-9]{24}$/, fileRevision: () => 1, peerIdentity: () => ({ key: 'viewer' }),
    cursorLifetime: 5000, invalid: message => new Error(message), acceptsGzip: () => true,
    createGzip: options => { assert.equal(options.flush, 2); return output; }, zlibConstants: { Z_SYNC_FLUSH: 2 },
    setInterval: () => ({ unref() { return this; } }), clearInterval: () => { cleared = true; },
    requireTeamView() {}, auth: async () => { authCalls++; return actor; }, livePeerDescriptor: () => ({}),
    liveWatchFrame: entry => ({ version: entry.live.version, sceneVersion: entry.live.version }),
  });
  start({ headers: {} }, response, 'workspace', new URL('http://fixture.test/?' + new URLSearchParams({
    session: randomUUID(), watch: own.watchId, path: own.path, rev: '1', version: '0',
  })), actor, 'en');
  await new Promise(setImmediate);
  const reader = state.presenceReaders.get('viewer');
  assert.equal(reader.receivesLiveView(own.watchId), true);
  assert.equal(JSON.parse(frames.at(-1)).liveView.version, 1);
  output.writableNeedDrain = true;
  assert.equal(reader.receivesLiveView(own.watchId), false);
  for (let version = 2; version <= 100; version++) {
    publisher.live.version = version;
    await reader.flush();
  }
  assert.equal(frames.length, 2, 'blocked writes must not queue 99 serialized scenes');
  assert.equal(authCalls, 1);
  output.writableNeedDrain = false;
  response.writableNeedDrain = true;
  output.emit('drain');
  await new Promise(setImmediate);
  assert.equal(frames.length, 2);
  response.writableNeedDrain = false;
  response.emit('drain');
  await new Promise(setImmediate);
  assert.equal(JSON.parse(frames.at(-1)).liveView.version, 100);
  response.destroy();
  assert.equal(output.destroyed, true);
  assert.equal(state.presenceReaders.size, 0);
  assert.equal(fallbackWakes, 1);
  assert.equal(cleared, true);
});

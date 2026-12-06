import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { EventEmitter, once } from 'node:events';
import { readFileSync } from 'node:fs';
import { request } from 'node:http';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { createGunzip } from 'node:zlib';
import { createServer } from '../server.mjs';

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
  const headers = name => ({ 'X-Atolye-User': name, 'X-Atolye-Role': name === 'presenter' ? 'editor' : 'viewer' });
  const sessions = { presenter: randomUUID(), viewer: randomUUID() };
  const sequence = { presenter: 0, viewer: 0 };
  async function post(name, extra) {
    const response = await fetch(url, { method: 'POST', headers: { ...headers(name), 'Content-Type': 'application/json' },
      body: JSON.stringify({ session: sessions[name], sequence: ++sequence[name], point: null, interactionAck: 0, ...extra }) });
    assert.equal(response.status, 200);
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
  return { streamUrl, headers: headers('viewer'), scene, post, revoke() { revoked = true; },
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
  const state = { room: new Map([['viewer', own], ['presenter', publisher]]), presenceReaders: new Map(), version: 1 };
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
    auth: async () => { authCalls++; return actor; }, livePeerDescriptor: () => ({}),
    liveWatchFrame: entry => ({ version: entry.live.version, sceneVersion: entry.live.version }),
  });
  start({ headers: {} }, response, 'workspace', new URL('http://fixture.test/?' + new URLSearchParams({
    session: randomUUID(), watch: own.watchId, path: own.path, rev: '1', version: '0',
  })), actor, 'en');
  await new Promise(setImmediate);
  const reader = state.presenceReaders.get('viewer');
  assert.equal(JSON.parse(frames.at(-1)).liveView.version, 1);
  output.writableNeedDrain = true;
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
  assert.equal(cleared, true);
});

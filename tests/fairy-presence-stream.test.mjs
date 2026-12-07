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
import { liveSceneField, patchLiveScene } from '../widgets/studio/fairy-live-scene.mjs';

test('live watch encoding is shared only by viewers needing the same frame', () => {
  const source = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
  const encoders = source.slice(source.indexOf('  function livePeerDescriptor('), source.indexOf('  function streamPresence('));
  let writes = 0;
  const encode = runInNewContext('const encodedLiveWatchFrames = new WeakMap();\n' + encoders + '\nencodedLiveWatchFrame', {
    JSON: { stringify(value) { writes++; return JSON.stringify(value); } }, liveSceneField,
  });
  const root = { tag: 'component', key: '0', attrs: { text: 'Düzenleme "1"\nİkinci satır' }, children: [] };
  const scene = { root, selection: [], editing: true, options: {} };
  const edits = [['0', 'text', root.attrs.text]];
  const entry = { liveId: 'host', local: '1234', color: '#123456', path: 'assets/Test/tab.xml', revision: 8,
    live: { version: 4, sceneVersion: 3, sceneBase: 1, dirty: true, scene, fieldVersions: { root: 3 }, rootDelta: { base: 2, edits } } };
  const watching = { version: 0, delta: true };
  const full = encode(entry, watching, 'Local session ');
  assert.equal(encode(entry, { ...watching, rootAttrs: true }, 'Local session '), full);
  assert.equal(writes, 1);
  assert.deepEqual(JSON.parse(full.json).scene, scene);

  const delta = { version: 2, sceneVersion: 2, delta: true };
  const compact = encode(entry, { ...delta, rootAttrs: true }, 'Local session ');
  assert.deepEqual(JSON.parse(compact.json).delta, { base: 2, changes: { rootAttrs: edits } });
  assert.equal(encode(entry, { ...delta, rootAttrs: true }, 'Local session '), compact);
  assert.equal(writes, 2);
  assert.deepEqual(JSON.parse(encode(entry, delta, 'Local session ').json).delta, { base: 2, changes: { root } });
  assert.deepEqual(JSON.parse(encode(entry, { ...delta, version: 1, sceneVersion: 1, rootAttrs: true }, 'Local session ').json).delta,
    { base: 1, changes: { root } });
  const locale = encode(entry, watching, 'Yerel oturum ');
  assert.equal(JSON.parse(locale.json).name, 'Yerel oturum 1234');
  assert.equal(JSON.parse(encode({ ...entry, color: '#654321' }, watching, 'Yerel oturum ').json).color, '#654321');
  assert.equal(encode(entry, { ...watching, version: 4 }, 'Local session '), undefined);
});

test('scene byte accounting caches unchanged panels and preserves exact UTF-8 sizes', () => {
  const source = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
  const code = source.slice(source.indexOf('const liveObjectLengths ='), source.indexOf('function validLiveDraft('));
  const serialized = [];
  const size = runInNewContext(code + '\nliveSceneBytes', {
    Buffer, JSON: { stringify(value) { serialized.push(value); return JSON.stringify(value); } },
  });
  const root = { tag: 'component', key: '0', attrs: {}, children: [] };
  const templateDrafts = [['assets/Test/child.xml', 'a'.repeat(64), root]];
  for (const text of ['x', 'ş界😀', '"\\\n']) {
    const panels = { library: text.repeat(20000) };
    let scene = { root, panels, options: { templateDrafts }, selection: [], editing: true };
    assert.equal(size(scene), Buffer.byteLength(JSON.stringify(scene)));
    for (const selection of [[], ['0'], []]) {
      const next = { ...scene, selection, options: { ...scene.options, observation: { frames: [] } } };
      assert.equal(size(next, scene), Buffer.byteLength(JSON.stringify(next)));
      scene = next;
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
  assert.equal(serialized.filter(value => Array.isArray(value) && value.length === 2 && value[0] === templateDrafts[0][0]).length, 1);
});

test('root and template attribute deltas count shared XML subtrees only once', () => {
  const source = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
  const code = source.slice(source.indexOf('const liveObjectLengths ='), source.indexOf('function validLiveDraft('));
  let retainedWrites = 0;
  const label = { tag: 'text', key: '0:1', attrs: { text: 'ş界😀"\\\n'.repeat(4000) }, children: [] };
  const size = runInNewContext(code + '\nliveSceneBytes', {
    Buffer, JSON: { stringify(value) {
      if (value === label || value?.children?.includes(label) || value?.[2]?.children?.includes(label)) retainedWrites++;
      return JSON.stringify(value);
    } },
  });
  const changing = { tag: 'text', key: '0:0', attrs: { text: 'before' }, children: [] };
  const root = { tag: 'component', key: '0', attrs: {}, children: [changing, label] };
  let scene = { root, options: { templateDrafts: [['assets/Test/ş界.xml', 'b'.repeat(64), root]] }, selection: [], editing: true };
  assert.equal(size(scene), Buffer.byteLength(JSON.stringify(scene)));
  for (const text of ['after', 'ş界😀"\\\n', null]) {
    const edits = [['0:0', 'text', text]];
    const next = patchLiveScene(scene, { rootAttrs: edits, templateAttrs: [[0, edits]] });
    assert.equal(size(next, scene), Buffer.byteLength(JSON.stringify(next)));
    scene = next;
  }
  assert.equal(retainedWrites, 1);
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

test('motion delta byte accounting reuses retained observation fields and counts additions and removals', () => {
  const source = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
  const code = source.slice(source.indexOf('const liveObjectLengths ='), source.indexOf('function validLiveDraft('));
  const buttons = Array.from({ length: 200 }, (_, index) => [`root/button${index}`, 'up']);
  let buttonWrites = 0;
  const size = runInNewContext(code + '\nliveSceneBytes', {
    Buffer, JSON: { stringify(value) {
      if (value === buttons || value?.buttons === buttons) buttonWrites++;
      return JSON.stringify(value);
    } },
  });
  const bytes = value => Buffer.byteLength(JSON.stringify(value));
  let scene = { root: { tag: 'component', key: '0', attrs: {}, children: [] }, editing: false, selection: [],
    options: { playing: true, observation: { buttons } } };
  assert.equal(size(scene), bytes(scene));
  for (const observationDelta of [
    { scroll: [['root:component', [0, 10]]], frames: [['root', [{ name: 'ölçek😀"\\\n', time: 1 }]]] },
    { scroll: [['root:component', [0, 20]]], frames: null },
    { buttons: null },
    { buttons },
  ]) {
    const next = patchLiveScene(scene, { observationDelta });
    assert.equal(size(next, scene), bytes(next));
    scene = next;
  }
  assert.equal(buttonWrites, 2);
});

async function fixture(t, { revocable = false, revision = 1 } = {}) {
  const id = randomUUID();
  const branch = randomUUID();
  const path = 'assets/Test/main.xml';
  const store = { workspace: workspaceId => ({ id: workspaceId, branchRootId: id, revision }),
    file: (_id, path) => ({ path }), close() {} };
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
  async function post(name, extra, status = 200, component = path, room = id, atRevision = 1) {
    sessions[name] ??= randomUUID();
    sequence[name] ??= 0;
    const endpoint = new URL(url.replace(id, room));
    if (component === null) endpoint.searchParams.delete('path');
    else endpoint.searchParams.set('path', component);
    endpoint.searchParams.set('rev', atRevision);
    const response = await fetch(endpoint, { method: 'POST', headers: { ...headers(name), 'Content-Type': 'application/json' },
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
  return { streamUrl, headers: headers('viewer'), scene, peer, post, branch, revoke() { revoked = true; },
    streamFor(name, capabilities = {}) {
      return openStream(url + '&' + new URLSearchParams({ session: sessions[name], watch: peer.id, version: '0', ...capabilities }), headers(name));
    },
    branchStream(watch, component) {
      const endpoint = new URL(url.replace(id, branch));
      if (component === null) endpoint.searchParams.delete('path');
      else endpoint.searchParams.set('path', component);
      return endpoint.href + '&' + new URLSearchParams({ session: sessions.viewer, watch, version: '0' });
    },
    presenterStreamUrl: url + '&' + new URLSearchParams({ session: sessions.presenter }), presenterHeaders: headers('presenter') };
}

test('a follower cursor uses the viewed canvas across local tabs and is dropped when the presenter changes tabs', async t => {
  const f = await fixture(t);
  const watch = { id: f.peer.id, version: 1 };
  const local = 'assets/Test/Guest.xml';
  const action = { watch, area: 'canvas', point: [.27, .61], watchedCanvas: [f.peer.path, f.peer.revision] };
  const confirmation = await f.post('viewer', action, 200, local);
  assert.equal(confirmation.presenceFollowedCursors, true);

  const presenter = (await f.post('presenter')).peers.find(({ name }) => name === 'viewer');
  assert.deepEqual(presenter.point, action.point);
  assert.equal(presenter.canvasId, f.peer.id);
  assert.equal(presenter.followedOnly, false);
  const audience = (await f.post('audience', { watch }, 200, local)).peers.find(({ name }) => name === 'viewer');
  assert.deepEqual(audience.point, action.point);
  assert.equal(audience.canvasId, f.peer.id);
  assert.equal(audience.followedOnly, true);
  const ownCanvas = (await f.post('independent')).peers;
  assert.ok(ownCanvas.every(({ name }) => name !== 'viewer'));

  const next = 'assets/Test/Next.xml';
  const switched = await f.post('presenter', { live: { version: 2, dirty: false, gesture: null, scene: f.scene } }, 200, next);
  assert.ok(switched.peers.every(({ name }) => name !== 'viewer'));
  assert.ok((await f.post('audience', { watch }, 200, local)).peers.every(({ name }) => name !== 'viewer'));
  await f.post('viewer', { ...action, watchedCanvas: [next, f.peer.revision] }, 200, local);
  assert.deepEqual((await f.post('presenter', {}, 200, next)).peers.find(({ name }) => name === 'viewer').point, action.point);
});

test('popup targets and dismissal relay to the current menu owner across local tabs', async t => {
  const f = await fixture(t);
  const watch = { id: f.peer.id, version: 1 };
  const target = { key: 'popup:edit-presenter-1:2', point: [.4, .5] };
  const watchedCanvas = [f.peer.path, f.peer.revision];
  const close = { kind: 'close', key: 'edit-presenter-1', path: f.peer.path, revision: f.peer.revision };
  const local = 'assets/Test/Guest.xml';
  const cursor = { watch, area: 'inspector', point: target.point, target, watchedCanvas };
  const result = await f.post('viewer', { ...cursor, interaction: close }, 200, local);
  assert.equal(result.presencePopupCursors, true);
  const presenter = await f.post('presenter');
  assert.deepEqual(presenter.peers.find(({ name }) => name === 'viewer').target, target);
  assert.ok(presenter.interactions.some(({ kind, key }) => kind === close.kind && key === close.key));
  assert.deepEqual((await f.post('audience', { watch }, 200, local)).peers.find(({ name }) => name === 'viewer').target, target);
  assert.ok((await f.post('independent')).peers.every(({ name }) => name !== 'viewer'));
  await f.post('viewer', { ...cursor, target: { ...target, key: 'popup:unbound:2' } }, 400, local);
});

test('mirrored panel cursors reach the presenter and audience only while they share the same canvas', async t => {
  const f = await fixture(t);
  const watch = { id: f.peer.id, version: 1 };
  const local = 'assets/Test/Guest.xml';
  const target = { key: 'view-presenter-1', point: [.33, .75] };
  const point = [.45, .25];
  const watchedCanvas = [f.peer.path, f.peer.revision];
  const cursor = { watch, area: 'hierarchy', point, target, watchedCanvas };
  const viewerCursor = ({ peers }) => peers.find(({ name }) => name === 'viewer');
  const confirmation = await f.post('viewer', cursor, 200, local);
  assert.equal(confirmation.presenceFollowedPanelCursors, true);

  const presenter = viewerCursor(await f.post('presenter'));
  assert.deepEqual(presenter.target, target);
  assert.equal(presenter.followedOnly, false);
  const audience = viewerCursor(await f.post('audience', { watch }, 200, local));
  assert.deepEqual(audience.target, target);
  assert.equal(audience.canvasId, watch.id);
  assert.equal(audience.followedOnly, true);
  assert.equal(viewerCursor(await f.post('independent')), undefined);

  await f.post('viewer', { ...cursor, target: undefined, area: 'inspector' }, 200, local);
  assert.deepEqual(viewerCursor(await f.post('presenter')).point, point);
  const next = 'assets/Test/Next.xml';
  const switched = await f.post('presenter', { live: { version: 2, dirty: false, gesture: null, scene: f.scene } }, 200, next);
  assert.equal(viewerCursor(switched), undefined);
  assert.equal(viewerCursor(await f.post('audience', { watch }, 200, local)), undefined);
});

test('popup scroll streams as a single panel field and rejects anchors without a menu', async t => {
  const f = await fixture(t);
  const popup = 'edit-scroll-1';
  const watch = { id: f.peer.id, version: 2, sceneVersion: 2, delta: true };
  await f.post('presenter', { live: { version: 2, dirty: false, gesture: null,
    scene: { ...f.scene, panels: { popup, popupScroll: [0, 0] } } } });
  await f.post('presenter', { live: { version: 3, dirty: false, gesture: null, delta: { base: 2, changes: { popupScroll: [5, .3] } } } });
  const result = await f.post('viewer', { watch });
  assert.equal(result.presencePopupScroll, true);
  assert.deepEqual(result.liveView.delta.changes, { popupScroll: [5, .3] });

  const command = { kind: 'popup-scroll', key: popup, path: f.peer.path, revision: f.peer.revision, value: [8, .2] };
  await f.post('viewer', { watch, interaction: command });
  await f.post('viewer', { watch, interaction: { ...command, value: [9, .4] } });
  const delivered = (await f.post('presenter')).interactions.filter(({ kind }) => kind === 'popup-scroll');
  assert.deepEqual(delivered.map(({ value }) => value), [[9, .4]]);
  await f.post('viewer', { watch, interaction: { ...command, value: [8, 1] } }, 400);
  await f.post('presenter', { live: { version: 4, dirty: false, gesture: null, scene: { ...f.scene, panels: { popupScroll: [0, 0] } } } }, 400);
  await f.post('presenter', { live: { version: 4, dirty: false, gesture: null,
    delta: { base: 3, changes: { popup: null, popupScroll: null } } } });
  const closed = await f.post('viewer', { watch: { ...watch, version: 3, sceneVersion: 3 } });
  assert.deepEqual(closed.liveView.delta.changes, { popup: null, popupScroll: null });
});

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

test('followers with different delta support receive the same committed tab and their own patch format', { timeout: 5000 }, async t => {
  const f = await fixture(t);
  await f.post('viewer-compact', { watch: { id: f.peer.id, version: 0 } });
  const old = await f.streamFor('viewer');
  t.after(() => old.close());
  const compact = await f.streamFor('viewer-compact', { rootAttrs: '1' });
  t.after(() => compact.close());
  const first = await Promise.all([old.next(), compact.next()]);
  assert.deepEqual(first.map(({ liveView }) => liveView.scene), [f.scene, f.scene]);

  const edits = [['0', 'size', '2000,1100']];
  const revised = patchLiveScene(f.scene, { rootAttrs: edits });
  await f.post('presenter', { live: { version: 2, dirty: true, gesture: null, delta: { base: 1, changes: { rootAttrs: edits } } } });
  const [legacyFrame, compactFrame] = await Promise.all([old.next(), compact.next()]);
  assert.deepEqual(legacyFrame.liveView.delta, { base: 1, changes: { root: revised.root } });
  assert.deepEqual(compactFrame.liveView.delta, { base: 1, changes: { rootAttrs: edits } });

  const next = { ...revised, panels: { tabs: '<div>Yeni sekme · "A"</div>' } };
  const path = 'assets/Test/next.xml';
  await f.post('presenter', { live: { version: 3, dirty: true, gesture: null, scene: next } }, 200, path);
  const switched = await Promise.all([old.next(), compact.next()]);
  for (const { liveView } of switched) {
    assert.equal(liveView.path, path);
    assert.equal(liveView.sceneVersion, 3);
    assert.deepEqual(liveView.scene, next);
  }
});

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

test('the presence API retains the accepted scene at exact UTF-8 limits and rejects later oversized XML deltas', async t => {
  const f = await fixture(t);
  const root = structuredClone(f.scene.root);
  for (let index = 0; index < 127; index++) root.attrs['field' + index] = '';
  const templateRoot = { tag: 'component', key: '0', attrs: { text: '' }, children: [] };
  const scene = { ...f.scene, root, options: { templateDrafts: [['assets/Test/child.xml', 'c'.repeat(64), templateRoot]] } };
  await f.post('presenter', { live: { version: 2, dirty: true, gesture: null, scene } });
  const publish = (version, changes, status = 200) => f.post('presenter', {
    live: { version, dirty: true, gesture: null, delta: { base: version - 1, changes } },
  }, status);
  await publish(3, { rootAttrs: [['0', 'field127', 'new']] }, 400);

  const bulk = { rootAttrs: Array.from({ length: 5 }, (_, index) => ['0:0:' + index, 'text', '界'.repeat(60000)]) };
  await publish(3, bulk);
  const grown = patchLiveScene(scene, bulk);
  const capacity = 1024 * 1024 - Buffer.byteLength(JSON.stringify(grown));
  const text = '界'.repeat(Math.floor(capacity / 3)) + 'x'.repeat(capacity % 3);
  const template = value => ({ templateAttrs: [[0, [['0', 'text', value]]]] });
  await publish(4, template(text));
  await publish(5, template(text + 'x'), 400);
  const watched = await f.post('viewer', { watch: { id: f.peer.id, version: 0 } });
  assert.equal(watched.liveView.sceneVersion, 4);
  assert.equal(Buffer.byteLength(JSON.stringify(watched.liveView.scene)), 1024 * 1024);
  assert.equal(watched.liveView.scene.options.templateDrafts[0][2].attrs.text, text);
});

test('same-branch viewers receive fresh tabs and unsaved nested drafts without publishing a revision', { timeout: 5000 }, async t => {
  const f = await fixture(t);
  const path = 'assets/Test/branch-tab.xml';
  const inBranch = (user, body) => f.post(user, body, 200, user === 'viewer' ? null : path, f.branch);
  assert.deepEqual((await inBranch('viewer')).livePeers, []);
  const tabs = '<div>Branch tab</div>';
  const scene = { ...f.scene, panels: { tabs } };
  await inBranch('presenter', { live: { version: 2, dirty: false, gesture: null, scene } });
  const [presenter] = (await inBranch('viewer')).livePeers;
  assert.equal(presenter.path, path);
  assert.equal(presenter.followKey, f.peer.followKey);
  assert.notEqual(presenter.id, f.peer.id);
  await inBranch('viewer', { watch: { id: presenter.id, version: 0 } });
  const stream = await openStream(f.branchStream(presenter.id, null) + '&templateAttrs=1&observationDelta=1', f.headers);
  t.after(() => stream.close());
  assert.equal(stream.response.statusCode, 200);
  const initial = (await stream.next()).liveView;
  assert.equal(initial.scene.panels.tabs, tabs);
  assert.equal(initial.followKey, f.peer.followKey);

  const template = { tag: 'component', key: '0', attrs: { size: '300,150' }, children: [] };
  const changes = { tabs: '<div>Branch tab and another tab</div>',
    options: { templateDrafts: [['assets/Test/branch-child.xml', 'a'.repeat(64), template]], observation: { scroll: [] } } };
  await inBranch('presenter', { live: { version: 3, dirty: true, gesture: null, delta: { base: 2, changes } } });
  const updated = (await stream.next()).liveView;
  assert.equal(updated.revision, initial.revision);
  assert.equal(updated.dirty, true);
  assert.deepEqual(updated.delta, { base: 2, changes });

  const attributeUpdate = { templateAttrs: [[0, [['0', 'size', '400,190']]]],
    observationDelta: { scroll: [['root:list', [0, 20]]] } };
  const publishAttrs = (version, changes, status = 200) => f.post('presenter', {
    live: { version, dirty: true, gesture: null, delta: { base: version - 1, changes } },
  }, status, path, f.branch);
  const watch = (version, templateAttrs, observationDelta) => inBranch('viewer', {
    watch: { id: presenter.id, version, sceneVersion: version, delta: true, templateAttrs, observationDelta },
  });
  await publishAttrs(4, { templateAttrs: [[3, [['0', 'size', '400,190']]]] }, 400);
  assert.equal((await publishAttrs(4, attributeUpdate)).presenceTemplateAttrs, true);
  const frame4 = (await stream.next()).liveView;
  assert.deepEqual(frame4.delta, { base: 3, changes: attributeUpdate });
  const scene3 = patchLiveScene(initial.scene, changes);
  const scene4 = patchLiveScene(scene3, frame4.delta.changes);
  assert.equal(scene4.options.templateDrafts[0][2].attrs.size, '400,190');
  assert.deepEqual((await watch(3, true, true)).liveView.delta.changes, attributeUpdate);
  assert.deepEqual((await watch(3, true)).liveView.delta.changes, { options: scene4.options });
  assert.deepEqual((await watch(3, false, true)).liveView.delta.changes, { options: scene4.options });

  const latest = { templateAttrs: [[0, [['0', 'size', '470,210']]]] };
  await publishAttrs(5, latest);
  assert.deepEqual((await stream.next()).liveView.delta, { base: 4, changes: latest });
  const scene5 = patchLiveScene(scene4, latest);
  assert.deepEqual((await watch(3, true, true)).liveView.delta.changes, { options: scene5.options });

  const afterUndo = { options: { observation: scene5.options.observation } };
  await publishAttrs(6, afterUndo);
  const undoFrame = (await stream.next()).liveView;
  assert.deepEqual(undoFrame.delta, { base: 5, changes: afterUndo });
  assert.equal(patchLiveScene(scene5, undoFrame.delta.changes).options.templateDrafts, undefined);

  const outside = await f.post('outside', { watch: { id: f.peer.id, version: 0 } });
  assert.deepEqual(outside.liveView.scene, f.scene);
  assert.equal(outside.livePeers.some(({ id }) => id === presenter.id), false);
});

test('a saved branch canvas switches revision with its committed scene and keeps the same follow target', async t => {
  const f = await fixture(t, { revision: 2 });
  const path = 'assets/Test/branch-main.xml';
  const code = readFileSync(new URL('../widgets/studio/fairy-editor.mjs', import.meta.url), 'utf8');
  const part = (start, end) => code.slice(code.indexOf(start), code.indexOf(end, code.indexOf(start)));
  const owner = { path, revision: 1 };
  const draft = { ...f.scene, options: {
    templateDrafts: [['assets/Test/child.xml', 'a'.repeat(64), { tag: 'component', key: '0', attrs: { size: '480,270' }, children: [] }]],
  } };
  let readContext, published, version = 0;
  const send = (body) => {
    const { path, rev } = readContext();
    return f.post('presenter', body, 200, path, f.branch, rev);
  };
  const state = {
    workspace: { id: f.branch, revision: 1 }, current: owner, historicalRevision: null, youTrackProblem: null,
    liveGesture: null, publishedCanvas: undefined, painted: owner, canvas: draft,
    $: () => ({ hidden: false }), api() {}, queueLiveInteraction() {}, editable: () => true,
    canvasLiveView: { followedCanvas: () => false }, apiPath: (_action, scope) => scope,
    shareCanvas: () => state.current === state.painted ? [state.canvas, Boolean(state.canvas.options.templateDrafts)] : undefined,
    installCanvasPresence({ context }) {
      readContext = context;
      return { publishLive: (scene, dirty) => { published = send({ live: { version: ++version, scene, dirty, gesture: null } }); } };
    },
  };
  runInNewContext(part('const canvasPresence = installCanvasPresence({', 'const livePanels = installFairyLivePanels(') +
    part('function publishLiveCanvas()', 'function readLiveMotion()'), state);
  const view = body => f.post('viewer', body, 200, path, f.branch);
  state.publishLiveCanvas();
  await published;
  const [presenter] = (await view()).livePeers;
  const watch = () => view({ watch: { id: presenter.id, version: 0 } });
  assert.deepEqual((await watch()).liveView.scene, draft);
  const stream = await openStream(f.branchStream(presenter.id, path), f.headers);
  t.after(() => stream.close());
  assert.deepEqual((await stream.next()).liveView.scene, draft);

  state.workspace = { ...state.workspace, revision: 2 };
  state.current = { ...owner, revision: 2 };
  await send({ point: [.5, .5] });
  const pending = (await watch()).liveView;
  assert.equal(pending.revision, 1);
  assert.equal(pending.dirty, true);
  assert.deepEqual(pending.scene, draft);

  state.painted = state.current;
  state.canvas = f.scene;
  state.publishLiveCanvas();
  await published;
  const saved = (await watch()).liveView;
  assert.equal(saved.id, presenter.id);
  assert.equal(saved.revision, 2);
  assert.equal(saved.dirty, false);
  assert.deepEqual(saved.scene, f.scene);
  const switched = (await stream.next()).liveView;
  assert.equal(switched.id, presenter.id);
  assert.equal(switched.revision, 2);
  assert.deepEqual(switched.scene, f.scene);
});

test('motion streams omit unchanged component drafts and recover the full options for lagging viewers', { timeout: 5000 }, async t => {
  const f = await fixture(t);
  const watch = (version, observationDelta) => f.post('viewer', {
    watch: { id: f.peer.id, version, sceneVersion: version, delta: true, observationDelta },
  });
  const publish = (version, changes, status = 200) => f.post('presenter', {
    live: { version, dirty: true, gesture: null, delta: { base: version - 1, changes } },
  }, status);
  const options = { playing: true, templateDrafts: [['assets/Test/child.xml', 'a'.repeat(64), f.scene.root]],
    observation: { frames: [['root', [{ name: 'slide', time: 0 }]]], positions: [['root', [['0:0:1', [10, 20]]]]] } };
  assert.equal((await publish(2, { options })).presenceObservationDelta, true);
  const stream = await openStream(f.streamUrl + '&observationDelta=1', f.headers);
  t.after(() => stream.close());
  const frame2 = (await stream.next()).liveView;
  assert.deepEqual(frame2.scene.options, options);

  const next = { observationDelta: { frames: [['root', [{ name: 'slide', time: 1 }]]], positions: null } };
  await publish(3, next);
  const frame3 = (await stream.next()).liveView;
  assert.deepEqual(frame3.delta, { base: 2, changes: next });
  const scene3 = patchLiveScene(frame2.scene, frame3.delta.changes);
  const legacy = (await watch(2)).liveView.delta.changes;
  assert.deepEqual(legacy, { options: scene3.options });
  assert.deepEqual((await watch(2, true)).liveView.delta.changes, next);
  const bytes = payload => Buffer.byteLength(JSON.stringify(payload));
  assert.ok(bytes(next) < bytes(legacy) / 100);
  t.diagnostic(`${bytes(legacy)} → ${bytes(next)} UTF-8 bytes for one motion update before compression`);

  const selection = { selection: ['0:0:1'] };
  await publish(4, selection);
  assert.deepEqual((await stream.next()).liveView.delta, { base: 3, changes: selection });
  assert.deepEqual((await watch(2, true)).liveView.delta.changes, { ...next, ...selection });
  await publish(5, { observationDelta: { frames: [['root', [null]]] } }, 400);
  await publish(5, { ...next, options }, 400);
  const latest = { observationDelta: { frames: [['root', [{ name: 'slide', time: 2 }]]] } };
  await publish(5, latest);
  assert.deepEqual((await stream.next()).liveView.delta, { base: 4, changes: latest });
  const scene5 = patchLiveScene(scene3, latest);
  assert.deepEqual((await watch(3, true)).liveView.delta.changes, { ...latest, ...selection });
  assert.deepEqual((await watch(2, true)).liveView.delta.changes, { options: scene5.options, ...selection });
  const changedDevice = { options: { ...scene5.options, device: 'tablet' } };
  await publish(6, changedDevice);
  assert.deepEqual((await stream.next()).liveView.delta, { base: 5, changes: changedDevice });
  assert.deepEqual((await watch(5, true)).liveView.delta.changes, changedDevice);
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
  while (!buffer.includes('\n')) {
    const { done, value } = await reader.read();
    assert.equal(done, false);
    buffer = (buffer + value).trimStart();
  }
  assert.deepEqual(JSON.parse(buffer.slice(0, buffer.indexOf('\n'))).liveView.scene, f.scene);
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
    requireTeamView() {}, auth: async () => { authCalls++; return actor; },
    encodedLiveWatchFrame: entry => {
      const { version } = entry.live;
      return { version, sceneVersion: version, json: JSON.stringify({ version, sceneVersion: version }) };
    },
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

import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer as createHttpServer, request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { setTimeout as delay } from 'node:timers/promises';
import { crc32, deflateSync, gunzipSync, gzipSync } from 'node:zlib';
import { createServer } from '../server.mjs';
import { createYouTrackBridge } from '../lib/fairy-youtrack.mjs';
import { enqueueCanvasInteraction } from '../widgets/studio/fairy-presence.mjs';
import { matchesYouTrackSubject } from '../widgets/studio/fairy-youtrack-session.mjs';

const origin = 'https://atolye.example.test';
const first = '11111111-1111-4111-8111-111111111111';
const second = '22222222-2222-4222-8222-222222222222';
const unrelated = '33333333-3333-4333-8333-333333333333';
const workspaces = { ALARGA: first, LIMAN: second };
const person = { id: 'user-1', name: 'YouTrack member' };

function send(server, path, { body, rawBody, method, headers = {}, binary = false } = {}) {
  return new Promise((resolve, reject) => {
    const data = rawBody ?? (body === undefined ? undefined : JSON.stringify(body));
    const req = request({
      host: '127.0.0.1', port: server.address().port, path,
      method: method ?? (data === undefined ? 'GET' : 'POST'),
      headers: { Host: new URL(origin).host, ...(data && { 'Content-Type': 'application/json' }), ...headers }
    }, async (res) => {
      try {
        const chunks = [];
        for await (const chunk of res) chunks.push(chunk);
        const bytes = Buffer.concat(chunks);
        const payload = res.headers['content-encoding'] === 'gzip' ? gunzipSync(bytes) : bytes;
        resolve({ status: res.statusCode, headers: res.headers, body: binary ? payload : JSON.parse(payload) });
      } catch (error) { reject(error); }
    });
    req.on('error', reject);
    req.end(data);
  });
}

async function hostedFixture(t, storeOverrides = {}) {
  const secret = randomBytes(32).toString('base64url');
  const list = [first, second, unrelated].map((id) => ({ id, name: id, revision: 1 }));
  const store = { list: () => list, workspace: (id) => list.find((item) => item.id === id), file: (_id, path) => ({ path }),
    close() {}, ...storeOverrides };
  const server = createServer({ store, youTrack: { origin, secret, workspaces } });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  return { server, service: { Authorization: 'Bearer ' + secret } };
}

async function openHostedSession({ server, service }, { projectId = 'ALARGA', ...actor }, Cookie) {
  const launch = await send(server, '/api/youtrack/launch', { body: { projectId, ...actor }, headers: service });
  assert.equal(launch.status, 201);
  const ticket = new URL(launch.body.url).hash.slice(1);
  const exchange = await send(server, '/api/youtrack/session', { body: { ticket }, headers: { Origin: origin, ...(Cookie && { Cookie }) } });
  assert.equal(exchange.status, 200);
  return exchange.headers['set-cookie'][0].split(';')[0];
}

function openInteractionStream(server, path, Cookie) {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port: server.address().port, path,
      headers: { Host: new URL(origin).host, Cookie } }, res => {
      const lines = [], waiters = [];
      let buffer = '', ended = false;
      const finish = () => {
        ended = true;
        for (const waiter of waiters.splice(0)) waiter.reject(new Error('Interaction stream ended'));
      };
      res.setEncoding('utf8');
      res.on('data', chunk => {
        buffer += chunk;
        let newline;
        while ((newline = buffer.indexOf('\n')) !== -1) {
          const line = buffer.slice(0, newline);
          buffer = buffer.slice(newline + 1);
          const waiter = waiters.shift();
          if (waiter) waiter.resolve(line);
          else lines.push(line);
        }
      });
      res.on('end', finish);
      res.on('close', finish);
      res.on('error', finish);
      resolve({ status: res.statusCode, headers: res.headers, lines,
        nextLine() {
          if (lines.length) return Promise.resolve(lines.shift());
          if (ended) return Promise.reject(new Error('Interaction stream ended'));
          return new Promise((resolve, reject) => {
            const timeout = setTimeout(() => reject(new Error('Interaction stream did not deliver a line')), 2000);
            waiters.push({ resolve: line => { clearTimeout(timeout); resolve(line); },
              reject: error => { clearTimeout(timeout); reject(error); } });
          });
        },
        closed: new Promise(resolve => res.once('close', resolve)),
        close() { res.destroy(); req.destroy(); },
      });
    });
    req.on('error', reject);
    req.end();
  });
}

async function componentPreloadFixture(t, revisions) {
  const directory = await mkdtemp(join(tmpdir(), 'atolye-component-preload-'));
  t.after(() => rm(directory, { recursive: true }));
  const snapshots = await Promise.all(revisions.map(async entries => new Map(await Promise.all(entries.map(async ([path, text]) => {
    const hash = createHash('sha256').update(text).digest('hex');
    await writeFile(join(directory, hash), text);
    return [path, { path, hash, size: Buffer.byteLength(text) }];
  })))));
  const broken = new Set();
  let catalogReads = 0;
  const fixture = await hostedFixture(t, {
    workspace: id => ({ id, revision: revisions.length, name: 'Fixture' }),
    snapshot: (id, revision) => {
      catalogReads++;
      return { id, revision, name: 'Fixture', files: [...snapshots[revision - 1].values()] };
    },
    file: (_id, path, revision = revisions.length) => ({ ...snapshots[revision - 1].get(path), revision }),
    blobPath: hash => {
      if (broken.has(hash)) throw new Error('Blob temporarily unavailable');
      return join(directory, hash);
    },
  });
  const cookie = await openHostedSession(fixture, { ...person, role: 'viewer' });
  const base = '/api/workspaces/' + first + '/';
  const query = (action, params, headers = { Cookie: cookie }) => send(fixture.server, base + action + '?' + new URLSearchParams(params), { headers });
  return { broken, catalogReads: () => catalogReads, query, cookie };
}

const fixtureComponent = (size, children = '') => `<component size="${size}"><displayList>${children}</displayList></component>`;
const fixtureComponentRef = src => `<component src="${src}"/>`;
const fixtureRegistry = entries => '<packageDescription id="pkg00001"><resources>' +
  entries.map(([id, name]) => `<component id="${id}" name="${name}" path="/"/>`).join('') + '</resources></packageDescription>';

function assertSessionRequired(response) {
  assert.equal(response.status, 401);
  assert.equal(response.body.error, 'youtrack_session_required');
  assert.equal(response.headers['www-authenticate'], 'AtolyeSession realm="Atolye"');
}

test('Studio modules negotiate gzip, keep HEAD metadata and revalidate warm requests', async t => {
  const server = createServer({ store: { close() {} } });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const asset = 'http://127.0.0.1:' + server.address().port + '/widgets/studio/fairy-preview.mjs';
  const compressed = await fetch(asset, { headers: { 'Accept-Encoding': 'gzip' } });
  const identity = await fetch(asset, { headers: { 'Accept-Encoding': 'gzip;q=0, *;q=1' } });
  assert.equal(compressed.headers.get('content-encoding'), 'gzip');
  assert.equal(identity.headers.get('content-encoding'), null);
  assert.equal(compressed.headers.get('vary'), 'Accept-Encoding');
  assert.equal(identity.headers.get('vary'), 'Accept-Encoding');
  assert.equal(compressed.headers.get('content-type'), 'text/javascript; charset=utf-8');
  assert.equal(await compressed.text(), await identity.text());
  assert.ok(Number(compressed.headers.get('content-length')) < Number(identity.headers.get('content-length')));
  const tag = compressed.headers.get('etag');
  assert.ok(tag.startsWith('W/"'));
  const head = await fetch(asset, { method: 'HEAD', headers: { 'Accept-Encoding': 'gzip' } });
  assert.equal(head.headers.get('content-length'), compressed.headers.get('content-length'));
  assert.equal(head.headers.get('content-encoding'), 'gzip');
  assert.equal(await head.text(), '');
  const unchanged = await fetch(asset, { headers: { 'If-None-Match': '"other", ' + tag.slice(2), 'Accept-Encoding': 'gzip' } });
  assert.equal(unchanged.status, 304);
  assert.equal(unchanged.headers.get('etag'), tag);
  assert.equal(unchanged.headers.get('vary'), 'Accept-Encoding');
  assert.equal(await unchanged.text(), '');
});

test('hosted font transfers preserve bytes and authorize both distinct cache variants', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'atolye-font-gzip-'));
  t.after(() => rm(directory, { recursive: true }));
  const font = Buffer.from('exact font data\0'.repeat(4096));
  const tiny = Buffer.alloc(4095);
  const huge = Buffer.alloc(2 * 1024 * 1024 + 1);
  const fixtures = new Map();
  for (const [name, contents] of [
    ['Demo.ttf', font], ['Demo.otf', font], ['Demo.ttc', font], ['Demo.woff2', font],
    ['notes.txt', font], ['engine.wasm', font], ['tiny.ttf', tiny], ['huge.otf', huge],
  ]) {
    const hash = createHash('sha256').update(contents).digest('hex');
    await writeFile(join(directory, hash), contents);
    const path = 'assets/Probe/' + name;
    fixtures.set(path, { path, hash, size: contents.length, revision: 1 });
  }
  const fixture = await hostedFixture(t, {
    file: (_id, path) => fixtures.get(path),
    blobPath: hash => join(directory, hash),
  });
  const cookie = await openHostedSession(fixture, { ...person, role: 'viewer' });
  const endpoint = name => '/api/workspaces/' + first + '/file?' + new URLSearchParams({ path: 'assets/Probe/' + name, rev: 1 });
  const get = (name, headers = {}) => send(fixture.server, endpoint(name), {
    headers: { Cookie: cookie, ...headers }, binary: true,
  });
  for (const [extension, mime] of [['ttf', 'font/ttf'], ['otf', 'font/otf'], ['ttc', 'font/collection']]) {
    const name = 'Demo.' + extension;
    const compressed = await get(name, { 'Accept-Encoding': 'gzip' });
    const identity = await get(name, { 'Accept-Encoding': 'gzip;q=0, *;q=1' });
    const zipTag = compressed.headers.etag, plainTag = identity.headers.etag;
    const hash = fixtures.get('assets/Probe/' + name).hash;
    assert.equal(compressed.status, 200);
    assert.equal(compressed.headers['content-type'], mime);
    assert.equal(compressed.headers['content-encoding'], 'gzip');
    assert.equal(compressed.headers['content-security-policy'], "sandbox; default-src 'none'");
    assert.equal(identity.headers['content-encoding'], undefined);
    assert.equal(identity.headers['content-length'], String(font.length));
    assert.ok(Number(compressed.headers['content-length']) < font.length);
    assert.equal(zipTag, 'W/"' + hash + '-gzip"');
    assert.equal(plainTag, '"' + hash + '"');
    assert.deepEqual(compressed.body, font);
    assert.deepEqual(identity.body, font);
    for (const response of [compressed, identity]) {
      assert.equal(response.headers.vary, 'Accept-Encoding');
      assert.equal(response.headers['cache-control'], 'private, no-cache');
    }
    for (const [encoding, etag, other] of [['gzip', zipTag, plainTag], ['identity', plainTag, zipTag]]) {
      const stale = await get(name, { 'Accept-Encoding': encoding, 'If-None-Match': other });
      assert.equal(stale.status, 200);
      assert.deepEqual(stale.body, font);
      const warm = await get(name, { 'Accept-Encoding': encoding, 'If-None-Match': '"unrelated", ' + etag });
      assert.equal(warm.status, 304);
      assert.equal(warm.headers.etag, etag);
      assert.equal(warm.headers.vary, 'Accept-Encoding');
      assert.equal(warm.headers['cache-control'], 'private, no-cache');
      assert.equal(warm.body.length, 0);
    }
    assertSessionRequired(await send(fixture.server, endpoint(name), {
      headers: { 'Accept-Encoding': 'gzip', 'If-None-Match': zipTag },
    }));
  }
  for (const [name, contents] of [['Demo.woff2', font], ['notes.txt', font], ['engine.wasm', font], ['tiny.ttf', tiny], ['huge.otf', huge]]) {
    const response = await get(name, { 'Accept-Encoding': 'gzip' });
    assert.equal(response.status, 200);
    assert.equal(response.headers['content-encoding'], undefined);
    assert.equal(response.headers.vary, undefined);
    assert.deepEqual(response.body, contents);
  }
});

test('a cached hosted catalog is revision-specific and remains behind authorization and language negotiation', async t => {
  const isolated = await mkdtemp(join(tmpdir(), 'atolye-catalog-'));
  t.after(() => rm(isolated, { recursive: true }));
  const entries = [
    ['Fixture.fairy', '<projectDescription id="fixture" type="Unity"/>'],
    ['assets/Probe/package.xml', '<packageDescription id="pkg00001"><resources><component id="root1" name="Main.xml" path="/"/></resources></packageDescription>'],
    ['assets/Probe/Main.xml', '<component size="240,80"/>'],
  ];
  const entries2 = [...entries.slice(0, 2), [entries[2][0], '<component size="300,100"/>']];
  let reads = 0, head = 1;
  const storeFiles = new Map();
  for (const [index, fixtures] of [entries, entries2].entries()) {
    storeFiles.set(index + 1, await Promise.all(fixtures.map(async ([path, text], i) => {
      const hash = join(isolated, index + '-' + i);
      await writeFile(hash, text);
      return { path, hash, size: Buffer.byteLength(text) };
    })));
  }
  const fixture = await hostedFixture(t, {
    workspace: id => ({ id, name: 'Fixture', revision: head }),
    snapshot: (id, revision) => {
      reads++;
      return { id, name: 'Fixture', revision, files: storeFiles.get(revision) };
    },
    blobPath: hash => hash,
  });
  const { server } = fixture;
  const headers = { Cookie: await openHostedSession(fixture, { ...person, role: 'viewer' }) };
  const route = '/api/workspaces/' + first + '/catalog';
  const workspacesRoute = '/api/workspaces?workspace=' + first;
  const { body: { youTrack } } = await send(server, workspacesRoute, { headers });
  const en = await send(server, route, { headers: { ...headers, 'Accept-Language': 'en', 'Accept-Encoding': 'gzip' } });
  assert.equal(en.status, 200);
  assert.equal(en.body.revision, 1);
  assert.equal(en.headers['content-language'], 'en');
  assert.equal(en.headers['content-encoding'], 'gzip');
  assert.equal(en.headers.vary, 'Accept-Language, Accept-Encoding');
  assert.equal(en.headers['x-atolye-subject'], youTrack.subject);
  const tr = await send(server, route, { headers: { ...headers, 'Accept-Language': 'tr' } });
  assert.equal(tr.status, 200);
  assert.equal(tr.headers['content-language'], 'tr');
  assert.equal(tr.headers['content-encoding'], undefined);
  const other = { Cookie: await openHostedSession(fixture, { id: 'user-2', name: 'Other member', role: 'viewer' }) };
  const otherSession = await send(server, workspacesRoute, { headers: other });
  const sharedCatalog = await send(server, route, { headers: { ...other, 'Accept-Language': 'en', 'Accept-Encoding': 'gzip' } });
  assert.equal(sharedCatalog.headers['x-atolye-subject'], otherSession.body.youTrack.subject);
  assert.notEqual(sharedCatalog.headers['x-atolye-subject'], en.headers['x-atolye-subject']);
  assert.equal((await send(server, route, { headers: { ...other, 'X-Atolye-Subject': youTrack.subject } })).status, 403);
  assert.equal(reads, 1);
  assertSessionRequired(await send(server, route));
  head = 2;
  assert.equal((await send(server, route, { headers })).body.revision, 2);
  assert.equal((await send(server, route + '?rev=1', { headers })).body.revision, 1);
  assert.equal(reads, 2);
});

test('the hosted catalog takes PNG sizes from each stored revision and retries a repaired blob', async t => {
  const scratch = await mkdtemp(join(tmpdir(), 'atolye-pixel-size-'));
  t.after(() => rm(scratch, { recursive: true }));
  function bitmap(width, height) {
    const header = Buffer.alloc(13);
    header.writeUInt32BE(width);
    header.writeUInt32BE(height, 4);
    header[8] = 8;
    const chunk = (name, data) => {
      const output = Buffer.alloc(data.length + 12);
      output.writeUInt32BE(data.length);
      output.write(name, 4);
      data.copy(output, 8);
      output.writeUInt32BE(crc32(output.subarray(4, -4)), output.length - 4);
      return output;
    };
    return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header),
      chunk('IDAT', deflateSync(Buffer.alloc((width + 1) * height))), chunk('IEND', Buffer.alloc(0))]);
  }
  const file = async (path, name, bytes, present = true) => {
    const hash = join(scratch, name);
    if (present) await writeFile(hash, bytes);
    return { path, hash, size: Buffer.byteLength(bytes) };
  };
  const configuration = [
    await file('Fixture.fairy', 'project', '<projectDescription id="fixture" type="Unity"/>'),
    await file('assets/Probe/package.xml', 'registry',
      '<packageDescription id="pkg00001"><resources><image id="picture" name="Icon.png" path="/" width="99" height="88"/></resources></packageDescription>'),
  ];
  const asset = 'assets/Probe/Icon.png';
  const original = await file(asset, 'original-image', bitmap(3, 5));
  const replacementBytes = bitmap(7, 4);
  const replacement = await file(asset, 'replacement-image', replacementBytes, false);
  let head = 1;
  const fixture = await hostedFixture(t, {
    workspace: id => ({ id, name: 'Fixture', revision: head }),
    snapshot: (id, revision) => ({
      id, name: 'Fixture', revision, files: [...configuration, revision === 1 ? original : replacement],
    }),
    blobPath: hash => hash,
  });
  const headers = { Cookie: await openHostedSession(fixture, { ...person, role: 'viewer' }) };
  const route = '/api/workspaces/' + first + '/catalog';
  const resource = async (path, url = route) => {
    const result = await send(fixture.server, url, { headers });
    assert.equal(result.status, 200);
    return result.body.resources.find(item => item.path === path);
  };
  assert.deepEqual((await resource(asset)).pixelSize, [3, 5]);
  head = 2;
  assert.equal((await resource(asset)).pixelSize, undefined);
  await writeFile(replacement.hash, replacementBytes);
  assert.deepEqual((await resource(asset)).pixelSize, [7, 4]);
  assert.deepEqual((await resource(asset, route + '?rev=1')).pixelSize, [3, 5]);
  assertSessionRequired(await send(fixture.server, route + '?rev=1'));
});

test('a hosted preload returns only allowed direct matches for the selected revision and source branch', async t => {
  const trunk = 'assets/Probe/', branch = 'assets_test/Probe/';
  const entry = trunk + 'Entry.xml', branchEntry = branch + 'Entry.xml';
  const template = fixtureComponent('120,80', ['kid', 'kid', 'other'].map(fixtureComponentRef).join(''));
  const nested = fixtureComponent('30,30', fixtureComponentRef('grand') + '<text text="' + 'long '.repeat(900) + '"/>');
  const firstRevision = [
    ['Fixture.fairy', '<projectDescription id="fixture" type="Unity"/>'],
    [trunk + 'package.xml', fixtureRegistry([['entry','Entry.xml'], ['kid','Child.xml'], ['other','Sibling.xml'], ['grand','Grand.xml'], ['stranger','Unused.xml']])],
    [entry, template],
    [trunk + 'Child.xml', nested],
    [trunk + 'Sibling.xml', fixtureComponent('20,30')],
    [trunk + 'Grand.xml', fixtureComponent('2,3')],
    [trunk + 'Unused.xml', fixtureComponent('5,7')],
    [branch + 'package_branch.xml', fixtureRegistry([['entry','Entry.xml'], ['kid','Child.xml']])],
    [branchEntry, template],
    [branch + 'Child.xml', fixtureComponent('39,50')],
    ['.objs/metas/pkg00001/entry.info', '{"objectStatus":{"preferred":true}}'],
  ];
  const secondRevision = firstRevision.map(([path, text]) => [path, path === trunk + 'Child.xml' ? fixtureComponent('34,35') : text]);
  const { broken, catalogReads, query, cookie } = await componentPreloadFixture(t, [firstRevision, secondRevision]);
  const plain = await query('component', { path: entry, rev: 1 });
  const batch = (path, rev, headers) => query('component', { path, rev, dependencies: 'direct' }, headers);
  assert.deepEqual((await batch(entry, 1)).body, { ...plain.body, dependencies: [] });
  assert.equal(catalogReads(), 0);
  await query('catalog', { rev: 1 });
  const withDependencies = await batch(entry, 1, { Cookie: cookie, 'Accept-Encoding': 'gzip' });
  const { dependencies, ...root } = withDependencies.body;
  assert.equal(withDependencies.headers['content-encoding'], 'gzip');
  assert.equal(withDependencies.headers.vary, 'Accept-Encoding');
  assert.equal(withDependencies.headers['cache-control'], 'no-store');
  assert.equal(withDependencies.headers.etag, undefined);
  assert.equal(plain.headers.etag, '"' + plain.body.hash + '"');
  assert.deepEqual(root, plain.body);
  assert.deepEqual(dependencies.map(x => x.path), [trunk + 'Child.xml', trunk + 'Sibling.xml']);
  assert.deepEqual(dependencies[0], (await query('component', { path: trunk + 'Child.xml', rev: 1 })).body);
  assert.deepEqual((await batch(branchEntry, 1)).body.dependencies.map(dep => [dep.path, dep.root.attrs.size]), [
    [branch + 'Child.xml', '39,50'], [trunk + 'Sibling.xml', '20,30'],
  ]);
  broken.add(dependencies[0].hash);
  assert.deepEqual((await batch(entry, 1)).body.dependencies.map(x => x.path), [trunk + 'Sibling.xml']);
  assert.equal(catalogReads(), 1);
  assert.deepEqual((await batch(entry, 2)).body.dependencies, []);
  await query('catalog', { rev: 2 });
  assert.equal((await batch(entry, 2)).body.dependencies[0].root.attrs.size, '34,35');
  assert.equal(catalogReads(), 2);
  assertSessionRequired(await batch(entry, 1, {}));
});

test('component preload bounds direct reads and skips overlarge optional XML', async t => {
  const trunk = 'assets/Probe/';
  const children = Array.from({ length: 51 }, (_, index) => ['part' + index, 'Part' + index + '.xml']);
  const resources = [['entry', 'Entry.xml'], ['oversize', 'Oversize.xml'], ...children];
  const files = [
    ['Fixture.fairy', '<projectDescription id="fixture" type="Unity"/>'],
    [trunk + 'package.xml', fixtureRegistry(resources)],
    [trunk + 'Entry.xml', fixtureComponent('120,80', ['oversize', ...children.map(x => x[0])].map(fixtureComponentRef).join(''))],
    [trunk + 'Oversize.xml', fixtureComponent('1,1', '<text text="' + 'x'.repeat(512 * 1024) + '"/>')],
    ...children.map(([, name]) => [trunk + name, fixtureComponent('4,6')]),
  ];
  const { query } = await componentPreloadFixture(t, [files]);
  await query('catalog', { rev: 1 });
  const preload = await query('component', { path: trunk + 'Entry.xml', rev: 1, dependencies: 'direct' });
  assert.equal(preload.status, 200);
  assert.deepEqual(preload.body.dependencies.map(x => x.path), children.slice(0, 47).map(([, name]) => trunk + name));
});

test('YouTrack login and write access are scoped to the verified workspace', async (t) => {
  const { server, service } = await hostedFixture(t);
  const launch = (projectId, role, headers = {}) => send(server, '/api/youtrack/launch', {
    body: { ...person, projectId, role }, headers
  });
  assert.equal((await launch('ALARGA', 'editor')).status, 403);
  assert.equal((await launch('MISSING', 'editor', service)).status, 404);

  const viewerLaunch = await launch('ALARGA', 'viewer', service);
  assert.equal(viewerLaunch.status, 201);
  const viewerTicket = new URL(viewerLaunch.body.url).hash.slice(1);
  const exchange = (ticket, source = origin, Cookie) => send(server, '/api/youtrack/session', {
    body: { ticket }, headers: { Origin: source, ...(Cookie && { Cookie }) }
  });
  assert.equal((await exchange(viewerTicket, 'https://elsewhere.example.test')).status, 403);
  const viewer = await exchange(viewerTicket);
  assert.equal(viewer.status, 200);
  assert.equal(viewer.body.workspaceId, first);
  assert.match(viewer.headers['set-cookie'][0], /; Path=\/; Secure; HttpOnly; SameSite=Strict;/);
  const cookie = viewer.headers['set-cookie'][0].split(';')[0];
  assert.equal((await exchange(viewerTicket)).status, 403);

  const spoof = { Cookie: cookie, 'X-Atolye-Role': 'editor', 'X-Atolye-User': 'Different user' };
  const listing = await send(server, '/api/workspaces?workspace=' + first, { headers: spoof });
  assert.deepEqual(listing.body.workspaces.map(({ id, role }) => [id, role]), [[first, 'viewer']]);
  assert.equal(listing.body.youTrack.role, 'viewer');
  assert.equal((await send(server, '/api/workspaces/' + first + '/edits', { body: {}, headers: spoof })).status, 403);
  assertSessionRequired(await send(server, '/api/workspaces?workspace=' + second, { headers: spoof }));
  assert.equal((await send(server, '/api/workspaces?workspace=' + unrelated, { headers: spoof })).status, 403);

  const editorLaunch = await launch('LIMAN', 'editor', service);
  assert.equal(editorLaunch.status, 201);
  const editor = await exchange(new URL(editorLaunch.body.url).hash.slice(1), origin, cookie);
  assert.equal(editor.body.workspaceId, second);
  const both = { Cookie: cookie + '; ' + editor.headers['set-cookie'][0].split(';')[0] };
  const scoped = await send(server, '/api/workspaces?workspace=' + second, { headers: both });
  assert.deepEqual(scoped.body.workspaces.map(({ id, role }) => [id, role]), [[first, 'viewer'], [second, 'editor']]);
  assert.equal(scoped.body.youTrack.role, 'editor');
  assert.equal(scoped.body.youTrack.subject, listing.body.youTrack.subject);
  assert.equal((await send(server, '/api/workspaces/import-source', { body: {}, headers: both })).status, 403);

  const teammate = await send(server, '/api/youtrack/launch', {
    body: { projectId: 'ALARGA', id: 'user-2', name: 'Teammate', role: 'editor' }, headers: service
  });
  const teammateSession = await exchange(new URL(teammate.body.url).hash.slice(1));
  const presencePath = '/api/workspaces/' + first + '/presence?path=assets%2FExample%2FPage.xml';
  const presence = (Cookie, extra, headers) => send(server, presencePath, {
    body: { session: randomUUID(), sequence: 1, area: 'inspector', point: [.3, .4], ...extra }, headers: { Cookie, ...headers }
  });
  const firstTab = (await presence(cookie)).body.participants.find(({ self }) => self);
  const secondTab = (await presence(cookie)).body.participants.find(({ self }) => self);
  const teammates = await presence(teammateSession.headers['set-cookie'][0].split(';')[0]);
  assert.equal(firstTab.id, secondTab.id);
  assert.notEqual(firstTab.liveId, secondTab.liveId);
  assert.deepEqual(teammates.body.peers.map(({ name }) => name), [person.name]);

  const teammateCookie = teammateSession.headers['set-cookie'][0].split(';')[0];
  const positions = [['root', [['0:0:0', [5, -2]]]]];
  const layouts = [['root', [['0:0:0', [-533.932, 167, 1947.24, 57]], ['0', [0, 0, 650, 459]]]]];
  const safeLayouts = [['root', [['0:0:0', [62, 25, 14, 61]]]]];
  const loaderSizes = [['root', [['0:0:2', [130, 81]]]]];
  const fontSizes = [['root', [['0:0:1', 29]]], ['root/0:0:4', [['0:0:0', 2147483647]]]];
  const scroll = [['root/0:0:0', [-23.5, 84.25]], ['root:component', [12, -7]]];
  const textKey = JSON.stringify(['root', 'assets/Example/Page.xml', 'text', 'caption']);
  const textAlpha = [[textKey, true]];
  const buttonProperties = [['root/0:0:0', { checked: true, pages: [['text', '1', true], ['icon', '0', false]] }]];
  const scene = { root: { tag: 'component', key: '0', attrs: {}, children: [{ tag: 'displayList', key: '0:0', attrs: {},
    children: [
      { tag: 'graph', key: '0:0:0', attrs: { id: 'badge' }, children: [] },
      { tag: 'text', key: '0:0:1', attrs: { id: 'caption', text: 'FairyGUI caption\n'.repeat(300) }, children: [] },
    ] }] }, editing: true, selection: [], options: { colorSpace: 'linear', observation: { scroll, positions, layouts, safeLayouts, loaderSizes, fontSizes, textAlpha, buttonProperties } } };
  const publication = { session: randomUUID(), sequence: 1, point: null, live: { version: 1, dirty: false, scene, gesture: null } };
  const publishCompressed = (Cookie, rawBody) => send(server, presencePath, { rawBody, headers: { Cookie, 'Content-Encoding': 'gzip' } });
  const compressed = gzipSync(JSON.stringify(publication));
  assert.equal((await publishCompressed(cookie, compressed)).status, 415);
  assert.equal((await publishCompressed(teammateCookie, Buffer.from('invalid gzip'))).status, 400);
  const overLimit = gzipSync(JSON.stringify({ padding: 'x'.repeat(1024 * 1024) }));
  assert.equal((await publishCompressed(teammateCookie, overLimit)).status, 413);
  const published = await publishCompressed(teammateCookie, compressed);
  assert.equal(published.status, 200);
  assert.equal(published.body.presenceGzip, true);
  const publisher = published.body.participants.find(({ self }) => self);
  const watch = { id: publisher.liveId, version: 0 };
  const identity = await presence(cookie, { watch }, { 'Accept-Encoding': 'gzip;q=0' });
  const followed = await presence(cookie, { watch }, { 'Accept-Encoding': 'gzip' });
  assert.equal(identity.headers['content-encoding'], undefined);
  assert.equal(followed.headers['content-encoding'], 'gzip');
  assert.equal(followed.headers.vary, 'Accept-Encoding');
  assert.equal(followed.headers['cache-control'], 'no-store');
  assert.ok(Number(followed.headers['content-length']) < Number(identity.headers['content-length']));
  assert.deepEqual(followed.body.liveView.scene, identity.body.liveView.scene);
  assert.equal(followed.body.participants.find(({ self }) => self).canvasId, publisher.liveId);
  const currentView = await presence(cookie, { watch: { ...watch, version: 1 } }, { 'Accept-Encoding': 'gzip' });
  assert.equal(currentView.headers['content-encoding'], undefined);
  assert.equal(currentView.body.liveView, undefined);
  assert.equal(followed.body.liveView.scene.options.colorSpace, 'linear');
  assert.deepEqual(followed.body.liveView.scene.options.observation.scroll, scroll);
  assert.deepEqual(followed.body.liveView.scene.options.observation.positions, positions);
  assert.deepEqual(followed.body.liveView.scene.options.observation.layouts, layouts);
  assert.deepEqual(followed.body.liveView.scene.options.observation.safeLayouts, safeLayouts);
  assert.deepEqual(followed.body.liveView.scene.options.observation.loaderSizes, loaderSizes);
  assert.deepEqual(followed.body.liveView.scene.options.observation.fontSizes, fontSizes);
  assert.deepEqual(followed.body.liveView.scene.options.observation.textAlpha, textAlpha);
  assert.deepEqual(followed.body.liveView.scene.options.observation.buttonProperties, buttonProperties);
  const invalidButton = { ...scene, options: { observation: { buttonProperties: [['root/0:0:0', {
    checked: true, pages: [['text', '1', 'Selected title']],
  }]] } } };
  assert.equal((await presence(teammateCookie, { live: { version: 1, dirty: false, scene: invalidButton, gesture: null } })).status, 400);
  const invalidColorSpace = { ...scene, options: { colorSpace: 'hdr' } };
  assert.equal((await presence(teammateCookie, { live: { version: 1, dirty: false, scene: invalidColorSpace, gesture: null } })).status, 400);
  for (const invalidMode of [false, 'typed text', { signature: 'typed text' }]) {
    const invalidTextAlpha = { ...scene, options: { observation: { textAlpha: [[textKey, invalidMode]] } } };
    assert.equal((await presence(teammateCookie, { live: { version: 1, dirty: false, scene: invalidTextAlpha, gesture: null } })).status, 400);
  }
  for (const [scope, key, fontSize] of [['invalid scope', '0:0:1', 29], ['root', '0/1', 29],
    ['root', '0:0:1', 0], ['root', '0:0:1', 24.5], ['root', '0:0:1', 2147483648]]) {
    const invalidFontSize = { ...scene, options: { observation: { fontSizes: [[scope, [[key, fontSize]]]] } } };
    assert.equal((await presence(teammateCookie, { live: { version: 1, dirty: false, scene: invalidFontSize, gesture: null } })).status, 400);
  }
  const invalidScene = { ...scene, options: { observation: { positions: [['root', [['0:0:0', [1e8, 0]]]]] } } };
  assert.equal((await presence(teammateCookie, { live: { version: 1, dirty: false, scene: invalidScene, gesture: null } })).status, 400);
  for (const key of ['layouts', 'safeLayouts']) {
    const invalidLayout = { ...scene, options: { observation: { [key]: [['root', [['0:0:0', [0, 0, -1, 1]]]]] } } };
    assert.equal((await presence(teammateCookie, { live: { version: 1, dirty: false, scene: invalidLayout, gesture: null } })).status, 400);
  }
  const invalidSize = { ...scene, options: { observation: { loaderSizes: [['root', [['0:0:2', [-1, 81]]]]] } } };
  assert.equal((await presence(teammateCookie, { live: { version: 1, dirty: false, scene: invalidSize, gesture: null } })).status, 400);
  const invalidScroll = { ...scene, options: { observation: { scroll: [['root:component', ['not-a-number', 0]]] } } };
  const live = { version: 1, dirty: false, scene: invalidScroll, gesture: null };
  assert.equal((await presence(teammateCookie, { live })).status, 400);
  const rawBody = JSON.stringify({ session: randomUUID(), sequence: 1, point: null, live }).replace('"not-a-number"', '-1e309');
  assert.equal((await send(server, presencePath, { rawBody, headers: { Cookie: teammateCookie } })).status, 400);
});

test('hosted workspace requests distinguish expiration and omitted cookies from permission denials', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-04T10:00:00Z') });
  const host = await hostedFixture(t);
  const listing = '/api/workspaces?workspace=' + first;
  const initial = await send(host.server, '/api/workspaces', { headers: { 'Accept-Language': 'en' } });
  assertSessionRequired(initial);
  assert.equal(initial.body.message, 'A YouTrack session is required. Reopen Atölye from the YouTrack project tab.');
  assert.equal(initial.headers['content-language'], 'en');
  const tr = await send(host.server, listing, { headers: { 'Accept-Language': 'tr' } });
  assertSessionRequired(tr);
  assert.equal(tr.body.message, 'YouTrack oturumu gerekli. Atölye’yi YouTrack proje sekmesinden yeniden açın.');
  assert.equal(tr.headers['content-language'], 'tr');

  const Cookie = await openHostedSession(host, { ...person, role: 'viewer' });
  const session = randomUUID();
  const poll = (sequence, headers = { Cookie }) => send(host.server,
    '/api/workspaces/' + first + '/presence?path=assets%2FExample%2FPage.xml',
    { body: { session, sequence, point: null }, headers });
  const active = await send(host.server, listing, { headers: { Cookie } });
  assert.equal(active.status, 200);
  assert.match(active.body.youTrack.subject, /^[a-f0-9]{24}$/);
  assert.equal((await poll(1)).status, 200);
  t.mock.timers.tick(4 * 60 * 60_000 - 1);
  assert.equal((await poll(2)).status, 200);
  t.mock.timers.tick(1);
  assertSessionRequired(await poll(3));
  assertSessionRequired(await poll(4, { 'X-Atolye-Subject': active.body.youTrack.subject }));
  assertSessionRequired(await send(host.server, listing, { headers: { Cookie } }));
  assert.equal((await send(host.server, '/api/workspaces/import-source', { body: {} })).status, 403);
});

test('hosted subject remains stable across role and workspace relaunches and protects against an account switch', async (t) => {
  const reads = [];
  const writes = [];
  const path = 'assets/Example/Page.xml';
  const host = await hostedFixture(t, {
    history(id) { reads.push(id); return []; },
    file(id, filename) { reads.push(id); return { path: filename }; },
    commit(id, input, author) { writes.push({ id, mutationId: input.mutationId, author }); return { revision: 2 }; },
  });
  const list = (Cookie, headers = {}, workspace = first) => send(host.server, '/api/workspaces?workspace=' + workspace,
    { headers: { Cookie, ...headers } });
  const firstCookie = await openHostedSession(host, { ...person, role: 'editor' });
  const initial = await list(firstCookie);
  assert.equal(initial.status, 200);
  const { subject } = initial.body.youTrack;
  assert.match(subject, /^[a-f0-9]{24}$/);
  const expected = { 'X-Atolye-Subject': subject };

  const nextCookie = await openHostedSession(host, { ...person, name: 'Renamed', role: 'viewer' }, firstCookie);
  const renewed = await list(nextCookie, expected);
  assert.equal(renewed.status, 200);
  assert.deepEqual(renewed.body.youTrack, { role: 'viewer', subject });
  const secondCookie = await openHostedSession(host, { ...person, projectId: 'LIMAN', role: 'editor' }, nextCookie);
  const across = await list(nextCookie + '; ' + secondCookie, expected, second);
  assert.equal(across.status, 200);
  assert.deepEqual(across.body.youTrack, { role: 'editor', subject });
  assert.deepEqual(across.body.workspaces.map(({ id }) => id), [first, second]);
  const otherWorkspace = await openHostedSession(host,
    { ...person, id: 'different-account', projectId: 'LIMAN', role: 'editor' });
  const mixed = await list(nextCookie + '; ' + otherWorkspace, expected);
  assert.equal(mixed.status, 200);
  assert.deepEqual(mixed.body.workspaces.map(({ id }) => id), [first]);

  const edit = {
    baseRevision: 1, mutationId: 'prior-origin-edit', files: [{ path, hash: 'a'.repeat(64),
      operations: [{ type: 'set', key: '0', attribute: 'size', value: '100,80' }] }],
  };
  const route = '/api/workspaces/' + first + '/';
  const deniedWrite = await send(host.server, route + 'edits', { body: edit, headers: { Cookie: nextCookie, ...expected } });
  assert.equal(deniedWrite.status, 403);
  assert.equal(deniedWrite.body.error, 'forbidden');
  assert.equal(deniedWrite.headers['www-authenticate'], undefined);
  const switchedCookie = await openHostedSession(host,
    { ...person, id: 'different-account', name: 'Renamed', role: 'editor' }, nextCookie + '; ' + secondCookie);
  const switched = await list(switchedCookie);
  assert.equal(switched.status, 200);
  assert.notEqual(switched.body.youTrack.subject, subject);
  assert.equal(switched.body.youTrack.role, 'editor');
  assertSessionRequired(await list(nextCookie, expected));

  const oldTab = { Cookie: switchedCookie, ...expected };
  const oldListing = await list(switchedCookie, { ...expected, 'Accept-Language': 'tr' });
  assert.equal(oldListing.status, 403);
  assert.equal(oldListing.body.error, 'youtrack_account_changed');
  assert.equal(oldListing.headers['www-authenticate'], undefined);
  assert.equal(oldListing.body.message, 'YouTrack hesabı değişti. Devam etmek için önceki hesabınızla Atölye’yi açın.');
  for (const response of [
    await send(host.server, route + 'history', { headers: { ...oldTab, 'Accept-Language': 'en' } }),
    await send(host.server, route + 'presence?path=' + encodeURIComponent(path), {
      body: { session: randomUUID(), sequence: 1, point: null }, headers: oldTab,
    }),
    await send(host.server, route + 'edits', { body: edit, headers: oldTab }),
  ]) {
    assert.equal(response.status, 403);
    assert.equal(response.body.error, 'youtrack_account_changed');
    assert.equal(response.body.message, 'The YouTrack account has changed. Open Atölye with the previous account to continue.');
  }
  assert.deepEqual(reads, []);
  assert.deepEqual(writes, []);
  const currentHeaders = { Cookie: switchedCookie, 'X-Atolye-Subject': switched.body.youTrack.subject };
  assert.equal((await send(host.server, route + 'edits', { body: edit, headers: currentHeaders })).status, 200);
  assert.deepEqual(writes, [{ id: first, mutationId: 'prior-origin-edit', author: 'Renamed' }]);
});

async function playPresenceFixture(t) {
  const { server, service } = await hostedFixture(t);
  async function login(role) {
    const launch = await send(server, '/api/youtrack/launch', {
      body: { projectId: 'ALARGA', id: 'user-' + role, name: role, role }, headers: service
    });
    assert.equal(launch.status, 201);
    const ticket = new URL(launch.body.url).hash.slice(1);
    const session = await send(server, '/api/youtrack/session', { body: { ticket }, headers: { Origin: origin } });
    assert.equal(session.status, 200);
    return session.headers['set-cookie'][0].split(';')[0];
  }

  const [viewerCookie, editorCookie] = await Promise.all([login('viewer'), login('editor')]);
  const viewerSession = randomUUID();
  const path = 'assets/Example/Page.xml';
  const viewerPath = 'assets/Example/Viewer.xml';
  const presence = (Cookie, session, sequence, component, extra, workspace = first) => send(
    server, '/api/workspaces/' + workspace + '/presence?' + new URLSearchParams({ path: component, rev: '1' }),
    { body: { session, sequence, point: null, ...extra }, headers: Cookie ? { Cookie } : {} }
  );
  const viewer = (sequence, extra) => presence(viewerCookie, viewerSession, sequence, viewerPath, extra);
  const otherViewerSession = randomUUID();
  const otherViewer = (sequence, extra) => presence(viewerCookie, otherViewerSession, sequence, viewerPath, extra);
  function startPresenter() {
    const session = randomUUID();
    const poll = (sequence, extra, component = path) => presence(editorCookie, session, sequence, component, extra);
    const publish = (sequence, playing, { playSession, ...extra } = {}) => poll(sequence, {
      live: { version: sequence, dirty: false, gesture: null, scene: {
        root: { tag: 'component', key: '0', attrs: {}, children: [] },
        editing: !playing, selection: [], options: { playing, playSession },
      } }, ...extra,
    });
    return { poll, publish, stream: () => openInteractionStream(server,
      '/api/workspaces/' + first + '/presence?' + new URLSearchParams({ path, rev: '1', session }), editorCookie) };
  }
  return { path, viewer, otherViewer, startPresenter,
    sceneStream: (id, extra = {}) => openInteractionStream(server,
      '/api/workspaces/' + first + '/presence?' + new URLSearchParams({
        path: viewerPath, rev: '1', session: viewerSession, watch: id, version: '1', sceneVersion: '1', ...extra,
      }), viewerCookie),
    withoutCookie: (extra) => presence(undefined, viewerSession, 1, viewerPath, extra),
    outsideWorkspace: (extra) => presence(viewerCookie, viewerSession, 1, viewerPath, extra, unrelated),
  };
}

test('a hosted watcher gets gesture-only updates when it confirms the matching scene', async (t) => {
  const { viewer, otherViewer, startPresenter } = await playPresenceFixture(t);
  const presenter = startPresenter();
  await presenter.publish(1, true);
  const [{ id }] = (await viewer(1)).body.livePeers;
  const initial = (await viewer(2, { watch: { id, version: 0 } })).body.liveView;
  assert.equal(initial.sceneVersion, 1);
  assert.equal(initial.scene.options.playing, true);

  const gesture = { keys: ['0:0'], offset: [40, 20] };
  await presenter.poll(2, { live: { version: 2, dirty: true, gesture } });
  const delta = (await viewer(3, { watch: { id, version: 1, sceneVersion: 1 } })).body.liveView;
  assert.equal(delta.version, 2);
  assert.equal(delta.sceneVersion, 1);
  assert.equal(delta.scene, undefined);
  assert.deepEqual(delta.gesture, gesture);
  const legacy = (await otherViewer(1, { watch: { id, version: 1 } })).body.liveView;
  assert.deepEqual(legacy.scene, initial.scene);

  await presenter.publish(3, false);
  const replaced = (await viewer(4, { watch: { id, version: 2, sceneVersion: 1 } })).body.liveView;
  assert.equal(replaced.sceneVersion, 3);
  assert.equal(replaced.scene.options.playing, false);
  assert.equal(replaced.gesture, null);
  assert.equal((await viewer(5, { watch: { id, version: 2, sceneVersion: 3 } })).status, 400);
});

test('hosted scene deltas preserve skipped changes, panel deletion and legacy full scenes', async (t) => {
  const { viewer, otherViewer, startPresenter } = await playPresenceFixture(t);
  const presenter = startPresenter();
  const scene = {
    root: { tag: 'component', key: '0', attrs: {}, children: [] },
    editing: true, selection: [], options: { playing: false },
    panels: { library: '<div>Library</div>', inspector: '<div>Before</div>', popup: 'example' },
  };
  const initial = await presenter.poll(1, { live: { version: 1, dirty: false, gesture: null, scene } });
  assert.equal(initial.status, 200);
  assert.equal(initial.body.presenceSceneDelta, true);
  const [{ id }] = (await viewer(1)).body.livePeers;
  const watch = { id, version: 0, delta: true };
  assert.deepEqual((await viewer(2, { watch })).body.liveView.scene, scene);
  const update = (sequence, base, changes) => presenter.poll(sequence, {
    live: { version: sequence, dirty: true, gesture: null, delta: { base, changes } },
  });
  assert.equal((await update(2, 1, { selection: ['0'] })).status, 200);
  assert.equal((await update(3, 2, { inspector: '<div>After</div>', popup: null })).status, 200);

  // The follower missed version 2, so both changes must arrive against its confirmed baseline.
  const skipped = (await viewer(3, { watch: { ...watch, version: 1, sceneVersion: 1 } })).body.liveView;
  assert.equal(skipped.scene, undefined);
  assert.equal(skipped.sceneVersion, 3);
  assert.deepEqual(skipped.delta, { base: 1, changes: {
    selection: ['0'], inspector: '<div>After</div>', popup: null,
  } });
  const legacy = (await otherViewer(1, { watch: { id, version: 1, sceneVersion: 1 } })).body.liveView;
  assert.equal(legacy.delta, undefined);
  assert.deepEqual(legacy.scene, { ...scene, selection: ['0'],
    panels: { library: scene.panels.library, inspector: '<div>After</div>' } });

  assert.equal((await update(4, 3, { panels: false })).status, 200);
  const removed = (await viewer(4, { watch: { ...watch, version: 3, sceneVersion: 3 } })).body.liveView;
  assert.equal(removed.delta.base, 3);
  assert.equal(removed.delta.changes.panels, false);
  assert.ok(Object.entries(removed.delta.changes).every(([key, value]) => key === 'panels' || value === null));
  const stale = await update(5, 1, { editing: false });
  assert.equal(stale.status, 409);
  assert.equal(stale.body.error, 'presence_scene_required');
  assert.equal((await update(6, 4, { library: 'x'.repeat(60001) })).status, 400);
  assert.equal((await viewer(5, { live: { version: 5, dirty: true, gesture: null,
    delta: { base: 4, changes: { editing: false } } } })).status, 403);

  assert.equal((await presenter.poll(7, { live: { version: 7, dirty: false, gesture: null, scene } })).status, 200);
  const reset = (await viewer(6, { watch: { ...watch, version: 3, sceneVersion: 3 } })).body.liveView;
  assert.equal(reset.delta, undefined);
  assert.deepEqual(reset.scene, scene);
});

test('a presenter shares nested template drafts with an existing watcher and can clear them', async (t) => {
  const { viewer, startPresenter } = await playPresenceFixture(t);
  const presenter = startPresenter();
  const root = { tag: 'component', key: '0', attrs: {}, children: [] };
  const template = ['assets/Example/Child.xml', 'f'.repeat(64), { ...root, attrs: { size: '120,80' } }];
  const scene = { root, editing: true, selection: [], options: { templateDrafts: [template] } };
  const publish = (sequence, options) => presenter.poll(sequence, {
    live: { version: sequence, dirty: true, gesture: null, scene: { ...scene, options } },
  });
  assert.equal((await publish(1, scene.options)).status, 200);
  const [{ id }] = (await viewer(1)).body.livePeers;
  const initial = await viewer(2, { watch: { id, version: 0, delta: true } });
  assert.deepEqual(initial.body.liveView.scene.options.templateDrafts, [template]);
  assert.equal((await publish(2, { templateDrafts: [[
    'assets/../Child.xml', template[1], template[2],
  ]] })).status, 400);
  const delta = { base: 1, changes: { options: {} } };
  assert.equal((await presenter.poll(3, { live: { version: 3, dirty: false, gesture: null, delta } })).status, 200);
  const continued = await viewer(3, { watch: { id, version: 1, sceneVersion: 1, delta: true } });
  assert.deepEqual(continued.body.liveView.delta, delta);
});

test('hosted deltas validate replacement fields and enforce the accumulated UTF-8 size limit', async (t) => {
  const { startPresenter } = await playPresenceFixture(t);
  const presenter = startPresenter();
  const root = { tag: 'component', key: '0', attrs: Object.fromEntries(Array.from({ length: 14 }, (_, index) =>
    ['attr' + index, 'ö'.repeat(32000)])), children: [] };
  const scene = { root, editing: true, selection: [], options: {} };
  assert.equal((await presenter.poll(1, { live: { version: 1, dirty: false, gesture: null, scene } })).status, 200);
  const update = (sequence, base, changes) => presenter.poll(sequence, {
    live: { version: sequence, dirty: true, gesture: null, delta: { base, changes } },
  });
  const library = 'ş'.repeat(48000);
  const available = 1024 * 1024 - Buffer.byteLength(JSON.stringify({ ...scene, panels: { library, inspector: '' } }));
  const inspector = 'x'.repeat(available);
  assert.equal((await update(2, 1, { panels: true, library, inspector })).status, 200);
  assert.equal((await update(3, 2, { options: {} })).status, 200);
  assert.equal((await update(4, 3, { inspector: inspector + 'x' })).status, 400);
  assert.equal((await update(5, 3, { options: { playing: 'yes' } })).status, 400);
  assert.equal((await update(6, 3, { root: { ...root, attrs: {}, children: [{ ...root, attrs: {} }] } })).status, 400);
  assert.equal((await update(7, 3, { root: { ...root, attrs: {} }, inspector: inspector + 'x' })).body.publishedVersion, 7);
});

test('hosted Play retries a lost interaction in either direction and acknowledges each batch', async (t) => {
  const { path, viewer, startPresenter } = await playPresenceFixture(t);
  const presenter = startPresenter();
  const otherTab = startPresenter();
  assert.equal((await presenter.publish(1, true)).status, 200);
  const [target] = (await viewer(1)).body.livePeers;
  assert.equal((await otherTab.publish(1, true)).status, 200);
  const watch = { id: target.id, version: target.version };
  const first = { kind: 'play', key: 'root/First', path, revision: 1 };
  const next = { ...first, key: 'root/Next' };
  const action = { watch, interaction: first, interactionSequence: 2 };
  // The first attempt never arrives. The following attempt arrives but its response is lost.
  assert.equal((await viewer(3, action)).body.interactionSequence, 2);
  assert.equal((await viewer(4, action)).body.interactionSequence, 2);
  assert.equal((await otherTab.poll(2, { interactionAck: 0 })).body.interactions, undefined);

  const lost = (await presenter.poll(2, { interactionAck: 0 })).body;
  const firstBatch = [{ ...first, role: 'viewer' }];
  assert.equal(lost.interactionReliable, true);
  assert.equal(lost.interactionVersion, 2);
  assert.deepEqual(lost.interactions, firstBatch);
  assert.equal((await viewer(5, { watch, interaction: next, interactionSequence: 5 })).body.interactionSequence, 5);
  for (const sequence of [2, 3]) {
    const retry = (await presenter.poll(sequence, { interactionAck: 0 })).body;
    assert.equal(retry.interactionVersion, 2);
    assert.deepEqual(retry.interactions, firstBatch);
  }

  const second = (await presenter.poll(4, { interactionAck: 2 })).body;
  assert.equal(second.interactionVersion, 4);
  assert.deepEqual(second.interactions, [{ ...next, role: 'viewer' }]);
  const complete = (await presenter.poll(5, { interactionAck: 4 })).body;
  assert.equal(complete.interactions, undefined);
  assert.equal(complete.interactionVersion, undefined);
});

test('a hosted idle poll wakes for an ordered Play command and keeps its acknowledgement', async (t) => {
  const { path, viewer, startPresenter, withoutCookie } = await playPresenceFixture(t);
  const presenter = startPresenter();
  await presenter.publish(1, true);
  const [target] = (await viewer(1)).body.livePeers;
  const watch = { id: target.id, version: target.version };
  await viewer(2, { watch });
  const { presenceVersion } = (await presenter.poll(2, { interactionAck: 0 })).body;
  let settled = false;
  const waiting = presenter.poll(3, { since: presenceVersion, interactionAck: 0 }).then(result => {
    settled = true;
    return result;
  });
  await delay(25);
  assert.equal(settled, false);
  assert.equal((await withoutCookie({ since: presenceVersion, interactionAck: 0 })).status, 401);
  const first = { kind: 'play', key: 'root/First', path, revision: 1 };
  assert.equal((await viewer(3, { watch, interaction: first, interactionSequence: 3 })).body.interactionSequence, 3);
  const delivered = (await waiting).body;
  assert.ok(delivered.presenceVersion > presenceVersion);
  assert.equal(delivered.interactionVersion, 3);
  assert.deepEqual(delivered.interactions, [{ ...first, role: 'viewer' }]);
  const retry = (await presenter.poll(4, { interactionAck: 0 })).body;
  assert.equal(retry.interactionVersion, 3);
  assert.deepEqual(retry.interactions, delivered.interactions);
  const acked = (await presenter.poll(5, { interactionAck: 3 })).body;
  assert.equal(acked.interactions, undefined);
});

test('a hosted interaction stream delivers ordered Play batches without another presenter POST', async (t) => {
  const { path, viewer, startPresenter } = await playPresenceFixture(t);
  const presenter = startPresenter();
  await presenter.publish(1, true, { interactionAck: 0 });
  const [target] = (await viewer(1)).body.livePeers;
  const watch = { id: target.id, version: target.version };
  const stream = await presenter.stream();
  try {
    assert.equal(stream.status, 200);
    assert.match(stream.headers['content-type'], /^application\/x-ndjson\b/);
    assert.equal(await stream.nextLine(), '');
    const actions = ['First', 'Second'].map(key => ({ kind: 'play', key: 'root/' + key, path, revision: 1 }));
    await viewer(2, { watch, interactionBatch: actions, interactionSequence: 2 });
    const firstDelivery = JSON.parse(await stream.nextLine());
    assert.deepEqual(firstDelivery.interactions, actions.map(action => ({ ...action, role: 'viewer' })));
    assert.ok(Number.isSafeInteger(firstDelivery.interactionVersion));

    const repeated = (await presenter.poll(2, { interactionAck: 0 })).body;
    assert.equal(repeated.interactionVersion, firstDelivery.interactionVersion);
    assert.deepEqual(repeated.interactions, firstDelivery.interactions);
    const next = { ...actions[0], key: 'root/Next' };
    await viewer(3, { watch, interaction: next, interactionSequence: 3 });
    const acked = (await presenter.poll(3, { interactionAck: firstDelivery.interactionVersion })).body;
    const secondDelivery = JSON.parse(await stream.nextLine());
    assert.ok(secondDelivery.interactionVersion > firstDelivery.interactionVersion);
    assert.deepEqual(secondDelivery.interactions, [{ ...next, role: 'viewer' }]);
    if (acked.interactions) {
      assert.equal(acked.interactionVersion, secondDelivery.interactionVersion);
      assert.deepEqual(acked.interactions, secondDelivery.interactions);
    }
    const complete = (await presenter.poll(4, { interactionAck: secondDelivery.interactionVersion })).body;
    assert.equal(complete.interactions, undefined);
    assert.equal(complete.interactionVersion, undefined);
  } finally { stream.close(); }
});

test('a hosted viewer scene stream chains deltas without another watcher POST and reports withdrawal', async (t) => {
  const { viewer, startPresenter, sceneStream } = await playPresenceFixture(t);
  const presenter = startPresenter();
  const movie = { path: 'assets/Example/Film.jta', frame: 2, elapsed: 18.25, reversed: true, repeated: true, at: 1800000000000 };
  const movieOptions = (checkpoint) => ({ playing: true, observation: { movies: [['root/0:0:0', checkpoint]] } });
  const scene = {
    root: { tag: 'component', key: '0', attrs: {}, children: [] },
    editing: false, selection: [], options: movieOptions(movie),
    panels: { library: '<div>Library</div>', inspector: '<div>Before</div>' },
  };
  const movieClock = [performance.timeOrigin, -1800000000000];
  const publication = await presenter.poll(1, { live: { version: 1, dirty: false, gesture: null, scene, movieClock } });
  assert.equal(publication.status, 200);
  assert.equal(publication.body.presenceSceneStream, true);
  assert.equal(publication.body.moviePlaybackPresence, true);
  const [clockOrigin, entered, leaving] = publication.body.presenceClock;
  assert.equal(clockOrigin, movieClock[0]);
  assert.ok(entered >= 0 && leaving >= entered);
  const [{ id }] = (await viewer(1)).body.livePeers;
  const joined = await viewer(2, { watch: { id, version: 0, delta: true } });
  assert.deepEqual(joined.body.liveView.scene, scene);
  assert.deepEqual(joined.body.liveView.movieClock, movieClock);
  assert.equal(joined.body.presenceSceneStream, true);
  const stream = await sceneStream(id);
  try {
    assert.equal(stream.status, 200);
    assert.match(stream.headers['content-type'], /^application\/x-ndjson\b/);
    assert.equal(await stream.nextLine(), '');
    let previousPresenceVersion = joined.body.presenceVersion;
    const largePanel = '<div>' + 'x'.repeat(50_000) + '</div>';
    const { at, ...paused } = movie;
    const invalidClock = await presenter.poll(2, { live: { version: 2, dirty: true, gesture: null, movieClock: [clockOrigin, "bad"] } });
    assert.equal(invalidClock.status, 400);
    for (const checkpoint of [{ ...movie, frame: -1 }, { ...movie, elapsed: -1 }, { ...movie, at: 'now' }, { ...movie, reversed: 'true' }]) {
      const rejected = await presenter.poll(2, { live: { version: 2, dirty: true, gesture: null,
        delta: { base: 1, changes: { options: movieOptions(checkpoint) } } } });
      assert.equal(rejected.status, 400);
    }
    for (const [version, changes] of [[2, { options: movieOptions(paused), selection: ['0'] }],
      [3, { inspector: largePanel, library: largePanel }], [4, { inspector: '<div>After</div>' }]]) {
      const updated = await presenter.poll(version, { live: { version, dirty: true, gesture: null,
        movieClock: version === 3 ? [clockOrigin - 1000, movieClock[1]] : movieClock,
        delta: { base: version - 1, changes } } });
      assert.equal(updated.status, 200);
      const frame = JSON.parse(await stream.nextLine());
      assert.equal(frame.liveView.id, id);
      assert.equal(frame.liveView.version, version);
      assert.equal(frame.liveView.sceneVersion, version);
      assert.equal(frame.liveView.scene, undefined);
      assert.deepEqual(frame.liveView.delta, { base: version - 1, changes });
      assert.deepEqual(frame.liveView.movieClock, version === 3 ? undefined : movieClock);
      assert.ok(frame.presenceVersion > previousPresenceVersion);
      previousPresenceVersion = frame.presenceVersion;
    }
    assert.equal((await presenter.poll(5, { live: null })).status, 200);
    const withdrawn = JSON.parse(await stream.nextLine());
    assert.equal(withdrawn.liveView, null);
    assert.ok(withdrawn.presenceVersion > previousPresenceVersion);
  } finally { stream.close(); }
});

test('a hosted Loader3D-only stage shares a calibrated clock and publishes its terminal pose', async (t) => {
  const { viewer, startPresenter, sceneStream } = await playPresenceFixture(t);
  const presenter = startPresenter();
  const clip = { path: 'assets/Example/Rig.json', animation: 'walk', time: .35, at: 1800000000000 };
  const options = checkpoint => ({ playing: true, observation: { skeletons: [['root/0:0:0', checkpoint]] } });
  const scene = { root: { tag: 'component', key: '0', attrs: {}, children: [] }, editing: false, selection: [], options: options(clip) };
  const movieClock = [performance.timeOrigin, -1800000000000];
  const first = await presenter.poll(1, { live: { version: 1, dirty: false, scene, gesture: null, movieClock } });
  assert.equal(first.status, 200);
  assert.equal(first.body.skeletonPlaybackPresence, true);
  const [{ id }] = (await viewer(1)).body.livePeers;
  const joined = await viewer(2, { watch: { id, version: 0, delta: true } });
  assert.deepEqual(joined.body.liveView.movieClock, movieClock);
  assert.deepEqual(joined.body.liveView.scene.options, options(clip));
  const stream = await sceneStream(id);
  try {
    assert.equal(await stream.nextLine(), '');
    const publishOptions = (next) => presenter.poll(2, { live: { version: 2, dirty: true, gesture: null, movieClock,
      delta: { base: 1, changes: { options: options(next) } } } });
    for (const malformed of [{ ...clip, time: -1 }, { ...clip, at: 'later' }, { ...clip, animation: [] }]) {
      assert.equal((await publishOptions(malformed)).status, 400);
    }
    const { at, ...stopped } = clip;
    stopped.time = 1;
    assert.equal((await publishOptions(stopped)).status, 200);
    const { liveView } = JSON.parse(await stream.nextLine());
    assert.deepEqual(liveView.movieClock, movieClock);
    assert.deepEqual(liveView.delta, { base: 1, changes: { options: options(stopped) } });
  } finally { stream.close(); }
});

test('a hosted viewer scene stream requires its registered watcher session and scope', async (t) => {
  const { viewer, startPresenter, sceneStream } = await playPresenceFixture(t);
  const presenter = startPresenter();
  await presenter.publish(1, false);
  const [{ id }] = (await viewer(1)).body.livePeers;
  for (const extra of [{}, { session: randomUUID() }]) {
    const unregistered = await sceneStream(id, extra);
    try { assert.equal(unregistered.status, 204); }
    finally { unregistered.close(); }
  }
  await viewer(2, { watch: { id, version: 1, sceneVersion: 1, delta: true } });
  for (const extra of [{ path: 'assets/Example/Other.xml' }, { rev: '2' }, { watch: 'a'.repeat(24) }]) {
    const mismatch = await sceneStream(id, extra);
    try { assert.equal(mismatch.status, 204); }
    finally { mismatch.close(); }
  }
});

test('a hosted viewer scene stream closes before delivering a scene after cookie revocation', async (t) => {
  const fixture = await hostedFixture(t);
  const editor = await openHostedSession(fixture, { id: 'scene-editor', name: 'Editor', role: 'editor' });
  const viewer = await openHostedSession(fixture, { id: 'scene-viewer', name: 'Viewer', role: 'viewer' });
  const path = 'assets/Example/Page.xml', session = randomUUID(), viewerSession = randomUUID();
  const route = '/api/workspaces/' + first + '/presence?' + new URLSearchParams({ path, rev: '1' });
  const post = (Cookie, body) => send(fixture.server, route, { body, headers: { Cookie } });
  assert.equal((await post(editor, { session, sequence: 1, point: null,
    live: { version: 1, dirty: false, gesture: null,
      scene: { root: { tag: 'component', key: '0', attrs: {}, children: [] },
        editing: true, selection: [], options: { playing: false } } } })).status, 200);
  const [target] = (await post(viewer, { session: viewerSession, sequence: 1, point: null })).body.livePeers;
  await post(viewer, { session: viewerSession, sequence: 2, point: null,
    watch: { id: target.id, version: 1, sceneVersion: 1, delta: true } });
  const stream = await openInteractionStream(fixture.server, route + '&' + new URLSearchParams({
    session: viewerSession, watch: target.id, version: '1', sceneVersion: '1',
  }), viewer);
  try {
    assert.equal(stream.status, 200);
    assert.equal(await stream.nextLine(), '');
    await openHostedSession(fixture, { id: 'replacement-scene-viewer', name: 'Replacement', role: 'viewer' }, viewer);
    assert.equal((await post(editor, { session, sequence: 2, point: null,
      live: { version: 2, dirty: true, gesture: null, delta: { base: 1, changes: { selection: ['0'] } } } })).status, 200);
    await Promise.race([stream.closed, delay(2000).then(() => { throw new Error('Revoked scene stream stayed open'); })]);
    assert.ok(stream.lines.every(line => !line || !JSON.parse(line).liveView));
    assertSessionRequired(await post(viewer, { session: viewerSession, sequence: 3, point: null }));
  } finally { stream.close(); }
});

test('a hosted interaction stream cannot deliver pending Play after its cookie is revoked', async (t) => {
  const fixture = await hostedFixture(t);
  const editor = await openHostedSession(fixture, { id: 'stream-editor', name: 'Editor', role: 'editor' });
  const viewer = await openHostedSession(fixture, { id: 'stream-viewer', name: 'Viewer', role: 'viewer' });
  const path = 'assets/Example/Page.xml', session = randomUUID(), viewerSession = randomUUID();
  const route = '/api/workspaces/' + first + '/presence?' + new URLSearchParams({ path, rev: '1' });
  const post = (Cookie, body) => send(fixture.server, route, { body, headers: { Cookie } });
  await post(editor, { session, sequence: 1, point: null, interactionAck: 0,
    live: { version: 1, dirty: false, gesture: null,
      scene: { root: { tag: 'component', key: '0', attrs: {}, children: [] },
        editing: false, selection: [], options: { playing: true } } } });
  const [target] = (await post(viewer, { session: viewerSession, sequence: 1, point: null })).body.livePeers;
  const streamPath = route + '&session=' + session;
  assert.equal((await send(fixture.server, streamPath, { headers: { Cookie: viewer } })).status, 403);
  assert.equal((await send(fixture.server, streamPath.replace('&rev=1', '&rev=2'), { headers: { Cookie: editor }, binary: true })).status, 204);
  const stream = await openInteractionStream(fixture.server, streamPath, editor);
  try {
    assert.equal(stream.status, 200);
    assert.equal(await stream.nextLine(), '');
    await openHostedSession(fixture, { id: 'replacement-editor', name: 'Replacement', role: 'editor' }, editor);
    const interaction = { kind: 'play', key: 'root/Revoked', path, revision: 1 };
    await post(viewer, { session: viewerSession, sequence: 2, point: null,
      watch: { id: target.id, version: target.version }, interaction, interactionSequence: 2 });
    await Promise.race([stream.closed, delay(2000).then(() => { throw new Error('Revoked stream stayed open'); })]);
    assert.ok(stream.lines.every(line => !line || !JSON.parse(line).interactions?.length));
    assertSessionRequired(await post(editor, { session, sequence: 2, point: null, interactionAck: 0 }));
  } finally { stream.close(); }
});

test('hosted notes wake held presence and expose versions only for the own and watched components', async (t) => {
  const saved = new Map();
  const fixture = await hostedFixture(t, {
    notes: (_id, path) => [...(saved.get(path)?.values() ?? [])],
    saveNote(_id, path, note, author) {
      if (!saved.has(path)) saved.set(path, new Map());
      saved.get(path).set(note.id, { ...note, author });
    },
    deleteNote: (_id, path, id) => ({ changes: Number(saved.get(path)?.delete(id) ?? false) }),
  });
  const { server } = fixture;
  const viewer = await openHostedSession(fixture, { ...person, role: 'viewer' });
  const editor = await openHostedSession(fixture, { id: 'editor', name: 'Editor', role: 'editor' });
  const own = 'assets/Example/Viewer.xml', watched = 'assets/Example/Page.xml', other = 'assets/Example/Other.xml';
  const route = (action, path) => '/api/workspaces/' + first + '/' + action + '?' + new URLSearchParams({ path });
  const viewerSession = randomUUID(), editorSession = randomUUID();
  const poll = (Cookie, session, sequence, path, extra = {}) => send(server, route('presence', path), {
    headers: { Cookie }, body: { session, sequence, point: null, interactionAck: 0, ...extra },
  });
  const published = await poll(editor, editorSession, 1, watched, {
    live: { version: 1, dirty: false, gesture: null, scene: {
      root: { tag: 'component', key: '0', attrs: {}, children: [] },
      editing: true, selection: [], options: {},
    } },
  });
  assert.equal(published.status, 200);
  const watch = { id: published.body.participants.find(({ self }) => self).liveId, version: 1 };
  const initial = (await poll(viewer, viewerSession, 1, own, { watch })).body;
  assert.deepEqual(initial.noteVersions, [[own, 0], [watched, 0]]);
  const note = { id: randomUUID(), x: -25, y: 50, text: 'Authenticated note' };
  const save = (Cookie, path) => send(server, route('notes', path), { headers: { Cookie }, body: note });
  assert.equal((await save(viewer, watched)).status, 403);
  assertSessionRequired(await send(server, route('notes', watched), { body: note }));
  let settled = false;
  const held = poll(viewer, viewerSession, 2, own, { watch, since: initial.presenceVersion });
  held.then(() => { settled = true; });
  await delay(25);
  assert.equal(settled, false);
  assert.equal((await save(editor, watched)).status, 200);
  const changed = (await held).body;
  assert.ok(changed.presenceVersion > initial.presenceVersion);
  assert.deepEqual(changed.noteVersions, [[own, 0], [watched, changed.presenceVersion]]);
  assert.deepEqual((await send(server, route('notes', watched), { headers: { Cookie: viewer } })).body.notes,
    [{ ...note, avatarUrl: null, author: 'Editor' }]);
  assert.equal((await send(server, route('notes', watched) + '&note=' + note.id,
    { method: 'DELETE', headers: { Cookie: viewer } })).status, 403);
  assert.equal((await save(editor, own)).status, 200);
  const both = (await poll(viewer, viewerSession, 3, own, { watch })).body;
  assert.deepEqual(both.noteVersions, [[own, both.presenceVersion], [watched, changed.presenceVersion]]);
  const unrelated = (await poll(viewer, randomUUID(), 1, other)).body;
  assert.deepEqual(unrelated.noteVersions, [[other, 0]]);
  const dedup = (await poll(viewer, randomUUID(), 1, watched, { watch })).body;
  assert.deepEqual(dedup.noteVersions, [[watched, changed.presenceVersion]]);
  const remove = () => send(server, route('notes', watched) + '&note=' + note.id,
    { method: 'DELETE', headers: { Cookie: editor } });
  assert.equal((await remove()).status, 200);
  const deleted = (await poll(viewer, viewerSession, 4, own, { watch })).body;
  assert.deepEqual(deleted.noteVersions, [[own, both.presenceVersion], [watched, deleted.presenceVersion]]);
  assert.deepEqual((await send(server, route('notes', watched), { headers: { Cookie: viewer } })).body.notes, []);
  assert.equal((await remove()).status, 200);
  const unchanged = (await poll(viewer, viewerSession, 5, own, { watch })).body;
  assert.equal(unchanged.presenceVersion, deleted.presenceVersion);
  assert.deepEqual(unchanged.noteVersions, deleted.noteVersions);
});

test('a held hosted response checks the session again after an account change', async (t) => {
  const fixture = await hostedFixture(t);
  const { server } = fixture;
  const path = '/api/workspaces/' + first + '/presence?path=assets%2FExample%2FPage.xml';
  const session = randomUUID();
  const poll = (Cookie, sequence, extra) => send(server, path, {
    headers: { Cookie }, body: { session, sequence, point: null, interactionAck: 0, ...extra },
  });
  const original = await openHostedSession(fixture, { ...person, role: 'viewer' });
  const initial = (await poll(original, 1)).body;
  const held = poll(original, 2, { since: initial.presenceVersion });
  await delay(25);
  const replacement = await openHostedSession(fixture, { id: 'other-account', name: 'Other account', role: 'viewer' }, original);
  assert.equal((await poll(replacement, 3)).status, 200);
  assertSessionRequired(await held);
});

test('hosted Play acknowledgement validates tokens and clears pending actions when Play scope changes', async (t) => {
  const { path, viewer, startPresenter } = await playPresenceFixture(t);
  const presenter = startPresenter();
  assert.equal((await presenter.publish(1, true)).status, 200);
  const [target] = (await viewer(1)).body.livePeers;
  const watch = { id: target.id, version: target.version };
  const interaction = { kind: 'play', key: 'root/Tap', path, revision: 1 };
  for (const interactionAck of [-1, 2, 0.5, null]) {
    assert.equal((await presenter.poll(2, { interactionAck })).status, 400);
  }
  for (const interactionSequence of [0, 2.5, 3, null]) {
    assert.equal((await viewer(2, { watch, interaction, interactionSequence })).status, 400);
  }
  assert.equal((await viewer(2, { watch, interactionSequence: 2 })).status, 400);
  assert.equal((await viewer(2, { watch, interaction, interactionSequence: 2 })).body.interactionSequence, 2);
  assert.equal((await presenter.poll(2, { interactionAck: 0 })).body.interactionVersion, 2);
  assert.equal((await viewer(3, { watch, interaction, interactionSequence: 3 })).body.interactionSequence, 3);
  assert.equal((await presenter.publish(3, false, { interactionAck: 0 })).body.interactions, undefined);
  const stopped = { watch, interaction, interactionSequence: 4 };
  assert.equal((await viewer(4, stopped)).body.interactionSequence, 4);
  assert.equal((await presenter.publish(4, true, { interactionAck: 0 })).body.interactions, undefined);
  assert.equal((await viewer(5, stopped)).body.interactionSequence, 4);
  assert.equal((await presenter.poll(5, { interactionAck: 0 })).body.interactions, undefined);

  assert.equal((await viewer(6, { watch, interaction, interactionSequence: 6 })).body.interactionSequence, 6);
  assert.equal((await presenter.poll(6, { interactionAck: 0 })).body.interactionVersion, 6);
  assert.equal((await viewer(7, { watch, interaction, interactionSequence: 7 })).body.interactionSequence, 7);
  const moved = (await presenter.poll(7, { interactionAck: 0 }, 'assets/Example/Viewer.xml')).body;
  assert.equal(moved.interactions, undefined);
  assert.equal(moved.publishedVersion, 0);
  assert.equal((await presenter.publish(8, true, { interactionAck: 0 })).body.interactions, undefined);
});

for (const observedStop of [true, false]) {
  test('hosted Play isolates delayed and unacknowledged actions across a restart ' +
    (observedStop ? 'with a published Stop' : 'without a published Stop'), async (t) => {
    const { path, viewer, startPresenter } = await playPresenceFixture(t);
    const presenter = startPresenter();
    const firstPlay = randomUUID();
    const secondPlay = randomUUID();
    const interactionAck = 0;
    const started = (await presenter.publish(1, true, { playSession: firstPlay, interactionAck })).body;
    assert.equal(started.playSessionScoped, true);
    const [target] = (await viewer(1)).body.livePeers;
    const firstWatch = { id: target.id, version: target.version };
    const click = { kind: 'play', key: 'root/First', path, revision: 1, playSession: firstPlay };
    assert.equal((await viewer(2, { watch: firstWatch, interaction: click, interactionSequence: 2 })).body.interactionSequence, 2);
    const retained = (await presenter.poll(2, { interactionAck })).body;
    assert.equal(retained.interactionVersion, 2);
    assert.deepEqual(retained.interactions, [{ ...click, role: 'viewer' }]);
    const queued = { ...click, key: 'root/Queued' };
    assert.equal((await viewer(3, { watch: firstWatch, interaction: queued, interactionSequence: 3 })).body.interactionSequence, 3);
    if (observedStop) assert.equal((await presenter.publish(3, false, { interactionAck })).body.interactions, undefined);
    const restarted = (await presenter.publish(4, true, { playSession: secondPlay, interactionAck })).body;
    assert.equal(restarted.interactions, undefined);
    assert.equal(restarted.interactionVersion, undefined);

    const delayed = { ...click, key: 'root/Delayed' };
    const arrived = (await viewer(4, { watch: firstWatch, interaction: delayed, interactionSequence: 4 })).body;
    assert.equal(arrived.interactionSequence, 4);
    assert.equal(arrived.liveView.scene.options.playSession, secondPlay);
    const currentWatch = { id: target.id, version: arrived.liveView.version };
    const unstamped = { kind: 'play', key: 'root/Unstamped', path, revision: 1 };
    assert.equal((await viewer(5, { watch: currentWatch, interaction: unstamped, interactionSequence: 5 })).body.interactionSequence, 5);
    const current = { ...unstamped, key: 'root/Current', playSession: secondPlay };
    assert.equal((await viewer(6, { watch: currentWatch, interaction: current, interactionSequence: 6 })).body.interactionSequence, 6);
    const delivered = (await presenter.poll(5, { interactionAck })).body;
    assert.equal(delivered.interactionVersion, 5);
    assert.deepEqual(delivered.interactions, [{ ...current, role: 'viewer' }]);
  });
}

test('hosted Play validates session IDs and ignores stamped commands against a legacy presenter', async (t) => {
  const { path, viewer, startPresenter } = await playPresenceFixture(t);
  const presenter = startPresenter();
  const playSession = randomUUID();
  assert.equal((await presenter.publish(1, false, { playSession })).status, 400);
  for (const invalid of [null, 'missing-uuid', 1]) {
    assert.equal((await presenter.publish(1, true, { playSession: invalid })).status, 400);
  }
  const legacy = (await presenter.publish(1, true)).body;
  assert.equal(legacy.playSessionScoped, undefined);
  const [target] = (await viewer(1)).body.livePeers;
  const watch = { id: target.id, version: target.version };
  const command = { path, revision: 1, kind: 'play', key: 'root/Tap' };
  for (const interaction of [{ ...command, playSession: null }, { ...command, playSession: 1 },
    { ...command, playSession: 'missing-uuid' }, { ...command, kind: 'select-node', playSession }]) {
    assert.equal((await viewer(2, { watch, interaction, interactionSequence: 2 })).status, 400);
  }
  assert.equal((await viewer(2, { watch, interaction: { ...command, playSession }, interactionSequence: 2 })).body.interactionSequence, 2);
  assert.equal((await presenter.poll(2)).body.interactions, undefined);
  assert.equal((await viewer(3, { watch, interaction: command })).status, 200);
  assert.deepEqual((await presenter.poll(3)).body.interactions, [{ ...command, role: 'viewer' }]);
});

test('hosted Play counts unacknowledged actions against capacity and expires them on schedule', async (t) => {
  const { path, viewer, startPresenter } = await playPresenceFixture(t);
  const presenter = startPresenter();
  const start = Date.now();
  let elapsed = 0;
  t.mock.method(Date, 'now', () => start + elapsed);
  assert.equal((await presenter.publish(1, true)).status, 200);
  const [target] = (await viewer(1)).body.livePeers;
  const watch = { id: target.id, version: target.version };
  async function click(sequence, status = 200) {
    const interaction = { kind: 'play', key: 'root/Tap' + sequence, path, revision: 1 };
    const result = await viewer(sequence, { watch, interaction, interactionSequence: sequence });
    assert.equal(result.status, status);
    assert.equal(result.body.interactionSequence, status === 200 ? sequence : undefined);
  }
  for (let sequence = 2; sequence <= 31; sequence++) await click(sequence);
  assert.equal((await presenter.poll(2, { interactionAck: 0 })).body.interactions.length, 30);
  for (let sequence = 32; sequence <= 35; sequence++) await click(sequence, sequence <= 33 ? 200 : 429);
  const next = (await presenter.poll(3, { interactionAck: 2 })).body;
  assert.equal(next.interactionVersion, 3);
  assert.deepEqual(next.interactions.map(({ key }) => key), ['root/Tap32', 'root/Tap33']);
  elapsed = 3000;
  const expired = (await presenter.poll(4, { interactionAck: 2 })).body;
  assert.equal(expired.interactions, undefined);
  assert.equal(expired.interactionVersion, undefined);
});

test('hosted canvas relays ordered radio layers for root and nested scopes', async (t) => {
  const { viewer, startPresenter } = await playPresenceFixture(t);
  const presenter = startPresenter();
  const scope = 'root/0:0:0/1';
  const orders = [['root', ['0:0:1', '0:0:0']], [scope, ['0:1:2', '0:1:0', '0:1:1']]];
  const root = { tag: 'component', key: '0', attrs: {}, children: [{
    tag: 'displayList', key: '0:0', attrs: {}, children: [
      { tag: 'component', key: '0:0:0', attrs: {}, children: [] },
      { tag: 'component', key: '0:0:1', attrs: {}, children: [] },
    ],
  }] };
  const payload = (value, version) => ({ live: { version, dirty: false, gesture: null, scene: {
    root, editing: false, selection: [], options: { playing: true, observation: { orders: value } },
  } } });
  const published = await presenter.poll(1, payload(orders, 1));
  assert.equal(published.status, 200);
  const id = published.body.participants.find(({ self }) => self).liveId;
  const watched = await viewer(1, { watch: { id, version: 0 } });
  assert.deepEqual(watched.body.liveView.scene.options.observation.orders, orders);

  for (const invalid of [
    { root: ['0:0:0'] }, [['root']], [['unknown/path', ['0:0:0']]], [['root//0', ['0:0:0']]],
    [['root/' + 'a'.repeat(500), ['0:0:0']]], [orders[0], orders[0]],
    [['root', '0:0:0']], [['root', ['0:0:0', '0:0:0']]], [['root', ['__proto__']]],
    [['root', ['a'.repeat(501)]]], [['root', Array.from({ length: 4501 }, (_, key) => String(key))]],
  ]) {
    assert.equal((await presenter.poll(2, payload(invalid, 2))).status, 400);
  }
  assert.equal((await viewer(2, payload(orders, 2))).status, 403);
  assert.equal((await presenter.publish(2, true)).status, 200);
  const cleared = await viewer(2, { watch: { id, version: 1 } });
  assert.equal(cleared.body.liveView.scene.options.observation?.orders, undefined);
});

test('hosted Play shares only tooltip anchors and clears them when leaving Play', async (t) => {
  const { viewer, otherViewer, startPresenter } = await playPresenceFixture(t);
  const presenter = startPresenter();
  const published = await presenter.publish(1, true);
  assert.equal(published.status, 200);
  assert.equal(published.body.tooltipPresence, true);
  const id = published.body.participants.find(({ self }) => self).liveId;
  const tooltip = ['root/0:0:0', [125, 39]];
  const delta = (version, sample) => ({ live: { version, dirty: true, gesture: null, tooltip: sample } });
  assert.equal((await presenter.poll(2, delta(2, tooltip))).status, 200);
  const observed = await viewer(1, { watch: { id, version: 1 } });
  assert.deepEqual(observed.body.liveView.tooltip, tooltip);
  assert.equal(observed.body.liveView.scene.options.playing, true);
  const joined = await otherViewer(1, { watch: { id, version: 0 } });
  assert.deepEqual(joined.body.liveView.tooltip, tooltip);

  for (const invalid of [['root//0', [0, 0]], ['root/0', [1e8, 0]], ['root/0', [0, 0], 'arbitrary text'],
    { text: 'arbitrary text', position: [1, 2] }]) {
    assert.equal((await presenter.poll(3, delta(3, invalid))).status, 400);
  }
  assert.equal((await viewer(2, delta(3, tooltip))).status, 403);
  assert.equal((await presenter.poll(3, delta(3, null))).status, 200);
  assert.equal((await viewer(3, { watch: { id, version: 2 } })).body.liveView.tooltip, undefined);
  assert.equal((await presenter.publish(4, false)).status, 200);
  assert.equal((await presenter.poll(5, delta(5, tooltip))).status, 200);
  const stopped = await viewer(4, { watch: { id, version: 3 } });
  assert.equal(stopped.body.liveView.scene.options.playing, false);
  assert.equal(stopped.body.liveView.tooltip, undefined);
});

test('a hosted viewer sends signed scroll actions once and only to the watched Play presenter', async (t) => {
  const { path, viewer, startPresenter } = await playPresenceFixture(t);
  const presenter = startPresenter();
  const otherTab = startPresenter();
  const [published, other] = await Promise.all([presenter.publish(1, true), otherTab.publish(1, true)]);
  assert.equal(published.status, 200);
  assert.equal(other.status, 200);
  const watch = { id: published.body.participants.find(({ self }) => self).liveId, version: 0 };
  assert.notEqual(watch.id, other.body.participants.find(({ self }) => self).liveId);
  const actions = [
    { key: 'root/0:8:30', value: { delta: [-12.5, 25], page: false, shift: true } },
    { key: 'root:component', value: { delta: [4096, -4096], page: true, shift: false } },
    { key: 'root/2:7:04:combo-popup/0:1:0', value: { delta: [0, -36], page: false, shift: false } },
  ].map(action => ({ kind: 'play-scroll', path, revision: 1, ...action }));
  const sent = await viewer(1, { watch, interaction: actions[0] });
  assert.equal(sent.status, 200);
  const origin = sent.body.participants.find(({ self }) => self).liveId;
  assert.equal((await viewer(1, { watch, interaction: actions[0] })).status, 200);
  assert.equal((await viewer(2, { watch, interaction: actions[1] })).status, 200);
  assert.equal((await viewer(3, { watch, interaction: actions[2] })).status, 200);
  assert.equal((await otherTab.poll(2)).body.interactions, undefined);
  assert.deepEqual((await presenter.poll(2)).body.interactions, actions.map(action => ({ ...action, role: 'viewer', origin })));
  assert.equal((await presenter.poll(3)).body.interactions, undefined);
});

test('hosted Play keeps click modifiers and legacy press and release actions in presenter order', async (t) => {
  const { path, viewer, startPresenter } = await playPresenceFixture(t);
  const presenter = startPresenter();
  const otherTab = startPresenter();
  const shown = await presenter.publish(1, true);
  assert.equal(shown.status, 200);
  assert.equal(shown.body.playDoubleClick, true);
  assert.equal((await otherTab.publish(1, true)).status, 200);
  const watch = { id: shown.body.participants.find(({ self }) => self).liveId, version: 0 };
  const scope = { path, revision: 1 };
  const press = (key) => ({ ...scope, key, kind: 'play-press' });
  const release = (key, value) => ({ ...scope, key, kind: 'play-release', ...(value !== undefined && { value }) });
  const click = (key, value) => ({ ...scope, key, kind: 'play', ...(value !== undefined && { value }) });
  const shift = { shiftKey: true, ctrlKey: false, metaKey: false };
  const ctrl = { shiftKey: false, ctrlKey: true, metaKey: false };
  const meta = { shiftKey: false, ctrlKey: false, metaKey: true };
  const sequence = [
    press('root/0:1:0/1'), release('root/0:1:0/1', shift),
    press('root/0:1:0/2'), release('root/0:1:0/2', ctrl),
    click('root/0:1:0/3', meta),
    click('root/0:1:0/1', { shiftKey: false, ctrlKey: false, metaKey: false, button: 2 }),
    click('root/0:1:0/2', { ...shift, button: 2 }),
    press('legacy'), release('legacy', 'click'),
    press('cancel'), release('cancel'),
    click('plain'),
  ];
  let origin;
  for (const [index, interaction] of sequence.entries()) {
    const sent = await viewer(index + 1, { watch, interaction });
    assert.equal(sent.status, 200);
    origin ??= sent.body.participants.find(({ self }) => self).liveId;
  }
  assert.equal((await viewer(sequence.length, { watch, interaction: click('stale', shift) })).status, 200);
  assert.equal((await otherTab.poll(2)).body.interactions, undefined);
  assert.deepEqual((await presenter.poll(2)).body.interactions, sequence.map((action) => ({
    ...action, role: 'viewer', ...(action.kind !== 'play' && { origin }),
  })));
  assert.equal((await presenter.poll(3)).body.interactions, undefined);
});

test('hosted Play validates the exact click modifier fields and drops releases outside the watched Play scope', async (t) => {
  const { path, viewer, startPresenter, withoutCookie, outsideWorkspace } = await playPresenceFixture(t);
  const presenter = startPresenter();
  const shown = await presenter.publish(1, true);
  assert.equal(shown.status, 200);
  const watch = { id: shown.body.participants.find(({ self }) => self).liveId, version: 0 };
  const modifiers = { shiftKey: true, ctrlKey: false, metaKey: false };
  const interaction = { kind: 'play-release', key: 'root/0:1:0/1', path, revision: 1, value: modifiers };
  assertSessionRequired(await withoutCookie({ watch, interaction }));
  assert.equal((await outsideWorkspace({ watch, interaction })).status, 403);
  for (const kind of ['play', 'play-release']) {
    for (const value of [
      null, [], 'shift', {}, { shiftKey: true }, { ...modifiers, shiftKey: false },
      { ...modifiers, ctrlKey: 0 }, { ...modifiers, metaKey: 'true' }, { ...modifiers, altKey: false },
      { ...modifiers, button: 0 }, { ...modifiers, button: 1 }, { ...modifiers, button: 3 }, { ...modifiers, button: '2' },
      { button: 2 }, { ...modifiers, button: 2, ctrlKey: 0 }, { ...modifiers, button: 2, altKey: false },
      { ...modifiers, doubleClick: false }, { ...modifiers, doubleClick: 2 }, { doubleClick: true },
    ]) {
      assert.equal((await viewer(1, { watch, interaction: { ...interaction, kind, value } })).status, 400);
    }
  }
  for (const bad of [
    { ...interaction, kind: 'play-press' }, { ...interaction, kind: 'play', value: 'click' },
    { ...interaction, value: { ...modifiers, button: 2 } },
    { ...interaction, kind: 'play', value: { ...modifiers, doubleClick: true } },
    { ...interaction, value: { ...modifiers, button: 2, doubleClick: true } },
  ]) {
    assert.equal((await viewer(1, { watch, interaction: bad })).status, 400);
  }
  assert.equal((await viewer(1, { watch, interaction: { ...interaction, path: 'assets/Example/Other.xml' } })).status, 200);
  assert.equal((await viewer(2, { watch, interaction: { ...interaction, revision: 2 } })).status, 200);
  assert.equal((await presenter.poll(2)).body.interactions, undefined);
  assert.equal((await viewer(3, { watch, interaction })).status, 200);
  assert.equal((await presenter.publish(3, false)).body.interactions, undefined);
  assert.equal((await viewer(4, { watch, interaction })).status, 200);
  assert.equal((await presenter.publish(4, true)).body.interactions, undefined);
  const complete = { ...interaction, value: { shiftKey: false, ctrlKey: false, metaKey: false, doubleClick: true } };
  assert.equal((await viewer(5, { watch, interaction: complete })).status, 200);
  assert.deepEqual((await presenter.poll(5)).body.interactions?.map(({ value }) => value), [complete.value]);
});

test('hosted scroll rejects malformed actions and drops commands outside the presenter’s current Play scope', async (t) => {
  const { path, viewer, startPresenter, withoutCookie, outsideWorkspace } = await playPresenceFixture(t);
  const presenter = startPresenter();
  const published = await presenter.publish(1, true);
  assert.equal(published.status, 200);
  const watch = { id: published.body.participants.find(({ self }) => self).liveId, version: 0 };
  const value = { delta: [0, -20], page: false, shift: false };
  const interaction = { kind: 'play-scroll', key: 'root/0:1:0', path, revision: 1, value };
  assertSessionRequired(await withoutCookie({ watch, interaction }));
  assert.equal((await outsideWorkspace({ watch, interaction })).status, 403);
  for (const patch of [
    { value: { ...value, delta: [1] } },
    { value: { ...value, delta: [0, 0] } },
    { value: { ...value, delta: ['1', 0] } },
    { value: { ...value, delta: [null, 0] } },
    { value: { ...value, delta: [0, -4097] } },
    { value: { ...value, page: 'false' } },
    { value: { ...value, shift: undefined } },
    { value: { ...value, offset: 5 } },
    { key: 'not-root/0:1:0' },
    { key: 'root//0:1:0' },
    { key: 'root/' + 'a'.repeat(500) },
    { path: '../Other.xml' },
    { revision: 0 },
    { role: 'editor' },
    { origin: watch.id },
  ]) {
    assert.equal((await viewer(1, { watch, interaction: { ...interaction, ...patch } })).status, 400, JSON.stringify(patch));
  }
  assert.equal((await viewer(1, { watch, interaction: { ...interaction, path: 'assets/Example/Other.xml' } })).status, 200);
  assert.equal((await viewer(2, { watch, interaction: { ...interaction, revision: 2 } })).status, 200);
  assert.equal((await presenter.poll(2)).body.interactions, undefined);

  assert.equal((await viewer(3, { watch, interaction })).status, 200);
  const edit = await presenter.publish(3, false);
  assert.equal(edit.status, 200);
  assert.equal(edit.body.interactions, undefined);
  assert.equal((await viewer(4, { watch, interaction })).status, 200);
  const play = await presenter.publish(4, true);
  assert.equal(play.status, 200);
  assert.equal(play.body.interactions, undefined);
});

function sliderAction(path, value, key = 'root:slider') {
  return { kind: 'play-slider', path, revision: 1, key, value };
}

test('hosted slider sends only the latest adjacent sample from each viewer to the watched Play presenter', async (t) => {
  const { path, viewer, otherViewer, startPresenter } = await playPresenceFixture(t);
  const presenter = startPresenter();
  const otherTab = startPresenter();
  const shown = await presenter.publish(1, true);
  assert.equal(shown.status, 200);
  assert.equal((await otherTab.publish(1, true)).status, 200);
  const watch = { id: shown.body.participants.find(({ self }) => self).liveId, version: 0 };
  const slider = (value, key) => sliderAction(path, value, key);
  const first = await viewer(1, { watch, interaction: slider(0) });
  const next = await viewer(2, { watch, interaction: slider(.25) });
  assert.equal(first.status, 200);
  assert.equal(next.status, 200);
  const origin = first.body.participants.find(({ self }) => self).liveId;
  assert.equal((await viewer(2, { watch, interaction: slider(.99) })).status, 200);

  const second = await otherViewer(1, { watch, interaction: slider(.5) });
  assert.equal(second.status, 200);
  const secondOrigin = second.body.participants.find(({ self }) => self).liveId;
  assert.notEqual(secondOrigin, origin);
  const press = { kind: 'play-press', path, revision: 1, key: 'button' };
  const nested = slider(1, 'root/0:1:0:popup/0:1:2/0');
  for (const [index, interaction] of [slider(.75), press, slider(0), nested].entries()) {
    assert.equal((await viewer(index + 3, { watch, interaction })).status, 200);
  }
  assert.equal((await otherTab.poll(2)).body.interactions, undefined);
  assert.deepEqual((await presenter.poll(2)).body.interactions, [
    { ...slider(.25), role: 'viewer', origin },
    { ...slider(.5), role: 'viewer', origin: secondOrigin },
    ...[slider(.75), press, slider(0), nested].map((action) => ({ ...action, role: 'viewer', origin })),
  ]);
  assert.equal((await presenter.poll(3)).body.interactions, undefined);
});

test('hosted slider rejects invalid fractions and drops actions outside the watched Play scope', async (t) => {
  const { path, viewer, startPresenter, withoutCookie, outsideWorkspace } = await playPresenceFixture(t);
  const presenter = startPresenter();
  const shown = await presenter.publish(1, true);
  assert.equal(shown.status, 200);
  const watch = { id: shown.body.participants.find(({ self }) => self).liveId, version: 0 };
  const interaction = sliderAction(path, .5);
  assertSessionRequired(await withoutCookie({ watch, interaction }));
  assert.equal((await outsideWorkspace({ watch, interaction })).status, 403);
  assert.equal((await viewer(1, { interaction })).status, 400);
  for (const patch of [
    { value: -.001 }, { value: 1.001 }, { value: '.5' }, { value: null }, { value: false },
    { value: undefined }, { value: { fraction: .5 } }, { value: [.5] },
    { key: 'root:wrong' }, { key: 'root:slider/0' }, { key: 'root//0:1:0' },
    { key: 'root/' + '7'.repeat(496) }, { path: '../Other.xml' }, { revision: 0 }, { origin: watch.id },
  ]) {
    assert.equal((await viewer(1, { watch, interaction: { ...interaction, ...patch } })).status, 400, JSON.stringify(patch));
  }
  assert.equal((await viewer(1, { watch, interaction: { ...interaction, path: 'assets/Example/Other.xml' } })).status, 200);
  assert.equal((await viewer(2, { watch, interaction: { ...interaction, revision: 2 } })).status, 200);
  assert.equal((await presenter.poll(2)).body.interactions, undefined);
  assert.equal((await viewer(3, { watch, interaction })).status, 200);
  const edit = await presenter.publish(3, false);
  assert.equal(edit.status, 200);
  assert.equal(edit.body.interactions, undefined);
  assert.equal((await viewer(4, { watch, interaction })).status, 200);
  assert.equal((await presenter.publish(4, true)).body.interactions, undefined);
});

test('hosted slider keyboard steps preserve their order between coalesced pointer samples', async (t) => {
  const { path, viewer, startPresenter } = await playPresenceFixture(t);
  const presenter = startPresenter();
  const shown = await presenter.publish(1, true);
  assert.equal(shown.status, 200);
  const watch = { id: shown.body.participants.find(({ self }) => self).liveId, version: 0 };
  assert.equal((await viewer(1, { watch, interaction: sliderAction(path, 'Enter') })).status, 400);
  const values = [.1, .2, 'ArrowRight', 'ArrowRight', 'ArrowLeft', .7, .8, 'End'];
  const outgoing = [];
  for (const [index, value] of values.entries()) {
    const interaction = sliderAction(path, value);
    assert.equal(enqueueCanvasInteraction(outgoing, interaction), true);
    assert.equal((await viewer(index + 1, { watch, interaction })).status, 200);
  }
  const expected = [.2, 'ArrowRight', 'ArrowRight', 'ArrowLeft', .8, 'End'];
  assert.deepEqual(outgoing.map(({ value }) => value), expected);
  assert.deepEqual((await presenter.poll(2)).body.interactions?.map(({ value }) => value), expected);
});

function inputAction(path, value, key = 'root/0:1:0') {
  return { kind: 'play-input', path, revision: 1, key, value };
}

test('hosted input sends whole Unicode values to the watched Play presenter in per-viewer order', async (t) => {
  const { path, viewer, otherViewer, startPresenter } = await playPresenceFixture(t);
  const presenter = startPresenter();
  const otherTab = startPresenter();
  const shown = await presenter.publish(1, true);
  assert.equal(shown.status, 200);
  assert.equal((await otherTab.publish(1, true)).status, 200);
  const watch = { id: shown.body.participants.find(({ self }) => self).liveId, version: 0 };
  const input = (value, key) => inputAction(path, value, key);
  const multiline = input('İlk satır\r\nİkinci\t🎣\nSon');
  const first = await viewer(1, { watch, interaction: input('partial') });
  assert.equal(first.status, 200);
  assert.equal((await viewer(2, { watch, interaction: multiline })).status, 200);
  assert.equal((await viewer(2, { watch, interaction: input('stale') })).status, 200);
  const origin = first.body.participants.find(({ self }) => self).liveId;
  const second = input('another viewer');
  const secondResponse = await otherViewer(1, { watch, interaction: second });
  assert.equal(secondResponse.status, 200);
  const secondOrigin = secondResponse.body.participants.find(({ self }) => self).liveId;
  assert.notEqual(secondOrigin, origin);

  const beforeSlider = input('left');
  const slider = sliderAction(path, .5, beforeSlider.key);
  const beforePress = input('right');
  const keyStep = sliderAction(path, 'ArrowRight', beforeSlider.key);
  const press = { kind: 'play-press', path, revision: 1, key: 'button' };
  const final = [beforeSlider, slider, beforePress, keyStep, press, input(''), input('row', 'root/0:1:0/2/0:0:1')];
  for (const [index, interaction] of final.entries()) {
    assert.equal((await viewer(index + 3, { watch, interaction })).status, 200);
  }
  const message = (action, sender = origin) => ({ ...action, role: 'viewer', origin: sender });
  assert.equal((await otherTab.poll(2)).body.interactions, undefined);
  assert.deepEqual((await presenter.poll(2)).body.interactions, [
    message(multiline), message(second, secondOrigin), ...final.map(action => message(action)),
  ]);
  assert.equal((await presenter.poll(3)).body.interactions, undefined);
});

test('hosted input rejects invalid or oversized values and drops actions when the presenter leaves Play', async (t) => {
  const { path, viewer, startPresenter, withoutCookie, outsideWorkspace } = await playPresenceFixture(t);
  const presenter = startPresenter();
  const shown = await presenter.publish(1, true);
  assert.equal(shown.status, 200);
  const watch = { id: shown.body.participants.find(({ self }) => self).liveId, version: 0 };
  const interaction = inputAction(path, 'Gönder');
  assertSessionRequired(await withoutCookie({ watch, interaction }));
  assert.equal((await outsideWorkspace({ watch, interaction })).status, 403);
  assert.equal((await viewer(1, { interaction })).status, 400);
  assert.equal((await viewer(1, { active: false, watch, interaction })).status, 400);
  const limit = 'é'.repeat(2047);
  const escaped = '\\'.repeat(2047);
  assert.equal(Buffer.byteLength(JSON.stringify(limit)), 4096);
  assert.equal(Buffer.byteLength(JSON.stringify(escaped)), 4096);
  for (const patch of [
    { value: .5 }, { value: null }, { value: undefined }, { value: { text: 'foo' } },
    { value: 'A\u0000B' }, { value: 'A\u001bB' }, { value: '\ud800' }, { value: '\udfff' },
    { value: limit + 'x' }, { value: escaped + 'x' },
    { key: 'root:input' }, { key: 'root//0:1:0' }, { key: 'nested/0:1:0' },
    { key: 'root/' + '1'.repeat(496) }, { path: '../Other.xml' }, { revision: 0 }, { origin: watch.id },
  ]) {
    assert.equal((await viewer(1, { watch, interaction: { ...interaction, ...patch } })).status, 400, JSON.stringify(patch));
  }
  assert.equal((await viewer(1, { watch, interaction: { ...interaction, value: limit } })).status, 200);
  assert.deepEqual((await presenter.poll(2)).body.interactions?.map(({ value }) => value), [limit]);
  assert.equal((await viewer(2, { watch, interaction: { ...interaction, value: escaped } })).status, 200);
  assert.deepEqual((await presenter.poll(3)).body.interactions?.map(({ value }) => value), [escaped]);
  assert.equal((await viewer(3, { watch, interaction: { ...interaction, path: 'assets/Example/Other.xml' } })).status, 200);
  assert.equal((await viewer(4, { watch, interaction: { ...interaction, revision: 2 } })).status, 200);
  assert.equal((await presenter.poll(4)).body.interactions, undefined);
  assert.equal((await viewer(5, { watch, interaction })).status, 200);
  assert.equal((await presenter.publish(5, false)).body.interactions, undefined);
  assert.equal((await viewer(6, { watch, interaction })).status, 200);
  assert.equal((await presenter.publish(6, true)).body.interactions, undefined);
});

test('hosted input delivers focus-linked Unicode edits and restore in order alongside full text samples', async (t) => {
  const { path, viewer, startPresenter } = await playPresenceFixture(t);
  const presenter = startPresenter();
  const shown = await presenter.publish(1, true);
  assert.equal(shown.status, 200);
  const watch = { id: shown.body.participants.find(({ self }) => self).liveId, version: 0 };
  const before = inputAction(path, 'A🎣B');
  const first = inputAction(path, { before: 'A🎣B', start: 1, end: 3, text: 'ç', session: 7 });
  const second = inputAction(path, { before: 'AçB', start: 2, end: 2, text: '\t🎣\n', session: 7 });
  const restore = inputAction(path, { before: 'Aç\t🎣\nB', session: 7, restore: true });
  const last = inputAction(path, 'A🎣B!');
  const sends = [inputAction(path, 'obsolete'), before, first, second, restore, inputAction(path, 'A🎣B'), last];
  const outgoing = [];
  let origin;
  for (const [index, interaction] of sends.entries()) {
    assert.equal(enqueueCanvasInteraction(outgoing, interaction), true);
    const sent = await viewer(index + 1, { watch, interaction });
    assert.equal(sent.status, 200);
    origin ??= sent.body.participants.find(({ self }) => self).liveId;
  }
  assert.equal((await viewer(sends.length, { watch, interaction: restore })).status, 200);
  assert.deepEqual(outgoing, [before, first, second, restore, last]);
  assert.deepEqual((await presenter.poll(2)).body.interactions,
    outgoing.map((action) => ({ ...action, role: 'viewer', origin })));
  assert.equal((await presenter.poll(3)).body.interactions, undefined);
});

test('hosted anchored input validates UTF-16 boundaries, exact shape and the whole JSON value limit', async (t) => {
  const { path, viewer, startPresenter, withoutCookie, outsideWorkspace } = await playPresenceFixture(t);
  const presenter = startPresenter();
  const shown = await presenter.publish(1, true);
  assert.equal(shown.status, 200);
  const watch = { id: shown.body.participants.find(({ self }) => self).liveId, version: 0 };
  const value = { before: 'A🎣B', start: 1, end: 3, text: 'ç' };
  const interaction = inputAction(path, value);
  assertSessionRequired(await withoutCookie({ watch, interaction }));
  assert.equal((await outsideWorkspace({ watch, interaction })).status, 403);
  const empty = { before: '', start: 0, end: 0, text: '' };
  const budget = 4096 - Buffer.byteLength(JSON.stringify(empty));
  const limit = { ...empty, text: 'é'.repeat(Math.floor(budget / 2)) + 'x'.repeat(budget % 2) };
  assert.equal(Buffer.byteLength(JSON.stringify(limit)), 4096);
  for (const invalid of [
    null, [], { ...value, before: null }, { ...value, text: null }, { ...value, text: undefined },
    { ...value, start: -1 }, { ...value, start: '1' }, { ...value, start: 1.5 }, { ...value, start: 3, end: 1 },
    { ...value, start: 2 }, { ...value, end: 2 }, { ...value, end: 5 }, { ...value, end: 3.5 },
    { ...value, before: 'A\ud800B' }, { ...value, text: '\udfff' }, { ...value, text: 'A\u0000B' },
    { ...value, length: 1 }, { ...limit, text: limit.text + 'x' },
    { ...value, session: 0 }, { ...value, session: '7' }, { ...value, session: 1.5 },
    { ...value, session: Number.MAX_SAFE_INTEGER + 1 }, { ...limit, session: 7 },
    { ...empty, before: 'é'.repeat(1200), text: 'é'.repeat(850) },
  ]) {
    assert.equal((await viewer(1, { watch, interaction: inputAction(path, invalid) })).status, 400);
  }
  assert.equal((await viewer(1, { watch, interaction: inputAction(path, limit) })).status, 200);
  assert.deepEqual((await presenter.poll(2)).body.interactions?.map(({ value }) => value), [limit]);
  assert.equal((await viewer(2, { watch, interaction: { ...interaction, revision: 2 } })).status, 200);
  assert.equal((await viewer(3, { watch, interaction: { ...interaction, path: 'assets/Example/Other.xml' } })).status, 200);
  assert.equal((await presenter.poll(3)).body.interactions, undefined);
  assert.equal((await viewer(4, { watch, interaction })).status, 200);
  assert.equal((await presenter.publish(4, false)).body.interactions, undefined);
  assert.equal((await viewer(5, { watch, interaction })).status, 200);
  assert.equal((await presenter.publish(5, true)).body.interactions, undefined);
});

test('hosted input restore validates its exact session shape and stays within the current Play scope', async (t) => {
  const { path, viewer, startPresenter, withoutCookie, outsideWorkspace } = await playPresenceFixture(t);
  const presenter = startPresenter();
  const shown = await presenter.publish(1, true);
  assert.equal(shown.status, 200);
  const watch = { id: shown.body.participants.find(({ self }) => self).liveId, version: 0 };
  const restore = { before: 'A🎣B', session: 1, restore: true };
  const interaction = inputAction(path, restore);
  assertSessionRequired(await withoutCookie({ watch, interaction }));
  assert.equal((await outsideWorkspace({ watch, interaction })).status, 403);
  assert.equal((await viewer(1, { interaction })).status, 400);
  assert.equal((await viewer(1, { active: false, watch, interaction })).status, 400);
  const empty = { ...restore, before: '', session: Number.MAX_SAFE_INTEGER };
  const budget = 4096 - Buffer.byteLength(JSON.stringify(empty));
  const limit = { ...empty, before: 'é'.repeat(Math.floor(budget / 2)) + 'x'.repeat(budget % 2) };
  assert.equal(Buffer.byteLength(JSON.stringify(limit)), 4096);
  for (const invalid of [
    { ...restore, before: undefined }, { ...restore, before: null }, { ...restore, before: '\ud800' },
    { ...restore, before: 'x\u0000' }, { ...restore, session: undefined }, { ...restore, session: 0 },
    { ...restore, session: -1 }, { ...restore, session: '1' }, { ...restore, session: 1.5 },
    { ...restore, session: Number.MAX_SAFE_INTEGER + 1 }, { ...restore, restore: undefined },
    { ...restore, restore: false }, { ...restore, restore: 1 }, { ...restore, restore: 'true' },
    { ...restore, text: 'injected replacement' }, { ...restore, start: 0 }, { ...limit, before: limit.before + 'x' },
  ]) {
    assert.equal((await viewer(1, { watch, interaction: inputAction(path, invalid) })).status, 400);
  }
  assert.equal((await viewer(1, { watch, interaction: inputAction(path, limit) })).status, 200);
  assert.deepEqual((await presenter.poll(2)).body.interactions?.map(({ value }) => value), [limit]);
  assert.equal((await viewer(2, { watch, interaction: { ...interaction, revision: 2 } })).status, 200);
  assert.equal((await viewer(3, { watch, interaction: { ...interaction, path: 'assets/Example/Other.xml' } })).status, 200);
  assert.equal((await presenter.poll(3)).body.interactions, undefined);
  assert.equal((await viewer(4, { watch, interaction })).status, 200);
  assert.equal((await presenter.publish(4, false)).body.interactions, undefined);
  assert.equal((await viewer(5, { watch, interaction })).status, 200);
  assert.equal((await presenter.publish(5, true)).body.interactions, undefined);
});

test('the follower keeps Play text samples local to a target and preserves discrete actions at capacity', () => {
  const path = 'assets/Example/Page.xml';
  const input = (value) => inputAction(path, value);
  const slider = sliderAction(path, .5, input('').key);
  const press = { kind: 'play-press', path, revision: 1, key: 'button' };
  const release = { ...press, kind: 'play-release' };
  const otherTarget = [inputAction(path, 'nested', 'root/0:1:1'),
    { ...input('other revision'), revision: 2 }, inputAction('assets/Example/Other.xml', 'other path')];
  const queue = [];
  for (const action of [input('a'), input('ab'), slider, input('abc'), ...otherTarget, press, input('')]) {
    assert.equal(enqueueCanvasInteraction(queue, action), true);
  }
  assert.deepEqual(queue, [input('ab'), slider, input('abc'), ...otherTarget, press, input('')]);
  const others = Array.from({ length: 16 }, (_, index) => ({ ...press, key: 'button:' + index }));
  const edits = [input({ before: '', start: 0, end: 0, text: 'a', session: 1 }), input({ before: 'a', session: 1, restore: true })];
  const saturated = [input('old'), ...others, ...edits, slider];
  assert.equal(enqueueCanvasInteraction(saturated, input('latest')), true);
  assert.deepEqual(saturated, [...others, ...edits, slider, input('latest')]);
  assert.equal(enqueueCanvasInteraction(saturated, release), true);
  assert.deepEqual(saturated, [...others, ...edits, input('latest'), release]);
});

function dragAction(path, phase, samples, props = {}) {
  return {
    kind: 'play-scroll-drag', key: 'root/0:1:0:bar:0:grip', revision: 1, path,
    value: { id: 1, phase, samples, ...props },
  };
}

test('the follower queues only adjacent slider samples for the same target and preserves terminal actions', () => {
  const path = 'assets/Example/Page.xml';
  const slider = (value, key) => sliderAction(path, value, key);
  const press = { kind: 'play-press', path, revision: 1, key: 'button' };
  const release = { ...press, kind: 'play-release' };
  const otherPath = sliderAction('assets/Example/Other.xml', .6);
  const otherRevision = { ...slider(.7), revision: 2 };
  const nested = slider(.8, 'root/0:1:0');
  const queue = [];
  for (const action of [slider(.1), slider(.2), press, slider(.3), otherPath, otherRevision, nested, slider(.9)]) {
    assert.equal(enqueueCanvasInteraction(queue, action), true);
  }
  assert.deepEqual(queue, [slider(.2), press, slider(.3), otherPath, otherRevision, nested, slider(.9)]);

  const others = Array.from({ length: 19 }, (_, index) => ({ ...press, key: 'button:' + index }));
  const saturated = [slider(.1), ...others];
  assert.equal(enqueueCanvasInteraction(saturated, slider(.2)), true);
  assert.deepEqual(saturated, [...others, slider(.2)]);
  assert.equal(enqueueCanvasInteraction(saturated, release), true);
  assert.deepEqual(saturated, [...others, release]);
  assert.equal(enqueueCanvasInteraction(saturated, slider(.3)), false);
  assert.deepEqual(saturated, [...others, release]);
});

test('hosted Play samples share capacity and preserve anchored edits, restore and terminals in order', async (t) => {
  const { path, viewer, startPresenter } = await playPresenceFixture(t);
  const presenter = startPresenter();
  const shown = await presenter.publish(1, true);
  assert.equal(shown.status, 200);
  const watch = { id: shown.body.participants.find(({ self }) => self).liveId, version: 0 };
  const start = dragAction(path, 'start', [[0, 0, 0]], { touch: false });
  const end = dragAction(path, 'end', [[1, 0, 20]]);
  const presses = Array.from({ length: 26 }, (_, index) => ({ kind: 'play-press', path, revision: 1, key: 'button:' + index }));
  const release = { ...presses[0], kind: 'play-release' };
  const slider = (value, key) => sliderAction(path, value, key);
  const newest = inputAction(path, 'latest');
  const edits = [inputAction(path, { before: 'A', start: 1, end: 1, text: 'B', session: 1 }),
    inputAction(path, { before: 'AB', session: 1, restore: true })];
  const stream = [start, inputAction(path, 'old'), ...presses, ...edits, slider(.2), slider(.7, 'root/0:1:1'), newest, end, release];
  for (const [index, interaction] of stream.entries()) {
    assert.equal((await viewer(index + 1, { watch, interaction })).status, 200);
  }
  assert.deepEqual((await presenter.poll(2)).body.interactions?.map(({ origin, role, ...action }) => action),
    [start, ...presses, ...edits, newest, end, release]);
});

test('the follower queues adjacent drag moves as samples without crossing Play action boundaries', () => {
  const path = 'assets/Example/Page.xml';
  const drag = (phase, samples, props) => dragAction(path, phase, samples, props);
  const sample = time => [-time, time + .5, time];
  const queue = [];
  const start = drag('start', [sample(0)], { touch: true });
  const press = { path, revision: 1, kind: 'play-press', key: 'button' };
  const tail = drag('move', [sample(41)]);
  const cancellation = drag('cancel', []);
  enqueueCanvasInteraction(queue, start);
  for (let time = 1; time <= 40; time++) assert.equal(enqueueCanvasInteraction(queue, drag('move', [sample(time)])), true);
  assert.deepEqual(queue, [start, drag('move', Array.from({ length: 32 }, (_, i) => sample(i + 9)))]);
  enqueueCanvasInteraction(queue, drag('move', []));
  assert.equal(queue.at(-1).value.samples.length, 32);
  const finishing = [...queue];
  enqueueCanvasInteraction(finishing, drag('end', [sample(41)]));
  assert.deepEqual(finishing, [start, drag('end', Array.from({ length: 32 }, (_, i) => sample(i + 10)))]);
  enqueueCanvasInteraction(queue, press);
  enqueueCanvasInteraction(queue, tail);
  enqueueCanvasInteraction(queue, drag('end', [sample(42)]));
  assert.deepEqual(queue.map(({ kind, value }) => value?.phase ?? kind), ['start', 'move', 'play-press', 'end']);
  assert.deepEqual(queue.at(-1).value.samples, [sample(41), sample(42)]);
  enqueueCanvasInteraction(queue, drag('move', [sample(43)], { id: 2 }));
  enqueueCanvasInteraction(queue, drag('move', [sample(44)]));
  enqueueCanvasInteraction(queue, cancellation);
  assert.deepEqual(queue.slice(-2), [drag('move', [sample(43)], { id: 2 }), cancellation]);

  const saturated = [drag('move', [sample(1)]), ...Array(19).fill(press)];
  const release = { ...press, kind: 'play-release', value: 'click' };
  assert.equal(enqueueCanvasInteraction(saturated, drag('move', [sample(2)])), false);
  assert.equal(enqueueCanvasInteraction(saturated, release), true);
  assert.deepEqual(saturated, [...Array(19).fill(press), release]);
});

test('hosted drag keeps authenticated routing and preserves ordered terminal actions under a move burst', async (t) => {
  const { path, viewer, startPresenter } = await playPresenceFixture(t);
  const presenter = startPresenter();
  const otherTab = startPresenter();
  const published = await presenter.publish(1, true);
  assert.equal(published.status, 200);
  assert.equal((await otherTab.publish(1, true)).status, 200);
  const watch = { id: published.body.participants.find(({ self }) => self).liveId, version: 0 };
  const start = dragAction(path, 'start', [[-125.5, 250, 0]], { touch: true });
  const moves = [dragAction(path, 'move', []), ...Array.from({ length: 39 }, (_, i) =>
    dragAction(path, 'move', [[i, -i - 1, i + 1]]))];
  const clicks = Array.from({ length: 23 }, (_, i) => ({ kind: 'play', path, revision: 1, key: 'button:' + i }));
  const end = dragAction(path, 'end', [[250, -300, 41], [251, -301, 41]]);
  const release = { kind: 'play-release', path, revision: 1, key: 'button:23', value: 'click' };
  const startResponse = await viewer(1, { watch, interaction: start });
  assert.equal(startResponse.status, 200);
  const origin = startResponse.body.participants.find(({ self }) => self).liveId;
  assert.equal((await viewer(1, { watch, interaction: start })).status, 200);
  for (const [index, interaction] of [...moves, ...clicks, end, release].entries()) {
    assert.equal((await viewer(index + 2, { watch, interaction })).status, 200);
  }
  assert.equal((await otherTab.poll(2)).body.interactions, undefined);
  // Move slots are bounded; once the queue fills, only disposable samples give way.
  const expected = [start, ...moves.slice(2, 8), ...clicks, end, release].map(action => ({
    ...action, role: 'viewer', ...(action.kind !== 'play' && { origin }),
  }));
  assert.deepEqual((await presenter.poll(2)).body.interactions, expected);
  assert.equal((await presenter.poll(3)).body.interactions, undefined);
});

test('hosted drag rejects invalid gesture packets and drops them outside the watched Play scope', async (t) => {
  const { path, viewer, startPresenter, withoutCookie, outsideWorkspace } = await playPresenceFixture(t);
  const presenter = startPresenter();
  const published = await presenter.publish(1, true);
  assert.equal(published.status, 200);
  const watch = { id: published.body.participants.find(({ self }) => self).liveId, version: 0 };
  const start = dragAction(path, 'start', [[0, 0, 0]], { touch: false });
  const move = dragAction(path, 'move', [[5, -3, 2]]);
  const cancel = { ...dragAction(path, 'cancel', []), key: 'root:component:bar:1:track' };
  assertSessionRequired(await withoutCookie({ watch, interaction: start }));
  assert.equal((await outsideWorkspace({ watch, interaction: start })).status, 403);
  for (const interaction of [
    { ...start, value: { ...start.value, id: 0 } },
    { ...start, value: { ...start.value, id: Number.MAX_SAFE_INTEGER + 1 } },
    dragAction(path, 'start', [[0, 0, 0]]),
    dragAction(path, 'start', [[0, 0, 1]], { touch: true }),
    dragAction(path, 'start', [[0, 0, 0], [1, 1, 0]], { touch: true }),
    dragAction(path, 'move', [], { touch: false }),
    dragAction(path, 'move', Array(33).fill([0, 0, 0])),
    dragAction(path, 'move', [[0, 0, 2], [0, 0, 1]]),
    dragAction(path, 'move', [[0, 0, 86_400_001]]),
    dragAction(path, 'move', [[0, 0, -1]]),
    dragAction(path, 'move', [[1e7 + 1, 0, 1]]),
    dragAction(path, 'move', [[null, 0, 1]]),
    dragAction(path, 'move', [[0, 0, 1, 2]]),
    dragAction(path, 'end', []),
    dragAction(path, 'cancel', [[0, 0, 0]]),
    dragAction(path, 'other', []),
    { ...move, key: 'root//0:1:0' },
    { ...move, origin: watch.id },
    { ...move, value: { ...move.value, path } },
  ]) {
    assert.equal((await viewer(1, { watch, interaction })).status, 400, JSON.stringify(interaction));
  }
  const longPath = 'assets/Ex/' + '測'.repeat(444) + '.xml';
  const point = [-1.2345678901234567e-222, -1.2345678901234567e-222, 1.2345678901234567e-222];
  const fullPacket = { ...dragAction(longPath, 'move', Array(32).fill(point)), key: 'root/' + '4'.repeat(495) };
  assert.ok(Buffer.byteLength(JSON.stringify({ watch, interaction: fullPacket })) > 4096);
  assert.equal((await viewer(1, { watch, interaction: fullPacket })).status, 200);
  assert.equal((await viewer(2, { watch, interaction: { ...move, revision: 2 } })).status, 200);
  assert.equal((await presenter.poll(2)).body.interactions, undefined);
  assert.equal((await viewer(3, { watch, interaction: cancel })).status, 200);
  assert.deepEqual((await presenter.poll(3)).body.interactions?.map(({ key, value }) => ({ key, value })),
    [{ key: cancel.key, value: cancel.value }]);

  assert.equal((await viewer(4, { watch, interaction: start })).status, 200);
  const edit = await presenter.publish(4, false);
  assert.equal(edit.status, 200);
  assert.equal(edit.body.interactions, undefined);
  assert.equal((await viewer(5, { watch, interaction: cancel })).status, 200);
  const play = await presenter.publish(5, true);
  assert.equal(play.status, 200);
  assert.equal(play.body.interactions, undefined);
});

test('an expired launch ticket cannot create a session', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-04T10:00:00Z') });
  const bridge = createYouTrackBridge({ origin, workspaces, secret: randomBytes(32).toString('base64url') }, () => ({ id: first }));
  const { url } = bridge.launch({ ...person, projectId: 'ALARGA', role: 'editor' });
  t.mock.timers.tick(60_001);
  assert.throws(() => bridge.exchange({ headers: { origin } }, new URL(url).hash.slice(1)), { status: 403 });
});

test('YouTrack reconnect checks once per burst and restores following after verified subject rotation', async () => {
  const source = await readFile(new URL('../widgets/studio/fairy-editor.mjs', import.meta.url), 'utf8');
  const section = (start, end) => source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start)));
  const window = new EventTarget();
  const document = Object.assign(new EventTarget(), { hidden: true, querySelector: () => null });
  const controls = new Map();
  const status = [], requests = [], restored = [];
  const draft = [{ type: 'set', key: '0:1:0', attribute: 'xy', value: '31,27' }];
  const target = { workspaceId: first, peer: { id: 'presenter' } };
  const context = {
    window, document, URLSearchParams, AbortSignal, matchesYouTrackSubject, actors: new URLSearchParams(),
    busy: false, opening: false, drag: null, numberEdit: null, numberCommit: false,
    playGestures: new Set(), historicalRevision: null,
    workspace: { id: first, revision: 1 }, current: { path: 'assets/Example/Page.xml', revision: 1 },
    youTrackSubject: 'owner', youTrackProblem: new Error('Expired'), youTrackFollowTarget: target, youTrackGeneration: 1, role: 'editor',
    t: (_tr, en) => en, status: message => status.push(message),
    $(id) {
      if (!controls.has(id)) controls.set(id, new EventTarget());
      return controls.get(id);
    },
    api(url, options) {
      assert.equal(url, `/api/workspaces?workspace=${first}`);
      assert.equal(options.checkYouTrack, true);
      const request = Promise.withResolvers();
      requests.push(request);
      return request.promise;
    },
    hasOpenDrafts: () => draft.length > 0,
    refreshCatalog: () => assert.fail('an open draft must stay on its original revision'),
    openComponent: () => assert.fail('an open draft must not be reloaded'),
    rememberYouTrackSession(session) { context.youTrackSubject = session.subject; restored.push('account'); }, updateActions() {}, syncWorkspaceView() {},
    canvasPresence: { refresh: () => restored.push('presence') }, canvasNotes: { refresh: () => restored.push('notes') },
    canvasLiveView: { restoreFollow: value => { assert.equal(value, target); restored.push('follow'); } },
    queueLiveCanvas: () => restored.push('publish'),
  };
  runInNewContext([
    section('const workspacesUrl =', 'async function listWorkspaces('),
    section('let refreshingTeamRevision = false;', 'async function refreshTeamStatus('),
    `teamRevisionNotice = '${first}:2';`,
    section('$("youtrack-reconnect").addEventListener(', 'initLanguage(switchLanguage);'),
  ].join('\n'), context);

  window.dispatchEvent(new Event('online'));
  document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(requests.length, 0);
  document.hidden = false;
  document.dispatchEvent(new Event('visibilitychange'));
  for (const type of ['focus', 'online', 'pageshow']) window.dispatchEvent(new Event(type));
  assert.equal(requests.length, 1);
  assert.equal(controls.get('youtrack-reconnect').disabled, true);
  requests[0].reject(new Error('The request started before the network recovered'));
  await new Promise(setImmediate);
  assert.equal(requests.length, 2);
  requests[1].resolve({ json: async () => ({ youTrack: { subject: 'other' }, workspaces: [{ id: first, revision: 2 }] }) });
  await new Promise(setImmediate);
  assert.equal(context.youTrackProblem?.message, 'Expired');
  assert.equal(context.youTrackFollowTarget, target);
  assert.deepEqual(restored, []);
  window.dispatchEvent(new Event('focus'));
  assert.equal(requests.length, 3);
  requests[2].resolve({ json: async () => ({ youTrack: { subject: 'renewed', previousSubject: 'owner' }, workspaces: [{ id: second, revision: 2 }] }) });
  await new Promise(setImmediate);
  assert.equal(context.youTrackSubject, 'owner');
  assert.equal(context.youTrackFollowTarget, target);
  assert.deepEqual(restored, []);
  window.dispatchEvent(new Event('focus'));
  assert.equal(requests.length, 4);
  context.youTrackGeneration++;
  requests[3].resolve({ json: async () => ({ youTrack: { subject: 'renewed', previousSubject: 'owner' }, workspaces: [{ id: first, revision: 2 }] }) });
  await new Promise(setImmediate);
  assert.equal(context.youTrackSubject, 'owner');
  assert.deepEqual(restored, []);
  window.dispatchEvent(new Event('focus'));
  assert.equal(requests.length, 5);
  requests[4].resolve({ json: async () => ({ youTrack: { subject: 'renewed', previousSubject: 'owner' }, workspaces: [{ id: first, revision: 2 }] }) });
  await new Promise(setImmediate);
  assert.equal(requests.length, 5, 'successful recovery clears queued notifications');
  assert.equal(context.youTrackProblem, undefined);
  assert.equal(context.youTrackSubject, 'renewed');
  assert.equal(context.youTrackFollowTarget, undefined);
  assert.equal(context.workspace.revision, 1);
  assert.equal(context.current.revision, 1);
  assert.equal(controls.get('youtrack-reconnect').disabled, false);
  assert.deepEqual(restored, ['account', 'presence', 'follow', 'publish', 'notes']);
  assert.deepEqual(status, ['YouTrack session reconnected.', 'New team revision · R2']);
});

test('team status reads coalesce per session and cannot undo a newer visibility change', async () => {
  const source = await readFile(new URL('../widgets/studio/fairy-editor.mjs', import.meta.url), 'utf8');
  const section = (start, end) => source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start)));
  const reads = [], applied = [], permissionUpdates = [], notices = [];
  const draft = new Map([['xy', '31,27']]);
  const writeResponse = Promise.withResolvers();
  const control = { addEventListener(_type, listener) { this.click = listener; } };
  const project = (teamVisible, revision) => ({ id: first, teamVisible, revision });
  const state = {
    AbortController, AbortSignal, document: { hidden: false, querySelector: () => null },
    workspace: { ...project(true, 1), canManageView: true, role: 'editor' },
    youTrackGeneration: 1, youTrackProblem: undefined, youTrackSession: true, role: 'editor',
    canRefreshTeam: () => true, canvasNotes: { refresh() {} }, canvasLiveView: { followedCanvas: () => false },
    apiPath: (path) => '/api/workspaces/' + first + path,
    api(url, { signal }) {
      assert.equal(url, '/api/workspaces/' + first + '/view');
      const deferred = Promise.withResolvers();
      reads.push({ signal, respond: (body) => deferred.resolve({ json: async () => body }) });
      return deferred.promise;
    },
    json: () => writeResponse.promise, $: () => control, updateActions() {},
    syncWorkspaceView: (response) => applied.push(['view', response.teamVisible]),
    refreshTeamRevision: (revision) => applied.push(['revision', revision]),
    canvasPresence: { refresh: ({ roleChanged }) => permissionUpdates.push(['presence', roleChanged]) },
    finishNumberEdit() {}, finishDrag() {}, resetLiveInteractions: () => permissionUpdates.push(['reset']),
    showWorkspaceControls: () => permissionUpdates.push(['role', state.role]),
    renderTree() {}, renderStates() {}, renderInspector() {}, queueLiveCanvas: () => permissionUpdates.push(['publish']),
    draft, t: (_tr, en) => en, status: (message) => notices.push(message),
  };
  runInNewContext([
    section('let teamStatusRead, teamViewWrite;', 'const unsavedChanges ='),
    section('function repaintYouTrackPermissions(', 'const workspacesUrl ='),
    section('async function refreshTeamStatus(', 'window.setInterval(refreshTeamStatus,'),
    section('$("workspace-view").addEventListener(', '$("projects").addEventListener('),
  ].join('\n'), state);

  const old = state.refreshTeamStatus();
  await state.refreshTeamStatus();
  assert.equal(reads.length, 1, 'a slow response does not create overlapping reads');
  state.workspace = { ...state.workspace };
  state.youTrackGeneration++;
  const active = state.refreshTeamStatus();
  assert.equal(reads.length, 2);
  assert.equal(reads[0].signal.aborted, true);
  reads[0].respond(project(false, 2));
  await old;
  assert.deepEqual(applied, []);

  const toggle = control.click();
  assert.equal(reads[1].signal.aborted, true);
  await state.refreshTeamStatus();
  assert.equal(reads.length, 2, 'status polling waits for the visibility write');
  writeResponse.resolve(project(false, 3));
  await toggle;
  reads[1].respond(project(true, 2));
  await active;
  assert.deepEqual(applied, [['view', false]]);
  const next = state.refreshTeamStatus();
  reads[2].respond({ ...project(false, 3), role: 'viewer' });
  await next;
  assert.deepEqual(applied.slice(1), [['view', false], ['revision', 3]]);
  assert.equal(state.workspace.role, 'viewer');
  assert.deepEqual(permissionUpdates, [['reset'], ['presence', true], ['role', 'viewer']]);
  assert.deepEqual(notices, ['YouTrack edit access was removed.']);
  assert.equal(draft.get('xy'), '31,27');

  const restored = state.refreshTeamStatus();
  reads[3].respond({ ...project(false, 3), role: 'editor' });
  await restored;
  assert.equal(state.role, 'editor');
  assert.deepEqual(permissionUpdates.slice(3), [['presence', true], ['role', 'editor'], ['publish']]);
  assert.equal(draft.get('xy'), '31,27');
});

test('the YouTrack handler forwards only the project and user supplied by its Host API context', async () => {
  const opaqueSecret = { toString() { throw new Error('Secret must be passed directly to bearerAuth'); } };
  const exports = {};
  const url = origin + '/fairy/connect#' + 'a'.repeat(43);
  let actual;
  class Connection {
    constructor(service) { assert.equal(service, origin); }
    bearerAuth(secret) { assert.equal(secret, opaqueSecret); }
    addHeader() {}
    postSync(path, _query, body) {
      assert.equal(path, '/api/youtrack/launch');
      actual = JSON.parse(body);
      return { code: 201, json: () => ({ url }) };
    }
  }
  const script = await readFile(new URL('../backend.js', import.meta.url), 'utf8');
  runInNewContext(script, { exports, require: (name) => name.endsWith('/http') ? { Connection } : {} });
  const endpoint = exports.httpHandler.endpoints.find(({ path }) => path === 'fairySession');
  assert.equal(endpoint.scope, 'project');
  assert.ok(endpoint.permissions.includes('READ_ISSUE'));
  const project = { key: 'ALARGA' };
  endpoint.handle({
    project, settings: { fairyServiceOrigin: origin, fairyBridgeSecret: opaqueSecret },
    currentUser: { login: 'designer', ringId: 'verified-user', fullName: 'Designer',
      hasPermission(permission, scope) { assert.equal(permission, 'UPDATE_ISSUE'); assert.equal(scope, project); return false; } },
    request: { json() { throw new Error('Browser must not provide session claims'); } },
    response: { json(result) { assert.equal(result.url, url); } }
  });
  assert.deepEqual(actual, { projectId: 'ALARGA', id: 'verified-user', name: 'Designer', role: 'viewer' });
});

test('the issue handler returns the YouTrack scripting issue ID only for visible issues in the project', async () => {
  const exports = {};
  const project = { key: 'ALARGA' };
  const currentUser = {};
  const id = 'ALARGA-42';
  const url = 'https://issues.example.test/youtrack/issue/' + id;
  let issueProject = project;
  let visible = true;
  const Issue = {
    findById(value) {
      assert.equal(value, id);
      return { id, url, project: issueProject, isVisibleTo(user) { return user === currentUser && visible; } };
    }
  };
  const script = await readFile(new URL('../backend.js', import.meta.url), 'utf8');
  runInNewContext(script, { exports, require: (name) => name.endsWith('/entities') ? { Issue } : {} });
  const endpoint = exports.httpHandler.endpoints.find(({ path }) => path === 'issue');
  const invoke = () => {
    let result;
    endpoint.handle({ project, currentUser, request: { json: () => ({ id }) },
      response: { json: (value) => { result = JSON.parse(JSON.stringify(value)); } } });
    return result;
  };
  assert.deepEqual(invoke(), { issue: { id, url } });
  visible = false;
  assert.deepEqual(invoke(), { issue: null });
  visible = true;
  issueProject = { key: 'OTHER' };
  assert.deepEqual(invoke(), { issue: null });
});

test('a late YouTrack issue lookup only changes the board while its dialog is open', async (t) => {
  let lookup;
  const issue = { id: 'ALARGA-42', url: 'https://issues.example.test/youtrack/issue/ALARGA-42' };
  const mock = createHttpServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    lookup.started.resolve({ url: req.url, method: req.method, body: JSON.parse(Buffer.concat(chunks)) });
    await lookup.finish.promise;
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ issue }));
  });
  mock.listen(0, '127.0.0.1');
  await once(mock, 'listening');
  t.after(() => new Promise((resolve) => mock.close(resolve)));

  const source = await readFile(new URL('../widgets/studio/index.html', import.meta.url), 'utf8');
  const section = (start, next) => source.slice(source.indexOf(start), source.indexOf(next, source.indexOf(start)));
  const model = { issue: null };
  const dialog = { open: false, close() { this.open = false; } };
  let content;
  const showDialog = (_title, next) => {
    if (content) content.isConnected = false;
    content = next;
    content.isConnected = true;
    dialog.open = true;
  };
  const context = {
    URL, model, ui: { dialog }, showDialog, t: (_tr, english) => english,
    setTimeout, clearTimeout,
    el(tag) {
      return { tag, children: [], append(...nodes) { this.children.push(...nodes); },
        setAttribute() {}, addEventListener(_event, listener) { this.submit = listener; } };
    },
    commit(update) { Object.assign(model, update); },
    host: { async fetchApp(path, options) {
      assert.deepEqual({ scope: options.scope, method: options.method }, { scope: true, method: 'POST' });
      return (await send(mock, '/' + path, { body: options.body })).body;
    } },
  };
  runInNewContext(section('async function waitForYouTrack(', 'var widget =') + section('function normalizeIssue(', 'function normalizeComment(') +
    section('function issueDialog(', 'function shortcutDialog('), context);

  for (const action of ['dismiss', 'replace', 'keep open']) {
    lookup = { started: Promise.withResolvers(), finish: Promise.withResolvers() };
    try {
      context.issueDialog();
      const form = content;
      form.children[0].children[1].value = issue.id;
      const pending = form.submit({ preventDefault() {} });
      assert.deepEqual(await lookup.started.promise, {
        url: '/backend/issue', method: 'POST', body: { id: issue.id },
      });
      if (action !== 'keep open') dialog.close();
      if (action === 'replace') showDialog('Another dialog', {});
      lookup.finish.resolve();
      await pending;
      assert.equal(dialog.open, action === 'replace', action);
      assert.deepEqual(JSON.parse(JSON.stringify(model.issue)), action === 'keep open' ? issue : null, action);
    } finally {
      lookup.finish.resolve();
    }
  }
});

test('the project widget uses Host storage for the account preference and keeps protected drafts in its tab', async () => {
  const [html, backend] = await Promise.all([
    readFile(new URL('../widgets/studio/index.html', import.meta.url), 'utf8'),
    readFile(new URL('../backend.js', import.meta.url), 'utf8'),
  ]);
  const exports = {};
  runInNewContext(backend, { exports, require: () => ({}) });
  const endpoints = exports.httpHandler.endpoints.filter(({ path }) => path === 'document');
  const project = { key: 'ALARGA', extensionProperties: {} };
  const getName = Promise.withResolvers();
  const firstWrite = Promise.withResolvers();
  const writes = [];
  const statuses = [];
  const listeners = new Map();
  const deadlines = new Map();
  const mutations = [];
  const nameKey = 'atolye-v1:display-name:verified-id';
  let storageAccesses = 0;
  let blockWrites = false;
  let holdAcknowledgement = false;
  let nextId = 0;
  const host = {
    storage: {
      getItem(key) {
        assert.equal(key, nameKey);
        return getName.promise;
      },
      async setItem(key, value) {
        assert.equal(key, nameKey);
        writes.push(value);
        if (writes.length === 1) await firstWrite.promise;
      },
    },
    async fetchApp(path, { scope, method, body }) {
      assert.equal(path, 'backend/document');
      assert.equal(scope, true);
      if (method === 'POST' && blockWrites) throw new Error('Transient mock outage');
      const endpoint = endpoints.find((entry) => entry.method === method);
      let received;
      endpoint.handle({ project, request: { json: () => body }, response: { json: (value) => { received = value; } } });
      if (method === 'POST') {
        mutations.push(body.mutation);
        if (holdAcknowledgement) return new Promise(() => {});
      }
      return received;
    },
  };
  const context = {
    t: (_tr, english) => english, location: { pathname: '/widget', protocol: 'https:' },
    document: { hidden: false }, makeId: () => 'local-' + ++nextId, normalizeDocument: value => value,
    applyPatch: (document, patch) => ({ ...document, ...patch }),
    setTimeout(callback, delay) {
      assert.equal(delay, 10000);
      const key = Symbol();
      deadlines.set(key, callback);
      return key;
    },
    clearTimeout(key) { deadlines.delete(key); },
    window: {
      get localStorage() { storageAccesses++; throw Error('The sandbox denies localStorage'); },
      get sessionStorage() { storageAccesses++; throw Error('The sandbox denies sessionStorage'); },
      addEventListener: (name, listener) => listeners.set(name, listener),
      removeEventListener: (name, listener) => { if (listeners.get(name) === listener) listeners.delete(name); },
      setTimeout: () => 1,
      clearTimeout() {},
    },
  };
  const start = html.indexOf('function storageGet(');
  const end = html.indexOf('// public/editor/icons.mjs', start);
  assert.ok(start >= 0 && end > start);
  const deadline = html.slice(html.indexOf('async function waitForYouTrack('), html.indexOf('var widget ='));
  runInNewContext(deadline + html.slice(start, end), context);
  const widget = new context.DesignSync({
    room: 'ALARGA', sample: { name: 'Canvas', layers: [], comments: [] }, host,
    youTrackUser: { id: 'verified-id', name: 'Team Designer' }, onStatus: (state) => statuses.push(state),
    onDocument() {}, onParticipants() {},
  });
  assert.equal(widget.name, 'Team Designer');
  widget.start();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(widget.state, 'youtrack');
  widget.changeName('First label');
  widget.changeName('Latest label');
  getName.resolve('Previously stored label');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(widget.name, 'Latest label');
  assert.deepEqual(writes, ['First label']);
  firstWrite.resolve();
  await widget.nameWrite;
  assert.deepEqual(writes, ['First label', 'Latest label']);

  blockWrites = true;
  widget.enqueue({ name: 'Restricted project draft' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(widget.document.name, 'Restricted project draft');
  assert.equal(statuses.at(-1), 'unsaved');
  assert.equal(project.extensionProperties.atolyeDocument, undefined);
  const navigation = { prevented: false, preventDefault() { this.prevented = true; } };
  listeners.get('beforeunload')(navigation);
  assert.equal(navigation.prevented, true);

  blockWrites = false;
  await widget.tick();
  assert.equal(JSON.parse(project.extensionProperties.atolyeDocument).document.name, 'Restricted project draft');
  assert.equal(listeners.has('beforeunload'), false);
  assert.equal(widget.state, 'youtrack');
  assert.equal(storageAccesses, 0);
  assert.deepEqual(writes, ['First label', 'Latest label']);

  holdAcknowledgement = true;
  widget.enqueue({ name: 'Saved while connection stalled' });
  const revision = JSON.parse(project.extensionProperties.atolyeDocument).revision;
  assert.equal(deadlines.size, 1);
  [...deadlines.values()][0]();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(widget.state, 'unsaved');
  assert.equal(widget.pending.length, 1);
  holdAcknowledgement = false;
  await widget.tick();
  assert.equal(widget.state, 'youtrack');
  assert.equal(widget.pending.length, 0);
  assert.equal(JSON.parse(project.extensionProperties.atolyeDocument).revision, revision);
  assert.equal(mutations.at(-1), mutations.at(-2));
});

test('hosted ordered interaction batches validate, deduplicate lost acknowledgements and reject overflow atomically', async (t) => {
  const { path, viewer, startPresenter } = await playPresenceFixture(t);
  const presenter = startPresenter();
  await presenter.publish(1, true);
  const initial = (await viewer(1, { interactionAck: 0 })).body;
  assert.equal(initial.interactionBatch, true);
  const [target] = initial.livePeers;
  const watch = { id: target.id, version: target.version };
  const action = key => ({ kind: 'play', key: 'root/' + key, path, revision: 1 });
  let sequence = 2;
  for (const interactionBatch of [[], Array(21).fill(action('a')), [action('a'), { ...action('b'), kind: 'invalid' }],
    [{ ...action('input'), kind: 'play-input', value: '\u754c'.repeat(2100) }]]) {
    assert.equal((await viewer(sequence, { watch, interactionBatch, interactionSequence: sequence })).status, 400);
    sequence++;
  }
  assert.equal((await viewer(sequence, { watch, interaction: action('a'), interactionBatch: [action('b')], interactionSequence: sequence })).status, 400);
  sequence++;
  const first = [action('first'), action('second')];
  const id = sequence;
  assert.equal((await viewer(sequence++, { watch, interactionBatch: first, interactionSequence: id })).body.interactionSequence, id);
  assert.equal((await viewer(sequence++, { watch, interactionBatch: first, interactionSequence: id })).body.interactionSequence, id);
  const delivered = (await presenter.poll(2, { interactionAck: 0 })).body;
  assert.deepEqual(delivered.interactions.map(action => action.key), ['root/first', 'root/second']);
  assert.deepEqual((await presenter.poll(3, { interactionAck: 0 })).body.interactions, delivered.interactions);
  const fill = Array.from({ length: 20 }, (_, i) => action('fill' + i));
  assert.equal((await viewer(sequence, { watch, interactionBatch: fill, interactionSequence: sequence })).status, 200);
  sequence++;
  const overflow = Array.from({ length: 11 }, (_, i) => action('overflow' + i));
  const overflowId = sequence;
  assert.equal((await viewer(sequence++, { watch, interactionBatch: overflow, interactionSequence: overflowId })).status, 429);
  const queued = (await presenter.poll(4, { interactionAck: delivered.interactionVersion })).body;
  assert.deepEqual(queued.interactions.map(action => action.key), fill.map(action => action.key));
  await presenter.poll(5, { interactionAck: queued.interactionVersion });
  assert.equal((await viewer(sequence++, { watch, interactionBatch: overflow, interactionSequence: overflowId })).body.interactionSequence, overflowId);
  assert.deepEqual((await presenter.poll(6, { interactionAck: queued.interactionVersion })).body.interactions.map(action => action.key),
    overflow.map(action => action.key));
});

test('hosted reliable single Play commands retry after queue overflow without acknowledging a lost command', async (t) => {
  const { path, viewer, startPresenter } = await playPresenceFixture(t);
  const presenter = startPresenter();
  await presenter.publish(1, true);
  const [target] = (await viewer(1, { interactionAck: 0 })).body.livePeers;
  const watch = { id: target.id, version: target.version };
  const action = key => ({ kind: 'play', key: 'root/' + key, path, revision: 1 });
  const first = Array.from({ length: 20 }, (_, index) => action('first' + index));
  const second = Array.from({ length: 12 }, (_, index) => action('second' + index));
  assert.equal((await viewer(2, { watch, interactionBatch: first, interactionSequence: 2 })).status, 200);
  assert.equal((await viewer(3, { watch, interactionBatch: second, interactionSequence: 3 })).status, 200);
  const retry = { watch, interaction: action('retry'), interactionSequence: 4 };
  assert.equal((await viewer(4, retry)).status, 429);
  const delivery = (await presenter.poll(2, { interactionAck: 0 })).body;
  assert.deepEqual(delivery.interactions.map(({ key }) => key), [...first, ...second].map(({ key }) => key));
  assert.equal((await viewer(5, retry)).status, 429, 'unacknowledged delivery remains in the capacity budget');
  await presenter.poll(3, { interactionAck: delivery.interactionVersion });
  const accepted = await viewer(6, retry);
  assert.equal(accepted.status, 200);
  assert.equal(accepted.body.interactionSequence, 4);
  assert.equal((await viewer(7, retry)).body.interactionSequence, 4);
  const retried = (await presenter.poll(4, { interactionAck: delivery.interactionVersion })).body;
  assert.deepEqual(retried.interactions.map(({ key }) => key), ['root/retry']);
  assert.equal((await presenter.poll(5, { interactionAck: retried.interactionVersion })).body.interactions, undefined);
});

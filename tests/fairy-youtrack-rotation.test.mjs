import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { request } from 'node:http';
import test from 'node:test';
import { createServer } from '../server.mjs';
import { createYouTrackBridge } from '../lib/fairy-youtrack.mjs';

const origin = 'https://rotation.example.test';
const first = '11111111-1111-4111-8111-111111111111';
const second = '22222222-2222-4222-8222-222222222222';
const unmapped = '33333333-3333-4333-8333-333333333333';
const workspaces = { FIRST: first, SECOND: second };
const person = { id: 'same-verified-account', name: 'Same member', role: 'editor' };
const scoped = workspace => '/api/workspaces?workspace=' + encodeURIComponent(workspace);

function send(server, path, { body, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? undefined : JSON.stringify(body);
    const req = request({ hostname: '127.0.0.1', port: server.address().port, path,
      method: data === undefined ? 'GET' : 'POST', headers: { Host: new URL(origin).host,
        ...(data && { 'Content-Type': 'application/json' }), ...headers } }, res => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', part => text += part);
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: JSON.parse(text) }));
    });
    req.on('error', reject);
    req.end(data);
  });
}

async function login(server, secret, actor = person, projectId = 'FIRST', Cookie) {
  const launch = await send(server, '/api/youtrack/launch', { body: { ...actor, projectId },
    headers: { Authorization: 'Bearer ' + secret } });
  assert.equal(launch.status, 201);
  const ticket = new URL(launch.body.url).hash.slice(1);
  const exchanged = await send(server, '/api/youtrack/session', { body: { ticket },
    headers: { Origin: origin, ...(Cookie && { Cookie }) } });
  assert.equal(exchanged.status, 200);
  return exchanged.headers['set-cookie'][0].split(';')[0];
}

function oldSession(secret, actor = person) {
  const bridge = createYouTrackBridge({ origin, secret, workspaces }, () => ({}));
  const ticket = new URL(bridge.launch({ ...actor, projectId: 'FIRST' }).url).hash.slice(1);
  const cookie = bridge.exchange({ headers: { origin } }, ticket).cookie.split(';')[0];
  return { cookie, subject: bridge.authorize({ headers: { cookie } }, { workspaceId: first }).subject };
}

async function fixture(t, previous = true) {
  const secret = randomBytes(32).toString('base64url'), previousSecret = randomBytes(32).toString('base64url');
  const reads = [], writes = [];
  const server = createServer({ youTrack: { origin, secret, workspaces, ...(previous && { previousSecret }) }, store: {
    workspace: id => ({ id, name: 'Fixture', revision: 1 }),
    list: () => [first, second, unmapped].map(id => ({ id, name: 'Fixture', revision: 1 })),
    history: id => { reads.push(id); return []; },
    commit: (id, input, author) => { writes.push({ id, author, mutationId: input.mutationId }); return { applied: true, revision: 2 }; },
    close() {},
  } });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    return new Promise(resolve => server.close(resolve));
  });
  return { server, secret, previousSecret, reads, writes };
}

test('a configured previous YouTrack secret has the same validation requirements as the current secret', () => {
  const config = { origin, secret: 's'.repeat(43), workspaces };
  for (const previousSecret of [null, '', 42, 'short', ' '.repeat(40), 'a'.repeat(257), 'a'.repeat(40) + '\n']) {
    assert.throws(() => createYouTrackBridge({ ...config, previousSecret }, () => ({})));
  }
  assert.ok(createYouTrackBridge({ ...config, previousSecret: 'p'.repeat(32) }, () => ({})));
  assert.ok(createYouTrackBridge({ ...config, previousSecret: 'p'.repeat(256) }, () => ({})));
});

for (const role of ['editor', 'viewer']) test(`same-account secret rotation recovers only through scoped listing and preserves ${role} role`, async t => {
  const f = await fixture(t), actor = { ...person, role };
  const legacy = oldSession(f.previousSecret, actor);
  const Cookie = await login(f.server, f.secret, actor);
  const headers = { Cookie, 'X-Atolye-Subject': legacy.subject };
  const edit = { baseRevision: 1, mutationId: 'rotation-resume', files: [{ path: 'assets/Test/Main.xml', hash: 'a'.repeat(64),
    operations: [{ type: 'set', key: '0', attribute: 'size', value: '100,80' }] }] };
  for (const response of [
    await send(f.server, '/api/workspaces/' + first + '/history', { headers }),
    await send(f.server, '/api/workspaces/' + first + '/edits', { headers, body: edit }),
  ]) {
    assert.equal(response.status, 401);
    assert.equal(response.body.error, 'youtrack_session_required');
    assert.match(response.headers['www-authenticate'], /^AtolyeSession /);
  }
  assert.deepEqual(f.reads, []);
  assert.deepEqual(f.writes, []);
  const recovered = await send(f.server, scoped(first), { headers });
  assert.equal(recovered.status, 200);
  assert.equal(recovered.body.youTrack.previousSubject, legacy.subject);
  assert.notEqual(recovered.body.youTrack.subject, legacy.subject);
  assert.equal(recovered.body.youTrack.role, role);
  assert.deepEqual(recovered.body.workspaces.map(item => [item.id, item.role]), [[first, role]]);
  const canonical = { Cookie, 'X-Atolye-Subject': recovered.body.youTrack.subject };
  const resumed = await send(f.server, scoped(first), { headers: canonical });
  assert.equal(resumed.status, 200);
  assert.equal(Object.hasOwn(resumed.body.youTrack, 'previousSubject'), false);
  const fresh = await send(f.server, scoped(first), { headers: { Cookie } });
  assert.equal(fresh.status, 200);
  assert.equal(Object.hasOwn(fresh.body.youTrack, 'previousSubject'), false);
  assert.equal((await send(f.server, '/api/workspaces/' + first + '/history', { headers: canonical })).status, 200);
  const written = await send(f.server, '/api/workspaces/' + first + '/edits', { headers: canonical, body: edit });
  assert.equal(written.status, role === 'editor' ? 200 : 403);
  assert.equal(f.writes.length, role === 'editor' ? 1 : 0);
  assert.deepEqual(f.reads, [first]);
});

test('rotation does not revive old cookies or trust the previous secret for launch', async t => {
  const f = await fixture(t), legacy = oldSession(f.previousSecret);
  const oldCookie = await send(f.server, scoped(first), { headers: { Cookie: legacy.cookie, 'X-Atolye-Subject': legacy.subject } });
  assert.equal(oldCookie.status, 401);
  assert.equal(oldCookie.body.error, 'youtrack_session_required');
  const oldBearer = await send(f.server, '/api/youtrack/launch', { body: { ...person, projectId: 'FIRST' },
    headers: { Authorization: 'Bearer ' + f.previousSecret } });
  assert.equal(oldBearer.status, 403);
  assert.equal(oldBearer.body.error, 'forbidden');
});

test('a verified viewer grant revokes only that account and project’s outstanding editor grants', async t => {
  const f = await fixture(t);
  const oldEditor = await login(f.server, f.secret);
  const secondEditor = await login(f.server, f.secret);
  const otherProject = await login(f.server, f.secret, person, 'SECOND');
  const otherAccount = await login(f.server, f.secret, { ...person, id: 'another-verified-account' });
  const launch = role => send(f.server, '/api/youtrack/launch', { body: { ...person, role, projectId: 'FIRST' },
    headers: { Authorization: 'Bearer ' + f.secret } });
  const exchange = ({ body: { url } }) => send(f.server, '/api/youtrack/session', {
    body: { ticket: new URL(url).hash.slice(1) }, headers: { Origin: origin },
  });
  const list = (workspace, Cookie) => send(f.server, scoped(workspace), { headers: { Cookie } });
  assert.equal((await list(first, oldEditor)).body.youTrack.role, 'editor');
  const pendingEditor = await launch('editor');
  const viewer = await launch('viewer');
  assert.equal(viewer.status, 201);

  const edit = { baseRevision: 1, mutationId: 'viewer-transition', files: [{ path: 'assets/Test/Main.xml', hash: 'a'.repeat(64),
    operations: [{ type: 'set', key: '0', attribute: 'size', value: '100,80' }] }] };
  const write = Cookie => send(f.server, '/api/workspaces/' + first + '/edits', { headers: { Cookie }, body: edit });
  assert.equal((await write(oldEditor)).status, 401, 'the other browser loses editor access as soon as YouTrack verifies the new role');
  assert.equal((await write(secondEditor)).status, 401);
  assert.equal((await exchange(pendingEditor)).status, 403);
  const session = await exchange(viewer);
  assert.equal(session.status, 200);
  const viewerCookie = session.headers['set-cookie'][0].split(';')[0];
  assert.equal((await write(viewerCookie)).status, 403);
  assert.deepEqual(f.writes, []);
  const view = Cookie => send(f.server, '/api/workspaces/' + first + '/view', { headers: { Cookie } });
  assert.equal((await view(oldEditor)).status, 401);
  assert.equal((await view(viewerCookie)).body.role, 'viewer');
  assert.equal((await view(otherAccount)).body.role, 'editor');

  assert.equal((await list(first, otherAccount)).body.youTrack.role, 'editor');
  assert.equal((await list(second, otherProject)).body.youTrack.role, 'editor');
  const newerEditor = await login(f.server, f.secret);
  assert.equal((await view(newerEditor)).body.role, 'editor');
  assert.equal((await list(first, newerEditor)).body.youTrack.role, 'editor');
  assert.equal((await list(first, viewerCookie)).body.youTrack.role, 'viewer');
});

test('same-account rotation retains independent roles across authorized project workspace cookies', async t => {
  const f = await fixture(t), legacy = oldSession(f.previousSecret);
  const firstCookie = await login(f.server, f.secret);
  const secondCookie = await login(f.server, f.secret, { ...person, role: 'viewer' }, 'SECOND', firstCookie);
  const headers = { Cookie: firstCookie + '; ' + secondCookie, 'X-Atolye-Subject': legacy.subject };
  for (const [workspace, role] of [[first, 'editor'], [second, 'viewer']]) {
    const recovered = await send(f.server, scoped(workspace), { headers });
    assert.equal(recovered.status, 200);
    assert.equal(recovered.body.youTrack.role, role);
    assert.equal(recovered.body.youTrack.previousSubject, legacy.subject);
    assert.deepEqual(recovered.body.workspaces.map(item => [item.id, item.role]), [[first, 'editor'], [second, 'viewer']]);
  }
});

test('rotation rejects other accounts, unscoped/foreign workspaces and unconfigured previous subjects', async t => {
  const f = await fixture(t), legacy = oldSession(f.previousSecret), Cookie = await login(f.server, f.secret);
  const headers = { Cookie, 'X-Atolye-Subject': legacy.subject };
  for (const path of ['/api/workspaces', scoped(''), scoped(unmapped)]) {
    assert.equal((await send(f.server, path, { headers })).status, 403);
  }
  assert.equal((await send(f.server, scoped(second), { headers })).status, 401);
  const otherCookie = await login(f.server, f.secret, { ...person, id: 'different-verified-account' });
  const wrongAccount = await send(f.server, scoped(first), { headers: { ...headers, Cookie: otherCookie } });
  assert.equal(wrongAccount.status, 403);
  assert.equal(wrongAccount.body.error, 'youtrack_account_changed');
  for (const subject of ['', '0'.repeat(24), oldSession(randomBytes(32).toString('base64url')).subject]) {
    const denied = await send(f.server, scoped(first), { headers: { Cookie, 'X-Atolye-Subject': subject } });
    assert.equal(denied.status, 403);
    assert.equal(denied.body.error, 'youtrack_account_changed');
  }
  const noPrevious = await fixture(t, false), withoutAlias = await login(noPrevious.server, noPrevious.secret);
  assert.equal((await send(noPrevious.server, scoped(first), { headers: { Cookie: withoutAlias,
    'X-Atolye-Subject': oldSession(noPrevious.previousSecret).subject } })).status, 403);
  assert.deepEqual(f.reads, []);
  assert.deepEqual(f.writes, []);
});

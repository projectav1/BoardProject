import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { request } from 'node:http';
import { networkInterfaces } from 'node:os';
import test from 'node:test';
import { createLanAccess } from '../lib/fairy-lan.mjs';
import { createServer } from '../server.mjs';

const interfaces = { Ethernet: [{ address: '192.168.40.10', netmask: '255.255.255.0',
  family: 'IPv4', internal: false, cidr: '192.168.40.10/24' }] };
const basic = (password, username = 'atolye') => 'Basic ' + Buffer.from(username + ':' + password).toString('base64');
const probe = (remoteAddress = '192.168.40.11', host = '192.168.40.10:4173') => ({
  socket: { remoteAddress, localAddress: '192.168.40.10', localPort: 4173 }, headers: { host },
});

test('LAN access is scoped to an assigned private IPv4 interface, its subnet and exact Host', () => {
  const lan = createLanAccess('192.168.40.10', interfaces);
  assert.equal(lan.address, '192.168.40.10');
  assert.equal(lan.accepts(probe()), true);
  // The listener binds IPv4 explicitly; IPv6/mapped addresses are outside this mode.
  assert.equal(lan.accepts(probe('::ffff:192.168.40.11')), false);
  for (const address of ['192.168.41.11', '10.0.0.11', '127.0.0.1', '::1', '8.8.8.8']) {
    assert.equal(lan.accepts(probe(address)), false, address);
  }
  for (const host of ['attacker.example:4173', '192.168.40.11:4173', '192.168.40.10:4174',
    '192.168.40.10:4173.attacker.example', '192.168.40.10:4173@attacker.example']) {
    assert.equal(lan.accepts(probe('192.168.40.11', host)), false, host);
  }
  const forwarded = probe('10.10.10.10');
  forwarded.headers['x-forwarded-for'] = '192.168.40.11';
  forwarded.headers['x-forwarded-host'] = '192.168.40.10:4173';
  assert.equal(lan.accepts(forwarded), false);
  const wrongInterface = probe();
  wrongInterface.socket.localAddress = '192.168.40.12';
  assert.equal(lan.accepts(wrongInterface), false);
  assert.equal(createLanAccess(undefined, interfaces).address, lan.address);
  assert.throws(() => createLanAccess('192.168.40.12', interfaces));
  for (const address of ['0.0.0.0', '127.0.0.1', '8.8.8.8', '169.254.1.5', '::1']) {
    assert.throws(() => createLanAccess(address, { Test: [{ address, netmask: '255.255.255.0',
      cidr: address + '/24', family: 'IPv4', internal: false }] }), address);
  }
});

test('LAN uses the selected CIDR rather than a fixed /24 or all private addresses', () => {
  const lan = createLanAccess('10.20.16.5', { Selected: [{ address: '10.20.16.5', cidr: '10.20.16.5/20', internal: false }] });
  const accepts = remoteAddress => lan.accepts({ socket: { localAddress: lan.address, localPort: 4173, remoteAddress },
    headers: { host: lan.address + ':4173' } });
  assert.equal(accepts('10.20.31.254'), true);
  assert.equal(accepts('10.20.32.1'), false);
  assert.equal(accepts('10.20.15.254'), false);
  assert.throws(() => createLanAccess(undefined, { ...interfaces,
    Other: [{ address: '10.20.16.5', cidr: '10.20.16.5/20', internal: false }] }));
});

test('LAN password is generated per access instance and Basic requires the exact shared credentials', () => {
  const lan = createLanAccess('192.168.40.10', interfaces);
  assert.equal(typeof lan.password, 'string');
  assert.ok(lan.password.length >= 16);
  assert.notEqual(lan.password, createLanAccess('192.168.40.10', interfaces).password);
  for (const authorization of [undefined, 'Basic !!!', 'Bearer ' + lan.password,
    basic(lan.password + 'x'), basic(lan.password, 'other')]) {
    assert.equal(lan.authorized({ headers: { authorization } }), false);
  }
  assert.equal(lan.authorized({ headers: { authorization: basic(lan.password) } }), true);
});

test('LAN rejects configured source, native Editor, trusted Lua and YouTrack capabilities', () => {
  const lan = createLanAccess('192.168.40.10', interfaces);
  for (const option of [{ source: 'unopened-source' }, { editor: 'unopened-editor' },
    { trustedLuaRoot: 'unopened-lua' }, { youTrack: {} }]) {
    assert.throws(() => createServer({ lan, store: { close() {} }, ...option }));
  }
});

test('isolated actual LAN listener authenticates, checks browser origin and relays two sessions', async (t) => {
  const candidate = Object.values(networkInterfaces()).flat().find(item => item.family === 'IPv4' && !item.internal &&
    /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(item.address));
  if (!candidate) return t.skip('No assigned RFC1918 IPv4 interface available');
  const lan = createLanAccess(candidate.address);
  const id = randomUUID(), path = 'assets/Test/main.xml';
  const server = createServer({ lan, store: { close() {}, workspace: () => ({ id, revision: 1 }), file: () => ({ path }) } });
  t.after(() => { server.closeAllConnections(); return new Promise(resolve => server.close(resolve)); });
  server.listen(0, lan.address);
  await once(server, 'listening');
  const host = lan.address + ':' + server.address().port;
  const origin = 'http://' + host;
  const send = (route, headers = {}, data) => new Promise((resolve, reject) => {
    const req = request({ hostname: lan.address, port: server.address().port, path: route,
      method: data ? 'POST' : 'GET', headers: { Host: host, ...headers, ...(data && { 'Content-Type': 'application/json' }) } }, res => {
      let body = ''; res.setEncoding('utf8'); res.on('data', part => body += part);
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: body && JSON.parse(body) }));
    });
    req.on('error', reject); req.end(data && JSON.stringify(data));
  });
  const denied = await send('/api/health');
  assert.equal(denied.status, 401);
  assert.match(denied.headers['www-authenticate'], /^Basic /i);
  const auth = { Authorization: basic(lan.password) };
  assert.equal((await send('/api/health', auth)).status, 200);
  assert.equal((await send('/api/health', { ...auth, Origin: origin })).status, 200);
  for (const headers of [{ Origin: 'null' }, { Origin: 'https://attacker.example' },
    { 'Sec-Fetch-Site': 'cross-site' }, { Host: 'attacker.example' }]) {
    assert.equal((await send('/api/health', { ...auth, ...headers })).status, 403);
  }
  const route = '/api/workspaces/' + id + '/presence?' + new URLSearchParams({ path, rev: '1' });
  const presenter = randomUUID(), viewer = randomUUID();
  const scene = { root: { tag: 'component', key: '0', attrs: {}, children: [] },
    options: {}, selection: [], editing: true };
  const posted = await send(route, { ...auth, 'X-Atolye-User': 'Presenter' }, {
    session: presenter, sequence: 1, point: null, live: { version: 1, dirty: false, gesture: null, scene },
  });
  assert.equal(posted.status, 200);
  const peers = await send(route, { ...auth, 'X-Atolye-User': 'Viewer', 'X-Atolye-Role': 'viewer' }, {
    session: viewer, sequence: 1, point: null,
  });
  assert.equal(peers.status, 200);
  assert.equal(peers.body.livePeers.length, 1);
  const followed = await send(route, { ...auth, 'X-Atolye-User': 'Viewer', 'X-Atolye-Role': 'viewer' }, {
    session: viewer, sequence: 2, point: null, watch: { id: peers.body.livePeers[0].id, version: 0 },
  });
  assert.equal(followed.status, 200);
  assert.deepEqual(followed.body.liveView.scene, scene);
});

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import { createYouTrackBridge } from '../lib/fairy-youtrack.mjs';

const origin = 'https://atolye.example.test';
const url = origin + '/fairy/connect#' + 'a'.repeat(43);
const html = (await readFile(new URL('../widgets/studio/index.html', import.meta.url), 'utf8')).replaceAll('\r\n', '\n');
const deadlineSource = html.slice(html.indexOf('async function waitForYouTrack('), html.indexOf('var widget ='));
const launcherSource = deadlineSource + html.slice(html.indexOf('if (host) {\n  const launcher'), html.indexOf('if (standalone && localStudio)'));
const backendSource = await readFile(new URL('../backend.js', import.meta.url), 'utf8');

function widget(session = { url }, latency = 0) {
  let wall = 0, tick = 0, current, calls = 0, pending;
  const timers = new Map();
  class Node {
    constructor(tag, className, textContent) { Object.assign(this, { tag, className, textContent, children: [], handlers: {} }); }
    append(...nodes) { for (const node of nodes) { node.parent = this; this.children.push(node); } }
    replaceChildren(...nodes) { for (const child of this.children) child.parent = null; this.children = []; this.append(...nodes); }
    setAttribute(name, value) { this[name] = value; }
    removeAttribute(name) { delete this[name]; }
    addEventListener(type, callback) { this.handlers[type] = callback; }
    get isConnected() { return this === current || !!this.parent?.isConnected; }
    async click() { const event = { prevented: false, preventDefault() { this.prevented = true; } }; await this.handlers.click?.(event); return event; }
  }
  const launcher = new Node('button');
  const dialog = new Node('dialog');
  const el = (...args) => new Node(...args);
  runInNewContext(launcherSource, {
    host: { async fetchApp(path, options) {
      calls++;
      assert.equal(path, 'backend/fairySession');
      assert.equal(options.scope, true);
      assert.equal(options.method, 'POST');
      wall += latency; tick += latency;
      if (pending) return pending;
      return session;
    } },
    $: () => launcher, el, URL, locale: 'tr', ui: { dialog },
    t: (_tr, en) => en,
    button(label, _icon, click, className) { const node = el('button', className, label); node.addEventListener('click', click); return node; },
    showDialog(_title, content) { current = content; dialog.open = true; },
    Date: { now: () => wall }, performance: { now: () => tick },
    setTimeout(callback, delay) { const id = Symbol(); timers.set(id, { callback, delay }); return id; },
    clearTimeout(id) { timers.delete(id); },
  });
  return {
    launcher, dialog, timers, get content() { return current; }, get calls() { return calls; },
    get action() { return current.children[1]?.children[0]; },
    advance(ms, monotonic = ms) { wall += ms; tick += monotonic; },
    defer() {
      const { promise, resolve } = Promise.withResolvers();
      pending = promise;
      return (value) => { pending = undefined; resolve(value); };
    },
    close() { dialog.open = false; dialog.handlers.close?.(); },
    replace() { current = new Node('div'); },
  };
}

test('launch advertises the existing 60 second ticket duration', () => {
  const workspaceId = '11111111-1111-4111-8111-111111111111';
  const bridge = createYouTrackBridge({ origin, secret: 's'.repeat(43), workspaces: { PROJECT: workspaceId } }, () => ({}));
  assert.equal(bridge.launch({ projectId: 'PROJECT', id: 'user', name: 'User', role: 'viewer' }).expiresInMs, 60000);
});

test('backend forwards duration and remains compatible with the previous service', () => {
  for (const duration of [25000, undefined, -1, '60000', Infinity]) {
    const exports = {};
    let output;
    class Connection {
      bearerAuth() {}
      addHeader() {}
      postSync() { return { code: 201, json: () => ({ url, expiresInMs: duration }) }; }
    }
    runInNewContext(backendSource, { exports, require: () => ({ Connection }) });
    exports.httpHandler.endpoints.find(endpoint => endpoint.path === 'fairySession').handle({
      project: { key: 'PROJECT' }, settings: { fairyServiceOrigin: origin, fairyBridgeSecret: 'secret' },
      currentUser: { login: 'user', hasPermission: () => false }, response: { json: value => { output = value; } },
    });
    assert.equal(output.url, url);
    assert.equal(output.expiresInMs, duration === 25000 ? 25000 : 60000);
  }
});

test('backend canonicalizes IPv6 HTTPS origins without a workflow URL global and matches the bridge', () => {
  const variants = [
    'https://[2001:db8::10]:8443',
    ' HTTPS://[2001:0DB8:0000:0000:0000:0000:0000:0010]:08443/ ',
    'https://[0:0:0:0:0:0:0:1]:443/',
    'https://[::]',
    'https://[2001:0:0:1:0:0:1:1]',
    'https://[::ffff:192.0.2.128]:8443',
    'https://[1:2:3:4:5:6:7:8]',
    'https://ATOLYE.example.test:0443/',
  ];
  for (const configured of variants) {
    const canonical = new URL(configured.trim()).origin;
    const bridge = createYouTrackBridge({ origin: configured.trim(), secret: 's'.repeat(43),
      workspaces: { PROJECT: '11111111-1111-4111-8111-111111111111' } }, () => ({}));
    let output, requests = 0;
    const exports = {};
    class Connection {
      constructor(address) { assert.equal(address, canonical); }
      bearerAuth(secret) { assert.equal(secret, 's'.repeat(43)); }
      addHeader() {}
      postSync(path, params, body) {
        requests++;
        assert.equal(path, '/api/youtrack/launch');
        return { code: 201, json: () => bridge.launch(JSON.parse(body)) };
      }
    }
    runInNewContext(backendSource, { exports, require: () => ({ Connection }) });
    exports.httpHandler.endpoints.find(endpoint => endpoint.path === 'fairySession').handle({
      settings: { fairyServiceOrigin: configured, fairyBridgeSecret: 's'.repeat(43) }, project: { key: 'PROJECT' },
      currentUser: { login: 'user', hasPermission: () => false }, response: { json: value => { output = value; } },
    });
    assert.equal(requests, 1, configured);
    assert.equal(new URL(output.url).origin, canonical);
    assert.equal(output.expiresInMs, 60000);
  }
});

test('backend rejects malformed or non-origin IPv6 configuration and foreign launch results', () => {
  const invalid = ['http://[::1]', 'https://user@[::1]', 'https://[::1]/path', 'https://[::1]?q=1',
    'https://[::1]#hash', 'https://[::1]:0', 'https://[::1]:65536', 'https://[1:2:3]',
    'https://[1:2:3:4:5:6:7:8:9]', 'https://[1:2:3:4:5:6:7:8::]', 'https://[::1::2]',
    'https://[:::1]', 'https://[::gg]', 'https://[::ffff:192.0.2.256]', 'https://[::ffff:192.00.2.1]',
    'https://[fe80::1%25eth0]', 'https://[::1]evil.test', 'https://[::1]/@evil.test'];
  const results = ['https://[2001:db8::11]:8443/fairy/connect#' + 'a'.repeat(43),
    'https://[2001:db8::10]:8444/fairy/connect#' + 'a'.repeat(43),
    'https://[2001:db8::10]:8443.evil.test/fairy/connect#' + 'a'.repeat(43),
    'https://[2001:db8::10]:8443/fairy/connect/extra#' + 'a'.repeat(43)];
  for (const [configured, responseUrl, expected, count] of [
    ...invalid.map(value => [value, url, 'fairy_not_configured', 0]),
    ...results.map(value => ['https://[2001:db8::10]:8443', value, 'fairy_unavailable', 1]),
  ]) {
    let output, requests = 0;
    const exports = {};
    class Connection {
      bearerAuth() {} addHeader() {}
      postSync() { requests++; return { code: 201, json: () => ({ url: responseUrl }) }; }
    }
    runInNewContext(backendSource, { exports, require: () => ({ Connection }) });
    exports.httpHandler.endpoints.find(endpoint => endpoint.path === 'fairySession').handle({
      settings: { fairyServiceOrigin: configured, fairyBridgeSecret: 'secret' }, project: { key: 'PROJECT' },
      currentUser: { login: 'user', hasPermission: () => false }, response: { json: value => { output = value; } },
    });
    assert.equal(requests, count, configured);
    assert.equal(output.error, expected, configured);
  }
});

test('fresh links keep top navigation and language; timer offers preparation again', async () => {
  const f = widget({ url, expiresInMs: 30000 }, 2000);
  await f.launcher.click();
  assert.equal(f.action.href, origin + '/fairy/connect?lang=tr#' + 'a'.repeat(43));
  assert.equal(f.action.target, '_top');
  assert.equal(f.action.rel, 'noreferrer');
  assert.equal((await f.action.click()).prevented, false);
  const timer = [...f.timers.values()][0];
  assert.equal(timer.delay, 23000);
  f.advance(23000);
  timer.callback();
  assert.equal(f.action.tag, 'button');
  assert.equal(f.action.textContent, 'Prepare again');
  await f.action.click();
  assert.equal(f.calls, 2);
  assert.equal(f.action.tag, 'a');
});

test('a suspended timer cannot navigate an expired ticket, including wall clock rollback', async () => {
  for (const [wall, tick] of [[55000, 0], [-1000, 55000]]) {
    const f = widget();
    await f.launcher.click();
    const stale = f.action;
    f.advance(wall, tick);
    assert.equal((await stale.click()).prevented, true);
    assert.equal(stale.href, undefined);
    assert.equal(f.action.tag, 'button');
    assert.equal(f.timers.size, 0);
  }
});

test('latency can expire a ticket before it is offered, with old-server fallback', async () => {
  for (const session of [{ url }, { url, expiresInMs: 10000 }]) {
    const f = widget(session, session.expiresInMs ? 5000 : 55000);
    await f.launcher.click();
    assert.equal(f.action.tag, 'button');
    assert.equal(f.timers.size, 0);
  }
});

test('closing or replacing the dialog suppresses late responses and stale timers', async () => {
  for (const action of ['close', 'replace']) {
    const f = widget();
    const complete = await f.defer();
    const preparing = f.launcher.click();
    const original = f.content;
    f[action]();
    complete({ url });
    await preparing;
    assert.equal(original.children.length, 1);
    assert.equal(f.launcher.disabled, false);
    assert.equal(f.timers.size, 0);
  }
  const f = widget();
  await f.launcher.click();
  f.close();
  assert.equal(f.timers.size, 0);
});

test('a stalled launch offers a retry and discards the late ticket', async () => {
  const f = widget();
  const complete = f.defer();
  const preparing = f.launcher.click();
  const [timeout] = f.timers.values();
  assert.equal(timeout.delay, 10000);
  assert.equal(f.launcher.disabled, true);
  f.advance(timeout.delay);
  timeout.callback();
  await preparing;
  assert.equal(f.launcher.disabled, false);
  assert.equal(f.action.tag, 'button');
  assert.equal(f.timers.size, 0);
  complete({ url: origin + '/fairy/connect#' + 'b'.repeat(43) });
  await Promise.resolve();
  assert.equal(f.action.tag, 'button');
  await f.action.click();
  assert.equal(f.calls, 2);
  assert.equal(f.action.href, origin + '/fairy/connect?lang=tr#' + 'a'.repeat(43));
});

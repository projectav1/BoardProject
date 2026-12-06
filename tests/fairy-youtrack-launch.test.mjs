import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import { createYouTrackBridge } from '../lib/fairy-youtrack.mjs';

const origin = 'https://atolye.example.test';
const url = origin + '/fairy/connect#' + 'a'.repeat(43);
const html = (await readFile(new URL('../widgets/studio/index.html', import.meta.url), 'utf8')).replaceAll('\r\n', '\n');
const launcherSource = html.slice(html.indexOf('if (host) {\n  const launcher'), html.indexOf('if (standalone && localStudio)'));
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
    defer() { return new Promise(resolve => { pending = new Promise(complete => resolve(complete)); }); },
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

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

const html = await readFile(new URL('../widgets/studio/index.html', import.meta.url), 'utf8');
const bootstrap = html.slice(html.indexOf('async function waitForYouTrack('), html.indexOf('// public/editor/model.mjs'));

async function open({ embedded = true, app, widget = true, turkish = false } = {}) {
  let reloads = 0, storage = 0, registrations = 0;
  const host = {};
  const node = () => ({
    children: [], handlers: {},
    setAttribute(name, value) { this[name] = value; },
    append(...children) { this.children.push(...children); },
    replaceChildren(...children) { this.children = children; },
    addEventListener(type, callback) { this.handlers[type] = callback; },
  });
  const body = Object.assign(node(), { dataset: { transport: widget ? 'youtrack' : 'site' } });
  const window = {
    get localStorage() { storage++; throw new Error('Sandbox storage denied'); },
    get sessionStorage() { storage++; throw new Error('Sandbox storage denied'); },
  };
  window.parent = embedded ? {} : window;
  if (app) window.YTApp = { async register() {
    registrations++;
    if (app === 'reject') throw Error('Host unavailable');
    return app === 'stall' ? new Promise(() => {}) : host;
  } };
  const context = {
    window, document: { body, createElement: node },
    location: { reload() { reloads++; } },
    t: (tr, en) => turkish ? tr : en,
    initLanguage() {}, async initYouTrackLanguage() {}, started: 0,
    setTimeout(callback, delay) {
      assert.equal(delay, 10000);
      if (app === 'stall') queueMicrotask(callback);
    },
    clearTimeout() {},
    fetch() { assert.fail('Bootstrap must not fall back to a network transport'); },
  };
  await runInNewContext('(async () => {' + bootstrap + '\nstarted++; } })()', context);
  return { context, body, registrations, get reloads() { return reloads; }, get storage() { return storage; } };
}

for (const app of [undefined, 'reject', 'stall']) test(`embedded widget fails closed when Host registration is ${app ?? 'missing'}`, async () => {
  const result = await open({ app });
  assert.equal(result.context.started, 0);
  assert.equal(result.storage, 0);
  assert.equal(result.registrations, app ? 1 : 0);
  const [notice] = result.body.children;
  assert.equal(notice.role, 'alert');
  assert.equal(notice.children[1].className, 'button button-primary');
  assert.match(notice.children[0].textContent, /Unable to connect/);
  assert.equal(notice.children[1].textContent, 'Try again');
  notice.children[1].handlers.click();
  assert.equal(result.reloads, 1);
});

test('registration failure keeps the retry message localized', async () => {
  const { body } = await open({ app: 'reject', turkish: true });
  assert.equal(body.children[0].children[1].textContent, 'Yeniden dene');
});

test('registered, standalone and site modes continue into the editor', async () => {
  for (const options of [{ app: 'success' }, { embedded: false }, { widget: false }]) {
    const result = await open(options);
    assert.equal(result.context.started, 1);
    assert.deepEqual(result.body.children, []);
    assert.equal(result.storage, 0);
  }
});

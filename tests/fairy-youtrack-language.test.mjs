import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';

test('the YouTrack widget uses the explicit language, account preference or host locale in order', async (t) => {
  const studioUrl = 'https://example.test/widget';
  const preference = 'atolye-v1:language:youtrack-user';
  const app = { locale: 'tr-TR', me: { id: 'youtrack-user' } };
  const changes = [];
  const selection = {};
  const values = new Map();
  let denyHostStorage = false;
  let browserStorageAccesses = 0;
  let imports = 0;
  let nextUrl;
  let onChange;
  const host = {
    storage: {
      async getItem(key) {
        changes.push(['read', key]);
        if (denyHostStorage) throw Error('Host storage unavailable');
        return values.get(key);
      },
      async setItem(key, value) {
        changes.push(['write', key, value]);
        if (denyHostStorage) throw Error('Host storage unavailable');
        values.set(key, value);
      },
    },
  };
  Object.assign(globalThis, {
    YTApp: app,
    document: {
      documentElement: {},
      getElementById: () => selection,
      querySelectorAll: () => [],
    },
  });
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() {
      browserStorageAccesses++;
      throw new DOMException('Sandbox denies browser storage', 'SecurityError');
    },
  });
  t.after(() => {
    for (const key of ['YTApp', 'document', 'location', 'localStorage']) delete globalThis[key];
  });
  selection.addEventListener = (type, listener) => {
    assert.equal(type, 'change');
    onChange = listener;
  };

  async function open(query = '') {
    globalThis.location = new URL(studioUrl + query);
    location.replace = (target) => { nextUrl = target.href; };
    const language = await import('../widgets/studio/fairy-i18n.mjs?test=' + ++imports);
    await language.initYouTrackLanguage(host, app);
    assert.equal(document.documentElement.lang, language.locale);
    assert.equal(selection.value, language.locale);
    return language.locale;
  }

  assert.equal(await open(), 'tr');
  assert.deepEqual(changes, [['read', preference]]);
  selection.value = 'en';
  onChange();
  assert.equal(selection.disabled, true);
  await setImmediate();
  assert.equal(selection.disabled, false);
  assert.equal(values.get(preference), 'en');
  assert.equal(nextUrl, studioUrl + '?lang=en');
  assert.equal(await open(), 'en');

  changes.length = 0;
  assert.equal(await open('?lang=tr'), 'tr');
  assert.deepEqual(changes, []);
  app.me.id = 'other-user';
  assert.equal(await open(), 'tr');
  assert.deepEqual(changes, [['read', 'atolye-v1:language:other-user']]);

  denyHostStorage = true;
  assert.equal(await open('?lang=invalid'), 'tr');
  nextUrl = undefined;
  selection.value = 'en';
  onChange();
  await setImmediate();
  assert.equal(nextUrl, studioUrl + '?lang=en');
  assert.equal(browserStorageAccesses, 0);

  let completeRead;
  host.storage.getItem = () => new Promise(resolve => { completeRead = resolve; });
  assert.equal(await open(), 'tr', 'The launch UI must initialize when YouTrack storage stalls');
  completeRead('en');
  await setImmediate();
  assert.equal(selection.value, 'tr', 'Late storage must not change the initialized UI');
});

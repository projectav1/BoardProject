import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { inflateSync } from 'node:zlib';
import { openFairyStore, sha256 } from '../lib/fairy-store.mjs';
import { createServer } from '../server.mjs';

// An original two-face TrueType collection with one simple rectangular glyph in each face, A and B.
// The fixture is compressed to keep the test self-contained without system fonts or generators.
const collection = inflateSync(Buffer.from([
  'eNq9k81rE0EYxp/JrhGLta0UIwq6KakfYKtREQ9FSaI9CZZuDnrSZbPNBvJFspWkiPbUs4d68xCkJ+nBqyDYY09+',
  'HUXBo39AvYnx2d3JZpNYIxYcmJn3feadeXd2fq/jmEsQcFuEfRJQWp4/glUo0G7r5y/ejGc+AMKmet8sGVUcxDr9',
  'bfqX88XmUuJL8jjtLfZjtmXk7uobz7iu0r9iU1AfiLf0b9BP2CWnIXbcdGKOQ7RYMQ2Mevl/uH7JaFShIkr7M7tW',
  'NkqWtp5pMZ7rYqVaqTs444YrDQ6n+K0L1Dcir/m1uBSfiC+I7M9Num4K71Zq6H6DbVTGsddOPo7dG5v7DqF8c5ce',
  'Tr9cDeZOFibunOTfw9+raO2rUmmJrMzYbQKK2BFPsA8qhree3dfZOKWQ8nMoGrb74rXgfor3hop3wiRzuSuq/AOp',
  'dtsf21tBhhE8krbAWJA5gv30fFvBBI5IW0UMp6UdpXrNzaQeoHICWWlHcAg1aSuY8ihybRWzeC7tKM7hvd4sO7bl',
  'FExtvlCrO4tWfrlo1PrUmWSfoPXH+WFShY4mynBgw+JYgMk/MM+5hjr9Rap5LKMIA8NiZ5AcEqENPS98Wm/sbjR2',
  'm7uekC8SrsWpzEc+xK1QLT6lv/m/avHdq+IK833lnjWvFs96MNheLe6V8TTSe2Q87THOsf3mt4yP9zA+HjB+mGR3',
  'GD/KO3UYj7HuOoxruBNivBEwnsBawPgFvAgYn8WnLry6ZVbKuQHIfTlMua8MYC4D/8S5TttEhXruL0gPR+/Gejhm',
  'OO29J/4L79PAL2BQARI=',
].join(''), 'base64'));

const componentPath = 'assets/TypeFixture/Caption.xml';
const fontPath = 'assets/TypeFixture/fonts/Two Faces.TTC';
const registryPath = 'assets/TypeFixture/package.xml';
const component = '<component size="80,40"><displayList><text id="label" text="A" font="ui://TTCDEMO1letters"/></displayList></component>';
const registry = '<packageDescription id="TTCDEMO1" name="TypeFixture"><resources>' +
  '<component id="caption" name="Caption.xml"/><font id="letters" path="/fonts/" name="Two Faces.TTC"/>' +
  '</resources></packageDescription>';

function storedZipFile(bytes, name) {
  let header = 0;
  while (bytes.readUInt32LE(header) === 0x04034b50) {
    assert.equal(bytes.readUInt16LE(header + 8), 0);
    const size = bytes.readUInt32LE(header + 18);
    const begin = header + 30;
    const end = begin + bytes.readUInt16LE(header + 26);
    const contents = end + bytes.readUInt16LE(header + 28);
    if (bytes.toString('utf8', begin, end) === name) return bytes.subarray(contents, contents + size);
    header = contents + size;
  }
}

test('TTC resources are cataloged, served and transferred with their referring component', async (t) => {
  const temp = await realpath(tmpdir());
  const directory = await mkdtemp(join(temp, 'fairy-ttc-resource-'));
  let server;
  t.after(async () => {
    if (server?.listening) await new Promise((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
    });
    const target = await realpath(directory);
    assert.equal(dirname(target), temp);
    await rm(target, { recursive: true });
  });

  const source = join(directory, 'Source');
  await mkdir(join(source, dirname(fontPath)), { recursive: true });
  await Promise.all([
    writeFile(join(source, 'TypeFixture.fairy'), '<projectDescription id="ttcfixture" type="Unity" version="5.0"/>'),
    writeFile(join(source, registryPath), registry),
    writeFile(join(source, componentPath), component),
    writeFile(join(source, fontPath), collection),
  ]);
  const store = openFairyStore(join(directory, 'store'), { inMemory: true });
  server = createServer({ source, store });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port + '/api/workspaces';
  const imported = await fetch(base + '/import-source', { method: 'POST' });
  assert.equal(imported.status, 200);
  const original = await imported.json();
  const url = (id, action, params = {}) => base + '/' + id + '/' + action + '?' + new URLSearchParams({ rev: '1', ...params });

  async function checkCatalog(id) {
    const response = await fetch(url(id, 'catalog'));
    assert.equal(response.status, 200);
    const catalog = await response.json();
    assert.equal(catalog.counts.fonts, 1);
    assert.deepEqual(catalog.warnings, []);
    const resource = catalog.resources.find(({ kind }) => kind === 'font');
    assert.equal(resource?.path, fontPath);
    assert.equal(resource?.name, 'Two Faces.TTC');
    assert.equal(resource?.packageId + resource?.id, 'TTCDEMO1letters');
  }

  async function checkFontResponse(id) {
    const resourceUrl = url(id, 'file', { path: fontPath });
    const response = await fetch(resourceUrl);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'font/collection');
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(response.headers.get('content-disposition'), null);
    const tag = '"' + sha256(collection) + '"';
    assert.equal(response.headers.get('etag'), tag);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), collection);
    const cached = await fetch(resourceUrl, { headers: { 'If-None-Match': tag } });
    assert.equal(cached.status, 304);
  }

  await t.test('project-folder import, catalog, and source ZIP preserve the collection', async () => {
    await checkCatalog(original.id);
    const response = await fetch(url(original.id, 'export'));
    assert.equal(response.status, 200);
    const archive = Buffer.from(await response.arrayBuffer());
    assert.deepEqual(storedZipFile(archive, fontPath), collection);
    assert.deepEqual(storedZipFile(archive, registryPath), Buffer.from(registry));
  });

  await t.test('asset serving uses font/collection and keeps nosniff', async () => {
    await checkFontResponse(original.id);
  });

  await t.test('resource-package export and reimport preserve the collection and reference', async () => {
    const source = await fetch(url(original.id, 'resource-package', { path: componentPath }));
    assert.equal(source.status, 200);
    const transferred = await fetch(base + '/import-resource?name=TypeFixture.fairypackage', {
      method: 'POST', body: await source.arrayBuffer(),
    });
    assert.equal(transferred.status, 201);
    const reopened = await transferred.json();
    assert.notEqual(reopened.id, original.id);
    await checkCatalog(reopened.id);
    await checkFontResponse(reopened.id);
    const response = await fetch(url(reopened.id, 'component', { path: componentPath }));
    assert.equal(response.status, 200);
    const { root } = await response.json();
    assert.equal(root.children[0].children[0].attrs.font, 'ui://TTCDEMO1letters');
  });
});

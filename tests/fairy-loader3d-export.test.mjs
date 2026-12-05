import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { crc32 } from 'node:zlib';
import test from 'node:test';
import { createNativePublisher } from '../lib/fairy-native.mjs';
import { normalizeLegacyLoader3D } from '../lib/fairy-project.mjs';
import { openFairyStore } from '../lib/fairy-store.mjs';
import { readResourcePackage } from '../lib/fairy-transfer.mjs';
import { createServer } from '../server.mjs';

const declaration = '\uFEFF<?xml version="1.0" encoding="UTF-8"?>\r\n';
const canonical = declaration + "<component size='80,40'>\r\n  <displayList>\r\n" +
  "    <loader3D id='native' animation = 'run&amp;idle' skin=''/>'\r\n  </displayList>\r\n</component>";
const original =
  declaration + "<component size='80,40'>\r\n  <displayList>\r\n" +
  "    <!-- Example <loader3d animationName='comment'/> -->\r\n" +
  "    <loader3d id='actor'\r\n      animationName = 'run&#x09;&amp;' skinName='' >\r\n" +
  "      <gearAnimation animationName='extension'/></loader3d  >\r\n" +
  "    <loader3D id='existing' animation='' animationName='discard' skin='cat' skinName='discard'/>\r\n" +
  "    <component id='nested' src='child'><loader3d animationName='other-owner'/></component>\r\n" +
  "    <text id='caption' animationName='text'><![CDATA[<loader3d skinName='sample'/>]]></text>\r\n" +
  "  </displayList>\r\n  <misc><loader3d skinName='other-list'/></misc>\r\n</component>";
const normalized =
  declaration + "<component size='80,40'>\r\n  <displayList>\r\n" +
  "    <!-- Example <loader3d animationName='comment'/> -->\r\n" +
  "    <loader3D id='actor'\r\n      animation = 'run&#x09;&amp;' skin='' >\r\n" +
  "      <gearAnimation animationName='extension'/></loader3D  >\r\n" +
  "    <loader3D id='existing' animation='' skin='cat'/>\r\n" +
  "    <component id='nested' src='child'><loader3d animationName='other-owner'/></component>\r\n" +
  "    <text id='caption' animationName='text'><![CDATA[<loader3d skinName='sample'/>]]></text>\r\n" +
  "  </displayList>\r\n  <misc><loader3d skinName='other-list'/></misc>\r\n</component>";

function zipFiles(bytes) {
  const files = new Map();
  const end = bytes.length - 22;
  assert.equal(bytes.readUInt32LE(end), 0x06054b50);
  const directoryStart = bytes.readUInt32LE(end + 16);
  let central = directoryStart;
  for (let file = bytes.readUInt16LE(end + 10); file > 0; file--) {
    assert.equal(bytes.readUInt32LE(central), 0x02014b50);
    const size = bytes.readUInt32LE(central + 24);
    const nameLength = bytes.readUInt16LE(central + 28);
    const path = bytes.subarray(central + 46, central + 46 + nameLength).toString('utf8');
    const offset = bytes.readUInt32LE(central + 42);
    assert.equal(bytes.readUInt32LE(offset), 0x04034b50);
    assert.equal(bytes.readUInt32LE(offset + 22), size);
    assert.equal(bytes.readUInt32LE(offset + 14), bytes.readUInt32LE(central + 16));
    const start = offset + 30 + bytes.readUInt16LE(offset + 26) + bytes.readUInt16LE(offset + 28);
    const data = bytes.subarray(start, start + size);
    assert.equal(crc32(data), bytes.readUInt32LE(central + 16));
    files.set(path, data);
    central += 46 + nameLength + bytes.readUInt16LE(central + 30) + bytes.readUInt16LE(central + 32);
  }
  assert.equal(central, end);
  return files;
}

test('only direct Loader3D display objects are normalized and canonical values win', () => {
  assert.equal(normalizeLegacyLoader3D(original), normalized);
  assert.equal(normalizeLegacyLoader3D(normalized), normalized);
  assert.equal(normalizeLegacyLoader3D(canonical), canonical);
  const malformed = '<component><displayList><loader3d></displayList></component>';
  assert.equal(normalizeLegacyLoader3D(malformed), malformed);
  const registry = '<packageDescription><displayList><loader3d animationName="" /></displayList></packageDescription>';
  assert.equal(normalizeLegacyLoader3D(registry), registry);
});

test('source ZIP, Fairy package and native staging normalize legacy Loader3D without changing the source snapshot', async (t) => {
  const temp = await realpath(tmpdir());
  const root = await mkdtemp(join(temp, 'fairy-legacy-loader3d-'));
  const store = openFairyStore(root, { inMemory: true });
  const server = createServer({ store });
  t.after(async () => {
    if (server.listening) await new Promise(resolve => server.close(resolve));
    const target = await realpath(root);
    assert.equal(dirname(target), temp);
    await rm(target, { recursive: true });
  });
  const entry = 'Fixture.fairy';
  const main = 'assets/Fixture/Main.xml';
  const sibling = 'assets/Fixture/Child.xml';
  const registry = 'assets/Fixture/package.xml';
  const outside = 'notes/unregistered.xml';
  const undecodable = 'assets/Fixture/Unregistered.xml';
  const source = {
    [entry]: '<projectDescription id="project1" type="Unity" version="5.0"/>',
    [main]: original,
    [sibling]: canonical,
    [registry]: '<packageDescription id="fixture1"><resources><component id="main" name="Main.xml" exported="true"/><component id="child" name="Child.xml"/></resources></packageDescription>',
    [outside]: original,
    [undecodable]: Buffer.from([0xc0, 0x80]),
  };
  const files = Object.entries(source).map(([path, value]) => ({ path, ...store.put(Buffer.from(value)) }));
  const project = store.create({ entry, name: 'Fixture', author: 'Test', files });
  const snapshot = store.snapshot(project.id, 1);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}/api/workspaces/${project.id}`;

  const archiveResponse = await fetch(base + '/export?rev=1');
  assert.equal(archiveResponse.status, 200);
  const archive = zipFiles(Buffer.from(await archiveResponse.arrayBuffer()));
  for (const [path, value] of Object.entries(source)) {
    assert.deepEqual(archive.get(path), Buffer.from(path === main ? normalized : value), path);
  }

  const transferResponse = await fetch(base + '/resource-package?rev=1&path=' + encodeURIComponent(main));
  assert.equal(transferResponse.status, 200);
  const transfer = Buffer.from(await transferResponse.arrayBuffer());
  assert.equal(Number(transferResponse.headers.get('content-length')), transfer.length);
  const reopened = readResourcePackage(transfer, 'Fixture.fairypackage');
  assert.deepEqual(reopened.files.find(({ path }) => path.endsWith('/Main.xml')).bytes, Buffer.from(normalized));
  assert.deepEqual(reopened.files.find(({ path }) => path.endsWith('/Child.xml')).bytes, Buffer.from(canonical));

  const jobs = join(root, 'jobs');
  const publisher = createNativePublisher({ editor: process.execPath, directory: jobs }, {
    launch() {
      const fake = new EventEmitter();
      setImmediate(() => fake.emit('close', 0, null));
      return fake;
    }
  });
  const job = publisher.start({ workspaceId: project.id, revision: 1, entry, files: snapshot.files, blobPath: store.blobPath });
  let state = job;
  for (let attempt = 0; !state.finishedAt && attempt < 200; attempt++) {
    await setTimeout(10);
    state = publisher.status(job.id, project.id);
  }
  assert.equal(state.code, 'missing_output', 'legacy source reaches the mock native Editor');
  const staging = join(jobs, job.id, 'source');
  assert.deepEqual(await readFile(join(staging, 'assets/Fixture/Main.xml')), Buffer.from(normalized));
  assert.deepEqual(await readFile(join(staging, 'assets/Fixture/Child.xml')), Buffer.from(canonical));

  assert.deepEqual(store.snapshot(project.id, 1), snapshot);
  for (const record of snapshot.files) {
    assert.deepEqual(await readFile(store.blobPath(record.hash, record.size)), Buffer.from(source[record.path]));
  }
});

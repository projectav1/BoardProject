import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import test from 'node:test';
import { createNativePublisher } from '../lib/fairy-native.mjs';
import { sourceZip } from '../lib/fairy-zip.mjs';
import { createServer } from '../server.mjs';
import { imageSize } from '../widgets/studio/fairy-image-binary.mjs';

test('native staging normalizes registered TGA bytes in place and rejects invalid atlas inputs without touching source files', async t => {
  const temp = await realpath(tmpdir());
  const root = await mkdtemp(join(temp, 'fairy-native-tga-'));
  t.after(async () => {
    const target = await realpath(root);
    assert.equal(dirname(target), temp);
    await rm(target, { recursive: true });
  });
  const source = join(root, 'immutable'), directory = join(root, 'jobs');
  const imagePath = 'assets/Fixture/Icon.TGA', ignoredPath = 'assets/Fixture/Unregistered.tga';
  const registryPath = 'assets/Fixture/package.xml';
  const registry = '<packageDescription id="fixture1"><resources><image id="icon" name="Icon.TGA" path="/" exported="true" scale="9grid" scale9grid="0,0,1,1" gridTile="17"/>' +
    '<image id="alias" name="Icon.TGA" path="/"/></resources></packageDescription>';
  const tga = Buffer.alloc(18 + 2 * 4);
  tga[2] = 2; tga.writeUInt16LE(2, 12); tga.writeUInt16LE(1, 14); tga[16] = 32; tga[17] = 0x28;
  tga.set([0, 0, 255, 128, 255, 0, 0, 0], 18);
  const ignored = Buffer.from('Not a TGA; unregistered assets are not atlas inputs');
  let launches = 0;
  const publisher = createNativePublisher({ editor: process.execPath, directory }, { launch() {
    launches++;
    const child = new EventEmitter();
    setImmediate(() => child.emit('close', 0, null));
    return child;
  } });
  async function publish(bytes, revision) {
    const inputs = { 'Fixture.fairy': '<projectDescription id="fixture" type="Unity" version="5.0"/>',
      [registryPath]: registry, [imagePath]: bytes, [ignoredPath]: ignored };
    const files = await Promise.all(Object.entries(inputs).map(async ([path, value]) => {
      const filename = join(source, path);
      await mkdir(dirname(filename), { recursive: true }); await writeFile(filename, value);
      return { path, hash: path, size: Buffer.byteLength(value) };
    }));
    const started = publisher.start({ workspaceId: 'fixture', revision, entry: 'Fixture.fairy', files,
      blobPath: path => join(source, path) });
    let state = started;
    for (let count = 0; !state.finishedAt && count < 200; count++) {
      await setTimeout(10); state = publisher.status(started.id, 'fixture');
    }
    assert.ok(state.finishedAt);
    return { state, copy: join(directory, started.id, 'source') };
  }
  const valid = await publish(tga, 1);
  assert.equal(valid.state.code, 'missing_output', 'valid staged TGA reaches the test Editor');
  assert.equal(launches, 1);
  const normalized = await readFile(join(valid.copy, imagePath));
  assert.deepEqual([...normalized.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.deepEqual(imageSize(normalized, 'image/png'), [2, 1]);
  assert.deepEqual(await readFile(join(source, imagePath)), tga);
  assert.equal(await readFile(join(valid.copy, registryPath), 'utf8'), registry);
  assert.equal(await readFile(join(source, registryPath), 'utf8'), registry);
  assert.deepEqual(await readFile(join(valid.copy, ignoredPath)), ignored);
  for (const [index, bytes] of [Buffer.from('invalid'), tga.subarray(0, tga.length - 1)].entries()) {
    const invalid = await publish(bytes, index + 2);
    assert.equal(invalid.state.code, 'invalid_tga');
    assert.deepEqual(await readFile(join(source, imagePath)), bytes);
  }
  assert.equal(launches, 1, 'invalid registered atlas inputs fail before starting the Editor');
});

test('workspace listing detects only an unambiguous color space of the configured Editor', async (t) => {
  const temp = await realpath(tmpdir());
  const root = await mkdtemp(join(temp, 'fairy-native-color-space-'));
  t.after(async () => {
    const target = await realpath(root);
    assert.equal(dirname(target), temp);
    await rm(target, { recursive: true });
  });

  const editor = join(root, 'Custom Editor.exe');
  const data = join(root, 'Custom Editor_Data');
  const settings = join(data, 'globalgamemanagers');
  await mkdir(data);
  await writeFile(editor, '');
  const archive = async (name, content) => {
    const data = Buffer.from(content);
    const { stream } = sourceZip([{ path: 'globalgamemanagers', size: data.length, data }]);
    await writeFile(name, Buffer.from(await new Response(stream).arrayBuffer()));
  };
  await archive(join(data, 'linear.assets'), 'fixture linear');
  await archive(join(data, 'gamma.assets'), 'fixture gamma');
  const server = createServer({ editor, store: { list: () => [], close() {} } });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  const list = async () => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/workspaces`);
    assert.equal(response.status, 200);
    return response.json();
  };

  const unknown = { workspaces: [], nativePublish: true, nativeLua: false };
  assert.deepEqual(await list(), unknown);
  await writeFile(settings, 'fixture linear');
  assert.deepEqual(await list(), { ...unknown, nativeColorSpace: 'linear' });
  await writeFile(settings, 'fixture gamma');
  assert.deepEqual(await list(), { ...unknown, nativeColorSpace: 'gamma' });
  await writeFile(settings, 'modified build');
  assert.deepEqual(await list(), unknown);
  await writeFile(settings, 'fixture linear');
  await archive(join(data, 'gamma.assets'), 'fixture linear');
  assert.deepEqual(await list(), unknown);
});

test('native publish stages project-local FairyGUI language files and rejects external references', async (t) => {
  const temp = await realpath(tmpdir());
  const root = await mkdtemp(join(temp, 'fairy-native-i18n-'));
  t.after(async () => {
    const target = await realpath(root);
    assert.equal(dirname(target), temp);
    await rm(target, { recursive: true });
  });

  const entry = 'Fixture.fairy';
  const descriptor = '<projectDescription id="fixture" type="Unity" version="5.0"/>';
  const registry = '<packageDescription id="fixture1"><resources><component id="caption" name="Caption.xml"/></resources></packageDescription>';
  const language = 'settings/languages/en.xml';
  const otherSetting = 'settings/languages/unreferenced.xml';
  const strings = '<resources><string name="fixture1caption-label">Translated</string></resources>';
  const source = join(root, 'source');
  const directory = join(root, 'jobs');
  let count = 0;
  const publisher = createNativePublisher({ editor: process.execPath, directory }, {
    launch() {
      count++;
      const child = new EventEmitter();
      setImmediate(() => child.emit('close', 0, null));
      return child;
    }
  });

  async function publish(langFiles, revision) {
    const inputs = {
      [entry]: descriptor,
      'assets/Fixture/package.xml': registry,
      'assets/Fixture/Caption.xml': '<component size="80,40"><displayList><text id="label" text="Original"/></displayList></component>',
      'settings/i18n.json': JSON.stringify({ langFiles }),
      [language]: strings,
      [otherSetting]: strings,
    };
    const files = await Promise.all(Object.entries(inputs).map(async ([path, value]) => {
      const filename = join(source, path);
      await mkdir(dirname(filename), { recursive: true });
      await writeFile(filename, value);
      return { path, hash: path, size: Buffer.byteLength(value) };
    }));
    const job = publisher.start({ workspaceId: 'fixture', revision, entry, files, blobPath: path => join(source, path) });
    let state = job;
    for (let attempt = 0; !state.finishedAt && attempt < 200; attempt++) {
      await setTimeout(10);
      state = publisher.status(job.id, 'fixture');
    }
    assert.ok(state.finishedAt, 'staging job finished');
    return { state, copy: join(directory, job.id, 'source'), config: inputs['settings/i18n.json'] };
  }

  const local = await publish([{ name: 'English', path: language, fontName: '' }], 1);
  assert.equal(local.state.code, 'missing_output', 'the test editor starts');
  assert.equal(count, 1);
  assert.equal(await readFile(join(local.copy, language), 'utf8'), strings);
  assert.equal(await readFile(join(local.copy, 'settings/i18n.json'), 'utf8'), local.config);
  assert.equal(await readFile(join(source, 'settings/i18n.json'), 'utf8'), local.config);
  await assert.rejects(readFile(join(local.copy, otherSetting)), { code: 'ENOENT' });

  const empty = await publish([], 2);
  assert.equal(empty.state.code, 'missing_output', 'empty language settings still reach the editor');
  await assert.rejects(readFile(join(empty.copy, language)), { code: 'ENOENT' });

  const legacy = await publish([language], 3);
  assert.equal(legacy.state.code, 'missing_output');
  assert.equal(await readFile(join(legacy.copy, language), 'utf8'), strings);

  for (const [index, path] of ['../outside.xml', 'settings/languages/missing.xml'].entries()) {
    const external = await publish([{ name: 'English', path }], 4 + index);
    assert.equal(external.state.code, 'external_language_file');
  }
  assert.equal(count, 3, 'unresolved language paths never start the editor');
});

test('native publish verifies atlas files listed by the Unity descriptor', async (t) => {
  const temp = await realpath(tmpdir());
  const root = await mkdtemp(join(temp, 'fairy-native-atlas-'));
  t.after(async () => {
    const target = await realpath(root);
    assert.equal(dirname(target), temp);
    await rm(target, { recursive: true });
  });

  const entry = 'Fixture.fairy';
  const inputs = {
    [entry]: '<projectDescription id="fixture" type="Unity" version="5.0"/>',
    'assets/Fixture/package.xml': '<packageDescription id="fixture1"><resources><image id="unused" name="Unused.png"/></resources></packageDescription>',
    'assets/Fixture/Unused.png': 'raster excluded from publish',
  };
  const files = await Promise.all(Object.entries(inputs).map(async ([path, contents]) => {
    const filename = join(root, path);
    await mkdir(dirname(filename), { recursive: true });
    await writeFile(filename, contents);
    return { path, hash: path, size: Buffer.byteLength(contents) };
  }));
  const png = Buffer.from('89504e470d0a1a0a', 'hex');

  function unityDescriptor(atlasFiles) {
    const items = Buffer.alloc(2 + atlasFiles.length * 22);
    items.writeInt16BE(atlasFiles.length);
    const strings = Buffer.alloc(4);
    strings.writeInt32BE(atlasFiles.length);
    const names = atlasFiles.map((name, index) => {
      const item = 2 + index * 22;
      items.writeInt32BE(18, item);
      items[item + 4] = 4;
      items.writeUInt16BE(index, item + 11);
      return Buffer.concat([Buffer.from([0, Buffer.byteLength(name)]), Buffer.from(name)]);
    });
    const index = Buffer.from([5, 1, 0, 0, 0, 12, 0, 0, 0, 0, 0, 0]);
    index.writeUInt16BE(12 + items.length, 10);
    return Buffer.concat([
      Buffer.from('FGUI\0\0\0\x07\0\0\x08fixture1\0\x07Fixture'), Buffer.alloc(20),
      index, items, strings, ...names,
    ]);
  }

  const scenarios = [
    { atlasFiles: [], assets: {}, expected: 'success' },
    { atlasFiles: ['atlas0.png'], assets: { 'Other_atlas0.png': png }, expected: 'failed' },
    { atlasFiles: ['atlas0.png'], assets: { 'Fixture_atlas0.png': 'invalid png' }, expected: 'failed' },
    { atlasFiles: ['atlas0.png', 'atlas1.png'], assets: { 'Fixture_atlas0.png': png }, expected: 'failed' },
    { atlasFiles: ['atlas0.png', 'alternate.png'], assets: { 'Fixture_atlas0.png': png, 'Fixture_alternate.png': png }, expected: 'success' },
  ];
  for (const [index, { atlasFiles, assets, expected }] of scenarios.entries()) {
    const publisher = createNativePublisher({ editor: process.execPath, directory: join(root, 'jobs') }, {
      launch(_editor, args) {
        const child = new EventEmitter();
        const directory = args[args.indexOf('-o') + 1];
        const outputs = { 'Fixture_fui.bytes': unityDescriptor(atlasFiles), ...assets };
        Promise.all(Object.entries(outputs).map(([path, bytes]) => writeFile(join(directory, path), bytes)))
          .then(() => child.emit('close', 0, null), error => child.emit('error', error));
        return child;
      },
    });
    let state = publisher.start({ workspaceId: 'fixture', revision: index + 1, entry, files, blobPath: path => join(root, path) });
    for (let attempt = 0; !state.finishedAt && attempt < 200; attempt++) {
      await setTimeout(10);
      state = publisher.status(state.id, 'fixture');
    }
    assert.equal(state.state, expected, `atlas scenario ${index + 1}`);
    assert.equal(state.code, expected === 'success' ? null : 'missing_output');
    if (expected === 'success') assert.equal(state.atlasCount, atlasFiles.length);
  }
});

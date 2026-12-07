import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { crc32 } from 'node:zlib';
import { inspectProject, parseXml } from '../lib/fairy-project.mjs';
import { openFairyStore } from '../lib/fairy-store.mjs';
import { prepareResourcePackage, readResourcePackage, readZipMember } from '../lib/fairy-transfer.mjs';
import { sourceZip } from '../lib/fairy-zip.mjs';
import { createServer } from '../server.mjs';

test('resource package import accepts the empty native publish name alongside atlas settings', async () => {
  async function archive(publish, folder = '') {
    const contents = {
      'package.xml': '<packageDescription id="native01"><resources><component id="view" name="View.xml"/>' + folder + '</resources>' +
        publish + '</packageDescription>',
      'View.xml': '<component size="80,60"/>',
    };
    const entries = Object.entries(contents).map(([path, text]) => {
      const data = Buffer.from(text);
      return { path, data, size: data.length, crc: crc32(data) };
    });
    const chunks = [];
    for await (const chunk of sourceZip(entries, () => '').stream) chunks.push(chunk);
    return Buffer.concat(chunks);
  }
  const valid = await archive('<publish name="" maxAtlasSize="1024"/>');
  const imported = readResourcePackage(valid, 'Native.fairypackage');
  const registry = imported.files.find(({ path }) => path.endsWith('/package.xml'));
  const publish = parseXml(registry.bytes.toString('utf8')).children.find(({ tag }) => tag === 'publish');
  assert.deepEqual(publish.attrs, { name: '', maxAtlasSize: '1024' });

  for (const invalidOption of ['name="../Outside"', 'name="" path="../Outside"']) {
    const invalid = await archive('<publish ' + invalidOption + '/>');
    assert.throws(() => readResourcePackage(invalid, 'Native.fairypackage'), { status: 422 });
  }
  for (const [publish, folder] of [
    ['<publish><atlas index="1" compression="invalid"/></publish>', ''],
    ['', '<folder name="Art" id="/Another/" path="/"/>'],
    ['', '<folder name="Art" id="/../Art/" path="/../"/>'],
    ['', '<folder name="Art" id="/Art/"/><folder name="Art" id="/Art/"/>'],
  ]) {
    const invalid = await archive(publish, folder);
    assert.throws(() => readResourcePackage(invalid, 'Native.fairypackage'), { status: 422 });
  }
});

test('component transfer keeps only used image density families across mixed extensions and missing optional variants', async () => {
  const registryPath = 'assets/Density/package.xml';
  const componentPath = 'assets/Density/View.xml';
  const source = {
    'Density.fairy': '<projectDescription id="fixture" type="Unity" version="5.0"/>',
    [registryPath]: '<packageDescription id="density1"><resources>' +
      '<component id="view" name="View.xml" exported="true"/>' +
      '<image id="icon" name="Icon.png" path="/Art/" width="8" height="6" scale="9grid" scale9grid="2,1,4,4"/>' +
      '<image id="icon2" name="Icon@2x.jpg" path="/Art/" width="16" height="12"/>' +
      '<image id="icon3" name="Icon@3x.png" path="/Art/" width="24" height="18"/>' +
      '<image id="icon4" name="Icon@4x.png" path="/Art/" width="32" height="24"/>' +
      '<image id="portrait" name="Portrait.jpeg" path="/Art/" width="10" height="12"/>' +
      '<image id="portrait2" name="Portrait@2x.png" path="/Art/" width="20" height="24"/>' +
      '<image id="otherIcon" name="Icon@2x.png" path="/Other/"/>' +
      '<image id="unused" name="Unused.png" path="/Art/"/>' +
      '<image id="unused4" name="Unused@4x.png" path="/Art/"/>' +
      '</resources></packageDescription>',
    [componentPath]: '<component size="80,60"><displayList>' +
      '<image id="i" src="icon" fileName="Art/Icon.png" xy="0,0"/>' +
      '<loader id="l" url="ui://density1portrait" xy="20,0" size="20,24"/>' +
      '</displayList></component>',
    'assets/Density/Art/Icon.png': Buffer.from([0, 1, 2, 255]),
    'assets/Density/Art/Icon@2x.jpg': Buffer.from([255, 216, 255, 217]),
    'assets/Density/Art/Icon@4x.png': Buffer.from([4, 0, 255, 4]),
    'assets/Density/Art/Portrait.jpeg': Buffer.from([255, 216, 1, 217]),
    'assets/Density/Art/Portrait@2x.png': Buffer.from([2, 3, 0, 255]),
    'assets/Density/Other/Icon@2x.png': Buffer.from('wrong folder'),
    'assets/Density/Art/Unused.png': Buffer.from('unused base'),
    'assets/Density/Art/Unused@4x.png': Buffer.from('unused variant'),
  };
  const readText = path => Buffer.from(source[path]).toString('utf8');
  const catalog = await inspectProject(Object.keys(source), readText);
  catalog.settings.Publish = { include2x: false, include3x: false, include4x: false };
  const put = value => {
    const data = Buffer.from(value);
    return { data, size: data.length, crc: crc32(data) };
  };
  const transfer = await prepareResourcePackage({ path: componentPath, catalog, readText, put,
    files: Object.entries(source).map(([path, value]) => ({ path, ...put(value) })),
  });
  const expectedPaths = ['View.xml', 'Art/Icon.png', 'Art/Icon@2x.jpg', 'Art/Icon@4x.png',
    'Art/Portrait.jpeg', 'Art/Portrait@2x.png'];
  assert.deepEqual(transfer.entries.map(({ path }) => path).sort(), ['package.xml', ...expectedPaths].sort());
  const chunks = [];
  for await (const chunk of sourceZip(transfer.entries, () => '').stream) chunks.push(chunk);
  const imported = readResourcePackage(Buffer.concat(chunks), 'Density.fairypackage');
  assert.deepEqual(imported.files.map(({ path }) => path).sort(),
    ['Density.fairy', registryPath, ...expectedPaths.map(path => 'assets/Density/' + path)].sort());
  const importedRegistry = parseXml(imported.files.find(({ path }) => path === registryPath).bytes.toString('utf8'));
  const originalResources = parseXml(source[registryPath]).children[0].children;
  const expectedIds = ['view', 'icon', 'icon2', 'icon4', 'portrait', 'portrait2'];
  assert.deepEqual(importedRegistry.children[0].children.map(({ attrs }) => attrs),
    originalResources.filter(({ attrs }) => expectedIds.includes(attrs.id)).map(({ attrs }) => attrs));
  assert.deepEqual(importedRegistry.children.map(({ tag }) => tag), ['resources']);
  for (const path of expectedPaths) {
    const fullPath = 'assets/Density/' + path;
    assert.deepEqual(imported.files.find(file => file.path === fullPath).bytes, Buffer.from(source[fullPath]));
  }
});

test('component transfer closes cross-package references without colliding ids or filenames', async () => {
  const componentPath = 'assets/Main/View.xml';
  const source = {
    'Main.fairy': '<projectDescription id="fixture" type="Unity"/>',
    'assets/Main/package.xml': '<packageDescription id="main0001"><resources>' +
      '<component id="view" name="View.xml"/>' +
      '<image id="icon" name="Icon.png" path="/Art/"/>' +
      '<image id="unused" name="Unused.png"/></resources></packageDescription>',
    [componentPath]: '<component size="80,60"><displayList>' +
      '<image id="own" src="icon" fileName="Art/Icon.png"/>' +
      '<image id="shared" src="icon" pkg="shared01" fileName="Art/Icon.png"/>' +
      '<image id="vector" src="vector" pkg="shared01" fileName="Art/Vector.svg"/>' +
      '<component id="nested" src="nested" pkg="shared01" fileName="Nested.xml"/>' +
      '<loader id="named" url="ui://Shared/Icon"/>' +
      '<text id="text" text="A" font="ui://shared01font"/>' +
      '</displayList></component>',
    'assets/Main/Art/Icon.png': Buffer.from([1, 0, 255]),
    'assets/Main/Unused.png': 'unused main',
    'assets/Shared/package.xml': '<packageDescription id="shared01"><resources>' +
      '<image id="icon" name="Icon.png" path="/Art/"/>' +
      '<image id="icon2" name="Icon@2x.png" path="/Art/"/>' +
      '<image id="vector" name="Vector.svg" path="/Art/"/>' +
      '<component id="nested" name="Nested.xml"/>' +
      '<font id="font" name="Glyphs.fnt" path="/Fonts/"/>' +
      '<image id="glyph" name="LetterA.png" path="/Fonts/"/>' +
      '<image id="glyph2" name="LetterA@2x.png" path="/Fonts/"/>' +
      '<image id="unused" name="Unused.png"/></resources></packageDescription>',
    'assets/Shared/Art/Icon.png': Buffer.from([2, 0, 254]),
    'assets/Shared/Art/Icon@2x.png': Buffer.from([2, 2, 0, 254]),
    'assets/Shared/Art/Vector.svg': '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0L8 8"/></svg>',
    'assets/Shared/Fonts/Glyphs.fnt': 'info size=8\r\nchar id=65 img="glyph" xadvance=8\r\n',
    'assets/Shared/Fonts/LetterA.png': Buffer.from([1, 8, 0, 255]),
    'assets/Shared/Fonts/LetterA@2x.png': Buffer.from([2, 8, 0, 255]),
    'assets/Shared/Nested.xml': '<component><displayList>' +
      '<image id="local" src="icon" fileName="Art/Icon.png"/>' +
      '<image id="third" src="icon" pkg="third001" fileName="Art/Icon.png"/>' +
      '</displayList></component>',
    'assets/Shared/Unused.png': 'unused shared',
    'assets/Third/package.xml': '<packageDescription id="third001"><resources>' +
      '<image id="icon" name="Icon.png" path="/Art/"/>' +
      '<image id="unused" name="Unused.png"/></resources></packageDescription>',
    'assets/Third/Art/Icon.png': Buffer.from([3, 0, 253]),
    'assets/Third/Unused.png': 'unused third',
  };
  const readText = path => Buffer.from(source[path]).toString('utf8');
  const catalog = await inspectProject(Object.keys(source), readText);
  const put = value => {
    const data = Buffer.from(value);
    return { data, size: data.length, crc: crc32(data) };
  };
  const transfer = await prepareResourcePackage({ path: componentPath, catalog, readText, put,
    files: Object.entries(source).map(([path, value]) => ({ path, ...put(value) })),
  });
  const chunks = [];
  for await (const chunk of sourceZip(transfer.entries, () => '').stream) chunks.push(chunk);
  const imported = readResourcePackage(Buffer.concat(chunks), 'Main.fairypackage');
  const files = new Map(imported.files.map(({ path, bytes }) => [path, bytes]));
  const expectedAssets = new Map([
    ['Art/Icon.png', 'assets/Main/Art/Icon.png'],
    ['Dependencies/Shared/Art/Icon.png', 'assets/Shared/Art/Icon.png'],
    ['Dependencies/Shared/Art/Icon@2x.png', 'assets/Shared/Art/Icon@2x.png'],
    ['Dependencies/Shared/Art/Vector.svg', 'assets/Shared/Art/Vector.svg'],
    ['Dependencies/Shared/Fonts/LetterA.png', 'assets/Shared/Fonts/LetterA.png'],
    ['Dependencies/Shared/Fonts/LetterA@2x.png', 'assets/Shared/Fonts/LetterA@2x.png'],
    ['Dependencies/Third/Art/Icon.png', 'assets/Third/Art/Icon.png'],
  ]);
  assert.deepEqual([...files.keys()].sort(), ['Main.fairy', 'assets/Main/package.xml', componentPath,
    'assets/Main/Dependencies/Shared/Nested.xml', 'assets/Main/Dependencies/Shared/Fonts/Glyphs.fnt',
    ...[...expectedAssets.keys()].map(path => 'assets/Main/' + path)].sort());
  for (const [target, original] of expectedAssets) {
    assert.deepEqual(files.get('assets/Main/' + target), Buffer.from(source[original]), target);
  }
  const reopened = await inspectProject([...files.keys()], path => files.get(path).toString('utf8'));
  assert.equal(reopened.packages.length, 1);
  assert.deepEqual(reopened.warnings, []);
  assert.equal(reopened.resources.length, 10);
  assert.equal(new Set(reopened.resources.map(({ id }) => id)).size, reopened.resources.length);
  const byPath = new Map(reopened.resources.map(resource => [resource.path, resource]));
  const pack = reopened.packages[0];
  function assertReference(node, relative) {
    const resource = byPath.get('assets/Main/' + relative);
    assert.ok(resource, relative);
    assert.equal(node.attrs.src, resource.id);
    assert.equal(node.attrs.pkg || pack.id, pack.id);
    assert.equal(node.attrs.fileName, relative);
  }
  const view = parseXml(files.get(componentPath).toString('utf8')).children[0].children;
  assertReference(view[0], 'Art/Icon.png');
  assertReference(view[1], 'Dependencies/Shared/Art/Icon.png');
  assertReference(view[2], 'Dependencies/Shared/Art/Vector.svg');
  assertReference(view[3], 'Dependencies/Shared/Nested.xml');
  const sharedIcon = byPath.get('assets/Main/Dependencies/Shared/Art/Icon.png');
  const font = byPath.get('assets/Main/Dependencies/Shared/Fonts/Glyphs.fnt');
  const glyph = byPath.get('assets/Main/Dependencies/Shared/Fonts/LetterA.png');
  assert.equal(view[4].attrs.url, 'ui://' + pack.id + sharedIcon.id);
  assert.equal(view[5].attrs.font, 'ui://' + pack.id + font.id);
  assert.equal(files.get(font.path).toString('utf8'), 'info size=8\r\nchar id=65 img="' + glyph.id + '" xadvance=8\r\n');
  const nested = parseXml(files.get('assets/Main/Dependencies/Shared/Nested.xml').toString('utf8')).children[0].children;
  assertReference(nested[0], 'Dependencies/Shared/Art/Icon.png');
  assertReference(nested[1], 'Dependencies/Third/Art/Icon.png');
});

test('project scrollbar defaults can be created, exported and restored with the Common file revision', async (t) => {
  const temp = await realpath(tmpdir());
  const directory = await mkdtemp(join(temp, 'fairy-common-settings-'));
  const store = openFairyStore(directory, { inMemory: true });
  const server = createServer({ store });
  t.after(async () => {
    server.closeAllConnections();
    if (server.listening) await new Promise(resolve => server.close(resolve));
    const target = await realpath(directory);
    assert.equal(dirname(target), temp);
    await rm(target, { recursive: true });
  });
  const entry = 'Settings.fairy';
  const workspace = store.create({ entry, name: 'Settings', author: 'Test', files: [{
    path: entry, ...store.put(Buffer.from('<projectDescription id="settings" type="Unity" version="5.0"/>')),
  }] });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}/api/workspaces/${workspace.id}`;
  const path = 'settings/Common.json';
  const read = () => fetch(`${base}/file?path=${encodeURIComponent(path)}`);
  const write = (route, body) => fetch(`${base}/${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const settings = { fileName: 'Common', scrollBars: { defaultDisplay: 'auto', vertical: '', horizontal: '' } };
  const text = JSON.stringify(settings);
  const create = { baseRevision: 1, mutationId: 'create-common', files: [{ path, hash: null, operations: [{ type: 'replace-json', text }] }] };

  assert.equal((await read()).status, 404);
  assert.equal((await write('edits', { ...create, files: [{ ...create.files[0], path: 'settings/Other.json' }] })).status, 400);
  const response = await write('edits', create);
  assert.equal(response.status, 200);
  const saved = await response.json();
  assert.equal(saved.revision, 2);
  assert.equal((await write('edits', { ...create, mutationId: 'stale-common' })).status, 409);
  assert.deepEqual(await (await read()).json(), settings);
  const zip = await fetch(`${base}/export?rev=2`);
  assert.equal(zip.status, 200);
  assert.equal(readZipMember(Buffer.from(await zip.arrayBuffer()), path, 4096)?.toString(), text);

  const restore = async (mutationId, baseRevision, sourceRevision, hash) => write('restore', {
    mutationId, baseRevision, sourceRevision, files: [{ path, hash }],
  });
  assert.equal((await restore('undo-common', 2, 1, saved.files[0].hash)).status, 200);
  assert.equal((await read()).status, 404);
  assert.equal((await restore('redo-common', 3, 2, null)).status, 200);
  assert.deepEqual(await (await read()).json(), settings);
});

test('component transfer preserves SVG, stage sounds, folder atlases and compression options', async (t) => {
  const temp = await realpath(tmpdir());
  const directory = await mkdtemp(join(temp, 'fairy-svg-resource-'));
  const store = openFairyStore(directory, { inMemory: true });
  const server = createServer({ store });
  t.after(async () => {
    if (server.listening) await new Promise(resolve => server.close(resolve));
    const target = await realpath(directory);
    assert.equal(dirname(target), temp);
    await rm(target, { recursive: true });
  });

  const entry = 'VectorFixture.fairy';
  const registryPath = 'assets/VectorFixture/package.xml';
  const componentPath = 'assets/VectorFixture/View.xml';
  const vectorPath = 'assets/VectorFixture/Art/Nested/Vector.svg';
  const guidePath = 'assets/VectorFixture/Art/Guide.svg';
  const footerPath = 'assets/VectorFixture/RefreshFooter.xml';
  const enterPath = 'assets/VectorFixture/Enter.wav';
  const exitPath = 'assets/VectorFixture/Exit.wav';
  const wav = Buffer.from('524946462600000057415645666d74201000000001000100401f0000803e00000200100064617461020000000000', 'hex');
  const source = {
    [entry]: '<projectDescription id="fixture" type="Unity" version="5.0"/>',
    [registryPath]: '<packageDescription id="vector12"><resources><component id="view" name="View.xml" exported="true"/>' +
      '<folder id="/Art/" name="Art" path="/" atlas="2"/><folder id="/Art/Nested/" name="Nested" path="/Art/" favorite="true"/>' +
      '<folder id="/Unused/" name="Unused" path="/" atlas="1"/>' +
      '<image id="vectorImage" name="Vector.svg" path="/Art/Nested/" width="32" height="20" scale="9grid" ' +
      'scale9grid="4,5,24,10" gridTile="16" smoothing="false" duplicatePadding="true" disableTrim="true" qualityOption="custom" quality="89"/>' +
      '<image id="designGuide" name="Guide.svg" path="/Art/" width="40" height="25" atlas="0"/>' +
      '<sound id="enter" name="Enter.wav"/><sound id="exit" name="Exit.wav"/>' +
      '<component id="refreshFooter" name="RefreshFooter.xml"/></resources>' +
      '<publish path="../Publish" genCode="true" codePath="../Code" maxAtlasSize="4096" sizeOption="mof" square="true" ' +
      'rotation="false" multiPage="true" extractAlpha="false" maxAtlasIndex="10">' +
      '<atlas name="Primary" index="0"/><atlas name="Unused" index="1"/><atlas index="2" compression="true"/></publish></packageDescription>',
    [componentPath]: '<component size="40,25" designImage="ui://vector12designGuide" showSound="ui://vector12enter" hideSound="ui://vector12exit"><displayList>' +
      '<image id="shape" src="vectorImage" fileName="Art/Nested/Vector.svg" xy="4,2"/>' +
      '<list id="feed" size="32,20" overflow="scroll" ptrRes=",ui://vector12refreshFooter"/></displayList></component>',
    [vectorPath]: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="20"><rect x="1" y="1" width="30" height="18" fill="#25799f"/></svg>',
    [guidePath]: '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="25"><path d="M0 0L40 25" stroke="blue"/></svg>',
    [footerPath]: '<component size="32,12"/>',
    [enterPath]: wav,
    [exitPath]: wav,
  };
  const files = Object.entries(source).map(([path, contents]) => ({ path, ...store.put(Buffer.from(contents)) }));
  const original = store.create({ entry, name: 'VectorFixture', author: 'Test', files });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port + '/api/workspaces';

  const exported = await fetch(base + '/' + original.id + '/resource-package?path=' + encodeURIComponent(componentPath));
  assert.equal(exported.status, 200);
  const imported = await fetch(base + '/import-resource?name=VectorFixture.fairypackage', {
    method: 'POST', body: await exported.arrayBuffer(),
  });
  assert.equal(imported.status, 201);
  const reopened = await imported.json();
  const read = async path => fetch(base + '/' + reopened.id + '/file?path=' + encodeURIComponent(path));

  const vector = await read(vectorPath);
  assert.equal(vector.status, 200);
  assert.equal(vector.headers.get('content-type'), 'image/svg+xml');
  assert.equal(vector.headers.get('content-security-policy'), "sandbox; default-src 'none'");
  assert.deepEqual(Buffer.from(await vector.arrayBuffer()), Buffer.from(source[vectorPath]));
  const guide = await read(guidePath);
  assert.equal(guide.status, 200);
  assert.equal(await guide.text(), source[guidePath]);
  const footer = await read(footerPath);
  assert.equal(footer.status, 200);
  assert.equal(await footer.text(), source[footerPath]);
  for (const path of [enterPath, exitPath]) {
    const sound = await read(path);
    assert.equal(sound.status, 200);
    assert.deepEqual(Buffer.from(await sound.arrayBuffer()), wav);
  }
  const registry = parseXml(await (await read(registryPath)).text());
  assert.equal(registry.attrs.id, 'vector12');
  assert.deepEqual(registry.children[0].children.map(({ tag, attrs }) => [tag, attrs]),
    parseXml(source[registryPath]).children[0].children.filter(({ attrs }) => attrs.id !== '/Unused/').map(({ tag, attrs }) => [tag, attrs]));
  const published = registry.children.find(({ tag }) => tag === 'publish');
  assert.deepEqual(published.attrs, {
    maxAtlasSize: '4096', sizeOption: 'mof', square: 'true', rotation: 'false', multiPage: 'true',
    extractAlpha: 'false', maxAtlasIndex: '10',
  });
  assert.deepEqual(published.children.map(({ attrs }) => attrs), [{ name: 'Primary', index: '0' }, { index: '2', compression: 'true' }]);
  assert.equal(await (await read(componentPath)).text(), source[componentPath]);
});

test('skeleton catalog uses same-package requirements and prefers matching branch overrides', async () => {
  const source = {
    'Project.fairy': '<projectDescription id="fixture" type="Unity"/>',
    'assets/Models/package.xml': '<packageDescription id="models12"><resources>' +
      '<spine id="rig" name="hero.skel" require="atlas,skin" atlasNames="hero"/>' +
      '<misc id="atlas" name="hero.atlas"/><image id="skin" name="hero.png"/></resources></packageDescription>',
    'assets_alt/Models/package_branch.xml': '<packageDescription><resources>' +
      '<spine id="rig" name="hero.skel" require="atlas,skin,external" atlasNames="hero"/>' +
      '<image id="skin" name="alt.png"/></resources></packageDescription>',
    'assets/Related/package.xml': '<packageDescription id="related1"><resources>' +
      '<image id="external" name="other.png"/></resources></packageDescription>',
    'assets/Models/hero.skel': '', 'assets/Models/hero.atlas': '', 'assets/Models/hero.png': '',
    'assets_alt/Models/hero.skel': '', 'assets_alt/Models/alt.png': '', 'assets/Related/other.png': '',
  };
  const catalog = await inspectProject(Object.keys(source), path => source[path]);
  const rigs = catalog.resources.filter(({ kind }) => kind === 'spine');
  assert.deepEqual(rigs.map(({ dependencies }) => dependencies), [
    ['assets/Models/hero.atlas', 'assets/Models/hero.png'],
    ['assets/Models/hero.atlas', 'assets_alt/Models/alt.png'],
  ]);
  assert.deepEqual(catalog.warnings.map(({ code, path }) => [code, path]), [
    ['unresolved-skeleton-dependency', 'assets_alt/Models/hero.skel'],
  ]);
});

test('component transfer preserves Spine and DragonBones dependency closure and validates atlas file links', async (t) => {
  const temp = await realpath(tmpdir());
  const directory = await mkdtemp(join(temp, 'fairy-skeleton-resource-'));
  const store = openFairyStore(directory, { inMemory: true });
  t.after(async () => {
    const target = await realpath(directory);
    assert.equal(dirname(target), temp);
    await rm(target, { recursive: true });
  });
  const path = 'assets/Models/View.xml';
  const spineAtlas = 'assets/Models/Spine/actor.atlas';
  const dragonAtlas = 'assets/Models/Dragon/dragon_tex.json';
  const source = {
    'Models.fairy': '<projectDescription id="fixture" type="Unity"/>',
    'assets/Models/package.xml': '<packageDescription id="models12"><resources>' +
      '<component id="view" name="View.xml"/>' +
      '<spine id="actor" name="actor.json" path="/Spine/" width="200" height="150" anchor="30,60" require="atlas,sp1,sp2" atlasNames="actor"/>' +
      '<misc id="atlas" name="actor.atlas" path="/Spine/"/>' +
      '<image id="sp1" name="one.png"/><image id="sp2" name="two.png" path="/Spine/pages/"/>' +
      '<dragonbones id="dragon" name="dragon_ske.dbbin" path="/Dragon/" require="dba,dbi"/>' +
      '<misc id="dba" name="dragon_tex.json" path="/Dragon/"/><image id="dbi" name="dragon.png" path="/Dragon/"/>' +
      '<image id="unused" name="Unused.png"/></resources></packageDescription>',
    [path]: '<component><displayList><loader3D url="ui://models12actor"/><loader3D url="ui://Models/dragon_ske"/></displayList></component>',
    'assets/Models/Spine/actor.json': '{"skeleton":{"spine":"4.2"}}',
    [spineAtlas]: '../one.png\nsize: 8, 8\narmor/helmet\nbounds: 0, 0, 8, 8\n\n./pages/two.png\nsize: 8, 8',
    'assets/Models/one.png': 'PNG1',
    'assets/Models/Spine/pages/two.png': 'PNG2',
    'assets/Models/Dragon/dragon_ske.dbbin': Buffer.from([0x44, 0x42, 0x44, 0x54, 0xfe, 0x80]),
    [dragonAtlas]: '{"imagePath":"dragon.png","SubTexture":[]}',
    'assets/Models/Dragon/dragon.png': 'PNG3',
    'assets/Models/Unused.png': 'Unused',
  };
  const bytes = value => Buffer.from(value);
  const setup = async files => {
    const readText = file => bytes(files[file]).toString('utf8');
    const catalog = await inspectProject(Object.keys(files), readText);
    return prepareResourcePackage({ path, catalog, readText, put: store.put,
      files: Object.entries(files).map(([path, value]) => ({ path, ...store.put(bytes(value)) })),
    });
  };
  const transfer = await setup(source);
  assert.equal(transfer.entries.length, 9);
  const zip = async entries => {
    const chunks = [];
    for await (const chunk of sourceZip(entries, store.blobPath).stream) chunks.push(chunk);
    return Buffer.concat(chunks);
  };
  const roundTrip = readResourcePackage(await zip(transfer.entries), 'Models.fairypackage');
  const registry = roundTrip.files.find(({ path }) => path.endsWith('/package.xml'));
  assert.deepEqual(parseXml(registry.bytes.toString('utf8')).children[0].children.map(({ attrs }) => attrs.id),
    ['view', 'actor', 'atlas', 'sp1', 'sp2', 'dragon', 'dba', 'dbi']);
  for (const file of roundTrip.files.filter(({ path }) => !path.endsWith('.fairy') && !path.endsWith('/package.xml'))) {
    assert.deepEqual(file.bytes, bytes(source[file.path]));
  }
  await assert.rejects(() => setup({ ...source, [spineAtlas]: '../../one.png\nsize: 8,8' }), { status: 422 });
  await assert.rejects(() => setup({ ...source, [dragonAtlas]: '{"imagePath":"missing.png"}' }), { status: 422 });
  const corrupted = transfer.entries.map(entry => entry.path === 'Dragon/dragon_tex.json'
    ? { ...entry, ...store.put(bytes('{"imagePath":"../Spine/one.png"}')) } : entry);
  const corruptedZip = await zip(corrupted);
  assert.throws(() => readResourcePackage(corruptedZip, 'Models.fairypackage'), { status: 422 });
});

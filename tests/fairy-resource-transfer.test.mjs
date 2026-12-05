import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { crc32 } from 'node:zlib';
import { inspectProject, parseXml } from '../lib/fairy-project.mjs';
import { openFairyStore } from '../lib/fairy-store.mjs';
import { prepareResourcePackage, readResourcePackage } from '../lib/fairy-transfer.mjs';
import { sourceZip } from '../lib/fairy-zip.mjs';
import { createServer } from '../server.mjs';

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

test('component transfer preserves SVG, stage sounds and atlas options', async (t) => {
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
  const vectorPath = 'assets/VectorFixture/Art/Vector.svg';
  const guidePath = 'assets/VectorFixture/Art/Guide.svg';
  const footerPath = 'assets/VectorFixture/RefreshFooter.xml';
  const enterPath = 'assets/VectorFixture/Enter.wav';
  const exitPath = 'assets/VectorFixture/Exit.wav';
  const wav = Buffer.from('524946462600000057415645666d74201000000001000100401f0000803e00000200100064617461020000000000', 'hex');
  const source = {
    [entry]: '<projectDescription id="fixture" type="Unity" version="5.0"/>',
    [registryPath]: '<packageDescription id="vector12"><resources><component id="view" name="View.xml" exported="true"/>' +
      '<image id="vectorImage" name="Vector.svg" path="/Art/" width="32" height="20"/>' +
      '<image id="designGuide" name="Guide.svg" path="/Art/" width="40" height="25"/>' +
      '<sound id="enter" name="Enter.wav"/><sound id="exit" name="Exit.wav"/>' +
      '<component id="refreshFooter" name="RefreshFooter.xml"/></resources>' +
      '<publish path="../Publish" genCode="true" codePath="../Code" maxAtlasSize="4096" sizeOption="mof" square="true" ' +
      'rotation="false" multiPage="true" extractAlpha="false" maxAtlasIndex="10">' +
      '<atlas name="Primary" index="0"/><atlas name="Unused" index="1"/></publish></packageDescription>',
    [componentPath]: '<component size="40,25" designImage="ui://vector12designGuide" showSound="ui://vector12enter" hideSound="ui://vector12exit"><displayList>' +
      '<image id="shape" src="vectorImage" fileName="Art/Vector.svg" xy="4,2"/>' +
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
  assert.deepEqual(registry.children[0], parseXml(source[registryPath]).children[0]);
  const published = registry.children.find(({ tag }) => tag === 'publish');
  assert.deepEqual(published.attrs, {
    maxAtlasSize: '4096', sizeOption: 'mof', square: 'true', rotation: 'false', multiPage: 'true',
    extractAlpha: 'false', maxAtlasIndex: '10',
  });
  assert.deepEqual(published.children.map(({ attrs }) => attrs), [{ name: 'Primary', index: '0' }]);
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

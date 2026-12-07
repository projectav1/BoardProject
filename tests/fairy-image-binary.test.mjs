import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import test from "node:test";
import { once } from "node:events";
import { openFairyStore } from "../lib/fairy-store.mjs";
import { createServer } from "../server.mjs";
import { readZipMember } from "../lib/fairy-transfer.mjs";
import { crc32, deflateSync, inflateSync } from "node:zlib";
import { opaquePng } from "../widgets/studio/fairy-image-binary.mjs";
import { readImageResource, readStaticPngSize, updateImageResource } from "../lib/fairy-image.mjs";

test("stored Slice rectangles permit a collapsed axis and omit an empty native rectangle", () => {
  const assetPath = "assets/Test/Icon.png", registryPath = "assets/Test/package.xml";
  const source = '<packageDescription><resources><image id="icon" name="Icon.png" path="/" scale="9grid" scale9grid="3,1,0,4"/></resources></packageDescription>';
  const image = readImageResource(source, registryPath, assetPath);
  assert.deepEqual(image.settings.grid, [3, 1, 0, 4]);
  const update = (values) => updateImageResource(source, image, { ...image.settings, ...values }, [9, 6]);
  const changed = readImageResource(update({ grid: [2, 2, 4, 0], smoothing: false }), registryPath, assetPath);
  assert.deepEqual(changed.settings.grid, [2, 2, 4, 0]);
  assert.equal(changed.attrs.scale9grid, "2,2,4,0");
  assert.equal(changed.attrs.smoothing, "false");
  const empty = readImageResource(update({ grid: [3, 2, 0, 0] }), registryPath, assetPath);
  assert.equal(empty.attrs.scale, "9grid");
  assert.equal(empty.attrs.scale9grid, undefined);
  assert.deepEqual(empty.settings.grid, [0, 0, 0, 0]);
  assert.throws(() => update({ grid: [10, 1, 0, 4] }), /görselin içinde/);
});

test("SVG raster dimensions round-trip without rewriting unrelated raw resource attributes", () => {
  const registry = "assets/Vector/package.xml", path = "assets/Vector/Icon.SVG";
  const xml = '<packageDescription><resources><image id="icon" name="Icon.SVG" path="/" width="120" height="60" scale="tile" scale9Grid="10,5,80,40" gridTile="17" density="2" future="retain"/></resources></packageDescription>';
  const image = readImageResource(xml, registry, path);
  assert.deepEqual(image.settings.vectorSize, [120, 60]);
  assert.equal(updateImageResource(xml, image, image.settings, [120, 60]), xml);
  const changed = readImageResource(updateImageResource(xml, image, {
    ...image.settings, vectorSize: [240, 120], smoothing: false,
  }, [120, 60]), registry, path);
  assert.deepEqual(changed.settings.vectorSize, [240, 120]);
  assert.deepEqual(changed.attrs, { ...image.attrs, width: "240", height: "120", smoothing: "false" });
  const unconfigured = '<packageDescription><resources><image id="icon" name="Icon.SVG" path="/"/></resources></packageDescription>';
  const missing = readImageResource(unconfigured, registry, path);
  const repaired = readImageResource(updateImageResource(unconfigured, missing, {
    ...missing.settings, vectorSize: [32, 20],
  }, null), registry, path);
  assert.deepEqual(repaired.settings.vectorSize, [32, 20]);
});

test("SVG dimensions reject invalid and capped values while allowing exact preview limits", () => {
  const registry = "assets/Vector/package.xml", path = "assets/Vector/Icon.svg";
  const xml = '<packageDescription><resources><image id="icon" name="Icon.svg" width="120" height="60"/></resources></packageDescription>';
  const image = readImageResource(xml, registry, path);
  const update = vectorSize => updateImageResource(xml, image, { ...image.settings, vectorSize }, [120, 60]);
  for (const invalid of [null, {}, "240,120", [], [1], [1, 2, 3], [0, 1], [1, 0], [-1, 1],
    [1.5, 2], [2, NaN], [Infinity, 2], ["240", 120], [16385, 1], [4097, 4096], [Number.MAX_SAFE_INTEGER + 1, 1]]) {
    assert.throws(() => update(invalid), /SVG boyutları/);
  }
  for (const vectorSize of [[1, 1], [16384, 1024], [4096, 4096]]) {
    assert.deepEqual(readImageResource(update(vectorSize), registry, path).settings.vectorSize, vectorSize);
  }
  assert.throws(() => updateImageResource(xml, image, { ...image.settings, vectorSize: [240, 120] }, [120, 60], { replacing: true }), /SVG boyutları/);
  const rasterXml = xml.replaceAll("Icon.svg", "Icon.png");
  const raster = readImageResource(rasterXml, registry, path.replace(".svg", ".png"));
  assert.equal(raster.settings.vectorSize, undefined);
  assert.throws(() => updateImageResource(rasterXml, raster, { ...raster.settings, vectorSize: [240, 120] }, [120, 60]), /SVG boyutları/);
});

test("SVG Slice validation uses proposed dimensions in the same resource transaction", () => {
  const registry = "assets/Vector/package.xml", path = "assets/Vector/Icon.svg";
  const xml = '<packageDescription><resources><image id="icon" name="Icon.svg" width="120" height="60" scale="9grid" scale9grid="10,5,100,50" gridTile="17"/></resources></packageDescription>';
  const image = readImageResource(xml, registry, path);
  const update = values => updateImageResource(xml, image, { ...image.settings, ...values }, [120, 60]);
  assert.throws(() => update({ vectorSize: [100, 50] }), /görselin içinde/);
  const grown = readImageResource(update({ vectorSize: [240, 120], grid: [10, 5, 200, 100] }), registry, path);
  assert.deepEqual(grown.settings.vectorSize, [240, 120]);
  assert.deepEqual(grown.settings.grid, [10, 5, 200, 100]);
  const shrunk = readImageResource(update({ vectorSize: [100, 50], grid: [10, 5, 90, 45] }), registry, path);
  assert.deepEqual(shrunk.settings.grid, [10, 5, 90, 45]);
  assert.equal(shrunk.settings.gridTile, 17);
  const partial = xml.replace(' height="60"', "");
  const legacy = readImageResource(partial, registry, path);
  const { vectorSize, ...settings } = legacy.settings;
  assert.throws(() => updateImageResource(partial, legacy, { ...settings, grid: [10, 5, 120, 40] }, vectorSize), /görselin içinde/);
});

test("image-resource HTTP commits SVG dimensions without changing source bytes or raster metadata", async t => {
  const directory = await mkdtemp(join(tmpdir(), "fairy-svg-dimensions-"));
  const store = openFairyStore(directory, { inMemory: true });
  const server = createServer({ store });
  t.after(async () => {
    server.closeAllConnections();
    if (server.listening) await new Promise(resolve => server.close(resolve));
    assert.equal(dirname(resolve(directory)), resolve(tmpdir()));
    assert.ok(basename(directory).startsWith("fairy-svg-dimensions-"));
    await rm(directory, { recursive: true, force: true });
  });
  const registry = "assets/Vector/package.xml", vector = "assets/Vector/Icon.svg", raster = "assets/Vector/Raster.png";
  const contents = {
    "Vector.fairy": '<projectDescription id="vector" type="Unity" version="5.0"/>',
    [registry]: '<packageDescription id="vector01"><resources>' +
      '<image id="icon" name="Icon.svg" width="120" height="60" scale="9grid" scale9grid="10,5,100,50" future="keep"/>' +
      '<image id="raster" name="Raster.png" width="999" height="888"/></resources></packageDescription>',
    [vector]: '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="6"><rect width="12" height="6"/></svg>',
    [raster]: png(3, 5, 8, 6, Buffer.alloc(5 * (1 + 3 * 4))),
  };
  const files = Object.entries(contents).map(([path, bytes]) => ({ path, ...store.put(Buffer.from(bytes)) }));
  const workspace = store.create({ entry: "Vector.fairy", name: "Vector", author: "Test", files });
  const rasterHash = files.find(({ path }) => path === raster).hash;
  const blobPath = store.blobPath;
  let rasterReads = 0;
  store.blobPath = (hash, size) => {
    if (hash === rasterHash) rasterReads++;
    return blobPath(hash, size);
  };
  server.listen(0, "127.0.0.1"); await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}/api/workspaces/${workspace.id}`;
  const endpoint = path => base + "/image-resource?path=" + encodeURIComponent(path);
  const catalog = await (await fetch(base + "/catalog")).json();
  assert.deepEqual(catalog.resources.find(({ path }) => path === raster).pixelSize, [3, 5]);
  assert.equal(rasterReads, 1);
  const before = await (await fetch(endpoint(vector))).json();
  const rasterBefore = await (await fetch(endpoint(raster))).json();
  assert.deepEqual([before.file.width, before.file.height], [120, 60]);
  assert.deepEqual([rasterBefore.file.width, rasterBefore.file.height], [3, 5]);
  const post = (mutationId, settings) => fetch(endpoint(vector), { method: "POST", body: Buffer.alloc(0), headers: {
    "Content-Type": "application/octet-stream",
    "x-atolye-image-edit": encodeURIComponent(JSON.stringify({ baseRevision: before.revision, mutationId,
      registryHash: before.registry.hash, imageHash: before.file.hash, settings })),
  } });
  const rejected = await post("bad-shrink", { ...before.settings, vectorSize: [100, 50] });
  assert.equal(rejected.status, 422);
  for (const [index, vectorSize] of [[0, [0, 60]], [1, [16385, 1]], [2, [4097, 4096]], [3, ["240", 120]]]) {
    const invalid = await post("bad-size-" + index, { ...before.settings, vectorSize });
    assert.equal(invalid.status, 422);
  }
  assert.equal(store.workspace(workspace.id).revision, 1);
  const response = await post("grow-svg", { ...before.settings, vectorSize: [240, 120], grid: [10, 5, 200, 100] });
  assert.equal(response.status, 200);
  const saved = await response.json();
  assert.equal(saved.applied, true);
  assert.deepEqual([saved.image.file.width, saved.image.file.height], [240, 120]);
  assert.equal(saved.image.file.hash, before.file.hash);
  assert.equal(saved.image.file.size, before.file.size);
  assert.equal(saved.image.file.mime, null);
  assert.equal(saved.image.attrs.future, "keep");
  const reopened = await (await fetch(endpoint(vector))).json();
  assert.deepEqual(reopened.settings.vectorSize, [240, 120]);
  assert.deepEqual(reopened.settings.grid, [10, 5, 200, 100]);
  assert.equal(reopened.file.hash, before.file.hash);
  assert.deepEqual(Buffer.from(await (await fetch(base + "/file?path=" + encodeURIComponent(vector))).arrayBuffer()), Buffer.from(contents[vector]));
  const rasterAfter = await (await fetch(endpoint(raster))).json();
  assert.deepEqual(rasterAfter.file, { ...rasterBefore.file });
  assert.deepEqual(rasterAfter.attrs, rasterBefore.attrs);
  assert.equal(rasterReads, 1, "reopening unchanged PNG settings reuses the catalog measurements");
  const exported = await fetch(base + "/export?rev=" + saved.revision);
  assert.equal(exported.status, 200);
  const archive = Buffer.from(await exported.arrayBuffer());
  const packaged = readImageResource(readZipMember(archive, registry, 4096).toString("utf8"), registry, vector);
  assert.deepEqual(packaged.settings.vectorSize, reopened.settings.vectorSize);
  assert.deepEqual(packaged.settings.grid, reopened.settings.grid);
  assert.deepEqual(readZipMember(archive, vector, 4096), Buffer.from(contents[vector]));
});

const signature = Buffer.from("89504e470d0a1a0a", "hex");
const adam7 = [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]];

function chunk(name, data) {
  const header = Buffer.alloc(8);
  header.writeUInt32BE(data.length);
  header.write(name, 4);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(Buffer.concat([header.subarray(4), data])));
  return Buffer.concat([header, data, checksum]);
}

function png(width, height, depth, type, rows, { interlace = 0, extra = [] } = {}) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header[8] = depth;
  header[9] = type;
  header[12] = interlace;
  const compressed = deflateSync(rows);
  return Buffer.concat([signature, chunk("IHDR", header), ...extra, chunk("IDAT", compressed.subarray(0, 3)),
    chunk("IDAT", compressed.subarray(3)), chunk("IEND", Buffer.alloc(0))]);
}

function chunks(bytes) {
  const entries = [];
  for (let offset = 8; offset < bytes.length;) {
    const length = bytes.readUInt32BE(offset);
    const name = bytes.toString("ascii", offset + 4, offset + 8);
    const end = offset + 8 + length;
    assert.equal(bytes.readUInt32BE(end), crc32(bytes.subarray(offset + 4, end)), name);
    entries.push([name, bytes.subarray(offset + 8, end)]);
    offset = end + 4;
  }
  return entries;
}

function filterRows(width, height, channels, sampleBytes, interlace, pixel) {
  const result = [];
  let rowCount = 0;
  for (const [x, y, dx, dy] of interlace ? adam7 : [[0, 0, 1, 1]]) {
    if (x >= width || y >= height) continue;
    const stride = channels * sampleBytes;
    let previous = [];
    for (let row = y; row < height; row += dy) {
      const raw = [];
      for (let column = x; column < width; column += dx) raw.push(...pixel(column, row));
      const filter = rowCount++ % 5;
      const encoded = raw.map((value, index) => {
        const left = raw[index - stride] ?? 0;
        const above = previous[index] ?? 0;
        const diagonal = previous[index - stride] ?? 0;
        const estimate = left + above - diagonal;
        const distance = [left, above, diagonal].map(candidate => Math.abs(estimate - candidate));
        const paeth = [left, above, diagonal][distance.indexOf(Math.min(...distance))];
        return (value - [0, left, above, Math.floor((left + above) / 2), paeth][filter]) & 255;
      });
      result.push(Buffer.from([filter, ...encoded]));
      previous = raw;
    }
  }
  return Buffer.concat(result);
}

test("static PNG dimensions reject unsafe metadata, bad headers and truncated chunk boundaries", async t => {
  const scratch = await mkdtemp(join(tmpdir(), "fairy-raster-size-"));
  t.after(() => rm(scratch, { recursive: true }));
  const path = join(scratch, "image");
  const rows = Buffer.alloc((1 + 3 * 4) * 5);
  const density = Buffer.alloc(9);
  density.writeUInt32BE(2835, 0);
  density.writeUInt32BE(2835, 4);
  density[8] = 1;
  const squareDensity = png(3, 5, 8, 6, rows, { extra: [chunk("pHYs", density)] });
  await writeFile(path, squareDensity);
  assert.deepEqual(await readStaticPngSize(path, squareDensity.length), [3, 5]);
  const badHeader = Buffer.from(squareDensity);
  badHeader[29] ^= 1;
  const badDensity = Buffer.from(squareDensity);
  badDensity[33 + 17] ^= 1;
  density.writeUInt32BE(2000, 4);
  const rejected = [
    badHeader, badDensity, squareDensity.subarray(0, -1),
    png(3, 5, 8, 6, rows, { extra: [chunk("pHYs", density)] }),
    png(3, 5, 8, 6, rows, { extra: [chunk("eXIf", Buffer.alloc(8))] }),
    png(3, 5, 8, 6, rows, { extra: [chunk("acTL", Buffer.alloc(8))] }),
  ];
  for (const bytes of rejected) {
    await writeFile(path, bytes);
    assert.equal(await readStaticPngSize(path, bytes.length), null);
  }
});

test("opaque PNG preserves hidden color samples for all filters, including interlaced 16-bit input", async () => {
  for (const [depth, type, channels, interlace] of [[8, 6, 4, 0], [16, 6, 4, 1], [8, 4, 2, 1], [16, 4, 2, 0]]) {
    const width = 9, height = 10, sampleBytes = depth / 8;
    const stride = channels * sampleBytes;
    const pixel = (x, y) => Array.from({ length: stride }, (_, index) =>
      index >= stride - sampleBytes && (x + y) % 2 === 0 ? 0 : (x * 29 + y * 43 + index * 37) % 256);
    const input = png(width, height, depth, type, filterRows(width, height, channels, sampleBytes, interlace, pixel), {
      interlace, extra: [chunk("sRGB", Buffer.from([0])), chunk("sBIT", Buffer.alloc(channels, depth))],
    });
    const derivative = await opaquePng(input);
    assert.equal(derivative?.type, "image/png");
    const result = chunks(Buffer.from(await derivative.arrayBuffer()));
    const header = result[0][1];
    assert.deepEqual([...header.subarray(8)], [depth, type === 6 ? 2 : 0, 0, 0, interlace]);
    assert.deepEqual(result.map(([name]) => name), ["IHDR", "sRGB", "IDAT", "IEND"]);
    const expected = filterRows(width, height, channels - 1, sampleBytes, interlace,
      (x, y) => pixel(x, y).slice(0, -sampleBytes));
    assert.deepEqual(inflateSync(result[2][1]), expected);
  }
});

test("opaque PNG removes keyed transparency without rewriting pixel data and keeps opaque bytes unchanged", async () => {
  for (const [depth, type, row, palette, transparency] of [
    [1, 3, [0x80], [190, 25, 70, 12, 48, 95], [0, 127]],
    [8, 2, [1, 2, 3, 4, 5, 6], null, [0, 1, 0, 2, 0, 3]],
    [4, 0, [0x1f], null, [0, 1]],
  ]) {
    const extra = palette ? [chunk("PLTE", Buffer.from(palette))] : [];
    const opaque = png(2, 1, depth, type, Buffer.from([0, ...row]), { extra });
    const alpha = png(2, 1, depth, type, Buffer.from([0, ...row]), {
      extra: [...extra, chunk("tRNS", Buffer.from(transparency)), chunk("acTL", Buffer.from([0, 0, 0, 1, 0, 0, 0, 0]))],
    });
    assert.deepEqual(Buffer.from(await (await opaquePng(opaque)).arrayBuffer()), opaque);
    assert.deepEqual(Buffer.from(await (await opaquePng(alpha)).arrayBuffer()), opaque);
  }
});

test("opaque PNG rejects malformed or oversized inputs, including excess decompressed data", async () => {
  const valid = png(1, 1, 8, 6, Buffer.from([0, 21, 42, 77, 0]));
  const badCrc = Buffer.from(valid);
  badCrc[29] ^= 1;
  for (const invalid of [
    new Uint8Array(), badCrc, valid.subarray(0, -1),
    png(1, 1, 8, 6, Buffer.from([5, 1, 2, 3, 4])),
    png(1, 1, 8, 6, Buffer.from([0, 1, 2, 3])),
    png(1, 1, 8, 6, Buffer.alloc(128 * 1024)),
    png(1, 1, 8, 2, Buffer.alloc(128 * 1024)),
    png(16384, 16384, 8, 6, Buffer.alloc(8)),
    png(1, 1, 8, 3, Buffer.from([0, 0])),
    png(1, 1, 4, 6, Buffer.from([0, 1, 2])),
  ]) assert.equal(await opaquePng(invalid), null);
});

test("image aliases edit their own metadata and protect every active Slice on shared-source replacement", () => {
  const registry = "assets/Test/package.xml", path = "assets/Test/Icon.png";
  const xml = '<packageDescription><resources>' +
    '<image id="first" name="Icon.png" scale="9grid" scale9grid="3,1,7,5" width="12" future="keep"/>' +
    '<image id="second" name="Icon.png" scale="9grid" scale9grid="2,1,2,3" smoothing="false" height="8"/>' +
    '</resources></packageDescription>';
  const read = (text, id) => readImageResource(text, registry, path, undefined, id);
  assert.throws(() => read(xml), /benzersiz/);
  assert.throws(() => read(xml, "missing"), /benzersiz/);
  const second = read(xml, "second");
  assert.equal(updateImageResource(xml, second, second.settings, [12, 8]), xml);
  const changed = updateImageResource(xml, second, { ...second.settings, smoothing: true, gridTile: 17 }, [12, 8]);
  assert.deepEqual(read(changed, "first").attrs, read(xml, "first").attrs);
  assert.equal(read(changed, "second").settings.smoothing, true);
  assert.equal(read(changed, "second").settings.gridTile, 17);
  assert.throws(() => updateImageResource(xml, second, second.settings, [5, 4], { replacing: true }),
    /first.*dilim alanını kapsamıyor/);
  const grown = updateImageResource(xml, second, second.settings, [16, 10], { replacing: true });
  assert.deepEqual(read(grown, "first").attrs, read(xml, "first").attrs);
  assert.equal(read(grown, "second").attrs.height, "10");
});

test("image-resource HTTP scopes duplicate file paths by resource ID through retries and export", async t => {
  const directory = await mkdtemp(join(tmpdir(), "fairy-image-aliases-"));
  const store = openFairyStore(directory, { inMemory: true });
  const server = createServer({ store });
  t.after(async () => {
    server.closeAllConnections();
    if (server.listening) await new Promise(resolve => server.close(resolve));
    assert.equal(dirname(resolve(directory)), resolve(tmpdir()));
    assert.ok(basename(directory).startsWith("fairy-image-aliases-"));
    await rm(directory, { recursive: true, force: true });
  });
  const registry = "assets/Test/package.xml", path = "assets/Test/Icon.png";
  const registryText = '<packageDescription id="alias001"><resources>' +
    '<image id="first" name="Icon.png" scale="9grid" scale9grid="3,1,7,5" exported="true"/>' +
    '<image id="second" name="Icon.png" scale="9grid" scale9grid="2,1,2,3" smoothing="false"/>' +
    '</resources></packageDescription>';
  const contents = {
    "Test.fairy": '<projectDescription id="aliases" type="Unity" version="5.0"/>',
    [registry]: registryText,
    [path]: png(12, 8, 8, 6, Buffer.alloc(8 * (1 + 12 * 4))),
  };
  const files = Object.entries(contents).map(([path, bytes]) => ({ path, ...store.put(Buffer.from(bytes)) }));
  const workspace = store.create({ entry: "Test.fairy", name: "Test", author: "Test", files });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}/api/workspaces/${workspace.id}`;
  const endpoint = id => base + "/image-resource?" + new URLSearchParams({ path, ...(id !== undefined && { resourceId: id }) });
  assert.equal((await fetch(endpoint())).status, 422);
  assert.equal((await fetch(endpoint("missing"))).status, 422);
  const before = await (await fetch(endpoint("second"))).json();
  assert.equal(before.attrs.id, "second");
  assert.equal(before.settings.smoothing, false);
  const post = (id, revision, mutationId, metadata, settings, bytes = Buffer.alloc(0)) =>
    fetch(endpoint(id), { method: "POST", body: bytes, headers: {
      "Content-Type": "application/octet-stream",
      "x-atolye-image-edit": encodeURIComponent(JSON.stringify({ baseRevision: revision, mutationId,
        registryHash: metadata.registry.hash, imageHash: metadata.file.hash, settings })),
    } });
  const settings = { ...before.settings, smoothing: true, qualityOption: "custom", quality: 91,
    atlas: "alone", duplicatePadding: true, disableTrim: true };
  const response = await post("second", 1, "metadata", before, settings);
  assert.equal(response.status, 200);
  const saved = await response.json();
  assert.equal(saved.revision, 2);
  assert.equal(saved.image.attrs.id, "second");
  assert.equal(saved.image.settings.quality, 91);
  assert.equal(saved.image.settings.atlas, "alone");
  assert.equal((await post("second", 1, "metadata", before, settings)).status, 200);
  assert.equal((await post("first", 1, "metadata", before, settings)).status, 409);
  const first = await (await fetch(endpoint("first"))).json();
  assert.deepEqual(first.attrs, readImageResource(registryText, registry, path, undefined, "first").attrs);
  const tooSmall = png(5, 4, 8, 6, Buffer.alloc(4 * (1 + 5 * 4)));
  const rejected = await post("second", 2, "shrink", saved.image, saved.image.settings, tooSmall);
  assert.equal(rejected.status, 422);
  assert.match((await rejected.json()).message, /first.*dilim alanını kapsamıyor/);
  assert.equal(store.workspace(workspace.id).revision, 2);
  const exported = await fetch(base + "/export?rev=2");
  assert.equal(exported.status, 200);
  const archive = Buffer.from(await exported.arrayBuffer());
  const packagedXml = readZipMember(archive, registry, 4096).toString("utf8");
  const packaged = readImageResource(packagedXml, registry, path, undefined, "second");
  assert.deepEqual(packaged.attrs, saved.image.attrs);
  assert.deepEqual(readImageResource(packagedXml, registry, path, undefined, "first").attrs, first.attrs);
});

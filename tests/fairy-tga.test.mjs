import assert from "node:assert/strict";
import test from "node:test";
import { crc32, inflateSync } from "node:zlib";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { openFairyStore } from "../lib/fairy-store.mjs";
import { readZipMember } from "../lib/fairy-transfer.mjs";
import { createServer } from "../server.mjs";
import { assetPreviewUrl, decodeTga, encodeTgaCrop, imageSize, tgaPng } from "../widgets/studio/fairy-image-binary.mjs";
import { visibleAlphaBounds } from "../widgets/studio/fairy-image-resource.mjs";

function tga({ type = 2, width = 2, height = 1, depth = 24, origin = 32, alpha = 0,
  first = 0, paletteDepth = 24, palette = [], id = [], data = [] } = {}) {
  const indexed = type === 1 || type === 9;
  const header = new Uint8Array(18), view = new DataView(header.buffer);
  header[0] = id.length;
  header[1] = indexed ? 1 : 0;
  header[2] = type;
  view.setUint16(3, first, true);
  view.setUint16(5, palette.length / Math.ceil(paletteDepth / 8), true);
  header[7] = indexed ? paletteDepth : 0;
  view.setUint16(12, width, true);
  view.setUint16(14, height, true);
  header[16] = depth;
  header[17] = origin | alpha;
  return new Uint8Array([...header, ...id, ...palette, ...data]);
}

function tga2(bytes, attributeType, { size = 495, offset = bytes.length } = {}) {
  const result = new Uint8Array(bytes.length + 495 + 26);
  result.set(bytes);
  const view = new DataView(result.buffer), footer = result.length - 26;
  view.setUint16(bytes.length, size, true);
  result[bytes.length + 494] = attributeType;
  view.setUint32(footer, offset, true);
  result.set(new TextEncoder().encode("TRUEVISION-XFILE.\0"), footer + 8);
  return result;
}

test("TGA truecolor normalizes all four origins and skips the image ID", () => {
  const colors = [[255, 0, 0, 255], [0, 255, 0, 255], [0, 0, 255, 255], [255, 255, 255, 255]];
  const data = colors.flatMap(([r, g, b]) => [b, g, r]);
  for (const [origin, order] of [[32, [0, 1, 2, 3]], [0, [2, 3, 0, 1]], [48, [1, 0, 3, 2]], [16, [3, 2, 1, 0]]]) {
    const bytes = tga({ width: 2, height: 2, origin, id: [65, 66, 67], data });
    assert.deepEqual(imageSize(bytes, "image/x-tga"), [2, 2]);
    const result = decodeTga(bytes);
    assert.deepEqual([result.width, result.height], [2, 2]);
    assert.deepEqual([...result.pixels], order.flatMap(index => colors[index]));
  }
});

test("TGA packed color and grayscale retain supported alpha and hidden color samples", () => {
  for (const alpha of [0, 8]) {
    assert.deepEqual([...decodeTga(tga({ depth: 32, alpha, data: [9, 8, 7, 0, 30, 20, 10, 128] })).pixels],
      [7, 8, 9, 0, 10, 20, 30, 128]);
    assert.deepEqual([...decodeTga(tga({ type: 3, depth: 16, alpha, data: [19, 0, 27, 255] })).pixels],
      [19, 19, 19, 0, 27, 27, 27, 255]);
  }
  assert.deepEqual([...decodeTga(tga({ type: 3, depth: 8, data: [0, 127] })).pixels],
    [0, 0, 0, 255, 127, 127, 127, 255]);
  assert.deepEqual([...decodeTga(tga({ depth: 15, data: [0, 124, 224, 3] })).pixels],
    [255, 0, 0, 255, 0, 255, 0, 255]);
  assert.deepEqual([...decodeTga(tga({ depth: 16, alpha: 1, data: [0, 124, 224, 131] })).pixels],
    [255, 0, 0, 0, 0, 255, 0, 255]);
  assert.deepEqual([...decodeTga(tga({ depth: 16, data: [0, 124, 224, 3] })).pixels],
    [255, 0, 0, 255, 0, 255, 0, 255]);
  assert.deepEqual([...decodeTga(tga({ width: 1, depth: 15, data: [61, 22] })).pixels], [41, 140, 239, 255]);
});

test("TGA indexed images honor palette start, color depth and 8/16-bit indices", () => {
  for (const [paletteDepth, palette, alpha, expected] of [
    [15, [0, 124, 224, 3], 0, [255, 0, 0, 255, 0, 255, 0, 255]],
    [16, [0, 124, 224, 131], 1, [255, 0, 0, 0, 0, 255, 0, 255]],
    [24, [3, 2, 1, 6, 5, 4], 0, [1, 2, 3, 255, 4, 5, 6, 255]],
    [32, [3, 2, 1, 0, 6, 5, 4, 128], 8, [1, 2, 3, 0, 4, 5, 6, 128]],
  ]) {
    for (const depth of [8, 16]) {
      const first = depth === 8 ? 5 : 300;
      const data = depth === 8 ? [first, first + 1] : [44, 1, 45, 1];
      const bytes = tga({ type: 1, depth, first, paletteDepth, palette, alpha, data });
      assert.deepEqual([...decodeTga(bytes).pixels], expected);
    }
  }
});

test("TGA RLE supports mixed run/raw packets for indexed, truecolor and grayscale images", () => {
  const fixtures = [
    { type: 10, depth: 24, data: [129, 0, 0, 255, 1, 0, 255, 0, 255, 0, 0],
      expected: [255, 0, 0, 255, 255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255] },
    { type: 9, depth: 8, first: 5, palette: [0, 0, 255, 0, 255, 0], data: [129, 5, 1, 6, 5],
      expected: [255, 0, 0, 255, 255, 0, 0, 255, 0, 255, 0, 255, 255, 0, 0, 255] },
    { type: 11, depth: 8, data: [129, 10, 1, 20, 30],
      expected: [10, 10, 10, 255, 10, 10, 10, 255, 20, 20, 20, 255, 30, 30, 30, 255] },
  ];
  for (const { expected, ...options } of fixtures) {
    assert.deepEqual([...decodeTga(tga({ width: 4, ...options })).pixels], expected);
  }
  // A repeated transparent-black sample is a valid color value, not an error sentinel.
  assert.deepEqual([...decodeTga(tga({ type: 10, depth: 32, alpha: 8, data: [129, 0, 0, 0, 0] })).pixels], Array(8).fill(0));
});

test("TGA 2.0 extension controls alpha, restores premultiplied RGB and preserves legacy fallback", () => {
  const bytes = tga({ depth: 32, data: [30, 20, 10, 128, 10, 20, 30, 64] });
  for (const attributeType of [0, 1]) {
    assert.deepEqual([...decodeTga(tga2(bytes, attributeType)).pixels], [10, 20, 30, 255, 30, 20, 10, 255]);
  }
  for (const attributeType of [2, 3]) {
    assert.deepEqual([...decodeTga(tga2(bytes, attributeType)).pixels], [10, 20, 30, 128, 30, 20, 10, 64]);
  }
  assert.deepEqual([...decodeTga(tga2(bytes, 4)).pixels], [20, 40, 60, 128, 120, 80, 40, 64]);
  const clamped = tga({ depth: 32, data: [250, 200, 100, 20, 30, 20, 10, 0] });
  assert.deepEqual([...decodeTga(tga2(clamped, 4)).pixels], [255, 255, 255, 20, 0, 0, 0, 0]);
  // An invalid/unknown extension does not erase legacy 32-bit channel fallback.
  for (const withFooter of [tga2(bytes, 0, { size: 494 }), tga2(bytes, 0, { offset: 17 }), tga2(bytes, 5)]) {
    assert.deepEqual(decodeTga(withFooter).pixels, decodeTga(bytes).pixels);
  }
  const indexed = tga({ type: 9, depth: 8, paletteDepth: 32, palette: [30, 20, 10, 128], data: [129, 0] });
  assert.deepEqual([...decodeTga(tga2(indexed, 4)).pixels], [20, 40, 60, 128, 20, 40, 60, 128]);
  const gray = tga({ type: 3, depth: 16, data: [64, 128, 32, 64] });
  assert.deepEqual([...decodeTga(tga2(gray, 4)).pixels], [128, 128, 128, 128, 128, 128, 128, 64]);
  const packed = tga({ depth: 16, data: [0, 124, 224, 131] });
  assert.deepEqual([...decodeTga(tga2(packed, 3)).pixels], [255, 0, 0, 0, 0, 255, 0, 255]);
});

test("TGA packet decoding never consumes verified extension or footer metadata as missing pixels", () => {
  const incomplete = tga({ type: 10, data: [1, 0, 0, 255] });
  assert.equal(decodeTga(tga2(incomplete, 3)), null);
  const full = tga2(incomplete, 3);
  const footerOnly = new Uint8Array(incomplete.length + 26);
  footerOnly.set(incomplete);
  footerOnly.set(full.subarray(full.length - 26), incomplete.length);
  new DataView(footerOnly.buffer).setUint32(incomplete.length, 0, true);
  assert.equal(decodeTga(footerOnly), null);
  const complete = tga({ type: 10, data: [129, 0, 0, 255] });
  assert.deepEqual(decodeTga(tga2(complete, 3)).pixels, decodeTga(complete).pixels);
});

test("TGA rejects unsupported headers, truncated payloads, invalid indices and overflowing packets", async () => {
  const valid = tga({ data: [0, 0, 255, 0, 255, 0] });
  for (let length = 0; length < valid.length; length++) assert.equal(decodeTga(valid.subarray(0, length)), null);
  for (const [offset, value] of [[1, 1], [2, 0], [2, 8], [16, 8], [17, 64], [17, 2]]) {
    const bytes = valid.slice(); bytes[offset] = value;
    assert.equal(imageSize(bytes, "image/x-tga"), null);
    assert.equal(decodeTga(bytes), null);
  }
  for (const [width, height] of [[0, 1], [1, 0], [16385, 1], [4097, 4096]]) {
    const bytes = tga({ width, height });
    assert.equal(imageSize(bytes, "image/x-tga"), null);
    assert.equal(decodeTga(bytes), null);
  }
  for (const bytes of [
    tga({ type: 1, depth: 8, first: 5, palette: [0, 0, 255], data: [4, 5] }),
    tga({ type: 1, depth: 8, first: 5, palette: [0, 0, 255], data: [5, 6] }),
    tga({ type: 10, depth: 24, data: [130, 0, 0, 255] }),
    tga({ type: 10, depth: 24, data: [1, 0, 0, 255] }),
    tga({ type: 9, depth: 8, palette: [], data: [129, 0] }),
  ]) assert.equal(decodeTga(bytes), null);
  const badId = valid.slice(); badId[0] = 255;
  assert.equal(decodeTga(badId), null);
  const badPalette = tga({ type: 1, depth: 8, first: 65535, palette: [0, 0, 255, 0, 255, 0], data: [0, 1] });
  assert.equal(imageSize(badPalette, "image/x-tga"), null);
  assert.equal(decodeTga(badPalette), null);
  const shortPalette = tga({ type: 1, depth: 8, first: 0, palette: [0, 0, 255], data: [0, 0] }).subarray(0, 20);
  assert.equal(decodeTga(shortPalette), null);
  assert.equal(decodeTga(new ArrayBuffer(18)), null);
  assert.equal(await tgaPng(new Uint8Array()), null);
  const sliced = new Uint8Array(valid.length + 10); sliced.set(valid, 5);
  assert.deepEqual(decodeTga(sliced.subarray(5, 5 + valid.length)), decodeTga(valid));
});

test("TGA PNG conversion emits valid RGBA chunks and preserves exact alpha/color rows", async () => {
  const bytes = tga({ width: 1, height: 2, depth: 32, alpha: 8, origin: 0, data: [9, 8, 7, 0, 30, 20, 10, 128] });
  const png = await tgaPng(bytes);
  assert.equal(png.type, "image/png");
  const output = Buffer.from(await png.arrayBuffer());
  assert.deepEqual(imageSize(output, "image/png"), [1, 2]);
  const compressed = [], tags = [];
  for (let offset = 8; offset < output.length;) {
    const length = output.readUInt32BE(offset), end = offset + 12 + length, tag = output.toString("ascii", offset + 4, offset + 8);
    assert.equal(output.readUInt32BE(end - 4), crc32(output.subarray(offset + 4, end - 4)));
    if (tag === "IHDR") assert.deepEqual([...output.subarray(offset + 16, offset + 21)], [8, 6, 0, 0, 0]);
    if (tag === "IDAT") compressed.push(output.subarray(offset + 8, end - 4));
    tags.push(tag); offset = end;
  }
  assert.deepEqual(tags, ["IHDR", "IDAT", "IEND"]);
  assert.deepEqual([...inflateSync(Buffer.concat(compressed))], [0, 10, 20, 30, 128, 0, 7, 8, 9, 0]);
});

test("TGA crop keeps alpha-one edges and exact hidden RGB inside the visible bounds", () => {
  const width = 5, height = 4, pixels = new Uint8Array(width * height * 4);
  for (let index = 0; index < width * height; index++) pixels.set([index + 10, index + 30, index + 50, 0], index * 4);
  pixels.set([11, 22, 33, 1], (width + 1) * 4);
  pixels.set([123, 45, 67, 0], (width + 2) * 4);
  pixels.set([44, 55, 66, 128], (width + 3) * 4);
  pixels.set([77, 88, 99, 255], (2 * width + 2) * 4);
  const source = { width, height, pixels }, unchanged = pixels.slice();
  const bounds = visibleAlphaBounds(pixels, width, height);
  assert.deepEqual(bounds, [1, 1, 3, 2]);
  const encoded = encodeTgaCrop(source, bounds);
  assert.ok(encoded instanceof Uint8Array);
  assert.equal(encoded[2], 2);
  assert.equal(encoded[16], 32);
  assert.equal(encoded[17] & 48, 32);
  assert.equal(encoded[17] & 15, 8);
  assert.deepEqual(imageSize(encoded, "image/x-tga"), [3, 2]);
  const cropped = decodeTga(encoded);
  const expected = new Uint8Array([...pixels.subarray(24, 36), ...pixels.subarray(44, 56)]);
  assert.deepEqual(cropped, { width: 3, height: 2, pixels: expected });
  assert.deepEqual([...cropped.pixels.subarray(4, 8)], [123, 45, 67, 0]);
  assert.deepEqual(pixels, unchanged);
  assert.deepEqual(decodeTga(encodeTgaCrop(source, [0, 0, width, height])), source);
  assert.equal(visibleAlphaBounds(new Uint8Array(16), 2, 2), null);
  assert.equal(encodeTgaCrop({ width: 2, height: 2, pixels: new Uint8Array(16) }, null), null);
});

test("TGA crop round-trips decoded indexed/RLE and premultiplied sources as straight RGBA", () => {
  const sources = [
    tga({ type: 9, width: 3, height: 2, depth: 8, origin: 16, first: 3, paletteDepth: 32,
      palette: [33, 22, 11, 0, 66, 55, 44, 1, 99, 88, 77, 255], data: [5, 3, 4, 5, 4, 3, 5] }),
    tga2(tga({ type: 10, width: 3, height: 2, depth: 32, alpha: 8, origin: 0,
      data: [5, ...Array.from({ length: 6 }, (_, index) => [index + 5, index + 10, index + 15, 128]).flat()] }), 4),
  ];
  for (const bytes of sources) {
    const decoded = decodeTga(bytes), original = decoded.pixels.slice();
    const encoded = encodeTgaCrop(decoded, [1, 0, 2, 2]);
    assert.deepEqual(decodeTga(encoded), { width: 2, height: 2,
      pixels: new Uint8Array([...original.subarray(4, 12), ...original.subarray(16, 24)]) });
    assert.deepEqual(decoded.pixels, original);
  }
});

test("TGA crop rejects invalid source dimensions, buffers and out-of-range/fractional bounds", () => {
  const decoded = { width: 2, height: 2, pixels: new Uint8Array(16) };
  for (const bounds of [null, undefined, [], [0, 0, 1], [0, 0, 1, 1, 1], [-1, 0, 1, 1], [0, -1, 1, 1],
    [0, 0, 0, 1], [0, 0, 1, 0], [1, 0, 2, 1], [0, 1, 1, 2], [0, 0, 3, 1], [0, 0, 1, 3],
    [.5, 0, 1, 1], [0, 0, 1.5, 1], [0, 0, NaN, 1], [0, 0, Infinity, 1], [0, 0, "1", 1]]) {
    assert.equal(encodeTgaCrop(decoded, bounds), null);
  }
  for (const source of [null, undefined, {}, { ...decoded, width: 0 }, { ...decoded, height: -1 },
    { ...decoded, width: 16385 }, { ...decoded, pixels: new Uint8Array(15) }, { ...decoded, pixels: null }]) {
    assert.equal(encodeTgaCrop(source, [0, 0, 1, 1]), null);
  }
});

test("TGA HTTP previews keep representation-specific validators and preserve raw revision/export bytes", async t => {
  const directory = await mkdtemp(join(tmpdir(), "fairy-tga-http-"));
  const store = openFairyStore(directory, { inMemory: true }), server = createServer({ store });
  t.after(async () => {
    server.closeAllConnections();
    if (server.listening) await new Promise(resolve => server.close(resolve));
    assert.equal(dirname(resolve(directory)), resolve(tmpdir()));
    assert.ok(basename(directory).startsWith("fairy-tga-http-"));
    await rm(directory, { recursive: true, force: true });
  });
  const registry = "assets/Test/package.xml", path = "assets/Test/Icon.TGA";
  const original = tga({ data: [9, 8, 7, 30, 20, 10] });
  const contents = { "Test.fairy": '<projectDescription id="test" type="Unity" version="5.0"/>',
    [registry]: '<packageDescription id="test0001"><resources><image id="icon" name="Icon.TGA" width="999" height="888" scale="9grid" scale9grid="0,0,1,1" future="keep"/></resources></packageDescription>',
    [path]: original };
  const workspace = store.create({ entry: "Test.fairy", name: "TGA", author: "Test",
    files: Object.entries(contents).map(([path, data]) => ({ path, ...store.put(Buffer.from(data)) })) });
  server.listen(0, "127.0.0.1"); await once(server, "listening");
  const origin = `http://127.0.0.1:${server.address().port}`;
  const base = origin + "/api/workspaces/" + workspace.id;
  const rawUrl = revision => base + "/file?" + new URLSearchParams({ path, rev: String(revision) });
  const previewUrl = revision => origin + assetPreviewUrl(workspace.id, path, revision);
  assert.equal(new URL(previewUrl(1)).searchParams.get("view"), "png");
  assert.equal(new URL(previewUrl(1)).searchParams.get("rev"), "1");
  assert.equal(new URL(origin + assetPreviewUrl(workspace.id, "assets/Test/Icon.png", 1)).searchParams.has("view"), false);
  const raw = await fetch(rawUrl(1)), rawBytes = Buffer.from(await raw.arrayBuffer());
  assert.equal(raw.status, 200);
  assert.deepEqual(rawBytes, Buffer.from(original));
  assert.notEqual(raw.headers.get("content-type"), "image/png");
  const preview = await fetch(previewUrl(1)), previewBytes = Buffer.from(await preview.arrayBuffer());
  assert.equal(preview.status, 200);
  assert.equal(preview.headers.get("content-type"), "image/png");
  assert.equal(Number(preview.headers.get("content-length")), previewBytes.length);
  assert.deepEqual(imageSize(previewBytes, "image/png"), [2, 1]);
  assert.notEqual(preview.headers.get("etag"), raw.headers.get("etag"));
  assert.equal(preview.headers.get("cache-control"), "private, no-cache");
  for (const [url, tag] of [[rawUrl(1), raw.headers.get("etag")], [previewUrl(1), preview.headers.get("etag")]]) {
    const cached = await fetch(url, { headers: { "If-None-Match": tag } });
    assert.equal(cached.status, 304);
    assert.equal((await cached.arrayBuffer()).byteLength, 0);
  }
  const different = await fetch(previewUrl(1), { headers: { "If-None-Match": raw.headers.get("etag") } });
  assert.equal(different.status, 200);
  assert.deepEqual(Buffer.from(await different.arrayBuffer()), previewBytes);
  for (const bytes of await Promise.all([1, 2, 3].map(async () => Buffer.from(await (await fetch(previewUrl(1))).arrayBuffer())))) {
    assert.deepEqual(bytes, previewBytes);
  }
  const endpoint = base + "/image-resource?" + new URLSearchParams({ path });
  const before = await (await fetch(endpoint)).json();
  assert.equal(before.file.mime, "image/x-tga");
  assert.deepEqual([before.file.width, before.file.height], [2, 1]);
  assert.deepEqual(before.settings.grid, [0, 0, 1, 1]);
  const replace = (body, mutationId) => fetch(endpoint, { method: "POST", body, headers: {
    "Content-Type": "application/octet-stream", "X-Atolye-Image-Edit": encodeURIComponent(JSON.stringify({
      mutationId, baseRevision: before.revision, registryHash: before.registry.hash, imageHash: before.file.hash,
      settings: { ...before.settings, smoothing: false },
    })),
  } });
  const rejected = await replace(tga({ type: 10, data: [130, 9, 8, 7] }), "bad-tga");
  assert.equal(rejected.status, 422);
  await rejected.arrayBuffer();
  assert.equal(store.workspace(workspace.id).revision, 1);
  const replacement = tga({ width: 3, height: 2, origin: 16, data: Array(18).fill(40) });
  const response = await replace(replacement, "good-tga");
  assert.equal(response.status, 200);
  const saved = await response.json();
  assert.equal(saved.applied, true);
  assert.equal(saved.revision, 2);
  assert.deepEqual([saved.image.file.width, saved.image.file.height], [3, 2]);
  assert.equal(saved.image.settings.smoothing, false);
  assert.equal(saved.image.attrs.future, "keep");
  assert.notEqual(saved.image.file.hash, before.file.hash);
  for (const [revision, expected] of [[1, original], [2, replacement]]) {
    assert.deepEqual(Buffer.from(await (await fetch(rawUrl(revision))).arrayBuffer()), Buffer.from(expected));
    const archive = Buffer.from(await (await fetch(base + "/export?rev=" + revision)).arrayBuffer());
    assert.deepEqual(readZipMember(archive, path, 4096), Buffer.from(expected));
  }
  const nextPreview = await fetch(previewUrl(2));
  assert.notEqual(nextPreview.headers.get("etag"), preview.headers.get("etag"));
  assert.deepEqual(imageSize(new Uint8Array(await nextPreview.arrayBuffer()), "image/png"), [3, 2]);
  const oldPreview = await fetch(previewUrl(1));
  assert.equal(oldPreview.headers.get("etag"), preview.headers.get("etag"));
  assert.deepEqual(Buffer.from(await oldPreview.arrayBuffer()), previewBytes);
  const reopened = await (await fetch(endpoint)).json();
  assert.deepEqual(reopened.file, saved.image.file);
  assert.equal(store.workspace(workspace.id).revision, 2);
});

import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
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

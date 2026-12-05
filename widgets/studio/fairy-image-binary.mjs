const pngSignature = [137, 80, 78, 71, 13, 10, 26, 10];
const jpegFrames = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
export const MAX_IMAGE_PIXELS = 16 * 1024 * 1024;

function pngSize(bytes, view) {
  if (bytes.length < 45 || !pngSignature.every((value, index) => bytes[index] === value) ||
      view.getUint32(8) !== 13 || view.getUint32(12) !== 0x49484452) return null;
  let pixels = false;
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const length = view.getUint32(offset);
    const tag = view.getUint32(offset + 4);
    const end = offset + length + 12;
    if (end > bytes.length) return null;
    if (tag === 0x49444154) pixels ||= length > 0;
    if (tag === 0x49454e44) {
      return length === 0 && end === bytes.length && pixels ? [view.getUint32(16), view.getUint32(20)] : null;
    }
    offset = end;
  }
  return null;
}

function jpegSize(bytes, view) {
  if (bytes.length < 12 || view.getUint16(0) !== 0xffd8 || view.getUint16(bytes.length - 2) !== 0xffd9) return null;
  let size = null;
  for (let offset = 2; offset + 4 <= bytes.length;) {
    if (bytes[offset++] !== 0xff) return null;
    while (bytes[offset] === 0xff) offset++;
    const tag = bytes[offset++];
    if (offset + 2 > bytes.length) return null;
    const length = view.getUint16(offset);
    if (length < 2 || offset + length > bytes.length - 2) return null;
    if (jpegFrames.has(tag)) {
      if (length < 8) return null;
      size = [view.getUint16(offset + 5), view.getUint16(offset + 3)];
    } else if (tag === 0xda) return size;
    offset += length;
  }
  return null;
}

export function imageSize(bytes, mime) {
  if (!(bytes instanceof Uint8Array)) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const size = mime === "image/png" ? pngSize(bytes, view) : mime === "image/jpeg" ? jpegSize(bytes, view) : null;
  return size && size.every((value) => value > 0) ? size : null;
}

export function withinImagePreviewLimit(width, height) {
  return width <= 16384 && height <= 16384 && width * height <= MAX_IMAGE_PIXELS;
}

const pngFormats = new Map([
  [0, [1, [1, 2, 4, 8, 16]]], [2, [3, [8, 16]]], [3, [1, [1, 2, 4, 8]]],
  [4, [2, [8, 16]]], [6, [4, [8, 16]]],
]);
const adam7 = [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]];
const pngColorChunks = new Set(["cHRM", "gAMA", "iCCP", "sRGB", "cICP", "mDCV", "cLLI", "bKGD", "pHYs"]);
const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
  return value;
});

function pngCrc(bytes, start, end) {
  let crc = 0xffffffff;
  for (let offset = start; offset < end; offset++) crc = crcTable[(crc ^ bytes[offset]) & 255] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(name, data) {
  const chunk = new Uint8Array(data.length + 12);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length);
  for (let index = 0; index < 4; index++) chunk[4 + index] = name.charCodeAt(index);
  chunk.set(data, 8);
  view.setUint32(chunk.length - 4, pngCrc(chunk, 4, chunk.length - 4));
  return chunk;
}

function opaquePngChunks(bytes, colorType, depth) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks = [];
  const compressed = [];
  let lastTag, palette = 0, transparency = false;
  for (let offset = 8; offset < bytes.length;) {
    const length = view.getUint32(offset);
    const end = offset + 12 + length;
    const tag = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    if (!/^[A-Za-z]{2}[A-Z][A-Za-z]$/.test(tag) || length > 0x7fffffff ||
        pngCrc(bytes, offset + 4, end - 4) !== view.getUint32(end - 4)) return null;
    switch (tag) {
      case "IHDR":
        if (offset !== 8) return null;
        break;
      case "PLTE":
        if (palette || transparency || compressed.length || colorType === 0 || colorType === 4 ||
            !length || length % 3 || length > 768 || (colorType === 3 && length / 3 > 2 ** depth)) return null;
        palette = length / 3;
        break;
      case "tRNS":
        if (transparency || compressed.length || (colorType === 3 ? !length || length > palette :
            colorType === 0 ? length !== 2 : colorType === 2 ? length !== 6 : true)) return null;
        transparency = true;
        break;
      case "IDAT":
        if ((compressed.length && lastTag !== "IDAT") || (colorType === 3 && !palette)) return null;
        compressed.push(bytes.subarray(offset + 8, end - 4));
        break;
      case "IEND":
        break;
      default:
        if (tag[0] < "a") return null;
    }
    chunks.push([tag, bytes.subarray(offset, end)]);
    lastTag = tag;
    offset = end;
  }
  return { chunks, compressed, transparency };
}

function opaquePngRows(width, height, depth, channels, interlaced, removeAlpha) {
  const passes = (interlaced ? adam7 : [[0, 0, 1, 1]])
    .filter(([x, y]) => x < width && y < height)
    .map(([x, y, dx, dy]) => {
      const pixels = Math.ceil((width - x) / dx);
      return { pixels, rows: Math.ceil((height - y) / dy), bytes: 1 + Math.ceil(pixels * depth * channels / 8) };
    });
  const stride = channels * depth / 8;
  const retained = (channels - 1) * depth / 8;
  const rowBytes = removeAlpha ? new Uint8Array(1 + width * stride) : null;
  let passIndex = 0, row = 0, position = 0;
  return new TransformStream({
    transform(chunk, controller) {
      for (let offset = 0; offset < chunk.length;) {
        const pass = passes[passIndex];
        if (!pass || (!position && chunk[offset] > 4)) throw new Error("Invalid PNG scanline");
        const count = Math.min(pass.bytes - position, chunk.length - offset);
        rowBytes?.set(chunk.subarray(offset, offset + count), position);
        position += count;
        offset += count;
        if (position < pass.bytes) continue;
        if (rowBytes) {
          // PNG filters predict within each channel, so removing filtered alpha samples preserves all color samples.
          const output = new Uint8Array(1 + pass.pixels * retained);
          output[0] = rowBytes[0];
          for (let from = 1, to = 1; to < output.length; from += stride, to += retained) {
            for (let byte = 0; byte < retained; byte++) output[to + byte] = rowBytes[from + byte];
          }
          controller.enqueue(output);
        }
        position = 0;
        if (++row === pass.rows) {
          row = 0;
          passIndex++;
        }
      }
    },
    flush() {
      if (passIndex !== passes.length) throw new Error("Truncated PNG scanlines");
    },
  });
}

export async function opaquePng(bytes) {
  const size = imageSize(bytes, "image/png");
  if (!size || !withinImagePreviewLimit(...size)) return null;
  const [depth, colorType, compression, filter, interlace] = bytes.subarray(24, 29);
  const format = pngFormats.get(colorType);
  if (!format?.[1].includes(depth) || compression || filter || interlace > 1) return null;

  try {
    const source = opaquePngChunks(bytes, colorType, depth);
    if (!source) return null;
    const removeAlpha = colorType === 4 || colorType === 6;
    const rows = new Blob(source.compressed).stream().pipeThrough(new DecompressionStream("deflate"))
      .pipeThrough(opaquePngRows(...size, depth, format[0], interlace, removeAlpha));
    const transformed = removeAlpha ? rows.pipeThrough(new CompressionStream("deflate")) : rows;
    const data = await new Response(transformed).arrayBuffer();
    if (!removeAlpha && !source.transparency) return new Blob([bytes], { type: "image/png" });

    const output = [bytes.subarray(0, 8)];
    let wroteImage = false;
    for (const [tag, chunk] of source.chunks) {
      if (tag === "IHDR" && removeAlpha) {
        const header = chunk.slice(8, 21);
        header[9] = colorType === 6 ? 2 : 0;
        output.push(pngChunk(tag, header));
      } else if (tag === "IDAT" && removeAlpha) {
        if (!wroteImage) output.push(pngChunk(tag, new Uint8Array(data)));
        wroteImage = true;
      } else if (!["acTL", "fcTL", "fdAT", "tRNS"].includes(tag) &&
          (!removeAlpha || ["PLTE", "IEND"].includes(tag) || pngColorChunks.has(tag) || tag[3] >= "a")) {
        output.push(chunk);
      }
    }
    return new Blob(output, { type: "image/png" });
  } catch {
    return null;
  }
}

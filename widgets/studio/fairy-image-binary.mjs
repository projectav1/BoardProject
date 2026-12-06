const pngSignature = [137, 80, 78, 71, 13, 10, 26, 10];
const jpegFrames = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
export const MAX_IMAGE_PIXELS = 16 * 1024 * 1024;

export function assetFileUrl(workspaceId, path, revision, view) {
  const query = new URLSearchParams({ path });
  if (revision !== undefined) query.set("rev", revision);
  if (view) query.set("view", view);
  return "/api/workspaces/" + encodeURIComponent(workspaceId) + "/file?" + query;
}

export function assetPreviewUrl(workspaceId, path, revision) {
  return assetFileUrl(workspaceId, path, revision, /\.tga$/i.test(path) ? "png" : undefined);
}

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
  const tga = mime === "image/x-tga" && tgaHeader(bytes);
  const size = tga ? [tga.width, tga.height] : mime === "image/png" ? pngSize(bytes, view) : mime === "image/jpeg" ? jpegSize(bytes, view) : null;
  return size && size.every((value) => value > 0) ? size : null;
}

function tgaHeader(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 18) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const type = bytes[2], indexed = type === 1 || type === 9, gray = type === 3 || type === 11;
  const rle = type >= 9, depth = bytes[16], descriptor = bytes[17], alpha = descriptor & 15;
  const width = view.getUint16(12, true), height = view.getUint16(14, true);
  const first = view.getUint16(3, true), length = view.getUint16(5, true), paletteDepth = bytes[7];
  if (![1, 2, 3, 9, 10, 11].includes(type) || descriptor & 192 || !withinImagePreviewLimit(width, height) ||
      bytes[1] !== (indexed ? 1 : 0) ||
      (indexed ? ![8, 16].includes(depth) || !length || ![15, 16, 24, 32].includes(paletteDepth) || first + length > 65536 :
        gray ? ![8, 16].includes(depth) : ![15, 16, 24, 32].includes(depth)) ||
      !(indexed ? alpha === 0 || paletteDepth === 16 && alpha === 1 || paletteDepth === 32 && alpha === 8 : gray ? alpha === 0 || depth === 16 && alpha === 8 :
        alpha === 0 || depth === 16 && alpha === 1 || depth === 32 && alpha === 8)) return null;
  const paletteOffset = 18 + bytes[0], paletteStride = Math.ceil(paletteDepth / 8);
  const offset = paletteOffset + (indexed ? length * paletteStride : 0), stride = Math.ceil(depth / 8);
  let end = bytes.length, attributeType;
  const signature = "TRUEVISION-XFILE.\0";
  if (bytes.length >= 26 && [...signature].every((character, index) => bytes[bytes.length - 18 + index] === character.charCodeAt(0))) {
    end -= 26;
    const extension = view.getUint32(end, true);
    if (extension >= offset && extension + 495 <= end && view.getUint16(extension, true) === 495) {
      end = extension;
      if (bytes[extension + 494] <= 4) attributeType = bytes[extension + 494];
    }
  }
  if (offset > end || end - offset < (rle ? stride + 1 : width * height * stride)) return null;
  return { width, height, indexed, gray, rle, depth, descriptor, alpha,
    first, length, paletteDepth, paletteOffset, paletteStride, offset, stride, end, attributeType };
}

export function decodeTga(bytes) {
  const header = tgaHeader(bytes);
  if (!header) return null;
  const { width, height, indexed, gray, rle, depth, descriptor, alpha, first, length, paletteDepth,
    paletteOffset, paletteStride, stride, attributeType } = header;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const expand5 = value => value << 3 | value >> 2;
  const color = (offset, bits) => {
    if (bits === 15 || bits === 16) {
      const packed = view.getUint16(offset, true);
      const opacity = bits === 16 && (alpha === 1 || attributeType >= 2) ? (packed & 32768 ? 255 : 0) : 255;
      return (expand5(packed >> 10 & 31) | expand5(packed >> 5 & 31) << 8 | expand5(packed & 31) << 16 | opacity << 24) >>> 0;
    }
    return (bytes[offset + 2] | bytes[offset + 1] << 8 | bytes[offset] << 16 | (bits === 32 ? bytes[offset + 3] : 255) << 24) >>> 0;
  };
  const palette = indexed && new Uint32Array(length);
  if (palette) for (let i = 0; i < length; i++) palette[i] = color(paletteOffset + i * paletteStride, paletteDepth);
  const pixels = new Uint8Array(width * height * 4);
  const straightChannel = (sample, opacity) => Math.min(255, Math.round(sample * 255 / opacity));
  let offset = header.offset, count = 0;
  const sample = () => {
    if (offset + stride > header.end) return null;
    let value;
    if (indexed) {
      const index = depth === 8 ? bytes[offset] : view.getUint16(offset, true);
      if (index < first || index >= first + length) return null;
      value = palette[index - first];
    } else if (gray) value = (bytes[offset] * 0x010101 | (depth === 16 ? bytes[offset + 1] : 255) << 24) >>> 0;
    else value = color(offset, depth);
    offset += stride;
    if (attributeType === 0 || attributeType === 1) value = (value | 0xff000000) >>> 0;
    else if (attributeType === 4) {
      const opacity = value >>> 24;
      if (!opacity) return 0;
      value = (straightChannel(value & 255, opacity) | straightChannel(value >>> 8 & 255, opacity) << 8 |
        straightChannel(value >>> 16 & 255, opacity) << 16 | opacity << 24) >>> 0;
    }
    return value;
  };
  const write = value => {
    const x = count % width, y = Math.floor(count / width);
    const target = ((descriptor & 32 ? y : height - 1 - y) * width + (descriptor & 16 ? width - 1 - x : x)) * 4;
    pixels[target] = value & 255;
    pixels[target + 1] = value >>> 8 & 255;
    pixels[target + 2] = value >>> 16 & 255;
    pixels[target + 3] = value >>> 24;
    count++;
  };
  while (count < width * height) {
    let packet = 1, repeated = false;
    if (rle) {
      if (offset >= header.end) return null;
      const tag = bytes[offset++];
      packet = (tag & 127) + 1;
      repeated = Boolean(tag & 128);
      if (packet > width * height - count) return null;
    }
    const value = repeated && sample();
    if (repeated && value === null) return null;
    for (let i = 0; i < packet; i++) {
      const next = repeated ? value : sample();
      if (next === null) return null;
      write(next);
    }
  }
  return { width, height, pixels };
}

export function encodeTgaCrop(decoded, bounds) {
  if (!decoded || !Array.isArray(bounds) || bounds.length !== 4 || !bounds.every(Number.isSafeInteger)) return null;
  const { width: sourceWidth, height: sourceHeight, pixels } = decoded;
  const [left, top, width, height] = bounds;
  if (!withinImagePreviewLimit(sourceWidth, sourceHeight) || !(pixels instanceof Uint8Array) ||
      pixels.length !== sourceWidth * sourceHeight * 4 || !withinImagePreviewLimit(width, height) ||
      left < 0 || top < 0 || width > sourceWidth - left || height > sourceHeight - top) return null;

  // shortcut: save edited pixels as uncompressed 32-bit TGA; retain source encoding if file growth becomes material.
  const bytes = new Uint8Array(18 + width * height * 4);
  const header = new DataView(bytes.buffer);
  bytes[2] = 2;
  header.setUint16(12, width, true);
  header.setUint16(14, height, true);
  bytes[16] = 32;
  bytes[17] = 0x28;
  let target = 18;
  for (let y = top; y < top + height; y++) {
    const start = (y * sourceWidth + left) * 4;
    for (let pixel = start; pixel < start + width * 4; pixel += 4, target += 4) {
      bytes[target] = pixels[pixel + 2];
      bytes[target + 1] = pixels[pixel + 1];
      bytes[target + 2] = pixels[pixel];
      bytes[target + 3] = pixels[pixel + 3];
    }
  }
  return bytes;
}

export async function tgaPng(bytes) {
  const decoded = decodeTga(bytes);
  if (!decoded) return null;
  try {
    const { width, height, pixels } = decoded;
    const header = new Uint8Array(13), view = new DataView(header.buffer);
    view.setUint32(0, width);
    view.setUint32(4, height);
    header[8] = 8;
    header[9] = 6;
    let y = 0;
    const rows = new ReadableStream({ pull(controller) {
      if (y === height) { controller.close(); return; }
      const row = new Uint8Array(1 + width * 4);
      row.set(pixels.subarray(y * width * 4, ++y * width * 4), 1);
      controller.enqueue(row);
    } });
    const compressed = new Uint8Array(await new Response(rows.pipeThrough(new CompressionStream("deflate"))).arrayBuffer());
    return new Blob([new Uint8Array(pngSignature), pngChunk("IHDR", header), pngChunk("IDAT", compressed),
      pngChunk("IEND", new Uint8Array())], { type: "image/png" });
  } catch {
    return null;
  }
}

export function withinImagePreviewLimit(width, height) {
  return Number.isSafeInteger(width) && Number.isSafeInteger(height) && width > 0 && height > 0 &&
    width <= 16384 && height <= 16384 && width * height <= MAX_IMAGE_PIXELS;
}

export function svgRasterSize(attrs) {
  return [attrs?.width, attrs?.height].map((value) => {
    const size = Number(value);
    return Number.isSafeInteger(size) && size > 0 ? size : null;
  });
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

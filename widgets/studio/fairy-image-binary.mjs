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

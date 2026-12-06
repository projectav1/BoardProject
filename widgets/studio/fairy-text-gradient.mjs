const textureCaches = new WeakMap();
const textureLimit = 64;
const textureSize = 65;

export function textGradient(value) {
  if (typeof value !== "string") return undefined;
  const parts = value.split(",");
  if (parts.length < 2) return undefined;
  const colors = parts.slice(0, 4).map((part) => {
    const hex = part.trim().replace(/^#/, "");
    if (!/^(?:[\da-f]{6}|[\da-f]{8})$/i.test(hex)) return undefined;
    const channels = hex.slice(-6).match(/../g).map((byte) => parseInt(byte, 16));
    channels.push(hex.length === 8 ? parseInt(hex.slice(0, 2), 16) / 255 : 1);
    return channels;
  });
  if (colors.some((color) => !color)) return undefined;
  const [topLeft, bottomLeft, topRight = topLeft, bottomRight = colors[2] ?? bottomLeft] = colors;
  return [topLeft, topRight, bottomRight, bottomLeft];
}

export function gradientPixel(corners, u, v) {
  const [topLeft, topRight, bottomRight, bottomLeft] = corners;
  return topLeft.map((_, channel) => u + v <= 1
    ? topLeft[channel] * (1 - u - v) + topRight[channel] * u + bottomLeft[channel] * v
    : topRight[channel] * (1 - v) + bottomRight[channel] * (u + v - 1) + bottomLeft[channel] * (1 - u));
}

export function gradientTexture(doc, corners) {
  if (!doc?.createElement) return undefined;
  let cache = textureCaches.get(doc);
  const key = JSON.stringify(corners);
  if (cache?.has(key)) {
    const texture = cache.get(key);
    cache.delete(key);
    cache.set(key, texture);
    return texture;
  }
  try {
    const canvas = doc.createElement("canvas");
    canvas.width = canvas.height = textureSize;
    const context = canvas.getContext("2d");
    if (!context) return undefined;
    const image = context.createImageData(textureSize, textureSize);
    // shortcut: A 65-pixel color texture approximates subpixel triangle interpolation; increase it if large glyphs expose quantization.
    for (let y = 0; y < textureSize; y++) {
      for (let x = 0; x < textureSize; x++) {
        const rgba = gradientPixel(corners, x / (textureSize - 1), y / (textureSize - 1));
        const offset = (y * textureSize + x) * 4;
        for (let channel = 0; channel < 3; channel++) image.data[offset + channel] = Math.round(rgba[channel]);
        image.data[offset + 3] = Math.round(rgba[3] * 255);
      }
    }
    context.putImageData(image, 0, 0);
    const href = canvas.toDataURL();
    if (!href || href === "data:,") return undefined;
    const texture = { href, size: textureSize };
    if (!cache) {
      cache = new Map();
      textureCaches.set(doc, cache);
    }
    if (cache.size >= textureLimit) cache.delete(cache.keys().next().value);
    cache.set(key, texture);
    return texture;
  } catch {
    return undefined;
  }
}

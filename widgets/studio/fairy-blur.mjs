import { toLinearColor, toScreenColor } from "./fairy-blend.mjs";

const linearByte = Float64Array.from({ length: 256 }, (_, byte) => toLinearColor(byte / 255));

export function blurClipPredicate(points, { x, y, width, height }, pixelWidth, pixelHeight) {
  if (!points.length) return () => false;
  const [[x0, y0], [x1, y1], , [x3, y3]] = points;
  const ux = x1 - x0, uy = y1 - y0, vx = x3 - x0, vy = y3 - y0;
  const determinant = ux * vy - uy * vx;
  if (!determinant) return () => false;
  return (column, row) => {
    const dx = x + (column + .5) * width / pixelWidth - x0;
    const dy = y + (row + .5) * height / pixelHeight - y0;
    const u = (dx * vy - dy * vx) / determinant;
    const v = (ux * dy - uy * dx) / determinant;
    return u >= 0 && u <= 1 && v >= 0 && v <= 1;
  };
}

function sampleAxis(sourceSize, targetSize, offset) {
  return Array.from({ length: targetSize }, (_, index) => {
    const center = (index + .5) * sourceSize / targetSize - .5;
    return (offset ? [-offset, offset] : [0]).map((delta) => {
      const position = Math.max(0, Math.min(sourceSize - 1, center + delta));
      const first = Math.floor(position);
      return [first, Math.min(sourceSize - 1, first + 1), position - first];
    });
  });
}

function resample(source, width, height, nextWidth, nextHeight, offset, linear) {
  const xs = sampleAxis(width, nextWidth, offset);
  const ys = sampleAxis(height, nextHeight, offset);
  const result = new Uint8ClampedArray(nextWidth * nextHeight * 4);
  const weight = offset ? .25 : 1;
  for (let y = 0; y < nextHeight; y++) for (let x = 0; x < nextWidth; x++) {
    const to = (y * nextWidth + x) * 4;
    for (let channel = 0; channel < 4; channel++) {
      const encoded = linear && channel !== 3;
      const values = encoded ? linearByte : null;
      let sum = 0;
      for (const [y0, y1, dy] of ys[y]) for (const [x0, x1, dx] of xs[x]) {
        const i = (y0 * width + x0) * 4 + channel;
        const j = (y1 * width + x0) * 4 + channel;
        const shift = (x1 - x0) * 4;
        const a = source[i], b = source[i + shift], c = source[j], d = source[j + shift];
        const top = values ? values[a] * (1 - dx) + values[b] * dx : a * (1 - dx) + b * dx;
        const bottom = values ? values[c] * (1 - dx) + values[d] * dx : c * (1 - dx) + d * dx;
        sum += top * (1 - dy) + bottom * dy;
      }
      const value = sum * weight;
      result[to + channel] = encoded ? 255 * toScreenColor(value) : value;
    }
  }
  return result;
}

function upscale(source, width, height, nextWidth, nextHeight, linear) {
  const xs = sampleAxis(width, nextWidth, 0);
  const ys = sampleAxis(height, nextHeight, 0);
  const result = new Uint8ClampedArray(nextWidth * nextHeight * 4);
  const rowLength = nextWidth * 4;
  // Nearby output rows reuse the same two horizontal samples. Keep their full precision until the output store.
  let top = new Float64Array(rowLength), bottom = new Float64Array(rowLength);
  let topIndex = -1, bottomIndex = -1;

  function horizontal(row, output) {
    const from = row * width * 4;
    for (let x = 0, to = 0; x < nextWidth; x++, to += 4) {
      const [[x0, x1, dx]] = xs[x];
      const i = from + x0 * 4, j = from + x1 * 4;
      const left = 1 - dx;
      let channel = 0;
      if (linear) for (; channel < 3; channel++) {
        output[to + channel] = linearByte[source[i + channel]] * left + linearByte[source[j + channel]] * dx;
      }
      for (; channel < 4; channel++) output[to + channel] = source[i + channel] * left + source[j + channel] * dx;
    }
  }

  for (let y = 0, to = 0; y < nextHeight; y++) {
    const [[y0, y1, dy]] = ys[y];
    if (topIndex !== y0) {
      if (bottomIndex === y0) {
        [top, bottom] = [bottom, top];
        bottomIndex = topIndex;
      } else horizontal(y0, top);
      topIndex = y0;
    }
    const second = y0 === y1 ? top : bottom;
    if (y0 !== y1 && bottomIndex !== y1) {
      horizontal(y1, bottom);
      bottomIndex = y1;
    }
    const upper = 1 - dy;
    for (let i = 0; i < rowLength; i += 4, to += 4) {
      let channel = 0;
      if (linear) for (; channel < 3; channel++) {
        result[to + channel] = 255 * toScreenColor(top[i + channel] * upper + second[i + channel] * dy);
      }
      for (; channel < 4; channel++) result[to + channel] = top[i + channel] * upper + second[i + channel] * dy;
    }
  }
  return result;
}

// Local painting-target RGBA bytes, with width and height in capture texels.
// Linear captures store RGB as sRGB. Alpha is always independent and never decoded or premultiplied again.
export function fairyBlurPixels(pixels, width, height, { amount = 1, colorSpace = "gamma" } = {}) {
  if (!Number.isSafeInteger(width) || width < 1 || !Number.isSafeInteger(height) || height < 1 ||
      !Number.isSafeInteger(width * height * 4) || pixels.length !== width * height * 4) {
    throw new RangeError("Invalid FairyGUI blur capture size");
  }
  const smallWidth = Math.floor(width / 8), smallHeight = Math.floor(height / 8);
  // Native allocates a zero-sized texture below 8 texels. Keep the unfiltered capture in that case.
  if (!(amount >= .01) || !Number.isFinite(amount) || !smallWidth || !smallHeight) return new Uint8ClampedArray(pixels);
  const linear = colorSpace === "linear";
  // Each FairyGUI pass samples a clamped texture and writes a fresh 8-bit render target.
  let small = resample(pixels, width, height, smallWidth, smallHeight, 1, linear);
  small = resample(small, smallWidth, smallHeight, smallWidth, smallHeight, .5, linear);
  small = resample(small, smallWidth, smallHeight, smallWidth, smallHeight, amount + .5, linear);
  return upscale(small, smallWidth, smallHeight, width, height, linear);
}

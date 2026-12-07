function findGlyph4(view) {
  if (view.byteLength < 16) return undefined;
  const count = view.getUint16(6) / 2;
  const starts = 16 + count * 2;
  const deltas = starts + count * 2;
  const offsets = deltas + count * 2;
  const array = offsets + count * 2;
  if (!Number.isInteger(count) || !count || array > view.byteLength) return undefined;

  let previousEnd = -1;
  for (let index = 0; index < count; index++) {
    const low = view.getUint16(starts + index * 2);
    const high = view.getUint16(14 + index * 2);
    const field = offsets + index * 2;
    const offset = view.getUint16(field);
    const address = field + offset;
    if (low <= previousEnd || high < low || offset &&
        (offset % 2 || address < array || address + 2 * (high - low + 1) > view.byteLength)) return undefined;
    previousEnd = high;
  }

  return (code) => {
    if (code > 0xffff) return 0;
    let first = 0, end = count;
    while (first < end) {
      const middle = (first + end) >>> 1;
      if (view.getUint16(14 + middle * 2) < code) first = middle + 1;
      else end = middle;
    }
    if (first === count) return 0;
    const low = view.getUint16(starts + first * 2);
    if (code < low) return 0;
    const delta = view.getInt16(deltas + first * 2);
    const field = offsets + first * 2;
    const offset = view.getUint16(field);
    if (!offset) return (code + delta) & 0xffff;
    const glyph = view.getUint16(field + offset + (code - low) * 2);
    return glyph ? (glyph + delta) & 0xffff : 0;
  };
}

function findGlyph12(view) {
  if (view.byteLength < 16) return undefined;
  const count = view.getUint32(12);
  if (!count || 16 + count * 12 > view.byteLength) return undefined;

  let previousEnd = -1;
  for (let index = 0; index < count; index++) {
    const group = 16 + index * 12;
    const start = view.getUint32(group);
    const end = view.getUint32(group + 4);
    if (start <= previousEnd || end < start || end > 0x10ffff) return undefined;
    previousEnd = end;
  }

  return (code) => {
    let first = 0, end = count;
    while (first < end) {
      const middle = Math.floor((first + end) / 2);
      const group = 16 + middle * 12;
      const start = view.getUint32(group);
      if (code < start) end = middle;
      else if (code > view.getUint32(group + 4)) first = middle + 1;
      else return view.getUint32(group + 8) + code - start;
    }
    return 0;
  };
}

function unicodeGlyph(cmap) {
  if (cmap.byteLength < 4 || cmap.getUint16(0) !== 0) return undefined;
  const count = cmap.getUint16(2);
  if (4 + count * 8 > cmap.byteLength) return undefined;
  let bmp;
  for (let index = count - 1; index >= 0; index--) {
    const record = 4 + index * 8;
    const platform = cmap.getUint16(record);
    const encoding = cmap.getUint16(record + 2);
    if (platform !== 0 && (platform !== 3 || encoding !== 1 && encoding !== 10)) continue;
    const offset = cmap.getUint32(record + 4);
    if (offset < 4 + count * 8 || offset + 8 > cmap.byteLength) continue;
    const format = cmap.getUint16(offset);
    if (format !== 4 && format !== 12 || format === 4 && bmp) continue;
    const length = format === 4 ? cmap.getUint16(offset + 2) : cmap.getUint32(offset + 4);
    if (offset + length > cmap.byteLength) continue;
    const view = new DataView(cmap.buffer, cmap.byteOffset + offset, length);
    const lookup = format === 4 ? findGlyph4(view) : findGlyph12(view);
    if (format === 12 && lookup) return lookup;
    if (format === 4) bmp = lookup;
  }
  return bmp;
}

function firstCollectionDirectory(font) {
  const version = font.getUint32(4);
  if (version !== 0x00010000 && version !== 0x00020000) return undefined;
  const count = font.getUint32(8);
  const headerEnd = 12 + count * 4 + (version === 0x00020000 ? 12 : 0);
  if (!count || headerEnd > font.byteLength) return undefined;
  const directory = font.getUint32(12);
  return directory >= headerEnd && directory % 4 === 0 ? directory : undefined;
}

function openTypeTables(font, directory) {
  const count = font.getUint16(directory + 4);
  const end = directory + 12 + count * 16;
  if (end > font.byteLength) return undefined;
  const tables = new Map();
  for (let index = 0; index < count; index++) {
    const record = directory + 12 + index * 16;
    const tag = String.fromCharCode(...new Uint8Array(font.buffer, record, 4));
    const offset = font.getUint32(record + 8);
    const length = font.getUint32(record + 12);
    if (offset + length > font.byteLength || tables.has(tag) ||
        length && offset < end && offset + length > directory) return undefined;
    tables.set(tag, new DataView(font.buffer, offset, length));
  }
  return tables;
}

function checksum(view, start, end) {
  let sum = 0;
  for (let offset = start; offset < end; offset += 4) sum = (sum + view.getUint32(offset)) >>> 0;
  return sum;
}

function standaloneFace(signature, tables, maxLength) {
  // The collection's signature covers different bytes than the face sent to FontFace.
  const tags = [...tables.keys()].filter((tag) => tag !== "DSIG").sort();
  const head = tables.get("head");
  if (!head || head.byteLength < 12 || tags.length > 4095) return undefined;
  const dataStart = 12 + tags.length * 16;
  const padded = (length) => Math.ceil(length / 4) * 4;
  const length = tags.reduce((total, tag) => total + padded(tables.get(tag).byteLength), dataStart);
  if (length > maxLength) return undefined;

  const bytes = new Uint8Array(length);
  const face = new DataView(bytes.buffer);
  const selector = Math.floor(Math.log2(tags.length));
  const searchRange = 16 * 2 ** selector;
  face.setUint32(0, signature);
  face.setUint16(4, tags.length);
  face.setUint16(6, searchRange);
  face.setUint16(8, selector);
  face.setUint16(10, tags.length * 16 - searchRange);

  let offset = dataStart, adjustment;
  for (const [index, tag] of tags.entries()) {
    const table = tables.get(tag);
    const record = 12 + index * 16;
    const next = offset + padded(table.byteLength);
    for (let i = 0; i < 4; i++) bytes[record + i] = tag.charCodeAt(i);
    bytes.set(new Uint8Array(table.buffer, table.byteOffset, table.byteLength), offset);
    if (tag === "head") {
      adjustment = offset + 8;
      face.setUint32(adjustment, 0);
    }
    face.setUint32(record + 4, checksum(face, offset, next));
    face.setUint32(record + 8, offset);
    face.setUint32(record + 12, table.byteLength);
    offset = next;
  }
  face.setUint32(adjustment, 0xb1b0afba - checksum(face, 0, length));
  return bytes.buffer;
}

function roundFixed(value, unit) {
  const rounded = Math.floor((Math.abs(value) + unit / 2) / unit);
  return value < 0 && rounded ? -rounded : rounded;
}

// Adapted from FreeType fttrigon.c by David Turner, Robert Wilhelm and Werner Lemberg (freetype-license.txt).
function componentOffsetScale(first, second) {
  if (!first || !second) return Math.abs(first || second) * 4;
  const shift = Math.clz32(Math.abs(first * 4) | Math.abs(second * 4)) - 2;
  let x = (first * 4) << shift;
  let y = (second * 4) << shift;
  if (y > x) [x, y] = y > -x ? [y, -x] : [-x, -y];
  else if (y < -x) [x, y] = [-y, x];
  for (let bit = 1; bit < 23; bit++) {
    const sign = y < 0 ? -1 : 0;
    const half = 1 << (bit - 1);
    const deltaX = ((y ^ sign) + half) >> bit;
    y -= ((x ^ sign) + half) >> bit;
    x += deltaX;
  }
  const fixed = Number((BigInt(x) * 0xdbd95b16n + 0x40000000n) >> 32n);
  return roundFixed(fixed, 2 ** shift);
}

export function trueTypeSubpixelScale(size, unitsPerEm) {
  const scale = Math.round(size * 64 * 65536 / unitsPerEm);
  return value => roundFixed(value * scale, 65536);
}

function openTypeHorizontalMetrics(tables, glyphs) {
  // shortcut: Use native browser measurement for variable fonts until calibrated against Unity.
  if (tables.has("fvar")) return undefined;
  const head = tables.get("head"), hhea = tables.get("hhea"), hmtx = tables.get("hmtx");
  if (!head || head.byteLength < 20 || !hhea || hhea.byteLength < 36 || !hmtx) return undefined;
  const units = head.getUint16(18);
  const widths = hhea.getUint16(34);
  if (units < 16 || units > 16384 || !widths || widths > glyphs || hmtx.byteLength < 4 * widths + 2 * (glyphs - widths)) return undefined;

  return {
    units,
    advance: glyph => hmtx.getUint16(Math.min(glyph, widths - 1) * 4),
    leftBearing: glyph => hmtx.getInt16(glyph < widths ? glyph * 4 + 2 : widths * 4 + (glyph - widths) * 2),
  };
}

function simpleGlyphPoints(glyf, start, end, contours, points, scale, outline) {
  const endpoints = start + 10;
  let cursor = endpoints + contours * 2;
  if (cursor + 2 > end) return false;
  let last = -1;
  for (let index = endpoints; index < cursor; index += 2) {
    const endpoint = glyf.getUint16(index);
    if (endpoint <= last) return false;
    last = endpoint;
  }
  cursor += 2 + glyf.getUint16(cursor);
  const count = last + 1, first = points.length;
  if (cursor > end || first + count * 2 > 131072) return false;
  const flags = new Uint8Array(count);
  for (let index = 0; index < count;) {
    if (cursor >= end) return false;
    const flag = glyf.getUint8(cursor++);
    let repeat = 1;
    if (flag & 8) {
      if (cursor >= end) return false;
      repeat += glyf.getUint8(cursor++);
    }
    if (index + repeat > count) return false;
    flags.fill(flag, index, index + repeat);
    index += repeat;
  }
  for (let axis = 0; axis < 2; axis++) {
    const short = 2 << axis, positiveOrSame = 16 << axis;
    let coordinate = 0;
    for (let index = 0; index < count; index++) {
      const flag = flags[index];
      if (flag & short) {
        if (cursor >= end) return false;
        coordinate += glyf.getUint8(cursor++) * (flag & positiveOrSame ? 1 : -1);
      } else if (!(flag & positiveOrSame)) {
        if (cursor + 2 > end) return false;
        coordinate += glyf.getInt16(cursor);
        cursor += 2;
      }
      if (coordinate < -32768 || coordinate > 32767) return false;
      const value = scale ? scale(coordinate) : coordinate;
      if (Math.abs(value) > 0x7fffffff) return false;
      points[first + index * 2 + axis] = value;
    }
  }
  if (outline) {
    for (const flag of flags) outline.onCurve.push(flag & 1);
    for (let index = 0; index < contours; index++) outline.ends.push(first / 2 + glyf.getUint16(endpoints + index * 2));
  }
  return true;
}

function trueTypeOutlines(tables, findGlyph, glyphs, horizontal) {
  // Variable glyph bounds can change with the selected variation coordinates.
  if (tables.has("fvar")) return undefined;
  const head = tables.get("head"), loca = tables.get("loca"), glyf = tables.get("glyf");
  if (!head || head.byteLength < 54 || !loca || !glyf || head.getInt16(52) !== 0) return undefined;
  const unitsPerEm = head.getUint16(18);
  const format = head.getInt16(50);
  if (unitsPerEm < 16 || unitsPerEm > 16384 || format !== 0 && format !== 1) return undefined;
  const stride = format === 0 ? 2 : 4;
  if (loca.byteLength < (glyphs + 1) * stride) return undefined;
  const offset = format === 0 ? (glyph) => loca.getUint16(glyph * stride) * 2
    : (glyph) => loca.getUint32(glyph * stride);
  const glyphMetrics = new Map();

  function compositePart(cursor, end) {
    if (cursor + 4 > end) return;
    const flags = glyf.getUint16(cursor);
    const child = glyf.getUint16(cursor + 2);
    const argSize = flags & 1 ? 2 : 1;
    const matrix = flags & 0xc8;
    if (child >= glyphs || matrix && (matrix & (matrix - 1)) ||
        flags & 0xe000 || (flags & 0x1800) === 0x1800) return;
    const matrixSize = matrix === 0x80 ? 8 : matrix === 0x40 ? 4 : matrix === 8 ? 2 : 0;
    const next = cursor + 4 + 2 * argSize + matrixSize;
    if (next <= end) return { flags, child, argSize, matrixSize, next };
  }

  function horizontalGlyph(glyph, depth = 0) {
    if (!horizontal || depth > 32) return;
    if (glyphMetrics.has(glyph)) return glyphMetrics.get(glyph);
    const start = offset(glyph), end = offset(glyph + 1);
    if (end < start || end > glyf.byteLength || (end !== start && end - start < 10)) return;
    const contours = end === start ? 0 : glyf.getInt16(start);
    let source;
    if (contours < 0) {
      let cursor = start + 10;
      for (let count = 0; ; count++) {
        const part = compositePart(cursor, end);
        if (!part || count >= 4096) return;
        // FreeType keeps the last component that declares USE_MY_METRICS.
        if (part.flags & 0x0200) source = part.child;
        if (!(part.flags & 0x0020)) break;
        cursor = part.next;
      }
    }
    const metrics = source === undefined
      ? { advance: horizontal.advance(glyph), origin: (contours ? glyf.getInt16(start + 2) : 0) - horizontal.leftBearing(glyph) }
      : horizontalGlyph(source, depth + 1);
    if (metrics) glyphMetrics.set(glyph, metrics);
    return metrics;
  }

  function characterGlyph(character) {
    const code = typeof character === "string" ? character.codePointAt(0) : character;
    if (!Number.isInteger(code) || code < 0 || code > 0x10ffff ||
        typeof character === "string" && character.length !== (code > 0xffff ? 2 : 1)) return 0;
    const glyph = findGlyph(code);
    return glyph < glyphs ? glyph : 0;
  }

  function appendGlyph(glyph, points, budget, depth) {
    if (glyph >= glyphs || depth > 32 || budget.remaining === 0) return false;
    budget.remaining--;
    const start = offset(glyph), end = offset(glyph + 1);
    if (end < start || end > glyf.byteLength) return false;
    if (start === end) return true;
    if (end - start < 10) return false;
    const contours = glyf.getInt16(start);
    const { scale, multiply, limit, outline } = budget;
    if (contours >= 0) return !contours || simpleGlyphPoints(glyf, start, end, contours, points, scale, outline);

    const parent = points.length;
    let cursor = start + 10, flags, instructions = false;
    do {
      const part = compositePart(cursor, end);
      if (!part) return false;
      flags = part.flags;
      const { child, argSize, matrixSize } = part;
      cursor += 4;
      const words = argSize === 2, translated = flags & 2;
      const argument = (index) => {
        if (translated) return words ? glyf.getInt16(index) : glyf.getInt8(index);
        return words ? glyf.getUint16(index) : glyf.getUint8(index);
      };
      let x = argument(cursor), y = argument(cursor + argSize);
      cursor += 2 * argSize;
      let a = 16384, b = 0, c = 0, d = 16384;
      if (matrixSize) {
        a = d = glyf.getInt16(cursor);
        if (matrixSize > 2) d = glyf.getInt16(cursor + matrixSize - 2);
        if (matrixSize === 8) {
          b = glyf.getInt16(cursor + 2);
          c = glyf.getInt16(cursor + 4);
        }
        cursor += matrixSize;
      }
      const first = points.length;
      if (!appendGlyph(child, points, budget, depth + 1)) return false;
      if (!translated) {
        const base = parent + x * 2, match = first + y * 2;
        if (base >= first || match >= points.length) return false;
        x = points[base] - multiply(a, points[match]) - multiply(c, points[match + 1]);
        y = points[base + 1] - multiply(b, points[match]) - multiply(d, points[match + 1]);
      } else {
        if (flags & 0x0800) {
          if (scale) {
            x = roundFixed(componentOffsetScale(a, c) * x, 65536);
            y = roundFixed(componentOffsetScale(d, b) * y, 65536);
          } else {
            [x, y] = [multiply(a, x) + multiply(c, y), multiply(b, x) + multiply(d, y)];
          }
        }
        if (scale) {
          x = scale(x);
          y = scale(y);
        }
      }
      for (let index = first; index < points.length; index += 2) {
        const childX = points[index], childY = points[index + 1];
        const nextX = multiply(a, childX) + multiply(c, childY) + x;
        const nextY = multiply(b, childX) + multiply(d, childY) + y;
        if (Math.abs(nextX) > limit || Math.abs(nextY) > limit) return false;
        points[index] = nextX;
        points[index + 1] = nextY;
      }
      instructions ||= Boolean(flags & 0x0100);
    } while (flags & 0x20);
    return !instructions || cursor + 2 <= end && cursor + 2 + glyf.getUint16(cursor) <= end;
  }

  function outlinePoints(character, scale, outline) {
    const glyph = characterGlyph(character);
    const points = [];
    const multiply = scale ? (factor, value) => roundFixed(factor * value, 16384) : (factor, value) => factor * value / 16384;
    if (!glyph || !appendGlyph(glyph, points, { remaining: 4096, scale, multiply, outline, limit: scale ? 0x7fffffff : 65536 }, 0)) return undefined;
    if (!points.length) return null;
    const origin = scale && horizontalGlyph(glyph)?.origin;
    if (origin) {
      const shift = scale(origin);
      for (let index = 0; index < points.length; index += 2) points[index] -= shift;
    }
    return points;
  }

  return {
    unitsPerEm,
    horizontalGlyph,
    glyphBounds(character) {
      const glyph = characterGlyph(character);
      if (!glyph) return undefined;
      const start = offset(glyph), end = offset(glyph + 1);
      if (end < start || end > glyf.byteLength) return undefined;
      // Empty glyphs have no drawable area even though they may have an advance.
      if (start === end) return null;
      if (end - start < 10) return undefined;
      if (glyf.getInt16(start) === 0) return null;
      const xMin = glyf.getInt16(start + 2), yMin = glyf.getInt16(start + 4);
      const xMax = glyf.getInt16(start + 6), yMax = glyf.getInt16(start + 8);
      return xMin <= xMax && yMin <= yMax ? { xMin, yMin, xMax, yMax } : undefined;
    },
    glyphPoints(character) {
      // Keep design coordinates independent of hinting and pixel-grid rounding.
      return outlinePoints(character);
    },
    glyphSubpixels(character, rasterSize) {
      if (!Number.isInteger(rasterSize) || rasterSize < 1 || rasterSize > 65535) return undefined;
      return outlinePoints(character, trueTypeSubpixelScale(rasterSize, unitsPerEm));
    },
    glyphContours(character, rasterSize) {
      if (!Number.isInteger(rasterSize) || rasterSize < 1 || rasterSize > 65535) return undefined;
      const outline = { onCurve: [], ends: [] };
      const points = outlinePoints(character, trueTypeSubpixelScale(rasterSize, unitsPerEm), outline);
      return points ? { points, ...outline } : points;
    },
  };
}

export function readOpenTypeFont(buffer, { cffAdvances = false } = {}) {
  const font = new DataView(buffer);
  if (font.byteLength < 12) return {};
  const collection = font.getUint32(0) === 0x74746366;
  const directory = collection ? firstCollectionDirectory(font) : 0;
  if (directory === undefined || directory + 12 > font.byteLength) return {};
  const signature = font.getUint32(directory);
  if (signature !== 0x00010000 && signature !== 0x4f54544f) return {};
  const tables = openTypeTables(font, directory);
  if (collection) {
    if (!tables) return {};
    // FairyGUI loads the file's first face. Standalone bytes also work in browsers that reject TTC.
    const source = standaloneFace(signature, tables, font.byteLength);
    return source ? { ...readOpenTypeFont(source, { cffAdvances }), source } : {};
  }
  const cmap = tables?.get("cmap"), maxp = tables?.get("maxp");
  if (!cmap || !maxp || maxp.byteLength < 6) return {};
  const glyphs = maxp.getUint16(4);
  const findGlyph = unicodeGlyph(cmap);
  if (!findGlyph || !glyphs) return {};
  const post = tables.get("post");
  const underlineMetrics = post?.byteLength >= 12
    ? { position: post.getInt16(8), thickness: post.getInt16(10) } : undefined;
  const trueType = signature === 0x00010000;
  const horizontal = (trueType || cffAdvances) && openTypeHorizontalMetrics(tables, glyphs);
  const { horizontalGlyph, ...outlines } = (trueType && trueTypeOutlines(tables, findGlyph, glyphs, horizontal)) || {};
  return {
    hasGlyph(code) {
      const index = findGlyph(code);
      return index < glyphs ? index !== 0 : undefined;
    },
    advance: horizontal ? (code, size, roundToPixels = true) => {
      const glyph = findGlyph(code);
      if (!glyph || glyph >= glyphs) return;
      const metrics = horizontalGlyph?.(glyph);
      const origin = metrics?.origin ?? 0;
      const advance = metrics?.advance ?? horizontal.advance(glyph);
      // FreeType scales both phantom points before subtracting the horizontal origin.
      const scale = trueTypeSubpixelScale(size, horizontal.units);
      const subpixels = scale(origin + advance) - scale(origin);
      return roundToPixels ? Math.floor((subpixels + 32) / 64) : subpixels / 64;
    } : undefined,
    ...outlines,
    ...(underlineMetrics && { underlineMetrics }),
  };
}

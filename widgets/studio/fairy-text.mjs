import { trueTypeSubpixelScale } from "./fairy-font.mjs";

const gutter = 2;
const ellipsisReserve = 2;

export { gutter as textGutter };
export const textMeshVertexLimit = 65000;

const number = (raw, fallback = 0) => raw !== undefined && raw !== null && raw !== "" && Number.isFinite(Number(raw)) ? Number(raw) : fallback;
const enabled = (value) => value === true || value === "true" || value === "1" || value === 1;

export function fairyTextOutline(attrs) {
  // FairyGUI XML enables the outline via strokeColor and stores its width as strokeSize.
  return attrs.strokeColor === undefined ? 0 : Math.max(0, number(String(attrs.strokeSize ?? "").trim(), 1));
}

function integerFromXml(value, fallback) {
  // FairyGUI reads authored text format integers with Int32.TryParse.
  if (!/^[\t-\r ]*[+-]?[0-9]+[\t-\r ]*$/.test(value)) return fallback;
  const integer = Number(value);
  return integer < -2147483648 || integer > 2147483647 ? fallback : integer;
}

export function fairyFontSize(value, fallback) {
  const size = integerFromXml(value);
  return size > 0 ? size : fallback;
}

export function inlineImageExtent(value, intrinsic, empty) {
  const percent = value?.endsWith("%");
  const authored = integerFromXml(percent ? value.slice(0, -1) : value);
  const extent = authored === undefined ? intrinsic
    : percent ? Math.ceil(Math.fround(Math.fround(authored / 100) * intrinsic)) : authored;
  return Math.min(1e6, Math.max(0, extent || empty));
}

function spacingFromXml(value, fallback, published) {
  const spacing = integerFromXml(value, fallback);
  // Published packages store spacing in signed 16-bit fields.
  return published ? (spacing << 16) >> 16 : spacing;
}

const round = (value) => {
  const floor = Math.floor(value);
  return value - floor === .5 && floor % 2 === 0 ? floor : Math.round(value);
};

const editorFontScale = .8;
const scriptFontScale = Math.fround(.58);
const scriptFontOffset = Math.fround(.33);

function externalFontFormat(size, textScale = 1) {
  const rasterSize = Math.max(1, Math.floor(Math.fround(Math.fround(size * textScale) * 1.25)));
  const baseline = Math.fround(rasterSize * editorFontScale);
  return { rasterSize, size: baseline, descent: Math.fround(round(rasterSize * 1.25) * editorFontScale) - baseline };
}

export function externalGlyphQuad(font, character, rasterSize) {
  const points = font.glyphSubpixels?.(character, rasterSize);
  if (points === undefined) return undefined;
  if (points === null) return [0, 0, 0, 0];
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (let index = 0; index < points.length; index += 2) {
    const x = points[index], y = -points[index + 1];
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  return [left, top, right, bottom].map((value) => Math.fround(value * editorFontScale / 64));
}

export function externalGlyphRasterBounds(quad) {
  const [left, top, right, bottom] = quad.map((axis) => Math.round(axis * 64 / editorFontScale) / 64);
  const x = Math.floor(left), y = Math.floor(top);
  return [x, y, Math.ceil(right) - x, Math.ceil(bottom) - y];
}

export function externalTextDecoration(font, size, underline) {
  if (!font.underlineMetrics) return undefined;
  const { position, thickness } = font.underlineMetrics;
  const sample = font.samplePointSize;
  const ratio = Math.fround(size / sample);
  const scale = Math.fround(sample / font.unitsPerEm);
  let offset = Math.fround((position - Math.trunc(thickness / 2)) * scale);
  if (!underline) {
    const points = font.glyphSubpixels("x", sample);
    if (!points?.length) return undefined;
    let maxY = -Infinity;
    for (let index = 1; index < points.length; index += 2) maxY = Math.max(maxY, points[index]);
    offset = Math.fround(.4 * Math.ceil(maxY / 64));
  }
  return { offset: round(Math.fround(offset * ratio)), height: Math.max(1, Math.fround(Math.fround(thickness * scale) * ratio)) };
}

export function trueTypeGlyphQuad(font, character, rasterSize, { contentScale = 1, bold = false, italic = false } = {}) {
  const box = font.glyphBounds(character);
  if (box === undefined) return undefined;
  const logical = (pixels) => Math.fround(pixels / contentScale);
  let quad = [-1, -1, 1, 1];
  if (box !== null) {
    const subpixel = trueTypeSubpixelScale(rasterSize, font.unitsPerEm);
    const points = font.glyphSubpixels?.(character, rasterSize);
    let left = subpixel(box.xMin), right = subpixel(box.xMax);
    let bottom = subpixel(box.yMin), top = subpixel(box.yMax);
    if (points?.length || italic) {
      const outline = points ?? font.glyphPoints?.(character)?.map(subpixel);
      if (!outline?.length) return undefined;
      left = bottom = Infinity;
      right = top = -Infinity;
      for (let index = 0; index < outline.length; index += 2) {
        const y = outline[index + 1];
        const x = outline[index] + (italic ? Math.sign(y) * Math.floor((Math.abs(y) + 2) / 4) : 0);
        left = Math.min(left, x);
        right = Math.max(right, x);
        bottom = Math.min(bottom, y);
        top = Math.max(top, y);
      }
    }
    // Composite glyph headers can differ from their expanded 26.6 control box.
    quad = [Math.floor(left / 64) - 1, -Math.ceil(top / 64) - 1,
      Math.ceil(right / 64) + 1, -Math.floor(bottom / 64) + 1];
  }
  if (bold) {
    const strength = Math.fround(Math.max(1, rasterSize / 55));
    const expansion = box === null ? 0 : Math.round(strength);
    const top = Math.fround(-quad[1] + strength);
    const height = quad[1] - quad[3] - expansion;
    // CharacterInfo truncates the synthetic-bold rectangle after single-precision addition.
    quad[1] = -Math.trunc(top) || 0;
    quad[2] += expansion;
    quad[3] = -Math.trunc(Math.fround(top + height)) || 0;
  }
  return quad.map(logical);
}

export function trueTypeGlyphInk(font, character, rasterSize, { contentScale = 1, editor = false, italic = false } = {}) {
  const outline = font.glyphContours?.(character, rasterSize);
  if (!outline) return outline === null ? "" : undefined;
  const { points, onCurve, ends } = outline;
  const scale = (editor ? editorFontScale : 1 / contentScale) / 64;
  const positions = [];
  for (let index = 0; index < points.length; index += 2) {
    const y = points[index + 1];
    const shear = !italic ? 0 : editor ? y * .35 : Math.sign(y) * Math.floor((Math.abs(y) + 2) / 4);
    positions.push([(points[index] + shear) * scale, -y * scale]);
  }

  const midpoint = (left, right) => [(left[0] + right[0]) / 2, (left[1] + right[1]) / 2];
  let start = 0;
  let path = "";
  for (const end of ends) {
    const firstOn = onCurve[start];
    const lastOn = onCurve[end];
    const origin = firstOn ? positions[start] : lastOn ? positions[end] : midpoint(positions[start], positions[end]);
    const last = !firstOn && lastOn ? end - 1 : end;
    path += "M" + origin.join(" ");
    for (let index = firstOn ? start + 1 : start; index <= last; index++) {
      const point = positions[index];
      if (onCurve[index]) path += "L" + point.join(" ");
      else {
        const next = index < last ? positions[index + 1] : origin;
        const nextOn = index === last || onCurve[index + 1];
        const destination = nextOn ? next : midpoint(point, next);
        path += "Q" + point.join(" ") + " " + destination.join(" ");
        if (nextOn) index++;
      }
    }
    path += "Z";
    start = end + 1;
  }
  return path;
}

export function expandTextTemplate(text) {
  return text.replace(/\\\{|\{([^}]*)(\}|$)/g, (match, entry, closing) => {
    if (entry === undefined) return "{";
    if (!entry || !closing) return match;
    const separator = entry.indexOf("=");
    return separator < 0 ? "" : entry.slice(separator + 1);
  });
}

function addGlyphAdvance(pen, advance, spacing) {
  // FairyGUI stores spacing and glyph advances as separate float additions.
  if (pen !== 0) pen = Math.fround(pen + spacing);
  return Math.fround(pen + advance);
}

function constrainWidth(glyphs, spacing) {
  let width = 0;
  for (const glyph of glyphs) {
    if (glyph.advance > 0) width = addGlyphAdvance(width, glyph.advance, spacing);
  }
  return width;
}

function projectedRuns(glyphs) {
  const runs = [];
  for (const glyph of glyphs) {
    if (glyph.bitmap !== undefined) {
      if (glyph.bitmap) runs.push({ bitmap: glyph.bitmap, x: glyph.x, style: glyph.style, text: glyph.char });
      continue;
    }
    if (glyph.image) {
      runs.push({ image: glyph.image, x: Math.fround(glyph.x + 1), ascent: glyph.size });
      continue;
    }
    if (glyph.char === "\0") continue;
    const run = runs.at(-1);
    if (run?.style === glyph.style && run.platformFallback === glyph.platformFallback) {
      run.text += glyph.char;
      run.positions.push(glyph.x);
    } else runs.push({ style: glyph.style, size: glyph.size, text: glyph.char, positions: [glyph.x],
      ...(glyph.platformFallback && { platformFallback: true }),
      ...(glyph.offsetY && { offsetY: glyph.offsetY }),
      ...(glyph.editorRaster && { editorRaster: glyph.editorRaster }) });
  }
  return runs;
}

export function fairyTextLayout(runs, attrs, { width, height, input = false, measure, bitmapFor, externalFontFor, hasGlyph,
  editorSystemFont = false, contentScale = 1, published = false, allowFontFallback = false }) {
  const size = Math.max(1, integerFromXml(attrs.fontSize, 12));
  const baseStyle = {};
  const bitmap = bitmapFor?.(baseStyle);
  const external = externalFontFor?.(baseStyle);
  const f32 = Math.fround;
  const nominalLineHeight = bitmap ? (bitmap.resizable ? round(f32(f32(bitmap.lineHeight * size) / bitmap.size)) : bitmap.lineHeight)
    : external || editorSystemFont ? round(externalFontFormat(size).rasterSize * 1.25) * editorFontScale : round(size * 1.25);
  const leading = spacingFromXml(attrs.leading, 3, published);
  const tracking = spacingFromXml(attrs.letterSpacing, 0, published);
  const single = enabled(attrs.singleLine);
  const mode = attrs.autoSize || "both";
  const maxWidth = number(String(attrs.restrictSize ?? "").split(",")[1]);
  const wrap = maxWidth > 0 || mode !== "both" && !single;
  const fieldWidth = f32(width), fieldHeight = f32(height);
  const wrapWidth = f32((maxWidth > 0 ? f32(maxWidth) : fieldWidth) - 2 * gutter);
  const displayHeight = fieldHeight > 0 ? Math.max(fieldHeight, f32(nominalLineHeight)) : 0;
  const ellipsis = mode === "ellipsis";
  const toLogical = (pixels) => Math.fround(pixels / contentScale);

  function layout(factor) {
    const spacing = f32(tracking * factor);
    const betweenLines = f32((leading - 1) * factor);
    const formats = new Map();
    function formatFor(style) {
      let format = formats.get(style);
      if (!format) {
        const requestedSize = number(style.size, size);
        const face = bitmapFor?.(style);
        const editorFont = externalFontFor?.(style);
        const editor = editorFont || editorSystemFont;
        if (face) format = { face, scale: face.resizable ? f32(f32(requestedSize / face.size) * factor) : factor };
        else if (style.script) {
          const scale = editor ? 1.25 : contentScale;
          const pixels = Math.max(1, Math.floor(f32(f32(f32(requestedSize * factor) * scale) * scriptFontScale)));
          const ascent = editor ? (value) => f32(value * editorFontScale) : toLogical;
          const superscript = style.script === "sup";
          const rise = superscript ? f32(scriptFontOffset + f32(1 / scriptFontScale)) : f32(1 / scriptFontScale);
          const lineAscent = ascent(round(f32(pixels * rise)));
          const lineHeight = ascent(round(f32(f32(f32(pixels * 1.25) / scriptFontScale) +
            (superscript ? f32(pixels * scriptFontOffset) : 0))));
          const offsetY = superscript ? -round(f32(pixels * f32(rise - 1))) : round(f32(pixels * scriptFontOffset));
          format = { rasterSize: pixels, size: ascent(pixels), ascent: lineAscent, descent: lineHeight - lineAscent, offsetY, editorFont };
        } else if (editor) format = { ...externalFontFormat(requestedSize, factor), editorFont };
        else {
          // DynamicFont rounds glyph metrics in device pixels before returning to logical coordinates.
          const rasterSize = Math.max(1, Math.floor(f32(f32(requestedSize * factor) * contentScale)));
          const glyphSize = toLogical(rasterSize);
          format = { rasterSize, size: glyphSize, descent: toLogical(round(rasterSize * 1.25)) - glyphSize };
        }
        formats.set(style, format);
      }
      return format;
    }
    const measureGlyph = (char, style, format) => {
      if (format.face) {
        const { face, scale } = format;
        const space = char === " " || char === "\t";
        const record = !space && face.glyphs.get(char.codePointAt(0));
        const height = round(f32((space ? face.size : record?.lineHeight ?? 0) * scale));
        const width = round(f32((space ? face.size / 2 : record?.advance ?? 0) * scale));
        return { char, advance: char === "\t" ? width * 4 : width, size: height, descent: 0, style,
          bitmap: record?.picture ? { record, scale } : null, bitmapQuad: Boolean(record) };
      }
      const character = char === "\t" ? " " : char;
      const excluded = !allowFontFallback && hasGlyph?.(character, style) === false;
      const authored = excluded ? undefined : format.editorFont?.advance(character.codePointAt(0), format.rasterSize, false);
      if (!allowFontFallback && (excluded || format.editorFont && authored === undefined)) {
        return { char, advance: 0, size: 0, descent: 0, style, missing: true };
      }
      if (authored !== undefined) {
        const width = f32(f32(authored * editorFontScale) + (style.bold || enabled(attrs.bold) ? editorFontScale : 0));
        return { char, advance: char === "\t" ? width * 4 : width, size: format.size, descent: format.descent,
          ascent: format.ascent, offsetY: format.offsetY, style, editorRaster: format.rasterSize };
      }
      // Unity DynamicFont can obtain an OS glyph missing from the author's font face.
      const pixels = format.editorFont ? format.size * contentScale : format.rasterSize;
      const measured = Math.max(0, measure(character, pixels, style));
      // The Editor quantizes system glyphs in its 125% atlas, then scales the integer advances back.
      const advance = editorSystemFont ? f32(Math.round(measured) * editorFontScale) : toLogical(round(measured));
      const platformFallback = allowFontFallback && (format.editorFont || hasGlyph?.(character, style) === false);
      return { char, advance: char === "\t" ? advance * 4 : advance, size: format.size, descent: format.descent,
        ascent: format.ascent, offsetY: format.offsetY, style, ...(platformFallback && { platformFallback: true }) };
    };
    function glyph(char, style, format = formatFor(style)) {
      const glyphs = format.glyphs ??= new Map();
      let item = glyphs.get(char);
      if (!item) {
        item = measureGlyph(char, style, format);
        glyphs.set(char, item);
      }
      return item;
    }
    const base = bitmap ? glyph(" ", baseStyle) : formatFor(baseStyle);
    const lines = [];
    let chars = [], advance = 0, wordLength = 0, canMoveWord = false;
    let hasText = false;
    let widest = 0, marker;

    function finish(count, next, trailing) {
      // A superscript wrap can carry the entire line, leaving an empty native line.
      const picked = count === chars.length ? chars : chars.slice(0, Math.max(0, count));
      const previous = lines.at(-1);
      let baseline = 0, lineHeight = 0;
      // The native line grows as each glyph can extend its ascent or descent.
      for (const char of picked) {
        const ascent = char.ascent ?? char.size;
        if (ascent > baseline) {
          lineHeight = f32(lineHeight + f32(ascent - baseline));
          baseline = ascent;
        }
        const descent = f32(lineHeight - baseline);
        if (char.descent > descent) lineHeight = f32(lineHeight + f32(char.descent - descent));
      }
      lineHeight ||= previous?.height || (hasText ? size : nominalLineHeight);
      const y = previous ? Math.max(gutter, f32(previous.y + f32(previous.height + betweenLines))) : gutter;
      const lineWidth = constrainWidth(picked, spacing);
      widest = Math.max(widest, lineWidth);
      if (ellipsis && next && f32(y + lineHeight) < displayHeight) {
        marker = [lines.length, Math.max(0, count + Number(Boolean(trailing)) - ellipsisReserve)];
      }
      lines.push({ chars: picked, width: lineWidth, height: lineHeight, baseline, y, trailing });
      if (!next) return;
      chars = next;
      // Rebuild the wrap pen with tracking even for carried glyphs of zero advance.
      advance = next.reduce((offset, char) => addGlyphAdvance(offset, char.advance, spacing), 0);
      wordLength = 0;
      canMoveWord = false;
    }

    for (const { text, style, image } of runs) {
      // The SDK keeps one space for a surrogate pair unless it has an inline image.
      const parsed = image ? "\0" : text.replace(/\r\n?/g, "\n").replace(/[\u{10000}-\u{10ffff}]/gu, " ");
      const format = image || !parsed.length ? undefined : formatFor(style);
      for (const char of parsed) {
        hasText = true;
        if (char === "\n" && !single) {
          finish(chars.length, [], { char, style, advance: 0, missing: true });
          continue;
        }
        const ascent = image ? f32(image.height * f32(.8)) : 0;
        const item = image ? { char, style, image, advance: f32(image.width + 2), size: ascent, descent: f32(image.height - ascent) }
          : char === "\0" || char === "\n" ? { char, style, advance: 0, size: 0, descent: 0, missing: char === "\n" }
            : glyph(char, style, format);
        chars.push(item);
        if (item.advance !== 0) advance = addGlyphAdvance(advance, item.advance, spacing);
        if (char === "\0" || item.missing || item.bitmap === null && !item.size) canMoveWord = false;
        else if (/^[\t-\r \u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]$/.test(char)) { canMoveWord = true; wordLength = 0; }
        else if (canMoveWord && (style.script || /^[A-Za-z0-9."']$/.test(char))) wordLength++;
        else if (style.script && chars.length > 1) { canMoveWord = true; wordLength = 2; }
        else canMoveWord = false;
        if (advance > wrapWidth) {
          if (wrap) {
            const moveWord = canMoveWord && wordLength < 20 && chars.length > 2;
            const carry = moveWord ? wordLength : Number(chars.length > 1);
            const count = chars.length - carry - Number(moveWord);
            finish(count, carry ? chars.slice(-carry) : [], moveWord ? chars[count] : undefined);
          } else if (ellipsis && !marker) marker = [lines.length, Math.max(0, chars.length - ellipsisReserve - 1)];
        }
      }
    }
    finish(chars.length);
    const last = lines.at(-1);
    const textWidth = widest > 0 ? f32(widest + 2 * gutter) : 0;
    const textHeight = hasText ? f32(f32(last.y + last.height) + gutter) : 0;
    return { lines, wrap, spacing, fontSize: base.size, fontHeight: base.size + base.descent,
      lineHeight: base.size + base.descent + betweenLines, glyph,
      marker: textWidth > fieldWidth || textHeight > f32(fieldHeight + gutter) ? marker : undefined,
      textWidth: round(textWidth), textHeight: round(textHeight) };
  }

  let result = layout(1);
  if (mode === "shrink" && fieldWidth > 0 && fieldHeight > 0) {
    // Unity stores the shrink scale as a float before choosing the next glyph size.
    if (result.lines.length > 1 && result.textHeight > fieldHeight) {
      let low = 0, high = size;
      let factor = f32(Math.sqrt(f32(fieldHeight / result.textHeight)));
      let current = Math.floor(f32(size * factor));
      while (true) {
        result = layout(factor);
        if (result.textWidth > fieldWidth || result.textHeight > fieldHeight) high = current;
        else low = current;
        if (high - low <= 1 && (high === low || current !== high)) break;
        current = low + Math.floor((high - low) / 2);
        factor = f32(current / size);
      }
    } else if (result.textWidth > fieldWidth) {
      const factor = f32(fieldWidth / result.textWidth);
      result = layout(factor);
      if (result.textWidth > fieldWidth) {
        const smaller = Math.max(0, Math.floor(f32(size * factor)) - 1);
        result = layout(f32(smaller / size));
      }
    }
  }

  const autoWidth = mode === "both" ? Math.max(input ? size : 0, result.textWidth) : width;
  const autoHeight = mode === "both" || mode === "height" ? Math.max(input ? round(nominalLineHeight + 2 * gutter) : 0, result.textHeight) : height;
  return { ...result, mode, displayHeight, bitmap: Boolean(bitmap), suggestedSize: [autoWidth, autoHeight],
    canDecorate: (style) => hasGlyph?.("_", style) !== false };
}

export function projectFairyText(layout, attrs, width, height, input = false, softwareBoldFor) {
  const f32 = Math.fround;
  width = f32(width);
  // Empty text has zero measured height but still reserves one font line for alignment.
  const alignedHeight = layout.textHeight || layout.lines[0].height;
  const margin = layout.mode === "both" || layout.mode === "height" ? 0 : Math.max(0, f32(f32(height) - alignedHeight));
  const top = attrs.vAlign === "bottom" ? margin : attrs.vAlign === "middle" ? Math.floor(margin / 2) : 0;
  const bounds = f32(width - 2 * gutter);
  const clipEdge = f32(width - gutter + .5);
  const clipping = !input && (layout.mode === "none" || layout.mode === "ellipsis");
  const emptyLine = !layout.textWidth && layout.lines.length === 1;
  const underline = enabled(attrs.underline);
  const strike = enabled(attrs.strike);
  const bold = enabled(attrs.bold);
  const quadLimit = textMeshVertexLimit / 4;
  const fontQuads = (style) => (bold || style.bold) && softwareBoldFor?.(style) ? 5 : 1;
  const formatSize = (style) => fairyFontSize(style.size, Math.max(1, integerFromXml(attrs.fontSize, 12)));
  const activeDecorations = (style) => layout.canDecorate(style)
    ? [underline || style.underline, strike || style.strike] : [false, false];
  let quads = 0;
  let format = {};
  const lines = [];
  const inputLines = input && (attrs.blend === "none" || attrs.filter || attrs.colorFilter) ? [] : undefined;
  for (const [index, line] of layout.lines.entries()) {
    if (layout.marker && index > layout.marker[0]) break;
    const y = f32(line.y + top);
    if (clipping && index > 0 && f32(y + line.height) > layout.displayHeight) continue;
    const align = line.chars[0]?.style.align ?? attrs.align;
    const available = f32(bounds - line.width);
    const indent = align === "right" ? available : align === "center" ? Math.trunc(available / 2) : 0;
    const x = f32(gutter + Math.max(0, indent));
    const glyphs = [];
    const positions = inputLines && [];
    let pen = x;
    let endedAtEllipsis = false;
    const decorations = activeDecorations(format).map((active) => active ? x : undefined);
    const decorationRuns = !input && !layout.bitmap ? [] : undefined;
    const sizes = [formatSize(format), formatSize(format)];
    function setDecorations(active, position) {
      for (let index = 0; index < decorations.length; index++) {
        const start = decorations[index];
        if (active[index] && start === undefined) {
          decorations[index] = position;
          sizes[index] = index === 0 ? 0 : Infinity;
        }
        else if (!active[index] && start !== undefined) {
          const end = clipping ? Math.min(width - gutter, position) : position;
          if (end > start) {
            if (quads < quadLimit) decorationRuns?.push({ x: start, width: end - start, size: sizes[index],
              underline: index === 0, style: format });
            quads = Math.min(quadLimit, quads + fontQuads(format));
          }
          decorations[index] = undefined;
        }
      }
    }
    // FairyGUI stores the character count of each laid-out line as a signed short.
    const nativeCount = ((line.chars.length + Number(Boolean(line.trailing))) << 16) >> 16;
    const drawCount = emptyLine ? 0 : nativeCount;
    for (let column = 0; column < drawCount; column++) {
      const char = line.chars[column] ?? line.trailing;
      positions?.push(pen);
      const ending = layout.marker?.[0] === index && layout.marker[1] === column;
      const draw = ending ? layout.glyph("…", char.style) : char;
      // FairyGUI hides a replaced inline image but advances past its slot before drawing the ellipsis.
      const drawX = ending && char.image ? f32(pen + f32(char.advance + layout.spacing)) : pen;
      if (!layout.bitmap && !draw.image && draw.style !== format) {
        setDecorations(activeDecorations(draw.style), drawX);
        format = draw.style;
        if (decorationRuns) {
          const size = formatSize(format);
          sizes[0] = Math.max(sizes[0], size);
          sizes[1] = Math.min(sizes[1], size);
        }
      }
      const fits = draw.image ? pen === gutter || pen > gutter && f32(pen + draw.image.width) <= f32(width - gutter)
        : (pen === x && bounds >= 7) || f32(pen + draw.advance) <= clipEdge;
      if (!draw.missing && (ending || !clipping || fits)) {
        if (draw.image || quads < quadLimit) glyphs.push({ ...draw, x: drawX });
        if (!draw.image && draw.char !== "\0") {
          const added = draw.bitmap !== undefined ? Number(draw.bitmapQuad) : fontQuads(draw.style);
          quads = Math.min(quadLimit, quads + added);
        }
      }
      if (ending) {
        endedAtEllipsis = true;
        break;
      }
      // The mesh accumulates absolute float positions and tracks missing glyphs too.
      if (char.char !== "\0" || char.image) pen = f32(pen + f32(char.advance + layout.spacing));
    }
    if (!layout.bitmap && !endedAtEllipsis) setDecorations([], pen);
    if (inputLines) {
      const end = drawCount > 0 ? pen : align === "center" ? Math.trunc(width / 2) : gutter;
      inputLines.push({ positions, end, y, height: line.height, width: line.width });
    }
    lines.push({ x, y: f32(y + line.baseline), runs: projectedRuns(glyphs),
      ...(decorationRuns?.length && { decorations: decorationRuns }) });
  }
  if (inputLines?.length) {
    const last = inputLines.at(-1);
    last.positions.push(last.end);
  }
  return { lines, vertices: quads * 4, ...(inputLines && { inputLines }) };
}

export function fairyTextLines(layout, attrs, width, height, input = false) {
  return projectFairyText(layout, attrs, width, height, input).lines;
}

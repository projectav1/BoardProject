const gutter = 2;
const ellipsisReserve = 2;

export { gutter as textGutter };

const number = (raw, fallback = 0) => raw !== undefined && raw !== null && raw !== "" && Number.isFinite(Number(raw)) ? Number(raw) : fallback;
const enabled = (value) => value === true || value === "true" || value === "1" || value === 1;
const round = (value) => value % 1 === .5 && Math.floor(value) % 2 === 0 ? Math.floor(value) : Math.round(value);

function constrainWidth(glyphs, spacing) {
  let width = 0;
  for (const glyph of glyphs) {
    if (glyph.advance > 0) width += glyph.advance + (width !== 0 ? spacing : 0);
  }
  return width;
}

function projectedRuns(glyphs) {
  const runs = [];
  for (const glyph of glyphs) {
    if (glyph.image) {
      runs.push({ image: glyph.image, x: glyph.x + 1, ascent: glyph.size });
      continue;
    }
    const run = runs.at(-1);
    if (run?.style === glyph.style) {
      run.text += glyph.char;
      run.positions.push(glyph.x);
    } else runs.push({ style: glyph.style, size: glyph.size, text: glyph.char, positions: [glyph.x] });
  }
  return runs;
}

export function fairyTextLayout(runs, attrs, { width, height, input = false, measure, contentScale = 1 }) {
  const size = Math.max(1, Math.min(512, Math.trunc(number(attrs.fontSize, 12))));
  const nominalLineHeight = round(size * 1.25);
  const leading = number(attrs.leading, 3);
  const tracking = number(attrs.letterSpacing);
  const single = enabled(attrs.singleLine);
  const mode = attrs.autoSize || "both";
  const maxWidth = number(String(attrs.restrictSize ?? "").split(",")[1]);
  const wrap = maxWidth > 0 || mode !== "both" && !single;
  const wrapWidth = (maxWidth > 0 ? maxWidth : width) - 2 * gutter;
  const baseStyle = {};
  const toLogical = (pixels) => Math.fround(pixels / contentScale);

  function layout(factor) {
    const spacing = tracking * factor;
    const betweenLines = (leading - 1) * factor;
    const formats = new Map();
    const glyph = (char, style) => {
      let format = formats.get(style);
      if (!format) {
        // DynamicFont rounds glyph metrics in device pixels before returning to logical coordinates.
        const scaledSize = Math.fround(number(style.size, size) * factor);
        const rasterSize = Math.max(1, Math.floor(Math.fround(scaledSize * contentScale)));
        const glyphSize = toLogical(rasterSize);
        format = { rasterSize, size: glyphSize, descent: toLogical(round(rasterSize * 1.25)) - glyphSize };
        formats.set(style, format);
      }
      const advance = toLogical(round(Math.max(0, measure(char === "\t" ? " " : char, format.rasterSize, style))));
      return { char, advance: char === "\t" ? advance * 4 : advance, size: format.size, descent: format.descent, style };
    };
    const base = glyph(" ", baseStyle);
    const lines = [];
    let chars = [], advance = 0, wordLength = 0, canMoveWord = false;
    let hasText = false;

    function finish(count, next, extra = 0) {
      const picked = chars.slice(0, count);
      const previous = lines.at(-1);
      let baseline = 0, descent = 0;
      for (const char of picked) {
        baseline = Math.max(baseline, char.size);
        descent = Math.max(descent, char.descent);
      }
      const lineHeight = baseline + descent || previous?.height || size;
      const y = previous ? Math.max(gutter, previous.y + previous.height + betweenLines) : gutter;
      lines.push({ chars: picked, width: constrainWidth(picked, spacing), height: lineHeight, baseline, y, extra });
      chars = next;
      advance = constrainWidth(next, spacing);
      wordLength = 0;
      canMoveWord = false;
    }

    for (const { text, style, image } of runs) {
      for (const char of image ? "\0" : text.replace(/\r\n?/g, "\n")) {
        hasText = true;
        if (char === "\n") {
          if (!single) finish(chars.length, [], 1);
          else canMoveWord = false;
          continue;
        }
        const ascent = image ? image.height * .8 : 0;
        const item = image ? { char, style, image, advance: image.width + 2, size: ascent, descent: image.height - ascent }
          : glyph(char, style);
        chars.push(item);
        if (item.advance > 0) advance += item.advance + (advance !== 0 ? spacing : 0);
        if (char === " " || char === "\t") { canMoveWord = true; wordLength = 0; }
        else if (canMoveWord && /^[A-Za-z0-9."']$/.test(char)) wordLength++;
        else canMoveWord = false;
        if (wrap && advance > wrapWidth) {
          const moveWord = canMoveWord && wordLength < 20 && chars.length > 2;
          const carry = moveWord ? wordLength : Number(chars.length > 1);
          finish(chars.length - carry - Number(moveWord), carry ? chars.slice(-carry) : [], Number(moveWord));
        }
      }
    }
    finish(chars.length, []);
    const widest = Math.max(...lines.map((line) => line.width));
    const last = lines.at(-1);
    return { lines, wrap, spacing, fontSize: base.size, fontHeight: base.size + base.descent,
      lineHeight: base.size + base.descent + betweenLines, glyph,
      textWidth: round(widest > 0 ? widest + 2 * gutter : 0),
      textHeight: hasText ? round(last.y + last.height + gutter) : 0 };
  }

  let result = layout(1);
  if (mode === "shrink" && width > 0 && height > 0) {
    if (result.lines.length > 1 && result.textHeight > height) {
      let low = 1, high = size;
      let best = layout(1 / size);
      while (low <= high) {
        const mid = Math.floor((low + high) / 2);
        const candidate = layout(mid / size);
        if (candidate.textWidth <= width && candidate.textHeight <= height) { best = candidate; low = mid + 1; }
        else high = mid - 1;
      }
      result = best;
    } else if (result.textWidth > width) {
      const factor = Math.max(1 / size, width / result.textWidth);
      result = layout(factor);
      if (result.textWidth > width) result = layout(Math.max(1, Math.floor(size * factor) - 1) / size);
    }
  }

  const displayHeight = height > 0 ? Math.max(height, nominalLineHeight) : 0;
  let marker;
  if (mode === "ellipsis" && (result.textWidth > width || result.textHeight > height + gutter)) {
    for (const [index, line] of result.lines.entries()) {
      if (!wrap && !marker && line.width > width - 2 * gutter) {
        let edge = 0;
        const firstOverflow = line.chars.findIndex((char) => {
          if (char.advance > 0) edge += char.advance + (edge !== 0 ? result.spacing : 0);
          return edge > width - 2 * gutter;
        });
        if (firstOverflow >= 0) marker = [index, Math.max(0, firstOverflow - ellipsisReserve)];
      }
      if (index < result.lines.length - 1 && line.y + line.height < displayHeight) {
        marker = [index, Math.max(0, line.chars.length + line.extra - ellipsisReserve)];
      }
    }
  }
  const autoWidth = mode === "both" ? Math.max(input ? size : 0, result.textWidth) : width;
  const autoHeight = mode === "both" || mode === "height" ? Math.max(input ? nominalLineHeight + 2 * gutter : 0, result.textHeight) : height;
  return { ...result, mode, displayHeight, marker, suggestedSize: [autoWidth, autoHeight] };
}

export function fairyTextLines(layout, attrs, width, height, input = false) {
  const margin = layout.mode === "both" || layout.mode === "height" ? 0 : Math.max(0, height - layout.textHeight);
  const top = attrs.vAlign === "bottom" ? margin : attrs.vAlign === "middle" ? Math.floor(margin / 2) : 0;
  const bounds = width - 2 * gutter;
  const clipping = !input && (layout.mode === "none" || layout.mode === "ellipsis");
  const lines = [];
  for (const [index, line] of layout.lines.entries()) {
    if (layout.marker && index > layout.marker[0]) break;
    if (clipping && index > 0 && line.y + line.height > layout.displayHeight) continue;
    const indent = attrs.align === "right" ? bounds - line.width : attrs.align === "center" ? Math.trunc((bounds - line.width) / 2) : 0;
    const x = gutter + Math.max(0, indent);
    const glyphs = [];
    let offset = 0;
    for (const [column, char] of line.chars.entries()) {
      const ending = layout.marker?.[0] === index && layout.marker[1] === column;
      if (char.advance > 0 && offset !== 0) offset += layout.spacing;
      const draw = ending ? layout.glyph("…", char.style) : char;
      const fits = draw.image ? x + offset === gutter || x + offset + draw.image.width <= width - gutter
        : (column === 0 && bounds >= 7) || x + offset + draw.advance <= width - gutter + .5;
      if (ending || !clipping || fits) {
        glyphs.push({ ...draw, x: x + offset });
      }
      if (ending) break;
      offset += char.advance;
    }
    lines.push({ x, y: top + line.y + line.baseline, runs: projectedRuns(glyphs) });
  }
  return lines;
}

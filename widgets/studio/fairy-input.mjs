// Leave room for the rest of the viewer's 8 KiB presence message.
const sharedValueBytes = 4096;
const encoder = new TextEncoder();
const invalidCharacters = /[\p{Cs}\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/u;

export function validSharedInputText(value) {
  return typeof value === "string" && value.length <= sharedValueBytes && !invalidCharacters.test(value) &&
    encoder.encode(JSON.stringify(value)).length <= sharedValueBytes;
}

export function inputFieldValue(value, multiline, maxLength, shared = false) {
  let text = multiline ? value.replace(/\r\n?/g, "\n") : value.replace(/[\r\n]/g, "");
  if (shared && invalidCharacters.test(text)) text = text.replace(new RegExp(invalidCharacters, "gu"), "");
  if (maxLength > 0 && text.length > maxLength) text = [...text].slice(0, maxLength).join("");
  if (!shared || validSharedInputText(text)) return text;

  let remaining = sharedValueBytes - 2;
  let end = 0;
  for (const character of text) {
    remaining -= encoder.encode(JSON.stringify(character)).length - 2;
    if (remaining < 0) break;
    end += character.length;
  }
  return text.slice(0, end);
}

function splitsPair(text, index) {
  const first = text.charCodeAt(index - 1), second = text.charCodeAt(index);
  return first >= 0xd800 && first <= 0xdbff && second >= 0xdc00 && second <= 0xdfff;
}

export function validSharedInputEdit(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const tracked = Object.hasOwn(value, "session");
  if (Object.keys(value).length !== (tracked ? 5 : 4) || tracked && !validInputSession(value.session) ||
      !["before", "start", "end", "text"].every((key) => Object.hasOwn(value, key))) return false;
  const { before, start, end, text } = value;
  return validSharedInputText(before) && validSharedInputText(text) && Number.isInteger(start) && Number.isInteger(end) &&
    start >= 0 && start <= end && end <= before.length && !splitsPair(before, start) && !splitsPair(before, end) &&
    encoder.encode(JSON.stringify(value)).length <= sharedValueBytes;
}

const validInputSession = (session) => Number.isSafeInteger(session) && session > 0;

export function validSharedInputRestore(value) {
  return Boolean(value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).length === 3 &&
    ["before", "session", "restore"].every((key) => Object.hasOwn(value, key)) && value.restore === true &&
    validInputSession(value.session) && validSharedInputText(value.before) && encoder.encode(JSON.stringify(value)).length <= sharedValueBytes);
}

export function inputFieldEdit(before, after, selection) {
  if (before === after) return;
  if (selection) {
    const [start, end] = selection;
    const prefix = before.slice(0, start), suffix = before.slice(end);
    const insertEnd = after.length - suffix.length;
    if (Number.isInteger(start) && Number.isInteger(end) && start >= 0 && end >= start && end <= before.length &&
        insertEnd >= start && after.startsWith(prefix) && after.endsWith(suffix) &&
        !splitsPair(after, start) && !splitsPair(after, insertEnd) && !splitsPair(before, start) && !splitsPair(before, end)) {
      return { before, start, end, text: after.slice(start, insertEnd) };
    }
  }
  let start = 0;
  const shared = Math.min(before.length, after.length);
  while (start < shared && before[start] === after[start]) start++;
  if (splitsPair(before, start) || splitsPair(after, start)) start--;
  let end = before.length, insertEnd = after.length;
  while (end > start && insertEnd > start && before[end - 1] === after[insertEnd - 1]) {
    end--;
    insertEnd--;
  }
  if (splitsPair(before, end) || splitsPair(after, insertEnd)) { end++; insertEnd++; }
  return { before, start, end, text: after.slice(start, insertEnd) };
}

const restrictionAtom = /\[(?:\\.|[^\[\]\\])+\]|\\(?:[pP]\{[\w]+\}|u[\da-fA-F]{4}|x[\da-fA-F]{2}|[dDwWsSnrtfv]|[^\w])|\.|[^\[\]\\()|^$+*?{}]/gy;
const subtractionStart = /\[((?:\\.|[^\[\]\\-]|-(?!\[))+)-(?=\[)/y;
const restrictionRepeat = /^(?:[+*?]|\{\d+(?:,\d*)?\})\??$/;
const fixedRestrictionRepeat = /\{(\d+)\}\??/y;
const restrictionEscape = /\\(?:[pP]\{[\w]+\}|u[\da-fA-F]{4}|x[\da-fA-F]{2}|.)/g;
const literalEscape = /^\\(?:u[\da-fA-F]{4}|x[\da-fA-F]{2}|[nrtfv]|[^\w])$/;
const restrictionGaps = (text) => text.replace(/[^\n\t]/g, "");
const shorthand = { d: /\p{Nd}/u, s: /[\p{Z}\t\n\v\f\r\u0085]/u, w: /[\p{L}\p{Mn}\p{Nd}\p{Pc}]/u };
const bmpClasses = new Map();

function bmpClass(escape) {
  if (bmpClasses.has(escape)) return bmpClasses.get(escape);
  const name = escape[1].toLowerCase();
  const invert = escape[1] !== name;
  const predicate = shorthand[name] ?? new RegExp(`\\p${escape.slice(2)}`, "u");
  const escaped = (point) => "\\u" + point.toString(16).padStart(4, "0");
  let start = -1;
  let ranges = "";
  // .NET Regex evaluates character classes on UTF-16 units, even within a surrogate pair.
  for (let point = 0; point <= 0x10000; point++) {
    const matches = point < 0x10000 && predicate.test(String.fromCharCode(point)) !== invert;
    if (matches && start === -1) start = point;
    if (!matches && start !== -1) {
      ranges += escaped(start) + (point > start + 1 ? "-" + escaped(point - 1) : "");
      start = -1;
    }
  }
  if (bmpClasses.size >= 128) bmpClasses.clear();
  bmpClasses.set(escape, ranges);
  return ranges;
}

function restrictionSuffixStart(text, atom, repeat) {
  const count = /^\{(\d+)(?:,(\d*))?\}/.exec(repeat);
  const min = count ? Number(count[1]) : Number(repeat.startsWith("+"));
  const max = count ? count[2] === "" ? Infinity : Number(count[2] ?? count[1])
    : repeat.startsWith("?") ? 1 : Infinity;
  let first = Infinity;
  const ends = text.endsWith("\n") ? [text.length - 1, text.length] : [text.length];
  for (const end of ends) {
    const limit = Math.max(0, end - max);
    let start = end;
    while (start > limit && atom.test(text[start - 1])) start--;
    if (end - start >= min) first = Math.min(first, start);
  }
  return first;
}

function readSubtractedClass(pattern, start) {
  const groups = [];
  subtractionStart.lastIndex = start;
  let index = start;
  for (let match; (match = subtractionStart.exec(pattern));) {
    if (match[1] === "^") return;
    groups.push(`[${match[1]}]`);
    index = subtractionStart.lastIndex;
  }
  if (!groups.length) return;
  restrictionAtom.lastIndex = index;
  const leaf = restrictionAtom.exec(pattern)?.[0];
  const leafEnd = restrictionAtom.lastIndex;
  const end = leafEnd + groups.length;
  if (!leaf?.startsWith("[") || leaf === "[^]" || pattern.slice(leafEnd, end) !== "]".repeat(groups.length)) return;
  groups.push(leaf);
  return { groups, end };
}

function compileRestrictionAtom(atom) {
  if (atom === ".") return "[^\\n]";
  const inside = atom.startsWith("[");
  return atom.replace(restrictionEscape, (token) => {
    if (!/^\\(?:[dDwWsS]|[pP]\{)/.test(token)) {
      if (!literalEscape.test(token)) throw new Error("Unsupported restriction escape");
      return token;
    }
    const chars = bmpClass(token);
    return inside ? chars : `[${chars}]`;
  });
}

export function inputRestriction(pattern) {
  if (!pattern) return;
  const assertion = /^\(\?<?[=!]([^()]*)\)$/.exec(pattern);
  if (assertion && (!assertion[1] || inputRestriction(assertion[1]))) return restrictionGaps;
  const wrapper = /^\((?:\?:)?((?:\\.|[^()\\])*)\)(?![\s\S])/.exec(pattern);
  if (wrapper) return wrapper[1] ? inputRestriction(wrapper[1]) : restrictionGaps;
  const anchored = pattern.startsWith("^");
  const atoms = [];
  let index = Number(anchored);
  while (index < pattern.length) {
    restrictionAtom.lastIndex = index;
    const atom = restrictionAtom.exec(pattern)?.[0];
    const subtraction = !atom && pattern[index] === "[" ? readSubtractedClass(pattern, index) : undefined;
    if (!atom && !subtraction) break;
    if (atom === "[^]") return;
    index = subtraction?.end ?? restrictionAtom.lastIndex;
    fixedRestrictionRepeat.lastIndex = index;
    const fixed = anchored ? fixedRestrictionRepeat.exec(pattern) : null;
    if (fixed) {
      if (Number(fixed[1]) > 2147483647) return;
      index = fixedRestrictionRepeat.lastIndex;
    }
    atoms.push([atom ?? subtraction.groups, fixed?.[0] ?? ""]);
  }
  let tail = pattern.slice(index);
  const end = tail.endsWith("$");
  if (end) tail = tail.slice(0, -1);
  // shortcut: Keep compound repetitions fixed-length and anchored until a bounded general matcher is available.
  if (tail && (atoms.length !== 1 || !restrictionRepeat.test(tail))) return;
  const bounds = /^\{(\d+)(?:,(\d*))?\}/.exec(tail);
  if (bounds && (Number(bounds[1]) > 2147483647 || Number(bounds[2]) > 2147483647)) return;
  try {
    const source = atoms.map(([atom, repeat]) => {
      // Each repeat must apply the subtraction to the entire single-unit match.
      const unit = typeof atom === "string" ? compileRestrictionAtom(atom) : atom.map(compileRestrictionAtom)
        .reduceRight((excluded, base) => `(?:(?!${excluded})${base})`);
      return unit + repeat;
    }).join("");
    // .NET's non-multiline $ also matches immediately before the final LF.
    const regex = new RegExp((anchored ? "^" : "") + source + tail + (end ? "(?=\\n?$(?![\\s\\S]))" : ""), "g");
    const suffixAtom = end && tail && !anchored ? new RegExp(`^(?:${source})$`) : undefined;
    return (text) => {
      let matched = "", from = 0;
      // Start at a possible suffix to avoid retrying a greedy run from every character.
      regex.lastIndex = suffixAtom ? restrictionSuffixStart(text, suffixAtom, tail) : 0;
      if (!Number.isFinite(regex.lastIndex)) return restrictionGaps(text);
      for (const match of text.matchAll(regex)) {
        matched += restrictionGaps(text.slice(from, match.index)) + match[0];
        from = match.index + match[0].length;
      }
      return matched + restrictionGaps(text.slice(from));
    };
  } catch { return undefined; }
}
export function inputSelectionGeometry(lines, value, first, last, backward, width, leftAlign, gutter) {
  function position(index) {
    let offset = Array.from(value.slice(0, index)).length;
    for (const [line, { positions }] of lines.entries()) {
      if (offset < positions.length) return { line, x: positions[offset] };
      offset -= positions.length;
    }
    return { line: lines.length - 1, x: lines.at(-1).end };
  }
  const start = position(first), end = position(last);
  const active = backward ? start : end;
  const caret = { x: active.x, y: lines[active.line].y, height: lines[active.line].height };
  const selection = [];
  if (first !== last) for (let index = start.line; index <= end.line; index++) {
    const line = lines[index];
    const previous = lines[index - 1];
    const x = index === start.line ? start.x : gutter;
    const y = index === start.line ? line.y : previous.y + previous.height;
    const right = index === end.line ? end.x : leftAlign ? gutter + line.width : width;
    const height = line.y + line.height - y;
    if (right > x && height > 0) selection.push({ x, y, width: right - x, height });
  }
  return { caret, selection };
}


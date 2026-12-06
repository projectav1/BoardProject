// Leave room for the rest of the viewer's 8 KiB presence message.
const sharedValueBytes = 4096;
const encoder = new TextEncoder();
const invalidCharacters = /[\p{Cs}\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/u;

export function validSharedInputText(value) {
  return typeof value === "string" && value.length <= sharedValueBytes && !invalidCharacters.test(value) &&
    encoder.encode(JSON.stringify(value)).length <= sharedValueBytes;
}

function normalizedInputText(value, multiline, shared) {
  const text = multiline ? value.replace(/\r\n?/g, "\n") : value.replace(/[\r\n]/g, "");
  return shared && invalidCharacters.test(text) ? text.replace(new RegExp(invalidCharacters, "gu"), "") : text;
}

function scalarOffset(text, count) {
  let end = 0;
  for (const character of text) {
    if (count-- <= 0) break;
    end += character.length;
  }
  return end;
}

function limitInputLength(text, maxLength) {
  return maxLength > 0 && text.length > maxLength ? text.slice(0, scalarOffset(text, Math.trunc(maxLength))) : text;
}

function limitSharedInput(value, shared) {
  if (!shared || validSharedInputText(value)) return value;
  let remaining = sharedValueBytes - 2;
  let end = 0;
  for (const character of value) {
    remaining -= encoder.encode(JSON.stringify(character)).length - 2;
    if (remaining < 0) break;
    end += character.length;
  }
  return value.slice(0, end);
}

export function inputFieldValue(value, multiline, maxLength, shared = false) {
  return limitSharedInput(limitInputLength(normalizedInputText(value, multiline, shared), maxLength), shared);
}

export function inputFieldReplacement(value, multiline, maxLength, shared, caret) {
  const normalized = normalizedInputText(value, multiline, shared);
  const limited = limitInputLength(normalized, maxLength);
  const text = limitSharedInput(limited, shared);
  if (caret == null || limited.length === normalized.length) return { text };
  // FairyGUI subtracts removed UTF-16 units from its scalar caret before drawing it.
  const prefix = normalizedInputText(value.slice(0, caret), multiline, shared);
  const position = Array.from(prefix).length + limited.length - normalized.length;
  return { text, caret: scalarOffset(text, position) };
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
const restrictionScanWidth = 128;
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

function restrictionSuffixStart(text, atom, repeat, finalLineBreak) {
  const count = /^\{(\d+)(?:,(\d*))?\}/.exec(repeat);
  const min = count ? Number(count[1]) : Number(repeat.startsWith("+"));
  const max = count ? count[2] === "" ? Infinity : Number(count[2] ?? count[1])
    : repeat.startsWith("?") ? 1 : Infinity;
  let first = Infinity;
  const ends = finalLineBreak && text.endsWith("\n") ? [text.length - 1, text.length] : [text.length];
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

function restrictionBranches(pattern) {
  const branches = [];
  let start = 0, groups = 0, classes = 0;
  for (let index = 0; index < pattern.length; index++) {
    const character = pattern[index];
    if (character === "\\") { index++; continue; }
    if (character === "[") classes++;
    else if (character === "]" && classes) classes--;
    else if (!classes && character === "(") groups++;
    else if (!classes && character === ")" && --groups < 0) return;
    else if (!classes && !groups && character === "|") {
      branches.push(pattern.slice(start, index));
      start = index + 1;
    }
  }
  if (groups || classes) return;
  branches.push(pattern.slice(start));
  return branches;
}

function restrictionEnd(strict) {
  // .NET $ and \Z also match before the final LF; \z requires the absolute end.
  return strict ? "(?![\\s\\S])" : "(?=\\n?(?![\\s\\S]))";
}

function compileRestriction(pattern, depth = 0, anchored = false, alternative = false) {
  if (depth > 16) return;
  const branches = restrictionBranches(pattern);
  if (!branches) return;
  if (branches.length > 1) {
    const compiled = branches.map(branch => compileRestriction(branch, depth + 1, anchored, true));
    if (compiled.some(plan => !plan || plan.suffixAtom && plan.width > restrictionScanWidth)) return;
    return { source: `(?:${compiled.map(plan => plan.source).join("|")})`,
      width: compiled.reduce((max, plan) => Math.max(max, plan.width), 0) };
  }
  const wrapper = /^(\^|\\A)?\((?:\?:)?(.*)\)(\$|\\[zZ])?(?![\s\S])/s.exec(pattern);
  if (wrapper) {
    const [, start, body, end] = wrapper;
    const plan = compileRestriction(body, depth + 1, anchored || Boolean(start), alternative);
    if (!plan) return;
    if (!start && !end) return plan;
    // A trailing assertion can retry an unanchored group from every input position.
    if (end && !start && !anchored && plan.width > restrictionScanWidth) return;
    return { source: `${start ? "^" : ""}(?:${plan.source})${end ? restrictionEnd(end === "\\z") : ""}`, width: plan.width };
  }
  const start = pattern.startsWith("\\A") ? 2 : Number(pattern.startsWith("^"));
  const atoms = [];
  let index = start;
  while (index < pattern.length) {
    restrictionAtom.lastIndex = index;
    const atom = restrictionAtom.exec(pattern)?.[0];
    const subtraction = !atom && pattern[index] === "[" ? readSubtractedClass(pattern, index) : undefined;
    if (!atom && !subtraction) break;
    if (atom === "[^]") return;
    index = subtraction?.end ?? restrictionAtom.lastIndex;
    fixedRestrictionRepeat.lastIndex = index;
    const fixed = fixedRestrictionRepeat.exec(pattern);
    if (fixed) {
      if (Number(fixed[1]) > 2147483647) return;
      index = fixedRestrictionRepeat.lastIndex;
    }
    atoms.push([atom ?? subtraction.groups, fixed?.[0] ?? "", fixed ? Number(fixed[1]) : 1]);
  }
  let tail = pattern.slice(index);
  const strictEnd = tail.endsWith("\\z");
  const end = strictEnd || tail.endsWith("\\Z") ? 2 : Number(tail.endsWith("$"));
  if (end) tail = tail.slice(0, -end);
  if (!tail && atoms.length === 1 && !start && !anchored) {
    tail = atoms[0][1];
    atoms[0][1] = "";
  }
  // shortcut: Bound the retry width of unanchored fixed repeats until a linear matcher is available.
  const fixedWidth = atoms.reduce((width, [, , count]) => width + count, 0);
  if (!start && !anchored && (alternative || atoms.length > 1) && fixedWidth > restrictionScanWidth &&
      atoms.some(([, , count]) => count !== 1)) return;
  // shortcut: Keep variable repetitions confined to a single atom until a bounded general matcher is available.
  if (tail && (atoms.length !== 1 || !restrictionRepeat.test(tail))) return;
  const bounds = /^\{(\d+)(?:,(\d*))?\}/.exec(tail);
  if (bounds && (Number(bounds[1]) > 2147483647 || Number(bounds[2]) > 2147483647)) return;
  if (!start && !anchored && alternative && Number(bounds?.[1]) > restrictionScanWidth) return;
  const width = bounds ? bounds[2] === "" ? Infinity : Number(bounds[2] ?? bounds[1])
    : tail.startsWith("?") ? 1 : tail ? Infinity : fixedWidth;
  try {
    const source = atoms.map(([atom, repeat]) => {
      // Each repeat must apply the subtraction to the entire single-unit match.
      const unit = typeof atom === "string" ? compileRestrictionAtom(atom) : atom.map(compileRestrictionAtom)
        .reduceRight((excluded, base) => `(?:(?!${excluded})${base})`);
      return unit + repeat;
    }).join("");
    const suffixAtom = end && tail && !start && !anchored ? new RegExp(`^(?:${source})$`) : undefined;
    return { source: (start ? "^" : "") + source + tail + (end ? restrictionEnd(strictEnd) : ""), width, suffixAtom, tail, strictEnd };
  } catch { return undefined; }
}

export function inputRestriction(pattern) {
  if (!pattern) return;
  const assertion = /^\(\?<?[=!]([^()]*)\)$/.exec(pattern);
  if (assertion && (!assertion[1] || inputRestriction(assertion[1]))) return restrictionGaps;
  const plan = compileRestriction(pattern);
  if (!plan) return;
  const { source, tail, suffixAtom, strictEnd } = plan;
  try {
    const regex = new RegExp(source, "g");
    return (text) => {
      let matched = "", from = 0;
      // Start at a possible suffix to avoid retrying a greedy run from every character.
      regex.lastIndex = suffixAtom ? restrictionSuffixStart(text, suffixAtom, tail, !strictEnd) : 0;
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


import assert from "node:assert/strict";
import test from "node:test";
import { parseXml } from "../lib/fairy-project.mjs";
import { inputFieldEdit, inputFieldValue, inputRestriction, inputSelectionGeometry, validSharedInputEdit, validSharedInputText } from "../widgets/studio/fairy-input.mjs";
import { preservePreviewInputFocus, renderPreview, setPreviewInputValue } from "../widgets/studio/fairy-preview.mjs";

test("shared text follows the field's newline policy and counts Unicode scalars", () => {
  assert.equal(validSharedInputText(""), true);
  assert.equal(validSharedInputText("İlk\t🎣\r\nSon"), true);
  assert.equal(validSharedInputText("a\u0000b"), false);
  assert.equal(validSharedInputText("\ud800"), false);
  assert.equal(inputFieldValue("A\r\n🎣\rB", true, 4, true), "A\n🎣\n");
  assert.equal(inputFieldValue("A\r\n🎣\rB", false, 2, true), "A🎣");
  assert.equal(inputFieldValue("A\ud800\u0000🎣", false, 2, true), "A🎣");
});

test("shared text keeps the longest prefix within its JSON budget without splitting a scalar", () => {
  const full = '\\"'.repeat(1023) + "é";
  assert.equal(Buffer.byteLength(JSON.stringify(full)), 4096);
  assert.equal(validSharedInputText(full), true);
  assert.equal(validSharedInputText(full + "x"), false);
  assert.equal(inputFieldValue(full + "x", true, 0, true), full);
  const short = "a".repeat(4092);
  const oversized = short + "🎣x";
  assert.equal(inputFieldValue(oversized, true, 0, true), short);
  assert.equal(inputFieldValue(oversized, true, 0), oversized);
});

test("input restrictions preserve LF and TAB gaps and apply native UTF-16 regex classes", () => {
  assert.equal(inputRestriction("[A-Z]+")("aA.\n,b\tB!cC"), "A\n\tBC");
  assert.equal(inputRestriction("[A-Z]*")("A0\n1B2\t3C"), "A\nB\tC");
  const single = inputRestriction("^.$");
  assert.equal(single("😀"), "");
  assert.equal(single("A"), "A");
  assert.equal(single("A\n"), "A\n");
  assert.equal(inputRestriction(".")("😀"), "😀");
  assert.equal(inputRestriction("\\d+")("1٢३𝟙x"), "1٢३");
  assert.equal(inputRestriction("\\w+")("Aéİş\u0301א‿\u200c\u200d_!1"), "Aéİş\u0301א‿_1");
});

test("input restrictions reject native-invalid classes and repetition bounds", () => {
  for (const pattern of ["[^]", "[^]+", "^[^]$", "(?=[^])", "[A-Z]{2147483648}",
    "[A-Z]{999999999999999999999}", "[A-Z]{0,2147483648}", "[A-Z]{2147483648,}",
    "^[A-Z]{0,2147483648}$", "^[A-Z]{2147483648}B$", "[A-Z]{3,2}"]) {
    assert.equal(inputRestriction(pattern), undefined, pattern);
  }
  assert.equal(inputRestriction("[A-Z]{0,2147483647}")("A0B"), "AB");
  assert.equal(inputRestriction("[A-Z]{0000000000000000000002}")("AB0CD"), "ABCD");
  assert.equal(inputRestriction("[A-Z]{2,}")("A0BC"), "BC");
  assert.equal(inputRestriction("[^A]")("AB0"), "B0");
});

test("input restrictions subtract nested character classes with native UTF-16 and repeat behavior", () => {
  const fixtures = [
    ["[a-z-[aeiou]]+", "aebicodufxyz", "bcdfxyz"],
    ["[\\d-[0-9]]+", "A0١٢३4٩𝟙", "١٢३٩"],
    ["[^a-z-[aeiou]]+", "abcXYZ0aeiou\n\t", "XYZ0\n\t"],
    ["[a-z-[aeiou-[e]]]+", "aeiobecdf", "ebecdf"],
    ["[a-z\\--[aeiou]]+", "a-bei", "-b"],
    ["^[a-z-[aeiou]]{2}$", "bc", "bc"],
    ["^[a-z-[aeiou]]{2}$", "ab", ""],
    ["[a-z-[aeiou]]+$", "123abcz", "bcz"],
    ["[a-z-[a-z]]+", "abc\n\t", "\n\t"],
  ];
  for (const [pattern, input, expected] of fixtures) assert.equal(inputRestriction(pattern)(input), expected, pattern);
  for (const invalid of ["[a-z-[aeiou]x]", "[a-z-[aeiou]-[x]]", "[a-z-[aeiou]", "[a-z-[^]]"]) {
    assert.equal(inputRestriction(invalid), undefined, invalid);
  }
});

test("a whole capturing or noncapturing group applies its existing filter to the same chunk", () => {
  assert.equal(inputRestriction("(\\d+)")("A21B٣"), "21٣");
  const label = inputRestriction("(?:^[A-Z]{2}[0-9]{4}$)");
  assert.equal(label("AB1234\n"), "AB1234\n");
  assert.equal(label("AAB1234"), "");
  assert.equal(inputRestriction("(a+)+$"), undefined);
});

test("input restriction alternatives preserve native leftmost and authored branch order", () => {
  const fixtures = [
    ["(a|ab)|b", "ab axb", "abab"],
    ["ab|a|b", "xabba", "abba"],
    ["ab|bcd", "xabcd bcd", "abbcd"],
    ["a|ab", "xab", "a"],
    ["(?:[A-Z]+|[0-9]+)", "bA2.Z9L\t3", "A2Z9L\t3"],
    ["[|]|b\\|c|x", "a|b|cxx", "|b|cxx"],
    ["[a-z-[aeiou]]+|\\d", "ab٢ec", "b٢c"],
    ["^a|b$", "azbb\n", "ab\n"],
    ["a|", "ba\t", "a\t"],
    ["\\A(?:[A-Z]{2}[0-9]{4}|\\d{6})\\z", "AB1234", "AB1234"],
    ["\\A(?:[A-Z]{2}[0-9]{4}|\\d{6})\\z", "١٢٣٤٥٦", "١٢٣٤٥٦"],
    ["\\A(?:[A-Z]{2}[0-9]{4}|\\d{6})\\z", "AB1234\n", "\n"],
    ["^(abc|[0-9]+)$", "0123\n", "0123\n"],
    ["(?:AB|CD)$", "xABCD\n", "CD\n"],
    ["a{2}$|b", "baa\n", "baa\n"],
    ["[A-Z]{2}[0-9]{4}", "xxAB1234\nyyCD5678", "AB1234\nCD5678"],
    ["[0-9]{2}-[0-9]{2}", "x12-34y", "12-34"],
  ];
  for (const [pattern, value, expected] of fixtures) assert.equal(inputRestriction(pattern)?.(value), expected, pattern);
  for (const pattern of ["(a|b)+$", "(a+|b+)$", "a+$|b", "(?=a)|b", "a|[b", "a|b{4,2}",
    "a{129}b", "a{129}|b", "a{129,}|b"]) {
    assert.equal(inputRestriction(pattern), undefined, pattern);
  }
});

test(".NET absolute restriction anchors distinguish a final LF from the end of input", () => {
  const strict = inputRestriction("\\A[0-9]+\\z");
  const lenient = inputRestriction("\\A[0-9]+\\Z");
  assert.equal(strict("123"), "123");
  assert.equal(strict("123\n"), "\n");
  assert.equal(lenient("123\n"), "123\n");
  assert.equal(lenient("x\n123"), "\n");
  assert.equal(inputRestriction("[0-9]+\\z")("x123\n"), "\n");
  assert.equal(inputRestriction("[0-9]+\\z")("x123\n456"), "\n456");
  assert.equal(inputRestriction("[0-9]+\\Z")("x123\n"), "123\n");
  assert.equal(inputRestriction("\\A[A-Z]{2}[0-9]{4}\\z")("AB1234"), "AB1234");
  assert.equal(inputRestriction("\\\\A[0-9]\\\\z")("x\\A1\\zy"), "\\A1\\z");
  const suffix = inputRestriction("[0-9]+\\z");
  assert.equal(inputRestriction("[0-9]+\\z"), suffix);
  assert.equal(suffix("prefix:789"), "789");
  assert.equal(suffix("42"), "42");
});

test("input restrictions combine fixed and bounded variable repeats", () => {
  const fixtures = [
    ["^[A-Z]{2}[0-9]+$", "AB123\n", "AB123\n"],
    ["^ITEM-[0-9]+-[A-Z]{2}$", "ITEM-325-TR", "ITEM-325-TR"],
    ["^ITEM-[0-9]+-[A-Z]{2}$", "ITEM-325-TR?", ""],
    ["ID-[0-9]{1,4}-[A-Z]", "X ID-25-T\tID-12345-T ID-9-Y", "ID-25-T\tID-9-Y"],
    ["^A\\d+?B$", "A234B", "A234B"],
    ["^A\\d?B$", "AB", "AB"],
    ["^(?:ID-[0-9]+|REF-[A-F0-9]+)$", "REF-1F", "REF-1F"],
    ["^[A-Z]{2}\\d{0,4}?[a-z]?$", "AB123x", "AB123x"],
    ["\\A[^0-9]+-\\d{1,16}\\Z", "text-23\n", "text-23\n"],
  ];
  for (const [pattern, value, expected] of fixtures) assert.equal(inputRestriction(pattern)?.(value), expected, pattern);
  for (const pattern of ["a+b", "^a+b+$", "^a+a{129}b$", "^a{1,129}b{1,129}$", "^[0-9]{5,2}A$", "^a{1,2147483648}b$"]) {
    assert.equal(inputRestriction(pattern), undefined, pattern);
  }
});

test("input restrictions keep authored group alternatives when followed by another atom", () => {
  const cases = [
    ["^(AB|CD)[0-9]+$", "AB123\n", "AB123\n"],
    ["^(AB|CD)[0-9]+$", "AD123", ""],
    ["\\A(?:ID|REF)-(?:[A-F]|[0-9]){2,4}\\z", "REF-A0EF", "REF-A0EF"],
    ["([a-z]|b)(a|b)", "xa!yb", "xayb"],
    ["(?:a|ab)c", "abcac", "abcac"],
    ["(?:a|ab)c?", "abac", "aac"],
    ["^(?:[a-z-[aeiou]]|[0-9]){2}(\\))?$", "b3)", "b3)"],
    ["(?:ab)+", "xyababzab", "ababab"],
    ["^(ab)+(xy)?$", "ababxy", "ababxy"],
    ["(ab){2}$", "zabab\n", "abab\n"],
    ["(ab)+$", "abxabab\n", "abab\n"],
    ["(ab){2,3}\\z", "xabababab", "ababab"],
    ["(?:^ab)+$", "abab", ""],
    ["(?:\\nA){2,}\\Z", "z\nA\nA\n", "\nA\nA\n"],
    ["(\\()?(\\))", "A()B)C", "())"],
    ["(A(?:B|C))(D|E)", "xABD,ACEy", "ABDACE"],
  ];
  for (const [pattern, value, expected] of cases) assert.equal(inputRestriction(pattern)?.(value), expected, pattern);
  for (const pattern of ["^(a+)+$", "^([a-z]|a){128}b$", "(a|aa)(a|aa){7}b", "(?<X>a)b\\k<X>", "^(a|b(cd)$"]) {
    assert.equal(inputRestriction(pattern), undefined, pattern);
  }
});

test("input edits retain the selected range and reject boundaries inside surrogate pairs", () => {
  assert.deepEqual(inputFieldEdit("111", "1111", [1, 1]), { before: "111", start: 1, end: 1, text: "1" });
  const edit = inputFieldEdit("A😀B", "A😁B");
  assert.deepEqual(edit, { before: "A😀B", start: 1, end: 3, text: "😁" });
  assert.equal(validSharedInputEdit(edit), true);
  assert.equal(validSharedInputEdit({ ...edit, start: 2 }), false);
  assert.equal(validSharedInputEdit({ ...edit, end: 2 }), false);
  assert.equal(validSharedInputEdit({ ...edit, end: 5 }), false);
  assert.equal(validSharedInputEdit({ ...edit, start: 1.5 }), false);
  assert.equal(validSharedInputEdit({ ...edit, extra: true }), false);
});

test("the captured caret maps browser offsets to native scalar positions and joins multiline selection edges", () => {
  const lines = [
    { positions: [2, 13, 23], y: 2, height: 14, width: 28 },
    { positions: [2, 12, 22], y: 19, height: 14, width: 20 },
  ];
  assert.deepEqual(inputSelectionGeometry(lines, "A😀\nBC", 1, 5, true, 48, true, 2), {
    caret: { x: 13, y: 2, height: 14 },
    selection: [{ x: 13, y: 2, width: 17, height: 14 }, { x: 2, y: 16, width: 10, height: 17 }],
  });
});

function element(tag) {
  const attrs = new Map();
  const listeners = new Map();
  return {
    tag, localName: tag, children: [], style: { setProperty(name, value) { this[name] = value; } },
    get childElementCount() { return this.children.length; },
    setAttribute(name, value) { attrs.set(name, String(value)); },
    getAttribute(name) { return attrs.get(name) ?? null; },
    hasAttribute(name) { return attrs.has(name); },
    removeAttribute(name) { attrs.delete(name); },
    toggleAttribute(name, enabled) { if (enabled) attrs.set(name, ""); else attrs.delete(name); },
    append(...children) {
      for (const child of children) { child.remove(); child.parentNode = this; }
      this.children.push(...children);
    },
    prepend(child) { child.remove(); child.parentNode = this; this.children.unshift(child); },
    before(...nodes) {
      const parent = this.parentNode;
      for (const node of nodes) { node.remove(); node.parentNode = parent; }
      parent.children.splice(parent.children.indexOf(this), 0, ...nodes);
    },
    remove() {
      if (!this.parentNode) return;
      this.parentNode.children.splice(this.parentNode.children.indexOf(this), 1);
      this.parentNode = undefined;
    },
    replaceChildren(...children) { for (const child of [...this.children]) child.remove(); this.append(...children); },
    cloneNode(deep) {
      const copy = element(tag);
      for (const [name, value] of attrs) copy.setAttribute(name, value);
      copy.textContent = this.textContent;
      if (deep) copy.append(...this.children.map(child => child.cloneNode(true)));
      return copy;
    },
    contains(child) { return child === this || this.children.some((item) => item.contains(child)); },
    querySelectorAll(selector) {
      return [...descendants(this)].filter((child) => child.hasAttribute(selector.slice(1, -1)));
    },
    addEventListener(type, listener) { listeners.set(type, listener); },
    emit(type, event = {}) { return listeners.get(type)?.(event); },
  };
}

function* descendants(node) {
  for (const child of node.children) {
    yield child;
    yield* descendants(child);
  }
}

async function inputFixture(extra = "", following = false, { text = "Start", diagnostics = [], label, nested = false, timeline = "" } = {}) {
  const actions = [];
  const ownerDocument = {
    createElement(tag) {
      if (tag === "canvas") return { getContext: () => null };
      let contents = "";
      return Object.defineProperty(Object.assign(element(tag), {
        scrollLeft: 0, scrollTop: 0, clientWidth: 80, scrollWidth: 100,
        setSelectionRange(start, end, direction) {
          this.selectionStart = Math.min(start, contents.length);
          this.selectionEnd = Math.min(end, contents.length);
          this.selectionDirection = direction;
        },
        focus() { ownerDocument.activeElement = this; this.emit("focus"); },
      }), "value", {
        get() { return contents; },
        set(value) {
          if (contents !== value) {
            contents = value;
            this.setSelectionRange(value.length, value.length, "none");
          }
        },
      });
    },
    createElementNS(_namespace, tag) { return element(tag); },
  };
  const mount = Object.assign(element("div"), { ownerDocument });
  const input = `<text id="entry" size="100,80" name="${label === undefined ? "Message" : "title"}" input="true" autoSize="none" text="${text}" ${extra}/>`;
  const body = (inner, type = "", transitions = "") => parseXml(`<component size="120,100" ${type}><displayList>${inner}</displayList>${transitions}</component>`);
  const linked = (id, name, payload = "") => `<component id="${name}" name="${name}" src="${id}" size="110,90">${payload}</component>`;
  const models = new Map();
  const resources = [];
  function register(id, root) {
    const path = "assets/Test/" + id + ".xml";
    models.set(path, { path, root });
    resources.push({ kind: "component", branch: "", packageId: "inputpkg", packageName: "Test", id, name: id + ".xml", path });
  }
  if (label !== undefined) {
    register("field", body(input, 'extention="Label"'));
    if (nested) register("wrapper", body(linked("field", "title"), 'extention="Label"'));
  }
  const component = { path: "assets/Test/Input.xml", root: body(label === undefined ? input :
    linked(nested ? "wrapper" : "field", "Form", `<Label ${label}/>`), "", timeline) };
  if (label !== undefined) register("Input", component.root);
  const playSession = Symbol();
  async function draw(interactions, playTime) {
    const rendered = await renderPreview({ mount, component, loadComponent: path => models.get(path), catalog: { resources }, options: {
      playSession, interactions, playTime, onInteraction: (action) => actions.push(action),
      ...(following && { onSharedInput: (key, value, edit) => actions.push({ key, value, ...(edit && { edit }) }) }),
    } });
    assert.equal(rendered.committed, true);
    assert.deepEqual(rendered.diagnostics.map(({ code }) => code), diagnostics);
    const control = [...descendants(mount)].find((node) => node.hasAttribute("data-fairy-input-control"));
    assert.ok(control);
    const glyphs = () => [...descendants(mount)].filter(({ tag, textContent }) => tag === "tspan" && textContent)
      .map(({ textContent }) => textContent);
    const key = control.getAttribute("data-fairy-play-key");
    return { actions, control, glyphs, key, mount, redraw: (value, at) => draw(new Map([[key, value]]), at) };
  }
  return draw(undefined, timeline ? 0 : undefined);
}

test("Play Text transition frames replace typed input once per keyframe, including nested Label titles", async () => {
  for (const label of [undefined, ""]) {
    const target = label === undefined ? "entry" : "Form";
    const timeline = `<transition name="setText" frameRate="10" autoPlay="true" autoPlayRepeat="2">
      <item type="Text" target="${target}" time="10" value="Start"/>
      <item type="Text" target="${target}" time="20" value="Start"/>
    </transition>`;
    const initial = await inputFixture('singleLine="true"', false, { label, nested: true, timeline });
    const { key, actions, redraw } = initial;
    assert.equal((await redraw("Typed before frame", .5)).control.value, "Typed before frame");
    assert.equal((await redraw("Typed before frame", 1)).control.value, "Start");
    assert.deepEqual(actions.splice(0), [{ key, value: null, refresh: false }]);
    assert.equal((await redraw("Typed after frame", 1.5)).control.value, "Typed after frame");
    assert.equal((await redraw("Typed after frame", 2)).control.value, "Start");
    assert.deepEqual(actions.splice(0), [{ key, value: null, refresh: false }]);
    assert.equal((await redraw("Typed between passes", 2.25)).control.value, "Typed between passes");
    assert.equal((await redraw("Typed between passes", 3)).control.value, "Start");
    assert.deepEqual(actions.splice(0), [{ key, value: null, refresh: false }]);
    assert.equal((await redraw(undefined, 4)).control.value, "Start");
    assert.equal((await redraw("Typed after end", 4.25)).control.value, "Typed after end");
    assert.deepEqual(actions, []);
  }
});

function typeAt(control, start, end, text, inputType = "insertText") {
  const event = { inputType, data: text, isComposing: false };
  control.setSelectionRange(start, end);
  control.emit("beforeinput", event);
  control.value = control.value.slice(0, start) + text + control.value.slice(end);
  control.setSelectionRange(start + text.length, start + text.length);
  control.emit("input", event);
}

test("presenter Play input applies a shared value through its existing text and rendering path", async () => {
  const { actions, control, glyphs, key } = await inputFixture('singleLine="true" maxLength="2"');
  assert.equal(setPreviewInputValue(control, "A\r\nBç"), true);
  assert.equal(control.value, "AB");
  assert.deepEqual(glyphs(), ["AB"]);
  assert.deepEqual(actions, [{ key, value: "AB", refresh: false, sensitive: false }]);
  assert.equal(setPreviewInputValue(control, "A\u0000"), false);
  for (const following of [false, true]) {
    const password = await inputFixture('password="true"', following);
    assert.equal(password.control.readOnly, following);
    assert.equal(password.control.hasAttribute("data-fairy-shared-input"), false);
    assert.equal(setPreviewInputValue(password.control, "hidden"), false);
    assert.deepEqual(password.actions, []);
  }
});

test("Play retints the live InputText painter while preserving the existing editable control", async () => {
  for (const blend of ["normal", "none"]) {
    const { actions, control, key, mount } = await inputFixture(`singleLine="true" blend="${blend}" filter="color" filterData=".2,0,0,0"`);
    const findPainter = () => [...descendants(mount)].find(node => node.hasAttribute("data-fairy-input-filter-capture"));
    const readLabel = (node) => [...descendants(node)].filter(({ tag }) => tag === "tspan").map(({ textContent }) => textContent).filter(Boolean);
    assert.deepEqual(readLabel(findPainter()), ["Start"]);
    assert.ok(findPainter().hasAttribute(blend === "none" ? "clip-path" : "mask"));
    control.focus();
    control.setSelectionRange(0, 1, "forward");
    control.emit("selectionchange");
    const nodes = [...descendants(mount)];
    const selection = nodes.find(node => node.hasAttribute("data-fairy-input-filter-selection"));
    const caret = nodes.find(node => node.hasAttribute("data-fairy-input-filter-caret"));
    const uses = [...descendants(findPainter())].filter(node => node.tag === "use").map(node => node.getAttribute("href"));
    assert.deepEqual(uses, ["#" + selection.getAttribute("id"), "#" + caret.getAttribute("id")]);
    assert.ok(Number(selection.children[0].getAttribute("width")) > 0);
    assert.equal(caret.children[0].getAttribute("width"), "1");
    assert.equal(control.style.caretColor, "transparent");
    typeAt(control, 1, 4, "ko");
    assert.deepEqual(readLabel(findPainter()), ["Skot"]);
    assert.equal(control.selectionStart, 3);
    assert.equal(control.selectionEnd, 3);
    assert.deepEqual(actions, [{ key, value: "Skot", refresh: false, sensitive: false }]);
    assert.ok([...descendants(mount)].includes(control));
  }
});

test("Label instance input settings apply to the named title and follow native inheritance", async () => {
  const label = 'prompt="Codes" restrict="[A-Z]+" maxLength="2" keyboardType="4" password="true"';
  for (const nested of [false, true]) {
    const { actions, control, glyphs } = await inputFixture('singleLine="true"', false, { text: "AB", label, nested });
    assert.equal(control.type, "password");
    assert.equal(control.placeholder, "Codes");
    assert.equal(control.inputMode, "numeric");
    assert.deepEqual(glyphs(), ["**"]);
    assert.equal(setPreviewInputValue(control, "secret"), false);
    typeAt(control, 0, 2, "xCDE");
    assert.equal(control.value, "CD");
    assert.equal(actions.at(-1).sensitive, true);
  }

  const { control } = await inputFixture('singleLine="true" password="true" keyboardType="5" maxLength="2"', false,
    { text: "AB", label: 'password="false" keyboardType="0" maxLength="0"' });
  assert.equal(control.type, "password");
  assert.equal(control.inputMode, "tel");
  typeAt(control, 0, 2, "XYZ");
  assert.equal(control.value, "XY");
});

test("direct inputs and nested Label titles keep Unity's keyboard hints for published values", async () => {
  for (const [keyboardType, mode] of [[3, "url"], [4, "numeric"], [5, "tel"], [6, "text"], [7, "email"], [10, "search"], [11, "decimal"], [99, undefined]]) {
    const attribute = 'keyboardType="' + keyboardType + '"';
    const direct = await inputFixture(attribute);
    const inherited = await inputFixture('keyboardType="5"', false, { label: attribute, nested: true });
    assert.equal(direct.control.inputMode, mode);
    assert.equal(inherited.control.inputMode, mode);
  }
});

test("followed Play input keeps composition and restored focus local until it publishes a new value", async () => {
  const old = await inputFixture("", true);
  old.control.focus();
  old.control.emit("compositionstart");
  old.control.value = "Türkçe\r\nMetin";
  old.control.emit("input", { isComposing: true });
  assert.equal(setPreviewInputValue(old.control, "Other"), false);
  assert.deepEqual(old.actions, []);
  old.control.emit("compositionend");
  assert.equal(old.control.value, "Türkçe\nMetin");
  assert.deepEqual(old.actions, [{ key: old.key, value: old.control.value }]);
  old.control.setSelectionRange(1, 4, "backward");
  old.control.scrollLeft = 8;
  old.control.scrollTop = 17;
  const restore = preservePreviewInputFocus(old.control);

  const next = await inputFixture("", true);
  assert.equal(setPreviewInputValue(next.control, old.control.value, { publish: false }), true);
  restore(next.control);
  assert.deepEqual([next.control.selectionStart, next.control.selectionEnd, next.control.selectionDirection,
    next.control.scrollLeft, next.control.scrollTop], [1, 4, "backward", 8, 17]);
  assert.deepEqual(next.glyphs(), ["Türkçe", "Metin"]);
  assert.deepEqual(next.actions, []);
});

test("Play input filters only the selected replacement and keeps surrounding authored text and caret", async () => {
  const { actions, control, glyphs, key } = await inputFixture('restrict="[0-9]+" singleLine="true"', true,
    { text: "bad9worse" });
  assert.equal(control.value, "bad9worse");
  typeAt(control, 3, 4, "A12", "insertFromPaste");
  assert.equal(control.value, "bad12worse");
  assert.deepEqual([control.selectionStart, control.selectionEnd], [5, 5]);
  assert.deepEqual(glyphs(), ["bad12worse"]);
  typeAt(control, 3, 5, "ZZ");
  assert.equal(control.value, "badworse");
  assert.deepEqual([control.selectionStart, control.selectionEnd], [3, 3]);
  assert.deepEqual(actions, [
    { key, value: "bad12worse", edit: { before: "bad9worse", start: 3, end: 4, text: "A12" } },
    { key, value: "badworse", edit: { before: "bad12worse", start: 3, end: 5, text: "ZZ" } },
  ]);
});

test("Play places the caret after native maxLength truncation in local and followed inputs", async () => {
  const cases = [
    ["12345", [0, 1], "ABC", 5, "ABC23", 1],
    ["😀1234", [2, 3], "AB", 4, "😀AB2", 2],
    ["123😀5", [0, 1], "ABC", 4, "ABC2", 0],
    ["😀😀😀", [0, 0], "AB", 1, "A", 0],
    ["1234", [0, 1], "😀B", 5, "😀B234", 3],
    ["AB\nCD", [0, 1], "XY", 5, "XYB\nC", 1],
    ["12345", [0, 1], "e\u0301Z", 5, "e\u0301Z23", 1],
  ];
  for (const following of [false, true]) for (const restrict of ["", 'restrict="."']) {
    for (const [before, [start, end], paste, maximum, expected, caret] of cases) {
      const { actions, control } = await inputFixture(`maxLength="${maximum}" ${restrict}`, following,
        { text: before.replaceAll("\n", "&#10;") });
      typeAt(control, start, end, paste, "insertFromPaste");
      assert.equal(control.value, expected, before);
      assert.deepEqual([control.selectionStart, control.selectionEnd], [caret, caret], before);
      assert.deepEqual(actions.map(({ value }) => value), [expected]);
    }
  }
});

test("maxLength adjusts the caret once on composition commit and preserves an active host selection", async () => {
  const attrs = 'maxLength="5" singleLine="true" restrict="."';
  const guest = await inputFixture(attrs, true, { text: "12345" });
  guest.control.setSelectionRange(0, 1);
  guest.control.emit("compositionstart");
  guest.control.value = "ĞİŞ2345";
  guest.control.setSelectionRange(3, 3);
  guest.control.emit("input", { isComposing: true });
  assert.deepEqual(guest.actions, []);
  guest.control.emit("compositionend");
  assert.equal(guest.control.value, "ĞİŞ23");
  assert.equal(guest.control.selectionStart, 1);
  assert.deepEqual(guest.actions.map(({ value }) => value), ["ĞİŞ23"]);

  const host = await inputFixture(attrs, false, { text: "12345" });
  host.control.focus();
  host.control.setSelectionRange(2, 4, "backward");
  assert.equal(setPreviewInputValue(host.control, guest.actions[0].edit), true);
  assert.equal(host.control.value, guest.control.value);
  assert.deepEqual([host.control.selectionStart, host.control.selectionEnd, host.control.selectionDirection], [2, 4, "backward"]);
});

test("an anchored Play restriction checks each typed or pasted chunk independently", async () => {
  const { actions, control } = await inputFixture('restrict="^[0-9]+$" singleLine="true"', false, { text: "x" });
  typeAt(control, 1, 1, "1");
  typeAt(control, 2, 2, "2");
  typeAt(control, 3, 3, "3A4", "insertFromPaste");
  assert.equal(control.value, "x12");
  assert.deepEqual([control.selectionStart, control.selectionEnd], [3, 3]);
  typeAt(control, 3, 3, "34", "insertFromPaste");
  assert.equal(control.value, "x1234");
  assert.deepEqual(actions.map(({ value }) => value), ["x1", "x12", "x1234"]);
});

test("fixed repetitions in an anchored restriction work in local and followed Play inputs", async () => {
  const pattern = "\\A[A-Z]{2}[0-9]{4}\\z";
  const filter = inputRestriction(pattern);
  assert.equal(filter("AB1234\n"), "\n");
  assert.equal(filter("aAB1234"), "");
  assert.equal(inputRestriction("^\\p{L}{2}-\\d{2}$")("Çİ-2٣"), "Çİ-2٣");
  assert.equal(inputRestriction("^A{2147483648}B$"), undefined);
  for (const following of [false, true]) {
    const { actions, control } = await inputFixture(`restrict="${pattern}" singleLine="true"`, following, { text: "" });
    assert.equal(control.readOnly, false);
    typeAt(control, 0, 0, "Ab1234", "insertFromPaste");
    assert.equal(control.value, "");
    typeAt(control, 0, 0, "AB1234", "insertFromPaste");
    assert.equal(control.value, "AB1234");
    assert.deepEqual(actions.map(({ value }) => value), ["AB1234"]);
  }
});

test("a grouped restriction with two code formats filters the same pasted edit in both Play sessions", async () => {
  const attrs = 'restrict="\\A(?:[A-Z]{2}[0-9]{4}|\\d{6})\\z" singleLine="true"';
  const source = { text: "X______Y" };
  const host = await inputFixture(attrs, false, source);
  const guest = await inputFixture(attrs, true, source);
  for (const view of [host, guest]) assert.equal(view.control.readOnly, false);
  typeAt(guest.control, 1, 1, "AB12cd", "insertFromPaste");
  assert.equal(guest.control.value, "X______Y");
  assert.deepEqual(guest.actions, []);
  typeAt(guest.control, 1, 7, "AB1234", "insertFromPaste");
  typeAt(guest.control, 1, 7, "١٢٣٤٥٦", "insertFromPaste");
  assert.deepEqual(guest.actions.map(action => action.value), ["XAB1234Y", "X١٢٣٤٥٦Y"]);
  for (const { edit } of guest.actions) assert.equal(setPreviewInputValue(host.control, edit), true);
  assert.equal(host.control.value, guest.control.value);
  assert.equal(guest.control.selectionStart, 7);
});

test("a nested Label's code restriction keeps the same filtered replacement for host and guest", async () => {
  const source = { text: "X______Y", nested: true, label: 'restrict="\\A(?:ID|REF)-[A-F0-9]+\\z"' };
  const host = await inputFixture('singleLine="true"', false, source);
  const guest = await inputFixture('singleLine="true"', true, source);
  assert.equal(host.control.readOnly, false);
  assert.equal(guest.control.readOnly, false);
  typeAt(guest.control, 1, 1, "id-25", "insertFromPaste");
  assert.deepEqual(guest.actions, []);
  typeAt(guest.control, 1, 7, "REF-12AF", "insertFromPaste");
  const [{ key, edit, value }] = guest.actions;
  assert.equal(key, host.key);
  assert.equal(value, "XREF-12AFY");
  assert.equal(setPreviewInputValue(host.control, edit), true);
  assert.equal(host.control.value, value);
  assert.equal(guest.control.selectionStart, 9);
});

test("a subtracted class remains writable and filters the same replacement on both sides of Play", async () => {
  const attrs = 'restrict="[a-z-[aeiou]]+" singleLine="true"';
  const source = { text: "M9X" };
  const host = await inputFixture(attrs, false, source);
  const guest = await inputFixture(attrs, true, source);
  for (const view of [host, guest]) assert.equal(view.control.readOnly, false);
  typeAt(guest.control, 1, 2, "badec", "insertFromPaste");
  const [{ value, edit, key }] = guest.actions;
  assert.equal(value, "MbdcX");
  assert.equal(key, host.key);
  assert.deepEqual(edit, { before: "M9X", start: 1, end: 2, text: "badec" });
  assert.equal(setPreviewInputValue(host.control, edit), true);
  assert.equal(host.control.value, value);
  assert.equal(guest.control.selectionStart, 4);
});

test("unsupported authored restrictions surface a diagnostic and leave Play input read-only", async () => {
  for (const pattern of ["(a+)+$", "[^]", "[A-Z]{2147483648}"]) for (const following of [false, true]) {
    const { actions, control } = await inputFixture(`restrict="${pattern}"`, following, { diagnostics: ["input-restrict"] });
    assert.equal(control.readOnly, true);
    assert.equal(control.hasAttribute("data-fairy-shared-input"), false);
    assert.equal(setPreviewInputValue(control, "A"), false);
    assert.equal(control.value, "Start");
    assert.deepEqual(actions, []);
  }
});

test("anchored remote Play input rejects stale edits and keeps the host's active selection", async () => {
  const { actions, control, glyphs, key } = await inputFixture('restrict="^[0-9]+$" singleLine="true"', false, { text: "x" });
  control.focus();
  control.setSelectionRange(0, 1, "backward");
  assert.equal(setPreviewInputValue(control, { before: "x", start: 1, end: 1, text: "1" }), true);
  assert.equal(setPreviewInputValue(control, { before: "x", start: 1, end: 1, text: "9" }), false);
  assert.equal(setPreviewInputValue(control, "x12"), false);
  assert.equal(setPreviewInputValue(control, { before: "x1", start: 2, end: 2, text: "2" }), true);
  assert.equal(control.value, "x12");
  assert.deepEqual(glyphs(), ["x12"]);
  assert.deepEqual([control.selectionStart, control.selectionEnd, control.selectionDirection], [0, 1, "backward"]);
  assert.deepEqual(actions, ["x1", "x12"].map((value) => ({ key, value, refresh: false, sensitive: false })));
});

test("restricted Play input restores the authored focus value only for its active origin and session", async () => {
  let frame = await inputFixture('restrict="[0-9]+" singleLine="true" maxLength="3"', false,
    { text: "A-7B" });
  const origin = "a".repeat(24);
  const other = "b".repeat(24);
  const edit = (before, start, end, text, session, actor = origin) =>
    setPreviewInputValue(frame.control, { before, start, end, text, session }, { origin: actor });
  const restore = (before, session, actor = origin) =>
    setPreviewInputValue(frame.control, { before, session, restore: true }, { origin: actor });

  assert.equal(frame.control.value, "A-7B");
  assert.equal(edit("A-7B", 0, 2, "Z", 1), true);
  assert.equal(frame.control.value, "7B");
  const firstControl = frame.control;
  frame = await frame.redraw("7B");
  assert.notEqual(frame.control, firstControl);
  assert.equal(frame.control.value, "7B");
  assert.equal(restore("A-7B", 1), false);
  assert.equal(restore("7B", 2), false);
  assert.equal(restore("7B", 1, other), false);
  assert.equal(setPreviewInputValue(frame.control, { before: "7B", session: 1, restore: true }), false);
  assert.equal(setPreviewInputValue(frame.control, { before: "7B", session: 1, restore: true }, { origin, publish: false }), false);
  assert.equal(restore("7B", 1), true);
  assert.equal(frame.control.value, "A-7B");
  assert.deepEqual(frame.glyphs(), ["A-7B"]);
  assert.equal(restore("A-7B", 1), false);

  assert.equal(edit("A-7B", 0, 2, "Z", 2), true);
  frame = await frame.redraw("87B");
  assert.equal(frame.control.value, "87B");
  frame = await frame.redraw("7B");
  assert.equal(frame.control.value, "7B");
  assert.equal(restore("7B", 2), false);

  frame = await frame.redraw("A-7B");
  assert.equal(edit("A-7B", 0, 2, "Z", 3), true);
  assert.equal(edit("7B", 0, 0, "8", 3, other), true);
  assert.equal(frame.control.value, "87B");
  assert.equal(edit("87B", 0, 1, "", 3, other), true);
  assert.equal(frame.control.value, "7B");
  assert.equal(restore("7B", 3), false);
  assert.equal(frame.control.value, "7B");
  assert.deepEqual(frame.actions.map(({ value }) => value), ["7B", "A-7B", "7B", "7B", "87B", "7B"]);
});

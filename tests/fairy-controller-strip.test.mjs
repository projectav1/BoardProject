import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { parseXml } from "../lib/fairy-project.mjs";
import { readController } from "../widgets/studio/fairy-controller-data.mjs";

const source = readFileSync(new URL("../widgets/studio/fairy-editor.mjs", import.meta.url), "utf8");
const code = source.slice(source.indexOf("function renderStates("), source.indexOf("function showStrip("));

function fixture() {
  const document = { activeElement: null, createDocumentFragment: () => element("fragment") };
  function element(tag) {
    return {
      tag, children: [], dataset: {}, attributes: new Map(), writes: 0,
      append(...children) { this.children.push(...children.flatMap(child => child?.tag === "fragment" ? child.children : [child])); },
      replaceChildren(...children) { this.children = []; this.append(...children); },
      setAttribute(name, value) { this.writes++; this.attributes.set(name, String(value)); },
      getAttribute(name) { return this.attributes.get(name) ?? null; },
      contains(target) { return target === this || this.children.some(child => child?.contains?.(target)); },
      querySelectorAll() {
        return this.children.flatMap(child => typeof child === "object" ?
          [...(child.dataset.controllerPage === undefined ? [] : [child]), ...child.querySelectorAll()] : []);
      },
      focus() { document.activeElement = this; },
    };
  }
  const strip = element("strip");
  let hidden = true;
  Object.defineProperty(strip, "hidden", {
    get: () => hidden,
    set(value) { strip.writes++; hidden = value; },
  });
  const root = parseXml('<component><controller name="mode" pages="0,Home,1,Details,2,Confirm"/></component>');
  const selected = [];
  const state = {
    document, element, readController, current: { path: "main.xml" }, renderedStates: undefined,
    previewResult: { controllers: [{ name: "mode", selected: "0", home: "0" }] },
    pages: new Map([["mode", { type: "page", value: "0" }]]), previewInteractions: new Map(),
    editable: () => true, isCanvasEdit: () => true, effectiveRoot: () => root, $: () => strip,
    t: (_tr, en) => en, controllerPreviewOwner: undefined, previewRendering: false,
    selectControllerPage(name, id) { selected.push([name, id]); state.pages.set(name, { type: "page", value: id }); },
    queueControllerPreview() {}, openControllerPanel() {},
    button(_label, click) { const result = element("button"); result.click = click; return result; },
  };
  runInNewContext(code, state);
  return { state, strip, root, selected };
}

test("controller selection preserves buttons and focus, and handlers use their current pressed state", () => {
  const { state, strip, selected } = fixture();
  state.renderStates();
  const before = strip.querySelectorAll();
  before[1].focus();
  state.previewResult.controllers[0].selected = "1";
  state.renderStates();
  assert.ok(strip.querySelectorAll().every((choice, index) => choice === before[index]));
  assert.equal(state.document.activeElement, before[1]);
  assert.deepEqual(before.map(choice => choice.getAttribute("aria-pressed")), ["false", "true", "false"]);
  const writes = before.map(choice => choice.writes);
  const stripWrites = strip.writes;
  state.renderStates();
  assert.deepEqual(before.map(choice => choice.writes), writes);
  assert.equal(strip.writes, stripWrites);
  before[1].click();
  assert.equal(selected.length, 0);
  before[0].click();
  assert.deepEqual(selected, [["mode", "0"]]);
  before[0].click();
  assert.equal(selected.length, 1);
  before[2].click();
  before[0].click();
  assert.deepEqual(selected, [["mode", "0"], ["mode", "2"], ["mode", "0"]]);
  state.controllerPreviewOwner = undefined;
  state.previewRendering = true;
  before[1].click();
  assert.deepEqual(selected.at(-1), ["mode", "1"]);
});

test("controller frames update the previous and next page buttons without rescanning the strip", () => {
  const { state, strip } = fixture();
  state.renderStates();
  const choices = strip.querySelectorAll();
  let scans = 0;
  strip.querySelectorAll = () => { scans++; return choices; };
  const writes = choices.map(choice => choice.writes);
  for (let frame = 0; frame < 60; frame++) {
    if (frame === 30) state.previewResult.controllers[0].selected = "2";
    state.renderStates();
  }
  assert.equal(scans, 0);
  assert.deepEqual(choices.map((choice, i) => choice.writes - writes[i]), [1, 0, 1]);
  state.previewResult.controllers[0].selected = null;
  state.renderStates();
  assert.ok(choices.every(choice => choice.getAttribute("aria-pressed") === "false"));
});

test("controller structural changes rebuild the strip and refresh page titles and reset availability", () => {
  const { state, strip, root } = fixture();
  state.renderStates();
  let prior = strip.querySelectorAll()[0];
  state.previewResult.controllers[0].home = "1";
  state.renderStates();
  assert.notEqual(strip.querySelectorAll()[0], prior);
  assert.match(strip.querySelectorAll()[1].title, /Published start/);
  prior = strip.querySelectorAll()[0];
  root.children[0].attrs.pages = "0,Renamed,1,Details,2,Confirm";
  state.renderStates();
  assert.notEqual(strip.querySelectorAll()[0], prior);
  assert.match(strip.querySelectorAll()[0].title, /Renamed/);
  prior = strip.querySelectorAll()[0];
  state.pages.clear();
  state.renderStates();
  assert.notEqual(strip.querySelectorAll()[0], prior);
  prior = strip.querySelectorAll()[0];
  state.current = { path: "other.xml" };
  state.renderStates();
  assert.notEqual(strip.querySelectorAll()[0], prior);
  prior = strip.querySelectorAll()[0];
  state.editable = () => false;
  state.renderStates();
  assert.notEqual(strip.querySelectorAll()[0], prior);
  state.renderStates(null);
  assert.equal(strip.children.length, 0);
  assert.equal(state.renderedStates, undefined);
});

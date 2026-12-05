import assert from "node:assert/strict";
import test from "node:test";
import { parseXml } from "../lib/fairy-project.mjs";
import { controllerState, radioDepthOrder } from "../widgets/studio/fairy-preview.mjs";

function fixture(links) {
  const root = parseXml(`<component><controller name="radio" pages="0,Neutral,1,First,2,Second,3,Third" autoRadioGroupDepth="true"/></component>`);
  const entries = links.map(([name, mode, page]) => ({
    node: { tag: "component", key: name, attrs: { id: name },
      children: [{ tag: "Button", attrs: { controller: "radio", page } }] },
    child: { root: { attrs: { extention: "Button" }, children: [{ tag: "Button", attrs: { mode } }] } },
  }));
  let previous, history;
  return (selections = [], observed) => {
    const context = controllerState(root, new Map(), "", previous, undefined, undefined, {},
      selections.map(([page, button]) => ["radio", page, button]));
    context.autoRadioDepth = new Set(["radio"]);
    const initialize = () => ({ pages: context.layoutBefore, steps: [] });
    history = radioDepthOrder(entries, context, history, observed, initialize);
    previous = context.state;
    return history.keys.join("");
  };
}

test("Play preserves radio order on construction, in batched page changes and on a neutral page", () => {
  const order = fixture([["A", "Radio", "1"], ["B", "Radio", "2"], ["C", "Radio", "3"]]);
  assert.equal(order(), "ABC");
  assert.equal(order([["1"], ["2"], ["3"]]), "BAC");
  assert.equal(order([["0"]]), "BAC");
  assert.equal(order(), "BAC");
});

test("a direct click and a controller page change follow their native order with duplicate bindings", () => {
  const links = [["A", "Radio", "1"], ["B", "Check", "1"], ["C", "Radio", "2"]];
  assert.equal(fixture(links)([["1"]]), "CAB");
  assert.equal(fixture(links)([["1", "A"]]), "BCA");
  assert.equal(fixture([["A", "Check", "1"], ["B", "Common", "1"]])([["1"]]), "BA");
});

test("a follower uses a valid observed permutation and falls back to authored order on a mismatch", () => {
  const order = fixture([["A", "Radio", "1"], ["B", "Radio", "2"], ["C", "Radio", "3"]]);
  assert.equal(order([], ["C", "A", "B"]), "CAB");
  assert.equal(order([], ["C", "C", "A"]), "ABC");
  assert.equal(order([], ["C", "X", "A"]), "ABC");
  assert.equal(order([], ["C", "A"]), "ABC");
});

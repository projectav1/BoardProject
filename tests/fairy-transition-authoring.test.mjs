import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import * as curves from "../widgets/studio/fairy-curve.mjs";
import { numericLiteral } from "../widgets/studio/fairy-fields.mjs";
import { sampleTransition } from "../widgets/studio/fairy-transition.mjs";

const editorSource = readFileSync(new URL("../widgets/studio/fairy-editor.mjs", import.meta.url), "utf8");
const frameEditor = editorSource.slice(editorSource.indexOf("const disabledTransitionPaths"), editorSource.indexOf("function transitionValueFields"))
  .replace('import("./fairy-curve-editor.mjs")', "loadCurveEditor()");

function fixture(attrs) {
  const frame = { key: "0:1:0", attrs: { type: "XY", tween: "true", startValue: "63,63", endValue: "235,63", ...attrs } };
  const edits = [];
  const undo = [];
  let modal;
  const bindings = {
    ...curves, numericLiteral, current: {}, workspace: { id: "test" }, activeKey: frame.key, busy: false, opening: false,
    t: (_tr, en) => en, editable: () => true, isCanvasEdit: () => true,
    document: { querySelector: () => null }, status: (message) => assert.fail(message),
    element: () => ({ children: [], append(...children) { this.children.push(...children); } }),
    button: (label, action) => ({ label, action, isConnected: true }),
    inspectorCheckbox: (label, checked, enabled, toggle) => ({ label, checked, enabled, toggle }),
    field: (_label, content) => content,
    loadCurveEditor: async () => ({ openCurveEditor: (options) => { modal = options; } }),
    findNode: () => frame, effectiveRoot: () => ({ attrs: { size: "500,200" } }), renderInspector() {}, draftState: () => ({ ...frame.attrs }),
    prepareSet(key, attribute, value) {
      assert.equal(key, frame.key);
      if ((frame.attrs[attribute] ?? null) === value) return false;
      edits.push({ attribute, value });
      if (value === null) delete frame.attrs[attribute];
      else frame.attrs[attribute] = value;
      return true;
    },
    recordDraft: (before) => undo.push(before),
  };
  const context = runInNewContext(frameEditor + "\n({transitionCurveField, motionFramePair, motionFrameOffset, syncMotionEnd})", bindings);
  const fields = () => context.transitionCurveField({ ...frame, attrs: { ...frame.attrs } }, "path", true).children;
  return { frame, fields, edits, undo, context, modal: () => modal };
}

test("disabling and restoring a guide keeps authored bytes, even if the fields are reformatted", () => {
  for (const path of ["3,0,0,3,160,0", "3,0,0"]) {
    const { frame, fields } = fixture({ path });
    fields()[0].toggle(false);
    assert.equal(frame.attrs.path, undefined);
    frame.attrs.endValue = "235.00,63";
    fields()[0].toggle(true);
    assert.equal(frame.attrs.path, path);
  }
});

test("enabling Use path stages the native default for the two frame positions", () => {
  const { frame, fields, undo } = fixture({});
  assert.ok(fields()[1].disabled);
  fields()[0].toggle(true);
  assert.equal(frame.attrs.path, "2,0,0,43,25,128,25,1,2,172,0,0,0,0,0,1");
  assert.ok(!fields()[1].disabled);
  assert.equal(undo.length, 1);
});

test("moving the terminal knot records the guide and selected frame end in one undo step", async () => {
  const path = "2,0,0,63,-63,109,-63,1,2,172,0,293.6224,121.6224,0,0,1";
  const view = fixture({ path });
  await view.fields()[1].action();
  const knots = curves.readCurveKnots(path);
  knots.at(-1).position[0] = 187;
  const next = curves.writeCurveKnots(knots);
  assert.equal(view.modal().onSave(next), true);
  assert.deepEqual(view.edits, [{ attribute: "path", value: next }, { attribute: "endValue", value: "250,63" }]);
  assert.equal(view.undo.length, 1);
  assert.equal(view.undo[0].path, path);
  const final = sampleTransition({ xy: "63,63" }, [{ ...view.frame.attrs, start: 0, length: .1, repeats: 0 }], .1);
  assert.equal(final.xy, "250,63");
});

test("a movement path uses source coordinates and updates the edited axis of a percentage frame", async () => {
  const view = fixture({ startValue: "63,63,0.126,0.315", endValue: "235,63,0.47,0.315" });
  view.fields()[0].toggle(true);
  assert.equal(view.frame.attrs.path, "2,0,0,43,25,128,25,1,2,172,0,0,0,0,0,1");
  await view.fields()[1].action();
  const knots = curves.readCurveKnots(view.frame.attrs.path);
  knots.at(-1).position[0] = 187;
  assert.equal(view.modal().onSave(curves.writeCurveKnots(knots)), true);
  assert.equal(view.frame.attrs.endValue, "250,63,0.5,0.315");
  assert.equal(view.undo.length, 2);
});

test("changing only the printed end value preserves an imported mismatch until the geometry changes", () => {
  const { syncMotionEnd, motionFrameOffset, motionFramePair } = fixture({}).context;
  const path = "3,0,0,3,160,0";
  const offset = (end) => motionFrameOffset(motionFramePair("63,63"), motionFramePair(end));
  assert.equal(syncMotionEnd(path, offset("235.00,63"), offset("235,63")), path);
  assert.equal(syncMotionEnd(path, offset("250,63"), offset("235,63")), "3,0,0,3,187,0");
});

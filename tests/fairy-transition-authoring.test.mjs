import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import * as curves from "../widgets/studio/fairy-curve.mjs";
import { numericLiteral, tupleFields } from "../widgets/studio/fairy-fields.mjs";
import { durationlessTransition, moviePlaybackCommands, readTransition, readTransitionAnimation, sampleTransition, seekTransitionAnimation, singleTransitionFields, transitionBoundaryEdits,
  transitionSupportsTween, transitionTweenEdit, writeTransitionAnimation } from "../widgets/studio/fairy-transition.mjs";
import { advanceTransitions, detachTransitions, nestedFrames } from "../widgets/studio/fairy-playback.mjs";
import { applyXmlOperations, parseXml } from "../lib/fairy-project.mjs";

const editorSource = readFileSync(new URL("../widgets/studio/fairy-editor.mjs", import.meta.url), "utf8");
const frameEditor = editorSource.slice(editorSource.indexOf("const disabledTransitionPaths"), editorSource.indexOf("function transitionValueFields"))
  .replace('import("./fairy-curve-editor.mjs")', "loadCurveEditor()");

test("stock Animation values preserve enabled empty names and signed frames in XML", () => {
  for (const value of ["7,p", "-,s", "3,p,-,Default", "3,p,idle,-", "-,p,,night", "7,p,,", "-1,p"]) {
    assert.equal(writeTransitionAnimation(readTransitionAnimation(value)), value);
  }
  assert.equal(writeTransitionAnimation(readTransitionAnimation("-,p,-,-")), "-,p");
  assert.equal(writeTransitionAnimation(readTransitionAnimation("1,true")), "1,s");
  const base = { frame: 7, playing: true, animationName: "idle", skinName: "Default" };
  const track = (value) => [{ type: "Animation", start: 0, value }];
  assert.deepEqual(sampleTransition({ ...base }, track("-,s,-,night"), 0), { ...base, playing: false, skinName: "night" });
  assert.deepEqual(sampleTransition({ ...base }, track("-1,p,,"), 0), { ...base, animationName: "", skinName: "" });
});

test("Animation seeks sum playing intervals and restart from explicit frame assignments in source order", () => {
  const { items } = readTransition(parseXml(`<transition frameRate="8">
    <item type="Animation" time="2" value="-,s"/>
    <item type="Animation" time="4" value="-,p"/>
    <item type="Animation" time="6" value="3,p"/>
    <item type="Animation" time="6" value="-,s"/>
    <item type="Animation" time="8" value="-,p"/>
  </transition>`));
  assert.equal(seekTransitionAnimation(items, .125, 1), undefined);
  for (const [time, frame, milliseconds] of [[.25, 1, 0], [.5, 1, 0], [.625, 1, 125],
    [.75, 3, 0], [1.125, 3, 125], [.25, 1, 0]]) {
    assert.deepEqual(seekTransitionAnimation(items, time, 1), { frame, milliseconds });
  }
});

test("a manual caller passes nested movie frame offsets in the child's frame units beyond its authored duration", () => {
  const model = readTransition(parseXml('<transition name="clip" frameRate="24"><item type="Animation" time="0" value="2,p"/></transition>'));
  const transition = { frameRate: 60, invocations: [{ model, start: 10 / 60, playTimes: 1 }] };
  const [child] = nestedFrames({ transition, time: 22 / 60, manual: true });
  assert.equal(child.time, 0);
  const { frame, milliseconds } = seekTransitionAnimation(model.items, child.movieTime);
  assert.equal(frame, 2);
  assert.equal(Math.fround(milliseconds), 500);
});

test("normal Play consumes the new movie keys in time order across overlapping tracks and repeated cycles", () => {
  const first = readTransition(parseXml(`<transition frameRate="20">
    <item time="0" type="Animation" value="2,p"/><item time="15" type="Animation" value="5,p"/>
  </transition>`));
  const second = readTransition(parseXml('<transition frameRate="20"><item time="0" type="Animation" value="-,s"/></transition>'));
  const tracks = [{ items: first.items, began: 1, time: .75 }, { items: second.items, began: 1.5, time: 0 },
    { items: first.items, began: 2, time: 0 }];
  assert.deepEqual(moviePlaybackCommands(tracks, 1), [
    { at: 1.5, frame: undefined, playing: false }, { at: 1.75, frame: 5, playing: true }, { at: 2, frame: 2, playing: true },
  ]);
  assert.deepEqual(moviePlaybackCommands(tracks, 2), []);
});

test("a forced transition stop applies pending movie keys at the stop time while a plain detach drops them", () => {
  const definition = readTransition(parseXml(`<transition name="film" frameRate="20">
    <item time="0" type="Animation" value="2,p"/><item time="20" type="Animation" value="6,s"/>
  </transition>`));
  const state = advanceTransitions([definition], undefined, [{ key: "ctl", transition: "film", phase: "enter", at: 0 }], 0);
  const stop = advanceTransitions([definition], state, [{ key: "ctl", transition: "film", phase: "leave", at: .25 }], .25);
  const commands = (result) => moviePlaybackCommands(result.samples.map(({ transition, ...frame }) => ({ ...frame, items: transition.items })), 0);
  assert.deepEqual(commands(stop), [{ at: .25, frame: 6, playing: false }]);
  assert.deepEqual(commands(advanceTransitions([definition], detachTransitions(state, .25), [], .25)), []);
});

function optionInspector(xml, canEdit = true) {
  const root = parseXml(xml), node = root.children[0];
  const edits = [], undo = [], renders = [];
  const bindings = {
    readTransition, t: (_tr, en) => en,
    findNode: () => node, effectiveRoot: () => root,
    element: () => ({ children: [], append(...children) { this.children.push(...children); } }),
    inspectorCheckbox: (label, checked, enabled, toggle) => ({ label, checked, enabled, toggle }),
    options: (choices, value, label) => ({ choices, value, label, addEventListener(_event, handler) { this.change = handler; } }),
    draftState: () => ({ ...node.attrs }),
    prepareSet(key, attribute, value) {
      assert.equal(key, node.key);
      if ((node.attrs[attribute] ?? null) === value) return false;
      edits.push({ type: "set", key, attribute, value });
      if (value === null) delete node.attrs[attribute];
      else node.attrs[attribute] = value;
      return true;
    },
    recordDraft: (before) => undo.push(before),
    renderInspector: () => renders.push(true),
  };
  runInNewContext(editorSource.slice(editorSource.indexOf("function transitionOptionFields("),
    editorSource.indexOf("const openInspectorOptions")), bindings);
  return { node, edits, undo, renders, fields: () => bindings.transitionOptionFields(node, canEdit),
    saved: () => applyXmlOperations(xml, [...new Map(edits.map((edit) => [edit.attribute, edit])).values()]) };
}

test("Transition Inspector writes native option bits, preserves other bits and groups each change for undo", () => {
  const xml = '<component><transition name="test" options="8" future="keep"><item type="Alpha" value="0.5"/></transition></component>';
  const f = optionInspector(xml);
  assert.deepEqual(Array.from(f.fields(), (field) => field.label ?? field.children[0].label),
    ["Ignore display controllers", "Stop when invisible at"]);
  assert.equal(f.fields()[1].children[1].value, "current");
  f.fields()[0].toggle(true);
  assert.equal(f.node.attrs.options, "9");
  let [, frame] = f.fields()[1].children;
  frame.value = "end";
  frame.change();
  assert.equal(f.node.attrs.options, "13");
  f.fields()[1].children[0].toggle(false);
  assert.equal(f.node.attrs.options, "15");
  [, frame] = f.fields()[1].children;
  assert.equal(frame.disabled, false);
  assert.equal(frame.value, "end");
  frame.value = "current";
  frame.change();
  assert.equal(f.node.attrs.options, "11");
  f.fields()[1].children[0].toggle(true);
  assert.equal(f.node.attrs.options, "9");
  const saved = parseXml(f.saved()).children[0];
  const runtime = readTransition(saved);
  assert.deepEqual([runtime.ignoreDisplayController, runtime.autoStopDisabled, runtime.autoStopAtEnd], [true, false, false]);
  assert.equal(saved.attrs.future, "keep");
  assert.equal(saved.children[0].attrs.value, "0.5");
  assert.equal(f.undo.length, 5);
  assert.equal(f.renders.length, 5);
  assert.equal(f.undo[3].options, "15");
});

test("Transition Inspector clears edited legacy aliases, omits zero options and honors viewer permissions", () => {
  for (const [alias, choose] of [
    ["ignoreDisplayController", (fields) => fields[0].toggle(false)],
    ["autoStopDisabled", (fields) => fields[1].children[0].toggle(true)],
    ["autoStopAtEnd", (fields) => { const frame = fields[1].children[1]; frame.value = "current"; frame.change(); }],
  ]) {
    const xml = '<component><transition name="test" ' + alias + '="true"/></component>';
    const f = optionInspector(xml);
    choose(f.fields());
    assert.equal(f.saved(), '<component><transition name="test"/></component>');
    assert.equal(f.undo.length, 1);
    assert.equal(f.undo[0][alias], "true");
    const viewer = optionInspector(xml, false);
    choose(viewer.fields());
    assert.equal(viewer.saved(), xml);
    assert.equal(viewer.undo.length, 0);
  }
});

function axisInspector(type, attrs, target = "child") {
  const xml = `<component size="500,400"><transition><item type="${type}" target="${target}" ${Object.entries(attrs)
    .map(([key, value]) => `${key}="${value}"`).join(" ")}/></transition></component>`;
  const root = parseXml(xml), node = root.children[0].children[0];
  const invalidNumber = Symbol();
  const edits = new Map();
  let controls, inputs, numberEdit;
  const bindings = {
    current: {}, document: {}, numericLiteral, invalidNumber,
    t: (_tr, en) => en, fieldLabels: { value: "Value", startValue: "Start value", endValue: "End value" },
    element: (tag) => ({ tag, dataset: {}, append() {}, setAttribute() {}, classList: { add() {} } }),
    inspectorCheckbox: (label, checked, enabled, change) => {
      const input = { checked, disabled: !enabled, setAttribute() {} };
      controls.set(label, { input, change });
      return { firstElementChild: input };
    },
    field: (_label, body) => body,
    propertyInput: () => "raw",
    bindNumberEdit: (bound, edit) => { inputs = bound; numberEdit = edit; },
    readNumber: (input) => numericLiteral(input.value) ? input.value : invalidNumber,
  };
  runInNewContext(editorSource.slice(editorSource.indexOf("function motionFramePair("),
    editorSource.indexOf("function transitionCurveField(")), bindings);
  function show(attribute, canEdit = true) {
    controls = new Map();
    const result = bindings.transitionAxisFields(node, attribute, root, { numberPreview: (name, value) => [{ attribute: name, value }] },
      canEdit, (name, value) => {
        if (node.attrs[name] === value) return false;
        node.attrs[name] = value;
        edits.set(name, { type: "set", key: node.key, attribute: name, value });
        return true;
      });
    if (result === "raw") return result;
    return {
      toggle(label, checked) {
        const { input, change } = controls.get(label);
        assert.equal(input.disabled, false);
        change(checked);
        return node.attrs[attribute];
      },
      input: (axis) => inputs[axis],
      type(axis, value) {
        assert.equal(inputs[axis].disabled, false);
        inputs[axis].value = String(value);
        const next = numberEdit.read();
        if (next === invalidNumber) return next;
        assert.equal(numberEdit.preview(next)[0].value, next);
        numberEdit.write(next);
        return node.attrs[attribute];
      },
      percentVisible: controls.has("Use percent value"),
    };
  }
  return { show, invalidNumber, saved: () => parseXml(applyXmlOperations(xml, [...edits.values()])).children[0].children[0].attrs };
}

test("XY Inspector matches native serialized percentages, independent tween ends and disabled axis memory", () => {
  const f = axisInspector("XY", { tween: "true", duration: 6, startValue: "63,-", endValue: "75.25,90.125", future: "keep" });
  const percent = "Use percent value";
  assert.equal(f.show("startValue").toggle(percent, true), "63,-,0.126,0");
  for (const [pixel, xml] of [[57.12345, "57.123,-,0.114,0"], [31.25, "31.25,-,0.063,0"], [-31.25, "-31.25,-,-0.063,0"],
    [31.2499, "31.25,-,0.062,0"], [31.2501, "31.25,-,0.063,0"], [93.75, "93.75,-,0.188,0"]]) {
    assert.equal(f.show("startValue").type(0, pixel), xml);
  }
  assert.equal(f.show("startValue").toggle("X", false), "-,-,0.188,0");
  assert.equal(f.show("startValue").input(0).disabled, true);
  assert.equal(f.show("startValue").toggle("X", true), "93.75,-,0.188,0");
  assert.equal(f.show("startValue").toggle("Y", true), "93.75,0,0.188,0");
  assert.equal(f.saved().endValue, "75.25,90.125");
  assert.equal(f.show("endValue").toggle(percent, true), "75.25,90.125,0.151,0.225");
  assert.equal(f.show("endValue").type(1, 132.789), "75.25,132.789,0.151,0.332");
  assert.equal(f.show("endValue").type(1, "1e100"), f.invalidNumber);
  assert.equal(f.show("startValue").toggle(percent, false), "93.75,0");
  assert.equal(f.saved().endValue, "75.25,132.789,0.151,0.332");
  assert.equal(f.saved().future, "keep");
});

test("XY Inspector derives both ratios from the owning component and retains the root target playback offset", () => {
  const f = axisInspector("XY", { value: "63,90,0.551234,0.431234" });
  assert.equal(f.show("value").type(0, 52.344), "52.344,90,0.105,0.225");
  assert.equal(f.show("value").type(1, -25), "52.344,-25,0.105,-0.063");
  const root = axisInspector("XY", { value: "40,30" }, "");
  assert.equal(root.show("value").toggle("Use percent value", true), "40,30,0.08,0.075");
  const item = { ...root.saved(), value: "40,30,0.6,0.65", start: 0 };
  assert.equal(sampleTransition({ xy: "6,8" }, [item], 1, undefined,
    { ownerSize: [500, 400], ownerTarget: true, ownerBasePosition: [6, 8] }).xy, "46,38");
  assert.equal(sampleTransition({ xy: "6,8" }, [item], 1, undefined, { ownerSize: [500, 400] }).xy, "300,260");
});

test("transition samples reuse authored values while projecting the current bounds and accepting edited keyframes", () => {
  const item = { type: "XY", tween: true, start: 0, length: 2, ease: "Linear",
    startValue: "10,-,.25,.8", endValue: "30,-,.75,.9" };
  const items = [item];
  const attrs = { xy: "6,8" };
  assert.equal(sampleTransition({ ...attrs }, items, 1, undefined, { ownerSize: [400, 200] }).xy, "200,8");
  assert.equal(sampleTransition({ ...attrs }, items, 1, undefined, { ownerSize: [700, 400] }).xy, "350,8");
  assert.equal(sampleTransition({ ...attrs }, items, 1, undefined, { ownerTarget: true }).xy, "26,8");

  item.ease = "Quad.In";
  item.endValue = "20,-,.5,.9";
  assert.equal(sampleTransition({ ...attrs }, items, 1, undefined, { ownerSize: [400, 200] }).xy, "125,8");
  item.endValue = [30, "-", .75, .9];
  assert.equal(sampleTransition({ ...attrs }, items, 1, undefined, { ownerSize: [400, 200] }).xy, "150,8");
  item.endValue[2] = 1;
  assert.equal(sampleTransition({ ...attrs }, items, 1, undefined, { ownerSize: [400, 200] }).xy, "175,8");
});

test("Size Inspector writes independent width and height without changing an inactive axis in playback", () => {
  const f = axisInspector("Size", { value: "-,42" });
  assert.equal(f.show("value").input(0).disabled, true);
  assert.equal(f.show("value").percentVisible, false);
  assert.equal(f.show("value").type(1, 55.125), "-,55.125");
  assert.equal(sampleTransition({ size: "80,40" }, [{ ...f.saved(), start: 0 }], 1).size, "80,55.125");
  assert.equal(f.show("value").toggle("Width", true), "0,55.125");
  assert.equal(f.show("value").toggle("Height", false), "0,-");
  assert.equal(f.show("value", false).input(0).disabled, true);
  assert.equal(axisInspector("Size", { value: "80,40,unknown" }).show("value"), "raw");
});

test("vector frame type and tween edits produce valid source while Pivot stays instantaneous", () => {
  const bindings = { t: (_tr, en) => en, tupleFields, numericLiteral, groupFlag: (flag) => ["true", "1"].includes(flag) };
  const edit = runInNewContext(editorSource.slice(editorSource.indexOf("const transitionFrameTuples"),
    editorSource.indexOf("function motionFramePair(")) + "\ntransitionTupleModeEdits", bindings);
  const initial = '<component><transition name="gradePop"><item type="Scale" tween="true" startValue="1.35,1.35" endValue="1,1" duration="10" ease="Back.Out" future="keep"/></transition></component>';
  const convert = (source, name, value) => {
    const node = parseXml(source).children[0].children[0];
    const edits = edit(node.attrs, name, value);
    return applyXmlOperations(source, Object.entries(edits).map(([attribute, value]) => ({ type: "set", key: node.key, attribute, value })));
  };
  const pivotXml = convert(initial, "type", "Pivot");
  const pivot = readTransition(parseXml(pivotXml).children[0]).items[0];
  assert.equal(pivot.value, "0,0");
  assert.equal(pivot.length, 0);
  assert.equal(pivot.tween, undefined);
  assert.equal(pivot.startValue, undefined);
  assert.equal(pivot.endValue, undefined);
  assert.equal(pivot.future, "keep");
  assert.equal(sampleTransition({ pivot: "0.5,0.5" }, [pivot], 0).pivot, "0,0");
  const skewXml = convert(convert(pivotXml, "type", "Skew"), "tween", "true");
  assert.equal(parseXml(skewXml).children[0].children[0].attrs.startValue, "0,0");
  const filterXml = convert(skewXml, "type", "ColorFilter");
  const filter = parseXml(filterXml).children[0].children[0].attrs;
  assert.deepEqual([filter.startValue, filter.endValue, filter.value], ["0,0,0,0", "0,0,0,0", undefined]);
  const stepXml = convert('<component><transition><item type="Scale" tween="true" startValue="1.5,2" endValue="1,1"/></transition></component>', "tween", "false");
  assert.equal(parseXml(stepXml).children[0].children[0].attrs.value, "1.5,2");
});

test("a vector tween without an end frame previews and saves the native single value", () => {
  const xml = '<component><transition frameRate="60"><item type="ColorFilter" value="0,0,0,0" target="g"/><item type="Skew" tween="true" startValue="0,0" endValue="10,20"/></transition></component>';
  const root = parseXml(xml), transition = root.children[0], key = transition.children[0].key;
  function findNode(parent, key) {
    if (parent.key === key) return parent;
    for (const child of parent.children) {
      const found = findNode(child, key);
      if (found) return found;
    }
  }
  const finalize = runInNewContext(editorSource.slice(editorSource.indexOf("function finalizeTransitionTweens("),
    editorSource.indexOf("function pendingOperations(")) + "\nfinalizeTransitionTweens", {
    durationlessTransition, singleTransitionFields, findNode,
  });
  const fields = Object.entries({ tween: "true", startValue: "0.1,0.2,0.3,0.4", endValue: "0,0,0,0" })
    .map(([attribute, value]) => ({ type: "set", key, attribute, value }));
  const beforeSave = readTransition(parseXml(applyXmlOperations(xml, fields)).children[0]).items[0];
  assert.equal(sampleTransition({}, [beforeSave], 0).colorFilter, "0.1,0.2,0.3,0.4");
  const single = parseXml(applyXmlOperations(xml, finalize(root, fields))).children[0];
  assert.deepEqual(single.children[0].attrs, { type: "ColorFilter", value: "0.1,0.2,0.3,0.4", target: "g" });
  assert.deepEqual(single.children[1].attrs, transition.children[1].attrs);
  const timed = [...fields, { type: "set", key, attribute: "duration", value: "7" }];
  assert.equal(finalize(root, timed).length, timed.length);
  const tween = readTransition(parseXml(applyXmlOperations(xml, timed)).children[0]);
  assert.equal(tween.duration, 7 / 60);
});

function applyTweenEdit(xml, rowIndex, active) {
  const transition = parseXml(xml).children[0];
  const node = transition.children[rowIndex];
  const plan = transitionTweenEdit(transition, node, active);
  const patches = Object.entries(plan.fields).map(([attribute, value]) => ({ type: "set", key: node.key, attribute, value }));
  if (plan.remove) patches.push({ type: "remove", key: plan.remove });
  if (plan.insert) {
    const attrs = Object.entries(plan.insert).map(([name, value]) => `${name}="${value}"`).join(" ");
    patches.push({ type: "insert", key: transition.key, xml: `<item ${attrs}/>` });
  }
  return applyXmlOperations(xml, patches);
}

test("enabling tween joins the next matching frame and disabling restores its value and label", () => {
  const xml = '<component><transition frameRate="60">' +
    '<item type="Skew" target="g" time="0" value="10,-5" label="start"/>' +
    '<item type="Scale" target="g" time="2" value="1,1"/>' +
    '<item type="Skew" target="h" time="4" value="12,-3"/>' +
    '<item type="Skew" target="g" time="7" value="20,30" label="destination"/>' +
    '</transition></component>';
  const before = parseXml(xml).children[0];
  const linked = applyTweenEdit(xml, 0, true);
  const rows = parseXml(linked).children[0].children;
  assert.deepEqual(rows[0].attrs, { type: "Skew", target: "g", time: "0", label: "start", tween: "true",
    startValue: "10,-5", endValue: "20,30", duration: "7", label2: "destination" });
  assert.deepEqual(rows.slice(1).map(({ attrs }) => attrs), before.children.slice(1, 3).map(({ attrs }) => attrs));
  const motion = readTransition(parseXml(linked).children[0]);
  const halfway = sampleTransition({}, motion.items.filter(({ type, target }) => type === "Skew" && target === "g"), 3.5 / 60);
  assert.equal(halfway.skew, "17.5,21.25");
  const restored = parseXml(applyTweenEdit(linked, 0, false)).children[0];
  assert.deepEqual(restored.children.map(({ attrs }) => attrs), before.children.map(({ attrs }) => attrs));
});

test("a shared endpoint keeps the following tween and its own easing, duration and labels", () => {
  const xml = '<component><transition><item type="XY" time="0" value="5,6"/>' +
    '<item type="XY" time="7" tween="true" startValue="20,30" endValue="60,80" duration="8" ease="Sine.Out" label="middle" label2="end"/>' +
    '</transition></component>';
  const linked = applyTweenEdit(xml, 0, true);
  const rows = parseXml(linked).children[0].children;
  assert.equal(rows.length, 2);
  assert.equal(rows[0].attrs.endValue, "20,30");
  assert.equal(rows[0].attrs.label2, "middle");
  assert.equal(rows[0].attrs.duration, "7");
  assert.deepEqual(rows[1].attrs, parseXml(xml).children[0].children[1].attrs);
  assert.deepEqual(parseXml(applyTweenEdit(linked, 0, false)).children[0].children.map(({ attrs }) => attrs),
    parseXml(xml).children[0].children.map(({ attrs }) => attrs));
  assert.equal(transitionSupportsTween("Animation"), false);
  assert.equal(transitionSupportsTween("Pivot"), false);
});

test("shared frame edits route to both tween ends and imported conflicts use the later start", () => {
  const xml = '<component><transition frameRate="60">' +
    '<item type="XY" target="g" time="0" tween="true" startValue="0,0" endValue="99,99" label2="stale" duration="8" ease="Linear"/>' +
    '<item type="XY" target="g" time="8" tween="true" startValue="22,32" endValue="40,60" label="middle" duration="4"/>' +
    '<item type="XY" target="other" time="8" value="5,5"/>' +
    '</transition></component>';
  const transition = parseXml(xml).children[0];
  const [first, next] = transition.children;
  assert.deepEqual(transitionBoundaryEdits(transition, first, "endValue"), [{ node: next, attribute: "startValue" }]);
  assert.deepEqual(transitionBoundaryEdits(transition, next, "startValue"), [{ node: first, attribute: "endValue" }]);
  assert.deepEqual(transitionBoundaryEdits(transition, next, "label"), [{ node: first, attribute: "label2" }]);
  assert.deepEqual(transitionBoundaryEdits(transition, next, "value"), []);
  const items = readTransition(transition).items.filter(({ target }) => target === "g");
  assert.equal(items[0].label2, "middle");
  assert.equal(sampleTransition({}, items, 4 / 60).xy, "11,16");
});

function fixture(attrs) {
  const frame = { key: "0:1:0", attrs: { type: "XY", tween: "true", startValue: "63,63", endValue: "235,63", ...attrs } };
  const edits = [];
  const undo = [];
  let modal;
  const bindings = {
    ...curves, numericLiteral, tupleFields, current: {}, workspace: { id: "test" }, activeKey: frame.key, busy: false, opening: false,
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

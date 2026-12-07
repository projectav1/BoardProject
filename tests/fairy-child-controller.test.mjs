import assert from "node:assert/strict";
import test from "node:test";
import { parseXml } from "../lib/fairy-project.mjs";
import { instanceControllerBindings, setInstanceController } from "../widgets/studio/fairy-controller-data.mjs";
import { controllerState, gearAppearance } from "../widgets/studio/fairy-preview.mjs";

test("reused Gear definitions still honor first entries, defaults and instance text on each page", () => {
  const node = parseXml(`<text text="Base" xy="0,0">
    <gearDisplay controller="mode" pages="0,1"/>
    <gearXY controller="mode" pages="0,0,1" values="2,3,0.02,0.03|20,30|-" default="7,9,0.07,0.09" positionsInPercent="true"/>
    <gearText controller="mode" pages="0,0,1" values="First|Duplicate|" default="Fallback"/>
  </text>`);
  const show = (page, properties) => gearAppearance(node, new Map([["mode", page]]), node.attrs, undefined, undefined, properties);
  assert.equal(show("0").effective.text, "First");
  assert.deepEqual(show("0").effective.positionRatio, ["0.02", "0.03"]);
  assert.equal(show("1").effective.text, "");
  assert.equal(show("1", { gearText: [{ page: "1", value: "Instance" }] }).effective.text, "Instance");
  assert.equal(show("2").shown, false);
  assert.equal(show("2").effective.text, "Fallback");
  node.children[0].attrs.pages = "2";
  node.children[1].attrs.values = "5,6,0.05,0.06|20,30|-";
  assert.equal(show("2").shown, true);
  assert.equal(show("0").effective.xy, "5,6");
  assert.deepEqual(show("1").effective.positionRatio, ["0.07", "0.09"]);
});

const parent = parseXml(`<component>
  <controller name="parent" pages="0,Home,1,Middle,2,Final">
    <action type="change_page" toPage="1" objectId="child" controller="mode" targetPage="middle"/>
    <action type="change_page" toPage="1" objectId="child" controller="mode" targetPage="middle"/>
    <action type="change_page" toPage="2" objectId="child" controller="mode" targetPage="~2"/>
  </controller>
</component>`);

const child = parseXml(`<component>
  <controller name="mode" pages="home,Home,middle,Middle,final,Final,instance,Instance,local,Local">
    <action type="change_page" toPage="middle" controller="badge" targetPage="seen"/>
    <action type="play_transition" fromPage="middle" toPage="final" transition="confirm"/>
  </controller>
  <controller name="badge" pages="clear,Clear,seen,Seen"/>
</component>`);

const page = value => ({ type: "page", value });
const vars = {};

function selectParent(before, steps) {
  return controllerState(parent, new Map(), "", before?.state, before?.inputs, undefined, vars,
    steps.map(value => ["parent", page(value)]), before?.nested);
}

function selectChild(fromParent, before, inputs = new Map(), replay = true) {
  return controllerState(child, inputs, "", before?.state, before?.inputs, fromParent.nested.get("child"), vars,
    undefined, before?.nested, replay ? fromParent.nestedSteps?.get("child") : undefined);
}

test("nested controller replays ordered parent actions and applies each resolved page once", () => {
  const start = selectParent(undefined, []);
  const after = selectParent(start, ["1", "2"]);
  const result = selectChild(after, selectChild(start));
  assert.deepEqual(result.pageChanges.get("mode"), ["middle", "final"]);
  assert.equal(result.state.get("mode"), "final");
  assert.equal(result.state.get("badge"), "seen");
  assert.deepEqual(result.actions.map(({ transition }) => transition), ["confirm"]);

  const settled = selectParent(after, []);
  assert.equal(settled.nestedSteps.size, 0);
  assert.equal(selectChild(settled).state.get("mode"), "final");
  assert.equal(selectChild(settled, result).pageChanges.size, 0);
});

test("child instance inputs initialize before parent actions and transient draws use the final override", () => {
  const parentFrame = selectParent(undefined, ["1", "2"]);
  const fromInstance = selectChild(parentFrame, undefined, new Map([["mode", "instance"]]));
  assert.deepEqual(fromInstance.pageChanges.get("mode"), ["instance", "middle", "final"]);
  const fromLive = selectChild(parentFrame, undefined, new Map([["mode", page("local")]]));
  assert.deepEqual(fromLive.pageChanges.get("mode"), ["middle", "final", "local"]);

  const transient = selectChild(parentFrame, undefined, new Map([["mode", "instance"]]), false);
  assert.deepEqual(transient.pageChanges.get("mode"), ["final"]);
  assert.equal(transient.state.get("badge"), "clear");
  assert.deepEqual(transient.actions, []);
});

test("a settled parent selector does not override a live child page until another parent action fires", () => {
  const firstAction = selectParent(undefined, ["2"]);
  const initialChild = selectChild(firstAction);
  assert.equal(initialChild.state.get("mode"), "final");

  const settled = selectParent(firstAction, []);
  const quiet = selectParent(settled, ["0"]);
  const nextAction = selectParent(quiet, ["2"]);
  assert.deepEqual(nextAction.nested.get("child"), firstAction.nested.get("child"));

  for (const value of [page("local"), "local"]) {
    const inputs = new Map([["mode", value]]);
    const live = selectChild(settled, initialChild, inputs);
    assert.equal(live.state.get("mode"), "local");
    const steady = selectChild(settled, live, inputs);
    assert.equal(steady.state.get("mode"), "local");
    assert.equal(steady.pageChanges.size, 0);
    assert.equal(selectChild(settled, steady, inputs, false).state.get("mode"), "local");

    const afterQuietParent = selectChild(quiet, steady, inputs);
    assert.equal(afterQuietParent.state.get("mode"), "local");
    const afterAction = selectChild(nextAction, afterQuietParent, inputs);
    assert.deepEqual(afterAction.pageChanges.get("mode"), ["final"]);
    assert.equal(afterAction.state.get("mode"), "final");
    const afterSettling = selectChild(selectParent(nextAction, []), afterAction, inputs);
    assert.equal(afterSettling.state.get("mode"), "final");
    assert.equal(afterSettling.pageChanges.size, 0);
  }
});

test("instance overrides apply valid exported pages in source order before the parent's actions", () => {
  const template = parseXml(`<component>
    <controller name="first" exported="true" pages="0,Home,1,Go">
      <action type="change_page" toPage="1" controller="second" targetPage="2"/>
    </controller>
    <controller name="second" exported="true" pages="0,Home,1,First,2,From action"/>
    <controller name="internal" pages="0,Home,1,Action"/>
  </component>`);
  const data = "second,1,first,1,second,invalid,internal,1,first,";
  const instance = parseXml(`<component controller="${data}" controllers="second,0"/>`);
  const bindings = instanceControllerBindings(instance, template);
  assert.deepEqual(bindings, [["second", "1"], ["first", "1"]]);
  assert.deepEqual(instanceControllerBindings(parseXml('<component controllers="second,1"/>'), template), []);
  assert.deepEqual(instanceControllerBindings(parseXml('<item controller="second,1"/>'), template), []);
  assert.deepEqual(instanceControllerBindings(parseXml('<item controllers="second,1,second,2"/>'), template),
    [["second", "1"], ["second", "2"]]);
  const start = controllerState(template, new Map(bindings), "", undefined, undefined, undefined, {},
    [], undefined, [], true, bindings);
  assert.deepEqual([...start.state], [["first", "1"], ["second", "2"], ["internal", "0"]]);
  assert.deepEqual(start.pageChanges.get("second"), ["1", "2"]);
  const linked = controllerState(template, new Map(bindings), "", undefined, undefined, undefined, {},
    [], undefined, [["internal", "1"], ["second", "0"]], true, bindings);
  assert.deepEqual([...linked.state], [["first", "1"], ["second", "0"], ["internal", "1"]]);
  const steady = controllerState(template, new Map(bindings), "", start.state, start.inputs, undefined, {},
    [], undefined, [], true, bindings);
  assert.equal(steady.state.get("second"), "2", "a redraw does not replay the instance");
  assert.equal(steady.pageChanges.size, 0);
  assert.equal(setInstanceController(data, "second", "0"), "first,1,second,0,internal,1,first,");
  assert.equal(setInstanceController(data, "second", null), "first,1,internal,1,first,");
  assert.equal(setInstanceController("first,1,unknown", "second", "0"), "first,1,second,0,unknown");
});

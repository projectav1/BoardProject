import assert from "node:assert/strict";
import test from "node:test";
import { parseXml } from "../lib/fairy-project.mjs";
import { controllerPositionRelations } from "../widgets/studio/fairy-preview.mjs";

function fixture({ reordered = false, vertical = true } = {}) {
  const target = `<image id="panel" xy="0,0"><gearXY controller="layout" pages="1" values="0,57"/></image>`;
  const follower = `<graph id="badge" xy="704,39"><gearXY controller="layout" pages="1,2" values="699,39|699,39"/>
    <relation target="panel" sidePair="right-right${vertical ? ",middle-middle" : ""}"/></graph>`;
  const caption = `<text id="caption" xy="650,39"><relation target="badge" sidePair="right-right,middle-middle"/></text>`;
  return parseXml(`<component><displayList>${reordered ? follower + target : target + follower}${caption}</displayList></component>`);
}

function replay(root, sequences, { playing = false } = {}) {
  let state = new Map([["layout", "0"]]);
  let history = controllerPositionRelations(root, { state, layoutBefore: state, layoutStart: [], layoutSteps: [["layout", "0"]] }, playing);
  return sequences.map((sequence) => {
    const previous = state;
    const steps = sequence.map((page) => ["layout", page]);
    state = new Map([["layout", sequence.at(-1)]]);
    history = controllerPositionRelations(root, { state, layoutBefore: previous, layoutStart: [...previous], layoutSteps: steps }, playing, history);
    return history;
  });
}

function containerFixture({ movingTarget = false, anchored = false, scaleOnly = false, sidePair = "rightext-right,height-height" } = {}) {
  const move = movingTarget ? '<gearXY controller="layout" pages="1" values="10,0"/>' : "";
  const anchor = anchored ? 'pivot="0.5,0.5" anchor="true"' : "";
  const fullSize = scaleOnly ? "140,120,2,2" : "200,160,1,1";
  return parseXml(`<component size="100,80">
    <displayList>
      <graph id="extent" xy="0,0" size="100,80" ${anchor}>${move}
        <gearSize controller="layout" pages="1,2" values="140,120,1,1|${fullSize}" tween="true" ease="Linear" duration="0.5"/>
      </graph>
      <graph id="marker" xy="30,20">
        <gearXY controller="layout" pages="1,2" values="80,65|140,95"/>
        <relation target="" sidePair="center-center,middle-middle"/>
      </graph>
      <graph id="caption" xy="10,5">
        <relation target="marker" sidePair="left-left,top-top"/>
      </graph>
    </displayList>
    <relation target="extent" sidePair="${sidePair}"/>
  </component>`);
}

test("intermediate pages rebase the receiving GearXY in display order", () => {
  const root = fixture();
  const [direct] = replay(root, [["2"]]);
  const [throughSection, home, revisit] = replay(root, [["1", "2"], ["0"], ["2"]], { playing: true });
  assert.deepEqual(direct.current[1], [699, 39]);
  assert.deepEqual(throughSection.current[1], [704, 39]);
  assert.deepEqual(throughSection.current[2], [650, 39]);
  assert.deepEqual(throughSection.corrections, [["0:0:1", [5, 0]], ["0:0:2", [5, 0]]]);
  assert.deepEqual(home.current[1], [704, 39]);
  assert.deepEqual(revisit.current[1], [704, 39]);
  assert.deepEqual(replay(root, [["2"]])[0].current[1], [699, 39]);
});

test("a relation writes its coordinates only when the target moved on that axis", () => {
  const [horizontalOnly] = replay(fixture({ vertical: false }), [["1"]]);
  const [dependentFirst] = replay(fixture({ reordered: true }), [["1"]]);
  const [, home] = replay(fixture(), [["2"], ["1", "0"]]);
  assert.deepEqual(horizontalOnly.current[1], [699, 39]);
  assert.deepEqual(dependentFirst.current[0], [699, 96]);
  assert.deepEqual(home.current[1], [699, 39]);
  assert.ok(home.pages[1].some(([name]) => name === "0"));
});

test("a subpixel relation below Unity's comparison tolerance updates only the active page", () => {
  const root = parseXml(`<component><displayList>
    <graph id="target"><gearXY controller="layout" pages="1" values="0.00005,0"/></graph>
    <graph id="marker" xy="200,20">
      <gearXY controller="layout" pages="0,1,2" values="200,20|250,20|300,20"/>
      <relation target="target" sidePair="left-left"/>
    </graph>
  </displayList></component>`);
  const [changed] = replay(root, [["1"]]);
  const records = new Map(changed.pages[1]);
  assert.deepEqual(records.get("1"), [Math.fround(200.00005), 20]);
  assert.deepEqual(records.get("0"), [200, 20]);
  assert.deepEqual(records.get("2"), [300, 20]);
});

test("an immediate GearSize resize writes its linked position before the follower applies the page", () => {
  const root = containerFixture();
  const [expanded, full, home] = replay(root, [["1"], ["2"], ["0"]]);
  assert.deepEqual(expanded.current[1], [50, 40]);
  assert.deepEqual(expanded.current[2], [30, 25]);
  assert.deepEqual(expanded.corrections, [["0:0:1", [-50, -45]], ["0:0:2", [-50, -45]]]);
  assert.deepEqual(full.current[1], [80, 60]);
  assert.deepEqual(home.current[1], [30, 20]);
  assert.deepEqual(replay(root, [["2"]])[0].current[1], full.current[1]);

  const [moved] = replay(containerFixture({ movingTarget: true, anchored: true }), [["1"]]);
  assert.deepEqual(moved.current[1], [45, 40]);
  assert.deepEqual(moved.current[2], [25, 25]);
});

test("Container width and height aliases preserve the same GearXY positions and history", () => {
  const steps = [["1"], ["2"], ["0"]];
  const positions = (sidePair) => replay(containerFixture({ sidePair }), steps)
    .map(({ current, pages, corrections }) => ({ current, pages, corrections }));
  assert.deepEqual(positions("width,height"), positions("width-width,height-height"));
  assert.deepEqual(positions("width,height").map(({ current }) => current[1]), [[50, 40], [80, 60], [30, 20]]);
});

test("an interrupted size tween rebases the new page only while the old tween is active", () => {
  function transition(switchAt, root = containerFixture()) {
    let history;
    let state = new Map([["layout", "0"]]);
    const render = (now, next) => {
      const layoutBefore = state;
      const layoutSteps = next === undefined ? [] : [["layout", next]];
      state = new Map([...state, ...layoutSteps]);
      history = controllerPositionRelations(root, { state, layoutBefore, layoutStart: [], layoutSteps }, true, history, now);
      return history.current[1];
    };
    assert.deepEqual(render(0, "0"), [30, 20]);
    assert.deepEqual(render(1, "1"), [80, 65]);
    assert.deepEqual(render(1.25), [90, 75]);
    return [render(switchAt, "2"), render(switchAt + 0.6)];
  }
  assert.deepEqual(transition(1.3), [[100, 85], [130, 105]]);
  assert.deepEqual(transition(1.6), [[160, 115], [190, 135]]);
  assert.deepEqual(transition(1.3, containerFixture({ scaleOnly: true })), [[100, 85], [100, 85]]);
});

test("a collapsed Container retains raw width without overwriting the next GearXY page", () => {
  const root = parseXml(`<component size="100,80"><displayList>
    <graph id="extent" size="200,80">
      <gearSize controller="layout" pages="1,2" values="50,80,1,1|25,80,1,1"/>
    </graph>
    <graph id="marker" xy="10,20">
      <gearXY controller="layout" pages="0,1,2" values="10,20|90,20|150,20"/>
      <relation target="" sidePair="center-center"/>
    </graph>
  </displayList><relation target="extent" sidePair="rightext-right"/></component>`);
  const [collapsed, stillCollapsed, reopened] = replay(root, [["1"], ["2"], ["0"]]);
  assert.deepEqual([collapsed, stillCollapsed, reopened].map((history) => history.current[1][0]), [-40, 100, 150]);
  assert.deepEqual(stillCollapsed.corrections, [["0:0:1", [-.5, 0]]]);
});

test("a size change also reaches a linked position through an intermediate sibling", () => {
  const root = parseXml(`<component size="100,80"><displayList>
    <graph id="extent" size="100,80">
      <gearSize controller="layout" pages="1" values="140,80,1,1"/>
    </graph>
    <graph id="bridge" xy="30,20"><relation target="" sidePair="center-center"/></graph>
    <graph id="marker" xy="10,20">
      <gearXY controller="layout" pages="1" values="70,20"/>
      <relation target="bridge" sidePair="left-left"/>
    </graph>
  </displayList><relation target="extent" sidePair="width-width"/></component>`);
  const [expanded] = replay(root, [["1"]]);
  assert.deepEqual(expanded.current[2], [30, 20]);
  assert.deepEqual(expanded.corrections, [["0:0:2", [-60, 0]]]);
});

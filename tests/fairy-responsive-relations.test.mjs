import assert from "node:assert/strict";
import test from "node:test";
import { applyXmlOperations, parseXml } from "../lib/fairy-project.mjs";
import { arrangementEdits, groupResizeFromHandle } from "../widgets/studio/fairy-positions.mjs";
import { controllerResponsiveRelations, previewObservation, renderPreview } from "../widgets/studio/fairy-preview.mjs";

function scene(xml, source, home = "0") {
  const node = parseXml(xml);
  const { attrs: raw } = node;
  const [width, height] = raw.size.split(",").map(Number);
  const entries = [{ node, raw, source: [0, 0, width, height] }];
  let last, active = home, size = source;
  return (action) => {
    const before = active;
    if (Array.isArray(action)) size = action;
    else if (action !== undefined) active = action;
    const context = {
      state: new Map([["layout", active]]), layoutBefore: new Map([["layout", before]]), layoutStart: [],
      layoutSteps: !last || before !== active ? [["layout", active]] : [], initialLayoutSteps: last ? 0 : 1,
    };
    last = controllerResponsiveRelations(entries, source, size, context, true, last);
    return last;
  };
}

const input = `<component xy="50,138" size="441,55">
  <gearXY controller="layout" pages="0,1" values="50,138|50,167"/>
  <gearSize controller="layout" pages="1" values="455,57,1,1" default="441,55,1,1"/>
  <relation target="" sidePair="width-width%,center-center%"/>
</component>`;
const icon = `<loader xy="5,9" pivot="0.5,0.5" size="76,75">
  <gearSize controller="layout" pages="0,2" values="76,75,1,1|54,50,1,1"/>
  <relation target="" sidePair="width-width%,height-height%,center-center%,middle-middle%"/>
</loader>`;

test("responsive Relation snapshots retain their own replay history after a later frame or branch", () => {
  const node = parseXml(input);
  const source = [1920, 1080];
  const entries = [{ node, raw: node.attrs, source: [50, 138, 441, 55] }];
  const step = (previous, before, page, width, time) => controllerResponsiveRelations(entries, source, [width, 1080], {
    state: new Map([["layout", page]]), layoutBefore: new Map([["layout", before]]), layoutStart: [],
    layoutSteps: !previous || before !== page ? [["layout", page]] : [], initialLayoutSteps: previous ? 0 : 1,
  }, true, previous, undefined, time);
  const first = step(undefined, "0", "0", 1920, 0);
  const original = JSON.parse(JSON.stringify(first));
  const next = step(first, "0", "1", 2048, 100);
  const nextLog = next.events;
  const branch = step(first, "0", "0", 2132, 200);
  const tip = step(next, "1", "0", 2200, 300);

  assert.deepEqual(first.events, original.events);
  assert.deepEqual(next.events, nextLog);
  assert.equal(branch.events.length, original.events.length + 1);
  assert.equal(tip.events.length, nextLog.length + 2);
  delete original.signature;
  const reopened = step(original, "0", "0", 2132, 200);
  assert.deepEqual(reopened.boxes, branch.boxes);
  assert.deepEqual(reopened.records, branch.records);
  assert.deepEqual(reopened.events, branch.events);
});

function geometry(rendered, expected) {
  const box = rendered.boxes[0][1];
  assert.ok(box.every((value, axis) => Math.abs(value - expected[axis]) < .001),
    `expected ${expected.join(", ")}; received ${box.join(", ")}`);
}

function groupScene(xml, playing = true) {
  const root = parseXml(`<component size="300,200"><displayList>${xml}</displayList></component>`);
  const entries = root.children[0].children.map((node) => ({ node, raw: node.attrs,
    source: [0, 0, ...(node.attrs.size ?? "0,0").split(",").map(Number)] }));
  let previous;
  let page = "0";
  return (size = [300, 200], selected = page) => {
    const state = new Map([["mode", selected]]);
    previous = controllerResponsiveRelations(entries, [300, 200], size, {
      state, layoutBefore: new Map([["mode", page]]), layoutStart: [],
      layoutSteps: !previous || page !== selected ? [...state] : [], initialLayoutSteps: previous ? 0 : 1,
    }, playing, previous);
    page = selected;
    const boxes = new Map(previous.boxes);
    return Object.fromEntries(entries.map(({ node, raw }) => [raw.id, boxes.get(node.key)]));
  };
}

test("a Relation moves a layoutless group, its members and their external followers", () => {
  const render = groupScene(`
    <group id="group" advanced="true" xy="150,15" size="40,20"><relation sidePair="right-right"/></group>
    <graph id="a" group="group" xy="150,15" size="20,10"/>
    <graph id="b" group="group" xy="170,15" size="20,10"><relation target="a" sidePair="left-left"/></graph>
    <graph id="outside" xy="155,10" size="8,12"><relation target="a" sidePair="left-left"/></graph>`);
  render();
  const moved = render([340, 200]);
  assert.deepEqual(moved, { group: [190, 15, 40, 20], a: [190, 15, 20, 10], b: [210, 15, 20, 10], outside: [195, 10, 8, 12] });
  assert.deepEqual(render([300, 200]).outside, [155, 10, 8, 12]);
});

test("an automatic group lays out visible members even when the group itself is hidden", () => {
  const render = groupScene(`
    <graph id="a" group="group" xy="28,35" size="45,20"/>
    <group id="group" xy="10,30" size="135,85" advanced="true" layout="hz" colGap="7" excludeInvisibles="true" visible="false"/>
    <graph id="b" group="group" xy="89,75" size="30,30"><gearDisplay controller="mode" pages="0"/></graph>
    <graph id="zero" group="group" xy="170,85" size="0,0"/>
    <graph id="c" group="group" xy="150,101" size="20,10"/>`);
  assert.deepEqual(render(), { a: [10, 35, 45, 20], group: [10, 35, 109, 76], b: [62, 75, 30, 30], zero: [99, 85, 0, 0], c: [99, 101, 20, 10] });
  const hidden = render(undefined, "1");
  assert.deepEqual(hidden.group, [10, 35, 72, 76]);
  assert.deepEqual(hidden.b, [62, 75, 30, 30]);
  assert.equal(hidden.c[0], 62);
  assert.equal(render(undefined, "0").c[0], 99);
});

test("a fixed group uses the editor and published Unity main slot limits, with anchored members", () => {
  const xml = `
    <graph id="a" group="group" xy="28,35" size="45,20" restrictSize="0,0,15,50"/>
    <group id="group" xy="10,30" size="135,85" advanced="true" layout="vt" lineGap="5" excludeInvisibles="true" autoSizeDisabled="true" mainGridIndex="1"/>
    <graph id="b" group="group" xy="89,75" size="30,30" restrictSize="0,0,12,75" pivot="0.5,0.25" anchor="true"/>
    <graph id="hidden" group="group" xy="170,85" size="0,0" visible="false"/>
    <graph id="c" group="group" xy="150,101" size="20,10"/>`;
  const play = groupScene(xml)();
  const edit = groupScene(xml, false)();
  assert.deepEqual(play, { a: [28, 30, 45, 19], group: [10, 30, 135, 85], b: [74, 54, 30, 47], hidden: [170, 85, 0, 0], c: [150, 106, 20, 9] });
  assert.deepEqual(edit, { a: [28, 30, 45, 20], group: [10, 30, 135, 85], b: [74, 55, 30, 45], hidden: [170, 85, 0, 0], c: [150, 105, 20, 10] });
});

test("a Container measures an automatic group's members inside and outside its template", async () => {
  const card = { path: "assets/Test/GroupCard.xml", root: parseXml(`<component size="160,100">
    <controller name="mode" exported="true" pages="0,Short,1,Long"/>
    <displayList>
      <graph id="a" group="group" xy="10,5" size="40,20"/>
      <group id="group" xy="10,5" size="40,20" advanced="true" layout="hz" colGap="5" excludeInvisibles="true"/>
      <graph id="b" group="group" xy="55,5" size="60,20"><gearDisplay controller="mode" pages="1"/></graph>
    </displayList>
    <relation target="group" sidePair="width-width"/>
  </component>`) };
  const parent = { path: "assets/Test/Host.xml", root: parseXml(`<component size="300,160">
    <displayList><component id="card" src="card" controller="mode,1"/></displayList>
  </component>`) };
  const ownerDocument = {
    createElement: () => ({ getContext: () => null }),
    createElementNS: () => ({ append() {}, setAttribute() {} }),
  };
  const catalog = { resources: [{ path: card.path, packageName: "Test", packageId: "test", id: "card", kind: "component" }] };
  const measure = (component, options) => renderPreview({
    mount: { ownerDocument }, measureFrom: {}, catalog, loadComponent: () => card, component, options,
  });
  const opened = await measure(card, { pages: { mode: "1" } });
  assert.deepEqual(opened.containerSize, [225, 100]);
  const nested = await measure(parent, {});
  assert.deepEqual(nested.elements[0].bounds, { x: 0, y: 0, width: 225, height: 100 });
});

test("explicit Container sizing uses Home and ordered, exported instance bindings", async () => {
  const card = { path: "assets/Test/Card.xml", root: parseXml(`<component size="100,80">
    <controller name="layout" exported="true" homePageType="specific" homePage="1" selected="0" pages="0,Edit,1,Home,2,Wide">
      <action type="change_page" toPage="2" controller="width" targetPage="2"/>
    </controller>
    <controller name="width" exported="true" homePageType="specific" homePage="1" selected="0" pages="0,Edit,1,Home,2,Wide,3,Medium"/>
    <controller name="internal" pages="0,Base,1,Large"/>
    <displayList>
      <graph id="driver" type="rect" size="40,20">
        <gearSize controller="width" pages="0,1,2,3" values="40,20,1,1|60,20,1,1|90,20,1,1|75,20,1,1"/>
      </graph>
      <graph id="private" type="rect" size="40,20">
        <gearSize controller="internal" pages="0,1" values="40,20,1,1|40,50,1,1"/>
      </graph>
    </displayList>
    <relation target="driver" sidePair="width-width%,left-left"/>
    <relation target="private" sidePair="height-height"/>
  </component>`) };
  const host = { path: "assets/Test/Host.xml", root: parseXml(`<component size="300,200"><displayList>
    <component id="home" src="card" size="140,80"/>
    <component id="alias" src="card" size="140,80" controllers="width,2"/>
    <component id="private" src="card" size="140,100" controller="internal,1"/>
    <component id="first" src="card" size="140,80" controller="width,3,layout,2"/>
    <component id="last" src="card" size="140,80" controller="layout,2,width,3"/>
    <component id="sizeBeforeLimit" src="card" size="140,80" restrictSize="0,130,0,0"/>
    <component id="limitedFirst" src="card" size="140,80" controller="width,3,layout,2" restrictSize="0,150,0,0"/>
    <component id="limitedLast" src="card" size="140,80" controller="layout,2,width,3" restrictSize="130,0,0,0"/>
  </displayList></component>`) };
  const ownerDocument = {
    createElement: () => ({ getContext: () => null }),
    createElementNS: () => ({ append() {}, setAttribute() {} }),
  };
  const catalog = { engine: "Unity", resources: [{ path: card.path, packageName: "Test", packageId: "test", id: "card", kind: "component" }] };
  for (const options of [{}, { onInteraction() {} }]) {
    const result = await renderPreview({ mount: { ownerDocument }, measureFrom: {}, catalog, loadComponent: () => card, component: host, options });
    assert.deepEqual(result.elements.map(({ id, bounds: { width, height } }) => [id, width, height]), [
      ["home", 140, 80], ["alias", 140, 80], ["private", 140, 100], ["first", 162, 80], ["last", 125, 80],
      ["sizeBeforeLimit", 140, 80], ["limitedFirst", 150, 80], ["limitedLast", 130, 80],
    ]);
  }
});

test("a Container replays proportional trailing-edge Relations in construction and Controller order", async () => {
  const card = { path: "assets/Test/EdgeCard.xml", root: parseXml(`<component size="200,120">
    <controller name="mode" exported="true" pages="0,Base,1,Home,2,Wide" homePageType="specific" homePage="1"/>
    <displayList>
      <graph id="driver" xy="20,15" size="40,30" pivot="0.25,0.5" anchor="true">
        <gearSize controller="mode" pages="0,1,2" values="40,30,1,1|80,60,1,1|120,90,1,1"/>
      </graph>
      <graph id="corner" xy="200,120" size="10,10">
        <relation target="" sidePair="right-right,bottom-bottom"/>
      </graph>
    </displayList>
    <relation target="driver" sidePair="rightext-right%,bottomext-bottom%"/>
  </component>`) };
  const nodes = card.root.children.find(({ tag }) => tag === "displayList").children;
  const entries = nodes.map((node) => ({ node, raw: node.attrs, source: [0, 0, ...node.attrs.size.split(",").map(Number)] }));
  const step = (page, before, previous, size = [200, 120]) => controllerResponsiveRelations(entries, [200, 120], size, {
    state: new Map([["mode", page]]), layoutBefore: new Map([["mode", before]]), layoutStart: [],
    layoutSteps: !previous || page !== before ? [["mode", page]] : [],
    initialLayoutSteps: previous ? 0 : 1, descriptions: [{ name: "mode", home: "1" }],
  }, true, previous, card.root);
  const home = step("1", "1"), wide = step("2", "1", home), base = step("0", "2", wide);
  // Unity RelationItem uses source size and init size during construction, then scales the live edge.
  assert.deepEqual([home, wide, base].map((frame) => frame?.containerSize), [[380, 225], [560, 330], [200, 120]]);
  assert.deepEqual(wide.boxes.find(([key]) => key === nodes[1].key)[1], [560, 330, 10, 10]);
  const resized = step("2", "2", wide, [260, 150]);
  assert.deepEqual(resized.containerSize, [620, 360]);
  assert.deepEqual(step("0", "2", resized, [260, 150]).containerSize, [220, 130]);

  const host = { path: "assets/Test/EdgeHost.xml", root: parseXml(`<component size="720,400"><displayList>
    <component id="home" src="edge"/>
    <component id="implicit" src="edge" controller="mode,2"/>
    <component id="wide" src="edge" size="300,180" controller="mode,2"/>
  </displayList></component>`) };
  const ownerDocument = {
    createElement: () => ({ getContext: () => null }),
    createElementNS: () => ({ append() {}, setAttribute() {} }),
  };
  const catalog = { engine: "Unity", resources: [{ path: card.path, packageName: "Test", id: "edge", kind: "component" }] };
  for (const options of [{}, { onInteraction() {} }]) {
    const result = await renderPreview({ mount: { ownerDocument }, measureFrom: {}, catalog, loadComponent: () => card, component: host, options });
    assert.deepEqual(result.elements.map(({ id, bounds: { width, height } }) => [id, width, height]), [
      ["home", 380, 225], ["implicit", 335, 195], ["wide", 335, 195],
    ]);
  }
});

test("absolute trailing-edge relations use the authored Container size through initial Controller bindings", async () => {
  const card = { path: "assets/Test/EdgeCard.xml", root: parseXml(`<component size="200,120">
    <controller name="mode" exported="true" pages="0,Base,1,Home,2,Wide" homePageType="specific" homePage="1"/>
    <displayList>
      <graph id="driver" xy="20,15" size="40,30" pivot="0.25,0.5">
        <gearSize controller="mode" pages="0,1,2" values="40,30,1,1|80,60,1,1|120,90,1,1"/>
      </graph>
      <graph id="corner" xy="200,120" size="10,10"><relation target="" sidePair="right-right,bottom-bottom"/></graph>
    </displayList>
    <relation target="driver" sidePair="width-width,height-height,rightext-right,bottomext-bottom"/>
  </component>`) };
  const [driver, corner] = card.root.children.find(({ tag }) => tag === "displayList").children;
  const entries = [driver, corner].map((node) => ({ node, raw: node.attrs, source: [0, 0, ...node.attrs.size.split(",").map(Number)] }));
  let previous;
  let before = "1";
  for (const [page, extent] of [["1", [240, 150]], ["2", [310, 195]], ["0", [170, 105]]]) {
    const layoutSteps = [["mode", page]];
    previous = controllerResponsiveRelations(entries, [200, 120], [200, 120], {
      state: new Map(layoutSteps), layoutBefore: new Map([["mode", before]]), layoutStart: [],
      layoutSteps, initialLayoutSteps: previous ? 0 : 1, descriptions: [{ name: "mode", home: "1" }],
    }, true, previous, card.root);
    assert.deepEqual(previous.containerSize, extent);
    assert.deepEqual(previous.boxes.find(([key]) => key === corner.key)[1], [...extent, 10, 10]);
    before = page;
  }

  const component = { path: "assets/Test/Host.xml", root: parseXml(`<component size="720,400"><displayList>
    <component id="home" src="edge"/>
    <component id="implicit" src="edge" controller="mode,2"/>
    <component id="explicit" src="edge" size="300,180" controller="mode,2"/>
  </displayList></component>`) };
  const ownerDocument = { createElement: () => ({ getContext: () => null }), createElementNS: () => ({ append() {}, setAttribute() {} }) };
  const catalog = { engine: "Unity", resources: [{ path: card.path, packageName: "Test", packageId: "test", id: "edge", kind: "component" }] };
  for (const options of [{}, { onInteraction() {} }]) {
    const result = await renderPreview({ mount: { ownerDocument }, measureFrom: {}, catalog, loadComponent: () => card, component, options });
    assert.deepEqual(result.elements.map(({ bounds: { width, height } }) => [width, height]), [[240, 150], [280, 180], [280, 180]]);
  }
});

test("Play flattens ordinary groups into their published parent without changing the source", async () => {
  const component = { path: "assets/Test/NestedNormalGroup.xml", root: parseXml(`<component size="300,200">
    <displayList>
      <group id="normal" group="advanced" visible="false" size="40,20" xy="70,5"/>
      <group id="nested" group="normal" size="40,20" xy="70,5"/>
      <graph id="a" group="nested" xy="70,5" size="40,20"/>
      <group id="advanced" xy="10,5" size="40,20" advanced="true" layout="hz" colGap="5" excludeInvisibles="true"/>
      <graph id="b" group="advanced" xy="100,5" size="30,20"/>
      <group id="independent" visible="false" size="20,20" xy="130,5"/>
      <graph id="outside" group="independent" xy="130,5" size="20,20"/>
    </displayList>
  </component>`) };
  const ownerDocument = {
    createElement: () => ({ getContext: () => null }),
    createElementNS: () => ({ append() {}, setAttribute() {} }),
  };
  const measure = (options) => renderPreview({ mount: { ownerDocument }, measureFrom: {}, component, options });
  const play = Object.fromEntries((await measure({ onInteraction() {} })).elements.map(({ id, bounds, visible }) => [id, [bounds.x, bounds.width, visible]]));
  assert.deepEqual(play, { a: [10, 40, true], advanced: [10, 75, true], b: [55, 30, true], outside: [130, 20, true] });
  const edit = (await measure({})).elements;
  assert.equal(edit.find(({ id }) => id === "a").visible, false);
  assert.equal(edit.find(({ id }) => id === "outside").visible, false);
  assert.equal(component.root.children[0].children.find(({ attrs }) => attrs.id === "a").attrs.group, "nested");
});

test("Safe Area keeps float positions and settled dimension snapshots for parent-relative items", () => {
  const node = parseXml('<graph id="field"><relation target="" sidePair="width-width,top-top"/></graph>');
  const box = [13.6, 0, 7.2, 2.8];
  const entries = [{ node, raw: node.attrs, box }];
  const size = [100, 100];
  const moved = [25.25, -0];
  const state = new Map();
  const project = ({ rawSize, actualSize }) => controllerResponsiveRelations(entries, size, size, {
    state, layoutBefore: state, layoutStart: [], layoutSteps: [],
    resolvedProjection: {
      records: new Map([[node.key, { rawSize, actualSize }]]),
      place: (move) => move(entries[0], moved),
    },
  }, true);
  const dimensions = box.slice(2).map(Math.fround);
  const boxes = [[node.key, [25.25, 0, ...dimensions]]];
  assert.deepEqual(project({ rawSize: dimensions, actualSize: dimensions }), { boxes, needsSnapshot: false });
  assert.deepEqual(project({ rawSize: [0, dimensions[1]], actualSize: dimensions }), { boxes, needsSnapshot: true });
});

test("Play relays Safe Area motion through extension and dependent size relations", async () => {
  const fixed = `customData='{"safeArea":0,"applyToChildren":false}'`;
  const component = { path: "assets/Test/SafeAreaRelations.xml", root: parseXml(`<component size="100,100"><displayList>
    <graph id="target" xy="50,20" size="10,12"/>
    <graph id="right" xy="10,50" size="40,10" ${fixed}><relation target="target" sidePair="rightext-left"/></graph>
    <graph id="width" xy="10,65" size="42,10" ${fixed}><relation target="right" sidePair="width-width,left-left"/></graph>
    <graph id="top" xy="20,30" size="25,30" ${fixed}><relation target="target" sidePair="topext-top"/></graph>
    <graph id="height" xy="5,32" size="12,28" ${fixed}><relation target="top" sidePair="height-height,top-top"/></graph>
    <graph id="clampFrom" xy="100,0" size="10,10"/>
    <graph id="clampBack" xy="-25,0" size="10,10"/>
    <graph id="clamped" xy="0,0" size="50,12" restrictSize="40,0,0,0" ${fixed}>
      <relation target="clampFrom" sidePair="rightext-left"/><relation target="clampBack" sidePair="rightext-left"/>
    </graph>
    <graph id="clampCopy" xy="0,18" size="55,10" ${fixed}><relation target="clamped" sidePair="width-width"/></graph>
    <graph id="growFrom" xy="-75,0" size="10,10"/>
    <graph id="grow" xy="45,70" size="0,10" ${fixed}><relation target="growFrom" sidePair="rightext-left"/></graph>
    <graph id="growCopy" xy="80,82" size="10,10" ${fixed}><relation target="grow" sidePair="left-left%"/></graph>
  </displayList></component>`) };
  const ownerDocument = {
    createElement: () => ({ getContext: () => null }),
    createElementNS: () => ({ append() {}, setAttribute() {} }),
  };
  const measure = async (options) => {
    const { elements } = await renderPreview({ mount: { ownerDocument }, component, measureFrom: {}, options });
    return Object.fromEntries(elements.map(({ id, bounds: { x, y, width, height } }) => [id, [x, y, width, height]]));
  };
  const plain = await measure({ onInteraction() {} });
  const safeArea = [0, 10, 80, 75];
  const edit = await measure({ safeArea });
  const movedTargets = { target: [40, 25, 10, 12], clampFrom: [80, 10, 10, 10], clampBack: [-20, 10, 10, 10], growFrom: [-60, 10, 10, 10] };
  assert.deepEqual(edit, { ...plain, ...movedTargets });
  const play = await measure({ safeArea, onInteraction() {} });
  assert.deepEqual(play, {
    ...movedTargets, right: [10, 50, 30, 10], width: [10, 65, 32, 10],
    top: [20, 35, 25, 25], height: [5, 37, 12, 23],
    clamped: [0, 0, 40, 12], clampCopy: [0, 18, 45, 10],
    grow: [45, 70, 15, 10], growCopy: [45, 82, 10, 10],
  });
});

test("Edit snaps each Safe Area display position once and keeps fractional layout coordinates", async () => {
  const fixed = `customData='{"safeArea":0}'`;
  const xml = (untouched) => `<component size="100,100"><displayList>
    <graph id="scaled" xy="41,19" size="14,10" pivot="0.5,0.5"/>
    <graph id="follower" xy="70,23" size="8,8" ${fixed}><relation target="scaled" sidePair="left-left,top-top"/></graph>
    <graph id="member" group="group" xy="31,61" size="8,8" ${fixed}/>
    <group id="group" xy="30,60" size="10,10"/>
    <graph id="untouched" xy="${untouched}" size="5,5" ${fixed}/>
  </displayList></component>`;
  const ownerDocument = {
    createElement: () => ({ getContext: () => null }),
    createElementNS: () => ({ append() {}, setAttribute() {} }),
  };
  const measure = (safeArea, untouched = "9.8,8.8") => renderPreview({ mount: { ownerDocument }, measureFrom: {},
    component: { path: "assets/Test/SafeAreaFraction.xml", root: parseXml(xml(untouched)) }, onSelect() {}, options: { safeArea } });
  const base = await measure(false);
  const adjusted = await measure([7, 11, 79, 67]);
  const expected = {
    scaled: [[37.08, 22.08], [39, 24]], follower: [[66.08, 26.08], [66, 26]],
    member: [[31.7, 52.2], [32, 52]], untouched: [[9.8, 8.8], [9, 8]],
  };
  for (const item of adjusted.elements) {
    if (!expected[item.id]) continue;
    const [[layoutX, layoutY], [x, y]] = expected[item.id];
    assert.ok(Math.abs(item.bounds.x - layoutX) < .00001);
    assert.ok(Math.abs(item.bounds.y - layoutY) < .00001);
    assert.ok(Math.abs(item.visualBounds.x - x) < .00001, `${item.id}: x = ${item.visualBounds.x}`);
    assert.ok(Math.abs(item.visualBounds.y - y) < .00001, `${item.id}: y = ${item.visualBounds.y}`);
    assert.ok(Math.abs(item.editTransform.matrix[4] - x) < .00001);
    assert.ok(Math.abs(item.editTransform.matrix[5] - y) < .00001);
    assert.deepEqual(item.layoutBounds, base.elements.find(({ id }) => id === item.id).layoutBounds);
  }
  const sharedOrigin = await measure([7, 11, 79, 67], "9,8");
  const relatedGeometry = ({ elements }) => elements.filter(({ id }) => id !== "untouched")
    .map(({ bounds, visualBounds, layoutBounds, editTransform }) => [bounds, visualBounds, layoutBounds, editTransform.matrix]);
  assert.deepEqual(relatedGeometry(sharedOrigin), relatedGeometry(adjusted));
  assert.deepEqual((await measure(false)).elements.map(({ visualBounds }) => visualBounds), base.elements.map(({ visualBounds }) => visualBounds));
});

test("an Edit Safe Area group moves Relations of displayed members only", async () => {
  const fixed = `customData='{"safeArea":0}'`;
  const component = { path: "assets/Test/SafeAreaGroup.xml", root: parseXml(`<component size="100,100">
    <controller name="mode" pages="0,Default,1,Extra"/>
    <displayList>
      <group id="group" xy="40,50" size="40,20" advanced="true"/>
      <graph id="present" group="group" xy="40,50" size="10,10" ${fixed}/>
      <graph id="optional" group="group" xy="60,50" size="10,10" ${fixed}>
        <gearDisplay controller="mode" pages="1"/>
      </graph>
      <graph id="firstLabel" xy="20,60" size="10,10" ${fixed}><relation target="present" sidePair="left-left,top-top"/></graph>
      <graph id="secondLabel" xy="70,60" size="10,10" ${fixed}><relation target="optional" sidePair="left-left,top-top"/></graph>
    </displayList>
  </component>`) };
  const ownerDocument = {
    createElement: () => ({ getContext: () => null }),
    createElementNS: () => ({ append() {}, setAttribute() {} }),
  };
  const measure = async (mode, runtime) => {
    const { elements } = await renderPreview({ mount: { ownerDocument }, component, measureFrom: {}, onSelect() {},
      options: { pages: { mode }, safeArea: [20, 20, 80, 80], ...runtime } });
    return elements.filter(({ id }) => id.endsWith("Label"))
      .map(({ bounds: { x, y } }) => [x, y]);
  };
  assert.deepEqual(await measure("0"), [[32, 70], [70, 60]]);
  assert.deepEqual(await measure("1"), [[32, 70], [82, 70]]);
  assert.deepEqual(await measure("0", { onInteraction() {} }), [[32, 70], [82, 70]]);
});

test("layout approval shares measured Edit geometry and rejection preserves artwork and controller history", async () => {
  function element() {
    const attributes = new Map();
    return {
      children: [], style: {},
      get firstElementChild() { return this.children[0]; },
      get childElementCount() { return this.children.length; },
      setAttribute(name, value) { attributes.set(name, String(value)); },
      getAttribute(name) { return attributes.get(name) ?? null; },
      hasAttribute(name) { return attributes.has(name); },
      removeAttribute(name) { attributes.delete(name); },
      append(...nodes) { this.children.push(...nodes); },
      prepend(...nodes) { this.children.unshift(...nodes); },
      replaceChildren(...nodes) { this.children = nodes; },
      contains(node) { return this === node || this.children.some((child) => child.contains(node)); },
      querySelectorAll() { return []; },
      addEventListener() {},
    };
  }
  const ownerDocument = { createElement: () => ({ getContext: () => null }), createElementNS: element };
  const mount = Object.assign(element(), { ownerDocument, isConnected: true });
  const component = { path: "assets/Test/LayoutApproval.xml", root: parseXml(`<component size="1920,1080">
    <controller name="mode" pages="0,Small,1,Large"/>
    <displayList>
      <graph id="target" xy="43,20" size="74,84" pivot=".5,.5" scale="1.1,.9" rotation="30" anchor="true">
        <gearSize controller="mode" pages="0,1" values="74,84,1.1,.9|110,100,1.1,.9"/>
      </graph>
      <graph id="follower" xy="160,40" size="20,15"><relation target="target" sidePair="left-right"/></graph>
    </displayList>
  </component>`) };
  const options = { safeArea: [87, 25, 1646, 1030], controllerView: {} };
  const render = (extra) => renderPreview({ mount, component, onSelect() {}, options: { ...options, ...extra } });
  const measured = await renderPreview({ mount: { ownerDocument }, measureFrom: mount, component,
    onSelect() {}, options });
  let approved;
  const first = await render({ approveLayout(metadata) {
    approved = metadata;
    assert.equal(mount.firstElementChild, undefined);
    assert.deepEqual(metadata.elements.map(({ bounds, layoutBounds, editTransform }) => ({ bounds, layoutBounds, editTransform })),
      measured.elements.map(({ bounds, layoutBounds, editTransform }) => ({ bounds, layoutBounds, editTransform })));
    return true;
  } });
  assert.equal(first, approved);
  assert.equal(first.committed, true);
  const artwork = mount.firstElementChild;
  assert.ok(artwork.childElementCount > 0);
  const observation = previewObservation(mount);
  let rejected;
  const discarded = await render({ pages: { mode: "1" }, approveLayout(metadata) {
    rejected = metadata;
    assert.notDeepEqual(metadata.elements[0].bounds, first.elements[0].bounds);
    assert.equal(mount.firstElementChild, artwork);
    return false;
  }, prepareArtwork() { assert.fail("rejected layout reached artwork commit"); } });
  assert.equal(discarded, rejected);
  assert.notEqual(discarded.committed, true);
  assert.equal(mount.firstElementChild, artwork);
  assert.deepEqual(previewObservation(mount), observation);
  const replay = await render({ approveLayout: () => true });
  assert.equal(replay.committed, true);
  assert.deepEqual(replay.elements.map(({ bounds }) => bounds), first.elements.map(({ bounds }) => bounds));
  assert.deepEqual(previewObservation(mount), observation);
});

test("Edit projects Safe Area from the Editor's displayed position for pivoted layers", async () => {
  const component = { path: "assets/Test/SafeAreaPivot.xml", root: parseXml(`<component size="1920,1080"><displayList>
    <graph id="pivoted" xy="43,20" size="74,84" pivot=".5,.5" scale="1.1,.9"/>
    <graph id="rotated" xy="43,20" size="74,84" pivot=".5,.5" scale="1.1,.9" rotation="30" anchor="true"/>
    <graph id="xonly" xy="210,78" size="74,84" pivot=".5,.5" scale="1.1,.9" customData='{"safeArea":2}'/>
    <graph id="yonly" xy="350,78" size="74,84" pivot=".5,.5" scale="1.1,.9" customData='{"safeArea":3}'/>
  </displayList></component>`) };
  const ownerDocument = {
    createElement: () => ({ getContext: () => null }),
    createElementNS: () => ({ append() {}, setAttribute() {} }),
  };
  const { elements } = await renderPreview({ mount: { ownerDocument }, measureFrom: {}, component,
    onSelect() {}, options: { safeArea: [87, 25, 1646, 1030] } });
  const native = [[124, 44], [113.02117157, -10.55957031], [267, 84], [355, 99]];
  for (const [index, { id, editTransform }] of elements.entries()) {
    assert.ok(editTransform.matrix.slice(4).every((value, axis) => Math.abs(value - native[index][axis]) < .0001), id);
  }
});

async function groupEdit(xml, extent, { locked = new Set(), size, additional = [], offset = [], template } = {}) {
  const ownerDocument = {
    createElement: () => ({ getContext: () => null }),
    createElementNS: () => ({ append() {}, setAttribute() {} }),
  };
  const catalog = template && { resources: [{ path: template.path, packageName: "Test", packageId: "test", id: "tile", kind: "component" }] };
  const measure = (root) => renderPreview({ mount: { ownerDocument }, measureFrom: {}, onSelect() {}, catalog,
    loadComponent: () => template, component: { path: "assets/Test/GroupEdit.xml", root }, options: { size } });
  const root = parseXml(xml);
  const before = await measure(root);
  const group = before.elements.find(({ id }) => id === "group");
  assert.equal(group.editTransform.fixedSize, false);
  const targets = [...extent.map((value, axis) => ({ key: group.key, axis, size: value })),
    ...offset.map((delta, axis) => ({ key: group.key, axis, delta })),
    ...additional.flatMap(([id, size]) => size.map((value, axis) => ({ key: before.elements.find((item) => item.id === id).key, axis, size: value })))];
  const edits = arrangementEdits(root, targets, before.elements, before.controllers, before.sourceSize, before.containerSize,
    ({ attrs }) => locked.has(attrs.id));
  const saved = applyXmlOperations(xml, edits.map((edit) => ({ type: "set", ...edit })));
  const reopened = await measure(parseXml(saved));
  const bounds = Object.fromEntries(reopened.elements.map(({ id, bounds: { x, y, width, height } }) => [id, [x, y, width, height]]));
  return { bounds, saved };
}

test("Edit resizes layoutless groups additively and saves nested sizes without moving locked members", async () => {
  for (const advanced of ["", 'advanced="true"']) {
    const { bounds } = await groupEdit(`<component size="300,200"><displayList>
      <group id="group" xy="10,10" size="110,65" ${advanced}/>
      <graph id="a" group="group" xy="22,18" size="30,20" restrictSize="30,90,20,25"/>
      <graph id="sibling" group="group" xy="63,30" size="17,11"><relation target="a" sidePair="left-right"/></graph>
      <group id="nested" group="group" xy="75,40" size="40,20"/>
      <graph id="nestedItem" group="nested" xy="78,40" size="12,8"/>
      <graph id="locked" group="nested" xy="95,51" size="5,5"/>
      <graph id="outside" xy="130,40" size="20,12"><relation target="a" sidePair="left-right"/></graph>
    </displayList></component>`, [135, 73], { locked: new Set(["locked"]) });
    assert.deepEqual(bounds, { group: [10, 10, 135, 73], a: [22, 18, 55, 25], sibling: [63, 30, 42, 19],
      nested: [75, 40, 65, 28], nestedItem: [78, 40, 37, 16], locked: [95, 51, 5, 5], outside: [155, 40, 20, 12] });
  }
});

test("resized advanced layouts preserve their gaps, axes and member sizes when reopened", async () => {
  for (const fixed of [false, true]) {
    const height = fixed ? 65 : 60;
    const { bounds, saved } = await groupEdit(`<component size="300,200"><displayList>
      <group id="group" xy="10,20" size="120,50" advanced="true" layout="hz" colGap="10" ${fixed ? 'autoSizeDisabled="true"' : ""}/>
      <graph id="a" group="group" xy="10,20" size="40,10"/>
      <graph id="b" group="group" xy="60,40" size="70,20"/>
    </displayList></component>`, [175, height]);
    assert.deepEqual(bounds, { group: [10, 20, 175, height], a: [10, 20, 60, fixed ? 25 : 30], b: [80, 40, 105, fixed ? 35 : 40] });
    assert.match(saved, new RegExp(`id="b" group="group" xy="80,40" size="105,${fixed ? 35 : 40}"`));
  }
});

test("group resize converts a device's proportional Container width back into source units", async () => {
  const { bounds, saved } = await groupEdit(`<component size="200,100"><displayList>
    <group id="group" xy="10,10" size="100,40" advanced="true"><relation sidePair="width-width%"/></group>
    <graph id="member" group="group" xy="10,10" size="40,20"/>
  </displayList></component>`, [260, 40], { size: [400, 100] });
  assert.deepEqual(bounds, { group: [10, 10, 260, 40], member: [10, 10, 100, 20] });
  assert.match(saved, /id="group" xy="10,10" size="130,40"/);
});

test("Edit keeps an inspected member below its runtime minimum without changing the template", async () => {
  const template = { path: "assets/Test/Tile.xml", root: parseXml(`<component size="40,40" restrictSize="30,90,30,90"/>`) };
  const { bounds, saved } = await groupEdit(`<component size="300,200"><displayList>
    <group id="group" xy="10,10" size="60,40" advanced="true"/>
    <component id="instance" src="tile" group="group" xy="20,10" size="40,40"/>
  </displayList></component>`, [40], { template });
  assert.deepEqual(bounds.instance, [20, 10, 20, 40]);
  assert.match(saved, /id="instance" src="tile" group="group" xy="20,10" size="20,40"/);
  assert.equal(template.root.attrs.size, "40,40");
});

test("group anchoring and simultaneous group sizes keep their external Relation followers", async () => {
  const xml = `<component size="350,180"><displayList>
    <group id="group" xy="50,15" size="60,30"/><graph id="a" group="group" xy="50,15" size="60,30"/>
    <group id="second" xy="120,15" size="80,30"/><graph id="b" group="second" xy="120,15" size="80,30"/>
    <graph id="outside" xy="190,90" size="20,10">
      <relation target="group" sidePair="left-right"/><relation target="second" sidePair="left-right"/>
    </graph>
  </displayList></component>`;
  const all = await groupEdit(xml, [120], { additional: [["second", [120]]] });
  assert.deepEqual(all.bounds.outside, [290, 90, 20, 10]);
  const anchored = await groupEdit(xml, [95], { offset: [-35, 0] });
  assert.deepEqual(anchored.bounds.group, [15, 15, 95, 30]);
  assert.deepEqual(anchored.bounds.outside, [190, 90, 20, 10]);
});

test("the Edit Group corner projects a Shift drag along the authored aspect", () => {
  const geometry = groupResizeFromHandle([200, 100], [-1, -1], [-60.9, -.8], true);
  assert.deepEqual(geometry, { extent: [248, 124], fixed: [1, 1], origin: [-48, -24] });
  const side = groupResizeFromHandle([200, 100], [-1, 0], [-.9, 0], true);
  assert.deepEqual(side.extent, [200, 100]);
});

test("changing a page after a proportional Parent resize uses the rebased size and position records", () => {
  const numpad = scene(input, [542, 811]);
  geometry(numpad(), [50, 138, 441, 55]);
  geometry(numpad([2376, 1080]), [219.188171, 138, 1933.23987, 55]);
  const trade = numpad("1");
  geometry(trade, [-533.931763, 167, 1947.23987, 57]);
  assert.ok(new Map(trade.records[0][1].sizeGear.pages).has("0"));
  geometry(numpad("0"), [219.188171, 138, 1933.23987, 55]);

  const pageFirst = scene(input, [542, 811]);
  geometry(pageFirst(), [50, 138, 441, 55]);
  geometry(pageFirst("1"), [43, 167, 455, 57]);
  const resized = pageFirst([2376, 1080]);
  geometry(resized, [188.501831, 167, 1994.61255, 57]);
  assert.ok(!new Map(resized.records[0][1].sizeGear.pages).has("0"));
  geometry(pageFirst("0"), [-574.304443, 138, 1980.61255, 55]);
});

test("a proportional Loader resize holds the current page's padding and its pivot", () => {
  const parentFirst = scene(icon, [86, 96]);
  geometry(parentFirst(), [5, 9, 76, 75]);
  geometry(parentFirst([172, 144]), [10, 13.5, 152, 112.5]);
  geometry(parentFirst("2"), [21, 26, 130, 87.5]);
  geometry(parentFirst("0"), [10, 13.5, 152, 112.5]);

  const pageFirst = scene(icon, [86, 96]);
  pageFirst();
  geometry(pageFirst("2"), [16, 21.5, 54, 50]);
  geometry(pageFirst([172, 144]), [32, 32.25, 108, 75]);
  geometry(pageFirst("0"), [21, 19.75, 130, 100]);
});

const percentPosition = `<gearXY controller="layout" pages="0,1" positionsInPercent="true"
  values="50,20,0.25,0.2|130,35,0.65,0.35" default="20,10,0.1,0.1"/>`;

test("percentage GearXY uses the parent extent at page application, including fallback records", () => {
  const render = scene(`<graph xy="50,20" size="20,10">${percentPosition}</graph>`, [200, 100]);
  geometry(render(), [50, 20, 20, 10]);
  geometry(render([400, 200]), [50, 20, 20, 10]);
  geometry(render("1"), [260, 70, 20, 10]);
  const missing = render("2");
  geometry(missing, [40, 20, 20, 10]);
  assert.ok(!new Map(missing.records[0][1].positionGear.pages).has("2"));
  geometry(render("0"), [100, 40, 20, 10]);
});

test("relations re-record only the active percentage page and preserve it through a gear-locked resize", () => {
  const follow = scene(`<graph xy="50,20" size="20,10">
    ${percentPosition}<relation target="" sidePair="center-center%"/>
  </graph>`, [200, 100]);
  follow();
  geometry(follow([400, 100]), [110, 20, 20, 10]);
  const resized = follow([500, 100]);
  geometry(resized, [140, 20, 20, 10]);
  const position = resized.records[0][1].positionGear;
  assert.deepEqual(new Map(position.pages).get("0"), [140, 20, Math.fround(.28), Math.fround(.2)]);
  assert.deepEqual(new Map(position.pages).get("1"), [130, 35, Math.fround(.65), Math.fround(.35)]);
  geometry(follow("2"), [50, 10, 20, 10]);
  const missing = follow([300, 100]);
  geometry(missing, [26, 10, 20, 10]);
  assert.deepEqual(new Map(missing.records[0][1].positionGear.pages).get("2"), [26, 10, Math.fround(26 / 300), Math.fround(.1)]);
  geometry(follow("0"), [84, 20, 20, 10]);

  const locked = scene(`<graph xy="50,20" size="20,10">${percentPosition}
    <gearSize controller="layout" pages="1" values="40,10,1,1" default="20,10,1,1"/>
    <relation target="" sidePair="center-center"/>
  </graph>`, [200, 100]);
  locked();
  const page = locked("1");
  geometry(page, [120, 35, 40, 10]);
  assert.deepEqual(new Map(page.records[0][1].positionGear.pages).get("1"), [130, 35, Math.fround(.65), Math.fround(.35)]);
  geometry(locked("0"), [60, 20, 20, 10]);
});

test("a canvas edit converts from live proportional bounds back to the authored page while preserving order", () => {
  const root = parseXml(`<component size="542,811"><displayList>${input}</displayList></component>`);
  const [node] = root.children[0].children;
  const source = [542, 811];
  const viewSize = [2376, 1080];
  const box = (values) => ({ x: values[0], y: values[1], width: values[2], height: values[3] });
  const draw = (entry, size, page, steps, previous, initialLayoutSteps = 0) =>
    controllerResponsiveRelations([{ node: entry, raw: entry.attrs, source: [50, 138, 441, 55] }], source, size, {
      state: new Map([["layout", page]]), layoutBefore: new Map([["layout", steps.length ? "0" : page]]),
      layoutStart: [], layoutSteps: steps, initialLayoutSteps,
    }, false, previous);
  const home = draw(node, source, "0", [["layout", "0"]], undefined, 1);
  const resized = draw(node, viewSize, "0", [], home);
  const active = draw(node, viewSize, "1", [["layout", "1"]], resized);
  const position = active.boxes[0][1];
  const measureResponsive = (draft) => draw(draft, viewSize, "1", [], active).boxes[0][1];
  const edits = arrangementEdits(root, [
    { key: node.key, axis: 0, delta: 32 },
    { key: node.key, axis: 0, size: position[2] + 22 },
  ], [{ key: node.key, bounds: box(position), layoutBounds: box(position), sourceBounds: box([50, 138, 441, 55]), measureResponsive }],
  [{ name: "layout", selected: "1" }], source, viewSize);
  assert.deepEqual(edits.map(({ value }) => value), ["50,138|82,167", "477,57,1,1"]);
  const changed = { ...node, children: node.children.map((child) => {
    const edit = edits.find(({ key }) => key === child.key);
    return edit ? { ...child, attrs: { ...child.attrs, [edit.attribute]: edit.value } } : child;
  }) };
  // The size edit keeps the native centered resize shift. The drag's fixed-edge projection can then adjust it.
  geometry(draw(changed, viewSize, "1", [], active), [position[0] + 32 - 11, 167, position[2] + 22, 57]);
});

function siblingFlow({ proportional = false, percent = false, reverse = false, drivesRoot = false, intermediate = false } = {}) {
  const width = drivesRoot ? 100 : 400;
  const x = drivesRoot ? 10 : 150;
  const alternate = drivesRoot ? 60 : 240;
  const normalized = (value) => percent ? "," + value / width + ",0.1" : "";
  const target = `<graph id="target" xy="${drivesRoot ? 0 : 120},10" size="100,40"${drivesRoot ? "" : ' pivot="0.25,0" anchor="true"'}>
    <gearSize controller="page" pages="1,2" values="200,40,1,1|50,40,1,1"/>
  </graph>`;
  const bridge = intermediate ? `<graph id="bridge" xy="200,10" size="80,40">
    <relation target="target" sidePair="width-width"/>
  </graph>` : "";
  const follower = `<graph id="marker" xy="${x},20" size="20,20">
    <gearXY controller="page" pages="0,1" values="${x},20${normalized(x)}|${alternate},20${normalized(alternate)}"
      ${percent ? ' positionsInPercent="true"' : ""}/>
    <relation target="${drivesRoot ? "" : intermediate ? "bridge" : "target"}" sidePair="center-center${proportional ? "%" : ""}"/>
  </graph>`;
  const root = parseXml(`<component size="${width},200">
     <displayList>${reverse ? follower + bridge + target : target + bridge + follower}</displayList>
     ${drivesRoot ? '<relation target="target" sidePair="rightext-right"/>' : ""}
  </component>`);
  const children = root.children[0].children;
  const entries = children.map((node) => ({
    node, raw: node.attrs, source: [0, 0, ...node.attrs.size.split(",").map(Number)],
  }));
  const marker = children.find(({ attrs }) => attrs.id === "marker").key;
  let previous;
  return ["0", "1", "0", "2", "1"].map((page, index, sequence) => {
    const layoutSteps = [["page", page]];
    const layoutBefore = new Map([["page", sequence[index - 1] ?? page]]);
    previous = controllerResponsiveRelations(entries, [width, 200], [width, 200], {
      state: new Map(layoutSteps), layoutBefore, layoutSteps, layoutStart: [], initialLayoutSteps: Number(index === 0),
    }, false, previous, drivesRoot ? root : undefined);
    return { x: previous.boxes.find(([key]) => key === marker)[1][0], width: previous.containerSize?.[0],
      ledger: previous.records.find(([key]) => key === marker)[1].positionGear };
  });
}

test("sibling sizing applies position updates at the target's place in display order", () => {
  const x = (flags) => siblingFlow(flags).map((frame) => frame.x);
  assert.deepEqual(x({}), [150, 175, 150, 137.5, 175]);
  assert.deepEqual(x({ reverse: true }), [150, 265, 150, 137.5, 265]);
  assert.deepEqual(x({ proportional: true }), [150, 190, 150, 130, 190]);
  const percent = siblingFlow({ reverse: true, percent: true });
  assert.deepEqual(percent.map((frame) => frame.x), [150, 265, 125, 137.5, 302.5]);
  assert.deepEqual(new Map(percent[1].ledger.pages).get("0"), [150, 20, .375, Math.fround(.1)]);
  assert.equal(new Map(percent[3].ledger.pages).get("2")[0], 137.5);
});

test("a child driving the Container updates proportional followers before the next gear applies", () => {
  const settings = { proportional: true, drivesRoot: true };
  const ordered = siblingFlow(settings);
  assert.deepEqual(ordered.map((frame) => frame.width), [100, 200, 100, 50, 200]);
  assert.deepEqual(ordered.map((frame) => frame.x), [10, 30, 10, 0, 30]);
  assert.deepEqual(siblingFlow({ ...settings, reverse: true }).map((frame) => frame.x), [10, 130, 35, 12.5, 280]);
  const ratio = siblingFlow({ ...settings, reverse: true, percent: true }).map((frame) => frame.x);
  assert.ok(ratio.every((value, index) => Math.abs(value - [10, 130, 5, 0, 160][index]) < .0001));
});

test("a size gear reaches ordinary position gears through an un-geared sibling or the Container", () => {
  const x = (flags) => siblingFlow(flags).map((frame) => frame.x);
  assert.deepEqual(x({ intermediate: true }), [150, 200, 150, 125, 200]);
  assert.deepEqual(x({ intermediate: true, reverse: true }), [150, 290, 150, 125, 290]);
  assert.deepEqual(x({ drivesRoot: true }), [10, 60, 10, -15, 60]);
  assert.deepEqual(x({ drivesRoot: true, reverse: true }), [10, 110, 10, -15, 110]);
});

test("a recursive size notification updates each relation baseline without reentering its owner", () => {
  const root = parseXml(`<component size="100,50">
    <displayList><graph id="child" size="100,50"><relation target="" sidePair="leftext-right"/></graph></displayList>
    <relation target="child" sidePair="width-width"/>
  </component>`);
  const child = root.children[0].children[0];
  const entries = [{ node: child, raw: child.attrs, source: [0, 0, 100, 50] }];
  const context = { state: new Map(), layoutBefore: new Map(), layoutStart: [], layoutSteps: [] };
  const first = controllerResponsiveRelations(entries, [100, 50], [120, 50], context, false, undefined, root);
  assert.deepEqual(first.containerSize, [100, 50]);
  assert.deepEqual(first.boxes[0][1], [20, 0, 80, 50]);
  const second = controllerResponsiveRelations(entries, [100, 50], [140, 50], context, false, first, root);
  assert.deepEqual(second.containerSize, [100, 50]);
  assert.deepEqual(second.boxes[0][1], [40, 0, 60, 50]);
});

test("preview Relations reflect a rule change on a reused XML node", async () => {
  const root = parseXml(`<component size="100,80"><displayList>
    <graph id="follower" xy="20,10" size="12,8"><relation target="" sidePair="right-right,top-top"/></graph>
  </displayList></component>`);
  const relation = root.children[0].children[0].children[0];
  const ownerDocument = {
    createElement: () => ({ getContext: () => null }),
    createElementNS: () => ({ append() {}, setAttribute() {} }),
  };
  const measure = async () => (await renderPreview({ mount: { ownerDocument }, measureFrom: {},
    component: { path: "assets/Test/ChangedRelation.xml", root }, options: { size: [200, 80] } })).elements[0].bounds;
  assert.deepEqual(await measure(), { x: 120, y: 10, width: 12, height: 8 });
  relation.attrs.sidePair = "left-left,top-top";
  assert.deepEqual(await measure(), { x: 20, y: 10, width: 12, height: 8 });
  relation.attrs.sidePair = "right%-right,top-top";
  assert.deepEqual(await measure(), { x: 120, y: 10, width: 12, height: 8 });
});

test("container size Relations preserve zero while their followers use the same owner size", async () => {
  const component = { path: "assets/Test/ZeroContainer.xml", root: parseXml(`<component size="100,50">
    <controller name="mode" exported="true" pages="0,Open,1,Closed"/>
    <displayList>
      <graph id="child" size="100,50"><gearSize controller="mode" pages="1" values="0,0,1,1"/></graph>
      <graph id="follower" xy="100,50" size="10,10"><relation target="" sidePair="right-right,bottom-bottom"/></graph>
    </displayList>
    <relation target="child" sidePair="width-width,height-height"/>
  </component>`) };
  const ownerDocument = {
    createElement: () => ({ getContext: () => null }),
    createElementNS: () => ({ append() {}, setAttribute() {} }),
  };
  for (const playing of [false, true]) {
    for (const closed of [false, true]) {
      const result = await renderPreview({ mount: { ownerDocument }, measureFrom: {}, component,
        onSelect() {}, ...(playing ? { onInteraction() {} } : {}), options: { pages: { mode: closed ? "1" : "0" } } });
      const [width, height] = closed ? [0, 0] : [100, 50];
      assert.deepEqual(result.containerSize, [width, height]);
      assert.ok(result.size.every((extent) => extent > 0), "SVG presentation frame stays positive");
      assert.deepEqual(result.elements.find(({ id }) => id === "child").bounds, { x: 0, y: 0, width, height });
      assert.deepEqual(result.elements.find(({ id }) => id === "follower").bounds, { x: width, y: height, width: 10, height: 10 });
    }
    const host = { path: "assets/Test/ZeroContainerHost.xml", root: parseXml(`<component size="100,50">
      <displayList><component id="card" src="card" controller="mode,1"/></displayList>
      <relation target="card" sidePair="width-width,height-height"/>
    </component>`) };
    const nested = await renderPreview({ mount: { ownerDocument }, measureFrom: {}, component: host,
      catalog: { resources: [{ path: component.path, packageName: "Test", packageId: "test", id: "card", kind: "component" }] },
      loadComponent: () => component, onSelect() {}, ...(playing ? { onInteraction() {} } : {}) });
    assert.deepEqual(nested.containerSize, [0, 0]);
    assert.deepEqual(nested.elements[0].bounds, { x: 0, y: 0, width: 0, height: 0 });
  }
});

test("percentage Relations use the target's anchor when an initially zero extent receives a size event", async () => {
  const ownerDocument = {
    createElement: () => ({ getContext: () => null }),
    createElementNS: () => ({ append() {}, setAttribute() {} }),
  };
  const fixtures = [
    { size: [100, 50], expected: [[20, 10, 0, 0], [50, 33, 10, 8], [60, 35, 10, 8], [70, 35, 18, 14], [30, 22, 30, 15]] },
    { size: [200, 150], expected: [[20, 10, 100, 100], [20, 10, 10, 8], [15, 6, 10, 8], [70, 35, 100, 100], [20, 10, 40, 27]] },
    { size: [100, 150], expected: [[20, 10, 0, 100], [20, 10, 10, 8], [15, 6, 10, 8], [70, 35, 0, 100], [20, 10, 40, 27]] },
    { size: [200, 150], anchored: true,
      expected: [[20, 10, 100, 100], [70, 35, 10, 8], [65, 31, 10, 8], [70, 35, 100, 100], [70, 35, 0, 2]] },
  ];
  for (const { size, anchored, expected } of fixtures) {
    const component = { path: "assets/Test/ZeroPercent.xml", root: parseXml(`<component size="100,50"><displayList>
      <graph id="driver" xy="20,10" size="0,0" ${anchored ? 'pivot="0.5,0.25" anchor="true"' : ""}>
        <relation target="" sidePair="width-width,height-height"/>
      </graph>
      <graph id="left" xy="50,33" size="10,8"><relation target="driver" sidePair="left-left%,top-top%"/></graph>
      <graph id="middle" xy="60,35" size="10,8"><relation target="driver" sidePair="center-center%,middle-middle%"/></graph>
      <graph id="scaled" xy="70,35" size="18,14"><relation target="driver" sidePair="width-width%,height-height%"/></graph>
      <graph id="leading" xy="30,22" size="30,15"><relation target="driver" sidePair="leftext-left%,topext-top%"/></graph>
    </displayList></component>`) };
    for (const playing of [false, true]) {
      const { elements } = await renderPreview({ mount: { ownerDocument }, measureFrom: {}, component, onSelect() {},
        options: { size, ...(playing && { onInteraction() {} }) } });
      assert.deepEqual(elements.map(({ bounds: { x, y, width, height } }) => [x, y, width, height]), expected);
    }
  }
});

test("un-geared children honor the authored Relation order and retain the raw extent through clamping", async () => {
  const ownerDocument = {
    createElement: () => ({ getContext: () => null }),
    createElementNS: () => ({ append() {}, setAttribute() {} }),
  };
  // Geometry recorded with FairyGUI's GComponent and GGraph in Editor 6.1.4.
  const cases = [
    [[100, 50], [65, 50], 'xy="15,12" size="37,18" pivot="0.3,0.4" anchor="true"',
      "center-center%,width-width", [-3.94, 4.8, 2, 18]],
    [[100, 50], [163, 50], 'xy="15,12" size="37,18"',
      "rightext-right%,width-width", [15, 12, 132.76, 18]],
    [[100, 50], [163, 50], 'xy="15,12" size="37,18" restrictSize="25,90,0,0"',
      "leftext-right,width-width", [78, 12, 37, 18]],
    [[50, 100], [50, 65], 'xy="12,15" size="18,37" pivot="0.4,0.3" anchor="true"',
      "middle-middle%,height-height", [4.8, -3.94, 18, 2]],
  ];
  for (const [source, size, attrs, sidePair, expected] of cases) {
    const component = { path: "assets/Test/RelationOrder.xml", root: parseXml(`<component size="${source.join(",")}">
      <displayList><graph id="child" ${attrs}><relation target="" sidePair="${sidePair}"/></graph></displayList></component>`) };
    for (const playing of [false, true]) {
      const { elements } = await renderPreview({ mount: { ownerDocument }, measureFrom: {}, component, onSelect() {},
        options: { size, ...(playing && { onInteraction() {} }) } });
      const { x, y, width, height } = elements[0].bounds;
      const actual = [x, y, width, height];
      assert.ok(actual.every((value, axis) => Math.abs(value - expected[axis]) < .0001),
        `${sidePair} at ${size.join("×")}: expected ${expected.join(",")}, received ${actual.join(",")}`);
    }
  }
});

test("the canvas and its enclosing component measure the same ordered AutoSize geometry", async () => {
  const card = { path: "assets/Test/Card.xml", root: parseXml(`<component size="200,120">
    <controller name="mode" exported="true" pages="0,Short,1,Long"/>
    <displayList>
      <graph id="bg" size="200,120"><relation target="" sidePair="width-width"/>
        <relation target="caption" sidePair="bottomext-bottom"/></graph>
      <text id="caption" name="caption" xy="12,4" size="80,44" autoSize="height" fontSize="32" text="A">
        <gearText controller="mode" pages="1" values="A A A A A A"/>
        <gearFontSize controller="mode" pages="1" values="40"/>
        <relation target="" sidePair="width-width"/>
      </text>
      <graph id="divider" name="divider" xy="0,48" size="200,1"><relation target="caption" sidePair="top-bottom"/></graph>
    </displayList>
    <relation target="bg" sidePair="height-height"/>
  </component>`) };
  const wrapper = { path: "assets/Test/Host.xml", root: parseXml(`<component size="300,120">
    <displayList><component id="card" name="card" src="card" controller="mode,1"/></displayList>
    <relation target="card" sidePair="height-height"/>
  </component>`) };
  const text = { measureText: () => ({ width: 17 }) };
  const ownerDocument = {
    createElement: () => ({ getContext: () => text }),
    createElementNS: () => ({ append() {}, setAttribute() {} }),
  };
  const catalog = { resources: [{ path: card.path, packageName: "Test", packageId: "test", id: "card", kind: "component" }] };
  const measure = (component, options) => renderPreview({
    mount: { ownerDocument }, measureFrom: {}, catalog, loadComponent: () => card, component, options,
  });
  const direct = await measure(card, { pages: { mode: "1" } });
  const nested = await measure(wrapper);
  const cleared = await measure(card, { pages: { mode: "1" }, sampleValues: { caption: { text: "" } } });
  const roundTrip = await measure(card, { controllerSteps: ["1", "0"].map((value) => ["mode", { type: "page", value }]) });
  const caption = direct.elements.find(({ id }) => id === "caption").bounds;
  assert.equal(direct.containerSize[1], 120 + caption.height - 44);
  assert.ok(caption.height > 44);
  assert.deepEqual(nested.elements[0].bounds, { x: 0, y: 0, width: 200, height: direct.containerSize[1] });
  assert.deepEqual(nested.containerSize, [300, direct.containerSize[1]]);
  assert.deepEqual(cleared.containerSize, [200, 76]);
  assert.equal(cleared.elements.find(({ id }) => id === "caption").bounds.height, 0);
  assert.deepEqual(roundTrip.containerSize, [200, 120]);
  assert.equal(roundTrip.elements.find(({ name }) => name === "divider").bounds.y, 48);
});

test("Unity blocks nested height feedback during a width Relation but grows for a new caption", async () => {
  const label = { path: "assets/Test/Label.xml", root: parseXml(`<component size="180,44">
    <displayList><text id="body" name="body" size="180,44" autoSize="height" fontSize="32" text="AA AA AA AA">
      <relation target="" sidePair="width-width"/>
    </text></displayList>
    <relation target="body" sidePair="height-height"/>
  </component>`) };
  const message = { path: "assets/Test/Message.xml", root: parseXml(`<component size="200,90">
    <displayList>
      <component id="label" src="label" xy="10,20" size="180,44"><relation target="" sidePair="width-width"/></component>
      <graph id="edge" size="3,90"><relation target="" sidePair="height-height"/></graph>
    </displayList>
    <relation target="label" sidePair="bottomext-bottom"/>
  </component>`) };
  const ownerDocument = {
    createElement: () => ({ getContext: () => ({ measureText: () => ({ width: 10 }) }) }),
    createElementNS: () => ({ append() {}, setAttribute() {} }),
  };
  const catalog = { engine: "Unity", resources: [{ path: label.path, packageName: "Test", packageId: "test", id: "label", kind: "component" }] };
  const measure = (component, options) => renderPreview({ mount: { ownerDocument }, measureFrom: {},
    catalog, loadComponent: () => label, component, options: { onInteraction() {}, ...options } });
  const narrow = await measure(message, { size: [90, 90] });
  assert.deepEqual(narrow.containerSize, [90, 90]);
  assert.deepEqual(narrow.elements.map(({ bounds }) => [bounds.width, bounds.height]), [[70, 44], [3, 90]]);

  const changed = await measure(message, { sampleValues: { body: { text: "AA\nBB\nCC" } } });
  assert.ok(changed.elements[0].bounds.height > 44);
  assert.equal(changed.containerSize[1], 90 + changed.elements[0].bounds.height - 44);

  const standalone = await measure(label, { size: [70, 44] });
  assert.equal(standalone.containerSize[1], standalone.elements[0].bounds.height);
  assert.ok(standalone.containerSize[1] > 44);
});

test("a nested Text property resizes AutoSize after the startup controller actions", async () => {
  const outerText = "A much wider outer text assignment";
  const authoredText = "Medium authored text";
  const packageId = "autofit1";
  const shell = { path: "assets/Test/Shell.xml", root: parseXml(`<component size="130,54">
    <controller name="shellMode" pages="0,Ordinary,1,ActivateInner" exported="true">
      <action type="change_page" toPage="1" objectId="inner" controller="view" targetPage="1"/>
      <action type="change_page" toPage="1" objectId="inner" controller="span" targetPage="1"/>
    </controller>
    <displayList>
      <component id="inner" name="inner" src="leaf" size="180,54" controller="view,0">
        <property target="caption" propertyId="0" value="Seed"/>
      </component>
    </displayList>
    <customProperty target="inner.caption" propertyId="0"/>
  </component>`) };
  const component = { path: "assets/Test/Host.xml", root: parseXml(`<component size="420,220"><displayList>
    <component id="shell" src="shell" controller="shellMode,1">
      <property target="inner.caption" propertyId="0" value="${outerText}"/>
    </component>
  </displayList></component>`) };
  const leaf = (pageOneText) => ({ path: "assets/Test/Leaf.xml", root: parseXml(`<component size="130,54">
    <controller name="view" pages="0,Zero,1,One,2,Two" selected="1" homePageType="specific" homePage="2" exported="true"/>
    <controller name="span" pages="0,Narrow,1,Wide" exported="true"/>
    <displayList>
      <text id="text" name="caption" xy="8,5" size="120,25" fontSize="19" autoSize="both" text="Tiny">
        <gearText controller="view" pages="0,1,2" values="Zero|${pageOneText}|Tiny"/>
      </text>
      <graph id="driver" xy="0,50" size="30,9" type="rect" lineSize="0">
        <gearSize controller="span" pages="0,1" values="30,9,1,1|110,9,1,1"/>
      </graph>
      <graph id="follower" xy="138,5" size="7,7" type="rect" lineSize="0">
        <relation target="text" sidePair="left-right"/>
      </graph>
    </displayList>
    <relation target="text" sidePair="width-width%"/>
    <relation target="driver" sidePair="width-width"/>
    <customProperty target="caption" propertyId="0"/>
  </component>`) });

  // Published Unity FairyGUI measurements for this fixture's Arial 19 caption.
  const advances = { " ": 5, A: 13, M: 16, S: 13, T: 12, Z: 12, a: 11, c: 10, d: 11, e: 11, g: 11, h: 11,
    i: 4, m: 16, n: 11, o: 11, r: 6, s: 10, t: 5, u: 11, w: 14, x: 10, y: 10 };
  const glyphWidth = (value) => Array.from(value).reduce((sum, char) => sum + (advances[char] ?? 10), 0);
  const text = { measureText: (value) => ({ width: glyphWidth(value), fontBoundingBoxAscent: 9, fontBoundingBoxDescent: 2 }) };
  function element() {
    const attributes = new Map();
    return {
      children: [], style: {}, get firstElementChild() { return this.children[0]; },
      get childElementCount() { return this.children.length; },
      setAttribute(name, value) { attributes.set(name, String(value)); },
      getAttribute(name) { return attributes.get(name) ?? null; },
      hasAttribute(name) { return attributes.has(name); },
      removeAttribute(name) { attributes.delete(name); },
      append(...nodes) { this.children.push(...nodes); },
      prepend(...nodes) { this.children.unshift(...nodes); },
      replaceChildren(...nodes) { this.children = nodes; },
      contains(node) { return this === node || this.children.some((child) => child.contains(node)); },
      querySelectorAll() { return []; },
      addEventListener() {},
    };
  }
  const display = ({ root }) => root.children.find(({ tag }) => tag === "displayList").children;
  const scope = `root/${display(component)[0].key}/${display(shell)[0].key}`;
  async function render(pageOneText) {
    const inner = leaf(pageOneText);
    const children = new Map([[inner.path, inner], [shell.path, shell]]);
    const catalog = { engine: "Unity", resources: [
      { id: "leaf", path: inner.path }, { id: "shell", path: shell.path },
    ].map((resource) => ({ ...resource, packageName: "Test", packageId, kind: "component" })) };
    const ownerDocument = { createElement: () => ({ getContext: () => text }), createElementNS: element };
    const mount = Object.assign(element(), { ownerDocument });
    const result = await renderPreview({ mount, component, catalog, loadComponent: (path) => children.get(path),
      options: { onInteraction() {}, playSession: Symbol() } });
    assert.equal(result.committed, true);
    assert.deepEqual(result.diagnostics, []);
    const observation = previewObservation(mount);
    assert.deepEqual(new Map(new Map(observation.controllers).get(scope)), new Map([["view", "1"], ["span", "1"]]));
    const boxes = new Map(new Map(observation.layouts).get(scope));
    const [caption, driver, follower] = display(inner).map(({ key }) => boxes.get(key));
    assert.deepEqual([caption[2], driver[2], follower[0]], [311, 110, 329]);
    return boxes.get(inner.root.key)[2];
  }

  const afterAssignment = glyphWidth(outerText) + 4;
  const beforeAssignment = glyphWidth(authoredText) + 4;
  const zeroWidth = glyphWidth("Zero") + 4;
  // Construction starts from the authored owner-to-caption padding. The span action then adds its fixed delta.
  const initialRatio = (zeroWidth + 130 - 120) / zeroWidth;
  const driverGrowth = 110 - 30;
  const expectedLate = (beforeAssignment * initialRatio + driverGrowth) * afterAssignment / beforeAssignment;
  const expectedEager = afterAssignment * initialRatio + driverGrowth;
  const late = await render(authoredText);
  const eager = await render(outerText);
  assert.ok(Math.abs(late - expectedLate) < .001, `expected late width ${expectedLate}, received ${late}`);
  assert.ok(Math.abs(eager - expectedEager) < .001, `expected eager width ${expectedEager}, received ${eager}`);
});

test("UBB and RichText retain formatting and inline image dimensions during Controller reflow", async () => {
  const text = { measureText: () => ({ width: 17 }) };
  const ownerDocument = {
    createElement: () => ({ getContext: () => text }),
    createElementNS: () => ({ append() {}, setAttribute() {} }),
  };
  for (const [tag, rich, value, height] of [
    ["text", 'ubb="true"', "[size=48]A[/size]", 64],
    ["richtext", "", "&lt;font size=&quot;48&quot;&gt;A&lt;/font&gt;&lt;img width=&quot;22&quot; height=&quot;80&quot;/&gt;", 84],
    ["text", 'ubb="true"', "[size=600]A[/size]", 754],
    ["richtext", "", "&lt;font size=&quot;600&quot;&gt;A&lt;/font&gt;", 754],
  ]) {
    const component = { path: "assets/Test/Caption.xml", root: parseXml(`<component size="180,100">
      <controller name="mode" pages="0,Plain,1,Formatted"/>
      <displayList>
        <${tag} ${rich} id="caption" xy="0,0" size="100,34" autoSize="height" fontSize="24" text="A">
          <gearText controller="mode" pages="1" values="${value}" default="A"/>
          <relation target="" sidePair="width-width"/>
        </${tag}>
        <graph id="divider" xy="0,40" size="180,1">
          <gearXY controller="mode" pages="0,1" values="0,40|0,55"/>
          <relation target="caption" sidePair="top-bottom"/>
        </graph>
      </displayList>
      <relation target="caption" sidePair="height-height"/>
    </component>`) };
    const measure = (pages) => renderPreview({ mount: { ownerDocument }, component, measureFrom: {}, options: {
      controllerSteps: pages.map((value) => ["mode", { type: "page", value }]),
    } });
    const styled = await measure(["1"]);
    assert.equal(styled.elements[0].bounds.height, height);
    assert.equal(styled.containerSize[1], 100 + height - 34);
    assert.equal(styled.elements[1].bounds.y, 40 + height - 34);
    const restored = await measure(["1", "0"]);
    assert.deepEqual(restored.containerSize, [180, 100]);
    assert.equal(restored.elements[1].bounds.y, 40);
  }
});

test("published title sizes apply during setup before later font gears in Label and Button title chains", async () => {
  const ownerDocument = {
    createElement: () => ({ getContext: () => ({ measureText: () => ({ width: 17 }) }) }),
    createElementNS: () => ({ append() {}, setAttribute() {} }),
  };
  for (const type of ["Label", "Button"]) for (const nested of [false, true]) for (const size of [0, 24]) for (const explicit of [false, true]) {
    const leaf = { path: "assets/Test/Leaf.xml", root: parseXml(`<component size="180,44" extention="Label">
      <controller name="mode" exported="true" pages="0,Small,1,Large"/>
      <displayList><text id="caption" name="title" size="180,44" autoSize="height" fontSize="12" text="A">
        <gearFontSize controller="mode" pages="1" values="40"/>
      </text></displayList><relation target="caption" sidePair="height-height"/><Label/>
    </component>`) };
    const control = { path: "assets/Test/Control.xml", root: parseXml(`<component size="180,44" extention="${type}">
      <controller name="mode" exported="true" pages="0,Small,1,Large">${nested ? `
        <action type="change_page" toPage="1" objectId="title" controller="mode" targetPage="1"/>
        <action type="change_page" fromPage="1" toPage="0" objectId="title" controller="mode" targetPage="0"/>` : ""}
      </controller><displayList>${nested ? '<component id="title" name="title" src="leaf"/>' : `
        <text id="title" name="title" size="180,44" autoSize="height" fontSize="12" text="A">
          <gearFontSize controller="mode" pages="1" values="40"/>
        </text>`}
      </displayList><relation target="title" sidePair="height-height"/><${type}/>
    </component>`) };
    const hostXml = `<component size="200,100">
      <controller name="outer" pages="0,Small,1,Large">
        <action type="change_page" toPage="1" objectId="control" controller="mode" targetPage="1"/>
        <action type="change_page" fromPage="1" toPage="0" objectId="control" controller="mode" targetPage="0"/>
      </controller><displayList><component id="control" src="control" ${explicit ? 'size="180,44"' : ""}><${type} title="Inventory" titleFontSize="${size}"/></component></displayList>
    </component>`;
    const host = { path: "assets/Test/Host.xml", root: parseXml(hostXml) };
    const components = new Map([[control.path, control], [leaf.path, leaf]]);
    const catalog = { engine: "Unity", resources: [...components].map(([path]) => ({ path, packageName: "Test",
      packageId: "test", id: path === control.path ? "control" : "leaf", kind: "component" })) };
    for (const [pages, expected] of [[["0"], size ? 34 : 19], [["0", "1"], 54], [["0", "1", "0"], 19]]) {
      const result = await renderPreview({ mount: { ownerDocument }, component: host, catalog, measureFrom: {},
        loadComponent: (path) => components.get(path), options: { onInteraction() {},
          controllerSteps: pages.map((value) => ["outer", { type: "page", value }]) } });
      assert.deepEqual(result.diagnostics, []);
      assert.equal(result.elements[0].bounds.height, expected, `${type}, nested=${nested}, size=${size}, ${pages}`);
    }
    const preselected = { ...host, root: parseXml(hostXml.replace('src="control"', 'src="control" controller="mode,1"')) };
    const startup = await renderPreview({ mount: { ownerDocument }, component: preselected, catalog, measureFrom: {},
      loadComponent: (path) => components.get(path), options: { onInteraction() {} } });
    assert.equal(startup.elements[0].bounds.height, size ? 34 : 54, "the instance font is assigned after its startup Controller binding");
  }
});

test("fixed title font gears paint and replay their setup size through an observed Play session", async () => {
  function element(tag) {
    const attributes = new Map();
    return {
      tag, children: [], dataset: {}, style: { setProperty() {} },
      get firstElementChild() { return this.children[0]; },
      get childElementCount() { return this.children.length; },
      getAttribute(name) { return attributes.get(name) ?? null; },
      hasAttribute(name) { return attributes.has(name); },
      setAttribute(name, value) { attributes.set(name, String(value)); },
      removeAttribute(name) { attributes.delete(name); },
      addEventListener() {}, querySelectorAll() { return []; }, getScreenCTM() { return null; },
      append(...children) { for (const child of children) child.parentNode = this; this.children.push(...children); },
      prepend(child) { child.parentNode = this; this.children.unshift(child); },
      replaceChildren(...children) { this.children.length = 0; this.append(...children); },
      contains(node) { return this === node || this.children.some((child) => child.contains(node)); },
    };
  }
  const ownerDocument = {
    createElement: () => ({ getContext: () => ({ measureText: () => ({ width: 17 }) }) }),
    createElementNS: (_namespace, tag) => element(tag),
  };
  const mount = () => Object.assign(element("div"), { ownerDocument });
  const labels = (node) => [node, ...node.children.flatMap(labels)]
    .filter((node) => node.tag === "text" && node.getAttribute("font-size") !== null);
  for (const type of ["Label", "Button"]) {
    const template = { path: "assets/Test/Fixed.xml", root: parseXml(`<component size="180,44" extention="${type}">
      <controller name="mode" exported="true" pages="0,Small,1,Large"/>
      <displayList><text id="title" name="title" size="180,44" autoSize="none" fontSize="12" text="A">
        <gearFontSize controller="mode" pages="1" values="40"/>
      </text></displayList><${type}/>
    </component>`) };
    const component = { path: "assets/Test/Host.xml", root: parseXml(`<component size="200,100">
      <controller name="outer" pages="0,Small,1,Large">
        <action type="change_page" toPage="1" objectId="fixed" controller="mode" targetPage="1"/>
        <action type="change_page" fromPage="1" toPage="0" objectId="fixed" controller="mode" targetPage="0"/>
      </controller><displayList><component id="fixed" src="fixed"><${type} title="Inventory" titleFontSize="24"/></component></displayList>
    </component>`) };
    const catalog = { engine: "Unity", resources: [{ path: template.path, packageName: "Test", packageId: "test",
      id: "fixed", kind: "component" }] };
    const presenter = mount();
    const follower = mount();
    const session = Symbol();
    const render = (target, options) => renderPreview({ mount: target, component, catalog, loadComponent: () => template,
      options: { playSession: session, onInteraction() {}, ...options } });
    for (const [page, expected] of [["0", 24], ["1", 40], ["0", 12]]) {
      const result = await render(presenter, { controllerSteps: [["outer", { type: "page", value: page }]] });
      assert.equal(result.committed, true);
      assert.deepEqual(result.diagnostics, []);
      assert.deepEqual(labels(presenter).map((node) => Number(node.getAttribute("font-size"))), [expected]);
      const observation = JSON.parse(JSON.stringify(previewObservation(presenter)));
      assert.deepEqual(observation.fontSizes.flatMap(([, values]) => values.map(([, size]) => size)), [expected]);
      await render(follower, { observation });
      assert.deepEqual(labels(follower).map((node) => Number(node.getAttribute("font-size"))), [expected]);
      assert.deepEqual(result.elements[0].bounds, { x: 0, y: 0, width: 180, height: 44 });
    }
    await render(presenter, { controllerSteps: [["outer", { type: "page", value: "1" }]], sampleValues: { title: { fontSize: 32 } } });
    assert.deepEqual(labels(presenter).map((node) => Number(node.getAttribute("font-size"))), [32], "an explicit runtime font sample remains effective");
    const sample = JSON.parse(JSON.stringify(previewObservation(presenter)));
    await render(follower, { observation: sample });
    assert.deepEqual(labels(follower).map((node) => Number(node.getAttribute("font-size"))), [32]);
    delete sample.fontSizes;
    await render(follower, { observation: sample });
    assert.deepEqual(labels(follower).map((node) => Number(node.getAttribute("font-size"))), [24], "older snapshots retain their instance title formatting");
  }
});

test("authored InputText sizing and sibling Relations follow the edit and published modes", async () => {
  const ownerDocument = {
    createElement: () => ({ getContext: () => ({ measureText: () => ({ width: 9 }) }) }),
    createElementNS: () => ({ append() {}, setAttribute() {} }),
  };
  for (const [tag, attrs, text, editSize, playSize] of [
    ["text", 'input="true"', "Hello", [140, 40], [49, 26]],
    ["inputtext", 'autoSize="both"', "Hello", [140, 40], [49, 26]],
    ["text", 'input="true" autoSize="none"', "Hello", [140, 40], [140, 40]],
    ["text", 'input="true" autoSize="height" restrictSize="0,0,44,0"', "Hello", [140, 26], [140, 44]],
    ["text", 'input="true" autoSize="height" prompt="Hello"', "", [140, 40], [140, 40]],
  ]) {
    const component = { path: "assets/Test/Input.xml", root: parseXml(`<component size="400,150"><displayList>
      <${tag} id="field" xy="40,40" size="140,40" fontSize="18" text="${text}" ${attrs}/>
      <graph id="follower" xy="190,124" size="12,9"><relation target="field" sidePair="top-bottom,left-right"/></graph>
    </displayList></component>`) };
    for (const [options, size] of [[{}, editSize], [{ onInteraction() {} }, playSize]]) {
      const result = await renderPreview({ mount: { ownerDocument }, component, measureFrom: {}, catalog: { engine: "Unity" }, options });
      const [{ bounds: input }, { bounds: follower }] = result.elements;
      assert.deepEqual([input.width, input.height], size, attrs);
      const inputSizedToText = size[0] === 49;
      assert.deepEqual([follower.x, follower.y], inputSizedToText ? [99, 110] : [190, 124], attrs);
    }
  }
});

test("typing into a Height input leaves Relations intact until its text property is assigned", async () => {
  const component = { path: "assets/Test/Input.xml", root: parseXml(`<component size="180,100">
    <displayList>
      <text input="true" id="field" name="field" size="180,44" restrictSize="0,0,64,0"
        autoSize="height" fontSize="24" leading="2" prompt="[size=48]A[/size]&#10;A"/>
      <graph id="follower" xy="0,44" size="10,10"><relation target="field" sidePair="top-bottom"/></graph>
    </displayList>
  </component>`) };
  const field = component.root.children[0].children[0];
  const text = { measureText: () => ({ width: 16 }) };
  const ownerDocument = {
    createElement: () => ({ getContext: () => text }),
    createElementNS: () => ({ append() {}, setAttribute() {} }),
  };
  const measure = (options) => renderPreview({ mount: { ownerDocument }, component, measureFrom: {}, options });
  for (const [options, height] of [
    [{}, 44],
    [{ onInteraction() {}, interactions: new Map([["root/" + field.key, "A ".repeat(70)]]) }, 44],
    [{ sampleValues: { field: { text: "" } } }, 95],
    [{ sampleValues: { field: { text: "A" } } }, 64],
  ]) {
    const [{ bounds: input }, { bounds: follower }] = (await measure(options)).elements;
    assert.equal(input.height, height);
    assert.equal(follower.y, height);
  }
});

test("Unity inline formatting uses the field font while preserving inline size", async () => {
  const component = { path: "assets/Test/Faces.xml", root: parseXml(`<component size="180,100"><displayList>
    <text id="ubb" ubb="true" size="84,49" autoSize="height" fontSize="24" leading="2"
      text="[font=Inline Test][size=36]AA[/size][/font]"/>
    <richtext id="html" size="84,49" autoSize="height" fontSize="24" leading="2"
      text="&lt;font face=&quot;Inline Test&quot; size=&quot;36&quot;&gt;AA&lt;/font&gt;"/>
  </displayList></component>`) };
  const text = { measureText() { return { width: this.font.includes("Inline Test") ? 80 : 20 }; } };
  const ownerDocument = {
    createElement: () => ({ getContext: () => text }),
    createElementNS: () => ({ append() {}, setAttribute() {} }),
  };
  for (const [engine, expected] of [["Unity", 49], [undefined, 95]]) {
    const result = await renderPreview({ mount: { ownerDocument }, component, measureFrom: {}, catalog: { engine } });
    assert.deepEqual(result.elements.map(({ bounds }) => bounds.height), [expected, expected]);
  }
});

function timedRelations(xml, source) {
  const root = parseXml(`<component size="${source.join(",")}"><displayList>${xml}</displayList></component>`);
  const entries = root.children[0].children.map((node) => ({
    node, raw: node.attrs, source: [0, 0, ...node.attrs.size.split(",").map(Number)],
  }));
  let active = "0";
  let previous;
  return (time, page, viewSize = source, playing = true) => {
    const before = active;
    active = page ?? active;
    previous = controllerResponsiveRelations(entries, source, viewSize, {
      state: new Map([["page", active]]), layoutBefore: new Map([["page", before]]), layoutStart: [],
      layoutSteps: !previous || before !== active ? [["page", active]] : [], initialLayoutSteps: previous ? 0 : 1,
    }, playing, previous, undefined, time);
    return previous;
  };
}

test("interrupting a sibling size tween completes the old motion on the newly active page", () => {
  const render = timedRelations(`<graph id="target" xy="120,10" size="100,40" pivot="0.25,0" anchor="true">
    <gearSize controller="page" pages="1,2" values="200,40,1,1|50,40,1,1" tween="true" ease="Linear" duration="1"/>
    </graph><graph id="marker" xy="150,20" size="20,20">
    <gearXY controller="page" positionsInPercent="true" pages="0,1" values="150,20,.375,.1|240,20,.6,.1"/>
    <relation target="target" sidePair="center-center"/>
    </graph>`, [400, 200]);
  const home = render(0);
  const onPageOne = render(.1, "1");
  const quarterOld = render(.35);
  const retarget = render(.35, "2");
  const quarterNew = render(.60);
  const settled = render(1.35);
  const states = [home, onPageOne, quarterOld, retarget, quarterNew, settled];
  const expanded = Math.fround(Math.fround(.6) * 400);
  assert.deepEqual(states.map((result) => result.boxes[0][1][2]), [100, 100, 125, 200, 162.5, 50]);
  assert.deepEqual(states.map((result) => result.boxes[1][1][0]), [150, expanded, expanded + 6.25, 265, 255.625, 227.5]);
  assert.deepEqual(states.map((result) => result.animating), [false, true, true, true, true, false]);
  assert.equal(new Map(retarget.records[1][1].positionGear.pages).get("1")[0], expanded + 6.25);
  assert.equal(new Map(retarget.records[1][1].positionGear.pages).get("2")[0], 265);
});

test("a percentage position tween keeps its resolved endpoint when the parent grows", () => {
  const render = timedRelations(`<graph id="marker" xy="50,20" size="20,20">
    <gearXY controller="page" positionsInPercent="true" pages="0,1" values="50,20,.25,.2|150,20,.75,.2"
      tween="true" ease="Linear" duration="1"/>
  </graph>`, [200, 100]);
  const position = (result) => result.boxes[0][1][0];
  assert.equal(position(render(0)), 50);
  assert.equal(position(render(1, "1")), 50);
  assert.equal(position(render(1.25, undefined, [400, 100])), 75);
  assert.equal(position(render(2, undefined, [400, 100])), 150);
  assert.equal(position(render(2.1, "0", [400, 100])), 150);
  assert.equal(position(render(2.6, undefined, [400, 100])), 125);
});

test("starting Play with Edit history keeps the already applied page and animates subsequent choices", () => {
  const render = timedRelations(`<graph id="marker" xy="50,20" size="20,20">
    <gearXY controller="page" positionsInPercent="true" pages="0,1" values="50,20,.25,.2|150,20,.75,.2"
      tween="true" ease="Linear" duration="1"/>
  </graph>`, [200, 100]);
  render(0, "0", [200, 100], false);
  assert.equal(render(1, "1", [200, 100], false).boxes[0][1][0], 150);
  assert.equal(render(1.1, undefined, [200, 100], true).boxes[0][1][0], 150);
  assert.equal(render(2, "0", [200, 100], true).boxes[0][1][0], 150);
  assert.equal(render(2.5, undefined, [200, 100], true).boxes[0][1][0], 100);
});

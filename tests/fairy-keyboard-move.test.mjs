import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { applyXmlOperations, canonicalRelationRule, parseXml } from "../lib/fairy-project.mjs";
import { geometrySourceValue } from "../widgets/studio/fairy-fields.mjs";
import { childOrderMoves } from "../widgets/studio/fairy-hierarchy.mjs";
import { listItemOperations, readListItems, showListItemDraft } from "../widgets/studio/fairy-list-items.mjs";
import { matrixPreviewRoot } from "../widgets/studio/fairy-matrix-scenarios.mjs";
import { movePositions, resizeFromHandle, solveCanvasMove } from "../widgets/studio/fairy-positions.mjs";
import { isTreeList } from "../widgets/studio/fairy-tree.mjs";

const source = readFileSync(new URL("../widgets/studio/fairy-editor.mjs", import.meta.url), "utf8").replaceAll("\r\n", "\n");
const section = (start, end) => source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start)));
const inspectorRemovalCode = section("    const removeLabel = branch?.length > 1 ?", "    if (treeItem) {");
const keyboardCode = [
  section("const hasDraft =", "const hasOpenDrafts ="),
  section("const child = (node, name)", "function prepareSet("),
  section("function prepareSet(", "function clearDraft("),
  section("function escapeXml(", "function assetUrl("),
  section("const previewAssetAddresses", "async function loadComponent("),
  section("const relationRules =", "function detailList("),
  section("async function stepDevice(", "function renderCatalogFilters("),
  section("function removeSelectedLayers(", "function selectedCanvasLayout("),
  section("function canvasGroupsToUngroup(", "function canvasGroupTarget("),
  section("function canMoveCanvasObjects(", "const newNodeId"),
  section("async function replay(", "async function save("),
  section("function structural(operation)", "function removeSelectedLayers("),
  section("const sharedViewHasFocus =", '$("new-component").addEventListener('),
  section('window.addEventListener("keydown", (event) => {\n  if (sharedViewHasFocus(event)) return;', 'new ResizeObserver(() => {\n  if (previewFit'),
  `function inspectorRemoval(source, branch, layer) {
    const actions = { append: (action) => action.click() };
    ${inspectorRemovalCode}
  }`,
].join("\n");

function keyboardFixture() {
  const base = `<component size="100,100" mask="group" hitTest="group"><displayList>
    <group id="group" xy="5,5"/>
    <graph id="member" group="group" xy="20,30" pivot=".5,.5" anchor="true">
      <!-- Keep the authored note with the moved node. -->
      <gearXY controller="mode" pages="0,1" values="20,30|40,50"/>
      <relation target="group" sidePair="left-left"/>
    </graph>
    <graph id="locked" group="group" xy="60,60"/>
    <graph id="sibling" xy="70,80"/>
  </displayList>
  <relation target="group" sidePair="width-width"/>
  <controller name="mode" pages="0,First,1,Second"><action type="change_page" objectId="group"/></controller>
  <transition name="fade"><item target="group" type="Alpha" value="0"/></transition>
  </component>`;
  const root = parseXml(base);
  const entries = (tree) => tree.children[0].children;
  const [group, member, locked, sibling] = entries(root);
  const controllers = [{ name: "mode", selected: "1" }];
  const positions = (tree) => entries(tree).map((node) => {
    const gear = node.children.find(({ tag }) => tag === "gearXY");
    const [x, y] = (gear?.attrs.values.split("|")[1] ?? node.attrs.xy).split(",").map(Number);
    return { key: node.key, bounds: { x, y } };
  });
  const body = {}, focusCalls = [];
  const pointerActions = new Map(), captures = new Set(), frames = new Map();
  let frameId = 0;
  const viewport = {
    focus: (options) => focusCalls.push(options), classList: { add() {}, remove() {} },
    addEventListener: (type, action) => pointerActions.set(type, action),
    setPointerCapture: (id) => captures.add(id),
    hasPointerCapture: (id) => captures.has(id),
    releasePointerCapture: (id) => captures.delete(id),
  };
  const art = { isConnected: true };
  const listeners = [], deviceSteps = [];
  const device = { options: [0, 1, 2], selectedIndex: 1, dispatchEvent: () => deviceSteps.push(device.selectedIndex - 1) };
  let nodeSequence = 0;
  const state = {
    current: { root }, workspace: {}, previewFit: true, renderId: 0, moveTool: true, canvasTool: "select",
    drag: null, busy: false, opening: false, numberEdit: undefined, numberCommit: undefined, previewRendering: false,
    playSession: false, placementTool: undefined, relationTargetPick: undefined, polygonEdit: undefined,
    matrixPreviewRoot, matrixInstance: undefined,
    dialogOpen: false, editing: true, following: false, activeKey: group.key,
    draft: new Map(), inserts: new Map(), draftUndo: [], draftRedo: [], selectedKeys: new Set([group.key, sibling.key]),
    previewResult: { committed: true, elements: positions(root), size: [100, 100], sourceSize: [100, 100], controllers },
    window: { addEventListener: (type, listener) => { if (type === "keydown") listeners.push(listener); } },
    document: { body, querySelector: () => state.dialogOpen, createElementNS: () => ({ setAttribute() {}, remove() {}, childElementCount: 0 }) },
    $: (id) => ({ device, "canvas-viewport": viewport, scene: { querySelector: () => art }, "alignment-guides": { getAttribute: () => "false" },
      "shortcut-guide": { hidden: true }, dialog: { close() {} } })[id],
    canvasLiveView: { followedCanvas: () => state.following },
    canvasNotes: { position() {}, close() {} },
    t: (_tr, en) => en, status: () => {}, editable: () => true, isCanvasEdit: () => state.editing,
    handToolActive: () => state.canvasTool === "hand", objectLocked: (id) => id === locked.attrs.id,
    Event, geometrySourceValue, movePositions, solveCanvasMove, element: () => ({}),
    setBusy: (busy) => { state.busy = busy; },
    structuredClone, parseXml, isTreeList, canonicalRelationRule, childOrderMoves, listItemOperations, readListItems, showListItemDraft,
    newNodeId: () => String(++nodeSequence), refreshControllerTree: () => {}, paintResizeHandles: () => {},
    button: (_label, click) => ({ click, setAttribute() {} }), dialog: (_label, [, confirm]) => confirm.click(),
    updateActions() {},
    titleOf: (node) => node.attrs.id,
    renderPreview: async ({ component }) => ({ elements: positions(component.root) }),
    previewComponentLoader: () => () => {},
    catalog: {}, assetUrl: () => {}, canvasLayoutOptions: () => ({}), shareGesture: () => {}, renderInspector: () => {},
    finishNumberEdit: () => {},
    requestAnimationFrame: (callback) => { frames.set(++frameId, callback); return frameId; },
    cancelAnimationFrame: (id) => frames.delete(id),
    dragGeometry: () => undefined, toolPoint: ({ clientX, clientY }) => ({ x: clientX, y: clientY }),
    resizeFromHandle, renderResizeHandles() {}, paintResizeFrame() {}, resizeIsCurrent: () => true,
    DOMPoint: class { constructor(x, y) { Object.assign(this, { x, y }); } matrixTransform() { return this; } },
    finishPolygonDrag() {},
    updateDraft: async () => {
      state.renderId++;
      state.previewResult.elements = positions(state.effectiveRoot());
      return true;
    },
  };
  runInNewContext(keyboardCode, state);
  runInNewContext(section('for (const [type, action] of [["pointerdown", startDrag]', '$("canvas-viewport").addEventListener("pointerdown", (event) => {'), state);

  async function keypress(key, target = viewport, flags = {}) {
    const event = { key, target, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, ...flags };
    for (const listener of listeners) listener(event);
    await new Promise(setImmediate);
    return event.defaultPrevented;
  }
  async function releaseDrag(offset) {
    const move = state.canvasMoveState(state.effectiveRoot(), state.selectedKeys, art, true);
    state.drag = { ...move, id: 1, moved: true, groups: new Map(), offset };
    state.finishDrag({ pointerId: 1 });
    await new Promise(setImmediate);
  }
  const xml = () => entries(state.effectiveRoot());
  const savedXml = () => applyXmlOperations(base, state.pendingOperations());
  function startPointerDrag() {
    const move = state.canvasMoveState(state.effectiveRoot(), state.selectedKeys, art, true);
    state.drag = { ...move, id: 1, group: art, layer: { append() {} }, groups: new Map(),
      client: [0, 0], start: { x: 0, y: 0 }, offset: [0, 0], moved: false };
  }
  function pointer(type, clientX, clientY, target = viewport) {
    pointerActions.get(type)({ type, pointerId: 1, clientX, clientY, target, currentTarget: viewport });
  }
  const paintFrame = () => { for (const [id, callback] of frames) { frames.delete(id); callback(); } };
  return { state, keypress, releaseDrag, group, member, locked, sibling, deviceSteps, focusCalls, base, xml, savedXml,
    viewport, captures, startPointerDrag, pointer, paintFrame };
}

test("Edit drag survives SVG pointer capture transfer and commits the release coordinates", async () => {
  const { state, startPointerDrag, pointer, paintFrame, captures, xml } = keyboardFixture();
  startPointerDrag();
  pointer("pointermove", 2, 0);
  pointer("pointerup", 2, 0);
  assert.equal(captures.size, 0);
  assert.equal(state.draftUndo.length, 0);

  startPointerDrag();
  pointer("pointermove", 8, 0);
  paintFrame();
  pointer("lostpointercapture", 8, 0, {});
  assert.ok(state.drag?.moved, "losing implicit capture on an SVG child keeps the drag active");
  pointer("pointermove", 12, 4);
  pointer("pointerup", 17, 7);
  await new Promise(setImmediate);
  assert.deepEqual(xml().map(({ attrs }) => attrs.xy), ["22,12", "20,30", "60,60", "87,87"]);
  assert.equal(xml()[1].children[0].attrs.values, "20,30|57,57");
  assert.equal(state.draftUndo.length, 1);
});

test("Edit drag captures before painting and cancels on real capture loss or pointercancel", () => {
  const { state, startPointerDrag, pointer, paintFrame, captures } = keyboardFixture();
  for (const type of ["lostpointercapture", "pointercancel"]) {
    startPointerDrag();
    pointer("pointermove", 8, 0);
    assert.ok(captures.has(1));
    assert.equal(state.drag.moved, false);
    pointer(type, 8, 0, type === "pointercancel" ? {} : undefined);
    paintFrame();
    assert.equal(state.drag, null);
    assert.equal(captures.size, 0);
    assert.equal(state.draftUndo.length, 0);
  }
});

test("Edit resize uses the release point when no move frame has run", () => {
  const { state, startPointerDrag, pointer } = keyboardFixture();
  const sizes = [];
  state.commitResize = ({ geometry }) => sizes.push([...geometry.extent]);
  startPointerDrag();
  Object.assign(state.drag, {
    resize: true, direction: [1, 1],
    item: { bounds: { width: 50, height: 30 }, editTransform: {} },
  });
  pointer("pointerup", 22, 10);
  assert.deepEqual(sizes, [[72, 40]]);
});

test("Relations retargets to Container and removes the relation through reversible drafts", () => {
  const { state } = keyboardFixture();
  const [group, member] = state.current.root.children[0].children;
  const relation = member.children.find(node => node.tag === "relation");
  const el = () => ({ children: [], append(...items) { this.children.push(...items); }, addEventListener() {} });
  state.element = state.options = state.choiceInput = el;
  state.section = (_title, rows) => rows;
  state.activeKey = member.key;
  const relationActions = () => {
    const root = state.effectiveRoot();
    const node = root.children[0].children[1];
    const [row] = state.relationsSection(node, root, true);
    return row.children[0].children[0].children;
  };
  relationActions()[0].click();
  assert.equal(state.pickRelationTarget(["0"]), true);
  const updated = state.effectiveRoot().children[0].children[1].children.find(item => item.tag === "relation");
  assert.deepEqual({ ...updated.attrs }, { target: "", sidePair: "left-left" });
  relationActions()[1].click();
  assert.equal(state.effectiveRoot().children[0].children[1].children.some(item => item.tag === "relation"), false);
  assert.equal(state.current.root.children[0].children[1].children.find(item => item.tag === "relation").attrs.target, group.attrs.id);
  assert.ok(state.pendingOperations().some(({ type, key }) => type === "remove" && key === relation.key));
  assert.equal(state.draftUndo.length, 2);
});

test("display order stays in the same undoable draft as a layer and its relation edits", async () => {
  const { state, member, sibling, xml, savedXml } = keyboardFixture();
  const ids = (nodes) => Array.from(nodes, ({ attrs }) => attrs.id);
  const relation = member.children.find(({ tag }) => tag === "relation");
  assert.equal(state.prepareSet(member.key, "xy", "25,35"), true);
  assert.equal(state.prepareSet(relation.key, "sidePair", "center-center"), true);
  assert.equal(state.structural({ type: "move", key: member.key, before: sibling.key }), true);
  assert.equal(state.structural({ type: "move", key: member.key, before: null }), true);
  assert.deepEqual(ids(xml()), ["group", "locked", "sibling", "member"]);
  assert.equal(xml().at(-1).key, member.key);
  await state.replay(false);
  assert.deepEqual(ids(xml()), ["group", "locked", "member", "sibling"]);
  await state.replay(true);
  assert.deepEqual(ids(state.current.root.children[0].children), ["group", "member", "locked", "sibling"]);
  const written = savedXml();
  const saved = parseXml(written).children[0].children;
  assert.deepEqual(ids(saved), ids(xml()));
  assert.equal(saved.at(-1).attrs.xy, "25,35");
  assert.equal(saved.at(-1).children.find(({ tag }) => tag === "relation").attrs.sidePair, "center-center");
  assert.match(written, /id="member"[^>]*>\s*<!-- Keep the authored note with the moved node\. -->/);
});

test("an inserted list and its rows are editable, ordered and removable before saving", async () => {
  const { state, sibling, member, xml, savedXml } = keyboardFixture();
  const display = state.current.root.children[0];
  state.prepareSet(member.key, "xy", "25,35");
  assert.equal(state.structural({ type: "insert", key: display.key, before: sibling.key, xml: '<list id="fresh" xy="10,20"/>' }), true);
  const list = xml().find(({ attrs }) => attrs.id === "fresh");
  assert.equal(state.prepareSet(list.key, "xy", "25,45"), true);
  assert.equal(state.structural({ type: "insert", key: list.key, xml: '<item title="Initial"/>' }), true);
  const [item] = state.findNode(state.effectiveRoot(), list.key).children;
  assert.equal(state.prepareSet(item.key, "title", "Edited"), true);
  assert.equal(state.structural({ type: "move", key: sibling.key, before: member.key }), true);
  const written = parseXml(savedXml()).children[0].children;
  assert.deepEqual(written.map(({ attrs }) => attrs.id), ["group", "sibling", "member", "locked", "fresh"]);
  assert.equal(written[2].attrs.xy, "25,35");
  assert.equal(written.at(-1).attrs.xy, "25,45");
  assert.equal(written.at(-1).children[0].attrs.title, "Edited");
  state.selectedKeys = new Set([list.key]);
  state.removeSelectedLayers();
  assert.ok(!savedXml().includes('id="fresh"'));
  await state.replay(false);
  assert.ok(savedXml().includes('<item title="Edited"/>'));
});

test("ComboBox rows extend an unsaved adapter and keep its properties", () => {
  const { state, sibling, savedXml } = keyboardFixture();
  assert.equal(state.prepareSet(sibling.key, "autoClearItems", "true", "ComboBox"), true);
  assert.equal(state.structural({ type: "insert", key: sibling.key + ":draft", xml: '<item title="First"/>' }), true);
  const metadata = () => state.findNode(state.effectiveRoot(), sibling.key).children[0];
  const { key } = metadata();
  const [first] = metadata().children;
  assert.equal(state.structural({ type: "insert", key, xml: '<item title="Second"/>' }), true);
  assert.equal(state.structural({ type: "move", key: first.key, before: null }), true);
  assert.equal(state.prepareSet(first.key, "title", "Updated"), true);
  const [saved] = parseXml(savedXml()).children[0].children.at(-1).children;
  assert.equal(saved.tag, "ComboBox");
  assert.equal(saved.attrs.autoClearItems, "true");
  assert.deepEqual(saved.children.map(({ attrs }) => attrs.title), ["Second", "Updated"]);
});

test("successive inserts into a new Display List save as one native subtree", () => {
  const { state } = keyboardFixture();
  const xml = '<component size="100,100"/>';
  state.current.root = parseXml(xml);
  assert.equal(state.structural({ type: "insert", key: "0", xml: '<displayList><graph id="first" xy="0,0"/></displayList>' }), true);
  const [display] = state.effectiveRoot().children;
  const [first] = display.children;
  assert.equal(state.structural({ type: "insert", key: display.key, before: first.key, xml: '<graph id="second" xy="10,0"/>' }), true);
  assert.equal(state.prepareSet(first.key, "xy", "20,0"), true);
  const operations = state.pendingOperations();
  assert.equal(operations.length, 1);
  const [saved] = parseXml(applyXmlOperations(xml, operations)).children;
  assert.equal(saved.tag, "displayList");
  assert.deepEqual(saved.children.map(({ attrs }) => [attrs.id, attrs.xy]), [["second", "10,0"], ["first", "20,0"]]);
});

test("group and ungroup are reversible with other changes in the draft", async () => {
  const { state, sibling, xml, savedXml } = keyboardFixture();
  assert.equal(state.prepareSet(sibling.key, "alpha", ".5"), true);
  state.changeCanvasGroup("group");
  const selected = state.findNode(state.effectiveRoot(), state.activeKey);
  assert.equal(selected.tag, "group");
  assert.notEqual(selected.attrs.id, "group");
  assert.equal(xml().at(-1).attrs.group, selected.attrs.id);
  assert.ok(savedXml().includes('alpha=".5"'));
  state.changeCanvasGroup("ungroup");
  assert.ok(!savedXml().includes('id="' + selected.attrs.id + '"'));
  assert.ok(savedXml().includes('alpha=".5"'));
  await state.replay(false);
  assert.ok(savedXml().includes('id="' + selected.attrs.id + '"'));
});

test("canvas arrows move the selected group and sibling in one undoable step", async () => {
  const { state, keypress, member, xml, savedXml } = keyboardFixture();
  const pointer = keyboardFixture();
  assert.equal(await keypress("ArrowRight"), true);
  await pointer.releaseDrag([1, 0]);
  assert.equal(savedXml(), pointer.savedXml());
  const [group, moved, locked, sibling] = xml();
  assert.equal(group.attrs.xy, "6,5");
  assert.equal(sibling.attrs.xy, "71,80");
  assert.deepEqual(moved.attrs, member.attrs);
  assert.equal(moved.children[0].attrs.values, "20,30|41,50");
  assert.equal(locked.attrs.xy, "60,60");
  assert.equal(state.draftUndo.length, 1);

  assert.equal(await keypress("z", undefined, { ctrlKey: true }), true);
  assert.equal(state.draft.size, 0);
  assert.equal(await keypress("z", undefined, { ctrlKey: true, shiftKey: true }), true);
  assert.equal(xml()[1].children[0].attrs.values, "20,30|41,50");
});

test("arrow shortcuts leave text entry, toolbar focus, and device navigation available", async () => {
  const { state, keypress, locked, deviceSteps, xml } = keyboardFixture();
  const input = { closest: (selector) => selector.includes("input") };
  assert.equal(await keypress("ArrowUp", input), false);
  assert.equal(await keypress("ArrowDown", { matches: () => false }), false);
  assert.equal(await keypress("ArrowUp", undefined, { altKey: true }), true);
  assert.deepEqual(deviceSteps, [-1]);
  for (const mode of ["playSession", "following", "dialogOpen"]) {
    state[mode] = true;
    assert.equal(await keypress("ArrowLeft"), false);
    state[mode] = false;
  }
  state.selectedKeys.add(locked.key);
  assert.equal(await keypress("ArrowDown"), true);
  assert.equal(state.draft.size, 0);
  state.selectedKeys.delete(locked.key);
  const row = { matches: (selector) => selector === "#object-tree .row-main[aria-pressed=true]" };
  assert.equal(await keypress("ArrowDown", row), true);
  assert.equal(xml()[0].attrs.xy, "5,6");
  assert.equal(await keypress("ArrowUp", row, { shiftKey: true }), true);
  assert.equal(xml()[0].attrs.xy, "5,-4");
});

test("canvas arrows keep focus and preserve input during move measurement and redraw", async () => {
  const { state, keypress, focusCalls, xml } = keyboardFixture();
  const measurement = Promise.withResolvers();
  const redraw = Promise.withResolvers();
  const render = state.renderPreview;
  const update = state.updateDraft;
  state.renderPreview = async (options) => {
    await measurement.promise;
    return render(options);
  };
  state.updateDraft = async () => {
    state.previewRendering = true;
    await redraw.promise;
    state.previewRendering = false;
    return update();
  };

  const canvasObject = { matches: (selector) => selector === "#scene [data-fairy-key]" };
  assert.equal(await keypress("ArrowRight", canvasObject), true);
  assert.equal(focusCalls.length, 1);
  assert.equal(focusCalls[0].preventScroll, true);
  assert.equal(state.busy, true);
  assert.equal(await keypress("ArrowRight", undefined, { repeat: true }), true);
  assert.equal(await keypress("ArrowDown"), true);
  measurement.resolve();
  await new Promise(setImmediate);
  assert.equal(state.previewRendering, true);
  state.selectedKeys = new Set(state.selectedKeys);
  assert.equal(await keypress("ArrowLeft"), true);
  assert.equal(await keypress("ArrowDown"), true);
  redraw.resolve();
  await new Promise(setImmediate);

  assert.deepEqual(xml().map(({ attrs }) => attrs.xy), ["6,7", "20,30", "60,60", "71,82"]);
  assert.equal(xml()[1].children[0].attrs.values, "20,30|41,52");
  assert.equal(state.draftUndo.length, 2);
});

test("queued canvas arrows stay with their original selection", async () => {
  const { state, keypress, group, xml } = keyboardFixture();
  const redraw = Promise.withResolvers();
  const update = state.updateDraft;
  state.updateDraft = async () => {
    state.previewRendering = true;
    await redraw.promise;
    state.previewRendering = false;
    return update();
  };

  assert.equal(await keypress("ArrowRight"), true);
  assert.equal(await keypress("ArrowDown"), true);
  state.selectedKeys = new Set([group.key]);
  redraw.resolve();
  await new Promise(setImmediate);

  assert.equal(xml()[0].attrs.xy, "6,5");
  assert.equal(xml()[3].attrs.xy, "71,80");
  assert.equal(state.draftUndo.length, 1);
});

test("canvas arrows finish updating the draft before the keyboard switches devices", async () => {
  const { state, keypress, deviceSteps, xml } = keyboardFixture();
  const redraw = Promise.withResolvers();
  const update = state.updateDraft;
  state.updateDraft = async () => {
    state.previewRendering = true;
    await redraw.promise;
    state.previewRendering = false;
    return update();
  };

  assert.equal(await keypress("ArrowRight"), true);
  assert.equal(await keypress("ArrowDown"), true);
  assert.equal(await keypress("q"), true);
  assert.deepEqual(deviceSteps, []);
  redraw.resolve();
  await new Promise(setImmediate);

  assert.equal(xml()[0].attrs.xy, "6,6");
  assert.deepEqual(deviceSteps, [-1]);
});

test("undo pressed during canvas move measurement undoes the pending move", async () => {
  const { state, keypress, xml } = keyboardFixture();
  const measurement = Promise.withResolvers();
  const render = state.renderPreview;
  state.renderPreview = async (options) => {
    await measurement.promise;
    return render(options);
  };

  assert.equal(await keypress("ArrowRight"), true);
  assert.equal(state.busy, true);
  assert.equal(await keypress("z", undefined, { ctrlKey: true }), true);
  measurement.resolve();
  await new Promise(setImmediate);

  assert.equal(xml()[0].attrs.xy, "5,5");
  assert.equal(state.draftUndo.length, 0);
  assert.equal(state.draftRedo.length, 1);
});

test("a one-axis move preserves the other axis in both xy and GearXY", () => {
  const root = parseXml(`<component size="100,100"><displayList>
    <graph xy="15,20.1234"/>
    <graph xy="10,20"><gearXY controller="mode" pages="0,1" values="10,20|15,20.1234"/></graph>
  </displayList></component>`);
  const [base, geared] = root.children[0].children;
  const controllers = [{ name: "mode", selected: "1" }];
  assert.equal(movePositions(root, base, [1, 0], controllers, [100, 100])[0].value, "16,20.1234");
  assert.equal(movePositions(root, geared, [1, 0], controllers, [100, 100])[0].value, "10,20|16,20.1234");
});

test("inspector and keyboard layer deletion save the same references as one undoable edit", async () => {
  const inspector = keyboardFixture();
  const keyboard = keyboardFixture();
  const saveXml = ({ base, state }) => applyXmlOperations(base, state.pendingOperations());
  inspector.state.inspectorRemoval(inspector.group, null, true);
  keyboard.state.selectedKeys = new Set([keyboard.group.key]);
  assert.equal(await keyboard.keypress("Delete"), true);

  const saved = saveXml(inspector);
  assert.equal(saved, saveXml(keyboard));
  const root = parseXml(saved);
  assert.equal(root.attrs.mask, undefined);
  assert.equal(root.attrs.hitTest, undefined);
  assert.equal(root.children.some(({ tag }) => tag === "relation"), false);
  const [display, controller, transition] = root.children;
  assert.deepEqual(display.children.map(({ attrs }) => attrs.id), ["member", "locked", "sibling"]);
  assert.equal(display.children.every(({ attrs }) => attrs.group === undefined), true);
  assert.deepEqual(display.children[0].children.map(({ tag }) => tag), ["gearXY"]);
  assert.equal(controller.children.length, 0);
  assert.equal(transition.children.length, 0);

  for (const fixture of [inspector, keyboard]) {
    assert.equal(fixture.state.draftUndo.length, 1);
    assert.equal(await fixture.keypress("z", undefined, { ctrlKey: true }), true);
    assert.equal(saveXml(fixture), fixture.base);
    assert.equal(await fixture.keypress("z", undefined, { ctrlKey: true, shiftKey: true }), true);
    assert.equal(saveXml(fixture), saved);
  }
});

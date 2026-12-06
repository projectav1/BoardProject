import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { applyXmlOperations, canonicalRelationRule, parseXml } from "../lib/fairy-project.mjs";
import { controllerPatch } from "../widgets/studio/fairy-controller-data.mjs";
import { colorFields, fieldChoices, fieldLabels, geometrySourceValue, graphInspectorFields, imageBrightnessColor, imageBrightnessValue,
  imageFillFieldEnabled, imageFillFields, imageFlipAxis, initialRangeValues, listLayoutFields, listPropertyFields, nativeExtensionDefault, nativeNumberLimits,
  numericField, numericLiteral, sourceChoices, textInputFields, textLayoutFields, textSourceFlags, textStyleFields,
  treeSettingsFields, tupleFields } from "../widgets/studio/fairy-fields.mjs";
import { readListItems, showListItemDraft } from "../widgets/studio/fairy-list-items.mjs";
import { arrangementEdits, createAlignmentGuides, resizeAnchorDelta } from "../widgets/studio/fairy-positions.mjs";
import { controllerState, groupFlag, numericResizeEdits, roundToEven } from "../widgets/studio/fairy-preview.mjs";
import { scrollMotionOptions } from "../widgets/studio/fairy-scroll.mjs";
import { isSkeletonLoader, skeletonSourceDimensions, skeletonSourceFormat } from "../widgets/studio/fairy-skeleton.mjs";
import { isTreeList } from "../widgets/studio/fairy-tree.mjs";
import { buildCanvasGroups } from "../widgets/studio/fairy-hierarchy.mjs";
import { matrixPreviewRoot } from "../widgets/studio/fairy-matrix-scenarios.mjs";

const source = readFileSync(new URL("../widgets/studio/fairy-editor.mjs", import.meta.url), "utf8");
const section = (start, end) => source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start)));
const drawCode = [
  section("const hasDraft =", "const hasOpenDrafts ="),
  section("const child = (node, name)", "function prepareSet("),
  section("const previewDraftRoots =", "function loadEditorMetadata("),
  section("function selectControllerPage(", "function canvasLayoutOptions("),
  section("function liveXml(", "function hasLiveChanges("),
  section("function updateSafeAreaMeasure(", "function refreshSafeAreaPreview("),
  section("async function drawPreview(", "function updateWarnings("),
].join("\n");

test("remote gesture samples replace transforms once and restore the previous targets", () => {
  const writes = [];
  const outlineAttrs = new Map();
  const outline = { setAttribute: (name, value) => outlineAttrs.set(name, value), remove() { this.removed = true; } };
  const group = (key) => ({
    getAttribute: () => `translate(${key})`,
    setAttribute: (name, value) => writes.push([key, name, value]),
    append(node) { this.outline = node; },
  });
  const first = group(10), second = group(20);
  const matches = new Map([['[data-fairy-key="first"]', first], ['[data-fairy-key="second"]', second]]);
  let queries = 0;
  const mount = { querySelector(selector) { queries++; return matches.get(selector); } };
  const editor = { liveLayerMoves: new WeakMap(), CSS: { escape: value => value },
    document: { createElementNS: () => outline } };
  runInNewContext(section("function paintLiveGesture(", "function restoreCanvasOrigin("), editor);

  editor.paintLiveGesture(mount, { keys: ["first"], offset: [1, 2] });
  editor.paintLiveGesture(mount, { keys: ["first"], offset: [3, 4] });
  assert.equal(queries, 1);
  assert.deepEqual(writes.splice(0), [
    [10, "transform", "translate(1 2) translate(10)"],
    [10, "transform", "translate(3 4) translate(10)"],
  ]);
  editor.paintLiveGesture(mount, { keys: ["second"], offset: [5, 6] });
  editor.paintLiveGesture(mount, null);
  assert.deepEqual(writes, [
    [10, "transform", "translate(10)"],
    [20, "transform", "translate(5 6) translate(20)"],
    [20, "transform", "translate(20)"],
  ]);
  assert.equal(editor.liveLayerMoves.has(mount), false);

  editor.paintLiveGesture(mount, { keys: ["first"], resize: { origin: [1, 2], extent: [30, 40] } });
  editor.paintLiveGesture(mount, { keys: ["first"], resize: { origin: [3, 4], extent: [50, 60] } });
  assert.equal(queries, 3);
  assert.equal(first.outline, outline);
  assert.deepEqual(["x", "y", "width", "height"].map(name => outlineAttrs.get(name)), [3, 4, 50, 60]);
  editor.paintLiveGesture(mount, null);
  assert.equal(outline.removed, true);
});

test("opening a component seeds only uncached dependencies from the requested revision and workspace", async () => {
  const path = "assets/Test/main.xml";
  const dependency = "assets/Test/button.xml";
  const stale = "assets_Test/Test/button.xml";
  const record = (path, revision, hash = "received") => ({ path, revision, hash, root: { tag: "component" } });
  const requests = [];
  let finishBatch;
  const editor = {
    workspace: { revision: 7 }, componentCache: new Map([["7:" + dependency, Promise.resolve(record(dependency, 7, "cached"))]]),
    apiPath: (route, query) => route + "?" + new URLSearchParams(query),
    json: async (url) => {
      const query = new URL("http://fixture.invalid" + url).searchParams;
      requests.push(query);
      if (query.has("dependencies")) return new Promise((resolve) => { finishBatch = resolve; });
      return record(query.get("path"), Number(query.get("rev")));
    },
  };
  runInNewContext(section("async function loadComponent(", "function fittedCanvasZoom("), editor);
  const opening = editor.loadComponent(path, 7, { direct: true });
  finishBatch({ ...record(path, 7), dependencies: [record(dependency, 7), record(stale, 6), record("assets/Test/icon.xml", 7)] });
  assert.deepEqual(JSON.parse(JSON.stringify(await opening)), record(path, 7));
  assert.equal((await editor.loadComponent(dependency)).hash, "cached");
  assert.equal((await editor.loadComponent("assets/Test/icon.xml")).revision, 7);
  assert.equal((await editor.loadComponent(stale)).revision, 7);
  assert.deepEqual(requests.map(query => query.get("path")), [path, stale]);

  const previous = editor.loadComponent(path, 6, { direct: true });
  editor.componentCache = new Map();
  finishBatch({ ...record(path, 6), dependencies: [record(dependency, 6)] });
  await previous;
  assert.equal(editor.componentCache.size, 0);
});

test("opening retries an unavailable preload without caching a failed request", async () => {
  const requests = [];
  const path = "assets/Test/main.xml";
  const snapshot = { path, revision: 9, root: { tag: "component" } };
  const editor = {
    workspace: { revision: 9 }, componentCache: new Map(),
    apiPath: (route, query) => route + "?" + new URLSearchParams(query),
    json: async (url) => {
      requests.push(url);
      if (url.endsWith("&dependencies=direct")) throw Object.assign(new Error("unsupported"), { status: 400 });
      return snapshot;
    },
  };
  runInNewContext(section("async function loadComponent(", "function fittedCanvasZoom("), editor);
  const loaded = await editor.loadComponent(path, 9, { direct: true });
  assert.deepEqual(JSON.parse(JSON.stringify(loaded)), snapshot);
  assert.equal(await editor.loadComponent(path), loaded);
  assert.equal(requests.length, 2);
  assert.equal(requests[0], requests[1] + "&dependencies=direct");
});

test("opening a saved tab reuses its revision metadata and retries failed reads", async () => {
  const path = ".objs/metas/test/main.info";
  const calls = [];
  const editor = { editorMetadataCache: new Map(), apiPath: (_route, { rev }) => rev, json: async rev => {
    calls.push(rev);
    if (rev === 8 && calls.at(-2) !== 8) throw new Error("Temporarily unavailable");
    return { objectStatus: { button: { hidden: rev === 7, locked: true } } };
  } };
  runInNewContext(section("function loadEditorMetadata(", "function fittedCanvasZoom("), editor);
  assert.deepEqual(Object.keys(editor.loadEditorMetadata(null, 7)), []);
  assert.equal((await editor.loadEditorMetadata(path, 7)).button.hidden, true);
  assert.equal((await editor.loadEditorMetadata(path, 7)).button.locked, true);
  assert.deepEqual(Object.keys(await editor.loadEditorMetadata(path, 8)), []);
  assert.equal((await editor.loadEditorMetadata(path, 8)).button.hidden, false);
  assert.deepEqual(calls, [7, 8, 8]);
  editor.editorMetadataCache = new Map();
  await editor.loadEditorMetadata(path, 7);
  assert.deepEqual(calls, [7, 8, 8, 7]);
});

test("opening a Loader uses the resource painted for its current Controller page", async () => {
  const image = { path: "assets/Test/first.png", kind: "image" };
  const alternate = { path: "assets_Test/Test/second.xml", kind: "component" };
  const root = parseXml(`<component size="320,200"><displayList>
    <loader id="loader" url="ui://testfirst" size="100,80"/>
  </displayList></component>`);
  const [loader] = root.children[0].children;
  const current = { path: "assets/Test/host.xml" };
  const calls = [];
  const editor = { current, opening: false, busy: false, matrixInstance: undefined, parentComponents: [], catalog: { resources: [image, alternate] },
    effectiveRoot: () => root, findNode: () => loader, referencedComponent: () => null, child: () => null,
    resourceFromUrl: (url) => url === loader.attrs.url ? image : null,
    openImageSource: (resource) => calls.push(["image", resource.path]),
    openComponent: async (path) => { calls.push(["component", path]); return true; }, updateBackLink() {} };
  runInNewContext(section("function referenceResource(", "function templateButton("), editor);
  function paint(path, id = loader.attrs.id, owner = current) {
    editor.lastLivePaint = { owner, loaderResources: new Map([[loader.key, { id, path }]]) };
  }
  paint(alternate.path);
  await editor.openReference(loader.key);
  assert.deepEqual(calls.splice(0), [["component", alternate.path]]);
  assert.equal(editor.parentComponents[0].key, loader.key);
  paint(null);
  await editor.openReference(loader.key);
  assert.deepEqual(calls.splice(0), []);
  paint(alternate.path, "different-item");
  await editor.openReference(loader.key);
  assert.deepEqual(calls.splice(0), [["image", image.path]]);
  paint(alternate.path, loader.attrs.id, { path: current.path });
  await editor.openReference(loader.key);
  assert.deepEqual(calls.splice(0), [["image", image.path]]);
});

function propertyInspector() {
  const inspector = {
    catalog: {}, fieldChoices, fieldLabels, nativeExtensionDefault, sourceChoices, textSourceFlags, scrollMotionOptions,
    colorFields, groupFlag, isTreeList, isSkeletonLoader, listLayoutFields, nativeNumberLimits, numericField, numericLiteral, treeSettingsFields, tupleFields,
    t: (_tr, en) => en, paintReference: new Set(), editable: () => true, isCanvasEdit: () => true,
    options(entries) {
      return {
        addEventListener(_event, listener) { this.change = listener; },
        pick(value) { this.selectedIndex = entries.findIndex(([key]) => key === value); this.change(); },
        get value() { return entries[this.selectedIndex]?.[0]; },
      };
    },
    field: (label, control, reset) => ({ label, control, reset }),
    element: () => ({}), bindNumberEdit: () => ({}), enableNumberScrub() {},
    renderInspector() {},
  };
  runInNewContext(section("function choiceInput(", "function readNumber(") +
    section("const groupFieldDefaults", "function treeLevelOptions(") +
    section("function propertyInput(", "async function setDropdownTemplate("), inspector);
  return inspector;
}

test("drag guides keep the first equally near target and use both snapped axes to draw their spans", () => {
  const bounds = [0, 0, 10, 10], offset = [20, 30];
  const snap = createAlignmentGuides(bounds, [[21, 11, 40, 32], [19, 29, 38, 50]]);
  assert.deepEqual(snap(offset, 1), { offset: [21, 29], lines: [[21, 11, 21, 39], [19, 29, 38, 29]] });
  assert.deepEqual(snap(offset, .9), { offset, lines: [] });
  assert.deepEqual(snap(offset, 1).offset, [21, 29]);
  const snapCenter = createAlignmentGuides(bounds, [[24, 100, 27, 120]]);
  assert.deepEqual(snapCenter([20.5, 0], 0), { offset: [20.5, 0], lines: [[25.5, 0, 25.5, 120]] });
  assert.deepEqual(offset, [20, 30]);
});

test("selection repaint writes only changed accessibility attributes and retains nested focus", () => {
  const root = parseXml(`<component><displayList>${Array.from({ length: 500 }, (_, index) => `<graph id="n${index}"/>`).join("")}</displayList></component>`);
  const list = root.children[0], writes = [];
  const entries = list.children.map(({ key }) => {
    const attributes = new Map();
    return { dataset: { fairyKey: key }, toggleAttribute() {}, getAttribute: (name) => attributes.get(name),
      setAttribute(name, value) { writes.push([key, name, String(value)]); attributes.set(name, String(value)); } };
  });
  const scene = { toggleAttribute() {}, querySelectorAll: () => entries };
  let groupPaints = 0, liveQueue = 0;
  const [first, second] = list.children;
  const state = { current: { root }, canvasGroupRoot: () => root, selectedKeys: new Set([first.key]), $: () => scene,
    child: (owner, tag) => owner.children.find((entry) => entry.tag === tag),
    paintGroupScope() { groupPaints++; }, queueLiveCanvas() { liveQueue++; } };
  runInNewContext(section("function paintSelection(", "function field("), state);
  state.paintSelection();
  assert.equal(writes.splice(0).length, 1000);
  state.paintSelection();
  assert.deepEqual(writes, []);
  state.selectedKeys = new Set([second.key + ":0"]);
  state.paintSelection();
  assert.deepEqual(writes.splice(0), [[first.key, "aria-pressed", "false"], [first.key, "tabindex", "-1"],
    [second.key, "aria-pressed", "true"], [second.key, "tabindex", "0"]]);
  state.selectedKeys = new Set([first.key, second.key]);
  state.paintSelection();
  assert.deepEqual(writes.splice(0), [[first.key, "aria-pressed", "true"]]);
  state.selectedKeys = new Set(["0"]);
  state.paintSelection();
  assert.deepEqual(writes, [[first.key, "aria-pressed", "false"], [second.key, "aria-pressed", "false"], [second.key, "tabindex", "-1"]]);
  assert.deepEqual([groupPaints, liveQueue], [5, 5]);
});

test("read-only Relations locates Container and sibling targets through the hierarchy selection path", () => {
  const root = parseXml(`<component size="100,100"><displayList>
    <group id="group"/>
    <graph id="inside" group="group"><relation target="" sidePair="left-left"/><relation target="outside" sidePair="top-top"/></graph>
    <graph id="outside"/>
    </displayList></component>`);
  const [, inside, outside] = root.children[0].children;
  const search = { value: "inside" }, inspector = { scrollTop: 750 }, calls = [];
  const tree = { querySelector(selector) {
    if (state.objectPane !== "hierarchy" || search.value === "inside") return null;
    const key = /"([^"]+)"/.exec(selector)[1];
    return {
      scrollIntoView: () => calls.push(["reveal", key]),
      focus: () => calls.push(["focus", key]),
    };
  } };
  const panels = { "node-search": search, "object-tree": tree, inspector };
  const makeElement = () => ({ children: [], append(...items) { this.children.push(...items); } });
  const state = {
    current: { root }, hasDraft: () => false, groupScope: "group", objectPane: "hierarchy", buildCanvasGroups, canonicalRelationRule,
    $: id => panels[id], CSS: { escape: key => key }, t: (_tr, en) => en,
    child: (node, tag) => node.children.find(entry => entry.tag === tag), renderTree() {},
    selectNode: (key, extend) => calls.push(["select", key, extend, state.groupScope]),
    stageComponentProperty: () => assert.fail("jumping to a relation target must not edit XML"),
    element: makeElement, choiceInput: makeElement, options: () => ({ addEventListener() {} }),
    button: (label, action) => ({ label, action }), section: (_title, rows) => rows,
  };
  runInNewContext(section("function selectHierarchyNode(", "function selectCanvasNode(") +
    section("const relationRules =", "function detailList("), state);
  const rows = state.relationsSection(inside, root, false);
  const jump = index => rows[index].children[0].children[0].children[0].action();
  jump(0);
  assert.equal(search.value, "");
  assert.equal(inspector.scrollTop, 0);
  assert.deepEqual(calls.splice(0), [["select", "0", false, undefined], ["reveal", "0"], ["focus", "0"]]);
  state.objectPane = "transitions";
  state.groupScope = "group";
  jump(1);
  assert.equal(state.objectPane, "hierarchy");
  assert.deepEqual(calls.splice(0), [["select", outside.key, false, undefined], ["reveal", outside.key], ["focus", outside.key]]);
  search.value = "outside";
  jump(1);
  assert.equal(search.value, "outside", "a filter that shows the target remains active");
});

test("Relations picker survives a redraw and consumes the viewport click without changing selection", () => {
  const root = parseXml(`<component><displayList>
    <graph id="source"><relation target="" sidePair="right-right,bottom-bottom"/><relation target="used" sidePair="top-top"/></graph>
    <graph id="used"/><graph id="new-sibling"/>
  </displayList></component>`);
  const [owner, used, sibling] = root.children[0].children;
  const calls = [], attributes = new Map(), classes = new Set();
  const el = () => ({ children: [], append(...items) { this.children.push(...items); } });
  const handlers = new Map();
  let captured, hits = [], art = { contains: (layer) => layer === oldLayer };
  const layer = (key) => ({
    dataset: { fairyKey: key }, closest() { return this; }, hasAttribute: () => false,
  });
  const oldLayer = layer(sibling.key);
  const viewport = {
    classList: classes, addEventListener: (type, action) => handlers.set(type, action),
    setPointerCapture: (pointerId) => { captured = pointerId; },
    hasPointerCapture: (pointerId) => captured === pointerId,
  };
  const state = {
    current: { root }, activeKey: owner.key, relationTargetPick: undefined, busy: false, opening: false, polygonEdit: undefined,
    skipCanvasClick: false,
    isCanvasEdit: () => true, editable: () => true, effectiveRoot: () => root,
    canvasLiveView: { followedCanvas: () => false },
    document: { elementsFromPoint: () => hits }, handToolActive: () => false,
    $: id => id === "scene" ? { querySelector: () => art } : viewport,
    status() {}, finishDrag() {}, updateActions() {},
    element: el, choiceInput: el, options: () => ({ addEventListener() {} }),
    button: (label, action) => ({ label, action, setAttribute: (name, value) => attributes.set(name, value) }),
    section: (_title, rows) => rows, t: (_tr, en) => en,
    child: (node, tag) => node.children.find(entry => entry.tag === tag),
    stageComponentProperty: (...args) => calls.push(args), canonicalRelationRule,
  };
  classes.remove = name => classes.delete(name);
  const clickHandler = section("let doubleClickSelection;", '$("canvas-viewport").addEventListener("dblclick"');
  const pointerHandlers = section('  if (!relationTargetPick || handToolActive()', '$("canvas-viewport").addEventListener("pointerdown", startPolygonDrag');
  runInNewContext(section("function findNode(", "\nfunction ") + section("const relationRules =", "function detailList(") +
    section("function canvasLayersAt(", "function toolPoint(") +
    clickHandler + '$("canvas-viewport").addEventListener("pointerdown", (event) => {\n' + pointerHandlers, state);
  const relation = state.relationsSection(owner, root, true)[0];
  const pick = relation.children[0].children[0].children[0];
  pick.action();
  assert.equal(attributes.get("aria-pressed"), "true");
  assert.ok(classes.has("is-picking-relation"));
  assert.equal(state.pickRelationTarget([owner.key, used.key]), true);
  assert.equal(calls.length, 0);
  const pointer = { pointerId: 1, button: 0, currentTarget: viewport, stopImmediatePropagation() {} };
  handlers.get("pointerdown")({ ...pointer, target: oldLayer });
  assert.equal(captured, 1);
  hits = [layer(owner.key), layer(used.key), layer(sibling.key)];
  art = { contains: (entry) => hits.includes(entry) };
  handlers.get("pointerup")({ ...pointer, target: viewport });
  const click = { detail: 1, target: { closest: () => null }, stopPropagation() {}, preventDefault() { this.defaultPrevented = true; } };
  handlers.get("click")(click);
  assert.equal(click.defaultPrevented, true);
  assert.equal(attributes.get("aria-pressed"), "false");
  assert.equal(classes.size, 0);
  assert.equal(state.activeKey, owner.key);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].slice(0, 4), [state.current, owner.key, "relation", owner.children[0]]);
  assert.deepEqual({ ...calls[0][4] }, { target: "new-sibling", sidePair: "right-right,bottom-bottom" });
});

test("the multi-selection Inspector stages mixed object edits in selection order with a single undo", () => {
  const xml = `<component size="1200,800"><displayList>
    <image id="divider" name="Divider" xy="622,120" size="1002,20"/>
    <image id="overlay" name="overlayTitle" xy="621,119" size="771,19"/>
    <graph id="shape" name="demoGraph" alpha=".6" xy="0,80" size="70,60">
      <relation target="overlay" sidePair="left-left"/>
    </graph>
    <group id="group" name="groupOnly" xy="280,80" size="80,60" advanced="true"/>
    </displayList></component>`;
  const root = parseXml(xml);
  const [divider, overlay, shape, group] = root.children[0].children;
  const controls = new Map();
  const state = {
    current: { root }, selectedKeys: new Set([overlay.key, group.key, shape.key, divider.key]),
    busy: false, opening: false, editable: () => true, isCanvasEdit: () => true,
    draft: new Map(), inserts: new Map(), draftUndo: [], draftRedo: [], previewResult: undefined,
    updateDraft() {}, renderTree() {}, renderInspector() {}, listItemDrafts: () => [],
    t: (_tr, en) => en, titleOf: (node) => node.attrs.name, displayType: (type) => type, typeOf: (node) => node.tag,
    section: (title, rows) => ({title, rows}), detailList: (details) => details,
    showInspectorPanels(_target, panels) { state.panels = panels; },
    propertyInput(_node, attribute, write, context) {
      const row = { write: (value, baseline) => write(attribute, value, baseline), context, querySelector: () => ({}) };
      controls.set(attribute, row);
      return row;
    },
    geometrySourceValue, numericResizeEdits, groupFlag, objectLocked: () => false,
  };
  runInNewContext([
    section("const child = (node, name)", "const controllerEdits"),
    section("function draftSourceNode(", "function rootWithFields("),
    section("function prepareSet(", "let componentPropertySequence"),
    section("function draftState(", "function clearDraft("),
    section("function inspectorSizeEdits(", "function setInspectorSize("),
    section("function renderMultiSelectionInspector(", "function renderInspector("),
  ].join("\n"), state);
  state.renderMultiSelectionInspector({}, root);
  assert.equal(state.panels.length, 2);
  assert.equal(controls.get("name").write("audit#"), true);
  assert.equal(state.draftUndo.length, 1);
  assert.equal(state.draftUndo[0].draft.size, 0);
  const renamed = parseXml(applyXmlOperations(xml, [...state.draft.values()])).children[0].children;
  assert.deepEqual(renamed.map(({ attrs }) => [attrs.id, attrs.name]),
    [["divider", "audit3"], ["overlay", "audit0"], ["shape", "audit2"], ["group", "groupOnly"]]);
  assert.equal(renamed[2].children[0].attrs.target, "overlay");

  const alpha = controls.get("alpha");
  assert.equal(alpha.context.numberPreview("alpha", ".35").length, 3);
  assert.equal(state.draft.size, 3);
  assert.equal(alpha.write(".35"), true);
  assert.equal(state.draftUndo.length, 2);
  ({ draft: state.draft, inserts: state.inserts } = state.draftUndo.pop());
  assert.equal([...state.draft.values()].some(({attribute}) => attribute === "alpha"), false);

  const saved = () => parseXml(applyXmlOperations(xml, [...state.draft.values()])).children[0].children.map(({ attrs }) => attrs);
  const position = controls.get("xy");
  assert.equal(position.write("100,119", "621,119"), true);
  assert.deepEqual(saved().map(({ xy }) => xy), ["100,120", "100,119", "100,80", "280,80"]);
  assert.equal(position.write("100,75", "100,119"), true);
  assert.deepEqual(saved().map(({ xy }) => xy), ["100,75", "100,75", "100,75", "280,80"]);
  assert.equal(controls.get("size").write("72,19", "771,19"), true);
  assert.deepEqual(saved().map(({ size }) => size), ["72,20", "72,19", "72,60", "80,60"]);
  assert.equal(controls.get("visible").write("false"), true);
  assert.deepEqual(saved().map(({ visible }) => visible), ["false", "false", "false", "false"]);
  assert.equal(controls.get("touchable").write("false"), true);
  assert.deepEqual(saved().map(({ touchable }) => touchable), [undefined, undefined, "false", undefined]);
  state.objectLocked = (id) => id === "shape";
  assert.equal(position.write("200,75", "100,75"), false);
  assert.deepEqual(saved().map(({ xy }) => xy), ["100,75", "100,75", "100,75", "280,80"]);

  state.selectedKeys = new Set([divider.key, overlay.key]);
  assert.equal(alpha.write(".5"), false);
  state.editable = () => false;
  state.renderMultiSelectionInspector({}, root);
  assert.equal(controls.get("name").context.fieldEditable, false);
  assert.equal(controls.get("name").write("new#"), false);
});

test("Skeleton Info resets only the draft geometry and saves validated settings to the registered package entry", async () => {
  const resource = { kind: "spine", id: "rig", path: "assets_mobile/Fairy/images/rig.json", name: "rig.json" };
  const root = parseXml('<branchDescription><resources><spine id="rig" name="rig.json" anchor="-4,20" width="40" height="30"/></resources></branchDescription>');
  const [node] = root.children[0].children;
  const requests = [];
  let opened, accepted;
  const state = {
    t: (_tr, en) => en, editable: () => true, isCanvasEdit: () => true,
    workspace: { id: "fixture", revision: 8 }, current: null, busy: false, historicalRevision: null,
    fieldSequence: 0, fieldLabels, sourceChoices, skeletonSourceDimensions, skeletonSourceFormat,
    readSkeletonSourceFile: () => '{"skeleton":{"x":-10,"y":-20,"width":45.7,"height":32.2}}',
    child: (node, name) => node.children.find(({ tag }) => tag === name),
    assetUrl: (path) => path, apiPath: (path) => path, setBusy() {}, browserUUID: () => "edit",
    async json(path, body) {
      requests.push({ path, body: body && JSON.parse(JSON.stringify(body)) });
      return path === "/component" ? { root, hash: "registry", revision: 8 } : { applied: true, revision: 9, files: [] };
    },
    acceptResourceEdit(_id, result) { accepted = result; },
    element: () => ({ children: [], isConnected: true, validity: { valid: true },
      append(...children) { this.children.push(...children); }, setAttribute() {} }),
    field: (label, control) => ({ label, control, isConnected: true }),
    options: (entries, value) => ({ entries, value }),
    inspectorCheckbox: (label, checked, enabled, click) => ({ label, checked, enabled, click }),
    button: (label, click) => ({ label, click }),
    dialog(_title, controls) { opened = controls; },
    $: () => ({ close() {} }),
    status(message) { assert.fail(message); },
  };
  // apiPath retains the exact registry path for the read without changing the handler test route.
  state.apiPath = (path, query) => {
    if (path === "/component") assert.equal(query.path, "assets_mobile/Fairy/package_branch.xml");
    return path;
  };
  runInNewContext(section("async function openSkeletonSource(", "function updateBackLink("), state);
  const open = async () => {
    await state.openSkeletonSource(resource);
    const [shader, size, anchor, alpha, , actions] = opened;
    return { shader: shader.control, size: size.control.children.map((slot) => slot.children[1]),
      anchor: anchor.control.children.map((slot) => slot.children[1]), alpha: alpha.children[0],
      save: actions.children[0], reset: actions.children[1] };
  };
  const first = await open();
  assert.deepEqual(first.anchor.map(({ value }) => value), ["0", "20"]);
  first.shader.value = "FairyGUI/Image";
  first.alpha.click(false);
  await first.save.click();
  assert.deepEqual(requests[1].body.files[0], { path: "assets_mobile/Fairy/package_branch.xml", hash: "registry", operations: [
    { type: "set", key: node.key, attribute: "shader", value: "FairyGUI/Image" },
    { type: "set", key: node.key, attribute: "pma", value: "false" },
  ] });
  assert.equal(accepted.baseRevision, 8);

  const second = await open();
  await second.reset.click();
  assert.equal(requests.length, 3);
  assert.deepEqual([...second.size, ...second.anchor].map(({ value }) => value), ["45", "32", "35", "12"]);
  await second.save.click();
  assert.deepEqual(requests[3].body.files[0].operations.map(({ attribute, value }) => [attribute, value]),
    [["width", "45"], ["height", "32"], ["anchor", "35,12"]]);
});

test("text, image and shape inspectors present their native groups and stage XML attributes", () => {
  const xml = [
    '<component><displayList>',
    '<text id="input" input="true" prompt="Set Password" maxLength="60" password="true" strokeColor="#102030"/>',
    '<image id="divider" name="Divider" fillMethod="hz" fillAmount="56" flip="hz"/>',
    '</displayList></component>',
  ].join("");
  const [input, image] = parseXml(xml).children[0].children;
  const state = {
    groupFlag, fieldLabels, textStyleFields, textLayoutFields, textInputFields,
    imageBrightnessColor, imageBrightnessValue, imageFlipAxis, imageFillFieldEnabled, imageFillFields,
    t: (_tr, en) => en, displayType: (type) => type,
    document: { createTextNode: (text) => text },
    element: (tag, className) => ({
      tag, className, children: [],
      append(...children) { this.children.push(...children); },
      addEventListener(event, callback) { this[event] = callback; },
    }),
    button: (label, click) => ({ label, click }),
    propertyInput: (node, name, change, context) => ({ name, value: node.attrs[name], change, enabled: context.fieldEditable !== false }),
    section: (title, children) => ({ title, children }),
    dialog(title, children) { opened = { title, children }; },
    bindNumberEdit(_inputs, edit) { brightnessEdit = edit; },
    field: (label, control) => ({ label, control }), enableNumberScrub() {}, renderInspector() {},
    effectiveRoot() {}, findNode: () => image,
  };
  let opened;
  let brightnessEdit;
  runInNewContext(section("function inspectorCheckbox(", "function renderInspector("), state);
  const operations = [];
  const update = (node) => (attribute, value) => operations.push({ type: "set", key: node.key, attribute, value });
  const [textGroup, effects] = state.textInspectorPanels(input, "InputText", "Text input", update(input), {}, true);
  assert.equal(textGroup.children[0].name, "text");
  assert.deepEqual(Array.from(textGroup.children.slice(2), (row) => row.name),
    ["font", "fontSize", "color", "leading", "letterSpacing", "autoSize", "align", "vAlign"]);
  const [ubb, , , , , , , , settings] = textGroup.children[1].children;
  ubb.children[0].checked = true;
  ubb.children[0].change();
  settings.click();
  assert.deepEqual(Array.from(opened.children[0].children, (row) => row.name),
    ["maxLength", "password", "restrict", "keyboardType", "prompt"]);
  assert.equal(opened.children[0].children[0].value, "60");
  assert.equal(effects.children[1].enabled, true);
  assert.equal(effects.children[4].enabled, false);
  const stroke = effects.children[0].children[0].children[0];
  stroke.checked = false;
  stroke.change();

  const imagePanel = state.imageInspectorPanel(image, update(image), {}, true);
  const [color, brightness, flip, method, origin, clockwise, amount] = imagePanel.children;
  assert.equal(color.name, "color");
  assert.equal(brightness.control.value, "255");
  assert.equal(method.value, "hz");
  assert.equal(origin.enabled, true);
  assert.equal(clockwise.enabled, false);
  assert.equal(amount.value, "56");
  const [horizontal, vertical] = flip.children[1].children.map((row) => row.children[0]);
  assert.equal(horizontal.checked, true);
  assert.equal(vertical.checked, false);
  vertical.checked = true;
  vertical.change();
  brightnessEdit.write("204");

  const changed = parseXml(applyXmlOperations(xml, operations)).children[0].children;
  assert.deepEqual(changed[0].attrs, { id: "input", input: "true", prompt: "Set Password", maxLength: "60", password: "true", ubb: "true" });
  assert.deepEqual(changed[1].attrs,
    { id: "divider", name: "Divider", fillMethod: "hz", fillAmount: "56", flip: "both", color: "#cccccc" });
  assert.equal(imageBrightnessValue("#80cCcCcC"), 204);
  assert.equal(imageBrightnessValue("#4ca76f"), 255);
  assert.equal(imageBrightnessColor(256), null);
  assert.equal(imageFillFieldEnabled("none", "fillAmount"), true);
  assert.equal(imageFillFieldEnabled("none", "fillClockwise"), true);
  assert.equal(imageFillFieldEnabled("radial90", "fillClockwise"), true);
  assert.deepEqual(graphInspectorFields(), ["type"]);
  assert.deepEqual(graphInspectorFields("rect"), ["type", "lineSize", "lineColor", "fillColor", "corner"]);
  assert.deepEqual(graphInspectorFields("regular_polygon").slice(-3), ["sides", "startAngle", "distances"]);
});

test("component custom property controls stage native declarations and independently reset instance overrides", async () => {
  const xml = `<component><displayList><component id="base" name="base" src="wrap">
    <property target="body.caption" propertyId="0" value="Old"/>
  </component></displayList></component>`;
  const component = parseXml(xml);
  const wrapper = parseXml(`<component><displayList><component id="body" name="body" src="child">
    <property target="caption" propertyId="0" value="Inside instance"/>
  </component><component id="memberLabel" name="memberLabel" src="label"/>
  </displayList><customProperty target="body.caption" propertyId="0" label="Title"/>
  <customProperty target="body.icon" propertyId="1"/><customProperty target="memberLabel" propertyId="0"/></component>`);
  const inner = parseXml(`<component><displayList><text name="caption" text="Template title"/>
    <loader name="icon" url="ui://fixture1initial"/>
  </displayList></component>`);
  const namedLabel = parseXml(`<component extention="Label"><displayList><text name="title" text="Template label"/></displayList>
    <Label/></component>`);
  const componentNodes = new Map([["wrap", wrapper], ["child", inner], ["label", namedLabel]]);
  function element(tag, _class, textContent) {
    return { tag, textContent, children: [], isConnected: true, events: {},
      setAttribute(name, value) { this[name] = value; },
      addEventListener(name, fn) { this.events[name] = fn; },
      append(...children) { this.children.push(...children); },
    };
  }
  const state = {
    current: { root: component, revision: 1 }, draft: new Map(), inserts: new Map(), draftUndo: [], draftRedo: [], geometrySourceValue,
    opening: false, busy: false, editable: () => true, isCanvasEdit: () => true, structuredClone,
    t: (_tr, en) => en, updateDraft() {}, refreshControllerTree() {}, renderInspector() {},
    referencedComponent: ({ attrs: { src } }) => ({ kind: "component", path: src }),
    loadComponent: async (path) => ({ root: componentNodes.get(path) }),
    resourceFromUrl: (value) => ({ name: value }), pickResource() {},
    element, button: (label, click) => ({ label, click }),
    section: (title, children) => ({ title, children }), field: (label, control) => ({ label, control }),
  };
  runInNewContext([
    section("const child = (node, name)", "function clearDraft("),
    section("function escapeXml(", "function assetUrl("),
    section("function customPropertyTypes(", "function exportedControllerSection("),
  ].join("\n"), state);

  const instance = () => state.effectiveRoot(false).children[0].children[0];
  assert.equal(state.stageComponentProperty(state.current, component.key, "customProperty", undefined,
    { target: "base.body.caption", propertyId: "0", label: "Member title" }), true);
  assert.equal(state.stageComponentProperty(state.current, component.key, "customProperty", undefined,
    { target: "base.body.icon", propertyId: "1" }), true);
  const label = state.effectiveRoot(false).children.find(({ tag }) => tag === "customProperty");
  assert.equal(state.stageComponentProperty(state.current, component.key, "customProperty", label,
    { ...label.attrs, label: "Updated member title" }), true);

  const dev = { path: "wrap", kind: "component" };
  const panel = state.customPropertyInstance(instance(), dev, true);
  await new Promise(setImmediate);
  assert.equal(panel.hidden, false);
  const [title, icon] = panel.children[0].children;
  assert.equal(title.label, "Title");
  const [hasTitle, titleInput] = title.control.children;
  assert.equal(hasTitle.checked, true);
  assert.equal(titleInput.value, "Old");
  titleInput.value = "New & translated";
  titleInput.events.change();
  const [hasIcon, iconInput] = icon.control.children;
  assert.equal(hasIcon.checked, false);
  assert.equal(iconInput.disabled, true);
  hasIcon.checked = true;
  hasIcon.events.change();
  let saved = parseXml(applyXmlOperations(xml, state.pendingOperations()));
  assert.deepEqual(saved.children.filter(({ tag }) => tag === "customProperty").map(({ attrs }) => attrs), [
    { target: "base.body.caption", propertyId: "0", label: "Updated member title" },
    { target: "base.body.icon", propertyId: "1" },
  ]);
  assert.deepEqual(saved.children[0].children[0].children.map(({ attrs }) => attrs.value), ["New & translated", "ui://fixture1initial"]);

  const reloaded = state.customPropertyInstance(instance(), dev, true);
  await new Promise(setImmediate);
  const enabled = reloaded.children[0].children[0].control.children[0];
  enabled.checked = false;
  enabled.events.change();
  saved = parseXml(applyXmlOperations(xml, state.pendingOperations()));
  assert.deepEqual(saved.children[0].children[0].children.map(({ attrs }) => attrs.value), ["ui://fixture1initial"]);
  const inherited = state.customPropertyInstance(instance(), dev, true);
  await new Promise(setImmediate);
  assert.equal(inherited.children[0].children[0].control.children[1].value, "Inside instance");
  const [hasLabel, labelInput] = inherited.children[0].children[2].control.children;
  assert.equal(labelInput.value, "Template label");
  const previous = state.draftUndo.at(-1);
  Object.assign(state, previous);
  assert.equal(instance().children[0].attrs.value, "New & translated");
  hasLabel.checked = true;
  hasLabel.events.change();
  assert.equal(instance().children.find(({ attrs }) => attrs.target === "memberLabel").attrs.value, "Template label");
});

test("text inspector saves native flags and clears them when switched off", () => {
  const inspector = propertyInspector();
  const xml = '<component><displayList><text id="caption" text="HP {bonus=250}"/></displayList></component>';
  let node = parseXml(xml).children[0].children[0];
  const operations = [];
  const input = (name) => inspector.propertyInput(node, name,
    (attribute, value) => operations.push({ type: "set", key: node.key, attribute, value }), {}).control;
  for (const name of textSourceFlags) {
    const control = input(name);
    assert.equal(control.value, "false");
    control.pick("true");
  }
  const changed = applyXmlOperations(xml, operations.splice(0));
  node = parseXml(changed).children[0].children[0];
  for (const name of textSourceFlags) {
    const control = input(name);
    assert.equal(control.value, "true");
    control.pick("false");
  }
  assert.ok(operations.every(({ value }) => value === null));
  assert.equal(applyXmlOperations(changed, operations), xml);
});

test("text spacing inspector uses FairyGUI integer input and shows inherited defaults", () => {
  const inspector = propertyInspector();
  for (const [tag, attribute, value] of [["text", "leading", "3"], ["richtext", "letterSpacing", "0"], ["inputtext", "letterSpacing", "0"]]) {
    const node = parseXml(`<${tag}/>`);
    const { control } = inspector.propertyInput(node, attribute, () => assert.fail("Reading defaults must preserve the source"), {});
    assert.equal(control.value, value);
    assert.equal(control.type, "number");
    assert.equal(control.step, "1");
    assert.equal(control.min, "-2147483648");
    assert.equal(control.max, "2147483647");
  }
});

test("Image blend inspector offers native modes and preserves an imported value until edited", () => {
  const inspector = propertyInspector();
  const node = parseXml('<image id="overlay" blend="erase"/>');
  const choices = fieldChoices(node, "blend");
  assert.deepEqual(choices, [
    ["normal", "Normal"], ["none", "None"], ["add", "Add"], ["multiply", "Multiply"], ["screen", "Screen"],
  ]);
  const changes = [];
  const { control } = inspector.propertyInput(node, "blend", (attribute, value) => changes.push([attribute, value]), {});
  assert.equal(control.value, "erase");
  control.pick("erase");
  assert.deepEqual(changes, []);
  control.pick("multiply");
  assert.deepEqual(changes, [["blend", "multiply"]]);
});

test("Loader and component Inspector controls write the FairyGUI source names and defaults", () => {
  const inspector = propertyInspector();
  const source = '<component extension="Label" size="80,40"><displayList><loader id="image" url="authoredUrl"/><loader3d id="skeleton"/></displayList></component>';
  const root = parseXml(source);
  const [image, skeleton] = root.children[0].children;
  const operations = [];
  const input = (node, attribute) => inspector.propertyInput(node, attribute, (name, value) => {
    operations.push({ type: "set", key: node.key, attribute: name, value });
  }, {}).control;
  const auto = input(skeleton, "autoSize");
  assert.equal(auto.value, "false");
  auto.pick("true");
  input(image, "clearOnPublish").pick("true");
  assert.equal(input(image, "fillAmount").max, "100");
  assert.equal(input(root, "designImageAlpha").value, "50");
  input(root, "extention").pick("ProgressBar");
  const changed = parseXml(applyXmlOperations(source, operations));
  assert.equal(changed.attrs.extension, "ProgressBar");
  assert.equal(changed.attrs.extention, undefined);
  assert.equal(changed.children[0].children[0].attrs.url, "authoredUrl");
  assert.equal(changed.children[0].children[0].attrs.clearOnPublish, "true");
  assert.equal(changed.children[0].children[1].attrs.autoSize, "true");
});

test("range Inspector previews and writes Value within the native interval", () => {
  for (const type of ["Slider", "ProgressBar"]) {
    const editor = propertyInspector();
    const source = `<component><displayList><component id="range">
      <${type} value="50" min="20" max="80"/>
    </component></displayList></component>`;
    const root = parseXml(source);
    const [instance] = root.children[0].children;
    const [metadata] = instance.children;
    const draft = new Map();
    const history = [];
    let numberEdit;
    Object.assign(editor, {
      initialRangeValues, invalidNumber: Symbol(), current: { root }, draft, inserts: new Map(), findNode: () => metadata,
      draftState: () => new Map(draft), recordDraft: (before) => history.push(before),
      prepareSet(key, attribute, value) {
        draft.set(key + ":" + attribute, { type: "set", key, attribute, value });
        return true;
      },
      bindNumberEdit(_inputs, edit) { numberEdit = edit; return { refresh() {} }; },
    });
    runInNewContext(section("function rangeInstanceFields(", "function openComboBoxItems("), editor);
    const rangeEditor = editor.editRangeInstance(instance, metadata, type);
    const field = editor.propertyInput(metadata, "value", rangeEditor.write, {
      rangeEditor, extensionPart: "instance", numberPreview: rangeEditor.edits,
    }).control;
    assert.deepEqual([field.min, field.max, field.value], ["20", "80", "50"]);

    field.value = "1";
    field.validity = { rangeUnderflow: true };
    const live = numberEdit.normalize(numberEdit.read());
    assert.equal(live, "20");
    assert.equal(field.value, "1", "the partial input stays editable");
    assert.equal(numberEdit.preview(live)[0].value, "20");
    assert.equal(draft.size, 0);
    assert.equal(rangeEditor.write("value", "10"), true);
    rangeEditor.sync();
    assert.equal(field.value, "20");
    assert.equal(history.length, 1);

    assert.equal(rangeEditor.write("min", "30"), true);
    rangeEditor.sync();
    assert.deepEqual([field.min, field.value], ["30", "20"], "changing a bound preserves the existing value");
    assert.equal(rangeEditor.write("value", "100"), true);
    assert.equal(rangeEditor.write("max", "65"), true);
    const saved = parseXml(applyXmlOperations(source, [...draft.values()]));
    assert.deepEqual(saved.children[0].children[0].children[0].attrs, { value: "65", min: "30", max: "65" });
  }
});

test("Loader fill inspector reads and clears native defaults while keeping existing scaling", () => {
  const inspector = propertyInspector();
  let numberEdit;
  inspector.bindNumberEdit = (_inputs, edit) => { numberEdit = edit; return {}; };
  const source = `<component><displayList>
    <loader id="n124_90wy" name="overlayBg" xy="587,-270" pivot="0,0.5" size="944,1620" aspect="true" url="ui://lag0n0nudc9at1hb" fill="scaleFree"/>
  </displayList></component>`;
  let xml = source;
  const render = (attribute) => {
    const node = parseXml(xml).children[0].children[0];
    return inspector.propertyInput(node, attribute, (name, value) => {
      xml = applyXmlOperations(xml, [{ type: "set", key: node.key, attribute: name, value }]);
    }, { fieldEditable: imageFillFieldEnabled(node.attrs.fillMethod, attribute) });
  };
  assert.equal(render("fillOrigin").control.value, "0");
  assert.equal(render("fillAmount").control.value, "100");
  assert.equal(xml, source);

  render("fillMethod").control.pick("radial90");
  assert.equal(render("fillOrigin").control.value, "0");
  render("fillOrigin").control.pick("3");
  render("fillAmount");
  numberEdit.write("47.5");
  assert.deepEqual(parseXml(xml).children[0].children[0].attrs, {
    ...parseXml(source).children[0].children[0].attrs, fillMethod: "radial90", fillOrigin: "3", fillAmount: "47.5",
  });
  assert.equal(render("fillOrigin").control.value, "3");
  assert.equal(render("fillAmount").control.value, "47.5");
  render("fillOrigin").reset();
  render("fillAmount").reset();
  assert.equal(render("fillOrigin").control.value, "0");
  assert.equal(render("fillAmount").control.value, "100");
  render("fillMethod").reset();
  assert.equal(xml, source);
});

test("Loader fill inspector interprets imported method aliases without rewriting them", () => {
  for (const [method, originCount, clockwise] of [["1", 2, false], [" Vertical ", 2, false], ["3", 4, true], ["5", 4, true]]) {
    const node = parseXml(`<loader fillMethod="${method}"/>`);
    const options = fieldChoices(node, "fillOrigin");
    assert.equal(options.length, originCount);
    assert.equal(options[0][0], "0");
    assert.equal(imageFillFieldEnabled(node.attrs.fillMethod, "fillClockwise"), clockwise);
    assert.equal(node.attrs.fillMethod, method);
  }
});

test("list inspector shows inherited fitting and edits scroll bar options independently", () => {
  const inspector = propertyInspector();
  const changes = [];
  for (const [attributes, expected] of [
    ["", "true"], ['layout="row" autoItemSize="false"', "false"],
    ['layout="pagination"', "false"], ['layout="flow_hz" autoItemSize="true"', "true"],
    ['autoResizeItem="false"', "false"], ['autoResizeItem="false" autoItemSize="true"', "true"],
  ]) {
    const list = parseXml(`<list ${attributes}/>`);
    const input = inspector.propertyInput(list, "autoItemSize", () => assert.fail("Displaying the option must not change the XML"), {});
    assert.equal(input.control.value, expected);
  }
  const legacy = parseXml('<list autoResizeItem="false"/>');
  inspector.propertyInput(legacy, "autoItemSize", (attribute, value) => changes.push([attribute, value]), {}).control.pick("true");

  const scroll = (flags, label) => inspector.scrollMotionFields(
    parseXml(`<list scrollBarFlags="${flags}"/>`), (...args) => changes.push(args), true
  ).find((field) => field.label === label).control;
  const demand = "Show bar only on overflow";
  const floating = "Scroll bar overlays content";
  const other = 8192 | 16 | 64;
  assert.equal(scroll(other | 4 | 1024, demand).value, "true");
  assert.equal(scroll(other | 4, floating).value, "false");
  scroll(other | 4 | 1024, demand).pick("false");
  scroll(other | 4, floating).pick("true");
  scroll(1024, floating).pick("false");
  assert.deepEqual(changes, [
    ["autoResizeItem", "true"],
    ["scrollBarFlags", String(other | 1024)],
    ["scrollBarFlags", String(other | 4 | 1024)],
    ["scrollBarFlags", null],
  ]);
});

test("list inspector gates counts, apex and paging independently without changing authored settings", () => {
  const modes = {
    column: ["lineGap"], row: ["colGap"],
    flow_hz: ["lineItemCount", "lineGap", "colGap"], flow_vt: ["lineItemCount", "lineGap", "colGap"],
    pagination: ["lineItemCount2", "lineItemCount", "lineGap", "colGap"],
  };
  for (const [layout, fields] of Object.entries(modes)) {
    assert.deepEqual(listPropertyFields({ layout }).slice(0, 1 + fields.length), ["layout", ...fields]);
  }
  const attrs = { layout: "pagination", overflow: "scroll", pageController: "GuildPage", renderOrder: "arch", apex: "2" };
  assert.deepEqual(listPropertyFields(attrs), ["layout", "lineItemCount2", "lineItemCount", "lineGap", "colGap",
    "align", "vAlign", "overflow", "renderOrder", "apex", "selectionMode", "selectionController", "margin", "treeView", "defaultItem"]);
  assert.equal(listPropertyFields({ ...attrs, scrollBarFlags: "8" }).includes("pageController"), true);
  assert.equal(listPropertyFields({ ...attrs, overflow: "hidden", scrollBarFlags: "8" }).includes("pageController"), false);
  assert.equal(listPropertyFields({ ...attrs, renderOrder: "descent" }).includes("apex"), false);
  assert.equal(attrs.pageController, "GuildPage");
  assert.equal(attrs.apex, "2");
});

test("list overflow changes direction and clipping in one edit and preserves dormant list settings", () => {
  const inspector = propertyInspector();
  const xml = '<list layout="flow_hz" scrollBarFlags="1032" pageController="Page"/>';
  const node = parseXml(xml);
  const operations = [];
  let accepted = 0;
  Object.assign(inspector, {
    draftState: () => [...operations],
    prepareSet: (key, attribute, value) => { operations.push({ type: "set", key, attribute, value }); return true; },
    recordDraft: (before) => { assert.equal(before.length, 0); accepted++; },
  });
  inspector.listOverflowField(node, true).control.pick("scroll:both");
  assert.deepEqual(operations.map(({ attribute, value }) => [attribute, value]), [["overflow", "scroll"], ["scroll", "both"]]);
  assert.equal(accepted, 1);
  const scrolling = parseXml(applyXmlOperations(xml, operations));
  assert.equal(scrolling.attrs.scrollBarFlags, "1032");
  assert.equal(scrolling.attrs.pageController, "Page");
  operations.length = 0;
  inspector.listOverflowField(scrolling, true).control.pick("hidden");
  assert.deepEqual(operations.map(({ attribute, value }) => [attribute, value]), [["overflow", "hidden"]]);
});

test("scroll inspector round-trips clipping bits and inherited touch without disturbing other bits", () => {
  const inspector = propertyInspector();
  const existing = 8192 | 8 | 16 | 1024;
  const changes = [];
  const options = Object.fromEntries(inspector.scrollMotionFields(parseXml(`<list scrollBarFlags="${existing}"/>`),
    (attribute, value) => changes.push([attribute, value]), true).map(({ label, control }) => [label, control]));
  for (const [label, bit] of [["Place vertical bar at left", 1], ["Disable clipping", 512], ["Do not clip margins", 2048]]) {
    assert.equal(options[label].value, "false");
    options[label].pick("true");
    assert.deepEqual(changes.pop(), ["scrollBarFlags", String(existing | bit)]);
  }
  assert.equal(options["Bounce at edges"].value, "");
  options["Drag content"].pick("");
  assert.deepEqual(changes.pop(), ["scrollBarFlags", String(existing & ~16)]);
});

test("advanced group exposes only the active gap and an enabled main child index", () => {
  const inspector = propertyInspector();
  const normal = parseXml('<group layout="hz" mainGridIndex="3"/>');
  const free = parseXml('<group advanced="true"/>');
  const horizontal = parseXml('<group advanced="true" layout="hz"/>');
  const vertical = parseXml('<group advanced="true" layout="vt" mainGridIndex="3"/>');
  assert.deepEqual(Array.from(inspector.groupPropertyFields(normal.attrs)), []);
  assert.deepEqual(Array.from(inspector.groupPropertyFields(free.attrs)), ["layout"]);
  assert.deepEqual(Array.from(inspector.groupPropertyFields(horizontal.attrs)),
    ["layout", "colGap", "excludeInvisibles", "autoSizeDisabled", "mainGridIndex"]);
  assert.deepEqual(Array.from(inspector.groupPropertyFields(vertical.attrs)),
    ["layout", "lineGap", "excludeInvisibles", "autoSizeDisabled", "mainGridIndex"]);
  const changes = [];
  const fields = (node) => inspector.groupMainChildField(node, (...edit) => changes.push(edit), {}, true);
  const [off] = fields(horizontal);
  assert.equal(fields(horizontal).length, 1);
  assert.equal(off.control.value, "false");
  off.control.pick("true");
  const [on, index] = fields(vertical);
  assert.equal(on.control.value, "true");
  assert.equal(index.control.value, "3");
  on.control.pick("false");
  assert.deepEqual(changes, [["mainGridIndex", "0"], ["mainGridIndex", null]]);
});

function editor(root, renderPreview) {
  const current = { path: "sample.xml", revision: 22, root };
  const noop = () => {};
  const element = { querySelector: () => null };
  const state = {
    current, workspace: {}, catalog: {}, draft: new Map(), inserts: new Map(), editing: true, playSession: undefined,
    openComponents: new Map(), historicalRevision: null, loadComponent: noop,
    drag: undefined, numberEdit: undefined, controllerPreviewOwner: undefined, controllerPreviewTimer: 0,
    numberFrame: 0, numberPreviewPending: false, playbackFrame: 0, renderId: 0,
    controllerChangeOwner: undefined, controllerChanges: [], pages: new Map(), stripMode: "", lastLivePaint: undefined,
    previewRendering: false, previewResult: undefined, selectedKeys: new Set(), groupScope: undefined, timeline: undefined,
    dimensions: [], editorOverflow: [], diagnostics: [], previewFit: false, locale: "en", safeArea: {},
    showListItemDraft, controllerPatch, geometrySourceValue, structuredClone, renderPreview, matrixPreviewRoot, matrixInstance: undefined,
    isCanvasEdit: () => state.editing,
    canvasLayoutOptions: () => ({ pages: state.pages }), $: () => element,
    assetUrl: noop, selectCanvasNode: noop, openCanvasReference: noop, queueLiveCanvas: noop, queueLiveMotion: noop,
    clearTimeout: noop, cancelAnimationFrame: noop, queuePlaybackFrame: noop,
    advancePreviewPositions: noop, canvasNotes: { position: noop },
    queueControllerPreview: noop,
    updateCanvasTools: noop, paintSelection: noop, paintObjectViews: noop, renderStates: noop,
    syncInstanceControllerFields: noop, shareGesture: noop, updateInspectorDetails: noop,
    applyZoom: noop, restoreCanvasOrigin: noop, updateWarnings: noop, t: (_tr, en) => en,
  };
  runInNewContext(drawCode, state);
  return state;
}

test("a matrix popup renders and publishes with the owner without entering its editable draft", async () => {
  const root = parseXml('<component size="200,100"><displayList><text id="label" text="Saved"/></displayList></component>');
  const display = root.children[0], label = display.children[0], rendered = [];
  const state = editor(root, async ({ component }) => {
    rendered.push(component.root.children[0].children);
    return { committed: true, elements: [], size: [200, 100], diagnostics: [] };
  });
  state.matrixInstance = { tag: "component", key: display.key + ":matrix_popup",
    attrs: { id: "matrix_popup", src: "popup" }, children: [] };
  state.draft.set(label.key + ":text", { type: "set", key: label.key, attribute: "text", value: "Draft" });
  await state.drawPreview();
  assert.deepEqual(rendered[0].map(({ attrs }) => attrs.id), ["label", "matrix_popup"]);
  assert.equal(rendered[0][0].attrs.text, "Draft");
  assert.deepEqual(Array.from(state.lastLivePaint.root.children[0].children, ({ attrs }) => attrs.id), ["label", "matrix_popup"]);
  assert.equal(display.children.length, 1);
  assert.equal(state.effectiveRoot().children[0].children.length, 1);
  assert.equal(state.draft.size, 1);
  state.matrixInstance = undefined;
  await state.drawPreview();
  assert.equal(rendered[1].length, 1);
});

test("owner renders read a matching open template draft without replacing the saved snapshot", async () => {
  const owner = parseXml('<component size="200,100"><displayList><component src="foo" id="child"/></displayList></component>');
  const templateRoot = parseXml('<component size="40,20"><displayList><text text="Saved" id="name"/></displayList></component>');
  const [label] = templateRoot.children[0].children;
  const path = "assets/Test/Child.xml";
  const template = { path, hash: "same-source", revision: 22, root: templateRoot };
  const seen = [];
  const state = editor(owner, async ({ loadComponent }) => {
    const child = await loadComponent(path);
    assert.equal(await loadComponent(path), child);
    seen.push(child);
    return { committed: true, elements: [], size: [200, 100], diagnostics: [] };
  });
  state.loadComponent = async () => template;
  const view = { hash: template.hash, revision: 21, draft: new Map([[label.key, {
    type: "set", key: label.key, attribute: "text", value: "Draft",
  }]]), inserts: new Map() };
  state.openComponents.set(path, view);
  await state.drawPreview();
  await state.drawPreview();
  assert.equal(seen[0], seen[1], "a stable draft must reuse its resolved template");
  assert.equal(seen[0].root.children[0].children[0].attrs.text, "Draft");
  assert.equal(state.lastLivePaint.templateDrafts[0][2].children[0].children[0].attrs.text, "Draft");
  assert.equal(templateRoot.children[0].children[0].attrs.text, "Saved");
  state.openComponents.set(path, { ...view, hash: "conflict" });
  assert.equal(await state.previewComponentLoader(22)(path), template);
  state.openComponents.set(path, view);
  state.historicalRevision = 21;
  assert.equal(await state.previewComponentLoader(21)(path), template);
});

test("published roots survive Play motion and are replaced only by a successful structural draw", async () => {
  const root = parseXml('<component size="200,100"><displayList><graph id="shape" xy="10,20"/></displayList></component>');
  const [shape] = root.children[0].children;
  const attempts = [];
  let committed = true;
  const state = editor(root, async ({ component }) => {
    attempts.push(component.root);
    return { committed, size: [200, 100], elements: [] };
  });
  state.editing = false;
  state.playSession = { token: Symbol(), events: [] };
  state.draft.set("shape", { type: "set", key: shape.key, attribute: "xy", value: "25,35" });
  assert.equal(await state.drawPreview(), true, state.$("canvas-message").textContent);
  const first = state.lastLivePaint;
  assert.notEqual(first.sourceRoot, root);
  assert.equal(await state.drawPreview({ motionFrame: true }), true);
  assert.equal(attempts.at(-1), first.sourceRoot);
  assert.equal(state.lastLivePaint.root, first.root);

  state.draft.set("shape", { type: "set", key: shape.key, attribute: "xy", value: "60,40" });
  committed = false;
  await state.drawPreview();
  assert.equal(state.lastLivePaint.root, first.root);
  committed = true;
  assert.equal(await state.drawPreview(), true);
  const next = state.lastLivePaint;
  assert.equal(next.root.children[0].children[0].attrs.xy, "60,40");
  assert.equal(first.root.children[0].children[0].attrs.xy, "25,35");
  assert.equal(await state.drawPreview({ motionFrame: true }), true);
  assert.equal(state.lastLivePaint.root, next.root);

  state.playSession = { token: Symbol(), events: [] };
  const count = attempts.length;
  assert.equal(await state.drawPreview({ motionFrame: true }), true);
  assert.equal(attempts.length, count + 1);
  assert.equal(state.lastLivePaint.playToken, state.playSession.token);
  assert.equal(state.lastLivePaint.sourceRoot, next.sourceRoot);
});

test("editor preserves committed handlers during in-place motion and renders new runtime events normally", async () => {
  const root = parseXml('<component size="200,100"><displayList><graph id="shape" xy="10,20"/></displayList></component>');
  const attempts = [];
  const state = editor(root, async ({ options }) => {
    attempts.push([options.motionEvents.length, state.timeline?.time]);
    return { committed: true, size: [200, 100], elements: [] };
  });
  const token = Symbol();
  state.editing = false;
  state.playSession = { token, events: [] };
  assert.equal(await state.drawPreview(), true);
  const { renderId, previewResult } = state;
  let publishes = 0, samples = 0, notePositions = 0;
  state.queueLiveCanvas = () => publishes++;
  state.queueLiveMotion = () => samples++;
  state.canvasNotes.position = () => notePositions++;
  state.advancePreviewPositions = (mount, sourceRoot, session) => {
    assert.equal(mount, state.$("scene"));
    assert.equal(sourceRoot, root);
    assert.equal(session, token);
    return previewResult;
  };
  assert.equal(await state.drawPreview({ motionFrame: true }), true);
  assert.equal(state.renderId, renderId);
  assert.equal(state.previewResult, previewResult);
  assert.deepEqual([publishes, samples, notePositions], [0, 1, 1]);
  assert.deepEqual(attempts, [[0, undefined]]);
  state.playSession.events.push({ actions: [] });
  assert.equal(await state.drawPreview({ motionFrame: true }), true);
  assert.deepEqual(attempts, [[0, undefined], [1, undefined]]);
  assert.equal(state.playSession.events.length, 0);
  assert.deepEqual([publishes, samples], [1, 1]);
  state.timeline = { name: "move", time: 0.5 };
  assert.equal(await state.drawPreview({ motionFrame: true }), true);
  assert.deepEqual(attempts.at(-1), [0, 0.5]);
  assert.deepEqual([publishes, samples], [2, 1]);
});

test("preview reuses the saved source for redraws and applies pending edits in order", async () => {
  const root = parseXml(`<component size="200,100"><displayList>
    <graph id="shape" xy="10,20"/><graph id="obsolete"/>
    <list id="options"><item title="First"/></list>
  </displayList><controller name="mode" pages="0,First,1,Second"/></component>`);
  const before = structuredClone(root);
  const [display, controller] = root.children;
  const [shape, obsolete, list] = display.children;
  const rendered = [];
  const state = editor(root, async ({ component }) => { rendered.push(component.root); return { committed: false }; });

  async function draw(options) {
    const count = rendered.length;
    await state.drawPreview(options);
    assert.equal(rendered.length, count + 1);
    return rendered.at(-1);
  }

  assert.equal(await draw(), root);
  assert.equal(await draw({ motionFrame: true }), root);
  const number = { key: shape.key, attribute: "xy", value: "40,50" };
  state.numberEdit = { owner: state.current, operations: [number] };
  assert.equal((await draw({ numberFrame: true })).children[0].children[0].attrs.xy, "40,50");
  number.value = "41,50";
  assert.equal((await draw({ numberFrame: true })).children[0].children[0].attrs.xy, "41,50");
  number.value = "40,50";
  state.editing = false;
  state.playSession = { token: Symbol(), events: [] };
  assert.equal(await draw(), root);
  state.editing = true;
  state.playSession = undefined;

  state.inserts.set(shape.key, { key: shape.key, tag: "relation", attrs: { sidePair: "left-left" } });
  assert.equal((await draw()).children[0].children[0].children[0].tag, "relation");
  const rows = readListItems(list);
  rows[0].attrs.title = "Updated";
  state.draft.set("shape", { type: "set", ...number, value: "25,35" });
  state.draft.set("list", { type: "listItems", key: list.key, rows });
  state.draft.set("obsolete", { type: "remove", key: obsolete.key });
  state.draft.set("controller", { type: "controller", edit: { type: "update", key: controller.key, attrs: { name: "layout" } } });

  const resized = parseXml('<component size="300,150"/>');
  assert.equal(await draw({ resizing: { root: resized } }), resized);
  const latest = await draw();
  assert.deepEqual(latest.children[0].children.map(({ attrs }) => attrs.id), ["shape", "options"]);
  assert.equal(latest.children[0].children[0].attrs.xy, "40,50");
  assert.equal(latest.children[0].children[1].children[0].attrs.title, "Updated");
  assert.equal(latest.children[1].attrs.name, "layout");
  state.numberEdit.operations = [];
  const committedDraft = await draw();
  assert.equal(committedDraft.children[0].children[0].attrs.xy, "25,35");
  assert.equal(await draw(), committedDraft);
  assert.ok(Object.isFrozen(committedDraft.children[0].children[0].attrs));
  const previous = state.draft.get("shape");
  state.draft.set("shape", { ...previous, value: "26,35" });
  const next = await draw();
  assert.notEqual(next, committedDraft);
  assert.equal(next.children[0].children[0].attrs.xy, "26,35");
  assert.equal(committedDraft.children[0].children[0].attrs.xy, "25,35");
  state.draft.clear();
  state.inserts.clear();
  assert.equal(await draw(), root);
  assert.deepEqual(root, before);
});

test("Inspector resizes aspect-locked Loaders and Graphs with valid FairyGUI pixel tuples", () => {
  const xml = '<component size="400,300"><displayList>' +
    '<loader id="icon" xy="-3,5" size="76,75" pivot="0.5,0" aspect="true"/>' +
    '<graph id="mask" size="2880,1620" aspect="true"><gearXY pages="0,1" values="-3,4,.015,.02|-"/>' +
    '<gearSize pages="0,1" values="80,50,1.25,1.275|-"/></graph></displayList></component>';
  const state = editor(parseXml(xml), () => {});
  let number;
  function element() {
    return { children: [], dataset: {}, validity: { valid: true },
      append(...children) { this.children.push(...children); }, setAttribute() {} };
  }
  Object.assign(state, { element, numericLiteral, numericResizeEdits, roundToEven,
    document: { activeElement: null }, editable: () => true, opening: false, busy: false, fieldSequence: 0,
    field: (_label, control) => control, enableNumberScrub() {}, renderInspector() {}, recordDraft() {},
    draftState: () => ({}), bindNumberEdit(_inputs, methods) { number = methods; return {}; },
  });
  runInNewContext(section("function prepareSet(", "let componentPropertySequence") +
    section("function tupleInput(", "function setInspectorPivot(") +
    section("const intrinsicSizeTags", "function updateInspectorDetails("), state);
  const [loader, graph] = state.current.root.children[0].children;
  function changeWidth(source, width) {
    const node = state.findNode(state.effectiveRoot(), source.key);
    const { size } = node.attrs;
    state.tupleInput("Size", tupleFields.size, size, (next, baseline) => state.setInspectorSize(node, next, baseline), null, true,
      { aspectRatio: (basis) => state.lockedInspectorAspect(state.current, node.key, basis) });
    const encoded = number.normalize(width + "," + size.split(",")[1], 0, size);
    assert.equal(number.write(encoded, size), true);
    return state.findNode(state.effectiveRoot(), node.key).attrs.size;
  }
  assert.equal(changeWidth(loader, 100), "100,99");
  assert.equal(changeWidth(loader, 500), "500,493");
  assert.equal(changeWidth(graph, 3200), "3200,1800");
  assert.equal(state.prepareSet(graph.key, "restrictSize", "25.5,0,10.9,0", undefined, false), true);
  assert.equal(state.prepareSet(graph.children[0].key, "values", "-3,4,.015,.02|-12.9,8.9,-.046153846,.05", undefined, false), true);
  assert.equal(state.prepareSet(graph.children[1].key, "values", "80,50,1.25,1.275|90.75,51.9,0.5,1.28", undefined, false), true);
  const temporary = state.rootWithFields(true, [{ key: graph.key, attribute: "xy", value: "-7.75,3.8" }]);
  assert.equal(state.findNode(temporary, graph.key).attrs.xy, "-7,3");
  const saved = parseXml(applyXmlOperations(xml, [...state.draft.values()]));
  const [changedLoader, changedGraph] = saved.children[0].children;
  assert.equal(changedLoader.attrs.xy, "-215,5");
  assert.equal(changedLoader.attrs.size, "500,493");
  assert.equal(changedGraph.attrs.restrictSize, "25,0,10,0");
  assert.equal(changedGraph.children[0].attrs.values, "-3,4,.015,.02|-12,8,-.046153846,.05");
  assert.equal(changedGraph.children[1].attrs.values, "80,50,1.25,1.275|90,51,0.5,1.28");
});

test("resize paints the approved layout once and never publishes the uncorrected or cancelled layout", async () => {
  const root = parseXml('<component size="200,100"><displayList><graph id="shape" xy="40,20" size="20,10"/></displayList></component>');
  const [shape] = root.children[0].children;
  function preview(tree, layoutShift = 0) {
    const { attrs } = tree.children[0].children[0];
    const [sourceX, y] = attrs.xy.split(",").map(Number);
    const [width, height] = attrs.size.split(",").map(Number);
    const x = sourceX + (width === 20 ? 0 : layoutShift);
    return { sourceSize: [200, 100], controllers: [], elements: [{
      key: shape.key, id: "shape", bounds: { x, y, width, height },
      editTransform: { matrix: [1, 0, 0, 1, x, y], owner: [1, 0, 0, 1], placement: [1, 1] },
    }] };
  }
  for (const [fixed, cancel, layoutShift, attempted, painted] of [
    [[0, 0], false, 0, ["40,20"], ["40,20"]],
    [[1, 0], false, 0, ["30,20"], ["30,20"]],
    [[1, 0], false, 5, ["30,20", "40,20", "25,20"], ["25,20"]],
    [[1, 0], true, 0, ["30,20"], []],
  ]) {
    const starting = preview(root);
    const drag = { root, preview: starting, item: starting.elements[0] };
    const calls = [], frames = [];
    const state = editor(root, () => assert.fail("drag must use the visible renderer"));
    Object.assign(state, { drag, arrangementEdits, resizeAnchorDelta, opening: false, editable: () => true, objectLocked: () => false,
      async drawPreview({ resizing }) {
        const { attrs } = resizing.root.children[0].children[0];
        calls.push(attrs.xy);
        if (cancel) state.drag = null;
        const approved = resizing.approveLayout?.(preview(resizing.root, layoutShift)) !== false;
        if (approved) frames.push(attrs.xy);
        return approved;
      },
    });
    drag.owner = state.current;
    runInNewContext(section("function resizeIsCurrent(", "function paintResizePreview("), state);
    const geometry = { extent: [30.7, 10], fixed, origin: [-10.7 * fixed[0], 0] };
    await state.projectResize(drag, geometry, true);
    assert.deepEqual(calls, attempted);
    assert.deepEqual(frames, painted);
    assert.equal(drag.projection?.geometry, cancel ? undefined : geometry);
    if (layoutShift) {
      calls.length = 0;
      await state.projectResize(drag, geometry, true);
      assert.deepEqual(calls, ["40,20", "25,20"], "once rejected, prediction is bypassed for the rest of the drag");
    }
  }
});

test("finishing a resize reuses painted artwork only for the same committed source", async () => {
  const root = parseXml('<component size="200,100"><displayList><graph id="shape" size="20,10"/></displayList></component>');
  const [shape] = root.children[0].children;
  const result = { committed: true, size: [200, 100], elements: [] };
  const rendered = [];
  const state = editor(root, async ({ component }) => { rendered.push(component.root); return result; });
  Object.assign(state, { locale: "en", safeArea: { mode: "device" }, paintGroupScope() {}, paintResizePreview() {} });
  const painted = structuredClone(root);
  painted.children[0].children[0].attrs.size = "30,10";
  await state.drawPreview({ resizing: { root: painted } });
  assert.equal(rendered.length, 1);

  const edit = { type: "set", key: shape.key, attribute: "size" };
  state.draft.set("shape", { ...edit, value: "30,10" });
  assert.equal(await state.drawPreview({ paintedResize: result, viewOrigin: [15, 30] }), true);
  assert.equal(rendered.length, 1);
  assert.equal(state.previewResult, result);

  state.previewRendering = true;
  await state.drawPreview({ paintedResize: result, viewOrigin: [15, 30] });
  assert.equal(rendered.length, 2, "an in-flight preview must be superseded by a real render");

  state.draft.set("shape", { ...edit, value: "31,10" });
  await state.drawPreview({ paintedResize: result, viewOrigin: [15, 30] });
  assert.equal(rendered.length, 3);
  assert.equal(rendered.at(-1).children[0].children[0].attrs.size, "31,10");
});

test("resize samples that resolve to the same XML and anchor reuse the committed artwork", async () => {
  const root = parseXml('<component size="200,100"><displayList><graph id="shape" xy="40,20" size="20,10"/></displayList></component>');
  const [shape] = root.children[0].children;
  const measure = tree => {
    const { attrs } = tree.children[0].children[0];
    const [x, y] = attrs.xy.split(",").map(Number);
    const [width, height] = attrs.size.split(",").map(Number);
    return { sourceSize: [200, 100], controllers: [], elements: [{ key: shape.key, id: "shape", bounds: { x, y, width, height },
      editTransform: { matrix: [1, 0, 0, 1, x, y], owner: [1, 0, 0, 1], placement: [1, 1] } }] };
  };
  const initial = measure(root);
  const drag = { root, preview: initial, item: initial.elements[0] };
  const state = editor(root, () => assert.fail("only the visible renderer is needed"));
  const renders = [], outlines = [];
  let layouts = 0;
  const art = { append() {} };
  Object.assign(state, { drag, previewResult: initial, arrangementEdits, resizeAnchorDelta, activeKey: null,
    opening: false, editable: () => true, objectLocked: () => false, $: () => ({ querySelector: () => art }),
    applyZoom() { layouts++; }, restoreCanvasOrigin() {}, updateInspectorDetails() {},
    renderResizeHandles(_layer, matrix, extent) { outlines.push([matrix[4], ...extent]); },
    async drawPreview({ resizing }) {
      renders.push(resizing.root.children[0].children[0].attrs);
      const measured = measure(resizing.root);
      if (resizing.approveLayout?.(measured) === false) return false;
      state.previewResult = measured;
      state.paintResizePreview(drag, measured, resizing.input);
      return true;
    },
  });
  drag.owner = state.current;
  runInNewContext(section("function resizeIsCurrent(", "function paintResizeFrame("), state);
  const sample = (width, anchor = 1) => ({ extent: [width, 10], fixed: [anchor, 0], origin: [(20 - width) * anchor, 0] });
  for (const width of [30.1, 30.2, 30.3]) {
    drag.geometry = sample(width);
    const projection = await state.projectResize(drag, drag.geometry, true);
    assert.equal(projection.geometry, drag.geometry);
    assert.equal(drag.paintedProjection, projection);
  }
  assert.equal(renders.length, 1);
  assert.equal(layouts, 1);
  assert.deepEqual(outlines, [[30, 30, 10], [30, 30, 10], [30, 30, 10]]);

  state.drag = null;
  const released = await state.projectResize(drag, sample(30.4));
  assert.equal(drag.paintedProjection, released);
  assert.equal(released.root.children[0].children[0].attrs.size, "30,10");
  assert.equal(renders.length, 1);

  state.drag = drag;
  drag.geometry = sample(30.4, 0);
  await state.projectResize(drag, drag.geometry, true);
  assert.equal(renders.length, 2, "a different fixed anchor requires a new paint");
  assert.equal(renders[1].xy, "40,20");
  drag.geometry = sample(31.2, 0);
  await state.projectResize(drag, drag.geometry, true);
  assert.equal(renders.length, 3, "a different XML size requires a new paint");
  assert.equal(renders[2].size, "31,10");
});

test("resize starts in the pointer frame and coalesces moves during an in-flight layout", async () => {
  const first = { extent: [30, 10] }, middle = { extent: [40, 10] }, latest = { extent: [50, 10] };
  const drag = { geometry: first };
  const calls = [], frames = [];
  let finish;
  const state = {
    drag, resizeIsCurrent: () => true,
    requestAnimationFrame(callback) { return frames.push(callback); },
    projectResize(_state, geometry) { calls.push(geometry); return new Promise((resolve) => { finish = resolve; }); },
  };
  runInNewContext(section("function paintResizeFrame(", "async function commitResize("), state);
  state.paintResizeFrame(drag);
  assert.deepEqual(calls, [first]);
  assert.equal(frames.length, 0);
  drag.geometry = middle;
  state.paintResizeFrame(drag);
  drag.geometry = latest;
  state.paintResizeFrame(drag);
  finish();
  await drag.running;
  assert.equal(frames.length, 1);
  frames.shift()();
  assert.deepEqual(calls, [first, latest]);
  state.drag = null;
  drag.geometry = middle;
  finish();
  await drag.running;
  assert.equal(frames.length, 0);
});

test("live canvas publication coalesces updates through the paint and reads the latest state", () => {
  const frames = [], tasks = [], published = [];
  let selection = "first";
  const editor = {
    requestAnimationFrame: (callback) => frames.push(callback),
    setTimeout: (callback) => tasks.push(callback),
    publishLiveCanvas: () => published.push(selection),
  };
  runInNewContext("let pendingLiveFrame;\n" + section("function queueLiveCanvas(", "function shareGesture("), editor);
  editor.queueLiveCanvas();
  editor.queueLiveCanvas();
  assert.equal(frames.length, 1);
  frames.shift()();
  assert.equal(tasks.length, 1);
  assert.equal(published.length, 0);
  selection = "latest";
  editor.queueLiveCanvas();
  assert.equal(frames.length, 0);
  tasks.shift()();
  assert.deepEqual(published, ["latest"]);
  editor.queueLiveCanvas();
  assert.equal(frames.length, 1);
});

test("controller preview starts on the next task and replays in-flight choices in one ordered render", async () => {
  const root = parseXml(`<component><controller name="mode" pages="0,Home,1,Details,2,Confirm">
    <action type="play_transition" fromPage="1" toPage="2" transition="confirm"/>
    <action type="play_transition" fromPage="2" toPage="0" transition="return"/>
    <action type="play_transition" fromPage="0" toPage="1" transition="open"/>
  </controller></component>`);
  let resolved = controllerState(root, new Map(), "");
  const batches = [];
  let complete;
  const state = editor(root, ({ component, options }) => {
    resolved = controllerState(component.root, options.pages, "", resolved.state, resolved.inputs,
      undefined, {}, options.controllerSteps);
    batches.push({ pages: resolved.pageChanges.get("mode"), transitions: resolved.actions.map(({ transition }) => transition) });
    return new Promise((resolve) => { complete = () => resolve({ committed: true }); });
  });
  const timers = new Map();
  let handle = 0;
  state.setTimeout = (callback, delay) => {
    assert.equal(delay, 0);
    timers.set(++handle, callback);
    return handle;
  };
  state.clearTimeout = (id) => timers.delete(id);
  function choose(id) {
    state.selectControllerPage("mode", id);
    state.controllerPreviewOwner = state.current;
    state.queueControllerPreview();
  }
  function runTimer() {
    assert.equal(timers.size, 1);
    const [[id, callback]] = timers;
    timers.delete(id);
    callback();
  }

  choose("1");
  choose("2");
  assert.equal(batches.length, 0);
  runTimer();
  assert.deepEqual(batches, [{ pages: ["1", "2"], transitions: ["open", "confirm"] }]);
  choose("0");
  choose("1");
  assert.equal(timers.size, 0);
  complete();
  await new Promise(setImmediate);
  runTimer();
  assert.deepEqual(batches[1], { pages: ["0", "1"], transitions: ["return", "open"] });
  complete();
  await new Promise(setImmediate);
  assert.equal(timers.size, 0);
  assert.equal(state.controllerChanges.length, 0);
});

test("Enter opens the selected list item's own template when its canvas list has focus", () => {
  const root = parseXml(`<component><displayList>
    <list id="quests" defaultItem="ui://testquest">
      <item name="mainQuests" url="ui://testheading"/>
      <relation target="" sidePair="width-width"/>
    </list>
    <component id="other" src="other"/>
  </displayList></component>`);
  const [list, other] = buildCanvasGroups(root).display.children;
  const [item, relation] = list.children;
  const opened = [];
  let keyboard;
  const state = {
    window: { addEventListener: (_type, callback, capture) => { if (capture) keyboard = callback; } },
    canvasLiveView: { followedCanvas: () => false }, document: { querySelector: () => null },
    current: { root }, busy: false, opening: false, playSession: null, polygonEdit: null,
    nudgeOffsets: new Map(), $: () => ({ hidden: true }), isCanvasEdit: () => true,
    canvasGroupRoot: () => root, groupScope: undefined, buildCanvasGroups, isTreeList,
    openReference(key) { opened.push(state.findNode(root, key).attrs.url); },
  };
  runInNewContext(section("function findNode(", "const controllerEdits =") +
    section("const sharedViewHasFocus =", "const releaseSpacePan"), state);
  function enter(key, dataset) {
    state.activeKey = key;
    state.selectedKeys = new Set([key]);
    const event = { key: "Enter", target: { closest: (selector) => selector.startsWith("button") ? { dataset } : null },
      preventDefault() { this.defaultPrevented = true; }, stopPropagation() {} };
    keyboard(event);
    return event.defaultPrevented;
  }
  assert.equal(enter(item.key, { fairyKey: list.key }), true);
  assert.equal(enter(item.key, { key: item.key }), true);
  assert.equal(enter(item.key, { fairyKey: other.key }), undefined);
  assert.equal(enter(relation.key, { fairyKey: list.key }), undefined);
  assert.deepEqual(opened, ["ui://testheading", "ui://testheading"]);
});

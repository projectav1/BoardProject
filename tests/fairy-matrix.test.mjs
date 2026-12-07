import assert from "node:assert/strict";
import test from "node:test";
import { parseXml } from "../lib/fairy-project.mjs";
import { createMatrixArtworkImageIndex, installControllerMatrix, matrixArtworkSignature, matrixControllers } from "../widgets/studio/fairy-matrix.mjs";

class Node extends EventTarget {
  constructor(tag = "div") { super(); this.tag = tag; this.children = []; this.value = ""; this.dataset = {}; this.attrs = new Map(); }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
  setAttribute(name, value) { this.attrs.set(name, value); }
  click() { if (!this.disabled) this.dispatchEvent(new Event("click")); }
}
const definition = (count = 3) => parseXml('<component><controller name="state" alias="Screen flow" pages="' +
  Array.from({ length: count }, (_, i) => i + ',State ' + i).join(',') +
  '"/><controller name="other" pages="a,First,b,Second"/><controller name="single" pages="0,Only"/><displayList><controller name="nested" pages="0,A,1,B"/></displayList></component>');
const defaultRoot = () => parseXml('<component><controller name="single" pages="0,Only"/><displayList/></component>');
const resource = (path, id = path) => ({ path, id, packageId: "game", name: path + ".xml" });
const deferred = () => { let resolve; const promise = new Promise(a => { resolve = a; }); return { promise, resolve }; };
const artwork = (id, color = "red", fields = []) => ({ outerHTML: `<svg><defs><clipPath id="fairy-${id}-2"/></defs><g clip-path="url(#fairy-${id}-2)"><use href="#fairy-${id}-2"/><rect fill="${color}"/></g></svg>`, querySelectorAll: () => fields });

function fixture({ root = definition(), loadComponent, profiles = [], resources = [resource("one"), resource("two")], preferredDevice } = {}) {
  const nodes = new Map(), scheduled = [], board = new Node(), cancelled = [];
  const get = id => { if (!nodes.has(id)) nodes.set(id, new Node()); return nodes.get(id); };
  const viewport = { scrollLeft: 0, scrollTop: 0, scrollTo(x, y) { this.scrollLeft = x; this.scrollTop = y; } };
  const context = { workspace: "workspace", packageName: "Game", query: "", revision: 1, branch: "alt", resources,
    preferredDevice, deviceProfiles: profiles.map(name => ({ name })),
    cancelCards: section => cancelled.push(section),
    schedule: (art, resource, options, complete, sceneKey) => scheduled.push({
      art, resource, options, sceneKey, complete: (svg) => complete?.(matrixArtworkSignature(svg)),
    }) };
  let pending;
  const matrix = installControllerMatrix({ document: { getElementById: get, createElement: tag => new Node(tag) }, board, viewport,
    loadComponent: loadComponent ?? (async () => ({ root })),
    editorUrl: (path, view) => '/editor?' + new URLSearchParams({ component: path, matrixView: JSON.stringify(view) }),
    changed: () => { pending = matrix.render(context); } });
  return { get, board, viewport, context, scheduled, cancelled, matrix, render: () => matrix.render(context),
    async click(id) { get(id).click(); await pending; },
    async check(path, checked) {
      const input = get("matrix-components").children.find(label => label.title === path).children[0];
      input.checked = checked; input.dispatchEvent(new Event("change")); await pending;
    },
    changeController(index, value) {
      const select = board.children[index].children[0].children[1].children[1];
      select.value = value; select.dispatchEvent(new Event("change"));
    },
    rows: (index = 0) => board.children[index]?.children[1]?.children ?? [],
    deviceNames: (index = 0, state = 0) => board.children[index].children[1].children[state].children[1].children
      .map(item => item.children[0].children[0].textContent),
  };
}

const originalOption = globalThis.Option;
globalThis.Option = function(text, value) { return Object.assign(new Node("option"), { textContent: text, value }); };
test.after(() => { if (originalOption === undefined) delete globalThis.Option; else globalThis.Option = originalOption; });

test("only root Controllers with multiple native pages are offered", () => {
  assert.deepEqual(matrixControllers(definition()).map(({ name, label, pages }) => [name, label, pages.map(p => p.id)]),
    [["state", "Screen flow", ["0", "1", "2"]], ["other", "other", ["a", "b"]]]);
});

test("all components are selected initially and controllerless components show a Default card", async () => {
  const f = fixture({ profiles: ["Phone"], preferredDevice: "Phone", loadComponent: async path => ({ root: path === "one" ? definition() : defaultRoot() }) });
  await f.render();
  assert.equal(f.board.children.length, 2);
  assert.ok(f.get("matrix-components").children.every(label => label.children[0].checked));
  assert.equal(f.rows(0).length, 3);
  assert.equal(f.rows(1).length, 1);
  assert.equal(f.rows(1)[0].children[0].children[0].textContent, "Default");
  assert.deepEqual(f.scheduled.map(({ resource, options }) => [resource.path, options.pages ? [...options.pages] : null]),
    [["one", [["state", "0"]]], ["one", [["state", "1"]]], ["one", [["state", "2"]]], ["two", null]]);
  const card = new URL(f.rows(1)[0].children[1].children[0].children[0].href, 'https://atolye.example');
  assert.equal(card.searchParams.get('component'), 'two');
  assert.deepEqual(JSON.parse(card.searchParams.get('matrixView')), { controller: null, page: null, device: 'Phone', branch: 'alt' });
});

test("curated cards draw and open the host scene with the selected scenario and device", async () => {
  const target = resource("assign"), host = resource("hud");
  const f = fixture({ resources: [target], profiles: ["Phone"], preferredDevice: "Phone",
    loadComponent: async () => assert.fail("the curated card must not load an independent target preview") });
  const snapshot = { path: host.path, root: parseXml('<component size="1920,1080"/>') };
  f.context.host = host;
  f.context.scenes = async () => [{ name: "Atanabilirler", description: "controllerSegment = Map [0]", resource: host,
    editorPath: host.path, editorView: { scenario: "Atanabilirler", target: target.path },
    options: { component: snapshot, pages: new Map([["controllerSegment", "0"]]) } }];
  await f.render();
  const row = f.rows()[0], card = new URL(row.children[1].children[0].children[0].href, 'https://atolye.example');
  assert.equal(row.children[0].children[0].textContent, "Atanabilirler");
  assert.equal(row.children[0].children[2].textContent, "controllerSegment = Map [0]");
  assert.equal(f.scheduled[0].resource, host);
  assert.equal(f.scheduled[0].options.component, snapshot);
  assert.equal(f.scheduled[0].options.pages.get("controllerSegment"), "0");
  assert.equal(card.searchParams.get("component"), host.path);
  assert.deepEqual(JSON.parse(card.searchParams.get("matrixView")), {
    scenario: "Atanabilirler", target: target.path, device: "Phone", branch: "alt",
  });
});

test("all, clear and individual checkboxes control multiple components independently", async () => {
  const f = fixture({ root: defaultRoot(), resources: [resource("one"), resource("two"), resource("three")] });
  await f.render();
  await f.click("matrix-select-none");
  assert.equal(f.board.children.length, 0);
  assert.ok(f.get("matrix-components").children.every(label => !label.children[0].checked));
  await f.check("one", true);
  await f.check("three", true);
  assert.deepEqual(f.board.children.map(section => section.children[0].children[0].textContent), ["one", "three"]);
  await f.check("one", false);
  assert.equal(f.board.children.length, 1);
  await f.click("matrix-select-all");
  assert.equal(f.board.children.length, 3);
  assert.ok(f.get("matrix-components").children.every(label => label.children[0].checked));
});

test("search preserves selection, branch variants reuse identity and packages retain separate choices", async () => {
  const f = fixture({ root: defaultRoot() });
  await f.render();
  await f.check("one", false);
  f.context.query = "two";
  await f.render();
  assert.equal(f.get("matrix-components").children.length, 1);
  assert.equal(f.get("matrix-components").children[0].children[0].checked, true);
  f.context.query = "";
  f.context.branch = "variant";
  f.context.resources = [resource("variant/one", "one"), resource("variant/two", "two")];
  await f.render();
  assert.deepEqual(f.get("matrix-components").children.map(label => label.children[0].checked), [false, true]);
  f.context.packageName = "Lobby";
  f.context.resources = [resource("lobby")];
  await f.render();
  assert.equal(f.get("matrix-components").children[0].children[0].checked, true);
  await f.click("matrix-select-none");
  f.context.packageName = "Game";
  f.context.resources = [resource("one"), resource("two")];
  await f.render();
  assert.deepEqual(f.get("matrix-components").children.map(label => label.children[0].checked), [false, true]);
  f.context.workspace = "other";
  await f.render();
  assert.ok(f.get("matrix-components").children.every(label => label.children[0].checked));
});

test("a component Controller changes only its section and its card carries the selected state", async () => {
  const f = fixture({ profiles: ["Phone"], preferredDevice: "Phone" });
  await f.render();
  const otherSection = f.board.children[1], before = otherSection.children[1];
  f.scheduled.length = 0;
  f.changeController(0, "other");
  assert.equal(otherSection.children[1], before);
  assert.equal(f.cancelled.length, 1);
  assert.deepEqual(f.scheduled.map(({ resource, options }) => [resource.path, [...options.pages]]),
    [["one", [["other", "a"]]], ["one", [["other", "b"]]]]);
  const card = new URL(f.rows()[1].children[1].children[0].children[0].href, 'https://atolye.example');
  assert.deepEqual(JSON.parse(card.searchParams.get('matrixView')), { controller: 'other', page: 'b', device: 'Phone', branch: 'alt' });
});

test("every selected device stays in the same ordered grid and long state sets are paged", async () => {
  const profiles = Array.from({ length: 9 }, (_, i) => 'Device ' + i);
  const f = fixture({ root: definition(31), profiles, resources: [resource("one")] });
  await f.render();
  f.scheduled.length = 0;
  await f.click("matrix-all-devices");
  assert.deepEqual(f.deviceNames(), profiles);
  assert.equal(f.rows().length, 5);
  assert.equal(f.scheduled.length, 45);
  const controls = f.board.children[0].children[0].children[2];
  f.scheduled.length = 0;
  controls.children[2].click();
  assert.equal(f.scheduled.length, 45);
  assert.equal(f.scheduled[0].options.pages.get('state'), '5');
  assert.deepEqual(f.deviceNames(), profiles);
});

test("component pages and checklist pages bound work independently while retaining all selections", async () => {
  const f = fixture({ root: defaultRoot(), resources: Array.from({ length: 85 }, (_, i) => resource('comp' + i)) });
  await f.render();
  assert.equal(f.board.children.length, 3);
  assert.equal(f.get("matrix-components").children.length, 40);
  const first = f.board.children[0];
  await f.click("matrix-selection-next");
  assert.equal(f.board.children[0], first, 'checklist paging must not redraw previews');
  assert.equal(f.get("matrix-components").children[0].title, 'comp40');
  assert.ok(f.get("matrix-components").children.every(label => label.children[0].checked));
  await f.click("matrix-selection-next");
  assert.equal(f.get("matrix-components").children.length, 5);
  await f.click("matrix-component-next");
  assert.equal(f.board.children.length, 3);
  assert.equal(f.board.children[0].children[0].children[0].textContent, 'comp3');
  f.viewport.scrollTo(70, 30);
  await f.matrix.render(f.context, true);
  assert.deepEqual([f.viewport.scrollLeft, f.viewport.scrollTop], [70, 30]);
});

test("SVG generated IDs normalize while artwork and live input values remain distinct", () => {
  assert.equal(matrixArtworkSignature(artwork(12)), matrixArtworkSignature(artwork(97)));
  assert.notEqual(matrixArtworkSignature(artwork(12)), matrixArtworkSignature(artwork(97, "blue")));
  assert.notEqual(matrixArtworkSignature(artwork(12, "red", [{ value: "A", checked: false, selectedIndex: 0 }])),
    matrixArtworkSignature(artwork(97, "red", [{ value: "B", checked: false, selectedIndex: 0 }])));
});

test("matrix signatures replace repeated inline images with exact ordered references", () => {
  const imageIndex = createMatrixArtworkImageIndex();
  const first = "data:image/png;base64," + "A".repeat(4000);
  const other = "data:image/png;base64," + "B".repeat(4000);
  let reads = 0;
  const svg = (id, left, right, label = "Map") => ({
    get outerHTML() {
      reads++;
      return `<svg aria-label="${label}"><clipPath id="fairy-${id}-1"/><g clip-path="url(#fairy-${id}-1)"><image href="${left}"/><image href="${right}"/></g></svg>`;
    },
  });
  const signature = matrixArtworkSignature(svg(12, first, other), imageIndex);
  assert.equal(reads, 1);
  assert.ok(signature.length < 220);
  assert.equal(matrixArtworkSignature(svg(97, first, other), imageIndex), signature);
  assert.notEqual(matrixArtworkSignature(svg(97, other, first), imageIndex), signature);
  assert.notEqual(matrixArtworkSignature(svg(97, first, first), imageIndex), signature);
  assert.notEqual(matrixArtworkSignature(svg(97, "\u00010;", other), imageIndex), signature);
  assert.notEqual(matrixArtworkSignature(svg(97, first, other, "Quest"), imageIndex), signature);
  assert.equal(imageIndex("A".repeat(24 * 1024 * 1024)), undefined);
  assert.equal(matrixArtworkSignature(svg(97, first, other), imageIndex), signature);
});

test("equal state rows merge only after every device agrees and distinct rows stay visible", async () => {
  const f = fixture({ profiles: ["Phone", "Tablet"], preferredDevice: "Phone", resources: [resource("one")] });
  await f.render();
  f.get("matrix-device").value = "Tablet";
  f.scheduled.length = 0;
  await f.click("matrix-add-device");
  const rows = f.rows();
  assert.equal(f.scheduled[0].sceneKey, f.scheduled[1].sceneKey, "devices share previews within a state");
  assert.notEqual(f.scheduled[0].sceneKey, f.scheduled[2].sceneKey, "states use separate previews");
  f.scheduled[0].complete(artwork(1));
  f.scheduled[1].complete(artwork(2));
  f.scheduled[2].complete(artwork(3));
  assert.equal(rows[1].hidden, false);
  f.scheduled[3].complete(artwork(4));
  assert.equal(rows[1].hidden, true);
  assert.match(rows[0].children[0].children[1].textContent, /State 1 \[1\]/);
  f.scheduled[4].complete(artwork(5));
  f.scheduled[5].complete(artwork(6, "blue"));
  assert.equal(rows[2].hidden, false);
});

test("row equality follows device order and keeps the first authored state when its artwork completes last", async () => {
  const f = fixture({ profiles: ["Phone", "Tablet"], resources: [resource("one")] });
  await f.render();
  f.scheduled.length = 0;
  await f.click("matrix-all-devices");
  const rows = f.rows();
  const complete = (index, color) => f.scheduled[index].complete(artwork(index + 1, color));
  complete(4, "red");
  complete(5, "blue");
  complete(2, "blue");
  complete(3, "red");
  complete(1, "blue");
  assert.equal(rows[2].hidden, false);
  complete(0, "red");
  assert.equal(rows[0].hidden, false);
  assert.equal(rows[1].hidden, false, "matching artwork on different devices does not merge a state");
  assert.equal(rows[2].hidden, true);
  assert.equal(rows[0].children[0].children[1].textContent, "State 2 [2]");
});

test("superseded component loads and callbacks cannot replace the current comparison", async () => {
  const first = deferred();
  const f = fixture({ resources: [resource("one")], loadComponent: () => first.promise });
  const loading = f.render();
  await f.click("matrix-select-none");
  first.resolve({ root: definition() });
  await loading;
  assert.equal(f.board.children.length, 0);
  assert.equal(f.scheduled.length, 0);
  await f.click("matrix-select-all");
  const old = [...f.scheduled], rows = f.rows();
  f.changeController(0, "other");
  old[0].complete(artwork(1)); old[1].complete(artwork(2));
  assert.notEqual(rows[1].hidden, true);
  assert.equal(f.rows().length, 2);
});

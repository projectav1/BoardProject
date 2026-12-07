import assert from "node:assert/strict";
import test from "node:test";
import { parseXml } from "../lib/fairy-project.mjs";
import { applyObservedPreviewScroll, applyPreviewScrollGesture, cancelPreviewRender, controllerKey, previewObservation, refreshPreviewClips, renderPreview, setPreviewClipMounts } from "../widgets/studio/fairy-preview.mjs";
import { dispatchScrollWheel, encodeScrollWheel, scrollRefreshGeometry } from "../widgets/studio/fairy-scroll.mjs";

function element(tag) {
  const attributes = new Map();
  return {
    tag, children: [], dataset: {}, style: { setProperty(name, value) { this[name] = value; } }, listeners: new Map(),
    get id() { return this.getAttribute("id"); },
    get firstElementChild() { return this.children[0]; },
    get childElementCount() { return this.children.length; },
    get isConnected() { return this.parentNode?.isConnected ?? false; },
    setAttribute(name, value) {
      attributes.set(name, String(value));
      if (name === "data-fairy-list-item") this.dataset.fairyListItem = String(value);
    },
    getAttribute(name) { return attributes.get(name) ?? null; },
    hasAttribute(name) { return attributes.has(name); },
    removeAttribute(name) { attributes.delete(name); },
    append(...children) {
      for (const child of children) child.parentNode = this;
      this.children.push(...children);
    },
    prepend(child) { child.parentNode = this; this.children.unshift(child); },
    replaceChildren(...children) {
      for (const child of this.children) child.parentNode = null;
      this.children.length = 0;
      this.append(...children);
    },
    contains(node) { return node === this || this.children.some((child) => child.contains(node)); },
    getScreenCTM() { return null; },
    addEventListener(name, listener) {
      const previous = this.listeners.get(name);
      this.listeners.set(name, previous ? (event) => {
        previous(event);
        listener(event);
      } : listener);
    },
    querySelectorAll() { return []; },
  };
}

function* descendants(node) {
  for (const child of node.children) {
    yield child;
    yield* descendants(child);
  }
}

function position(node) {
  return node.getAttribute("transform").match(/translate\(([-\d.]+) ([-\d.]+)\)/).slice(1).map(Number);
}

function screenMatrix(scale = 1, x = 0, y = 0) {
  return {
    a: scale, b: 0, c: 0, d: scale, e: x, f: y,
    inverse: () => screenMatrix(1 / scale, -x / scale, -y / scale),
    multiply: (other) => screenMatrix(scale * other.a, x + scale * other.e, y + scale * other.f),
  };
}

const regular = [[36, 20], [31, 17], [40, 21], [22, 17], [47, 18]];
const fractional = [[49.2, 15.25], [46.75, 17.5], [22.25, 14.5], [68.2, 17.25], [39, 19], [45, 14]];

function createMount(view) {
  const mount = Object.assign(element("div"), { ownerDocument: {
    defaultView: view, createElement: () => ({ getContext: () => null }), createElementNS: (_ns, tag) => element(tag),
  } });
  if (view) Object.defineProperty(mount, "isConnected", { value: true });
  return mount;
}

function frameClock() {
  let time = 0;
  let sequence = 0;
  const pending = new Map();
  const timers = new Map();
  const present = () => {
    for (const [id, draw] of [...pending]) if (pending.delete(id)) draw(time);
  };
  return {
    view: Object.assign(new EventTarget(), {
      performance: { now: () => time },
      requestAnimationFrame(draw) {
        const id = ++sequence;
        pending.set(id, draw);
        return id;
      },
      cancelAnimationFrame(id) { pending.delete(id); },
      setTimeout(callback, delay) {
        const id = ++sequence;
        timers.set(id, { callback, deadline: time + delay });
        return id;
      },
      clearTimeout(id) { timers.delete(id); },
      MutationObserver: class { observe() {} },
    }),
    get pending() { return pending.size; },
    present,
    advance(next) {
      time = next;
      for (const [id, { callback, deadline }] of [...timers]) if (deadline <= time && timers.delete(id)) callback();
      present();
    },
  };
}

test("component ScrollPane keeps hidden and scaled children in native content extents", async () => {
  const cases = [
    ["hidden", 'xy="150,160" size="40,30" visible="false"', [90, 90], [90, 90]],
    ["mirrored", 'xy="150,160" size="40,30" scale="-2,-3"', [0, 0], [0, 0]],
    ["anchored", 'xy="150,160" size="40,30" scale="2,3" pivot="0.5,0.25" anchor="true"', [130, 150], [90, 128]],
    ["fractional", 'xy="100.25,101.4" size="20.3,30.2"', [21, 32], [21, 32]],
    ["half units", 'xy="100.25,100.75" size="20.25,30.75"', [21, 32], [20, 32]],
    ["margin", 'xy="150,160" size="40,30" visible="false"', [100, 98], [100, 98], [4, 5]],
  ];
  for (const [name, attrs, editor, published, origin = [0, 0]] of cases) {
    const margin = name === "margin" ? 'margin="5,3,4,6"' : "";
    const component = { path: "page.xml", root: parseXml(`<component size="100,100" overflow="scroll" scroll="both"
      scrollBarFlags="128" scrollBar="hidden" ${margin}><displayList>
      <graph id="child" type="rect" ${attrs}/>
    </displayList></component>`) };
    for (const [engine, limit] of [[undefined, editor], ["Unity", published]]) {
      const mount = createMount();
      const result = await renderPreview({ mount, component, catalog: { engine }, options: {
        onInteraction() {}, observation: { scroll: [["root:component", [999, 999]]] },
      } });
      assert.equal(result.committed, true);
      assert.deepEqual(result.diagnostics, []);
      const viewport = [...descendants(mount)].find((node) => node.getAttribute("data-fairy-scroll-gesture") === "root:component");
      assert.ok(viewport, name);
      assert.deepEqual(position(viewport.children.at(-1)), origin.map((start, axis) => start - limit[axis]),
        `${name}, ${engine ?? "Editor"}`);
    }
  }
});

test("Play relayouts the refresh header during a bounded pull and removes it after rebound", async () => {
  const clock = frameClock();
  const mount = createMount(clock.view);
  mount.ownerDocument.createElementNS = (_namespace, tag) => Object.assign(element(tag), { ownerDocument: mount.ownerDocument });
  const indicator = { path: "header.xml", root: parseXml('<component size="60,50" restrictSize="0,0,0,32">' +
    '<controller name="stage" pages="0,Home,1,Editor" selected="1"/><displayList>' +
    '<graph id="corner" xy="40,30" size="10,10" type="rect" lineSize="0">' +
    '<gearDisplay controller="stage" pages="0"/><relation target="" sidePair="right-right,bottom-bottom"/></graph>' +
    '</displayList></component>') };
  const component = { path: "page.xml", root: parseXml('<component size="100,80" overflow="scroll" scrollBar="hidden" margin="5,5,10,6" ' +
    'ptrRes="ui://refresh0head,"><displayList><graph id="body" size="40,40" type="rect"/></displayList></component>') };
  const resources = [{ packageId: "refresh0", id: "head", path: indicator.path, kind: "component" }];
  const renders = [];
  const draw = (target, options = {}) => renderPreview({ mount: target, component, catalog: { engine: "Unity", resources },
    loadComponent: async (path) => { renders.push(path); return indicator; }, assetUrl: () => "", options });

  await draw(mount);
  assert.deepEqual(renders, [], "Edit does not instantiate Play refresh components");
  await draw(mount, { onInteraction() {}, playSession: Symbol() });
  assert.deepEqual(renders, ["header.xml"]);
  const stage = mount.firstElementChild;
  const viewport = [...descendants(stage)].find(node => node.getAttribute("data-fairy-scroll-gesture") === "root:component");
  const header = [...descendants(viewport)].find(node => node.getAttribute("data-fairy-scroll-refresh") === "header");
  assert.equal(header.getAttribute("display"), "none");
  assert.ok(viewport.hasAttribute("clip-path"));
  assert.equal(header.parentNode.firstElementChild, header, "refresh paints behind content inside the mask");
  stage.getScreenCTM = viewport.getScreenCTM = () => screenMatrix();
  const relay = (phase, y, t) => applyPreviewScrollGesture(mount, {
    key: "root:component", origin: "test", value: { id: 1, phase, samples: [[30, y, t]], ...(phase === "start" && { touch: false }) },
  });
  relay("start", 20, 0);
  assert.equal(relay("move", 100, 35), true);
  await new Promise(setImmediate);
  assert.equal(header.getAttribute("display"), null);
  assert.deepEqual(position(header), [10, 5]);
  assert.equal(header.firstElementChild.getAttribute("viewBox"), "0 0 84 32");
  const shape = [...descendants(header)].find(node => node.tag === "rect" && node.getAttribute("width") === "10");
  assert.ok(shape, "the dependent component is redrawn");
  assert.deepEqual(position(shape.parentNode), [64, 12], "right and bottom Relations use the stretched dimensions");

  relay("end", 100, 35);
  clock.advance(500);
  assert.equal(header.getAttribute("display"), "none");
  const playSession = Symbol();
  await draw(mount, { playSession, onInteraction() {}, observation: { scroll: [] } });
  assert.equal(applyObservedPreviewScroll(mount, component.root, playSession, [["root:component", [0, -20]]]), undefined);
  assert.deepEqual(scrollRefreshGeometry(1, [0, 40], [84, 70], [40, 25], [0, 0]),
    [null, { start: 45, size: 25 }], "a short list pins its footer to the exposed bottom region");
  assert.deepEqual(scrollRefreshGeometry(0, [130, -12], [70, 84], [180, 25], [110, 0]),
    [null, { start: 50, size: 20 }], "a horizontal footer uses only the horizontal offset");
});

async function fixture({
  sizes = regular, columns = 2, rows, fit = false, overflow = "", options = {}, mount = createMount(), nested = false,
  outerScroll = false, layout = "pagination", engine, view = [118, 68], gaps = [5, 6], paintRows = false,
} = {}) {
  const resources = sizes.map((_, index) => ({
    packageId: "listtest", packageName: "Test", id: "item" + index,
    path: "assets/Test/Item" + index + ".xml", name: "Item" + index + ".xml", kind: "component",
  }));
  const templates = new Map(resources.map(({ path }, index) => [
    path, { path, root: parseXml(`<component size="${sizes[index]}"><displayList>${paintRows ?
      `<graph id="paint" size="${sizes[index]}" type="rect" lineSize="0" fillColor="#987abc"><relation target="" sidePair="width-width,height-height"/></graph>` : ""
    }</displayList></component>`) },
  ]));
  const listComponent = { path: "assets/Test/Pagination.xml", root: parseXml(`<component size="400,240">
    <controller name="page" pages="0,One,1,Two,2,Three" selected="1" homePageType="specific" homePage="1"/>
    <displayList>
      <list id="list" size="${view}" layout="${layout}" lineItemCount="${columns}"
        ${layout === "flow_vt" && rows === undefined ? "" : `lineItemCount2="${rows ?? 1}"`}
        margin="3,5,7,11" colGap="${gaps[0]}" lineGap="${gaps[1]}" align="center" vAlign="bottom"
        autoItemSize="${fit}" pageController="page" ${overflow}>
        ${resources.map(({ packageId, id }) => `<item url="ui://${packageId}${id}"/>`).join("")}
      </list>
    </displayList>
  </component>`) };
  const horizontalOuter = outerScroll === "horizontal";
  const outerOverflow = typeof outerScroll === "string" ? `overflow="scroll" scroll="${outerScroll}" scrollBarFlags="384"`
    : outerScroll ? 'overflow="scroll"' : "";
  const component = nested ? { path: "assets/Test/Container.xml", root: parseXml(`<component size="400,240" ${outerOverflow}>
    <displayList><component id="pager" src="pagination"/>
      ${outerScroll ? `<graph id="footer" xy="${horizontalOuter ? "1600,0" : "0,800"}" size="4,4" type="rect"/>` : ""}
    </displayList>
  </component>`) } : listComponent;
  if (nested) {
    resources.push({ packageId: "listtest", packageName: "Test", id: "pagination", name: "Pagination.xml",
      path: listComponent.path, kind: "component" });
    templates.set(listComponent.path, listComponent);
  }
  const result = await renderPreview({ mount, component, catalog: { resources, engine },
    loadComponent: (path) => templates.get(path), onSelect() {}, onOpen() {}, options });
  assert.equal(result.committed, true);
  assert.deepEqual(result.diagnostics, []);
  return [...descendants(mount)];
}

function rowBoxes(artwork) {
  return artwork.filter((node) => node.hasAttribute("data-fairy-list-item")).map((row) => [
    ...position(row), Number(row.children[0].getAttribute("width")), Number(row.children[0].getAttribute("height")),
  ].map((value) => Number(value.toFixed(4))));
}

function paintedListRows(artwork) {
  return artwork.filter((node) => node.getAttribute("fill") === "rgba(152,122,188,1)").map((paint) => {
    let x = 0, y = 0;
    for (let node = paint; node; node = node.parentNode) {
      if (!node.getAttribute("transform")?.startsWith("translate(")) continue;
      const [tx, ty] = position(node);
      x += tx;
      y += ty;
    }
    return [x, y, Number(paint.getAttribute("width")), Number(paint.getAttribute("height"))];
  });
}

function scrollContent(artwork) {
  const pane = artwork.find((node) => node.getAttribute("data-fairy-scroll") === "horizontal");
  assert.ok(pane);
  return pane.children.at(-1);
}

test("Safe Area applies to list rows and real component children while preserving Loader content", async () => {
  const children = `customData='{"safeArea":0,"applyToChildren":true}'`;
  const template = { path: "assets/Test/Row.xml", root: parseXml(`<component size="30,20"><displayList>
    <graph id="ink" type="rect" xy="4,5" size="8,10" lineSize="0" fillColor="#119922"/>
  </displayList></component>`) };
  const catalog = { engine: "Unity", resources: [{ path: template.path, packageId: "listtest", packageName: "Test",
    id: "row", name: "Row.xml", kind: "component" }] };
  const component = { path: "assets/Test/SafeArea.xml", root: parseXml(`<component size="100,100"><displayList>
    <list id="list" xy="0,0" size="60,30" layout="column" overflow="scroll" scrollBar="visible" margin="2,0,3,0" align="center"
      defaultItem="ui://listtestrow" autoItemSize="false" ${children}><item/><item/></list>
    <loader id="loader" xy="0,60" size="30,20" url="ui://listtestrow" ${children}/>
    <component id="instance" xy="60,60" src="row" ${children}/>
  </displayList></component>`) };
  for (const playing of [false, true]) {
    const mount = createMount();
    async function draw(safeArea) {
      const result = await renderPreview({ mount, component, catalog, loadComponent: () => template, onSelect() {}, onOpen() {},
        options: { safeArea, ...(playing && { onInteraction() {} }) } });
      assert.equal(result.committed, true);
      assert.deepEqual(result.diagnostics, []);
      const artwork = [...descendants(mount)];
      if (playing) {
        const pane = artwork.find((node) => node.getAttribute("data-fairy-scroll") === "vertical");
        pane.parentNode.listeners.get("wheel")({ deltaX: 0, deltaY: 100000, deltaMode: 0, preventDefault() {}, stopPropagation() {} });
        assert.deepEqual(position(pane.children.at(-1)), [0, -12]);
      }
      return artwork.filter((node) => node.getAttribute("fill") === "rgba(17,153,34,1)").map((ink) => {
        const transforms = [];
        for (let node = ink; node && node !== mount; node = node.parentNode) {
          const transform = node.getAttribute("transform");
          if (transform) transforms.push(transform);
        }
        return transforms;
      });
    }
    const normal = await draw(false);
    const inset = await draw([10, 20, 80, 60]);
    assert.equal(inset.length, 4);
    const normalized = (value) => value.replace(/-?\d+(?:\.\d+)?/g, (part) => String(Number(Number(part).toFixed(4))));
    assert.deepEqual(inset.slice(0, 2).map((row) => normalized(row.find((transform) => transform.startsWith("matrix(")) ?? "")),
      ["matrix(0.6 0 0 0.6 26 22)", "matrix(0.6 0 0 0.6 26 34)"]);
    assert.equal(inset[0][0], normal[0][0]);
    assert.equal(inset[1][0], normal[1][0]);
    assert.deepEqual(inset[2], normal[2]);
    assert.match(normalized(inset[3][0]), playing ? /translate\(13\.2 23\)/ : /translate\(13 23\)/);
  }
});

test("hard list clips exclude partial device pixels before first paint and as the canvas moves", async () => {
  const clock = frameClock();
  const mount = createMount(clock.view);
  let screen = null;
  mount.ownerDocument.createElementNS = (_ns, tag) => Object.assign(element(tag), { getScreenCTM: () => screen });
  const artwork = await fixture({ mount, overflow: 'overflow="scroll" scrollBar="hidden"' });
  const viewport = scrollContent(artwork).parentNode;
  const clipId = viewport.getAttribute("clip-path").slice(5, -1);
  const rect = artwork.find((node) => node.id === clipId).firstElementChild;
  const clipBounds = () => ["x", "y", "width", "height"].map((a) => Number(rect.getAttribute(a)));
  const pixelEdges = () => {
    const [x, y, w, h] = clipBounds();
    return [x * screen.a + screen.e, y * screen.d + screen.f, (x + w) * screen.a + screen.e, (y + h) * screen.d + screen.f]
      .map((value) => Number((value * (clock.view.devicePixelRatio || 1)).toFixed(6)));
  };
  const rows = rowBoxes(artwork);
  assert.deepEqual(clipBounds(), [7, 3, 100, 60]);

  screen = screenMatrix(.56, 13.35, 11.7);
  clock.advance(16);
  assert.deepEqual(pixelEdges(), [18, 14, 73, 46]);

  screen = screenMatrix(.56, 13.95, 12.22);
  clock.view.devicePixelRatio = 1.25;
  refreshPreviewClips(mount.firstElementChild);
  clock.advance(32);
  assert.deepEqual(pixelEdges(), [23, 18, 92, 59]);
  assert.deepEqual(rowBoxes(artwork), rows);

  screen = screenMatrix();
  clock.view.devicePixelRatio = 1;
  refreshPreviewClips(mount.firstElementChild);
  clock.advance(48);
  assert.deepEqual(clipBounds(), [7, 3, 100, 60]);
});

test("prepared canvases snap the first clip after layout and cancel superseded observations", async () => {
  const clock = frameClock();
  const mount = createMount(clock.view);
  const observers = new Map();
  clock.view.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.target = target; observers.set(target, this.callback); }
    disconnect() { observers.delete(this.target); }
  };
  let rootReads = 0;
  let screen = screenMatrix(.56, 13.35, 11.7);
  mount.ownerDocument.createElementNS = (_ns, tag) => Object.assign(element(tag), { getScreenCTM: () => {
    if (tag === "svg") rootReads++;
    return screen;
  } });
  const draw = () => fixture({ mount, overflow: 'overflow="scroll" scrollBar="hidden"', options: { prepareArtwork() {} } });
  await draw();
  const abandoned = mount.firstElementChild;
  const callback = observers.get(abandoned);
  assert.ok(callback);
  const artwork = await draw();
  const art = mount.firstElementChild;
  assert.ok(!observers.has(abandoned));
  callback();
  refreshPreviewClips(art);
  clock.advance(16);
  assert.equal(rootReads, 0);
  const clipId = scrollContent(artwork).parentNode.getAttribute("clip-path").slice(5, -1);
  const rect = artwork.find((node) => node.id === clipId).firstElementChild;
  const deviceEdges = () => {
    const [x, y, w, h] = ["x", "y", "width", "height"].map((attr) => Number(rect.getAttribute(attr)));
    return [x * screen.a + screen.e, y * screen.d + screen.f, (x + w) * screen.a + screen.e, (y + h) * screen.d + screen.f]
      .map((value) => Number((value * (clock.view.devicePixelRatio || 1)).toFixed(6)));
  };
  observers.get(art)();
  assert.equal(rootReads, 1);
  assert.ok(!observers.has(art));
  assert.deepEqual(deviceEdges(), [18, 14, 73, 46]);
  clock.view.devicePixelRatio = 1.25;
  screen = screenMatrix(.56, 13.95, 12.22);
  refreshPreviewClips(art);
  clock.advance(32);
  assert.deepEqual(deviceEdges(), [23, 18, 92, 59]);
  await draw();
  const last = mount.firstElementChild;
  assert.ok(observers.has(last));
  cancelPreviewRender(mount);
  assert.ok(!observers.has(last));
});

test("board clip refresh measures only registered card mounts and snaps a newly observed card", async () => {
  const clock = frameClock();
  const surface = element("div"), mounts = [], rectangles = [];
  let screen = screenMatrix(.56, 13.35, 11.7);
  const reads = Array(85).fill(0);
  for (let index = 0; index < reads.length; index++) {
    const mount = createMount(clock.view);
    mount.ownerDocument.createElementNS = (_ns, tag) => Object.assign(element(tag), { getScreenCTM: () => {
      if (tag === "svg") reads[index]++;
      return screen;
    } });
    const artwork = await fixture({ mount, overflow: 'overflow="scroll" scrollBar="hidden"' });
    const viewport = scrollContent(artwork).parentNode;
    const id = viewport.getAttribute("clip-path").slice(5, -1);
    rectangles.push(artwork.find((node) => node.id === id).firstElementChild);
    mounts.push(mount);
  }
  surface.append(...mounts);
  surface.querySelectorAll = (selector) => {
    assert.equal(selector, "svg[data-fairy-pixel-clips]");
    return mounts.map((mount) => mount.firstElementChild);
  };
  clock.advance(16);
  reads.fill(0);
  refreshPreviewClips(surface);
  clock.advance(32);
  assert.equal(reads.reduce((sum, count) => sum + count, 0), 85, "the ordinary surface traversal visits all finished cards");

  const visible = new Set(mounts.slice(0, 6));
  setPreviewClipMounts(surface, visible);
  reads.fill(0);
  screen = screenMatrix(.56, 13.95, 12.22);
  clock.view.devicePixelRatio = 1.25;
  refreshPreviewClips(surface);
  clock.advance(48);
  assert.deepEqual(reads, Array.from({ length: 85 }, (_, index) => Number(index < 6)));
  const oldBounds = ["x", "y", "width", "height"].map((name) => rectangles[6].getAttribute(name));

  visible.add(mounts[6]);
  reads.fill(0);
  refreshPreviewClips(surface);
  clock.advance(64);
  assert.deepEqual(reads, Array.from({ length: 85 }, (_, index) => Number(index < 7)));
  const rect = rectangles[6];
  const [x, y, width, height] = ["x", "y", "width", "height"].map((name) => Number(rect.getAttribute(name)));
  const pixels = [x * screen.a + screen.e, y * screen.d + screen.f,
    (x + width) * screen.a + screen.e, (y + height) * screen.d + screen.f]
    .map((value) => Number((value * clock.view.devicePixelRatio).toFixed(6)));
  assert.deepEqual(pixels, [23, 18, 92, 59]);
  assert.notDeepEqual(["x", "y", "width", "height"].map((name) => rect.getAttribute(name)), oldBounds);

});

test("static thumbnails batch clip reads and preserve clips across whole physical pixels", async () => {
  const clock = frameClock();
  clock.view.devicePixelRatio = 1.25;
  let screen = screenMatrix(.56, 13.35, 11.7);
  const calls = [];
  const arts = await Promise.all([0, 1].map(async index => {
    const mount = createMount(clock.view);
    mount.ownerDocument.createElementNS = (_ns, tag) => Object.assign(element(tag), { getScreenCTM: () => {
      if (tag === "svg") calls.push("read " + index);
      return screen;
    } });
    const artwork = await fixture({ mount, overflow: 'overflow="scroll" scrollBar="hidden"', options: { staticThumbnail: true } });
    const clipId = scrollContent(artwork).parentNode.getAttribute("clip-path").slice(5, -1);
    const rect = artwork.find(node => node.id === clipId).firstElementChild;
    const setAttribute = rect.setAttribute;
    rect.setAttribute = (key, value) => { calls.push("write " + index); setAttribute(key, value); };
    return mount.firstElementChild;
  }));

  clock.advance(16);
  for (const art of arts) {
    assert.equal([...descendants(art)].some((node) => node.hasAttribute("data-fairy-viewport-input")), false);
    assert.ok([...descendants(art)].some((node) => node.tag === "rect" && node.hasAttribute("transform")));
  }
  calls.length = 0;
  screen = screenMatrix(.56, 13.35, 11.7 + 8);
  arts.forEach(refreshPreviewClips);
  arts.forEach(refreshPreviewClips);
  assert.equal(clock.pending, 1);
  clock.advance(32);
  assert.deepEqual(calls, ["read 0", "read 1"]);

  calls.length = 0;
  screen = screenMatrix(.56, 13.35, 11.7 + 8.4);
  arts.forEach(refreshPreviewClips);
  clock.advance(48);
  assert.deepEqual(calls.slice(0, 2), ["read 0", "read 1"]);
  assert.ok(calls.includes("write 0") && calls.includes("write 1"));
});

test("Play nonvirtual lists retain all 320 authored rows, native selection indices and the scroll bottom", async () => {
  const mount = createMount();
  const template = { path: "assets/Test/Slot.xml", root: parseXml(`<component size="100,20" extention="Button">
    <controller name="button" pages="0,up,1,down"/><displayList/><Button mode="Check"/>
  </component>`) };
  const catalog = { resources: [{ id: "slot", kind: "component", name: "Slot.xml", path: template.path,
    packageId: "listtest", packageName: "Test" }] };
  const component = { path: "assets/Test/LongList.xml", root: parseXml(`<component size="100,100"><displayList>
    <list id="inventory" size="100,100" layout="column" overflow="scroll" scroll="vertical" scrollBar="visible"
      defaultItem="ui://listtestslot" selectionMode="single">${"<item/>".repeat(320)}</list>
    </displayList></component>`) };
  const interactions = new Map();
  const options = { interactions, playSession: Symbol(), onInteraction: ({ key, value }) => interactions.set(key, value) };
  async function draw() {
    const result = await renderPreview({ mount, component, catalog, loadComponent: () => template, options });
    assert.equal(result.committed, true);
    assert.deepEqual(result.diagnostics, [], "authored rows must not produce a truncation warning");
    return [...descendants(mount)];
  }
  let artwork = await draw();
  const rows = () => artwork.filter((row) => row.hasAttribute("aria-pressed"));
  const index = (row) => Number(row.getAttribute("data-fairy-play-key").split("/").at(-1));
  assert.equal(rows().length, 320);
  assert.deepEqual(rows().map(index), Array.from({ length: 320 }, (_, i) => i));
  for (const nativeIndex of [250, 319]) {
    const row = rows().find((candidate) => index(candidate) === nativeIndex);
    row.listeners.get("click")({ target: { closest: () => row }, button: 0, preventDefault() {} });
    assert.deepEqual([...interactions.values()].find((value) => Array.isArray(value?.rows))?.rows, [nativeIndex]);
    artwork = await draw();
    assert.deepEqual(rows().filter((candidate) => candidate.getAttribute("aria-pressed") === "true").map(index), [nativeIndex]);
  }
  const pane = artwork.find((node) => node.getAttribute("data-fairy-scroll") === "vertical");
  pane.parentNode.listeners.get("wheel")({ deltaX: 0, deltaY: 100000, deltaMode: 0, preventDefault() {}, stopPropagation() {} });
  const observation = JSON.parse(JSON.stringify(previewObservation(mount)));
  assert.deepEqual(observation.scroll[0][1], [0, 6300]);
  assert.equal(observation.controllers.length, 320);
  assert.ok(observation.controllers.every(([, pages]) => pages.length));
  assert.deepEqual(position(pane.children.at(-1)), [0, -6300]);
  assert.deepEqual(position(rows().find((row) => index(row) === 319)), [0, 6380]);
  const follower = createMount();
  await renderPreview({ mount: follower, component, catalog, loadComponent: () => template, options: { ...options, observation } });
  const followed = [...descendants(follower)].filter((row) => row.hasAttribute("aria-pressed"));
  assert.equal(followed.length, 320);
  assert.deepEqual(followed.filter((row) => row.getAttribute("aria-pressed") === "true").map(index), [319]);
});

test("a large list keeps the previous scene mounted while yielding and cannot commit after supersession", async () => {
  let now = 0;
  const yielded = Promise.withResolvers();
  const mount = createMount({
    performance: { now: () => now },
    setTimeout(resume) { yielded.resolve(resume); },
    MutationObserver: class { observe() {} },
  });
  const catalog = { resources: [{ id: "row", kind: "component", path: "row.xml", packageId: "listtest" }] };
  const template = { path: "row.xml", root: parseXml('<component size="50,20"><displayList/></component>') };
  const preview = (width, children = "") => renderPreview({
    mount, catalog,
    component: { path: "list.xml", root: parseXml(`<component size="${width},100"><displayList>${children}</displayList></component>`) },
    loadComponent() {
      now = 10;
      return template;
    },
  });
  assert.equal((await preview(100)).committed, true);
  const previous = mount.firstElementChild;
  const stale = preview(200, '<list size="100,100" defaultItem="ui://listtestrow">' + "<item/>".repeat(96) + '</list>');
  const resume = await Promise.race([yielded.promise, stale.then(() => assert.fail("Large list completed without yielding"))]);
  assert.equal(mount.firstElementChild, previous);
  assert.equal((await preview(300)).committed, true);
  const latest = mount.firstElementChild;
  assert.notEqual(latest, previous);
  resume();
  assert.notEqual((await stale).committed, true);
  assert.equal(mount.firstElementChild, latest);
});

test("Play list range selection keeps FairyGUI's last clicked index through redraws", async () => {
  const template = { path: "assets/Test/Slot.xml", root: parseXml(`<component size="20,20" extention="Button">
    <controller name="button" pages="0,up,1,down"/><displayList/><Button mode="Check"/>
  </component>`) };
  const common = { path: "assets/Test/Action.xml", root: parseXml(`<component size="20,20" extention="Button">
    <displayList/><Button mode="Common"/>
  </component>`) };
  const catalog = { resources: [{ id: "slot", kind: "component", name: "Slot.xml", path: template.path,
    packageId: "listtest", packageName: "Test" },
  { id: "action", kind: "component", name: "Action.xml", path: common.path, packageId: "listtest", packageName: "Test" }] };
  const shift = { shiftKey: true };
  async function run(mode, mixed = false) {
    const mount = createMount();
    const items = mixed ? '<item/><item/><item url="ui://listtestaction"/><item/><item/><item/>' : "<item/>".repeat(6);
    const component = { path: "assets/Test/Inventory.xml", root: parseXml(`<component size="180,100"><displayList>
      <list id="inventory" size="180,100" defaultItem="ui://listtestslot" selectionMode="${mode}" renderOrder="descent">
        ${items}
      </list></displayList></component>`) };
    const interactions = new Map();
    const options = { interactions, playSession: Symbol(), onInteraction: ({ key, value }) => interactions.set(key, value) };
    let rows;
    function activate(index, modifiers, button = 0) {
      const row = rows.get(index);
      const target = { closest: (selector) => selector === "[data-fairy-play-key]" ? row : null };
      const fire = (type) => {
        const event = { type, target, button, ...modifiers, preventDefault() { this.defaultPrevented = true; } };
        row.listeners.get(type)?.(event);
        return event.defaultPrevented;
      };
      if (button === 2) assert.equal(fire("contextmenu"), true);
      fire(button === 0 ? "click" : "auxclick");
    }
    async function redraw() {
      const result = await renderPreview({ mount, component, catalog, loadComponent: (path) => path === common.path ? common : template, options });
      assert.equal(result.committed, true);
      rows = new Map([...descendants(mount)].filter((row) => row.getAttribute("role") === "button")
        .map((row) => [Number(row.getAttribute("data-fairy-play-key").split("/").at(-1)), row]));
      return Array.from(rows).filter(([, row]) => row.getAttribute("aria-pressed") === "true")
        .map(([index]) => index).sort((a, b) => a - b);
    }
    assert.deepEqual(await redraw(), []);
    return { activate, redraw };
  }

  const fresh = await run("multipleSingleClick");
  fresh.activate(4, shift);
  assert.deepEqual(await fresh.redraw(), [4]);

  const singleMixed = await run("single", true);
  singleMixed.activate(0);
  assert.deepEqual(await singleMixed.redraw(), [0]);
  singleMixed.activate(2);
  assert.deepEqual(await singleMixed.redraw(), [], "a Common button clears the single selection without selecting itself");

  const rangeMixed = await run("multiple", true);
  rangeMixed.activate(0);
  rangeMixed.activate(2, {}, 2);
  assert.deepEqual(await rangeMixed.redraw(), [], "right-clicking a Common button clears other selected rows");
  rangeMixed.activate(4, shift);
  assert.deepEqual(await rangeMixed.redraw(), [3, 4], "the last clicked Common row starts the range but stays unselected");

  const toggleMixed = await run("multipleSingleClick", true);
  toggleMixed.activate(0);
  toggleMixed.activate(2);
  assert.deepEqual(await toggleMixed.redraw(), [0], "toggle mode keeps the previous selection");
  toggleMixed.activate(4, shift);
  assert.deepEqual(await toggleMixed.redraw(), [0, 3, 4]);

  const inventory = await run("multipleSingleClick");
  inventory.activate(0);
  inventory.activate(5);
  assert.deepEqual(await inventory.redraw(), [0, 5]);
  inventory.activate(0, shift);
  assert.deepEqual(await inventory.redraw(), [0, 5]);
  inventory.activate(2, shift);
  assert.deepEqual(await inventory.redraw(), [0, 1, 2, 5]);
  inventory.activate(1, { ctrlKey: true });
  assert.deepEqual(await inventory.redraw(), [0, 2, 5]);
  inventory.activate(4, shift);
  assert.deepEqual(await inventory.redraw(), [0, 1, 2, 3, 4, 5]);
  inventory.activate(4, {}, 2);
  assert.deepEqual(await inventory.redraw(), [0, 1, 2, 3, 5]);
  inventory.activate(4, {}, 2);
  assert.deepEqual(await inventory.redraw(), [0, 1, 2, 3, 4, 5]);

  const multiple = await run("multiple");
  multiple.activate(5);
  assert.deepEqual(await multiple.redraw(), [5]);
  multiple.activate(2, { metaKey: true });
  assert.deepEqual(await multiple.redraw(), [2, 5]);
  multiple.activate(5, {}, 2);
  assert.deepEqual(await multiple.redraw(), [2, 5]);
  multiple.activate(2, {}, 2);
  assert.deepEqual(await multiple.redraw(), [2, 5]);
  multiple.activate(1, { ctrlKey: true, shiftKey: true });
  assert.deepEqual(await multiple.redraw(), [1, 2, 5]);
  multiple.activate(2);
  assert.deepEqual(await multiple.redraw(), [2]);
  multiple.activate(5, {}, 2);
  assert.deepEqual(await multiple.redraw(), [5]);
});

test("Edit opens the exact list or tree row for both inherited and explicit templates", async () => {
  const resources = ["standard", "alternate"].map((id) => ({
    id, path: id + ".xml", packageId: "listtest", kind: "component",
  }));
  const template = parseXml('<component size="55,20"><displayList/></component>');
  for (const tag of ["list", "tree"]) {
    const mount = createMount(), opened = [];
    const component = { path: "page.xml", root: parseXml(`<component size="100,80"><displayList>
      <${tag} id="rows" size="100,80" defaultItem="ui://listteststandard">
        <item name="inherited"/><item name="explicit" url="ui://listtestalternate"/>
      </${tag}></displayList></component>`) };
    const list = component.root.children[0].children[0];
    const result = await renderPreview({ mount, component, catalog: { resources },
      loadComponent: (path) => ({ path, root: template }), onSelect() {}, onOpen: (key) => opened.push(key) });
    assert.equal(result.committed, true, tag);
    const group = [...descendants(mount)].find((node) => node.getAttribute("data-fairy-key") === list.key);
    const rows = [...descendants(group)].filter((node) => node.hasAttribute("data-fairy-list-item"));
    for (const row of rows) {
      assert.equal(row.firstElementChild.getAttribute("pointer-events"), "all");
      group.listeners.get("dblclick")({ target: { closest: () => row } });
    }
    assert.deepEqual(opened, list.children.map(({ key }) => key), tag);
  }
});

test("pagination lays out every page with default, visible, and hidden overflow", async () => {
  const expected = [[7, 3, 36, 20], [48, 3, 31, 17], [107, 3, 40, 21], [152, 3, 22, 17], [207, 3, 47, 18]];
  for (const overflow of ["", 'overflow="visible"', 'overflow="hidden"']) {
    const artwork = await fixture({ overflow });
    assert.deepEqual(rowBoxes(artwork), expected, overflow);
    const clipPaths = artwork.filter(({ tag }) => tag === "clipPath");
    if (overflow === 'overflow="hidden"') {
      assert.equal(clipPaths.length, 1);
      const viewport = clipPaths[0].children[0];
      assert.deepEqual(["x", "y", "width", "height"].map((key) => Number(viewport.getAttribute(key))), [7, 3, 100, 60]);
      let ancestor = artwork.find((node) => node.hasAttribute("data-fairy-list-item")).parentNode;
      while (ancestor && !ancestor.hasAttribute("clip-path")) ancestor = ancestor.parentNode;
      assert.equal(ancestor?.getAttribute("clip-path"), `url(#${clipPaths[0].id})`);
    } else assert.equal(clipPaths.length, 0, overflow);
  }
});

test("pagination matches native fitted sizes, row wrapping, and bottom alignment", async () => {
  // Unity GList reports children relative to its container. These boxes include its measured margins and alignment.
  const cases = [
    { columns: 2, rows: 2, fit: true, sizes: [[38, 14], [22, 17], [13, 24], [47, 19], [47, 21], [34, 15], [33, 16]],
      expected: [[7, 3, 60, 27], [72, 3, 35, 27], [7, 36, 21, 27], [33, 36, 74, 27], [107, 3, 55, 27], [167, 3, 40, 27], [107, 36, 100, 27]] },
    { columns: 3, rows: 3, fit: true, sizes: regular.slice(0, 2),
      expected: [[7, 41, 51, 16], [63, 41, 44, 16]] },
    { columns: 0, rows: 2, fit: true, sizes: fractional,
      expected: [[7, 3, 49.2, 15.25], [7, 24.25, 46.75, 17.5], [59, 24.25, 22.25, 14.5], [107, 3, 68.2, 17.25], [107, 26.25, 39, 19], [151, 26.25, 45, 14]] },
    { columns: 0, rows: 0, fit: false, sizes: fractional,
      expected: [[7, 3, 49.2, 15.25], [7, 24.25, 46.75, 17.5], [59, 24.25, 22.25, 14.5], [107, 3, 68.2, 17.25], [107, 26.25, 39, 19], [151, 26.25, 45, 14]] },
    { columns: 2, rows: 0, fit: true, sizes: [[42, 63], [45, 23], [45, 17]],
      expected: [[107, 3, 46, 63], [158, 3, 49, 23], [207, 3, 100, 17]] },
  ];
  for (const { expected, ...layout } of cases) assert.deepEqual(rowBoxes(await fixture(layout)), expected, JSON.stringify(layout));
});

test("pagination preserves Editor fractional row fitting while Unity Play uses floored heights", async () => {
  const sizes = [[31, 10], [20, 29], [45, 18], [22, 36], [66, 18], [10, 15], [17, 16], [7, 33]];
  const layout = { sizes, view: [119.25, 101.5], rows: 3, fit: true, paintRows: true, engine: "Unity" };
  const play = { onInteraction() {}, playSession: Symbol() };
  for (const [options, expectedHeight, expectedStride] of [[{}, Math.fround(99.5 / 3), 31], [play, 33, 30]]) {
    const rows = paintedListRows(await fixture({ ...layout, options, columns: 3, gaps: [-5, -3] }));
    assert.equal(rows.length, sizes.length);
    for (const [index, [, y, , height]] of rows.entries()) {
      assert.equal(height, expectedHeight);
      assert.equal(y - rows[0][1], Math.floor(index / 3) * expectedStride);
    }
  }
  const edit = paintedListRows(await fixture({ ...layout, columns: 0, gaps: [4, 3] }));
  assert.deepEqual(edit.map(([, , , height]) => height), sizes.map(([, height]) => height));
  const playing = paintedListRows(await fixture({ ...layout, options: play, columns: 0, gaps: [4, 3] }));
  assert.deepEqual(playing.map(([, , , height]) => height), sizes.map(() => 29));
});

test("vertical flow prioritizes the second count when present, including automatic wrapping at zero", async () => {
  const sizes = Array.from({ length: 7 }, () => [20, 24]);
  for (const options of [{}, { onInteraction() {}, playSession: Symbol() }]) {
    const layout = { sizes, layout: "flow_vt", view: [118, 78], gaps: [5, 1], options, engine: "Unity", paintRows: true };
    const legacy = paintedListRows(await fixture({ ...layout, columns: 2 }));
    const second = paintedListRows(await fixture({ ...layout, columns: 7, rows: 2 }));
    assert.deepEqual(second, legacy);
    assert.equal(second[1][0], second[0][0]);
    assert.ok(second[2][0] > second[1][0]);
    const automatic = paintedListRows(await fixture({ ...layout, columns: 7, rows: 0 }));
    assert.deepEqual(automatic, paintedListRows(await fixture({ ...layout, columns: 0 })));
  }
});

test("fitted list rows use the rounding measured in FairyGUI Edit and Unity Play", async () => {
  for (const layout of ["flow_hz", "flow_vt", "pagination"]) {
    const vertical = layout === "flow_vt";
    const sizes = [31, 51, 73].map((weight) => vertical ? [20, weight] : [weight, 20]);
    for (const playing of [false, true]) {
      const artwork = await fixture({ sizes, view: [260, 250], gaps: [5, 5], columns: 3, fit: true, layout, paintRows: true, engine: "Unity",
        options: playing ? { onInteraction() {}, playSession: Symbol() } : {} });
      const painted = artwork.filter((node) => node.tag === "rect" && node.getAttribute("fill") === "rgba(152,122,188,1)");
      assert.deepEqual(painted.map((node) => Number(node.getAttribute(vertical ? "height" : "width"))),
        playing ? [46, 76, 110] : [46, 77, 109], layout);
    }
  }
  const zeroLeading = await fixture({ sizes: [[0, 20], [10, 20], [20, 20]], columns: 3, layout: "flow_hz" });
  assert.deepEqual(rowBoxes(zeroLeading), [[39, 43, 0, 20], [39, 43, 10, 20], [54, 43, 20, 20]]);
});

test("reused components and list items start at Controller Home and then apply their instance overrides", async () => {
  const template = { path: "assets/Test/Tile.xml", root: parseXml(`<component size="40,30">
    <controller name="style" exported="true" pages="0,First,1,Last edit,2,Home" selected="1" homePageType="specific" homePage="2"/>
    <displayList><graph id="paint" size="20,10" type="rect" lineSize="0" fillColor="#987abc">
      <gearSize controller="style" pages="0,1,2" values="10,10,1,1|20,10,1,1|30,10,1,1"/>
    </graph></displayList>
  </component>`) };
  const owner = { path: "assets/Test/Owner.xml", root: parseXml(`<component size="240,180"><displayList>
    <component id="first" src="tile"/>
    <component id="override" src="tile" xy="60,0" controller="style,0,style,unknown" controllers="style,1"/>
    <loader id="loader" xy="120,0" size="40,30" url="ui://listtesttile"/>
    <component id="wrongField" src="tile" xy="170,0" controllers="style,0"/>
    <list id="list" xy="0,50" size="60,100" defaultItem="ui://listtesttile">
      <item controller="style,0"/><item controllers="style,0,style," controller="style,1"/>
    </list>
  </displayList></component>`) };
  const catalog = { engine: "Unity", resources: [
    { packageId: "listtest", packageName: "Test", id: "tile", path: template.path, name: "Tile.xml", kind: "component" },
  ] };
  async function widths(component, options) {
    const mount = createMount();
    const result = await renderPreview({ mount, component, catalog, loadComponent: () => template, options });
    assert.equal(result.committed, true);
    assert.deepEqual(result.diagnostics, []);
    return [...descendants(mount)].filter((node) => node.tag === "rect" && node.getAttribute("fill") === "rgba(152,122,188,1)")
      .map((node) => Number(node.getAttribute("width")));
  }
  for (const options of [{}, { onInteraction() {}, playSession: Symbol() }]) {
    assert.deepEqual(await widths(template, options), [20]);
    assert.deepEqual(await widths(owner, options), [30, 10, 30, 30, 30, 10]);
  }

  const [first, second, , , list] = owner.root.children[0].children;
  const controllerSteps = [["style", "0", undefined, "root/" + first.key], ["style", "2", undefined, "root/" + second.key],
    ["style", "1", undefined, "root/" + list.key + "/1"]];
  assert.deepEqual(await widths(owner, { controllerSteps }), [10, 30, 30, 30, 30, 20]);
});

test("a selected Controller page swaps a Loader template and reveals another component", async () => {
  const make = (name, id, fillColor) => {
    const path = `assets/Test/${name}.xml`;
    return { path, id, root: parseXml(`<component size="24,24">
      <displayList><graph id="paint" type="rect" size="24,24" lineSize="0" fillColor="${fillColor}"/></displayList></component>`) };
  };
  const first = make("First", "first", "#ff0000"), second = make("Second", "second", "#0000ff");
  const root = parseXml(`<component size="240,120"><controller name="rootMode" pages="0,First,1,Second"/>
    <displayList>
      <loader id="swapping" size="24,24" url="ui://listtestfirst">
        <gearIcon controller="rootMode" pages="0,1" values="ui://listtestfirst|ui://listtestsecond"/>
      </loader>
      <component id="conditional" src="first" xy="80,0"><gearDisplay controller="rootMode" pages="1"/></component>
    </displayList></component>`);
  const owner = { path: "assets/Test/Host.xml", root };
  const templates = new Map([first, second].map(template => [template.path, template]));
  const catalog = { resources: [first, second].map(({ id, path }) => ({ id, path, packageId: "listtest", packageName: "Test", kind: "component" })) };
  const mount = createMount();
  async function fills(page) {
    const result = await renderPreview({ mount, component: owner, catalog, loadComponent: (path) => templates.get(path),
      options: { pages: new Map([["rootMode", page]]) } });
    assert.equal(result.committed, true);
    return [...descendants(mount)].filter((node) => node.tag === "rect" && node.getAttribute("width") === "24")
      .map((node) => node.getAttribute("fill")).filter((fill) => fill === "rgba(255,0,0,1)" || fill === "rgba(0,0,255,1)");
  }
  assert.deepEqual(await fills("0"), ["rgba(255,0,0,1)"]);
  assert.deepEqual(await fills("1"), ["rgba(0,0,255,1)", "rgba(255,0,0,1)"]);
});

test("list folding follows a controller transition hiding the row owner without renumbering selection", async () => {
  const template = { path: "assets/Test/FoldingRow.xml", root: parseXml(`<component size="40,30" extention="Button">
    <controller name="mode" exported="true" pages="shown,Shown,hidden,Hidden">
      <action type="play_transition" toPage="hidden" transition="hideSelf"/>
      <action type="play_transition" fromPage="hidden" toPage="shown" transition="showSelf"/>
    </controller>
    <displayList><graph id="paint" size="40,30" type="rect" lineSize="0" fillColor="#987abc">
      <relation target="" sidePair="width-width,height-height"/>
    </graph></displayList><Button mode="Check"/>
    <transition name="hideSelf"><item type="Visible" time="0" value="false"/></transition>
    <transition name="showSelf"><item type="Visible" time="0" value="true"/></transition>
  </component>`) };
  const catalog = { engine: "Unity", resources: [{ id: "foldrow", packageId: "listtest", packageName: "Test",
    name: "FoldingRow.xml", path: template.path, kind: "component" }] };
  for (const layout of ["column", "row"]) for (const fold of [false, true]) {
    const mount = createMount();
    const component = { path: "assets/Test/FoldingList.xml", root: parseXml(`<component size="160,120">
      <controller name="selection" pages="0,First,1,Hidden,2,Last" homePageType="specific" homePage="2"/>
      <displayList><list id="list" size="${layout === "column" ? "120,50" : "60,90"}" layout="${layout}" autoItemSize="true" foldInvisibleItems="${fold}"
        overflow="scroll" scroll="${layout === "column" ? "vertical" : "horizontal"}" scrollBar="visible"
        selectionController="selection" defaultItem="ui://listtestfoldrow">
        <item/><item controllers="mode,hidden"/><item/>
      </list></displayList></component>`) };
    const playSession = Symbol();
    const draw = (target, options = {}) => renderPreview({ mount: target, component, catalog, loadComponent: () => template,
      options: { playSession, onInteraction() {}, ...options } });
    const result = await draw(mount);
    assert.equal(result.committed, true);
    assert.deepEqual(result.diagnostics, []);
    const rows = [...descendants(mount)].filter((node) => node.hasAttribute("aria-pressed"));
    const index = (row) => Number(row.getAttribute("data-fairy-play-key").split("/").at(-1));
    assert.deepEqual(rows.map(index), [0, 2], `${layout}, fold=${fold}: hidden row has no painted control`);
    assert.deepEqual(rows.map(position), layout === "column" ? [[0, 0], [0, fold ? 30 : 60]]
      : [[0, 0], [fold ? 40 : 80, 0]], `${layout}, fold=${fold}: hidden rows retain or release their assigned slot`);
    assert.deepEqual(rows.filter((row) => row.getAttribute("aria-pressed") === "true").map(index), [2]);
    const paint = [...descendants(mount)].filter((node) => node.getAttribute("fill") === "rgba(152,122,188,1)");
    assert.deepEqual(paint.map((node) => [Number(node.getAttribute("width")), Number(node.getAttribute("height"))]),
      layout === "column" ? [[120, 30], [120, 30]] : [[40, 90], [40, 90]]);

    const pane = [...descendants(mount)].find((node) => node.hasAttribute("data-fairy-scroll"));
    pane.parentNode.listeners.get("wheel")({ deltaX: 1000, deltaY: 1000, deltaMode: 0, preventDefault() {}, stopPropagation() {} });
    const observation = JSON.parse(JSON.stringify(previewObservation(mount)));
    assert.deepEqual(observation.scroll[0][1], layout === "column" ? [0, fold ? 10 : 40] : [fold ? 20 : 60, 0]);
    const hiddenScope = observation.frames.find(([, samples]) => samples.some(({ name }) => name === "hideSelf"))[0];
    const follower = createMount();
    await draw(follower, { observation });
    assert.deepEqual([...descendants(follower)].filter((node) => node.hasAttribute("aria-pressed")).map(index), [0, 2]);
    await draw(mount, { interactions: new Map([[controllerKey(hiddenScope, "mode"), "shown"]]) });
    const shown = [...descendants(mount)].filter((node) => node.hasAttribute("aria-pressed"));
    assert.deepEqual(shown.map(index), [0, 1, 2]);
    assert.deepEqual(shown.map(position), layout === "column" ? [[0, 0], [0, 30], [0, 60]] : [[0, 0], [40, 0], [80, 0]]);
    assert.deepEqual(shown.filter((row) => row.getAttribute("aria-pressed") === "true").map(index), [2]);
  }
});

test("folding a list row leaves the authored apex in front of overlapping items", async () => {
  const template = { path: "assets/Test/OverlapRow.xml", root: parseXml(`<component size="40,30" extention="Button">
    <controller name="mode" exported="true" pages="0,Shown,1,Hidden">
      <action type="play_transition" toPage="1" transition="hideSelf"/>
    </controller><Button mode="Check"/>
    <transition name="hideSelf"><item type="Visible" time="0" value="false"/></transition>
  </component>`) };
  const catalog = { engine: "Unity", resources: [{ id: "row", packageId: "listtest", packageName: "Test",
    name: "OverlapRow.xml", path: template.path, kind: "component" }] };
  for (const [apex, expected] of [[0, [3, 2, 0]], [1, [0, 3, 2]], [2, [0, 3, 2]], [4, [0, 2, 3]]]) {
    const mount = createMount();
    const component = { path: "assets/Test/OverlapList.xml", root: parseXml(`<component size="160,100">
      <controller name="selection" pages="0,First,1,Hidden,2,Front,3,Last" homePageType="specific" homePage="2"/>
      <displayList><list id="list" size="120,40" layout="row" colGap="-20" autoItemSize="false"
        foldInvisibleItems="true" renderOrder="arch" apex="${apex}" selectionController="selection" defaultItem="ui://listtestrow">
        <item/><item controllers="mode,1"/><item/><item/>
      </list></displayList>
    </component>`) };
    const rendered = await renderPreview({ mount, component, catalog, loadComponent: () => template,
      options: { playSession: Symbol(), onInteraction() {} } });
    assert.ok(rendered.committed);
    const rows = [...descendants(mount)].filter((node) => node.hasAttribute("aria-pressed"));
    const index = (row) => Number(row.getAttribute("data-fairy-play-key").split("/").at(-1));
    assert.deepEqual(rows.map(index), expected, `native back-to-front order at apex ${apex}`);
    assert.deepEqual(rows.map((row) => [index(row), ...position(row)]).sort((a, b) => a[0] - b[0]),
      [[0, 0, 0], [2, 20, 0], [3, 40, 0]], "the folded row releases its layout slot");
    assert.deepEqual(rows.filter((row) => row.getAttribute("aria-pressed") === "true").map(index), [2]);
  }
});

test("the Page Controller moves a scroll pane in Play only when page mode is enabled", async () => {
  for (const [playing, flags, before, after] of [[false, 8, 0, -100], [true, 0, 0, -35], [true, 8, -100, -200]]) {
    const mount = createMount();
    const actions = [];
    const options = playing ? { playSession: Symbol(), onInteraction: (action) => actions.push(action) } : {};
    const overflow = `overflow="scroll" scroll="horizontal" scrollBarFlags="${flags}"`;
    const artwork = await fixture({ mount, overflow, options });
    const pane = artwork.find((node) => node.getAttribute("data-fairy-scroll") === "horizontal");
    assert.ok(pane);
    const content = pane.children.at(-1);
    assert.deepEqual(position(content), [before, 0]);
    const scroll = pane.parentNode.listeners.get("wheel");
    scroll({ deltaX: 35, deltaY: 0, deltaMode: 0, preventDefault() {}, stopPropagation() {} });
    assert.deepEqual(position(content), [after, 0]);
    if (playing && flags) assert.deepEqual(actions, [{ controller: "page", page: "2" }]);
    else {
      const changed = await fixture({ mount, overflow, options: { ...options, pages: { page: "2" } } });
      assert.deepEqual(position(scrollContent(changed)), [after, 0]);
      assert.deepEqual(actions, []);
    }
  }
});

test("switching a mounted list from Edit to Play attaches scroll dragging without a session token", async () => {
  const mount = createMount();
  const overflow = 'overflow="scroll" scroll="horizontal"';
  const edited = await fixture({ mount, overflow });
  const editPane = edited.find((node) => node.getAttribute("data-fairy-scroll") === "horizontal");
  assert.ok(editPane);
  assert.equal(editPane.hasAttribute("data-fairy-scroll-draggable"), false);

  const playing = await fixture({ mount, overflow, options: { onInteraction() {} } });
  const playPane = playing.find((node) => node.getAttribute("data-fairy-scroll") === "horizontal");
  assert.ok(playPane);
  assert.equal(playPane.hasAttribute("data-fairy-scroll-draggable"), true);
  assert.equal(typeof playPane.listeners.get("pointerdown"), "function");
});

const paging = (flags = 8) => `overflow="scroll" scroll="horizontal" scrollBarFlags="${flags}"`;

for (const [scopeLabel, nested, flags] of [["root", false, 8], ["nested", true, 8], ["root with touch disabled", false, 40]]) {
  test(`a ${scopeLabel} Page Controller animates across redraws without publishing scroll-driven page changes`, async () => {
    const clock = frameClock();
    const mount = createMount(clock.view);
    const actions = [];
    const observed = [];
    const options = {
      playSession: Symbol(),
      onInteraction: (action) => actions.push(action),
      onObservationChange: () => observed.push(previewObservation(mount).scroll[0]?.[1]),
    };
    const render = async (input) => scrollContent(await fixture({ mount, nested, overflow: paging(flags), options: { ...options, ...input } }));

    assert.deepEqual(position(await render()), [-100, 0]);
    clock.present();
    assert.equal(clock.pending, 0);
    const [scope] = previewObservation(mount).controllers.find(([, pages]) => pages.some(([name]) => name === "page"));
    assert.equal(scope === "root", !nested);
    const input = nested ? { interactions: new Map([[controllerKey(scope, "page"), "2"]]) } : { pages: { page: "2" } };
    const start = await render(input);
    assert.equal(start.parentNode.hasAttribute("data-fairy-scroll-draggable"), flags === 8);
    assert.deepEqual(position(start), [-100, 0]);
    clock.present();
    assert.equal(clock.pending, 1);

    // FairyGUI Editor Test uses 500 ms with cubic-out easing and integer position steps.
    clock.advance(125);
    assert.deepEqual(position(start), [-157, 0]);
    const redraw = await render(input);
    assert.deepEqual(position(redraw), [-157, 0]);
    clock.present();
    assert.equal(clock.pending, 1);
    clock.advance(250);
    assert.deepEqual(position(redraw), [-187, 0]);
    clock.advance(500);
    assert.deepEqual(position(redraw), [-200, 0]);
    assert.equal(clock.pending, 0);
    assert.deepEqual(actions, []);
    assert.deepEqual(observed.slice(-3), [[157, 0], [187, 0], [200, 0]]);
  });
}

test("a changing Page Controller retargets from the displayed position and leaving Play cancels motion", async () => {
  const clock = frameClock();
  const mount = createMount(clock.view);
  const actions = [];
  const options = { playSession: Symbol(), onInteraction: (action) => actions.push(action) };
  const render = async (page) => scrollContent(await fixture({
    mount, overflow: paging(), options: { ...options, pages: { page } },
  }));
  await render("1");
  const first = await render("2");
  clock.advance(125);
  assert.deepEqual(position(first), [-157, 0]);

  const reversed = await render("0");
  assert.deepEqual(position(reversed), [-157, 0]);
  clock.present();
  assert.equal(clock.pending, 1);
  clock.advance(250);
  assert.deepEqual(position(reversed), [-67, 0]);
  clock.advance(625);
  assert.deepEqual(position(reversed), [0, 0]);
  assert.equal(clock.pending, 0);

  await render("2");
  clock.advance(750);
  assert.equal(clock.pending, 1);
  const edit = scrollContent(await fixture({ mount, overflow: paging() }));
  const stopped = position(edit);
  clock.present();
  assert.equal(clock.pending, 0);
  clock.advance(1200);
  assert.deepEqual(position(edit), stopped);
  assert.deepEqual(actions, []);
});

test("wheel paging interrupts animation and steps from the requested Page Controller page", async () => {
  const clock = frameClock();
  const mount = createMount(clock.view);
  const actions = [];
  const options = { playSession: Symbol(), onInteraction: (action) => actions.push(action) };
  const render = async (page) => scrollContent(await fixture({
    mount, overflow: paging(), options: { ...options, pages: { page } },
  }));
  await render("1");
  const content = await render("2");
  clock.advance(25);
  assert.deepEqual(position(content), [-114, 0]);
  const wheel = content.parentNode.parentNode.listeners.get("wheel");
  wheel({ deltaX: -35, deltaY: 0, deltaMode: 0, preventDefault() {}, stopPropagation() {} });
  assert.deepEqual(position(content), [-100, 0]);
  assert.deepEqual(actions, [{ controller: "page", page: "1" }]);
  assert.equal(clock.pending, 0);
  const selected = await render("1");
  clock.present();
  assert.equal(clock.pending, 0);
  clock.advance(500);
  assert.deepEqual(position(selected), [-100, 0]);
  assert.deepEqual(actions, [{ controller: "page", page: "1" }]);
});

test("page-unit wheel events preserve their magnitude and native page thresholds", async () => {
  const sizes = [...regular, ...regular];
  async function scroll(...deltas) {
    const actions = [];
    const artwork = await fixture({ sizes, overflow: paging(), options: {
      pages: { page: "0" }, onInteraction: (action) => actions.push(action),
    } });
    const content = scrollContent(artwork);
    const wheel = content.parentNode.parentNode.listeners.get("wheel");
    for (const deltaY of deltas) wheel({ deltaX: 0, deltaY, deltaMode: 2, preventDefault() {} });
    return { offset: -position(content)[0], pages: actions.map(({ page }) => page) };
  }
  assert.deepEqual(await scroll(2), { offset: 200, pages: ["2"] });
  assert.deepEqual(await scroll(1, 1), { offset: 200, pages: ["1", "2"] });
  assert.equal((await scroll(2.5)).offset, 200);
  assert.equal((await scroll(2.6)).offset, 300);
  assert.equal((await scroll(8)).offset, 400);
});

test("Unity horizontal Page mode uses the clicked item's exact leading edge before snapping", async () => {
  for (const [engine, precedingWidth, expected] of [["Unity", 90, 200], ["Unity", 60, 100], ["Unity", 150, 200], [undefined, 90, 100]]) {
    const clock = frameClock();
    const mount = createMount(clock.view), actions = [];
    const artwork = await fixture({ mount, engine, layout: "row", gaps: [0, 0],
      sizes: [[100, 20], [precedingWidth, 20], [60, 20], [100, 20], [100, 20]], overflow: paging(),
      options: { playSession: Symbol(), pages: { page: "2" }, onInteraction: (action) => actions.push(action) } });
    const content = scrollContent(artwork);
    assert.deepEqual(position(content), [-200, 0]);
    const row = content.children[2];
    assert.equal(position(row)[0], 7 + 100 + precedingWidth);
    row.listeners.get("click")({ defaultPrevented: false });
    clock.advance(500);
    assert.equal(-position(content)[0], expected, `${engine ?? "Editor"}, item x=${100 + precedingWidth}`);
    assert.deepEqual(actions, expected === 200 ? [] : [{ controller: "page", page: "1" }]);
  }
});

test("pressing a scroll pane finishes its Page Controller tween without sending a page change", async () => {
  const clock = frameClock();
  const mount = createMount(clock.view);
  const actions = [];
  const options = { playSession: Symbol(), onInteraction: (action) => actions.push(action) };
  await fixture({ mount, overflow: paging(), options });
  const artwork = await fixture({ mount, overflow: paging(), options: { ...options, pages: { page: "2" } } });
  const content = scrollContent(artwork);
  clock.advance(125);
  assert.deepEqual(position(content), [-157, 0]);
  assert.equal(clock.pending, 1);

  const pane = content.parentNode;
  const matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0, inverse() { return this; } };
  pane.getScreenCTM = () => matrix;
  mount.children[0].getBoundingClientRect = () => ({ width: 400, height: 240 });
  pane.listeners.get("pointerdown")({
    target: pane, pointerId: 1, pointerType: "touch", isPrimary: true, button: 0,
    clientX: 30, clientY: 20, timeStamp: 125,
  });
  assert.deepEqual(position(content), [-200, 0]);
  assert.equal(clock.pending, 0);

  const up = Object.assign(new Event("pointerup"), { pointerId: 1 });
  Object.defineProperty(up, "timeStamp", { value: 125 });
  clock.view.dispatchEvent(up);
  clock.advance(500);
  assert.deepEqual(position(content), [-200, 0]);
  assert.equal(clock.pending, 0);
  assert.deepEqual(actions, []);
});

test("a follower uses each observed scroll frame even with stale Page Controller options", async () => {
  const presenterClock = frameClock();
  const presenter = createMount(presenterClock.view);
  const followerClock = frameClock();
  const follower = createMount(followerClock.view);
  const actions = [];
  const play = { playSession: Symbol(), onInteraction: (action) => actions.push(action) };
  const render = async (mount, options) => scrollContent(await fixture({
    mount, overflow: paging(), options: { ...play, ...options },
  }));
  await render(presenter, {});
  await render(follower, { pages: { page: "0" } });
  const animation = await render(presenter, { pages: { page: "2" } });
  for (const [time, expected] of [[125, -157], [250, -187], [500, -200]]) {
    presenterClock.advance(time);
    const observation = JSON.parse(JSON.stringify(previewObservation(presenter)));
    assert.deepEqual(position(animation), [expected, 0]);
    assert.equal(observation.scroll[0][1][0], -expected);
    const copy = await render(follower, { pages: { page: "0" }, observation });
    assert.deepEqual(position(copy), [expected, 0]);
    followerClock.present();
    assert.equal(followerClock.pending, 0);
  }
  assert.deepEqual(actions, []);
});

test("a follower wheel uses the presenter's nested Play panes at a different zoom", async () => {
  const clock = frameClock();
  const mount = createMount(clock.view);
  clock.view.CSS = { escape: (key) => key, supports: () => false };
  clock.view.WheelEvent = class extends Event {
    constructor(type, { deltaX, deltaY, deltaMode, shiftKey, ...options }) {
      super(type, options);
      Object.assign(this, { deltaX, deltaY, deltaMode, shiftKey });
    }
  };
  const artwork = await fixture({ mount, nested: true, outerScroll: true, overflow: paging(),
    options: { playSession: Symbol(), onInteraction() {} } });
  const svg = mount.children[0];
  const outer = artwork.find((node) => node.getAttribute("data-fairy-scroll-key") === "root:component");
  const inner = scrollContent(artwork).parentNode.parentNode;
  const key = inner.getAttribute("data-fairy-scroll-key");
  assert.ok(key);
  assert.ok(outer.contains(inner));
  svg.ownerDocument = mount.ownerDocument;
  svg.querySelector = (selector) => selector === `[data-fairy-scroll-key="${key}"]` ? inner : null;
  for (const node of [svg, outer, inner]) node.getScreenCTM = () => ({ a: 2, b: 0, c: 0, d: 2 });
  inner.getClientRects = () => [{}];
  inner.dispatchEvent = (event) => {
    for (let target = inner; target && !event.cancelBubble; target = target.parentNode) target.listeners.get("wheel")?.(event);
  };
  const follower = { getScreenCTM: () => ({ a: 0, b: .5, c: -.5, d: 0 }) };
  const wheel = (deltaY, deltaMode, mods) => encodeScrollWheel(follower, { deltaX: 0, deltaY, deltaMode, ...mods });
  const positionFor = (key) => new Map(previewObservation(mount).scroll).get(key);
  assert.deepEqual(wheel(2.5, 1, { shiftKey: true }), { delta: [0, 80], page: false, shift: true });
  assert.deepEqual(wheel(-10000, 0), { delta: [0, -4096], page: false, shift: false });
  assert.equal(wheel(20, 0, { ctrlKey: true }), undefined);
  assert.equal(wheel(Infinity, 0), undefined);

  const input = wheel(2.5, 1);
  dispatchScrollWheel(svg, "root:removed", input);
  assert.equal(positionFor("root:component"), undefined);
  dispatchScrollWheel(svg, key, input);
  assert.deepEqual(positionFor(key), [200, 0]);
  assert.deepEqual(positionFor("root:component"), [0, 80]);
  dispatchScrollWheel(svg, key, input);
  assert.deepEqual(positionFor(key), [200, 0]);
  assert.deepEqual(positionFor("root:component"), [0, 160]);
  dispatchScrollWheel(svg, key, wheel(-1, 2));
  assert.deepEqual(positionFor(key), [100, 0]);
  assert.deepEqual(positionFor("root:component"), [0, 0]);
});

test("remote touch drag shares elastic frames and a disconnected follower releases its gesture", async () => {
  const clock = frameClock();
  const presenter = createMount(clock.view);
  const follower = createMount(frameClock().view);
  const play = { playSession: Symbol(), pages: { page: "0" }, onInteraction() {} };
  const render = async (mount, options = {}) => scrollContent(await fixture({ mount, overflow: paging(), options: { ...play, ...options } }));
  const content = await render(presenter);
  const viewport = content.parentNode;
  const key = viewport.getAttribute("data-fairy-scroll-gesture");
  presenter.firstElementChild.getScreenCTM = viewport.getScreenCTM = () => screenMatrix(2, 100, 200);
  presenter.setPointerCapture = () => assert.fail("a remote gesture does not own a browser pointer");

  const relay = (phase, samples, origin = "follower", id = 1) => applyPreviewScrollGesture(presenter, {
    origin, key, value: { id, phase, samples, ...(phase === "start" && { touch: true }) },
  });
  assert.equal(relay("start", [[20, 20, 0]]), false);
  assert.equal(relay("move", [[55, 20, 40]], "other"), false);
  assert.equal(relay("move", [[60, 20, 45]]), true);
  assert.deepEqual(position(content), [20, 0]);
  assert.deepEqual(previewObservation(presenter).scroll, [[key, [-20, 0]]]);
  const observed = await render(follower, { observation: previewObservation(presenter) });
  assert.deepEqual(position(observed), [20, 0]);
  assert.ok(observed.parentNode.hasAttribute("data-fairy-scroll-gesture"));
  assert.equal(relay("move", [[100, 20, 30]]), true);
  assert.equal(relay("end", [[100, 20, 50]], "follower", 2), false);
  assert.deepEqual(position(content), [20, 0]);

  clock.advance(2999);
  assert.deepEqual(position(content), [20, 0]);
  clock.advance(3000);
  assert.equal(viewport.hasAttribute("data-fairy-scroll-dragging"), false);
  clock.advance(3300);
  assert.deepEqual(position(content), [0, 0]);
  assert.equal(relay("move", [[60, 20, 3400]]), false);
  assert.equal(relay("start", [[20, 20, 0]], "follower", 2), false);
  assert.equal(relay("end", [[20, 20, 10]], "follower", 2), false);
  assert.equal(clock.pending, 0);
});

test("the scrollbar wrapper pages outside the authored bar locally and remotely", async () => {
  const clock = frameClock();
  const mount = createMount(clock.view);
  const path = "assets/Test/Bar.xml";
  const bar = { path, root: parseXml(`<component size="12,100" extention="ScrollBar">
    <displayList>
      <graph id="rail" name="bar" xy="2,20" size="8,60" visible="false" touchable="false"/>
      <graph id="thumb" name="grip" xy="2,20" size="8,18" type="rect"/>
      <graph id="forward" name="arrow2" xy="0,92" size="12,8" type="rect"/>
    </displayList><ScrollBar fixedGripSize="true"/>
  </component>`) };
  const component = { path: "assets/Test/Scroll.xml", root: parseXml(`<component size="100,100"
    overflow="scroll" scrollBar="visible" scrollBarRes="ui://scroll00bar,">
    <displayList><graph id="body" size="40,400" type="rect"/></displayList>
  </component>`) };
  const catalog = { settings: { Common: { scrollStep: 25 } }, resources: [
    { packageId: "scroll00", id: "bar", path, kind: "component" },
  ] };
  const result = await renderPreview({ mount, component, catalog, loadComponent: () => bar,
    options: { onInteraction() {}, playSession: Symbol() } });
  assert.deepEqual(result.diagnostics, []);
  const stage = mount.firstElementChild;
  const nodes = [...descendants(stage)];
  const track = nodes.find((node) => node.hasAttribute("data-fairy-scrollbar-track"));
  const thumb = nodes.find((node) => node.getAttribute("role") === "scrollbar");
  const arrow = nodes.find((node) => node.getAttribute("data-fairy-scrollbar-arrow") === "arrow2");
  const key = "root:component";
  const positionY = () => new Map(previewObservation(mount).scroll).get(key)[1];
  assert.equal(track.getAttribute("data-fairy-scrollbar"), "vertical");
  assert.ok(track.contains(arrow) && track.contains(thumb));
  const matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0, inverse() { return this; } };
  stage.getScreenCTM = track.getScreenCTM = () => matrix;

  const press = (y, control) => {
    let handled = false;
    track.listeners.get("pointerdown")({ button: 0, isTrusted: true, clientX: 3, clientY: y,
      composedPath: () => control ? [{ matches: () => true }, track] : [track],
      stopPropagation() { handled = true; } });
    return handled;
  };
  assert.equal(press(89), true, "the wrapper below the authored bar still pages forward");
  assert.equal(positionY(), 100);
  assert.equal(press(95, arrow), false);
  assert.equal(press(47, thumb), false);
  assert.equal(positionY(), 100);
  let arrowStopped = false;
  arrow.listeners.get("pointerdown")({ button: 0, stopPropagation() { arrowStopped = true; } });
  assert.equal(arrowStopped, true);
  assert.equal(positionY(), 125, "the arrow takes a single step on press");
  arrow.listeners.get("click")({ target: { closest: () => arrow }, button: 0, detail: 1 });
  assert.equal(positionY(), 125, "the pointer's click after release does not step again");
  arrow.listeners.get("keyup")({ target: { closest: () => arrow }, key: "Enter", preventDefault() {} });
  assert.equal(positionY(), 150, "keyboard activation still takes one step");

  const relay = (phase, x, y, time) => applyPreviewScrollGesture(mount, {
    key: track.getAttribute("data-fairy-scroll-gesture"), origin: "follower",
    value: { id: 1, phase, samples: [[x, y, time]], ...(phase === "start" && { touch: false }) },
  });
  assert.equal(relay("start", 3, 10, 0), true);
  assert.equal(positionY(), 50, "the wrapper above the authored bar pages backward through Team View");
  assert.equal(relay("end", 3, 89, 100), true);
  assert.equal(positionY(), 50, "moving and releasing a track press cannot move the grip");

  const follower = createMount(), reference = createMount();
  const playSession = Symbol();
  const drawObserved = (target, scroll) => renderPreview({ mount: target, component, catalog, loadComponent: () => bar,
    options: { playSession, observation: { scroll }, onInteraction() { assert.fail("a follower must not emit an action"); } } });
  const getPane = (art) => [...descendants(art)].find(node => node.getAttribute("data-fairy-scroll-gesture") === key);
  const getThumb = (art) => [...descendants(art)].find(node => node.getAttribute("role") === "scrollbar");
  const initial = await drawObserved(follower, []);
  const svg = follower.firstElementChild, content = getPane(svg).children.at(-1), grip = getThumb(svg);
  for (const scroll of [[[key, [0, 75.25]]], [[key, [0, -10]]], [[key, [0, 330]]], []]) {
    await drawObserved(reference, scroll);
    assert.equal(applyObservedPreviewScroll(follower, component.root, playSession, scroll), initial);
    assert.equal(follower.firstElementChild, svg);
    assert.equal(getThumb(svg), grip);
    assert.deepEqual(position(content), position(getPane(reference.firstElementChild).children.at(-1)));
    const refGrip = getThumb(reference.firstElementChild);
    assert.deepEqual(position(grip), position(refGrip));
    assert.equal(grip.getAttribute("aria-valuenow"), refGrip.getAttribute("aria-valuenow"));
    assert.deepEqual(previewObservation(follower).scroll, scroll);
  }
  assert.equal(applyObservedPreviewScroll(follower, component.root, Symbol(), [[key, [0, 150]]]), undefined);
  assert.equal(applyObservedPreviewScroll(follower, component.root, playSession, [[key, [0, 150]], ["removed", [0, 10]]]), undefined);
  assert.deepEqual(position(content), [0, 0], "an unsupported sample does not partially move a known pane");
});

test("scrollbar grip sizes and positions follow FairyGUI in both directions", async () => {
  const cases = [
    [26, 44, 22, 12, 9, 8, 8],
    [26, 46, 23, 13, 1, 3.5, 4],
    [30, 44, 22, 15, 7, 6.5, 6],
    [30, 58, 29, 14, 14, 10.5, 10],
  ];
  for (const [axis, direction] of ["horizontal", "vertical"].entries()) {
    const pair = (length, cross) => axis === 0 ? [length, cross] : [cross, length];
    const url = "ui://scroll00bar";
    for (const [extent, content, track, length, offset, editorPosition, unityPosition] of cases) {
      const bar = { path: "bar", root: parseXml(`<component size="${pair(extent, 8)}" extention="ScrollBar">
        <displayList><graph id="track" name="bar" xy="${pair(3, 0)}" size="${pair(track, 8)}" type="rect"/>
        <graph id="thumb" name="grip" xy="0,0" size="${pair(5, 8)}" type="rect"/></displayList><ScrollBar/>
      </component>`) };
      const component = { path: "pane", root: parseXml(`<component size="${pair(extent, 100)}" overflow="scroll"
        scroll="${direction}" scrollBar="visible" scrollBarRes="${axis === 0 ? ',' + url : url + ','}">
        <displayList><graph id="body" xy="0,0" size="${pair(content, 20)}" type="rect"/></displayList>
      </component>`) };
      for (const [engine, expected] of [["", editorPosition], ["Unity", unityPosition]]) {
        const mount = createMount();
        const catalog = { engine, resources: [{ packageId: "scroll00", id: "bar", path: "bar", kind: "component" }] };
        await renderPreview({ mount, component, catalog, loadComponent: () => bar,
          options: { onInteraction() {}, observation: { scroll: [["root:component", pair(offset, 0)]] } } });
        const grip = [...descendants(mount)].find((node) => node.getAttribute("role") === "scrollbar");
        assert.equal(Number(grip.firstElementChild.getAttribute(axis === 0 ? "width" : "height")), length);
        assert.equal(position(grip)[axis], expected);
      }
    }
  }
});

test("page-mode scrollbar grip uses directional thresholds on a short last page", async () => {
  const path = "assets/Test/Bar.xml";
  const bar = { path, root: parseXml(`<component size="12,100" extention="ScrollBar">
    <displayList>
      <graph id="rail" name="bar" xy="2,20" size="8,60"/>
      <graph id="thumb" name="grip" xy="2,20" size="8,18"/>
    </displayList><ScrollBar fixedGripSize="true"/>
  </component>`) };
  const component = { path: "assets/Test/Scroll.xml", root: parseXml(`<component size="100,100"
    overflow="scroll" scrollBar="visible" scrollBarRes="ui://scroll00bar," scrollBarFlags="8">
    <displayList><graph id="body" size="40,240" type="rect"/></displayList>
  </component>`) };
  for (const [start, requested, expected] of [[100, 120, 140], [140, 120, 100], [100, 111, 100], [140, 129, 140]]) {
    const mount = createMount(frameClock().view);
    const result = await renderPreview({ mount, component, loadComponent: () => bar, catalog: { resources: [
      { packageId: "scroll00", id: "bar", path, kind: "component" },
    ] }, options: { onInteraction() {} } });
    assert.deepEqual(result.diagnostics, []);
    const stage = mount.firstElementChild;
    const nodes = [...descendants(stage)];
    const track = nodes.find((node) => node.hasAttribute("data-fairy-scrollbar-track"));
    const thumb = nodes.find((node) => node.getAttribute("role") === "scrollbar");
    stage.getScreenCTM = track.getScreenCTM = () => screenMatrix();
    const gesture = (phase, position, time) => applyPreviewScrollGesture(mount, {
      origin: "follower", key: thumb.getAttribute("data-fairy-scroll-gesture"),
      value: { id: 1, phase, samples: [[3, 20 + 42 * position / 140, time]], ...(phase === "start" && { touch: false }) },
    });
    assert.equal(gesture("start", 0, 0), true);
    assert.equal(gesture("move", start, 40), true);
    assert.deepEqual(previewObservation(mount).scroll, [["root:component", [0, start]]]);
    assert.equal(gesture("move", requested, 80), true);
    assert.equal(gesture("end", requested, 120), true);
    assert.deepEqual(previewObservation(mount).scroll, [["root:component", [0, expected]]], `${start} → ${requested}`);
  }
});

test("scrollable list fitting, clipping and offsets share the native one-unit minimum viewport", async () => {
  const item = parseXml(`<component size="20,10"><displayList>
    <graph id="paint" type="rect" size="20,10" lineSize="0" fillColor="#987abc">
      <relation target="" sidePair="width-width,height-height"/></graph></displayList></component>`);
  const bar = parseXml(`<component size="20,40" extention="ScrollBar"><displayList>
    <graph id="track" name="bar" type="rect" size="20,40"/><graph id="thumb" name="grip" type="rect" size="20,10"/>
    </displayList><ScrollBar/></component>`);
  const resources = ["item", "bar"].map(id => ({ packageId: "minimum1", path: id, id, kind: "component" }));
  const cases = [
    ['size="21,40" margin="0,0,10,10"', [1, 10], [1, 40]],
    ['size="20,40" margin="0,0,10,10"', [1, 10], [1, 40]],
    ['size="10,40" margin="0,0,10,10"', [1, 10], [1, 40]],
    ['size="20,40" scrollBar="visible" scrollBarRes="ui://minimum1bar,"', [1, 10], [1, 40]],
    ['size="40,20" margin="10,10,0,0" layout="row"', [20, 1], [40, 1]],
    ['size="20,40" margin="0,0,10,10" scrollBarFlags="2176"', [1, 10], [21, 40]],
    ['size="20,40" margin="0,0,10,10" overflow="visible"', [0, 10], null],
  ];
  for (const [attrs, paintSize, clipSize] of cases) for (const playing of [false, true]) {
    const scroll = clipSize ? 'overflow="scroll" scroll="both"' : "";
    const flags = clipSize && !attrs.includes("scrollBarFlags=") ? 'scrollBarFlags="128"' : "";
    const defaultBar = attrs.includes("scrollBar=") ? "" : 'scrollBar="hidden"';
    const root = parseXml(`<component size="100,100"><displayList>
      <list id="list" ${scroll} ${flags} ${defaultBar} ${attrs} autoItemSize="true" defaultItem="ui://minimum1item"><item/></list>
      </displayList></component>`);
    const mount = createMount();
    const result = await renderPreview({ mount, component: { path: "min.xml", root }, catalog: { engine: "Unity", resources },
      loadComponent: path => ({ path, root: path === "item" ? item : bar }), options: playing ? {
        onInteraction() {}, observation: { scroll: [["root/0:0:0", [99, 99]]] },
      } : {} });
    assert.deepEqual(result.diagnostics, [], attrs);
    const nodes = [...descendants(mount)];
    const sizeOf = node => ["width", "height"].map(axis => Number(node.getAttribute(axis)));
    const paint = nodes.find(node => node.getAttribute("fill") === "rgba(152,122,188,1)");
    assert.deepEqual(sizeOf(paint), paintSize, attrs);
    const viewport = nodes.find(node => node.hasAttribute("clip-path"));
    if (clipSize) {
      const clipId = viewport.getAttribute("clip-path").slice(5, -1);
      assert.deepEqual(sizeOf(nodes.find(node => node.id === clipId).firstElementChild), clipSize, attrs);
      assert.deepEqual(position(viewport.children.at(-1)), [0, 0], attrs);
    } else assert.equal(viewport, undefined);
  }
});

test("a floating on-demand scrollbar expands the fitting list items and clip by its real thickness", async () => {
  const templates = new Map([
    ["barV", `<component size="10,100" extention="ScrollBar"><displayList>
      <graph id="track" name="bar" size="10,100"/><graph id="thumb" name="grip" size="10,15"/>
      </displayList><ScrollBar/></component>`],
    ["barH", `<component size="100,10" extention="ScrollBar"><displayList>
      <graph id="track" name="bar" size="100,10"/><graph id="thumb" name="grip" size="15,10"/>
      </displayList><ScrollBar/></component>`],
  ]);
  for (const horizontal of [false, true]) for (const overflow of [false, true]) {
    const axis = horizontal ? 1 : 0;
    const length = overflow ? 130 : 20;
    const itemSize = horizontal ? [length, 30] : [30, length];
    templates.set("item", `<component size="${itemSize}"><displayList>
      <graph id="paint" size="${itemSize}" type="rect" lineSize="0" fillColor="#987abc">
      <relation target="" sidePair="width-width,height-height"/></graph></displayList></component>`);
    for (const flags of [4, 1024, 1028]) {
      const mount = createMount();
      const layout = horizontal ? "row" : "column";
      const scroll = horizontal ? "horizontal" : "both";
      const cross = !overflow && flags === 1028 ? 110 : overflow && flags === 4 ? 90 : 100;
      const component = { path: "page", root: parseXml(`<component size="150,150"><displayList>
        <list id="list" size="100,100" layout="${layout}" scroll="${scroll}" overflow="scroll"
          scrollBar="visible" scrollBarRes="ui://demand01barV,ui://demand01barH" scrollBarFlags="${flags}"
          autoItemSize="true" defaultItem="ui://demand01item"><item/></list>
      </displayList></component>`) };
      const catalog = { engine: "Unity", resources: [...templates.keys()].map((id) => ({ packageId: "demand01", id, path: id, kind: "component" })) };
      const result = await renderPreview({ mount, component, catalog,
        loadComponent: (path) => ({ path, root: parseXml(templates.get(path)) }), options: { onInteraction() {} } });
      assert.deepEqual(result.diagnostics, []);
      const nodes = [...descendants(mount)];
      const extent = axis ? "height" : "width";
      const rowPaint = nodes.find((node) => node.getAttribute("fill") === "rgba(152,122,188,1)");
      assert.equal(Number(rowPaint.getAttribute(extent)), cross);
      const viewport = nodes.find((node) => node.hasAttribute("clip-path"));
      const clipId = viewport.getAttribute("clip-path").slice(5, -1);
      const clip = nodes.find((node) => node.id === clipId).firstElementChild;
      assert.equal(Number(clip.getAttribute(extent)), cross);
      const bars = nodes.filter((node) => node.hasAttribute("data-fairy-scrollbar"));
      assert.equal(bars.some((node) => node.getAttribute("data-fairy-scrollbar") === (horizontal ? "horizontal" : "vertical")), overflow || flags === 1024);
      if (!overflow && flags & 4) assert.equal(bars.length, 0, "the expanded rows do not create a second scroll bar");
    }
  }
});

async function nestedDragFixture(mount, {
  options, innerTouch = true, zoom = 1, innerDirection = "horizontal", outerDirection = "horizontal", bounce = false, engine,
} = {}) {
  const flags = 256 | (bounce ? 64 : 128) | (innerTouch ? 0 : 32);
  const overflow = `overflow="scroll" scroll="${innerDirection}" scrollBarFlags="${flags}"`;
  const layout = innerDirection === "vertical" ? "column" : "pagination";
  const artwork = await fixture({ mount, nested: true, outerScroll: outerDirection, overflow, layout, options, engine });
  const outerTarget = artwork.find((node) => node.getAttribute("data-fairy-scroll-key") === "root:component");
  const innerTarget = artwork.find((node) => node.getAttribute("data-fairy-scroll-key")?.startsWith("root/"));
  const view = (target) => target.children.find((node) => node.hasAttribute("data-fairy-scroll"));
  const outer = view(outerTarget);
  const inner = view(innerTarget);
  assert.ok(outer.contains(inner));

  const matrix = (left = 0, top = 0) => screenMatrix(zoom, 100 + left * zoom, 200 + top * zoom);
  const content = (viewport) => viewport.children.at(-1);
  const read = (viewport, direction) => position(content(viewport))[Number(direction === "vertical")];
  const readPositions = () => [read(inner, innerDirection), read(outer, outerDirection)];
  mount.firstElementChild.getScreenCTM = outer.getScreenCTM = () => matrix();
  inner.getScreenCTM = () => matrix(...position(content(outer)));
  mount.firstElementChild.getBoundingClientRect = () => ({ width: 400 * zoom, height: 240 * zoom });
  return { inner, outer, innerKey: innerTarget.getAttribute("data-fairy-scroll-key"), readPositions };
}

test("one local pointer drags both nested horizontal Play panes", async () => {
  const clock = frameClock();
  const mount = createMount(clock.view);
  const { inner, outer, readPositions } = await nestedDragFixture(mount, {
    options: { playSession: Symbol(), onInteraction() {} },
  });
  clock.present();
  const captures = [];
  mount.setPointerCapture = (id) => captures.push(id);
  mount.hasPointerCapture = () => captures.length === 1;
  mount.releasePointerCapture = (id) => assert.deepEqual(captures.splice(0), [id]);
  const target = inner.firstElementChild;
  const down = { target, pointerId: 1, pointerType: "touch", isPrimary: true, button: 0, clientX: 160, clientY: 220, timeStamp: 0 };
  for (let node = target; node; node = node.parentNode) node.listeners.get("pointerdown")?.(down);
  const pointer = (type) => {
    const event = Object.assign(new Event(type, { cancelable: true }), { pointerId: 1, clientX: 100, clientY: 220 });
    Object.defineProperty(event, "timeStamp", { value: 45 });
    clock.view.dispatchEvent(event);
    return event;
  };
  assert.equal(pointer("pointermove").defaultPrevented, true);
  assert.deepEqual(readPositions(), [-60, -60]);
  assert.deepEqual(captures, [1]);
  for (const pane of [inner, outer]) assert.ok(pane.hasAttribute("data-fairy-scroll-dragging"));
  const released = [];
  mount.ownerDocument.elementFromPoint = () => outer.firstElementChild;
  for (const [name, pane] of [["inner", inner], ["outer", outer]]) {
    const removeAttribute = pane.removeAttribute.bind(pane);
    pane.removeAttribute = (attribute) => {
      if (attribute === "data-fairy-scroll-dragging") released.push(name);
      removeAttribute(attribute);
    };
  }
  pointer("pointerup");
  assert.deepEqual(readPositions(), [-60, -60]);
  assert.deepEqual(captures, []);
  assert.deepEqual(released, ["outer", "inner"]);
  assert.equal(clock.pending, 0);
  for (const pane of [inner, outer]) assert.equal(pane.hasAttribute("data-fairy-scroll-dragging"), false);
});

test("remote nested drag re-reads the inner transform and the outer pane keeps moving past the inner edge", async () => {
  const clock = frameClock();
  const presenter = createMount(clock.view);
  const follower = createMount(frameClock().view);
  const options = { playSession: Symbol(), onInteraction() {} };
  const { inner, outer, innerKey, readPositions } = await nestedDragFixture(presenter, { options, zoom: 2 });
  clock.present();
  presenter.setPointerCapture = () => assert.fail("a remote drag does not capture a presenter pointer");
  const relay = (phase, samples, origin = "watcher") => applyPreviewScrollGesture(presenter, {
    key: innerKey, origin, value: { id: 1, phase, samples, ...(phase === "start" && { touch: true }) },
  });
  assert.equal(relay("start", [[60, 20, 0]]), false);
  assert.equal(relay("move", [[0, 20, 45]], "other-watcher"), false);
  assert.deepEqual(readPositions(), [0, 0]);
  assert.equal(relay("move", [[0, 20, 45]]), true);
  assert.deepEqual(readPositions(), [-60, -60]);
  assert.equal(relay("move", [[-80, 20, 90]]), true);
  assert.deepEqual(readPositions(), [-80, -140]);
  assert.equal(relay("move", [[-300, 20, 135]]), true);
  assert.deepEqual(readPositions(), [-200, -360]);
  assert.equal(relay("move", [[-560, 20, 180]]), true);
  assert.deepEqual(readPositions(), [-200, -620]);

  const observation = JSON.parse(JSON.stringify(previewObservation(presenter)));
  const observed = new Map(observation.scroll);
  assert.deepEqual(observed.get(innerKey), [200, 0]);
  assert.deepEqual(observed.get("root:component"), [620, 0]);
  const copy = await nestedDragFixture(follower, { options: { ...options, observation } });
  assert.deepEqual(copy.readPositions(), [-200, -620]);
  assert.equal(relay("end", [[-560, 20, 190]]), true);
  assert.deepEqual(readPositions(), [-200, -620]);
  assert.equal(clock.pending, 0);
  for (const pane of [inner, outer]) assert.equal(pane.hasAttribute("data-fairy-scroll-dragging"), false);
});

test("a touch-disabled inner Play pane still lets its outer pane receive the remote drag", async () => {
  const mount = createMount(frameClock().view);
  const { inner, outer, innerKey, readPositions } = await nestedDragFixture(mount, {
    options: { playSession: Symbol(), onInteraction() {} }, innerTouch: false,
  });
  assert.equal(inner.hasAttribute("data-fairy-scroll-gesture"), false);
  assert.equal(outer.getAttribute("data-fairy-scroll-gesture"), "root:component");
  const relay = (key, phase, samples) => applyPreviewScrollGesture(mount, {
    key, origin: "watcher", value: { id: 1, phase, samples, ...(phase === "start" && { touch: true }) },
  });
  assert.equal(relay(innerKey, "start", [[60, 20, 0]]), false);
  assert.equal(relay("root:component", "start", [[60, 20, 0]]), false);
  assert.equal(relay("root:component", "move", [[0, 20, 45]]), true);
  assert.deepEqual(readPositions(), [0, -60]);
  assert.equal(relay("root:component", "end", [[0, 20, 50]]), true);
});

async function readNestedMouseDrag(layout, deltas) {
  const mount = createMount(frameClock().view);
  const options = { playSession: Symbol(), onInteraction() {} };
  const { innerKey, readPositions } = await nestedDragFixture(mount, { ...layout, options });
  const relay = (value) => applyPreviewScrollGesture(mount, { key: innerKey, origin: "watcher", value: { id: 1, ...value } });
  assert.equal(relay({ phase: "start", samples: [[60, 20, 0]], touch: false }), false);
  const frames = deltas.map(([x, y], index) => {
    relay({ phase: "move", samples: [[60 + x, 20 + y, (index + 1) * 45]] });
    return readPositions();
  });
  relay({ phase: "cancel", samples: [] });
  return frames;
}

test("nested Play panes claim diagonal mouse drags in inside-to-outside order, including exact ties", async () => {
  const horizontalFirst = { innerDirection: "horizontal", outerDirection: "vertical" };
  const verticalFirst = { innerDirection: "vertical", outerDirection: "horizontal" };
  assert.deepEqual(await readNestedMouseDrag(horizontalFirst, [[-12, -24]]), [[-12, -24]]);
  assert.deepEqual(await readNestedMouseDrag(verticalFirst, [[-12, -24]]), [[-24, 0]]);
  assert.deepEqual(await readNestedMouseDrag(horizontalFirst, [[-8, -8]]), [[-8, -8]]);
});

test("sub-threshold mouse samples prime both axes, waiting panes can join, and claimed panes stay active", async () => {
  const layout = { innerDirection: "horizontal", outerDirection: "vertical" };
  const deltas = [[-3, -2], [-12, -24], [-24, -26], [-40, -28], [-6, -15]];
  assert.deepEqual(await readNestedMouseDrag(layout, deltas), [[0, 0], [0, -24], [-24, -26], [-40, -28], [-6, -15]]);
});

test("nested Play mouse drag keeps fractional travel and truncates only elastic excess", async () => {
  assert.deepEqual(await readNestedMouseDrag({}, [[-8.5, 0]]), [[-8.5, -8.5]]);
  assert.deepEqual(await readNestedMouseDrag({ bounce: true }, [[9.75, 0]]), [[4, 0]]);
  assert.deepEqual(await readNestedMouseDrag({ bounce: true }, [[-208.5, 0]]), [[-204, -208.5]]);
});

test("Unity Play keeps the local drag in one pane through its edge until cancellation", async () => {
  const clock = frameClock();
  const mount = createMount(clock.view);
  const { inner, outer, readPositions } = await nestedDragFixture(mount, {
    engine: "Unity", options: { playSession: Symbol(), onInteraction() {} },
  });
  let captured;
  mount.setPointerCapture = (id) => { captured = id; };
  mount.hasPointerCapture = (id) => captured === id;
  mount.releasePointerCapture = () => { captured = undefined; };
  function press(target, pointerId, timeStamp) {
    const down = { target, pointerId, pointerType: "mouse", isPrimary: true, button: 0, clientX: 160, clientY: 220, timeStamp };
    for (let node = target; node; node = node.parentNode) node.listeners.get("pointerdown")?.(down);
  }
  function send(type, pointerId, clientX, timeStamp) {
    const event = Object.assign(new Event(type, { cancelable: true }), { pointerId, clientX, clientY: 220 });
    Object.defineProperty(event, "timeStamp", { value: timeStamp });
    clock.view.dispatchEvent(event);
  }
  press(inner.firstElementChild, 1, 0);
  send("pointermove", 1, 119.75, 45);
  assert.deepEqual(readPositions(), [-40, 0]);
  send("pointermove", 1, -350, 90);
  assert.deepEqual(readPositions(), [-200, 0]);
  assert.equal(captured, 1);
  assert.equal(outer.hasAttribute("data-fairy-scroll-dragging"), false);
  send("pointercancel", 1, -350, 120);
  assert.equal(captured, undefined);
  assert.equal(inner.hasAttribute("data-fairy-scroll-dragging"), false);

  press(outer.firstElementChild, 2, 160);
  send("pointermove", 2, 120, 205);
  assert.deepEqual(readPositions(), [-200, -40]);
  send("pointerup", 2, 120, 235);
});

test("Unity Play uses the first pane to accept a relayed diagonal drag", async () => {
  const layout = { engine: "Unity", innerDirection: "horizontal", outerDirection: "vertical" };
  assert.deepEqual(await readNestedMouseDrag(layout, [[-12.5, -24.5], [-3, -28.9]]), [[-12, 0], [-3, 0]]);
  assert.deepEqual(await readNestedMouseDrag(layout, [[-3, -2], [-12.5, -24.5], [-40.9, -28.9]]), [[0, 0], [0, -24], [0, -28]]);
  assert.deepEqual(await readNestedMouseDrag(layout, [[-8, -8]]), [[-8, 0]]);
});

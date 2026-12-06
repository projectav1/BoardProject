import assert from "node:assert/strict";
import test from "node:test";
import { installFairyLivePanels } from "../widgets/studio/fairy-live-panels.mjs";

function panelNode(localName, attributes = {}, childNodes = []) {
  return {
    localName, childNodes, nodeType: 1, dataset: {}, style: { getPropertyValue() {} }, alt: "",
    addEventListener() {}, matches: () => false, scrollTop: 0, scrollLeft: 0,
    getAttribute: name => attributes[name] ?? null,
    hasAttribute: name => Object.hasOwn(attributes, name),
    setAttribute(name, value) { attributes[name] = value; },
    append(child) { childNodes.push(child); },
    set src(value) { attributes.src = value; },
    get outerHTML() {
      const attrs = Object.entries(attributes).map(([key, value]) => ` ${key}="${value}"`).join("");
      return `<${localName}${attrs}>${childNodes.map(child => child.outerHTML).join("")}</${localName}>`;
    },
  };
}

function libraryPanels(scroller) {
  const library = panelNode("section", {}, [scroller]);
  library.querySelector = () => scroller;
  return installFairyLivePanels({ document: {
    defaultView: { crypto, MutationObserver: class { observe() {} }, addEventListener() {} },
    baseURI: "http://atolye.test/studio", location: { origin: "http://atolye.test" },
    createElement: panelNode, addEventListener() {}, getElementById() {},
    querySelector: selector => selector === "#packages-panel" ? library : undefined,
  } });
}

test("the shared library keeps derived TGA thumbnails and admits only expected image query parameters", () => {
  const file = "/api/workspaces/12345678-1234-1234-1234-123456789012/file?";
  const tga = file + "path=assets%2FGame%2FIcon.TGA&rev=2";
  const png = file + "path=assets%2FGame%2FIcon.png&rev=2";
  const valid = [tga + "&view=png", png];
  const rejected = [tga, tga + "&view=jpeg", tga + "&view=png&path=other", png + "&view=png", "http://elsewhere.test" + tga + "&view=png"];
  const list = panelNode("div", {}, [...valid, ...rejected].map(src => panelNode("img", { src })));
  list.getBoundingClientRect = () => ({ height: 0 });

  const markup = libraryPanels(list).snapshot().library;
  assert.deepEqual([...markup.matchAll(/<img src="([^"]+)"/g)].map(match => match[1]), valid);
});

test("a capped panel capture measures each row once even when markup retries at smaller limits", () => {
  const measures = new Map();
  let copies = 0;
  const rows = Array.from({ length: 80 }, (_, index) => {
    const children = Array.from({ length: 16 }, () => panelNode("span", { title: "x".repeat(240) }));
    const row = panelNode("div", { title: String(index) }, children);
    const get = row.getAttribute;
    row.getAttribute = name => { if (name === "class") copies++; return get(name); };
    row.getBoundingClientRect = () => {
      measures.set(index, (measures.get(index) ?? 0) + 1);
      return { top: index * 10, bottom: index * 10 + 10, height: 10 };
    };
    return row;
  });
  const list = panelNode("div", {}, rows);
  list.getBoundingClientRect = () => ({ top: 0, bottom: 800, height: 800 });

  const markup = libraryPanels(list).snapshot().library;
  assert.ok(copies > measures.size, "the fixture exercised repeated serialization attempts");
  assert.ok(markup.length > 0 && markup.length <= 60000);
  assert.ok(measures.size > 10);
  assert.ok([...measures.values()].every(count => count === 1));
});

test("mirrored hierarchy visibility and lock icons retain their exact presentation hooks", () => {
  const controls = ["visible", "locked", "unknown"].map(value => panelNode("button", {
    class: "icon-button object-toggle untrusted-class", "data-object-control": value, "aria-pressed": "true",
  }));
  const list = panelNode("div", {}, controls);
  list.getBoundingClientRect = () => ({ height: 0 });
  const markup = libraryPanels(list).snapshot().library;
  assert.equal((markup.match(/class="icon-button object-toggle"/g) ?? []).length, 3);
  assert.ok(markup.includes('data-object-control="visible"'));
  assert.ok(markup.includes('data-object-control="locked"'));
  assert.ok(!markup.includes('data-object-control="unknown"'));
  assert.ok(!markup.includes("untrusted-class"));
});

test("live panel snapshots reuse geometry until layout or a pane size changes", () => {
  let libraryWidth = 320;
  let inspectorWidth = 280;
  let measurements = 0;
  let mutation;
  let resize;
  const workspace = {};
  const library = { getBoundingClientRect() {
    measurements++;
    return { width: libraryWidth, height: 600 };
  } };
  const inspector = { getBoundingClientRect() {
    measurements++;
    return { width: inspectorWidth };
  } };
  const elements = { workspace, "left-panel": library, "right-panel": inspector };
  const observed = new Set();
  const win = {
    crypto: { getRandomValues: bytes => bytes.fill(0x12) },
    MutationObserver: class {
      constructor(callback) { mutation = callback; }
      observe() {}
    },
    ResizeObserver: class {
      constructor(callback) { resize = callback; }
      observe(element) { observed.add(element); }
    },
    requestAnimationFrame: () => 1,
    addEventListener() {},
  };
  const panels = installFairyLivePanels({ document: {
    defaultView: win, getElementById: (id) => elements[id], querySelector: () => null, addEventListener() {},
  } });
  assert.deepEqual(observed, new Set([library, inspector]));
  const initial = panels.snapshot();
  assert.deepEqual(initial.layout, { library: 320, inspector: 280, packages: 0, libraryOpen: true, inspectorOpen: true });
  assert.equal(panels.snapshot(), initial);
  assert.ok(Object.isFrozen(initial) && Object.isFrozen(initial.layout));
  assert.equal(measurements, 2);

  inspectorWidth = 360;
  resize();
  assert.equal(panels.snapshot().layout.inspector, 360);
  assert.equal(initial.layout.inspector, 280);
  assert.equal(measurements, 4);

  libraryWidth = 0;
  mutation();
  assert.equal(panels.snapshot().layout.libraryOpen, false);
  assert.equal(measurements, 6);
});

test("mirrored search sends only the latest keystroke and cancels when leaving the shared view", () => {
  const listeners = new Map(), sent = [];
  let timer;
  const panels = installFairyLivePanels({
    document: {
      defaultView: {
        crypto,
        MutationObserver: class { observe() {} },
        setTimeout(callback, delay) { assert.equal(delay, 60); return timer = callback; },
        clearTimeout(callback) { if (timer === callback) timer = undefined; },
        addEventListener() {},
      },
      getElementById() {},
      querySelector() {},
      addEventListener(name, listener) { listeners.set(name, listener); },
    },
    onInteract: (action) => sent.push(action),
  });
  const input = {
    dataset: { fairyPanelKey: "view-search", fairyPanelControl: "filter" },
    closest(selector) { return selector === "[data-fairy-panel-key]" ? this : {}; },
  };
  for (const value of ["c", "ca", "cannon"]) {
    input.value = value;
    listeners.get("input")({ target: input });
  }
  assert.deepEqual(sent, []);
  timer();
  assert.deepEqual(sent, [{ kind: "choose", key: "view-search", value: "cannon" }]);
  input.value = "cancel me";
  listeners.get("input")({ target: input });
  panels.hide();
  assert.equal(timer, undefined);
});

test("live canvas frames leave a pending panel scroll in place until the presenter replies or the request expires", () => {
  const listeners = new Map(), timers = new Map(), sent = [];
  let nextTimer = 0, reads = 0, mirror;
  function node(localName, attributes = {}) {
    const children = [];
    let y = 0;
    return { localName, nodeType: 1, childNodes: children, style: { getPropertyValue() {} }, dataset: {}, classList: Object.assign([], { add() {} }),
      get scrollLeft() { reads++; return 0; }, get scrollTop() { reads++; return y; },
      scrollTo(_x, top) { y = Math.min(top, this.scrollLimit ?? Infinity); }, querySelector: () => children[0], matches: () => false,
      getAttribute: (name) => attributes[name] ?? null, hasAttribute: (name) => Object.hasOwn(attributes, name),
      getBoundingClientRect: () => ({ height: 0 }), addEventListener() {}, setAttribute(name, value) { attributes[name] = value; },
      removeAttribute(name) { delete attributes[name]; }, contains: () => false, remove() {},
      append(child) { children.push(child); child.closest = () => this; }, outerHTML: `<${localName}></${localName}>`,
    };
  }
  const original = node("aside"), scroller = node("div", { class: "object-tree" }), tabs = node("nav");
  original.append(scroller);
  original.after = (next) => { mirror = next; mirror.childNodes[0].scrollLimit = 60; };
  // Installing the next pane changes the available scroll range of the hierarchy.
  tabs.after = () => { mirror.childNodes[0].scrollLimit = 300; };
  scroller.scrollTo(0, 30);
  const parsedPanel = node("aside");
  parsedPanel.append(node("div", { class: "object-tree", "data-fairy-panel-key": "view-scroll", "data-fairy-panel-control": "scroll" }));
  const panels = installFairyLivePanels({
    document: {
      defaultView: { crypto, MutationObserver: class { observe() {} }, addEventListener() {},
        setTimeout(callback, delay) { timers.set(++nextTimer, { callback, delay }); return nextTimer; },
        clearTimeout(id) { timers.delete(id); } },
      getElementById() {}, querySelector: (selector) => ({ ".hierarchy-panel": original, "#component-tabs": tabs })[selector],
      createElement: (tag) => tag === "template" ? { content: {}, set innerHTML(markup) {
        this.content.firstElementChild = markup.startsWith("<nav>") ? node("nav") : parsedPanel;
      } } : node(tag),
      addEventListener: (name, callback) => listeners.set(name, callback),
    },
    onInteract: (action) => sent.push(action),
  });
  const payload = (y) => ({ hierarchy: "<aside><div></div></aside>", tabs: "<nav></nav>", scroll: { hierarchy: [0, y] } });
  const fireTimer = (delay) => {
    const [id, { callback }] = [...timers].find(([, timer]) => timer.delay === delay);
    timers.delete(id);
    callback();
  };
  panels.show(payload(80));
  const receiver = mirror.childNodes[0];
  const notifyScroll = () => listeners.get("scroll")({ target: receiver });
  assert.equal(receiver.scrollTop, 80, "scroll uses the range after both panes are installed");
  notifyScroll();
  receiver.scrollTo(0, 180);
  notifyScroll();
  reads = 0;
  for (let i = 0; i < 10; i++) panels.show(payload(80));
  assert.equal(reads, 0);
  assert.equal(receiver.scrollTop, 180);
  fireTimer(60);
  assert.deepEqual(sent, [{ kind: "choose", key: "view-scroll", value: "0,180" }]);
  panels.show(payload(80));
  assert.equal(receiver.scrollTop, 180);
  panels.show(payload(200));
  notifyScroll();
  assert.equal(receiver.scrollTop, 200);
  assert.equal(timers.size, 0, "the new presenter position applies without echoing back");
  receiver.scrollTo(0, 220);
  notifyScroll();
  fireTimer(60);
  fireTimer(4500);
  notifyScroll();
  assert.equal(receiver.scrollTop, 200, "a request without an echo returns to the last presenter position");
  assert.equal(timers.size, 0);
  assert.equal(sent.length, 2);
  receiver.scrollTo(0, 250);
  notifyScroll();
  fireTimer(60);
  panels.hide();
  assert.equal(scroller.scrollTop, 30);
  assert.equal(timers.size, 0);
});

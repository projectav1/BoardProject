import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import test from "node:test";
import { installFairyLivePanels } from "../widgets/studio/fairy-live-panels.mjs";

test("followed toolbar presents Edit, Preview and Play without changing the owner's mode or Play session", () => {
  const source = readFileSync(new URL("../widgets/studio/fairy-editor.mjs", import.meta.url), "utf8");
  let followed;
  const nodes = new Map();
  const $ = (id) => {
    if (!nodes.has(id)) nodes.set(id, { value: "edit", attrs: {}, classList: { toggle() {} },
      setAttribute(key, value) { this.attrs[key] = String(value); }, removeAttribute() {},
      firstElementChild: { replaceChildren() {} } });
    return nodes.get(id);
  };
  const session = { mode: "preview", token: "own-session" };
  const context = { $, canvasLiveView: { followedCanvas: () => followed }, playSession: session,
    current: {}, busy: false, opening: false, icon: () => ({ firstElementChild: {} }), t: (_tr, en) => en,
    document: { getSelection: () => null } };
  const paint = runInNewContext(source.slice(source.indexOf("function paintPlay("), source.indexOf("function previewSound(")) + "\npaintPlay", context);
  for (const state of [{ editing: true, playing: false }, { editing: false, playing: false }, { editing: false, playing: true }]) {
    followed = state;
    paint();
    assert.equal($("followed-canvas-mode").value, state.editing ? "edit" : "preview");
    assert.equal($("followed-canvas-mode").hidden, false);
    assert.equal($("canvas-mode").hidden, true);
    assert.equal($("canvas-mode").value, "edit");
    assert.equal($("play-mode").attrs["aria-pressed"], String(state.playing));
    assert.equal($("play-mode-label").textContent, state.playing ? "Stop" : "Play");
    assert.equal($("play-mode").disabled, true);
    assert.equal(context.playSession, session);
  }
  followed = undefined;
  paint();
  assert.equal($("canvas-mode").hidden, false);
  assert.equal($("followed-canvas-mode").hidden, true);
  assert.equal($("canvas-mode").value, "edit");
  assert.equal($("play-mode").attrs["aria-pressed"], "true");
  assert.equal($("play-mode").disabled, false);
});

function panelFixture() {
  const mirrors = new Map(), listeners = new Map(), sent = [];
  let parsed = 0;
  function node(localName, attrs = {}, children = []) {
    const styles = new Map();
    const result = { localName, nodeType: 1, childNodes: [], dataset: {}, inert: false, isConnected: true,
      classList: Object.assign([], { add() {} }),
      style: { getPropertyValue: key => styles.get(key) ?? "", setProperty: (key, value) => styles.set(key, value), removeProperty: key => styles.delete(key) },
      getAttribute: key => attrs[key] ?? null, hasAttribute: key => Object.hasOwn(attrs, key),
      setAttribute(key, value) { attrs[key] = String(value); }, removeAttribute(key) { delete attrs[key]; },
      addEventListener() {}, matches: selector => selector === localName,
      getBoundingClientRect: () => ({ width: 300, height: 600 }), scrollLeft: 0, scrollTop: 0,
      scrollTo(x, y) { this.scrollLeft = x; this.scrollTop = y; },
      contains: () => false, querySelector: () => null,
      closest(selector) {
        if (selector === "[data-fairy-live-panel]" && this.dataset.fairyLivePanel ||
            selector === "[data-fairy-panel-key]" && this.dataset.fairyPanelKey) return this;
        return this.parentElement?.closest(selector);
      },
      append(child) { this.childNodes.push(child); child.parentElement = this; },
      after(mirror) { mirrors.set(this.name, mirror); },
      replaceWith(mirror) { mirrors.set(this.dataset.fairyLivePanel, mirror); this.isConnected = false; },
      remove() { mirrors.delete(this.dataset.fairyLivePanel); this.isConnected = false; },
      get outerHTML() { return `<${localName}>${this.childNodes.map(child => child.outerHTML).join("")}</${localName}>`; },
    };
    for (const child of children) result.append(child);
    return result;
  }
  const workspace = node("main"), left = node("aside"), right = node("aside");
  const sources = new Map([ ["#packages-panel", "library"], [".hierarchy-panel", "hierarchy"], ["#right-panel", "inspector"] ]
    .map(([selector, name]) => [selector, Object.assign(node("aside"), { name })]));
  const roots = { workspace, "left-panel": left, "right-panel": right };
  const document = {
    defaultView: { crypto, MutationObserver: class { observe() {} }, addEventListener() {}, clearTimeout() {} },
    getElementById: id => roots[id], querySelector: selector => sources.get(selector),
    createElement(tag) {
      if (tag !== "template") return node(tag);
      return { content: {}, set innerHTML(markup) { parsed++; this.content.firstElementChild = node("aside", { title: markup }, [
        node("button", { "data-fairy-panel-key": "view-" + markup, "data-fairy-panel-control": "activate" }),
      ]); } };
    },
    addEventListener: (type, listener) => listeners.set(type, listener),
  };
  return { panels: installFairyLivePanels({ document, onInteract: action => sent.push(action) }), mirrors, workspace, sent,
    click(target) { listeners.get("click")({ target, preventDefault() {}, stopPropagation() {} }); },
    get parsed() { return parsed; } };
}

test("follower side visibility is independent, skips closed mirrors and catches up on reopening", () => {
  const fixture = panelFixture();
  const { panels, mirrors, workspace } = fixture;
  const payload = (version, library = 320) => ({
    layout: { library, inspector: 280, packages: 48, libraryOpen: library > 0, inspectorOpen: true },
    library: `left-${version}`, hierarchy: `tree-${version}`, inspector: `right-${version}`,
  });
  panels.show(payload(1));
  assert.equal(mirrors.size, 3);
  const oldControl = mirrors.get("library").childNodes[0];
  fixture.click(oldControl);
  assert.deepEqual(fixture.sent, [{ kind: "activate", key: "view-left-1" }]);
  panels.setPanelOpen("library", false);
  assert.equal(mirrors.has("library"), false);
  assert.equal(mirrors.has("hierarchy"), false);
  assert.equal(mirrors.has("inspector"), true);
  fixture.click(oldControl);
  assert.equal(fixture.sent.length, 1, "detached controls from a closed pane cannot relay actions");
  const parsed = fixture.parsed;
  panels.show(payload(2, 360));
  assert.equal(fixture.parsed - parsed, 1, "closed left panes are not parsed or mirrored");
  assert.equal(workspace.dataset.fairyLayoutLibrary, "closed");
  panels.setPanelOpen("inspector", false);
  assert.equal(mirrors.size, 0);
  panels.setPanelOpen("library", true);
  assert.equal(mirrors.get("library").getAttribute("title"), "left-2");
  assert.equal(mirrors.get("hierarchy").getAttribute("title"), "tree-2");
  fixture.click(mirrors.get("library").childNodes[0]);
  assert.deepEqual(fixture.sent.at(-1), { kind: "activate", key: "view-left-2" });
  assert.equal(workspace.style.getPropertyValue("--live-library-width"), "360px");
  assert.equal(workspace.dataset.fairyLayoutInspector, "closed");
  panels.show(payload(3, 0));
  assert.equal(workspace.dataset.fairyLayoutLibrary, "open", "local visibility remains independent of presenter");
  assert.equal(workspace.style.getPropertyValue("--live-library-width"), "360px");
  panels.hide({ preserveVisibility: true });
  panels.show(payload(4));
  assert.equal(workspace.dataset.fairyLayoutInspector, "closed", "same-presenter tab transitions retain local visibility");
  panels.hide();
  assert.equal(panels.setPanelOpen("library", false), false);
  panels.show(payload(4));
  assert.equal(workspace.dataset.fairyLayoutLibrary, "open");
  assert.equal(workspace.dataset.fairyLayoutInspector, "open");
});

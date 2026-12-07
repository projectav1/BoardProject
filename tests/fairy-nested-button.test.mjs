import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { parseXml } from "../lib/fairy-project.mjs";
import { editCanvasHit } from "../widgets/studio/fairy-hit-test.mjs";
import { buildCanvasGroups } from "../widgets/studio/fairy-hierarchy.mjs";
import { applyObservedPreviewButtons, controllerKey, dismissPreviewPopup, previewObservation, previewPopupDismissKey, previewSoundTarget, refreshPreviewSafeArea, renderPreview, stopPreviewStageSounds } from "../widgets/studio/fairy-preview.mjs";

const playKey = "[data-fairy-play-key]";
const dataName = (name) => name.slice(5).replace(/-([a-z])/g, (_, char) => char.toUpperCase());
const identity = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0, inverse() { return this; } };

function element(tag) {
  const attrs = new Map();
  const events = new Map();
  const node = {
    tag, children: [], dataset: {}, style: { setProperty(name, value) { this[name] = value; } },
    get parentElement() { return this.parentNode; },
    get id() { return attrs.get("id"); },
    set id(value) { attrs.set("id", String(value)); },
    get localName() { return tag; },
    get firstElementChild() { return this.children[0]; },
    get childElementCount() { return this.children.length; },
    get isConnected() { return this.parentNode?.isConnected ?? false; },
    setAttribute(name, value) {
      if (name.startsWith("data-")) this.dataset[dataName(name)] = String(value);
      else attrs.set(name, String(value));
    },
    getAttribute(name) { return (name.startsWith("data-") ? this.dataset[dataName(name)] : attrs.get(name)) ?? null; },
    hasAttribute(name) { return this.getAttribute(name) !== null; },
    removeAttribute(name) {
      if (name.startsWith("data-")) delete this.dataset[dataName(name)];
      else attrs.delete(name);
    },
    toggleAttribute(name, enabled) { if (enabled) this.setAttribute(name, ""); else this.removeAttribute(name); },
    append(...children) {
      for (const child of children) {
        child.remove();
        child.parentNode = this;
        this.children.push(child);
      }
    },
    prepend(child) {
      this.append(child);
      this.children.unshift(this.children.pop());
    },
    insertBefore(child, reference) {
      child.remove();
      child.parentNode = this;
      this.children.splice(this.children.indexOf(reference), 0, child);
    },
    remove() {
      if (!this.parentNode) return;
      this.parentNode.children.splice(this.parentNode.children.indexOf(this), 1);
      this.parentNode = null;
    },
    replaceChildren(...children) {
      for (const child of [...this.children]) child.remove();
      this.append(...children);
    },
    contains(candidate) { return this === candidate || this.children.some((child) => child.contains(candidate)); },
    matches(selector) {
      return selector.split(", ").some((part) => {
        const checks = [...part.matchAll(/\[([^=\]]+)(?:="?([^"\]]*)"?)?\]/g)];
        return checks.length > 0 && checks.map(([match]) => match).join("") === part && checks.every(([, name, value]) =>
          this.hasAttribute(name) && (value === undefined || this.getAttribute(name) === value));
      });
    },
    closest(selector) { return this.matches(selector) ? this : this.parentNode?.closest(selector); },
    querySelectorAll(selector) { return [...descendants(this)].filter((child) => child.matches(selector)); },
    querySelector(selector) { return this.querySelectorAll(selector)[0]; },
    addEventListener(name, listener, options) {
      if (!events.has(name)) events.set(name, []);
      events.get(name).push({ listener, capture: options === true || options?.capture, signal: options?.signal });
    },
    emit(event, capture) {
      for (const binding of events.get(event.type) ?? []) {
        if (Boolean(binding.capture) === capture && !binding.signal?.aborted) binding.listener(event);
        if (event.immediate) break;
      }
    },
    dispatchEvent(event) { return dispatch(this, event.type, event); },
    getScreenCTM() { return this.hasAttribute("data-fairy-scroll-gesture") ? identity : null; },
    getClientRects() { return this.isConnected ? [{}] : []; },
  };
  return node;
}

function* descendants(node) {
  for (const child of node.children) {
    yield child;
    yield* descendants(child);
  }
}

class SyntheticEvent {
  constructor(type, options) { Object.assign(this, { type }, options); }
}

function dispatch(target, type, values = {}, view) {
  const event = { target, type, button: 0, pointerId: 1, pointerType: "mouse", isPrimary: true, timeStamp: 0,
    preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; },
    stopImmediatePropagation() { this.stopped = true; this.immediate = true; }, ...values };
  const path = [];
  for (let node = target; node; node = node.parentNode) path.push(node);
  if (view && target !== view) path.push(view);
  for (const node of [...path].reverse()) {
    node.emit(event, true);
    if (event.stopped) return event;
  }
  for (const node of path) {
    node.emit(event, false);
    if (event.stopped) break;
  }
  return event;
}

// The fixture only uses translated, unclipped rectangles as SVG hit surfaces.
function hitAt(node, x, y) {
  if (node.tag === "defs" || node.getAttribute("display") === "none") return;
  for (const [, tx, ty] of (node.getAttribute("transform") ?? "").matchAll(/translate\(([-\d.]+) ([-\d.]+)\)/g)) {
    x -= Number(tx);
    y -= Number(ty);
  }
  for (const child of [...node.children].reverse()) {
    const hit = hitAt(child, x, y);
    if (hit) return hit;
  }
  if (node.tag !== "rect" || node.getAttribute("pointer-events") !== "all") return;
  x -= Number(node.getAttribute("x"));
  y -= Number(node.getAttribute("y"));
  if (0 <= x && x < Number(node.getAttribute("width")) && 0 <= y && y < Number(node.getAttribute("height"))) return node;
}

function fakeStage() {
  const mount = element("div");
  const view = Object.assign(element("window"), { performance: { now: () => 0 }, setTimeout, clearTimeout,
    MouseEvent: SyntheticEvent, MutationObserver: class { observe() {} }, requestAnimationFrame() { return 1; }, cancelAnimationFrame() {} });
  Object.defineProperty(mount, "isConnected", { value: true });
  mount.setPointerCapture = (pointerId) => { mount.pointerCapture = pointerId; };
  mount.hasPointerCapture = (pointerId) => mount.pointerCapture === pointerId;
  mount.releasePointerCapture = () => { mount.pointerCapture = undefined; };
  const document = mount.ownerDocument = {
    defaultView: view,
    createElement: () => ({ getContext: () => null }),
    createElementNS: (_namespace, tag) => Object.assign(element(tag), { focus() { document.activeElement = this; } }),
    elementFromPoint: (x, y) => hitAt(mount, x, y),
  };
  return { mount, view, send: (target, type, options) => dispatch(target, type, options, view) };
}

const template = (name, xml) => ({ path: `assets/Test/${name}.xml`, root: parseXml(xml) });

test("Edit clicks and drag starts reach an object behind an untouchable overlay", async () => {
  const component = template("HUD", `<component size="1920,1080"><displayList>
    <graph id="control" xy="10,10" size="100,50" type="rect"/>
    <component id="feedback" size="1920,600" touchable="false"/>
  </displayList></component>`);
  const [control, feedback] = component.root.children[0].children;
  const { mount, send } = fakeStage();
  const selections = [], opened = [];
  await renderPreview({ mount, component, onSelect: (key) => selections.push(key), onOpen: (key) => opened.push(key) });
  const art = mount.firstElementChild;
  const [lower, upper] = [control, feedback].map(({ attrs }) => {
    const layer = art.querySelector(`[data-fairy-object-id="${attrs.id}"]`);
    Object.assign(layer, { ownerSVGElement: art, ownerDocument: mount.ownerDocument });
    return layer.querySelector("[data-fairy-hit]");
  });
  let hits = [upper, lower];
  mount.ownerDocument.elementsFromPoint = () => hits;
  const pointer = { clientX: 25, clientY: 25, detail: 1 };
  send(upper, "click", pointer);
  send(upper, "dblclick", { ...pointer, detail: 2 });
  send(upper, "click", { detail: 0 });
  assert.deepEqual(selections, [control.key, feedback.key]);
  assert.deepEqual(opened, [control.key]);

  const editor = readFileSync(new URL("../widgets/studio/fairy-editor.mjs", import.meta.url), "utf8");
  const state = {
    activeKey: "0", selectedKeys: new Set(["0"]), groupScope: undefined, drag: null, editCanvasHit, buildCanvasGroups,
    document: mount.ownerDocument, $: () => ({ querySelector: () => art }),
    effectiveRoot: () => component.root, objectLocked: () => false,
    findNode: (_root, key) => [control, feedback].find((node) => node.key === key),
    canMoveCanvasObjects: () => true, toolPoint: () => ({ x: 25, y: 25 }),
    canvasMoveState: (_root, keys) => ({ movable: keys }),
  };
  runInNewContext(editor.slice(editor.indexOf("function canvasGroupTarget("), editor.indexOf("function toolPoint(")) +
    editor.slice(editor.indexOf("function startDrag("), editor.indexOf("const nudgeOffsets")), state);
  state.startDrag({ ...pointer, type: "pointerdown", button: 0, target: upper });
  assert.equal(state.drag.key, control.key);
  state.drag = null;
  state.activeKey = feedback.key;
  state.selectedKeys = new Set([feedback.key]);
  state.startDrag({ ...pointer, type: "pointerdown", button: 0, target: upper });
  assert.equal(state.drag.key, feedback.key, "explicit selection still moves the overlay");

  hits = [upper];
  send(upper, "click", pointer);
  assert.equal(selections.at(-1), feedback.key, "the overlay remains editable where no object is behind it");
});

test("a matrix scene keeps its nested Controller and visibility across edit and follower renders", async () => {
  const host = template("Host", `<component size="100,100"><displayList>
    <component id="overlay" src="overlay" visible="false"/>
    <graph id="hidden-decoration" visible="false" type="rect" size="20,20" lineSize="0" fillColor="#112233"/>
  </displayList></component>`);
  const overlay = template("Overlay", `<component size="100,100">
    <controller name="view" pages="0,Closed,1,Open"/>
    <displayList><graph id="body" visible="false" type="rect" size="50,50" lineSize="0" fillColor="#334455">
      <gearDisplay controller="view" pages="1"/>
    </graph></displayList></component>`);
  const scope = "root/" + host.root.children[0].children[0].key;
  const visibilityByScope = new Map([[scope, new Map([["body", { visible: true }]])]]);
  const objectVisibility = new Map([["overlay", { visible: true }]]);
  const controllerView = {};
  const catalog = { resources: [{ id: "overlay", path: overlay.path, packageId: "test", packageName: "Test", kind: "component" },
    { id: "host", path: host.path, packageId: "test", packageName: "Test", kind: "component" }] };
  const editor = fakeStage(), follower = fakeStage();
  const draw = ({ mount }, options) => renderPreview({ mount, component: host, catalog, loadComponent: () => overlay,
    onSelect() {}, options: { objectVisibility, visibilityByScope, ...options } });
  await draw(editor, { controllerView, controllerSteps: [["view", { type: "page", value: "1" }, undefined, scope]] });
  await draw(editor, { controllerView });
  const observation = previewObservation(editor.mount);
  assert.deepEqual(observation.controllers, [[scope, [["view", "1"]]]]);
  await draw(follower, { observation });
  for (const { mount } of [editor, follower]) {
    const artworkFills = [...descendants(mount)].map((node) => node.getAttribute("fill"));
    assert.ok(artworkFills.includes("rgba(51,68,85,1)"));
    assert.ok(!artworkFills.includes("rgba(17,34,51,1)"));
  }
});

async function fixture({ list = true, rowMode = "Common", promoteAttrs = "", selectionMode = "single", scrolling = false,
  observation, onObservationChange, hoverMotion = false, treeClick } = {}) {
  const actions = [];
  const interactions = new Map();
  const stage = fakeStage();
  const { mount } = stage;
  const row = template("Member", `<component size="100,20" extention="Button">
    <controller name="button" pages="0,up,1,over,2,down"/>
    <controller name="action" pages="0,None,1,Promote,2,Kick"/>
    <controller name="rank" pages="0,Officer,1,Member"/>
    <displayList>
      <graph id="pressed-row" type="rect" size="2,2" touchable="false" fillColor="#010203" lineSize="0">
        <gearDisplay controller="button" pages="2"/>
      </graph>
      <component id="promote" name="Promote" src="command" xy="50,0" ${promoteAttrs}>
        <gearDisplay controller="rank" pages="0"/><Button controller="action" page="1"/>
      </component>
      <component id="kick" name="Kick" src="command" xy="75,0"><Button controller="action" page="2"/></component>
    </displayList><Button mode="${rowMode}"/>
  </component>`);
  const command = template("Command", `<component size="20,20" extention="Button">
    <controller name="button" pages="0,up,1,over,2,down,3,disabled">${hoverMotion ? `
      <action type="play_transition" fromPage="0" toPage="1" transition="HoverIn"/>
      <action type="play_transition" fromPage="1" toPage="0" transition="HoverOut"/>` : ""}</controller>
    <displayList><graph id="pressed-command" type="rect" size="2,2" touchable="false" fillColor="#040506" lineSize="0">
      <gearDisplay controller="button" pages="2"/>
    </graph><graph id="hovered-command" type="rect" size="2,2" touchable="false" fillColor="#070809" lineSize="0">
      <gearDisplay controller="button" pages="1"/>
    </graph></displayList><Button/>
  </component>`);
  const owner = template("Owner", `<component size="120,80"><displayList>${list
    ? `<list id="members" size="100,20" autoItemSize="false" selectionMode="${selectionMode}" defaultItem="ui://listtestmember"
       ${scrolling ? 'overflow="scroll" scroll="vertical" scrollBarFlags="384"' : ""}
       ${treeClick === undefined ? "" : `treeView="true" clickToExpand="${treeClick}"`}>${treeClick === undefined
         ? scrolling ? "<item/>".repeat(3) : "<item/>" : '<item name="Folder" isFolder="true"/><item name="Leaf" level="1"/>'}</list>`
    : '<component id="member" name="Member" src="member"/>'}</displayList></component>`);
  const resources = [["member", "Member.xml", row], ["command", "Command.xml", command]].map(([id, name, contents]) => ({
    id, name, path: contents.path, packageId: "listtest", packageName: "Test", kind: "component",
  }));
  const contents = new Map([row, command].map((component) => [component.path, component]));
  const playSession = Symbol();
  async function redraw(snapshot = observation) {
    const result = await renderPreview({ mount, component: owner, catalog: { resources }, loadComponent: (path) => contents.get(path),
      options: { playSession, observation: snapshot, interactions, onObservationChange, onInteraction: (action) => actions.push(action) } });
    assert.equal(result.committed, true);
    assert.deepEqual(result.diagnostics, []);
  }
  await redraw();
  const listKey = "root/" + owner.root.children[0].children[0].key;
  return { ...stage, actions, listKey, redraw, interactions,
    rowKey: list ? listKey + "/0" : listKey,
    button: (label) => mount.querySelector(`[aria-label="${label}"]`),
    hit: (x) => hitAt(mount, x, 10),
  };
}

function relayedPlay(scene) {
  const source = readFileSync(new URL("../widgets/studio/fairy-editor.mjs", import.meta.url), "utf8");
  const replay = source.slice(source.indexOf("function livePlayTarget("), source.indexOf("function deliverLiveInteraction("));
  return runInNewContext(replay + "\napplyLivePlay;", {
    $: () => scene.mount, CSS: { escape: (value) => value }, nextLivePointer: 10, livePlayPresses: new Map(),
    PointerEvent: SyntheticEvent, MouseEvent: SyntheticEvent, setTimeout, clearTimeout,
    window: { dispatchEvent: (event) => scene.view.emit({ target: scene.view, ...event }, true) },
  });
}

test("Play resolves instance Label and ProgressBar sound through native hit and click paths", async () => {
  const stage = fakeStage();
  stage.mount.ownerDocument.baseURI = "http://fixture.test/";
  stage.mount.ownerDocument.location = { origin: "http://fixture.test" };
  const sounds = [];
  const label = template("Label", '<component size="80,20" extention="Label"><Label sound="ui://listtesttone"/></component>');
  const button = template("Button", `<component size="80,20" extention="Button"><Button sound="ui://listtesttone" volume="40"/>
    <displayList><component id="inside" src="label" size="40,20"><Label sound="ui://listtesttone" volume="25"/></component></displayList></component>`);
  const progress = template("Progress", `<component size="80,20" extention="ProgressBar"><ProgressBar/>
    <displayList><component id="button" src="button" xy="10,0" size="60,20"/></displayList></component>`);
  const owner = template("Owner", `<component size="100,125"><displayList>
    <component id="plain" src="label"><Label sound="ui://listtesttone"/></component>
    <component id="range" src="progress" xy="0,20"><ProgressBar value="57" max="100" sound="ui://listtesttone" volume="70"/></component>
    <component id="mute" src="label" xy="0,40"><Label sound="ui://listtesttone" volume="0"/></component>
    <component id="off" src="label" xy="0,60" touchable="false"><Label sound="ui://listtesttone"/></component>
    <component id="template-default" src="label" xy="0,80"/>
  </displayList></component>`);
  const templates = { label, progress, button };
  const resources = Object.entries(templates).map(([id, { path }]) => ({
    id, path, name: path.split("/").at(-1), packageId: "listtest", packageName: "Test", kind: "component",
  }));
  resources.push({ id: "tone", path: "assets/Test/Tone.wav", name: "Tone.wav", packageId: "listtest", packageName: "Test", kind: "sound" });
  const draw = (component, playing) => renderPreview({ mount: stage.mount, component, catalog: { resources },
    loadComponent: (path) => Object.values(templates).find((source) => source.path === path),
    assetUrl: (path) => "/" + path,
    options: { onSound: (sound) => sounds.push(sound.volume), onInteraction: playing ? () => {} : undefined },
  });
  const press = (x, y) => ({ clientX: x, clientY: y, isTrusted: true });
  const click = (x, y) => {
    const hit = hitAt(stage.mount, x, y);
    const point = press(x, y);
    stage.send(hit, "pointerdown", point);
    stage.send(hit, "pointerup", point);
    stage.send(hit, "click", { ...point, detail: 1 });
  };

  await draw(owner, false);
  assert.equal(stage.mount.querySelector(previewSoundTarget), undefined);
  await draw(owner, true);
  assert.equal(stage.mount.querySelector('[role="progressbar"]').getAttribute("aria-valuenow"), "57");
  click(3, 8);
  click(5, 28);
  click(15, 28);
  click(3, 48);
  click(3, 68);
  click(3, 88);
  assert.deepEqual(sounds, [1, .7, .25, .4, .7]);

  const hit = hitAt(stage.mount, 3, 8);
  stage.send(hit, "pointerdown", press(3, 8));
  stage.send(hit, "pointermove", press(70, 8));
  stage.send(hit, "pointerup", press(3, 8));
  stage.send(hit, "click", { ...press(3, 8), detail: 1 });
  stage.send(hit, "auxclick", { ...press(3, 8), button: 2 });
  assert.equal(sounds.length, 5);

  const inside = hitAt(stage.mount, 3, 17);
  const outside = hitAt(stage.mount, 3, 22);
  stage.send(inside, "pointerdown", press(3, 17));
  stage.send(outside, "pointerup", press(3, 22));
  assert.deepEqual(sounds.slice(5), [1]);

  const key = hit.closest(previewSoundTarget).dataset.fairyPlaySound;
  const play = relayedPlay(stage);
  play({ kind: "play-press", key, origin: "guest" });
  play({ kind: "play-release", key, origin: "guest", value: "click" });
  assert.deepEqual(sounds.slice(5), [1, 1]);

  await draw(label, true);
  click(3, 8);
  assert.equal(sounds.length, 7);
});

test("stage sounds follow attachment through controller changes, invisible parents and hover artwork", async () => {
  const { mount, send } = fakeStage();
  const origin = "http://fixture.test";
  mount.ownerDocument.baseURI = origin + "/";
  mount.ownerDocument.location = { origin };
  const sounds = [];
  const volume = 1;
  const leaf = template("Leaf", `<component size="20,10" showSound="ui://listtestleafin" hideSound="ui://listtestleafout"/>`);
  const outer = template("Outer", `<component size="60,30"><displayList><component id="leaf" src="leaf"/></displayList></component>`);
  const owner = template("Owner", `<component size="100,60" showSound="ui://listtestrootin" hideSound="ui://listtestrootout">
    <controller name="open" pages="shown,Shown,hidden,Hidden"/>
    <displayList><component id="outer" src="outer" visible="false" showSound="ui://listtestrootin">
      <gearDisplay controller="open" pages="shown"/>
    </component></displayList>
  </component>`);
  const hover = template("Hover", `<component size="100,60" extention="Button"><controller name="button" pages="0,up,1,over"/>
    <displayList><component id="leaf" src="leaf"><gearDisplay controller="button" pages="1"/></component></displayList><Button/>
  </component>`);
  const fixture = { packageId: "listtest", packageName: "Test" };
  const resources = [
    ...[["outer", outer], ["leaf", leaf]].map(([id, { path }]) => ({ ...fixture, id, path, kind: "component", hasStageSound: id === "leaf" })),
    ...["rootin", "rootout", "leafin", "leafout"].map((id) => ({ ...fixture, id, name: id, path: `assets/Test/${id}.wav`, kind: "sound" })),
  ];
  const catalog = { resources, references: [outer, hover].map(({ path }) => ({ path, target: leaf.path })) };
  const playSession = Symbol();
  const draw = (page, playing = true, component = owner) => renderPreview({ mount, component, catalog,
    assetUrl: (path) => "/" + path,
    loadComponent: (path) => path === leaf.path ? leaf : outer,
    options: { playSession, pages: new Map([["open", page]]), onInteraction: playing ? () => {} : undefined,
      onSound(sound) { assert.equal(sound.volume, volume); sounds.push(sound.name); } },
  });
  await draw("shown", false);
  assert.deepEqual(sounds, []);
  await draw("shown");
  await draw("shown");
  assert.deepEqual(sounds, ["rootin", "leafin"]);
  await draw("hidden");
  await draw("hidden");
  assert.deepEqual(sounds, ["rootin", "leafin", "leafout"]);
  await draw("shown");
  stopPreviewStageSounds(mount);
  stopPreviewStageSounds(mount);
  assert.deepEqual(sounds, ["rootin", "leafin", "leafout", "leafin", "rootout", "leafout"]);

  sounds.length = 0;
  await draw(null, true, hover);
  const hit = hitAt(mount, 70, 20);
  send(hit, "pointerover", { clientX: 70, clientY: 20 });
  await new Promise(setImmediate);
  assert.deepEqual(sounds, ["leafin"]);
  send(hit, "pointermove", { clientX: 71, clientY: 21 });
  send(mount, "pointerleave", { clientX: 110, clientY: 80 });
  await new Promise(setImmediate);
  assert.deepEqual(sounds, ["leafin", "leafout"]);
});

async function comboFixture(options = {}) {
  const stage = fakeStage();
  const { mount } = stage;
  const interactions = new Map(), actions = [];
  const trigger = template("Combo", `<component size="100,20" extention="ComboBox">
    <controller name="button" pages="0,up,1,down"/>
    <displayList><graph id="down" size="100,20" type="rect" fillColor="#efbb2f" lineSize="0"><gearDisplay controller="button" pages="1"/></graph></displayList>
    <ComboBox dropdown="ui://listtestpopup"/>
  </component>`);
  const dropdown = template("Popup", `<component size="150,200"><displayList>
    <list name="list" id="options" size="150,200" overflow="scroll" scrollBar="hidden" defaultItem="ui://listtestoption"/>
  </displayList></component>`);
  const choice = template("Option", `<component size="100,20" extention="Button"><Button mode="Radio"/><displayList/></component>`);
  const titles = ["Alpha", "Beta", "Gamma", "Delta", "Epsilon", "Zeta"];
  const component = template("Owner", `<component size="320,240"><displayList>
    <component id="combo" src="trigger" xy="48,205" size="137,20">
      <ComboBox visibleItemCount="3">${titles.map((title) => `<item title="${title}" value="${title[0].toLowerCase()}"/>`).join("")}</ComboBox>
    </component>
  </displayList></component>`);
  const contents = new Map([trigger, dropdown, choice].map((entry) => [entry.path, entry]));
  const resources = [["trigger", trigger], ["popup", dropdown], ["option", choice]].map(([id, entry]) => ({
    id, name: entry.path.split("/").at(-1), path: entry.path, packageId: "listtest", packageName: "Test", kind: "component",
  }));
  const doc = mount.ownerDocument;
  const createElementNS = doc.createElementNS;
  doc.createElementNS = (ns, tag) => {
    const node = createElementNS(ns, tag);
    const getScreenCTM = node.getScreenCTM;
    node.getScreenCTM = () => tag === "svg" ? { ...identity, multiply: (matrix) => matrix } : node.hasAttribute("data-fairy-combo-trigger")
      ? { ...identity, e: 48, f: 205 } : getScreenCTM.call(node);
    return node;
  };
  const playSession = Symbol();
  const redraw = async () => {
    const result = await renderPreview({ mount, component, catalog: { resources }, loadComponent: (path) => contents.get(path), options: {
      playSession, interactions, onInteraction(action) { interactions.set(action.key, action.value); actions.push(action); },
      ...options,
    } });
    assert.equal(result.committed, true);
    assert.deepEqual(result.diagnostics, []);
  };
  await redraw();
  return { ...stage, redraw, interactions, actions,
    trigger: () => mount.querySelector("[data-fairy-combo-trigger]"),
    popup: () => mount.querySelector("[data-fairy-combo-popup]"),
  };
}

test("empty GList titles and icons inherit the row template in Edit and Play", async () => {
  const { mount } = fakeStage();
  mount.ownerDocument.baseURI = "http://fixture.test/";
  mount.ownerDocument.location = { origin: "http://fixture.test" };
  const create = mount.ownerDocument.createElement;
  mount.ownerDocument.createElement = (tag) => tag === "img" ? { naturalWidth: 12, naturalHeight: 12, decode: async () => {} } : create(tag);
  const row = template("Row", `<component size="100,20" extention="Button">
    <displayList>
      <loader id="icon" name="icon" size="12,12" url="ui://listtestblue"/>
      <text id="title" name="title" xy="16,0" size="84,20" fontSize="12" text="Base"/>
    </displayList>
    <Button mode="Check"/>
  </component>`);
  const resource = (id, kind, path) => ({ id, kind, path, name: path.split("/").at(-1), packageId: "listtest", packageName: "Test" });
  const catalog = { engine: "Unity", resources: [resource("row", "component", row.path),
    ...["blue", "red"].map((id) => resource(id, "image", `assets/Test/${id}.png`))] };
  const component = template("Host", `<component size="100,80"><controller name="Choice" pages="none,None,blank,Blank,chosen,Chosen"/>
    <displayList><list id="rows" defaultItem="ui://listtestrow" selectionController="Choice" size="100,80">
      <item/><item title="" selectedTitle="" icon="" selectedIcon=""/>
      <item selectedTitle="Chosen" selectedIcon="ui://listtestred"/>
    </list></displayList></component>`);
  for (const [play, page, active] of [[false, "none", false], [true, "blank", false], [true, "chosen", true]]) {
    const result = await renderPreview({ mount, component, catalog, loadComponent: () => row, assetUrl: (path) => "/" + path,
      options: { pages: new Map([["Choice", page]]), ...(play && { onInteraction() {} }) } });
    assert.equal(result.committed, true);
    assert.deepEqual(result.diagnostics, []);
    const nodes = [...descendants(mount)];
    assert.deepEqual(nodes.filter(({ tag }) => tag === "image").map((node) => node.getAttribute("href")?.split("/").at(-1)),
      ["blue.png", "blue.png", active ? "red.png" : "blue.png"]);
    assert.deepEqual(nodes.filter(({ tag, textContent }) => tag === "tspan" && textContent !== undefined).map(({ textContent }) => textContent),
      ["Base", "Base", active ? "Chosen" : "Base"]);
  }
});

test("ComboBox Play initializes the trigger icon from the Editor's first-item fallback", async () => {
  const { mount } = fakeStage();
  mount.ownerDocument.baseURI = "http://fixture.test/";
  mount.ownerDocument.location = { origin: "http://fixture.test" };
  const create = mount.ownerDocument.createElement;
  mount.ownerDocument.createElement = (tag) => tag === "img" ? { naturalWidth: 12, naturalHeight: 12, decode: async () => {} } : create(tag);
  const trigger = template("Combo", `<component size="100,20" extention="ComboBox">
    <displayList><loader name="icon" id="icon" size="12,12" url="ui://listtestblue"/></displayList>
    <ComboBox/>
  </component>`);
  const resource = (id, kind, path) => ({ id, kind, path, name: path.split("/").at(-1), packageId: "listtest", packageName: "Test" });
  const catalog = { engine: "Unity", resources: [resource("combo", "component", trigger.path),
    ...["blue", "red", "green"].map((id) => resource(id, "image", `assets/Test/${id}.png`))] };
  const red = '<item title="Red" icon="ui://listtestred"/>';
  const blank = '<item title="Blank"/>';
  for (const [variant, fields, edit, play] of [
    ["no instance settings", "", "blue", "blue"],
    ["no rows", "<ComboBox/>", "blue", "blue"],
    ["unlabeled first icon", `<ComboBox>${red}${blank}</ComboBox>`, "blue", "red"],
    ["unlabeled first empty icon", `<ComboBox>${blank}${red}</ComboBox>`, "blue", undefined],
    ["explicit matching title", `<ComboBox title="Red">${red}</ComboBox>`, "blue", undefined],
    ["explicit icon", `<ComboBox icon="ui://listtestgreen">${red}</ComboBox>`, "green", "green"],
    ["explicit empty icon", `<ComboBox icon="">${red}</ComboBox>`, undefined, undefined],
  ]) {
    const component = template("Host", `<component size="100,20"><displayList>
      <component id="combo" src="combo">${fields}</component>
    </displayList></component>`);
    for (const [mode, expected] of [["Edit", edit], ["Play", play]]) {
      const result = await renderPreview({ mount, component, catalog, loadComponent: (path) => path === trigger.path ? trigger : null,
        assetUrl: (path) => "/" + path, options: mode === "Play" ? { onInteraction() {} } : {} });
      assert.equal(result.committed, true);
      assert.deepEqual(result.diagnostics, []);
      const icon = [...descendants(mount)].find((node) => node.tag === "image");
      assert.equal(icon?.getAttribute("href"), expected === undefined ? undefined : `http://fixture.test/assets/Test/${expected}.png`, `${mode}: ${variant}`);
    }
  }
});

test("Play opens ComboBox on press, fits it above, and clears popup row selection", async () => {
  const scene = await comboFixture();
  const point = { clientX: 50, clientY: 210, isTrusted: true };
  assert.equal(scene.trigger().getAttribute("aria-expanded"), "false");
  scene.send(scene.trigger(), "pointerdown", point);
  assert.equal(scene.actions.length, 1);
  await scene.redraw();
  const popup = scene.popup();
  assert.equal(scene.trigger().getAttribute("aria-expanded"), "true");
  assert.ok(scene.trigger().querySelector('[fill="rgba(239,187,47,1)"]'));
  assert.equal(popup.getAttribute("transform"), "translate(48 144)");
  const rows = popup.querySelectorAll('[role="option"]');
  assert.equal(rows.length, 6);
  assert.equal(rows[2].getAttribute("transform"), "translate(0 40)");
  assert.ok(rows.every((row) => row.getAttribute("aria-selected") === "false"));
  scene.send(scene.trigger(), "pointerup", point);
  scene.send(scene.trigger(), "click", { ...point, detail: 1 });
  assert.equal(scene.actions.length, 1);

  const beta = { clientX: 50, clientY: 166, isTrusted: true };
  scene.send(rows[1], "pointerdown", beta);
  scene.send(rows[1], "pointerup", beta);
  await scene.redraw();
  assert.equal(scene.popup(), undefined);
  assert.equal(scene.trigger().getAttribute("aria-label"), "Beta");
  assert.equal(scene.actions.at(-1).value.value, "b");

  scene.send(scene.trigger(), "pointerdown", point);
  scene.send(scene.trigger(), "pointerup", point);
  await scene.redraw();
  assert.equal(scene.popup().querySelectorAll('[aria-selected="false"]').length, 6);
  const backdrop = scene.mount.querySelector(`[data-fairy-play-key="${previewPopupDismissKey}"]`);
  scene.send(backdrop, "pointerdown", point);
  await scene.redraw();
  assert.equal(scene.popup(), undefined);
  assert.equal(scene.trigger().getAttribute("aria-label"), "Beta");
});

test("revealing the Safe Area guide keeps an open ComboBox popup above it", async () => {
  const scene = await comboFixture({ safeArea: [0, 0, 320, 240], showSafeArea: false });
  scene.send(scene.trigger(), "pointerdown", { clientX: 50, clientY: 210, isTrusted: true });
  await scene.redraw();
  const art = scene.mount.firstElementChild;
  const popup = scene.popup();
  assert.ok(popup);
  assert.equal(refreshPreviewSafeArea(scene.mount, true), true);
  const guide = art.children.find(node => node.getAttribute("stroke") === "#ffd36c");
  assert.ok(guide);
  assert.equal(art.children.indexOf(guide) + 1, art.children.indexOf(popup));
  assert.equal(scene.popup(), popup);
});

test("team ComboBox press survives a redraw and release without toggling twice", async () => {
  const scene = await comboFixture();
  const live = relayedPlay(scene);
  const key = scene.trigger().getAttribute("data-fairy-play-key");
  const press = { kind: "play-press", origin: "viewer", key };
  const release = { ...press, kind: "play-release", value: "click" };
  live(press);
  await scene.redraw();
  assert.ok(scene.popup());
  live(press);
  live(release);
  assert.equal(scene.actions.length, 1);
  live(press);
  await scene.redraw();
  assert.equal(scene.popup(), undefined);
  live(release);
  assert.equal(scene.actions.length, 2);
  live({ ...press, kind: "play" });
  await scene.redraw();
  assert.equal(dismissPreviewPopup(scene.mount.firstElementChild), true);
  assert.equal(dismissPreviewPopup(scene.mount.firstElementChild), false);
  await scene.redraw();
  assert.equal(scene.popup(), undefined);
  live({ ...press, kind: "play" });
  await scene.redraw();
  live({ ...press, key: previewPopupDismissKey, kind: "play" });
  await scene.redraw();
  assert.equal(scene.popup(), undefined);
});

test("a followed scrollbar arrow forwards one press across redraw and release", () => {
  const stage = fakeStage();
  const input = [];
  const key = "root:component:bar:0/arrow";
  function redraw() {
    const arrow = element("g");
    arrow.setAttribute("role", "button");
    arrow.setAttribute("data-fairy-play-key", key);
    arrow.setAttribute("data-fairy-scrollbar-arrow", "arrow2");
    arrow.addEventListener("pointerdown", () => input.push("down"));
    arrow.addEventListener("click", (event) => input.push(event.detail));
    stage.mount.replaceChildren(arrow);
  }
  redraw();
  const live = relayedPlay(stage);
  const press = { kind: "play-press", key, origin: "viewer" };
  live(press);
  redraw();
  live(press);
  assert.deepEqual(input, ["down"]);
  live({ ...press, kind: "play-release", value: "click" });
  assert.deepEqual(input, ["down", 1]);
  live({ ...press, kind: "play" });
  assert.deepEqual(input, ["down", 1, 0]);
});

function clipAsLiveCanvas(svg) {
  svg.viewBox = { baseVal: Object.fromEntries(["x", "y", "width", "height"].map((key, index) =>
    [key, Number(svg.getAttribute("viewBox").split(" ")[index])])) };
  const query = svg.querySelector.bind(svg);
  svg.querySelector = selector => selector === ":scope > defs" ? svg.children.find(node => node.tag === "defs") : query(selector);
  const source = readFileSync(new URL("../widgets/studio/fairy-editor.mjs", import.meta.url), "utf8");
  const clip = source.slice(source.indexOf("function clipLivePreview("), source.indexOf("async function renderLiveCanvas("));
  runInNewContext(clip + ";clipLivePreview(svg)", { svg, browserUUID: () => "00000000-0000-4000-8000-000000000000",
    document: { createElementNS: (_ns, tag) => element(tag) } });
}

async function hoverFixture({ observed = false, dark = false, actions = false } = {}) {
  const stage = fakeStage(), playSession = Symbol(), events = [];
  const component = template("Hover", `<component size="20,20" extention="Button">
    <controller name="button" pages="0,up,1,over,2,down">${actions ? '<action type="play_transition" fromPage="0" toPage="1" transition="Hover"/>' : ""}</controller>
    <displayList><graph id="up" type="rect" size="20,20" fillColor="#010203" lineSize="0"><gearDisplay controller="button" pages="0"/></graph>
    <graph id="over" type="rect" size="20,20" fillColor="#040506" lineSize="0"><gearDisplay controller="button" pages="1"/></graph></displayList>
    <Button ${dark ? 'downEffect="dark" downEffectValue="0.8"' : ""}/></component>`);
  const result = await renderPreview({ mount: stage.mount, component, catalog: { resources: [] },
    options: { playSession, observation: observed ? { buttons: [["root:button", dark ? { state: "up", shadeApplied: false } : "up"]] } : undefined,
      onInteraction: event => events.push(event) } });
  assert.equal(result.committed, true);
  const svg = stage.mount.firstElementChild;
  clipAsLiveCanvas(svg);
  return { ...stage, component, playSession, events, svg, button: () => stage.mount.querySelector('[data-fairy-play-key="root:button"]'),
    apply: rows => applyObservedPreviewButtons(stage.mount, component.root, playSession, rows) };
}

test("observed ordinary and dark hover uses the local visual variant inside the actual Team frame clip", async () => {
  for (const dark of [false, true]) {
    const local = await hoverFixture({ dark }), remote = await hoverFixture({ observed: true, dark });
    const state = next => [["root:button", dark ? { state: next, shadeApplied: true } : next]];
    for (const next of ["over", "up", "over", "up"]) {
      local.send(next === "over" ? local.button() : local.mount, next === "over" ? "pointerover" : "pointerleave",
        { isTrusted: true, clientX: 1, clientY: 1 });
      assert.ok(remote.apply(state(next)));
      await new Promise(setImmediate);
      assert.equal(remote.mount.firstElementChild, remote.svg);
      assert.equal(remote.button().dataset.fairyButtonState, next);
      const ink = next === "over" ? '[fill="rgba(4,5,6,1)"]' : '[fill="rgba(1,2,3,1)"]';
      if (!dark) assert.ok(remote.button().querySelector(ink));
      const fills = button => [...descendants(button)].filter(node => node.hasAttribute("fill")).map(node => node.getAttribute("fill"));
      assert.deepEqual(fills(remote.button()), fills(local.button()), `same local artwork branch: dark=${dark}, state=${next}`);
    }
    assert.deepEqual(remote.events, []);
  }
});

test("observed hover rejects complex, ghost and pressed updates before changing any control", async () => {
  const scene = await hoverFixture({ observed: true });
  for (const rows of [[['ghost', 'over']], [['root:button', 'down']], [['root:button', 'over'], ['ghost', 'over']],
    [['root:button', 'over'], ['root:button', 'up']]]) {
    assert.equal(scene.apply(rows), undefined);
    assert.equal(scene.button().dataset.fairyButtonState, "up");
  }
  scene.send(scene.button(), "pointerdown", { isTrusted: true, clientX: 1, clientY: 1 });
  assert.equal(scene.apply([["root:button", "over"]]), undefined);
  scene.send(scene.button(), "pointercancel", { isTrusted: true });
  const complex = await hoverFixture({ observed: true, actions: true });
  assert.equal(complex.apply([["root:button", "over"]]), undefined);
  const clipped = await hoverFixture({ observed: true });
  const innerClip = element("g"); innerClip.setAttribute("clip-path", "url(#other)"); clipped.button().append(innerClip);
  assert.equal(clipped.apply([["root:button", "over"]]), undefined);
  assert.equal(clipped.button().dataset.fairyButtonState, "up");
});

test("Play keeps Guild row commands reachable after the containing button shows its hover artwork", async () => {
  const scene = await fixture();
  assert.equal(scene.hit(55)?.closest(playKey), scene.button("Promote"));
  assert.equal(scene.hit(80)?.closest(playKey), scene.button("Kick"));
  scene.button("Promote").focus();
  scene.send(scene.hit(10), "pointerover", { clientX: 10, clientY: 10 });
  await new Promise(setImmediate);

  const row = scene.mount.querySelector(`[data-fairy-play-key="${scene.rowKey}"]`);
  assert.equal(row?.dataset.fairyButtonState, "over");
  const promote = scene.button("Promote");
  const kick = scene.button("Kick");
  assert.ok(promote?.isConnected, "Promote remains a live control under the row's hover artwork");
  assert.ok(kick?.isConnected, "Kick remains a live control under the row's hover artwork");
  assert.equal(scene.mount.ownerDocument.activeElement, promote);
  assert.equal(scene.hit(55)?.closest(playKey), promote);
  assert.equal(scene.hit(80)?.closest(playKey), kick);

  const live = relayedPlay(scene);
  const key = kick.getAttribute("data-fairy-play-key");
  live({ kind: "play-press", key, origin: "viewer" });
  const pressed = scene.button("Kick")?.hasAttribute("data-fairy-pressed");
  await new Promise(setImmediate);
  const held = scene.hit(80)?.closest(playKey);
  const heldStates = [row.dataset.fairyButtonState, held?.dataset.fairyButtonState];
  live({ kind: "play-release", key, origin: "viewer", value: "click" });
  assert.equal(pressed, true);
  assert.equal(held?.getAttribute("data-fairy-play-key"), key);
  assert.deepEqual(heldStates, ["down", "down"]);
  assert.deepEqual(scene.actions, [{ key: controllerKey(scene.rowKey, "action"), value: "2" }]);
  scene.actions.length = 0;

  await new Promise(setImmediate);
  const focused = scene.button("Promote");
  assert.equal(scene.mount.ownerDocument.activeElement, focused);
  scene.send(focused, "keydown", { key: "Enter" });
  scene.send(scene.button("Promote"), "keyup", { key: "Enter" });
  assert.deepEqual(scene.actions, [{ key: controllerKey(scene.rowKey, "action"), value: "1" }]);
});

test("Unity GTree writes row text and icons to the Gear pages set by cell construction", async () => {
  const { mount } = fakeStage();
  const document = mount.ownerDocument;
  document.baseURI = "http://fixture.test/";
  document.location = { origin: "http://fixture.test" };
  const create = document.createElement;
  document.createElement = (tag) => tag === "img" ? { naturalWidth: 12, naturalHeight: 12, decode: async () => {} } : create(tag);
  const row = template("TreeCaption", `<component size="140,48" extention="Button">
    <controller name="expanded" pages="0,Closed,1,Open" exported="true"/>
    <controller name="leaf" pages="0,Folder,1,Leaf"/>
    <displayList>
      <text id="title" name="title" size="130,20" autoSize="none" text="Closed design">
        <gearText controller="expanded" pages="0,1" values="Closed design|Open design"/>
      </text>
      <text id="caption" name="caption" xy="0,22" size="130,20" autoSize="none" text="Folder design">
        <gearText controller="leaf" pages="0,1" values="Folder design|Leaf design"/>
      </text>
      <loader id="badge" name="badge" xy="125,0" size="12,12" url="ui://listtestbase">
        <gearIcon controller="leaf" pages="0,1" values="ui://listtestbase|ui://listtestbase"/>
      </loader>
    </displayList>
    <customProperty target="caption" propertyId="0"/><customProperty target="badge" propertyId="1"/>
    <Button mode="Check"/>
  </component>`);
  const owner = template("TreeCaptions", `<component size="140,160"><displayList>
    <list id="tree" treeView="true" size="140,160" defaultItem="ui://listtestrow">
      <item isFolder="true" title="Open title"><property target="caption" propertyId="0" value="Folder caption"/></item>
      <item level="1" title="Leaf title">
        <property target="caption" propertyId="0" value="Leaf caption"/>
        <property target="badge" propertyId="1" value="ui://listtestcustom"/>
      </item>
      <item isFolder="true" title="Other open title" controllers="expanded,0"/>
    </list>
  </displayList></component>`);
  const resources = [{ id: "row", path: row.path, packageId: "listtest", kind: "component" },
    ...["base", "custom"].map((id) => ({ id, path: id + ".png", packageId: "listtest", kind: "image" }))];
  const listKey = "root/" + owner.root.children[0].children[0].key;
  const interactions = new Map(), playSession = Symbol();
  async function draw() {
    const result = await renderPreview({ mount, component: owner, catalog: { engine: "Unity", resources },
      assetUrl: (path) => "/" + path, loadComponent: () => row, options: { playSession, interactions, onInteraction() {} } });
    assert.deepEqual(result.diagnostics, []);
    return mount.querySelectorAll("[data-fairy-tree-row]").map((cell) => {
      const nodes = [...descendants(cell)];
      const text = nodes.filter(({ tag, textContent }) => tag === "tspan" && textContent)
        .map(({ textContent }) => textContent.trim()).join(" ");
      return [text, nodes.find(({ tag }) => tag === "image")?.getAttribute("href").split("/").at(-1)];
    });
  }
  const open = [["Open title Folder caption", "base.png"], ["Leaf title Leaf caption", "custom.png"],
    ["Closed design Folder design", "base.png"]];
  assert.deepEqual(await draw(), open);
  interactions.set(listKey, { expanded: { 0: false, 2: true } });
  assert.deepEqual(await draw(), [["Closed design Folder caption", "base.png"], ["Other open title Folder design", "base.png"]]);
  interactions.set(listKey, { expanded: { 0: true } });
  assert.deepEqual(await draw(), open);
});

test("Play pointer release reaches a nested Button in an ordinary Button", async () => {
  const scene = await fixture({ list: false, rowMode: "Check" });
  scene.send(scene.hit(10), "pointerover", { clientX: 10, clientY: 10 });
  await new Promise(setImmediate);
  const target = scene.hit(55);
  assert.equal(target?.closest(playKey)?.getAttribute("aria-label"), "Promote");
  const coordinate = { clientX: 55, clientY: 10, isTrusted: true };
  scene.send(target, "pointerdown", coordinate);
  await new Promise(setImmediate);
  const heldHit = scene.hit(55);
  assert.equal(heldHit?.closest(playKey)?.dataset.fairyButtonState, "down");
  scene.send(heldHit, "pointerup", coordinate);
  scene.send(scene.hit(55), "click", { ...coordinate, detail: 1 });
  assert.deepEqual(scene.actions, [{ key: controllerKey(scene.rowKey, "action"), value: "1" }]);
});

test("Play clears the previous nested button hover after replacing row artwork", async () => {
  const scene = await fixture({ hoverMotion: true });
  const point = (x) => ({ clientX: x, clientY: 10, isTrusted: true });
  const hoverInk = '[fill="rgba(7,8,9,1)"]';
  const pressInk = '[fill="rgba(4,5,6,1)"]';
  async function send(x, type) {
    scene.send(scene.hit(x), type, point(x));
    await new Promise(setImmediate);
  }
  function states(promote, kick) {
    for (const [label, state] of [["Promote", promote], ["Kick", kick]]) {
      const button = scene.button(label);
      assert.equal(button.dataset.fairyButtonState, state, label);
      assert.equal(Boolean(button.querySelector(hoverInk)), state === "over", label);
      assert.equal(Boolean(button.querySelector(pressInk)), state === "down", label);
    }
  }
  await send(55, "pointerover");
  await send(55, "pointerdown");
  states("down", "up");
  await send(55, "pointerup");
  states("over", "up");
  await send(80, "pointermove");
  states("up", "over");
  await send(80, "pointerdown");
  states("up", "down");
  await send(80, "pointerup");
  await send(55, "pointermove");
  states("over", "up");
  const clicks = scene.actions.filter(({ motion }) => !motion);
  assert.deepEqual(clicks, ["1", "2"].map(value => ({ key: controllerKey(scene.rowKey, "action"), value })));
  const keyOf = (label) => scene.button(label).dataset.fairyPlayKey;
  assert.deepEqual(scene.actions.flatMap(({ motion }) => motion?.actions.map(({ transition }) => [motion.scope, transition]) ?? []), [
    [keyOf("Promote"), "HoverIn"],
    [keyOf("Promote"), "HoverOut"],
    [keyOf("Kick"), "HoverIn"],
    [keyOf("Kick"), "HoverOut"],
    [keyOf("Promote"), "HoverIn"],
  ]);
});

test("Play activates a row command once and lets the normal GList handle selection", async () => {
  for (const selectionMode of ["single", "none"]) {
    const scene = await fixture({ rowMode: "Check", selectionMode });
    const target = scene.hit(55);
    assert.equal(target?.closest(playKey)?.getAttribute("aria-label"), "Promote");
    scene.send(target, "click", { detail: 1 });
    assert.deepEqual(scene.actions[0], { key: controllerKey(scene.rowKey, "action"), value: "1" });
    if (selectionMode === "single") {
      assert.equal(scene.actions.length, 2);
      assert.equal(scene.actions[1].key, scene.listKey);
      assert.deepEqual(scene.actions[1].value.rows, [0]);
    } else assert.equal(scene.actions.length, 1);
  }
});

test("local and relayed right clicks select the list row without activating its nested button", async () => {
  const scene = await fixture({ rowMode: "Check" });
  const target = scene.hit(55);
  const command = scene.button("Promote");
  assert.equal(target.closest(playKey), command);
  scene.send(target, "auxclick", { button: 2, detail: 1 });
  assert.equal(scene.actions.length, 1);
  assert.equal(scene.actions[0].key, scene.listKey);
  assert.deepEqual(scene.actions[0].value.rows, [0]);

  const live = relayedPlay(scene);
  const right = { kind: "play", origin: "viewer", value: { button: 2, shiftKey: false, ctrlKey: false, metaKey: false } };
  live({ ...right, key: command.getAttribute("data-fairy-play-key") });
  assert.equal(scene.actions.length, 1);
  live({ ...right, key: scene.rowKey });
  assert.deepEqual(scene.actions[1], scene.actions[0]);
});

test("GTree expands once on a classified double click in local and relayed Play", async () => {
  const local = await fixture({ treeClick: 2, selectionMode: "none" });
  const click = (x, y, timeStamp) => {
    const target = hitAt(local.mount, x, y);
    const pointer = { button: 0, pointerId: 1, pointerType: "mouse", isPrimary: true, isTrusted: true, clientX: x, clientY: y, timeStamp };
    local.send(target, "pointerdown", pointer);
    local.send(target, "pointerup", pointer);
  };
  click(3, 3, 1000);
  click(3, 3, 1350);
  assert.equal(local.actions.length, 0, "exactly 350 ms is outside the double-click window");
  click(12, 12, 1450);
  assert.deepEqual(local.actions.map(({ value }) => value.expanded), [{ 0: false }], "distance uses both axis limits, not a circle");

  const follower = await fixture({ treeClick: 2, selectionMode: "none" });
  const replay = relayedPlay(follower);
  const release = (value) => replay({ kind: "play-release", key: follower.rowKey, origin: "viewer", value });
  release("click");
  release("click");
  assert.equal(follower.actions.length, 0, "unmarked releases are ordinary activations regardless of arrival timing");
  release({ doubleClick: true, shiftKey: false, ctrlKey: false, metaKey: false });
  assert.deepEqual(follower.actions.map(({ value }) => value.expanded), [{ 0: false }]);
  follower.interactions.set(follower.listKey, follower.actions[0].value);
  await follower.redraw();
  assert.equal(follower.mount.querySelector(`[data-fairy-play-key="${follower.rowKey}"]`).getAttribute("aria-expanded"), "false");
  replay({ kind: "play", key: follower.rowKey, origin: "viewer", value: { button: 2, shiftKey: false, ctrlKey: false, metaKey: false } });
  assert.equal(follower.actions.length, 1, "the right button is not a double-click expansion");

  const single = await fixture({ treeClick: 1, selectionMode: "none" });
  relayedPlay(single)({ kind: "play", key: single.rowKey, origin: "viewer", value: { button: 2, shiftKey: false, ctrlKey: false, metaKey: false } });
  assert.deepEqual(single.actions.map(({ value }) => value.expanded), [{ 0: false }]);
});

test("GTree reinsertion clears descendant selection while retaining sibling selection and the numeric anchor", async () => {
  for (const route of ["keyboard", "controller", "row"]) {
    const stage = fakeStage();
    const command = template("ExpandCommand", '<component size="15,20" extention="Button"><Button/></component>');
    const row = template("ExpandRow", `<component size="100,20" extention="Button">
      <controller name="expanded" pages="0,Collapsed,1,Expanded"/>
      <displayList><component id="collapse" src="command" xy="50,0"><Button controller="expanded" page="0"/></component>
        <component id="expand" src="command" xy="75,0"><Button controller="expanded" page="1"/></component></displayList>
      <Button mode="Check"/></component>`);
    const owner = template("TreeSelection", `<component size="100,100">
      <controller name="selection" pages="0,Folder,1,Child,2,Sibling" homePageType="specific" homePage="2"/>
      <displayList><list id="tree" treeView="true" size="100,100" autoItemSize="false" selectionMode="multiple"
        selectionController="selection" clickToExpand="${route === "row" ? 1 : 0}" defaultItem="ui://listtestrow">
        <item isFolder="true"/><item level="1"/><item/></list></displayList></component>`);
    const resources = [["row", row], ["command", command]].map(([id, source]) => ({
      id, path: source.path, name: source.path.split("/").at(-1), packageId: "listtest", packageName: "Test", kind: "component",
    }));
    const listKey = "root/" + owner.root.children.find((node) => node.tag === "displayList").children[0].key;
    const interactions = new Map([[listKey, { rows: [1, 2], anchor: 1, controllerPage: "2" }]]);
    const pages = new Map([["selection", "2"]]);
    const actions = [];
    const playSession = Symbol();
    const draw = (mount = stage.mount, observation) => renderPreview({ mount, component: owner, catalog: { resources },
      loadComponent: (path) => [row, command].find((source) => source.path === path),
      options: { playSession, interactions, pages, observation, onInteraction: (action) => {
        actions.push(action);
        if (action.controller === "selection") pages.set("selection", action.page);
      } } });
    await draw();
    const rows = () => [0, 1, 2].map((index) => stage.mount.querySelector(`[data-fairy-play-key="${listKey}/${index}"]`));
    const selected = () => rows().flatMap((row, index) => row?.getAttribute("aria-selected") === "true" ? [index] : []);
    assert.deepEqual(selected(), [1, 2]);
    for (const expanded of [false, true]) {
      const folder = rows()[0];
      if (route === "keyboard") stage.send(folder, "keydown", { key: expanded ? "ArrowRight" : "ArrowLeft" });
      else if (route === "controller") {
        const target = hitAt(stage.mount, expanded ? 78 : 53, 3);
        stage.send(target, "click", { button: 0, detail: 0 });
      } else stage.send(folder, "click", { button: 0, detail: 0, ctrlKey: true });
      const action = actions.findLast(({ key }) => key === listKey);
      assert.equal(action.value.expanded[0], expanded, route);
      assert.ok(!action.value.rows.includes(1), `${route}: removed child selection is cleared`);
      assert.ok(action.value.rows.includes(2), `${route}: sibling remains selected`);
      if (route !== "row") assert.equal(action.value.anchor, 1, `${route}: numeric anchor remains unchanged`);
      interactions.set(listKey, action.value);
      await draw();
      assert.ok(!selected().includes(1), `${route}: child stays unselected after replay`);
      assert.ok(selected().includes(2));
      const follower = fakeStage();
      await draw(follower.mount, previewObservation(stage.mount));
      for (const index of [0, 1, 2]) {
        const local = rows()[index];
        const followed = follower.mount.querySelector(`[data-fairy-play-key="${listKey}/${index}"]`);
        assert.equal(Boolean(followed), Boolean(local), `${route}: observed row ${index} visibility`);
        assert.equal(followed?.getAttribute("aria-selected"), local?.getAttribute("aria-selected"));
        assert.equal(followed?.getAttribute("aria-expanded"), local?.getAttribute("aria-expanded"));
      }
    }
  }
});

test("a relayed Play release uses the replacement control after restoring pressed artwork", () => {
  const key = "root/tree/0";
  for (const replacement of ["Row.xml", "Other.xml"]) {
    const stage = fakeStage();
    const clicks = [];
    function draw(label, file) {
      const row = element("g");
      row.setAttribute("role", "treeitem");
      row.setAttribute("data-fairy-play-key", key);
      row.setAttribute("data-fairy-button-template", file);
      row.setAttribute("data-fairy-tree-double-click", "");
      row.addEventListener("click", (event) => clicks.push([label, event.detail]));
      stage.mount.replaceChildren(row);
    }
    draw("pressed", "Row.xml");
    stage.view.addEventListener("pointerup", () => draw("restored", replacement), true);
    const live = relayedPlay(stage);
    live({ kind: "play-press", key, origin: "viewer" });
    live({ kind: "play-release", key, origin: "viewer", value: { doubleClick: true } });
    assert.deepEqual(clicks, replacement === "Row.xml" ? [["restored", 2]] : []);
  }
});

test("Play does not expose hidden or non-touchable row commands", async () => {
  for (const promoteAttrs of ['visible="false"', 'touchable="false"']) {
    const scene = await fixture({ promoteAttrs });
    scene.send(scene.hit(10), "pointerover", { clientX: 10, clientY: 10 });
    await new Promise(setImmediate);
    assert.equal(scene.button("Promote"), undefined);
    assert.notEqual(scene.hit(55)?.closest(playKey)?.getAttribute("aria-label"), "Promote");
    assert.ok(scene.button("Kick")?.isConnected);
  }
});

const promotePoint = { clientX: 55, clientY: 10, isTrusted: true };

function buttonStates(scene) {
  const row = scene.mount.querySelector(`[data-fairy-play-key="${scene.rowKey}"]`);
  return [row?.dataset.fairyButtonState, scene.button("Promote")?.dataset.fairyButtonState];
}

function downArtwork(scene) {
  return ["rgba(1,2,3,1)", "rgba(4,5,6,1)"].map((fill) => Boolean(scene.mount.querySelector(`[fill="${fill}"]`)));
}

test("Play paints and shares both Common buttons through a held pointer and a redraw", async () => {
  let observations = 0;
  const scene = await fixture({ onObservationChange: () => { observations++; } });
  scene.send(scene.hit(55), "pointerover", promotePoint);
  await new Promise(setImmediate);
  assert.deepEqual(buttonStates(scene), ["over", "over"]);
  assert.deepEqual(downArtwork(scene), [false, false]);

  const beforePress = observations;
  scene.send(scene.hit(55), "pointerdown", promotePoint);
  await new Promise(setImmediate);
  assert.deepEqual(buttonStates(scene), ["down", "down"]);
  assert.deepEqual(downArtwork(scene), [true, true]);
  assert.ok(observations > beforePress);
  assert.deepEqual(scene.actions, []);

  await scene.redraw();
  assert.deepEqual(buttonStates(scene), ["down", "down"]);
  const held = JSON.parse(JSON.stringify(previewObservation(scene.mount)));
  const innerKey = scene.button("Promote").getAttribute("data-fairy-play-key");
  const heldStates = new Map(held.buttons);
  assert.deepEqual([heldStates.get(scene.rowKey), heldStates.get(innerKey)], ["down", "down"]);
  const follower = await fixture({ observation: held });
  assert.deepEqual(buttonStates(follower), ["down", "down"]);
  assert.deepEqual(downArtwork(follower), [true, true]);

  scene.send(scene.hit(55), "pointerup", promotePoint);
  scene.send(scene.hit(55), "click", { ...promotePoint, detail: 1 });
  await new Promise(setImmediate);
  assert.deepEqual(buttonStates(scene), ["over", "over"]);
  assert.deepEqual(downArtwork(scene), [false, false]);
  assert.deepEqual(scene.actions, [{ key: controllerKey(scene.rowKey, "action"), value: "1" }]);
  await follower.redraw(JSON.parse(JSON.stringify(previewObservation(scene.mount))));
  assert.deepEqual(buttonStates(follower), ["over", "over"]);
  assert.deepEqual(follower.actions, []);
});

test("Play clears both Common button presses on pointer cancellation and window blur", async () => {
  for (const type of ["pointercancel", "blur"]) {
    const scene = await fixture();
    scene.send(scene.hit(55), "pointerdown", promotePoint);
    await new Promise(setImmediate);
    assert.deepEqual(buttonStates(scene), ["down", "down"]);
    scene.send(scene.view, type);
    await new Promise(setImmediate);
    assert.deepEqual(buttonStates(scene), ["up", "up"]);
    scene.send(scene.hit(55), "pointerup", promotePoint);
    assert.deepEqual(scene.actions, []);
  }
});

test("Play scroll capture suppresses activation and releases both Common button presses", async () => {
  const scene = await fixture({ scrolling: true });
  scene.send(scene.hit(55), "pointerdown", promotePoint);
  await new Promise(setImmediate);
  assert.deepEqual(buttonStates(scene), ["down", "down"]);

  const move = { ...promotePoint, clientY: 20, timeStamp: 30 };
  scene.send(scene.view, "pointermove", move);
  assert.equal(scene.mount.hasPointerCapture(1), true);
  scene.send(scene.mount, "pointerup", { ...move, timeStamp: 40 });
  await new Promise(setImmediate);
  assert.equal(scene.mount.hasPointerCapture(1), false);
  assert.deepEqual(buttonStates(scene), ["up", "up"]);
  assert.ok(scene.send(scene.hit(55), "click", { ...promotePoint, detail: 1 }).defaultPrevented);
  assert.deepEqual(scene.actions, []);
});

test("Play clears a held pointer when a role change hides its command before release", async () => {
  const scene = await fixture();
  scene.send(scene.hit(55), "pointerdown", promotePoint);
  await new Promise(setImmediate);
  assert.deepEqual(buttonStates(scene), ["down", "down"]);
  scene.interactions.set(controllerKey(scene.rowKey, "rank"), "1");
  await scene.redraw();
  assert.equal(scene.button("Promote"), undefined);
  scene.send(scene.hit(55), "pointerup", promotePoint);
  await new Promise(setImmediate);
  assert.deepEqual(buttonStates(scene), ["up", undefined]);
  assert.deepEqual(scene.actions, []);
});

test("Play keeps the native axis-wise click threshold and cancels a large move that returns", async () => {
  for (const { touch, dx, dy, excursion, clicks } of [
    { dx: 10, dy: 10, clicks: 1 }, { dx: 11, dy: 0, clicks: 0 },
    { touch: true, dx: 50, dy: 0, clicks: 1 }, { touch: true, dx: 51, dy: 0, clicks: 0 },
    { dx: 0, dy: 0, excursion: 50, clicks: 1 }, { dx: 0, dy: 0, excursion: 51, clicks: 0 },
  ]) {
    const scene = await fixture();
    const start = { ...promotePoint, pointerType: touch ? "touch" : "mouse" };
    scene.send(scene.hit(55), "pointerdown", start);
    if (excursion) scene.send(scene.view, "pointermove", { ...start, clientX: start.clientX + excursion });
    scene.send(scene.mount, "pointerup", { ...start, clientX: start.clientX + dx, clientY: start.clientY + dy });
    assert.deepEqual(scene.actions, clicks ? [{ key: controllerKey(scene.rowKey, "action"), value: "1" }] : []);
  }
});

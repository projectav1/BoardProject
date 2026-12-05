import assert from "node:assert/strict";
import test from "node:test";
import { parseXml } from "../lib/fairy-project.mjs";
import { previewObservation, renderPreview } from "../widgets/studio/fairy-preview.mjs";

function element(tag) {
  const attributes = new Map();
  return { tag, children: [], style: {},
    setAttribute(name, value) { attributes.set(name, String(value)); },
    getAttribute(name) { return attributes.get(name) ?? null; },
    hasAttribute(name) { return attributes.has(name); },
    removeAttribute(name) { attributes.delete(name); },
    append(...children) {
      for (const child of children) child.parentNode = this;
      this.children.push(...children);
    },
    prepend(child) { child.parentNode = this; this.children.unshift(child); },
    replaceChildren(...children) { this.children.length = 0; this.append(...children); },
    contains(node) { return node === this || this.children.some((child) => child.contains(node)); },
    addEventListener() {}, querySelectorAll() { return []; },
  };
}

function fixture(xml) {
  const mount = Object.assign(element("div"), { isConnected: true, ownerDocument: {
    createElement: () => ({ getContext: () => null }), createElementNS: (_ns, tag) => element(tag),
  } });
  const component = { path: "assets/Test/GroupOpacity.xml", root: parseXml(`<component size="150,100">${xml}</component>`) };
  const members = component.root.children.find(({ tag }) => tag === "displayList").children;
  return {
    mount,
    render(options, onSelect) { return renderPreview({ mount, component, options, onSelect }); },
    look(id) {
      const { key } = members.find(({ attrs }) => attrs.id === id);
      return new Map(previewObservation(mount).gears).get(JSON.stringify(["root", component.path, key, "groupLook"])).sample;
    },
  };
}

const interaction = () => {};
const controller = `<controller name="mode" pages="0,Home,1,Active"/>`;
const paintedMember = `<graph id="member" group="group" type="rect" size="45,35" alpha=".8" fillColor="#112233"/>`;
const plainGroup = `<group id="group" advanced="true" alpha=".3" size="45,35"/>`;

function paintedAlpha(node) {
  if (node.getAttribute("fill") === "rgba(17,34,51,1)") {
    let alpha = 1;
    for (let parent = node; parent; parent = parent.parentNode) alpha *= Number(parent.getAttribute("opacity") ?? 1);
    return alpha;
  }
  for (const child of node.children) {
    const found = paintedAlpha(child);
    if (found !== undefined) return found;
  }
}

test("a group's initial source opacity keeps each member's authored opacity", async () => {
  const scene = fixture(`<displayList>${plainGroup}${paintedMember}</displayList>`);
  await scene.render({ onInteraction: interaction });
  assert.equal(paintedAlpha(scene.mount), Math.fround(.8));
});

test("Edit inspects authored-hidden groups while keeping the hierarchy eye and controller independent", async () => {
  const xml = `${controller}<displayList>
    ${plainGroup.replace('id="group"', 'id="group" visible="false"')}
    ${paintedMember}<graph id="other" visible="false" type="rect" size="4,4"/>
    <group id="controlled" size="2,2"><gearDisplay controller="mode" pages="1"/></group>
  </displayList><transition name="Inspect" frameRate="10"/>`;
  const scene = fixture(xml);
  const visible = async (options, onSelect) => (await scene.render(options, onSelect)).elements
    .filter(({ visible }) => visible).map(({ id }) => id);
  assert.deepEqual(await visible({}, interaction), ["group", "member", "other"]);
  assert.deepEqual(await visible({ hiddenIds: new Set(["group"]) }, interaction), ["other"]);
  assert.deepEqual(await visible({ objectVisibility: new Map([["group", { visible: false }]]) }, interaction), ["other"]);
  assert.deepEqual(await visible({ pages: { mode: "1" } }, interaction), ["group", "member", "other", "controlled"]);
  const states = (await scene.render({ hiddenIds: new Set(["group"]) }, interaction)).elements;
  assert.equal(states.find(({ id }) => id === "group").attached, true);
  assert.equal(states.find(({ id }) => id === "controlled").attached, false);
  assert.deepEqual(await visible({ transition: { name: "Inspect", time: 0 } }, interaction), []);
  assert.deepEqual(await visible({ onInteraction: interaction }), []);
  assert.deepEqual(await visible({}), []);
});

test("a group write records the member's full GearLook page in display order", async () => {
  const group = `<group id="group" advanced="true" alpha=".3" size="45,35">
    <gearLook controller="mode" pages="0,1" values=".5,0,0,1|.2,0,0,1"/>
  </group>`;
  const member = `<graph id="member" group="group" type="rect" size="45,35" alpha=".8" fillColor="#112233">
    <gearLook controller="mode" pages="0,1" values=".7,5,0,1|.9,30,1,0"/>
  </graph>`;
  for (const [display, expected] of [[group + member, [0, 0, 1]], [member + group, [30, 1, 0]]]) {
    const scene = fixture(`${controller}<displayList>${display}</displayList>`);
    await scene.render({ onInteraction: interaction, playTime: 0 });
    await scene.render({ onInteraction: interaction, pages: { mode: "1" }, playTime: .25 });
    assert.deepEqual(scene.look("member"), [Math.fround(.2), ...expected]);
    assert.equal(paintedAlpha(scene.mount), Math.fround(.2));
  }
});

test("a completed group fade yields to a later Controller in the canvas and its follower", async () => {
  const xml = `${controller}<displayList>
    <group id="group" advanced="true" size="45,35">
      <gearLook controller="mode" pages="0,1" values=".5,0,0,1|.2,0,0,1"/>
    </group>${paintedMember}</displayList>
    <transition name="Fade" autoPlay="true" frameRate="10">
      <item target="group" type="Alpha" tween="true" duration="10" ease="Linear" startValue=".3" endValue="0"/>
    </transition>`;
  const presenter = fixture(xml);
  const follower = fixture(xml);
  for (const [playTime, mode, alpha] of [[0, "0", .3], [.5, "0", .15], [1, "0", 0], [1.25, "1", .2], [1.5, "1", .2]]) {
    await presenter.render({ onInteraction: interaction, pages: { mode }, playTime });
    const observation = JSON.parse(JSON.stringify(previewObservation(presenter.mount)));
    await follower.render({ onInteraction: interaction, observation, playTime: playTime + 3 });
    assert.equal(paintedAlpha(presenter.mount), Math.fround(alpha));
    assert.equal(paintedAlpha(follower.mount), Math.fround(alpha));
  }
});

test("Play resizes an advanced group through Safe Area relations and shares its final geometry", async () => {
  const exempt = `customData='{"safeArea":0}'`;
  const xml = `<displayList>
    <graph id="source" xy="20,25" size="10,10"/>
    <group id="group" advanced="true" layout="vt" autoSizeDisabled="true" excludeInvisibles="true"
        lineGap="6" xy="40,10" size="24,76" restrictSize="14,0,0,0" ${exempt}>
      <relation target="source" sidePair="leftext-left,topext-top"/>
    </group>
    <graph id="first" group="group" xy="40,10" size="18,34" restrictSize="10,0,0,0" ${exempt}/>
    <graph id="hidden" group="group" visible="false" xy="110,110" size="12,18" ${exempt}/>
    <graph id="anchored" group="group" pivot=".5,.25" anchor="true" xy="50.5,59" size="21,36" restrictSize="0,0,19,0" ${exempt}/>
    <graph id="groupWidth" xy="5,75" size="12,8" ${exempt}><relation target="group" sidePair="width-width"/></graph>
    <graph id="memberEdge" xy="4,79" size="14,8" ${exempt}><relation target="anchored" sidePair="left-right,top-bottom"/></graph>
  </displayList>`;
  const presenter = fixture(xml);
  const follower = fixture(xml);
  const options = { size: [100, 100], onInteraction: interaction, playSession: {} };
  const measure = ({ elements }) => Object.fromEntries(elements.map(({ id, bounds: { x, y, width, height } }) =>
    [id, [x, y, width, height]]));
  const before = measure(await presenter.render(options));
  const safeArea = [30, 20, 60, 80];
  const adjusted = measure(await presenter.render({ ...options, safeArea }));
  assert.deepEqual(adjusted, {
    source: [42, 40, 10, 10], group: [62, 25, 14, 61], first: [62, 25, 10, 27], hidden: [132, 125, 2, 18],
    anchored: [67, 58, 11, 28], groupWidth: [5, 75, 2, 8], memberEdge: [21, 79, 14, 8],
  });
  const observation = JSON.parse(JSON.stringify(previewObservation(presenter.mount)));
  assert.equal(observation.safeLayouts[0][0], "root");
  assert.deepEqual(measure(await follower.render({ ...options, safeArea, observation })), adjusted);
  assert.deepEqual(measure(await presenter.render(options)), before);
  assert.equal(previewObservation(presenter.mount).safeLayouts, undefined);
});

test("Edit skips an equal group alpha write and reverses simultaneous Alpha items in FairyGUI order", async () => {
  const scene = fixture(`<displayList>${plainGroup}${paintedMember}</displayList>
    <transition name="Fade" frameRate="10">
      <item target="group" type="Alpha" tween="true" duration="10" ease="Linear" startValue=".3" endValue=".9"/>
      <item target="member" type="Alpha" tween="true" duration="10" ease="Linear" startValue=".8" endValue=".1"/>
    </transition>`);
  await scene.render({ transition: { name: "Fade", time: 0 } });
  assert.equal(paintedAlpha(scene.mount), Math.fround(.8));
  await scene.render({ transition: { name: "Fade", time: .5 } });
  assert.equal(paintedAlpha(scene.mount), Math.fround(.45));
  await scene.render({ transition: { name: "Fade", time: .5, reverse: true } });
  assert.equal(paintedAlpha(scene.mount), Math.fround(.6));
});

test("a FairyGUI Alpha tween defaults to one and an omitted endpoint publishes a step", async () => {
  const scene = fixture(`<displayList>${plainGroup}${paintedMember}</displayList>
    <transition name="DefaultStart" frameRate="10">
      <item target="group" type="Alpha" tween="true" duration="10" ease="Linear" endValue=".4"/>
    </transition>
    <transition name="Step" frameRate="10">
      <item target="group" type="Alpha" tween="true" duration="10" startValue=".2"/>
    </transition>`);
  await scene.render({ transition: { name: "DefaultStart", time: .5 } });
  assert.equal(paintedAlpha(scene.mount), Math.fround(.7));
  const step = await scene.render({ transition: { name: "Step", time: 0 } });
  assert.equal(step.transitions.find(({ name }) => name === "Step").duration, 0);
  assert.equal(paintedAlpha(scene.mount), Math.fround(.2));
});

import assert from "node:assert/strict";
import test from "node:test";
import { applyXmlOperations, parseXml } from "../lib/fairy-project.mjs";
import { createControlPanel, gearOwnerValue } from "../widgets/studio/fairy-control.mjs";
import { defaultEaseCurve } from "../widgets/studio/fairy-curve.mjs";
import { sampleEasing } from "../widgets/studio/fairy-transition.mjs";

function element(tag, _className, textContent) {
  return {
    tag, textContent, children: [], events: {}, classList: { toggle() {} },
    get isConnected() { return !this.detached && (tag === "section" || tag === "body" || Boolean(this.parent?.isConnected)); },
    setAttribute(name, value) { this[name] = value; },
    getAttribute(name) { return this[name] ?? null; },
    toggleAttribute(name, enabled) { if (enabled) this[name] = ""; else delete this[name]; },
    addEventListener(name, listener) { this.events[name] = listener; },
    append(...children) {
      for (const child of children) child.parent = this;
      this.children.push(...children);
    },
    replaceChildren(...children) {
      for (const child of this.children) child.parent = undefined;
      this.children = [];
      this.append(...children);
    },
    replaceWith(replacement) {
      this.parent.children[this.parent.children.indexOf(this)] = replacement;
      replacement.parent = this.parent;
      this.parent = undefined;
    },
    remove() {
      if (!this.parent) return;
      this.parent.children.splice(this.parent.children.indexOf(this), 1);
      this.parent = undefined;
    },
    showModal() { this.open = true; },
    close() { this.open = false; this.events.close?.(); },
    change(value) { this.value = value; this.events.change(); },
  };
}

function* descendants(node) {
  for (const child of node.children) {
    yield child;
    yield* descendants(child);
  }
}

function gearFixture({ tag = "loader3D", attrs = '', gearTag = "gearAni", gear = '', skeletonChoices, canEdit = true,
  stageAllowed = () => true } = {}) {
  let xml = `<component><controller name="c1" pages="0,Idle,1,Walk,2,Run"/><displayList>
    <${tag} id="figure" ${attrs}><${gearTag} controller="c1" ${gear}/></${tag}>
  </displayList></component>`;
  const owner = parseXml(xml);
  const [controller, displayList] = owner.children;
  const [node] = displayList.children;
  const writes = [];
  const doc = { body: element("body"), createElementNS: (_, tag) => element(tag) };
  const create = (...args) => Object.assign(element(...args), { ownerDocument: doc });
  const panel = createControlPanel({
    node, owner, controllers: [controller], identity: Symbol(), canEdit, element: create, skeletonChoices,
    stage(target, tag, patch) {
      if (!stageAllowed()) return false;
      writes.push([target.key, tag, patch]);
      xml = applyXmlOperations(xml, Object.entries(patch).map(([attribute, value]) => ({ type: "set", key: target.key, attribute, value })));
      return true;
    },
    options(choices, value) { return Object.assign(element("select"), { choices, value }); },
    field(label, control, reset) {
      const row = Object.assign(element("label"), { label, control, reset });
      row.append(control);
      return row;
    },
    section(_title, children) { const section = element("section"); section.append(...children); return section; },
    button(label, click) { return Object.assign(element("button"), { label, click }); },
  });
  const fields = () => panel.children[0].children.flatMap((row) => row.tag === "div" ? row.children : row);
  return {
    owner, node, fields, panel, writes,
    field(label) { return fields().find((row) => row.label === label); },
    get dialog() { return doc.body.children.find((node) => node.tag === "dialog"); },
    saved() { return parseXml(xml).children[1].children[0].children[0].attrs; },
  };
}

test("Loader3D gear writes native animation and skin tuples and retains an explicit empty animation", async () => {
  const metadata = Promise.resolve({ animation: ["idle", "run"], skin: ["default", "winter"] });
  const fixture = gearFixture({ attrs: 'frame="5" animation="idle" skin="default"', skeletonChoices: metadata,
    gear: 'pages="0,1" values="12,s,run,default|25,p,,winter" default="3,s,idle,"' });
  await metadata;
  const { node, owner } = fixture;
  assert.deepEqual(gearOwnerValue("gearAni", node, owner), ["5", "p", "idle", "default"]);
  assert.deepEqual(fixture.field("Animation").control.choices, [["", "None"], ["idle", "idle"], ["run", "run"]]);
  assert.deepEqual(fixture.field("Skin").control.choices, [["default", "default"], ["winter", "winter"]]);
  fixture.field("Page").control.change("page:0");
  await metadata;
  fixture.field("Animation").control.change("");
  assert.equal(fixture.saved().values, "12,s,,default|25,p,,winter");
  fixture.field("Skin").control.change("winter");
  await metadata;
  fixture.field("Skin").reset();
  assert.equal(fixture.saved().values, "12,s,,|25,p,,winter");
  fixture.field("Page").control.change("base");
  await metadata;
  fixture.field("Animation").control.change("");
  assert.equal(fixture.saved().default, "3,s,,");
});

test("Loader3D keeps native short rows and additional recorded fields on frame edits", () => {
  const fixture = gearFixture({ tag: "loader3d", attrs: 'animationName="idle" skinName="fallback"',
    gear: 'pages="0,1" values="12,p,run|25,p,walk,winter,extension" default="3,s"' });
  assert.equal(fixture.field("Animation").control.value, "idle");
  assert.equal(fixture.field("Skin").control.value, "fallback");
  fixture.field("Page").control.change("page:0");
  assert.equal(fixture.field("Animation").control.value, "");
  fixture.field("Frame").control.change("15");
  assert.equal(fixture.saved().values, "15,p,run|25,p,walk,winter,extension");
  fixture.field("Animation").control.change("invalid,skeleton,name");
  assert.equal(fixture.saved().values, "15,p,run|25,p,walk,winter,extension");
  fixture.field("Skin").control.change("winter");
  assert.equal(fixture.saved().values, "15,p,,winter|25,p,walk,winter,extension");
  fixture.field("Page").control.change("page:1");
  assert.equal(fixture.field("Animation").control.readOnly, true);
  fixture.field("Play").control.change("s");
  assert.equal(fixture.saved().values, "15,p,,winter|25,s,walk,winter,extension");
  fixture.field("Page").control.change("page:2");
  fixture.field("Frame").control.change("7");
  assert.equal(fixture.saved().values, "15,p,,winter|25,s,walk,winter,extension|7,s,idle,fallback");
});

test("movie clips still expose only Frame and Play and preserve existing tuple tails", () => {
  const fixture = gearFixture({ tag: "movieclip", attrs: 'frame="5"', gear: 'default="4,p,extension"' });
  assert.deepEqual(gearOwnerValue("gearAni", fixture.node, fixture.owner), ["5", "p"]);
  assert.equal(fixture.field("Animation"), undefined);
  assert.equal(fixture.field("Skin"), undefined);
  fixture.field("Frame").control.change("6");
  assert.equal(fixture.saved().default, "6,p,extension");
  fixture.field("Page").control.change("page:0");
  fixture.field("Frame").control.change("8");
  assert.equal(fixture.saved().values, "8,p,extension");
  const legacy = gearFixture({ tag: "movieclip" });
  legacy.field("Play").control.change("s");
  assert.equal(legacy.saved().default, "0,s");
});

test("Gear Settings offers the curve dialog only for Custom Tween and preserves dormant tuples", () => {
  const native = "2,0,0,0.71,0.0025,0.4425,1,1,0,1,1";
  const settings = { tag: "graph", attrs: 'size="440,330"', gearTag: "gearSize",
    gear: `pages="0,1" values="440,330,1,1|580,461,1,1" tween="true" ease="Custom" customEase="${native}" duration="0.5"` };
  const fixture = gearFixture(settings);
  assert.equal(fixture.field("Custom easing").control.label, "Edit curve");
  assert.equal(fixture.field("Custom easing").control["aria-haspopup"], "dialog");
  fixture.field("Easing").control.change("Linear");
  assert.equal(fixture.field("Custom easing"), undefined);
  assert.equal(fixture.saved().customEase, native);
  fixture.field("Easing").control.change("Custom");
  assert.equal(fixture.field("Custom easing").control.label, "Edit curve");
  assert.equal(fixture.saved().customEase, native);
  fixture.field("Tween").control.change("0");
  assert.equal(fixture.field("Custom easing"), undefined);
  assert.equal(fixture.saved().customEase, native);
  const viewer = gearFixture({ ...settings, canEdit: false });
  assert.equal(viewer.field("Custom easing").control.label, "View curve");
  assert.equal(viewer.field("Easing").control.disabled, true);
});

test("Gear Settings previews authored controls and stages only the saved curve on its own GearSize", async () => {
  const native = "2,0,0,0.71,0.0025,0.4425,1,1,0,1,1";
  const fixture = gearFixture({ tag: "graph", attrs: 'size="440,330"', gearTag: "gearSize",
    gear: `pages="0,1" values="440,330,1,1|580,461,1,1" tween="true" ease="Custom" customEase="${native}" duration="0.5"` });
  const original = fixture.saved();
  const control = (label) => [...descendants(fixture.dialog)].find((node) => node.label === label || node["aria-label"] === label);
  await fixture.field("Custom easing").control.click();
  assert.ok(fixture.dialog.open);
  assert.equal(control("Outgoing handle Y").value, "0.0025");
  assert.equal(control("Position X").readOnly, true);
  control("Outgoing handle Y").change("0.4");
  control("Cancel").click();
  assert.equal(fixture.dialog, undefined);
  assert.deepEqual(fixture.saved(), original);
  assert.deepEqual(fixture.writes, []);
  await fixture.field("Custom easing").control.click();
  control("Outgoing handle Y").change("0.4");
  await control("Save").click();
  assert.equal(fixture.dialog, undefined);
  const next = "2,0,0,0.71,0.4,0.4425,1,1,0,1,1";
  assert.deepEqual(fixture.writes, [[fixture.node.children[0].key, "gearSize", { customEase: next }]]);
  assert.deepEqual(fixture.saved(), { ...original, customEase: next });
  assert.ok(sampleEasing(.5, fixture.saved()) > sampleEasing(.5, original));
});

test("Gear Settings can view the native default and rejects stale or read-only curve saves", async () => {
  const settings = { tag: "graph", attrs: 'size="100,80"', gearTag: "gearSize", gear: 'tween="true" ease="Custom"' };
  let permitted = false;
  const fixture = gearFixture({ ...settings, stageAllowed: () => permitted });
  const control = (modal, label) => [...descendants(modal)].find((node) => node.label === label || node["aria-label"] === label);
  await fixture.field("Custom easing").control.click();
  assert.equal(control(fixture.dialog, "Outgoing handle X").value, "0.2");
  assert.equal(fixture.saved().customEase, undefined);
  await control(fixture.dialog, "Save").click();
  assert.ok(fixture.dialog.open);
  assert.deepEqual(fixture.writes, []);
  permitted = true;
  await control(fixture.dialog, "Save").click();
  assert.equal(fixture.saved().customEase, defaultEaseCurve);
  assert.equal(fixture.writes.length, 1);

  await fixture.field("Custom easing").control.click();
  control(fixture.dialog, "Outgoing handle Y").change("0.4");
  fixture.panel.detached = true;
  await control(fixture.dialog, "Save").click();
  assert.equal(fixture.saved().customEase, defaultEaseCurve);
  assert.equal(fixture.writes.length, 1);
  assert.ok(fixture.dialog.open);

  const viewer = gearFixture({ ...settings, canEdit: false });
  await viewer.field("Custom easing").control.click();
  assert.ok(viewer.dialog.open);
  assert.equal(control(viewer.dialog, "Outgoing handle X").readOnly, true);
  assert.equal(control(viewer.dialog, "Save").hidden, true);
  assert.deepEqual(viewer.writes, []);
});

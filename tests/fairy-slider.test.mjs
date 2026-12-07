import assert from "node:assert/strict";
import test from "node:test";
import { parseXml } from "../lib/fairy-project.mjs";
import { previewSliderControl, renderPreview } from "../widgets/studio/fairy-preview.mjs";

function element(tag) {
  const attrs = new Map();
  const listeners = new Map();
  return {
    tag, children: [], style: {}, dataset: {},
    get id() { return attrs.get("id"); },
    get childElementCount() { return this.children.length; },
    setAttribute(name, value) { attrs.set(name, String(value)); },
    getAttribute(name) { return attrs.get(name) ?? null; },
    hasAttribute(name) { return attrs.has(name); },
    removeAttribute(name) { attrs.delete(name); },
    append(...children) {
      for (const child of children) child.parentNode = this;
      this.children.push(...children);
    },
    prepend(child) { child.parentNode = this; this.children.unshift(child); },
    replaceChildren(...children) { this.children.length = 0; this.append(...children); },
    contains(child) { return child === this || this.children.some((item) => item.contains(child)); },
    querySelectorAll(selector) {
      const attr = selector.slice(1, -1);
      return [...descendants(this)].filter((child) => child.hasAttribute(attr));
    },
    closest(selector) {
      if (this.hasAttribute(selector.slice(1, -1))) return this;
      return this.parentNode?.closest(selector);
    },
    addEventListener(type, listener, { signal } = {}) {
      listeners.set(type, listener);
      signal?.addEventListener("abort", () => listeners.delete(type), { once: true });
    },
    send(type, fields) {
      const event = { type, target: this, defaultPrevented: false, ...fields,
        preventDefault() { this.defaultPrevented = true; } };
      listeners.get(type)?.(event);
      return event;
    },
    getScreenCTM() { return this.screenMatrix; },
  };
}

function* descendants(node) {
  for (const child of node.children) {
    yield child;
    yield* descendants(child);
  }
}

function screen(a, b, c, d, e, f) {
  const det = a * d - b * c;
  return {
    inverse: () => ({ a: d / det, b: -b / det, c: -c / det, d: a / det,
      e: (c * f - d * e) / det, f: (b * e - a * f) / det }),
    pointer: (target, x, y) => ({ target, clientX: a * x + c * y + e, clientY: b * x + d * y + f,
      pointerId: 7, button: 0, isPrimary: true }),
  };
}

function sliderMount() {
  return Object.assign(element("div"), {
    ownerDocument: {
      createElement: () => ({ getContext: () => null }),
      createElementNS: (_namespace, tag) => element(tag),
    },
    setPointerCapture(id) { this.pointerId = id; },
    hasPointerCapture(id) { return this.pointerId === id; },
    releasePointerCapture() { this.pointerId = undefined; },
  });
}

test("range captions use the Editor text field and the published Unity title property", async () => {
  const label = { path: "assets/Test/Label.xml", root: parseXml(`<component size="100,20" extention="Label">
    <displayList><text id="label-text" name="title" size="100,20" text="Template text"/></displayList>
    <Label/>
  </component>`) };
  const button = { path: "assets/Test/Button.xml", root: parseXml(`<component size="100,20" extention="Button">
    <displayList><text id="button-text" name="title" size="100,20" text="Button text"/></displayList>
    <Button mode="Common"/>
  </component>`) };
  for (const type of ["ProgressBar", "Slider"]) {
    const component = { path: "assets/Test/Owner.xml", root: parseXml(`<component size="200,120"><displayList>
      <component id="direct" src="direct"><${type} value="58" max="100"/></component>
      <component id="wrapped" src="wrapped" xy="0,60"><${type} value="58" max="100"/></component>
      <component id="action-title" src="action" xy="100,0"><${type} value="58" max="100"/></component>
    </displayList></component>`) };
    const templates = [
      ["direct", '<text id="caption" name="title" size="100,20" text="Replace this"/>'],
      ["wrapped", '<component id="caption" name="title" src="label"><Label title="Loading (%58)"/></component>'],
      ["action", '<component id="caption" name="title" src="button"><Button title="Action (%58)"/></component>'],
    ].map(([id, caption]) => ({
      id, path: `assets/Test/${id}.xml`, root: parseXml(`<component size="100,50" extention="${type}">
        <displayList>${caption}<text id="title" xy="0,22" size="100,20" text="Keep this"/></displayList><${type}/>
      </component>`),
    }));
    const byPath = new Map([["label", label], ["button", button], ...templates.map((entry) => [entry.id, entry])]
      .map(([id, entry]) => [entry.path, { ...entry, id }]));
    const catalog = { resources: [...byPath.values()].map(({ id, path }) =>
      ({ id, path, kind: "component", name: path.split("/").at(-1), packageId: "fixture1", packageName: "Test" })) };
    for (const [engine, onInteraction] of [[undefined, undefined], ["Unity", undefined], [undefined, () => {}], ["Unity", () => {}]]) {
      const mount = sliderMount();
      await renderPreview({ mount, component, loadComponent: (path) => byPath.get(path), catalog: { ...catalog, engine }, options: { onInteraction } });
      const svg = [...descendants(mount)];
      const captions = svg.filter((node) => node.tag === "tspan" && node.textContent).map((node) => node.textContent);
      const unity = engine === "Unity" && onInteraction;
      assert.deepEqual(captions, ["58%", "Keep this", unity ? "58%" : "Loading (%58)", "Keep this",
        unity ? "58%" : "Action (%58)", "Keep this"]);
    }
  }
});

async function sliderFixture({
  vertical = false, reverse = false, changeOnClick = true, wholeNumbers = true, min = 0, max = 100, value = 1,
  travel = 100, present = true, touchable = true, mount = sliderMount(), playSession, actions = [],
  template = "Slider", barWidth = 100, dualBars = false, type = "Slider",
} = {}) {
  const size = vertical ? "20,100" : "100,20";
  const barSize = vertical ? size : barWidth + ",20";
  const instanceSize = vertical ? "20," + travel : travel + ",20";
  const child = { path: "assets/Test/" + template + ".xml", root: parseXml(`<component size="${size}" extention="${type}">
    <${type} wholeNumbers="${wholeNumbers}" reverse="${reverse}" changeOnClick="${changeOnClick}"/>
    <displayList>
      <graph id="track" name="track" type="rect" size="${size}"/>
      <graph id="bar" name="${vertical ? "bar_v" : "bar"}" type="rect" size="${barSize}" lineSize="0" fillColor="#cf742a"/>
      ${dualBars ? '<graph id="secondary" name="bar_v" type="rect" size="10,20"/>' : ""}
      <graph id="grip" name="grip" type="rect" size="10,10"/>
    </displayList>
  </component>`) };
  const instance = present ? `<component id="volume" name="Master volume" src="slider"
      touchable="${touchable}" size="${instanceSize}">
    <${type} min="${min}" max="${max}" value="${value}"/>
  </component>` : "";
  const component = { path: "assets/Test/Owner.xml", root: parseXml(
    `<component size="180,160"><displayList>${instance}</displayList></component>`,
  ) };
  const result = await renderPreview({ mount, component, loadComponent: () => child,
    catalog: { resources: [{ id: "slider", name: "Slider.xml", packageId: "fixture1", packageName: "Test",
      path: child.path, kind: "component" }] },
    options: { playSession, onInteraction: (action) => actions.push(action) },
  });
  assert.equal(result.committed, true);
  assert.deepEqual(result.diagnostics, []);
  const role = type === "Slider" ? "slider" : "progressbar";
  const scene = [...descendants(mount)].find((node) => node.getAttribute("role") === role);
  if (!present) {
    assert.equal(scene, undefined);
    return { mount, actions };
  }
  assert.ok(scene);
  assert.equal(scene.getAttribute("aria-label"), "Master volume");
  const grip = scene.querySelectorAll("[data-fairy-slider-grip]")[0];
  if (touchable && type === "Slider") assert.ok(grip);
  const key = "root/" + component.root.children[0].children[0].key;
  return { mount, scene, grip, key, actions, control: previewSliderControl(scene) };
}

test("Play Slider and ProgressBar use the full signed native range for display and interaction", async () => {
  const min = -2147483648, max = 2147483647, value = 1073741823;
  for (const type of ["Slider", "ProgressBar"]) {
    const { scene, key, actions, control } = await sliderFixture({ type, min, max, value, reverse: true });
    assert.equal(scene.getAttribute("aria-valuemin"), String(min));
    assert.equal(scene.getAttribute("aria-valuemax"), String(max));
    assert.equal(scene.getAttribute("aria-valuenow"), String(value));
    assert.equal(scene.getAttribute("aria-valuetext"), "75%");
    const bar = [...descendants(scene)].find((node) => node.tag === "rect" && node.getAttribute("fill") === "rgba(207,116,42,1)");
    assert.equal(bar?.getAttribute("width"), "75");
    let layer = bar.parentNode;
    while (layer && !layer.hasAttribute("transform")) layer = layer.parentNode;
    assert.match(layer?.getAttribute("transform"), /^translate\(25 0\)/);
    if (type === "Slider") {
      control.applyFraction(.125);
      control.applyKey("End");
      assert.deepEqual(actions, [{ key, value: -1610612736 }, { key, value: max }]);
    }
  }
});

test("Play slider grip uses its initial local delta through zoom and rotation with native whole rounding", async () => {
  const { mount, scene, grip, key, actions, control } = await sliderFixture();
  assert.ok(control);
  assert.equal(scene.getAttribute("data-fairy-play-key"), key);
  assert.equal(scene.getAttribute("aria-valuenow"), "1");
  assert.equal(scene.getAttribute("aria-orientation"), "horizontal");
  scene.screenMatrix = screen(0, 3, -3, 0, 400, 250);
  const start = scene.screenMatrix.pointer(grip.children[0], 14, 9);
  const move = scene.screenMatrix.pointer(grip.children[0], 15.5, 30);
  const gesture = control.pointer(start);
  assert.equal(gesture.drag, true);
  assert.equal(gesture.fraction(start), Math.fround(.01));
  assert.equal(gesture.fraction(move), Math.fround(Math.fround(.01) + Math.fround(.015)));
  assert.equal(gesture.fraction({ ...move, clientY: NaN }), undefined);
  control.applyFraction(gesture.fraction(move));
  assert.deepEqual(actions, [{ key, value: 2 }]);

  actions.length = 0;
  assert.equal(scene.send("pointerdown", start).defaultPrevented, true);
  mount.send("pointermove", move);
  mount.send("pointerup", move);
  assert.deepEqual(actions, [{ key, value: 2 }]);
  assert.equal(mount.hasPointerCapture(move.pointerId), false);
});

test("reverse vertical Play slider uses grip-local track clicks and shares range and keyboard changes", async () => {
  const { scene, grip, key, actions, control } = await sliderFixture({
    vertical: true, reverse: true, min: 20, max: 80, value: 50,
  });
  assert.equal(scene.getAttribute("aria-orientation"), "vertical");
  assert.deepEqual(["aria-valuemin", "aria-valuemax"].map((attr) => scene.getAttribute(attr)), ["20", "80"]);
  scene.screenMatrix = screen(2, 0, 0, 2, 100, 200);
  grip.screenMatrix = screen(2, 0, 0, 2, 100, 280);
  const down = scene.screenMatrix.pointer(grip.children[0], 5, 45);
  const move = scene.screenMatrix.pointer(grip.children[0], 30, 70);
  const drag = control.pointer(down);
  assert.equal(drag.drag, true);
  assert.equal(drag.fraction(move), .25);
  control.applyFraction(drag.fraction(move));

  const click = scene.screenMatrix.pointer(scene, 5, 80);
  const track = control.pointer(click);
  assert.equal(track.drag, false);
  assert.equal(track.fraction(click), Math.fround(.5 - Math.fround(.35)));
  assert.equal(scene.send("pointerdown", click).defaultPrevented, true);
  assert.equal(control.acceptsKey("Home"), true);
  assert.equal(control.acceptsKey("End"), true);
  assert.equal(control.acceptsKey("Tab"), false);
  control.applyKey("PageUp");
  assert.equal(scene.send("keydown", { key: "ArrowDown" }).defaultPrevented, true);
  control.applyKey("Home");
  assert.equal(scene.send("keydown", { key: "End" }).defaultPrevented, true);
  assert.deepEqual(actions, [35, 29, 60, 49, 20, 80].map((value) => ({ key, value })));
});

test("Play slider rejects invalid fractions and respects disabled range and track clicks", async () => {
  const { scene, grip, actions, control } = await sliderFixture({ changeOnClick: false });
  scene.screenMatrix = grip.screenMatrix = screen(1, 0, 0, 1, 0, 0);
  assert.ok(control.pointer(scene.screenMatrix.pointer(grip, 5, 5)));
  assert.equal(control.pointer(scene.screenMatrix.pointer(scene, 60, 5)), undefined);
  assert.equal(control.pointer(scene.screenMatrix.pointer(element("rect"), 60, 5)), undefined);
  for (const fraction of [NaN, Infinity, -.1, 1.1, "0.5", Math.fround(.01)]) control.applyFraction(fraction);
  assert.deepEqual(actions, []);
  const disabled = await sliderFixture({ min: 10, max: 10, value: 10 });
  assert.equal(disabled.scene.getAttribute("aria-disabled"), "true");
  assert.equal(disabled.control, undefined);
});

test("Play slider keyboard changes retain the exact step without a pointer fraction round-trip", async () => {
  const { control, scene, key, actions } = await sliderFixture({ max: 1, value: .5, wholeNumbers: false });
  control.applyKey("ArrowRight");
  control.applyKey("Enter");
  assert.deepEqual(actions, [{ key, value: .51 }]);
  assert.equal(scene.send("keydown", { key: "ArrowRight" }).defaultPrevented, true);
  assert.deepEqual(actions, [{ key, value: .51 }, { key, value: .51 }]);
});

test("held Play slider keeps its grab origin and uses the latest bar travel and screen transform", async () => {
  const shared = { mount: sliderMount(), actions: [], playSession: Symbol(), value: 50, wholeNumbers: false };
  const { mount, scene, grip, key, actions } = await sliderFixture(shared);
  scene.screenMatrix = screen(1, 0, 0, 1, 100, 100);
  const start = scene.screenMatrix.pointer(grip.children[0], 50, 9);
  assert.equal(scene.send("pointerdown", start).defaultPrevented, true);
  assert.equal(mount.hasPointerCapture(start.pointerId), true);

  const resized = await sliderFixture({ ...shared, travel: 120 });
  assert.equal(resized.key, key);
  assert.equal(mount.hasPointerCapture(start.pointerId), true);
  resized.scene.screenMatrix = scene.screenMatrix;
  const nextPointer = resized.scene.screenMatrix.pointer(mount, 70, 9);
  const nextGrab = resized.scene.screenMatrix.pointer(resized.grip.children[0], 50, 9);
  assert.equal(resized.control.pointer(nextGrab).fraction(nextPointer), Math.fround(.5 + Math.fround(20 / 120)));
  mount.send("pointermove", nextPointer);
  assert.equal(actions[0]?.key, key);
  assert.ok(Math.abs(actions[0]?.value - 66.66666865348816) < 1e-6, JSON.stringify(actions));

  resized.scene.screenMatrix = screen(0, 2, -2, 0, 370, 210);
  const moved = resized.scene.screenMatrix.pointer(mount, 80, 2);
  mount.send("pointermove", moved);
  mount.send("pointerup", moved);
  assert.deepEqual(actions.slice(1), [{ key, value: 75 }]);
  assert.equal(mount.hasPointerCapture(start.pointerId), false);
});

test("held Play slider uses a present zero-width horizontal bar before its vertical bar", async () => {
  const shared = { mount: sliderMount(), actions: [], playSession: Symbol(), value: 50, dualBars: true };
  const { mount, scene, grip, key, actions } = await sliderFixture(shared);
  scene.screenMatrix = screen(1, 0, 0, 1, 100, 100);
  const start = scene.screenMatrix.pointer(grip.children[0], 50, 9);
  assert.equal(scene.send("pointerdown", start).defaultPrevented, true);

  const next = await sliderFixture({ ...shared, barWidth: 0 });
  next.scene.screenMatrix = scene.screenMatrix;
  assert.equal(next.scene.getAttribute("aria-orientation"), "horizontal");
  assert.equal(mount.hasPointerCapture(start.pointerId), true);
  mount.send("pointermove", next.scene.screenMatrix.pointer(mount, 50, 19));
  assert.deepEqual(actions, []);
  mount.send("pointermove", next.scene.screenMatrix.pointer(mount, 51, 19));
  const left = next.scene.screenMatrix.pointer(mount, 49, 19);
  mount.send("pointermove", left);
  mount.send("pointerup", left);
  assert.deepEqual(actions, [{ key, value: 100 }, { key, value: 0 }]);
});

test("held Play slider releases pointer capture when it disappears, becomes untouchable or is replaced", async () => {
  for (const changed of [{ present: false }, { touchable: false }, { template: "Replacement" }]) {
    const shared = { mount: sliderMount(), actions: [], playSession: Symbol(), value: 50 };
    const { mount, scene, grip, key, actions } = await sliderFixture(shared);
    scene.screenMatrix = screen(1, 0, 0, 1, 100, 100);
    const start = scene.screenMatrix.pointer(grip.children[0], 50, 9);
    assert.equal(scene.send("pointerdown", start).defaultPrevented, true);
    assert.equal(mount.hasPointerCapture(start.pointerId), true);

    const next = await sliderFixture({ ...shared, ...changed });
    if (changed.template) {
      assert.equal(next.key, key);
      assert.ok(next.control);
    } else assert.equal(next.control, undefined);
    assert.equal(mount.hasPointerCapture(start.pointerId), false);
    mount.send("pointermove", scene.screenMatrix.pointer(mount, 70, 9));
    mount.send("pointerup", start);
    assert.deepEqual(actions, []);
  }
});

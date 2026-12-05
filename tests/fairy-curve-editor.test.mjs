import assert from "node:assert/strict";
import test from "node:test";
import { openCurveEditor } from "../widgets/studio/fairy-curve-editor.mjs";
import { defaultEaseCurve, readCurveKnots, sampleCurveKnots } from "../widgets/studio/fairy-curve.mjs";

function editor(options) {
  const document = {};
  class Node {
    constructor(tag, text = "") {
      this.tag = tag;
      this.textContent = text;
      this.ownerDocument = document;
      this.nodes = [];
      this.attributes = new Map();
      this.events = new Map();
      this.value = "";
    }
    get isConnected() { return this === document.body || Boolean(this.parent?.isConnected); }
    setAttribute(name, value) { this.attributes.set(name, String(value)); }
    getAttribute(name) { return this.attributes.get(name) ?? null; }
    toggleAttribute(name, enabled) { if (enabled) this.setAttribute(name, ""); else this.attributes.delete(name); }
    append(...nodes) { for (const node of nodes) { node.parent = this; this.nodes.push(node); } }
    replaceChildren(...nodes) { this.nodes = []; this.append(...nodes); }
    addEventListener(name, handler) { this.events.set(name, handler); }
    run(name, fields = {}) {
      const event = { type: name, target: this, preventDefault() { this.defaultPrevented = true; }, ...fields };
      return this.events.get(name)?.(event);
    }
    *descendants() { for (const node of this.nodes) { yield node; yield* node.descendants(); } }
    showModal() { this.setAttribute("open", ""); }
    close() { this.run("close"); }
    remove() { this.parent.nodes.splice(this.parent.nodes.indexOf(this), 1); this.parent = undefined; }
    focus() { document.activeElement = this; }
    getBoundingClientRect() { return { left: 0, top: 0, width: 540, height: 330 }; }
    setPointerCapture(id) { this.pointer = id; }
    hasPointerCapture(id) { return id === this.pointer; }
    releasePointerCapture() { this.pointer = undefined; }
  }
  document.body = new Node("body");
  document.createElementNS = (_, tag) => new Node(tag);
  const opener = new Node("button");
  document.body.append(opener);
  opener.focus();
  const modal = openCurveEditor({ title: "Curve", canEdit: true,
    element: (tag, css, text) => new Node(tag, text),
    button: (text, callback) => { const control = new Node("button", text); control.addEventListener("click", callback); return control; },
    ...options,
  });
  const by = predicate => [...modal.descendants()].find(predicate);
  return { modal, document, opener, by, graph: by(node => node.tag === "svg"),
    controls: label => by(node => node.getAttribute("aria-label") === label), button: text => by(node => node.tag === "button" && node.textContent === text),
  };
}

test("curve dialog preserves untouched authored tuples through reference selection and a refused save", async () => {
  const authored = "2, 0,0.0,0.2,0.2,0.8,0.8,1,0,1,1";
  const submissions = [];
  let current = false;
  const view = editor({ kind: "ease", value: authored, onSave(value) { submissions.push(value); return current; } });
  const reference = view.controls("Reference curve");
  reference.value = "Quad.In";
  reference.run("change");
  assert.ok(view.by(node => node.getAttribute("class") === "curve-editor-reference"));
  await view.button("Save").run("click");
  assert.equal(view.modal.isConnected, true);
  assert.match(view.by(node => node.getAttribute("role") === "status").textContent, /draft is still open/);
  current = true;
  view.graph.focus();
  await view.button("Save").run("click");
  assert.equal(view.modal.isConnected, false);
  assert.deepEqual(submissions, [authored, authored]);
  assert.equal(view.document.activeElement, view.opener);
});

test("path editor splits a real cubic segment, protects the origin, and stores draft coordinate changes", async () => {
  const source = "2,0,0,63,-63,109,-63,1,2,172,0,293.6224,121.6224,0,0,1";
  let saved;
  const view = editor({ kind: "path", value: source, onSave(value) { saved = value; } });
  const x = view.controls("Position X");
  assert.equal(x.readOnly, true);
  x.value = "50";
  x.run("change");
  assert.equal(x.value, "0");
  view.button("Add knot").run("click");
  await view.button("Save").run("click");
  const next = readCurveKnots(saved);
  assert.equal(next.length, 3);
  assert.deepEqual(next.map(knot => knot.position), [[0, 0], [86, -47.25], [172, 0]]);
  const before = sampleCurveKnots(readCurveKnots(source), 9);
  const after = sampleCurveKnots(next, 9);
  assert.ok(after.every(([x, y], index) => Math.hypot(x - before[index][0], y - before[index][1]) < 1e-12));
});

test("pointer cancellation restores the curve, and a lost editing lease prevents a save", async () => {
  let allowed = true;
  const calls = [];
  const view = editor({ kind: "ease", seed: defaultEaseCurve, value: "", canEdit: () => allowed, onSave(value) { calls.push(value); } });
  const handle = view.by(node => node.getAttribute("data-curve-marker") === "out");
  const origin = { pointerId: 4, button: 0, clientX: Number(handle.getAttribute("cx")), clientY: Number(handle.getAttribute("cy")) };
  view.graph.run("pointerdown", { target: handle, ...origin });
  view.graph.run("pointermove", { ...origin, clientY: origin.clientY - 15 });
  assert.notEqual(view.controls("Outgoing handle Y").value, "0.2");
  view.graph.run("pointercancel", origin);
  assert.equal(view.controls("Outgoing handle Y").value, "0.2");
  view.graph.run("keydown", { key: "ArrowRight" });
  assert.equal(Number(view.controls("Outgoing handle X").value).toFixed(2), "0.21");
  allowed = false;
  await view.button("Save").run("click");
  assert.deepEqual(calls, []);
  assert.equal(view.modal.isConnected, true);
});

test("saving an absent curve uses the native seed and waits for just one pending commit", async () => {
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  const calls = [];
  const view = editor({ kind: "ease", value: "", seed: defaultEaseCurve, onSave(value) { calls.push(value); return pending; } });
  const saving = view.button("Save").run("click");
  await view.button("Save").run("click");
  view.button("Cancel").run("click");
  assert.equal(view.modal.isConnected, true);
  assert.deepEqual(calls, [defaultEaseCurve]);
  finish(true);
  await saving;
  assert.equal(view.modal.isConnected, false);
});

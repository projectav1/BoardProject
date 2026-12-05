import assert from "node:assert/strict";
import test from "node:test";
import { createTransitionStrip } from "../widgets/studio/fairy-transition-strip.mjs";

function control() {
  return Object.assign(new EventTarget(), {
    value: "",
    children: [],
    append(...children) { this.children.push(...children); },
    replaceChildren(...children) { this.children = children; },
    setAttribute() {},
  });
}

test("the transition strip remembers the paused frame, direction and cleared preview", () => {
  let sample;
  const strip = createTransitionStrip({
    element: control,
    options: control,
    button(_label, click) {
      const element = control();
      element.addEventListener("click", click);
      return element;
    },
    setSample(value) { sample = value; },
    draw() {},
  });
  const models = [{ name: "switch", frameRate: 60, duration: .5, reverseDuration: .5 }];
  const [, direction, , , frame, , clear] = strip.element.children;
  strip.setTransitions(models, { activate: true });
  direction.value = "reverse";
  direction.dispatchEvent(new Event("change"));
  frame.value = "18";
  frame.dispatchEvent(new Event("input"));
  const saved = strip.captureView();
  assert.deepEqual(saved, { name: "switch", time: .3, reverse: true, applied: true });

  strip.pause({ clearPreview: true, reset: true });
  strip.setTransitions(models);
  strip.restoreView(saved);
  assert.equal(frame.value, "18");
  assert.equal(direction.value, "reverse");
  assert.deepEqual(sample, { name: "switch", time: .3, reverse: true });

  clear.dispatchEvent(new Event("click"));
  const cleared = strip.captureView();
  strip.pause({ clearPreview: true, reset: true });
  strip.setTransitions(models);
  strip.restoreView(cleared);
  assert.equal(frame.value, "0");
  assert.equal(sample, undefined);
});

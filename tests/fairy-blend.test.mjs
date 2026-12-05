import assert from "node:assert/strict";
import test from "node:test";
import { composeBlend } from "../widgets/studio/fairy-blend.mjs";

function create(tag, attrs = {}) {
  return { tag, attrs, children: [], append(...children) { this.children.push(...children); } };
}

function setup(mode) {
  const defs = create("defs");
  const source = create("g", { opacity: .3, "clip-path": "url(#sourceMask)" });
  const destination = create("g", { transform: "scale(-1 1)" });
  let serial = 0;
  const paint = composeBlend(create, () => `test-${++serial}`, defs,
    { x: -4, y: 7, width: 60, height: 24 }, destination, source, mode);
  return { defs, destination, paint, source };
}

test("packed blend clips each operand and restores the shared scene origin", () => {
  const { defs, destination, paint, source } = setup("multiply");
  const [clip, filter] = defs.children;
  assert.deepEqual(clip.children[0].attrs, { x: 0, y: 0, width: 60, height: 24 });
  assert.deepEqual(filter.attrs, {
    id: "test-1", x: 0, y: 0, width: 123, height: 24, filterUnits: "userSpaceOnUse",
    primitiveUnits: "userSpaceOnUse", "color-interpolation-filters": "sRGB",
  });
  assert.equal(paint.attrs.transform, "translate(-4 7)");
  const [packed] = paint.children;
  assert.equal(packed.attrs.filter, "url(#test-1)");
  const [first, second] = packed.children;
  assert.deepEqual(first.attrs, { transform: "translate(0 0)", "clip-path": "url(#test-2)" });
  assert.deepEqual(second.attrs, { transform: "translate(63 0)", "clip-path": "url(#test-2)" });
  assert.equal(first.children[0].attrs.transform, "translate(4 -7)");
  assert.equal(second.children[0].attrs.transform, "translate(4 -7)");
  assert.equal(first.children[0].children[0], destination);
  assert.equal(second.children[0].children[0], source);
  assert.deepEqual(filter.children.slice(0, 4).map(({ tag, attrs }) => [tag, attrs.in, attrs.x, attrs.k2 ?? attrs.dx, attrs.result]), [
    ["feComposite", "SourceGraphic", 0, 1, "destination"], ["feComposite", "SourceGraphic", 63, 1, "packedSource"],
    ["feOffset", "packedSource", 0, -63, "sourceLeft"], ["feOffset", "packedSource", 0, 63, "sourceRight"],
  ]);
});

function filterPixel({ children }, source, destination) {
  const values = new Map([["source", source], ["destination", destination]]);
  let pixel;
  for (const { tag, attrs } of children.slice(5)) {
    const first = values.get(attrs.in);
    const second = values.get(attrs.in2);
    if (tag === "feFlood") pixel = [1, 1, 1, 1];
    else if (tag === "feColorMatrix") pixel = [0, 0, 0, first[3]];
    else if (tag === "feBlend") {
      assert.equal(attrs.mode, "screen");
      pixel = first.map((value, index) => value + second[index] * (1 - value));
    } else if (attrs.operator === "over") pixel = first.map((value, index) => value + second[index] * (1 - first[3]));
    else if (attrs.operator === "in") pixel = first.map((value) => value * second[3]);
    else if (attrs.operator === "out") pixel = first.map((value) => value * (1 - second[3]));
    else {
      assert.equal(attrs.operator, "arithmetic");
      pixel = first.map((value, index) => Math.min(1, (attrs.k1 ?? 0) * value * second[index] +
        (attrs.k2 ?? 0) * value + (attrs.k3 ?? 0) * second[index]));
    }
    values.set(attrs.result, pixel);
  }
  return pixel.map((value) => Number(value.toFixed(6)));
}

test("normal text capture squares glyph alpha before blending with existing coverage", () => {
  const { defs } = setup("text-alpha");
  const source = [.35, .35, .35, .35];
  const empty = [0, 0, 0, 0];
  const previous = [.5, .5, .5, .5];
  assert.deepEqual(filterPixel(defs.children[1], source, empty), Array(4).fill(.1225));
  assert.deepEqual(filterPixel(defs.children[1], source, previous), Array(4).fill(.4475));
});

test("FairyGUI Image blend factors hold on translucent and transparent destinations", () => {
  const source = [.22, .06, .1, .35];
  const destination = [.25, .14, .07, .5];
  const empty = [0, 0, 0, 0];
  const opaque = [.25, .14, .07, 1];
  const expected = {
    multiply: [[.2175, .0994, .0525, .85], [0, 0, 0, .35], [.2175, .0994, .0525, 1]],
    screen: [[.415, .1916, .163, .85], source, [.415, .1916, .163, 1]],
    add: [[.47, .2, .17, .85], source, [.47, .2, .17, 1]],
    normal: [[.3825, .151, .1455, .85], source, [.3825, .151, .1455, 1]],
  };
  for (const [mode, pixels] of Object.entries(expected)) {
    const { defs } = setup(mode);
    const filter = defs.children[1];
    assert.deepEqual([destination, empty, opaque].map((target) => filterPixel(filter, source, target)), pixels, mode);
  }
});

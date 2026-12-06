import assert from "node:assert/strict";
import test from "node:test";
import { gradientPixel, gradientTexture, textGradient } from "../widgets/studio/fairy-text-gradient.mjs";

const red = [255, 0, 0, 1], green = [0, 255, 0, 1], blue = [0, 0, 255, 1], white = [255, 255, 255, 1];

test("native text colors map two, three and four values to screen corners", () => {
  assert.deepEqual(textGradient("#ff0000,#0000ff"), [red, red, blue, blue]);
  assert.deepEqual(textGradient("#ff0000,#0000ff,#00ff00"), [red, green, green, blue]);
  assert.deepEqual(textGradient("#ff0000,#0000ff,#00ff00,#ffffff"), [red, green, white, blue]);
  assert.deepEqual(textGradient("#ff0000,#0000ff,#00ff00,#ffffff,#123456"), [red, green, white, blue]);
  assert.deepEqual(textGradient(" 80ff0000 , #400000ff "), [[255, 0, 0, 128 / 255], [255, 0, 0, 128 / 255], [0, 0, 255, 64 / 255], [0, 0, 255, 64 / 255]]);
  for (const value of [null, "#ff0000", "#ff0000,", "red,blue", "#fff,#000000", "#ff0000,#gg0000"]) {
    assert.equal(textGradient(value), undefined);
  }
});

test("the bottom-left to top-right diagonal uses native triangle interpolation", () => {
  const corners = [red, green, white, blue];
  for (const [u, v, expected] of [[0, 0, red], [1, 0, green], [1, 1, white], [0, 1, blue],
    [.5, .5, [0, 127.5, 127.5, 1]], [.25, .25, [127.5, 63.75, 63.75, 1]], [.75, .75, [127.5, 191.25, 191.25, 1]]]) {
    assert.deepEqual(gradientPixel(corners, u, v), expected);
  }
  assert.deepEqual(gradientPixel([[10, 20, 30, 0], [20, 30, 40, .25], [30, 40, 50, .5], [40, 50, 60, 1]], .5, .5), [30, 40, 50, .625]);
});

function canvasDocument() {
  const captures = [];
  return { captures, createElement(tag) {
    assert.equal(tag, "canvas");
    const canvas = { width: 0, height: 0,
      getContext: () => ({
        createImageData: (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
        putImageData(image) { captures.push(image); },
      }),
      toDataURL: () => "data:image/png;base64," + captures.length,
    };
    return canvas;
  } };
}

test("the texture includes native corners and center and reuses a bounded document cache", () => {
  const doc = canvasDocument(), corners = [red, green, white, blue];
  const first = gradientTexture(doc, corners);
  assert.equal(first.size, 65);
  const sample = (x, y) => Array.from(doc.captures[0].data.slice((y * first.size + x) * 4, (y * first.size + x) * 4 + 4));
  assert.deepEqual(sample(0, 0), [255, 0, 0, 255]);
  assert.deepEqual(sample(64, 0), [0, 255, 0, 255]);
  assert.deepEqual(sample(0, 64), [0, 0, 255, 255]);
  assert.deepEqual(sample(64, 64), [255, 255, 255, 255]);
  assert.deepEqual(sample(32, 32), [0, 128, 128, 255]);
  assert.equal(gradientTexture(doc, structuredClone(corners)), first);
  for (let index = 0; index < 64; index++) gradientTexture(doc, [[index, 0, 0, 1], green, white, blue]);
  assert.notEqual(gradientTexture(doc, corners), first);
  assert.equal(doc.captures.length, 66);
  const other = canvasDocument();
  assert.notEqual(gradientTexture(other, corners), first);
  assert.equal(other.captures.length, 1);
});

test("missing or failed canvas resources return no texture and can retry", () => {
  assert.equal(gradientTexture(undefined, [red, green, white, blue]), undefined);
  assert.equal(gradientTexture({ createElement: () => ({ getContext: () => null }) }, [red, green, white, blue]), undefined);
  const doc = canvasDocument();
  const create = doc.createElement;
  doc.createElement = () => { throw new Error("Canvas unavailable"); };
  assert.equal(gradientTexture(doc, [red, green, white, blue]), undefined);
  doc.createElement = create;
  assert.ok(gradientTexture(doc, [red, green, white, blue]));
});

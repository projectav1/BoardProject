import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { blurClipPredicate, fairyBlurPixels } from "../widgets/studio/fairy-blur.mjs";

function capture(width, height) {
  const pixels = new Uint8ClampedArray(width * height * 4);
  const rect = (x, y, w, h, color) => {
    for (let row = y; row < y + h; row++) {
      for (let col = x; col < x + w; col++) pixels.set(color, (row * width + col) * 4);
    }
  };
  rect(width - 13, 0, 13, 12, [25, 99, 180, 128]);
  rect(0, height - 47, 17, 35, [215, 85, 48, 191]);
  rect(61, height - 40, 1, 1, [149, 170, 255, 255]);
  rect(26, height - 33, 15, 13, [64, 237, 124, 255]);
  return pixels;
}

test("FairyGUI's three four-tap passes and upscale match the native linear capture", () => {
  const points = [[0, 0], [95, 0], [0, 32], [20, 32], [50, 32], [90, 32], [58, 26], [95, 63]];
  // Captured in FairyGUI Editor with a Linear D3D11 sRGB UNorm painting target.
  const references = [
    [96, 64, 1, [[100, 35, 17, 36], [13, 63, 119, 51], [167, 72, 39, 112], [130, 91, 46, 84], [11, 67, 31, 17], [2, 20, 44, 7], [5, 42, 23, 7], [0, 0, 0, 0]]],
    [97, 65, 2, [[114, 53, 26, 51], [8, 48, 92, 30], [111, 57, 27, 50], [104, 54, 26, 45], [18, 47, 26, 11], [4, 33, 67, 16], [11, 64, 54, 20], [0, 0, 0, 0]]],
  ];
  for (const [width, height, amount, expected] of references) {
    const pixels = capture(width, height);
    const blurred = fairyBlurPixels(pixels, width, height, { amount, colorSpace: "linear" });
    assert.deepEqual(pixels, capture(width, height), "the source painting capture stays reusable");
    for (const [index, [x, y]] of points.entries()) {
      const from = (y * width + x) * 4;
      const rgba = blurred.slice(from, from + 4);
      assert.ok(rgba.every((byte, channel) => Math.abs(byte - expected[index][channel]) <= 2),
        `${width}×${height}, amount ${amount}, (${x},${y}): ${rgba} vs ${expected[index]}`);
    }
  }
});

test("clamping, color space and alpha follow the painting target", () => {
  const uniform = new Uint8ClampedArray(8 * 9 * 4);
  for (let offset = 0; offset < uniform.length; offset += 4) uniform.set([50, 90, 170, 0], offset);
  assert.deepEqual(fairyBlurPixels(uniform, 8, 9), uniform, "clamp retains stored RGB even at zero alpha");

  const pixels = capture(96, 64);
  const gamma = fairyBlurPixels(pixels, 96, 64);
  const linear = fairyBlurPixels(pixels, 96, 64, { colorSpace: "linear" });
  assert.notDeepEqual(gamma, linear);
  assert.ok(gamma.every((value, index) => index % 4 !== 3 || value === linear[index]));
  assert.deepEqual(fairyBlurPixels(pixels, 96, 64, { amount: 0 }), pixels);
  assert.deepEqual(fairyBlurPixels(uniform.slice(0, 7 * 9 * 4), 7, 9), uniform.slice(0, 7 * 9 * 4));
});

test("the final Blur upscale preserves every byte in both color spaces", () => {
  // Digests from the original bilinear loop, with distinct RGBA values and fractional edge samples.
  const references = [
    [8, 17, .125, "6ff1df3521369e7cb367c752520858f23bfa95b8f4deb7d6f49752eaadde0591", "da93d9ccae76c07f24f6549cdfbfd70dcf0660d52f34f5515cde325720b8a94e"],
    [97, 65, 2.25, "10e4f3c19036796dbc5efba6fb646f8a1280b670107fb34c681a1c5da568ced7", "250d4530aafeeb5c17803130dc3e1c65ace7596bce6146ef9271fdb2e4316656"],
    [511, 177, 1, "e227dc25039fbf7bc48286263bb2c4b397120b55a96519a7e2991619a924fd4c", "fcc0dce77364dea5a315f86dd56eb192ab8ed6759347b79f8e0e428abac45696"],
  ];
  for (const [width, height, amount, gamma, linear] of references) {
    let seed = 0x1607a27f;
    const pixels = Uint8ClampedArray.from({ length: width * height * 4 }, () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed >>> 24;
    });
    for (const [colorSpace, expected] of Object.entries({ gamma, linear })) {
      const blurred = fairyBlurPixels(pixels, width, height, { amount, colorSpace });
      assert.equal(createHash("sha256").update(blurred).digest("hex"), expected, `${width}×${height}: ${colorSpace}`);
    }
  }
});

test("Blur hard clips test the centers of capture texels against the native inclusive edges", () => {
  const bounds = { x: -2, y: 3, width: 12, height: 8 };
  const clip = blurClipPredicate([[1, 6], [5, 6], [5, 8], [1, 8]], bounds, 6, 4);
  for (let y = 0; y < 4; y++) for (let x = 0; x < 6; x++) {
    assert.equal(clip(x, y), (y === 1 || y === 2) && x >= 1 && x <= 3, `texel (${x},${y})`);
  }

  const empty = blurClipPredicate([], bounds, 6, 4);
  assert.equal(empty(1, 1), false);
});

test("Blur hard clips use the projected polygon independent of winding", () => {
  const bounds = { x: 0, y: 0, width: 8, height: 8 };
  const diamond = [[4, 1], [7, 4], [4, 7], [1, 4]];
  for (const points of [diamond, diamond.toReversed()]) {
    const clip = blurClipPredicate(points, bounds, 8, 8);
    assert.equal(clip(3, 3), true, "inside the polygon");
    assert.equal(clip(2, 2), true, "exactly on the rotated edge");
    assert.equal(clip(5, 2), true, "exactly on the other rotated edge");
    assert.equal(clip(1, 1), false, "inside the AABB and outside the polygon");
  }
});

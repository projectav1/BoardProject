import assert from "node:assert/strict";
import test from "node:test";
import { applySpinePathConstraint } from "../widgets/studio/fairy-spine-path.mjs";

function matrixNear(actual, expected, tolerance = 1e-6) {
  assert.equal(actual.length, expected.length);
  for (const [index, value] of actual.entries()) assert(Math.abs(value - expected[index]) <= tolerance,
    `matrix[${index}] differs: ${value} versus ${expected[index]}`);
}

test("Spine Mix-and-Match dance follows its animated weighted arm path", () => {
  // Sampled on the original default skin with @esotericsoftware/spine-core 4.2.22 at 0.37 seconds.
  const world = [
    [-.1773650542, .9841451398, -.9841451164, -.1773650788, -27.0645819992, 449.330782541],
    [-.192458925, .9813050575, -.9813050159, -.1924588581, -70.1722123075, 220.5308295032],
    [-.192458925, .981305053, -.9813050159, -.1924588809, -63.7267629099, 253.3947344862],
  ];
  const definition = { bones: [0, 1, 2], spacingMode: "percent", rotateMode: "chainScale", spacing: .1667 };
  const path = {
    vertices: [
      [26.169360681, 477.0320319549], [-27.0327035698, 449.290985984], [-117.3396683162, 402.2154580858],
      [-118.3599382357, 401.3152645706], [-47.3146561797, 335.3429514787], [-258.5296401778, 330.9878326427],
    ],
    lengths: [199.98, 399.97],
  };
  const bones = world.map(() => ({ length: 33.49 }));
  const target = [.9841451398, .1773650314, -.1773650788, .9841451206, -27.338368988, 449.3902862143];
  applySpinePathConstraint(world, definition, path, bones, target);
  matrixNear(world[0], [-.7597016935, .465783191, -.3998833088, -.8848988904, -27.0327035698, 449.290985984]);
  matrixNear(world[2], [-.5816860208, .7133217191, -.5920483326, -.700836752, -77.6667857065, 421.3148193873]);
});

test("a deformed closed path wraps negative positions using its authored cumulative lengths", () => {
  // The same arm path, closed and deformed in the isolated 4.2.22 oracle.
  const world = [
    [6.98e-8, .9999999973, -1.0000000027, 4.62e-8, -57.8864139927, 430.1992615822],
    [-.015358224, .9998820542, -.9998820579, -.0153581548, -59.7294455181, 197.3811108545],
    [-.015358224, .9998820539, -.9998820579, -.015358178, -59.215098597, 230.8671609727],
  ];
  const definition = { bones: [0, 1, 2], spacingMode: "percent", rotateMode: "tangent", rotation: 15 };
  const path = {
    vertices: [
      [-51.5127896895, 478.2092603287], [-69.7163242683, 435.2030230871], [-54.1724612158, 336.2129831181],
      [-48.1995789785, 315.5272167532], [-69.4299632847, 231.9752579017], [-59.2232881596, 180.308127736],
    ],
    lengths: [199.98, 399.97], closed: true, constantSpeed: false,
  };
  const bones = world.map(() => ({ length: 33.49 }));
  const target = [.9999999973, -9.3e-8, 4.62e-8, 1.0000000027, -58.1664139929, 430.2092615692];
  const mix = { position: -.12, spacing: .21, mixRotate: .63, mixX: .72, mixY: .48 };
  applySpinePathConstraint(world, definition, path, bones, target, mix);
  matrixNear(world[0], [-.9823450751, -.1870779705, .1870779483, -.9823450654, -59.9583651189, 423.7701653194]);
  matrixNear(world[2], [.1330415233, .9911104562, -.991110467, .1330415681, -56.8157765014, 269.3761553641]);
});

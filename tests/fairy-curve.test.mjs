import assert from "node:assert/strict";
import test from "node:test";
import { defaultEaseCurve, readCurveKnots, sampleCurveKnots, seedMotionPath, writeCurveKnots } from "../widgets/studio/fairy-curve.mjs";
import { readTransition, sampleEasing, sampleTransition } from "../widgets/studio/fairy-transition.mjs";

const cannonPath = "2,0,0,63,-63,109,-63,1,2,172,0,293.6224,121.6224,0,0,1";
const refreshEase = "2,0,0,0.79,0.0075,0.31,0.8675,1,0,1,1";

test("native authoring tuples retain all four knot types and every cubic smooth flag", () => {
  const mixed = "0,0,0,1,4,5,6,7,2,8,9,10,11,12,13,0,3,14,-15";
  assert.deepEqual(readCurveKnots(mixed), [
    { type: 0, position: [0, 0], controls: [], smooth: false },
    { type: 1, position: [4, 5], controls: [6, 7], smooth: false },
    { type: 2, position: [8, 9], controls: [10, 11, 12, 13], smooth: false },
    { type: 3, position: [14, -15], controls: [], smooth: false },
  ]);
  for (const source of [mixed, cannonPath, refreshEase, defaultEaseCurve]) {
    assert.equal(writeCurveKnots(readCurveKnots(source)), source);
  }
  assert.deepEqual(readCurveKnots(cannonPath)[1], {
    type: 2, position: [172, 0], controls: [293.6224, 121.6224, 0, 0], smooth: true,
  });
});

test("the shared sampler follows native line, Bézier and Catmull-Rom geometry", () => {
  assert.deepEqual(sampleCurveKnots(readCurveKnots("3,0,0,3,8,4"), 3), [[0, 0], [4, 2], [8, 4]]);
  assert.deepEqual(sampleCurveKnots(readCurveKnots("1,0,0,4,8,3,8,0"), 3), [[0, 0], [4, 4], [8, 0]]);
  const catmull = sampleCurveKnots(readCurveKnots("0,0,0,0,4,4,3,8,0"), 5);
  assert.deepEqual(catmull, [[0, 0], [1.75, 2.25], [4, 4], [6.25, 2.25], [8, 0]]);
  const cubic = sampleCurveKnots(readCurveKnots(cannonPath), 5);
  assert.deepEqual(cubic[0], [0, 0]);
  assert.deepEqual(cubic[3], [127.40625, -35.4375]);
  assert.deepEqual(cubic[4], [172, 0]);
});

test("enabling a motion path seeds native cubic handles for horizontal, upward and fixed-axis tweens", () => {
  assert.equal(seedMotionPath([63, 63], [235, 63]), "2,0,0,43,25,128,25,1,2,172,0,0,0,0,0,1");
  assert.equal(seedMotionPath([80, 200], [undefined, 20]), "2,0,0,-26,43,-25,-224,1,2,0,-180,0,0,0,0,1");
  assert.equal(seedMotionPath([63, 63], [63, 63]), "2,0,0,12,48,-49,-13,1,2,0,0,0,0,0,0,1");
});

test("malformed curve tuples cannot be written over existing source", () => {
  for (const source of ["", "2,0,0,1,1,2,2", "3,0,0", "5,0,0,3,1,1", "3,0,,3,1,1", "3,0,0,3,Infinity,1"]) {
    assert.equal(readCurveKnots(source), null);
  }
  assert.equal(writeCurveKnots([{ type: 1, position: [0, 0], controls: [NaN, 1] }, { type: 3, position: [1, 1], controls: [] }]), null);
  assert.deepEqual(sampleCurveKnots(null, 5), []);
  assert.deepEqual(sampleCurveKnots(readCurveKnots(defaultEaseCurve), -1), []);
});

test("cannonSwitch position and reseticon custom easing keep existing playback samples", () => {
  function transition(attrs) {
    return readTransition({ attrs: { frameRate: 60 }, children: [{ tag: "item", attrs: { time: 0, tween: "true", ...attrs } }] });
  }
  const cannon = transition({ type: "XY", startValue: "63,63", endValue: "235,63", path: cannonPath, duration: 6 });
  assert.equal(sampleTransition({}, cannon.items, 0.025).xy, "138.77294921875,16.48828125");
  assert.equal(sampleTransition({}, cannon.items, 0.05).xy, "190.40625,27.5625");
  assert.equal(sampleTransition({}, cannon.items, 0.1).xy, "235,63");
  const refresh = transition({ type: "Rotation", startValue: 0, endValue: -720, ease: "Custom", customEase: refreshEase, duration: 30 });
  assert.equal(Number(sampleTransition({}, refresh.items, 0.25).rotation), -238.90136403386305);
  assert.equal(sampleEasing(0.5, { ease: "Custom", customEase: refreshEase }), 238.90136403386305 / 720);
});

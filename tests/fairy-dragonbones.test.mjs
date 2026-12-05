import assert from "node:assert/strict";
import test from "node:test";
import { readDragonBones } from "../widgets/studio/fairy-dragonbones.mjs";

const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-7, `${actual} differs from ${expected}`);
const rectangle = (name, x = 0, y = 0) => ({ name, x, y, width: 10, height: 10 });
const image = (name, extra = {}) => ({ name, ...extra });

test("4.0 local armatures honor combined transform curves and timeline speed", () => {
  const skeleton = {
    version: "4.0", isGlobal: 0, frameRate: 30,
    armature: [{
      name: "legacy",
      bone: [{ name: "root", transform: { x: 3, y: 7, skX: 90, skY: 90 } }],
      slot: [{ name: "mark", parent: "root" }],
      skin: [{ name: "", slot: [{ name: "mark", display: [image("mark", { pivot: {} })] }] }],
      animation: [{ name: "stand", duration: 30, bone: [{ name: "root", scale: 2, frame: [
        { duration: 30, curve: [1 / 3, 0, 2 / 3, 1], transform: {} },
        { duration: 0, transform: { x: 20 } },
      ] }] }, { name: "still" }],
    }],
  };
  const atlas = { imagePath: "legacy.png", SubTexture: [rectangle("mark")] };
  const dragon = readDragonBones(skeleton, atlas);
  assert.deepEqual(dragon.animations, { stand: 1, still: 1 / 30 });
  assert.deepEqual(dragon.sample({ animationName: "stand" })[0].vertices[0], [3, 7, 0, 0]);
  const middle = dragon.sample({ animationName: "stand", time: .5 })[0].vertices[0];
  near(middle[0], 6.124);
  assert.deepEqual(middle.slice(1), [7, 0, 0]);
  assert.throws(() => readDragonBones({ ...skeleton, isGlobal: 1 }, atlas), /global bind poses/);
});

test("5.5 split timelines use each native channel, terminal keys, and caller-selected loop", () => {
  const skeleton = {
    version: "5.5", frameRate: 24,
    armature: [{
      name: "projectile", bone: [{ name: "root" }, { name: "child", parent: "root", inheritScale: false }],
      slot: [{ name: "projectile", parent: "child", color: { aM: 50 } }],
      skin: [{ name: "", slot: [{ name: "projectile", display: [image("bolt", { transform: { x: -27 } })] }] }],
      animation: [{
        name: "fire", duration: 12,
        bone: [{ name: "child",
          translateFrame: [{ duration: 12, tweenEasing: 0 }, { duration: 0, x: 100 }],
          scaleFrame: [{ duration: 4, tweenEasing: 0, x: .1, y: .3 }, { duration: 8, x: 1.8, y: 1.1 }],
        }],
        slot: [{ name: "projectile", colorFrame: [
          { duration: 2, tweenEasing: 0, value: { aM: 0 } },
          { duration: 8, tweenEasing: 0, value: { aM: 50 } },
          { duration: 2, tweenEasing: 0, value: { aM: 50 } },
          { duration: 0, value: { aM: 0 } },
        ] }],
      }],
    }],
  };
  const atlas = { imagePath: "projectile.png", SubTexture: [{ name: "bolt", x: 1, y: 1, width: 74, height: 20 }] };
  const dragon = readDragonBones(skeleton, atlas);
  assert.deepEqual(dragon.animations, { fire: .5 });
  assert.equal(dragon.frameRate, 24);
  assert.deepEqual(dragon.pages, ["projectile.png"]);
  assert.deepEqual(dragon.skins, ["default"]);
  assert.equal(dragon.sample()[0].alpha, .5);
  assert.deepEqual(dragon.sample({ animationName: "fire" })[0].vertices[0], [-6.4, -3, 1, 1]);
  const mid = dragon.sample({ animationName: "fire", time: 2 / 24 })[0];
  near(mid.vertices[0][0], -44.13333333333333);
  near(mid.vertices[0][1], -7);
  assert.equal(mid.page, "projectile.png");
  assert.equal(mid.alpha, .5);
  const terminal = dragon.sample({ animationName: "fire", time: .5 })[0];
  near(terminal.vertices[0][0], -15.2);
  assert.equal(terminal.alpha, 0);
  assert.deepEqual(dragon.sample({ animationName: "fire", time: .5, loop: true }), dragon.sample({ animationName: "fire" }));
});

test("rotated and trimmed image regions map to pixel UVs, with partial skins and animated slot ordering", () => {
  const skeleton = { frameRate: 12, armature: [{
    name: "character",
    bone: [{ name: "root", transform: { x: 10, y: 20, rotate: 90, scX: 2, scY: 3 } },
      { name: "child", parent: "root", inheritScale: false, inheritRotation: false, transform: { x: 1, y: 2 } }],
    slot: [{ name: "head", parent: "child" }, { name: "coat", parent: "child" }],
    skin: [
      { name: "default", slot: [
        { name: "head", display: [image("turned", { pivot: { x: .25, y: .5 } })] },
        { name: "coat", display: [image("wool"), image("cotton")] },
      ] },
      { name: "summer", slot: [{ name: "coat", display: [image("silk")] }] },
    ],
    animation: [{ name: "show", duration: 4, zOrder: { frame: [{ duration: 2 }, { duration: 2, zOrder: [0, 1] }] },
      slot: [{ name: "coat", displayFrame: [{ duration: 2, value: 0 }, { duration: 2, value: 1 }] }] }],
  }] };
  const atlas = [
    { imagePath: "head.png", scale: 2,
      SubTexture: [{ name: "turned", x: 5, y: 7, width: 4, height: 8, rotated: true, frameX: -2, frameY: -1, frameWidth: 16, frameHeight: 10 }] },
    { imagePath: "clothes.png", SubTexture: [rectangle("wool"), rectangle("cotton", 15), rectangle("silk", 30)] },
  ];
  const dragon = readDragonBones(skeleton, atlas);
  assert.deepEqual(dragon.pages, ["head.png", "clothes.png"]);
  assert.deepEqual(dragon.skins, ["default", "summer"]);
  const [head, coat] = dragon.sample({ animationName: "show", skinName: "summer" });
  assert.deepEqual(head.vertices, [[3, 20, 9, 7], [7, 20, 9, 15], [7, 22, 5, 15], [3, 22, 5, 7]]);
  assert.deepEqual(head.triangles, [0, 1, 2, 0, 2, 3]);
  assert.equal(coat.vertices[0][2], 30);
  const later = dragon.sample({ animationName: "show", time: 2 / 12 });
  assert.deepEqual(later.map(({ page }) => page), ["clothes.png", "head.png"]);
  assert.equal(later[0].vertices[0][2], 15);
  const missingDisplay = dragon.sample({ animationName: "show", skinName: "summer", time: 2 / 12 });
  assert.deepEqual(missingDisplay.map(({ page }) => page), ["head.png"]);
});

test("weighted mesh coordinates incorporate bone bind matrices and FFD on the same source UVs", () => {
  const triangle = {
    type: "mesh", name: "mesh", vertices: [0, 0, 10, 0, 0, 10], uvs: [0, 0, 1, 0, 0, 1], triangles: [0, 1, 2],
    slotPose: [1, 0, 0, 1, 0, 0], bonePose: [0, 1, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 10, 0],
    weights: [2, 0, .5, 1, .5, 2, 0, .5, 1, .5, 2, 0, .5, 1, .5],
  };
  const skeleton = { armature: [{
    name: "Armature", frameRate: 8, bone: [{ name: "base" }, { name: "joint", parent: "base", transform: { x: 10 } }],
    slot: [{ name: "surface", parent: "base" }],
    skin: [{ name: "default", slot: [{ name: "surface", display: [triangle] }] }],
    animation: [{ name: "bend", duration: 2,
      bone: [{ name: "joint", frame: [{ duration: 2, transform: { x: 8 } }] }],
      ffd: [{ name: "mesh", skin: "default", slot: "surface", frame: [{ duration: 2, vertices: [2, 4] }] }],
    }],
  }] };
  const dragon = readDragonBones(skeleton, { imagePath: "mesh.png", SubTexture: [rectangle("mesh", 30, 15)] });
  assert.deepEqual(dragon.sample()[0].vertices, [[0, 0, 30, 15], [10, 0, 40, 15], [0, 10, 30, 25]]);
  const sample = dragon.sample({ animationName: "bend" })[0];
  assert.deepEqual(sample.vertices, [[6, 4, 30, 15], [14, 0, 40, 15], [4, 10, 30, 25]]);
  assert.deepEqual(sample.triangles, [0, 1, 2]);
});

test("two-bone inverse kinematics follows a reachable target without stretching the links", () => {
  const skeleton = { armature: [{
    name: "limb",
    bone: [{ name: "upper", length: 10 }, { name: "lower", parent: "upper", length: 10, transform: { x: 10 } },
      { name: "goal", transform: { x: 10, y: 10 } }],
    ik: [{ name: "ik", bone: "lower", target: "goal", chain: 1, bendPositive: true }],
    slot: [{ name: "tip", parent: "lower" }],
    skin: [{ slot: [{ name: "tip", display: [image("marker", { pivot: {}, transform: { x: 10 } })] }] }],
  }] };
  const dragon = readDragonBones(skeleton, { imagePath: "limb.png", SubTexture: [rectangle("marker")] });
  const [x, y] = dragon.sample()[0].vertices[0];
  near(x, 10);
  near(y, 10);
});

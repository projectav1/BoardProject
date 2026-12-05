import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { applySpineIK } from "../widgets/studio/fairy-spine-ik.mjs";

const transform = (x = 0, y = 0) => [1, 0, 0, 1, x, y];
const channels = (x = 0, y = 0) => ({ x, y, rotation: 0, sx: 1, sy: 1, shearX: 0, shearY: 0 });
const tip = ([a, , c, , x, y], length) => [x + a * length, y + c * length];

test("Spine IK aims and stretches one bone, then bends a two-bone chain in its ancestor's affine frame", () => {
  const oneWorld = [transform(), transform(), transform(6, 8)];
  const oneLocal = [channels(), channels(), channels(6, 8)];
  applySpineIK(oneWorld, oneLocal, [{}, { parent: 0, length: 5 }, { parent: 0 }],
    [1], 2, { name: "one", stretch: true, uniform: true });
  assert.equal(oneLocal[1].sx, 2);
  assert.equal(oneLocal[1].sy, 2);
  assert.ok(tip(oneWorld[1], 5).every((distance, axis) => Math.abs(distance - [6, 8][axis]) < 1e-9));

  const parent = [2, .4, .1, 1.2, 30, 40];
  const target = [parent[0] * 6 + parent[1] * 7 + parent[4], parent[2] * 6 + parent[3] * 7 + parent[5]];
  const world = [parent, parent, parent, transform(...target)];
  const local = [channels(), channels(), channels(5), channels(6, 7)];
  applySpineIK(world, local, [{}, { parent: 0, length: 5 }, { parent: 1, length: 5 }, { parent: 0 }],
    [1, 2], 3, { name: "two", bendPositive: false });
  assert.ok(local[2].rotation < 0);
  assert.ok(tip(world[2], 5).every((distance, axis) => Math.abs(distance - target[axis]) < 1e-9));
});

test("Spine IK finds the exact nonuniform ellipse pose and clears the lower joint's Y offset", () => {
  const world = [transform(), transform(), transform(10, 3), transform(10, 12)];
  const local = [channels(), { ...channels(), sy: 2 }, channels(10, 3), channels(10, 12)];
  applySpineIK(world, local, [{}, { parent: 0, length: 10 }, { parent: 1, length: 6 }, { parent: 0 }],
    [1, 2], 3, { name: "ellipse", stretch: true });
  assert.equal(local[2].y, 0);
  assert.equal(local[1].sx, 1);
  assert.ok(Math.abs(local[1].rotation) < 1e-9);
  assert.ok(Math.abs(local[2].rotation - 90) < 1e-9);
  assert.ok(tip(world[2], 6).every((distance, axis) => Math.abs(distance - [10, 12][axis]) < 1e-9));
});

const fixtureDirectory = process.env.ATOLYE_SPINE_42_FIXTURE_DIR;
const pins = {
  "package/dist/iife/spine-core.js": "fc0fc8b45b326d09cee311c15fff59d20dee17a87bc93e738496272a3d06bd66",
  "mix-and-match-pro.skel": "d4e522ac8a2940a45a75eb1aa03ae476ef43d94381ae70829c4a9bfee742a8b4",
  "mix-and-match-pma.atlas": "d900dafef2a8d48f4c56dff181dad82f65834b8ee27007dcd48aa3ec6b1618ca",
};
async function pinned(name) {
  const bytes = await readFile(join(fixtureDirectory, name));
  assert.equal(createHash("sha256").update(bytes).digest("hex"), pins[name], name);
  return bytes;
}

let officialRuntime;
function spineRuntime() {
  return officialRuntime ??= pinned("package/dist/iife/spine-core.js").then(bytes => {
    const environment = { console };
    runInNewContext(bytes.toString("utf8"), environment);
    return environment.spine;
  });
}

const worldOf = bone => [bone.a, bone.b, bone.c, bone.d, bone.worldX, bone.worldY];
const localOf = bone => ({ x: bone.ax, y: bone.ay, rotation: bone.arotation, sx: bone.ascaleX, sy: bone.ascaleY,
  shearX: bone.ashearX, shearY: bone.ashearY });

function checkConstraints(spine, pose, stats, label, inheritOf) {
  const bones = Array.from(pose.bones, bone => ({
    parent: bone.parent?.data.index, length: bone.data.length, inherit: inheritOf?.(bone.data.name),
  }));
  for (const ik of pose.ikConstraints) {
    const nativeUpdate = ik.update.bind(ik);
    ik.update = (...args) => {
      const world = Array.from(pose.bones, worldOf);
      const local = Array.from(pose.bones, localOf);
      const members = Array.from(ik.bones, bone => bone.data.index);
      applySpineIK(world, local, bones, members, ik.target.data.index, ik.data, {
        mix: ik.mix, bendPositive: ik.bendDirection > 0, compress: ik.compress, stretch: ik.stretch, softness: ik.softness,
      });
      nativeUpdate(...args);
      stats.constraints++;
      for (const [position, index] of members.entries()) {
        const bone = ik.bones[position];
        const matrixError = Math.max(...worldOf(bone).map((value, field) => Math.abs(value - world[index][field])));
        assert.ok(matrixError < 0.00015, `${label} ${ik.data.name} ${bone.data.name} world error ${matrixError}`);
        stats.worldError = Math.max(stats.worldError, matrixError);
        for (const [field, expected] of Object.entries(localOf(bone))) {
          const difference = expected - local[index][field];
          const error = field === "rotation" ? Math.abs((difference + 540) % 360 - 180) : Math.abs(difference);
          assert.ok(error < 0.00015, `${label} ${ik.data.name} ${bone.data.name} ${field} error ${error}`);
          stats.appliedError = Math.max(stats.appliedError, error);
        }
      }
    };
  }
  pose.updateWorldTransform(spine.Physics.none);
}

test("Spine 4.2 IK matches the pinned runtime for one-bone and two-bone controls", { skip: !fixtureDirectory }, async t => {
  const spine = await spineRuntime();
  const loader = new spine.AtlasAttachmentLoader(new spine.TextureAtlas(""));
  const cases = {
    single: { single: true }, reflectedAim: { single: true, sx: -1, stretch: true, x: 30 },
    compress: { single: true, compress: true, x: 9, y: 3 }, stretch: { single: true, stretch: true, uniform: true, x: 24 },
    translationOnly: { single: true, inherit: "onlyTranslation", stretch: true, x: 21 },
    bent: {}, positiveBend: { bendPositive: true }, shearAndOffset: { childY: 3, shearX: 15, shearY: -20 },
    reflectX: { sx: -1 }, reflectY: { sy: -1 }, reflectBoth: { sx: -1, sy: -1 }, reflectChild: { childScale: -1 },
    stretchChain: { stretch: true, x: 30, y: 24, childY: 3 }, uniformStretchChain: { stretch: true, uniform: true, x: 30, y: 20, childY: 3 },
    softChain: { softness: 5, x: 19, y: 3 }, softStretchChain: { softness: 5, stretch: true, x: 28, y: 3, childY: 3 },
    scaledSoftChain: { sx: 2, sy: 2, childScale: 1.5, softness: 5, x: 42, y: 3 }, softAtZeroReverse: { softness: 20, x: 5, y: 2 },
    zeroChildLength: { childLength: 0 }, zeroJointOffset: { childX: 0 },
    ellipse: { sx: .5, sy: 3, x: 17, y: 2, childY: 3 },
    ellipseMaximum: { sx: .5, sy: 3, x: 65, y: 2 },
    ellipseMinimum: { sx: 3, sy: .5, x: 6, y: 2 },
    ellipseSoftness: { sx: .5, sy: 3, x: 12, y: 2, softness: 3 },
    ellipseStretch: { sx: .5, sy: 3, x: 42, y: 2, stretch: true },
    ellipseReflectX: { sx: -1, sy: .75, x: 11, y: 6 },
    ellipseReflectY: { sx: .75, sy: -1, x: 11, y: 6, childScale: -.8 },
    ellipseReflectXY: { sx: -1.5, sy: -.75, x: 3, y: -4, childX: -10 },
    reflectedAncestor: { sx: .5, sy: 3, x: 8, y: 4, rootScaleX: -1.25 },
  };
  let randomState = 0x76fe4093;
  const random = () => {
    randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0;
    return randomState / 2 ** 32;
  };
  for (let index = 0; index < 160; index++) {
    const angle = random() * 2 * Math.PI, distance = .005 + random() * 45;
    cases[`elliptical pose ${index}`] = {
      sx: (.2 + random() * 2.8) * (random() < .5 ? -1 : 1), sy: (.2 + random() * 2.8) * (random() < .5 ? -1 : 1),
      childX: 3 + random() * 15, childY: random() * 6 - 3, childLength: 1 + random() * 10, childScale: random() * 2 - 1,
      x: 5 + Math.cos(angle) * distance, y: 2 + Math.sin(angle) * distance,
      softness: random() < .3 ? random() * 11 : 0, bendPositive: random() < .5, stretch: random() < .4,
    };
  }
  const stats = { constraints: 0, worldError: 0, appliedError: 0 };
  for (const [name, options] of Object.entries(cases)) {
    const source = { skeleton: { spine: "4.2.22" }, bones: [
      { name: "root", x: 22, y: 56, rotation: 19, scaleX: options.rootScaleX ?? 1.25, scaleY: .82 },
      { name: "upper", parent: "root", length: 10, x: 5, y: 2, rotation: 35, scaleX: options.sx ?? 1,
        scaleY: options.sy ?? 1, shearX: options.shearX ?? 6, shearY: options.shearY ?? 13, inherit: options.inherit },
      { name: "lower", parent: "upper", length: options.childLength ?? 6, x: options.childX ?? 10, y: options.childY ?? 0,
        rotation: -26, scaleX: options.childScale ?? 1, shearX: 10, shearY: 16 },
      { name: "target", parent: "root", x: options.x ?? 12, y: options.y ?? 9 },
    ], ik: [{ name: "aim", bones: options.single ? ["upper"] : ["upper", "lower"], target: "target", mix: .67,
      bendPositive: options.bendPositive ?? false, compress: options.compress ?? false, stretch: options.stretch ?? false,
      uniform: options.uniform ?? false, softness: options.softness ?? 0 }] };
    const model = new spine.SkeletonJson(loader).readSkeletonData(source);
    checkConstraints(spine, new spine.Skeleton(model), stats, name, bone => source.bones.find(item => item.name === bone)?.inherit);
  }
  assert.equal(stats.constraints, Object.keys(cases).length);
  t.diagnostic(JSON.stringify(stats));
});

test("Mix-and-Match PRO binary IK matches the pinned runtime through every clip and four selected skins", { skip: !fixtureDirectory }, async t => {
  const [spine, skeleton, atlas] = await Promise.all([spineRuntime(), pinned("mix-and-match-pro.skel"), pinned("mix-and-match-pma.atlas")]);
  const loader = new spine.AtlasAttachmentLoader(new spine.TextureAtlas(atlas.toString("utf8")));
  const model = new spine.SkeletonBinary(loader).readSkeletonData(new Uint8Array(skeleton));
  const stats = { poses: 0, constraints: 0, worldError: 0, appliedError: 0 };
  for (const skin of ["default", "full-skins/boy", "full-skins/girl", "full-skins/girl-spring-dress"]) {
    for (const clip of model.animations) {
      for (const fraction of [0, .12, .37, .51, .78, .94, 1]) {
        const pose = new spine.Skeleton(model);
        pose.setSkinByName(skin);
        pose.setToSetupPose();
        clip.apply(pose, 0, clip.duration * fraction, false, null, 1, spine.MixBlend.setup, spine.MixDirection.mixIn);
        checkConstraints(spine, pose, stats, `${skin} ${clip.name} ${fraction}`);
        stats.poses++;
      }
    }
  }
  assert.equal(stats.poses, 168);
  assert.equal(stats.constraints, 336);
  t.diagnostic(JSON.stringify(stats));
});

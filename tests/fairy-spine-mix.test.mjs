import assert from "node:assert/strict";
import test from "node:test";
import { readSpineBinaryAnimations } from "../widgets/studio/fairy-spine-binary-animation.mjs";
import { decodeSpineBinary } from "../widgets/studio/fairy-spine-binary.mjs";
import { readSpine } from "../widgets/studio/fairy-spine.mjs";
import { composedSkins, mixFixtureDir, mixFixtures, mixPoseTimes, modularSkins, officialBoneMatrices,
  officialMixPose, officialSpineDraws, outfitSkins } from "./fairy-spine-mix-fixture.mjs";

function motionWithoutConstraints(spine, data, options, key, clearMix) {
  const native = officialMixPose(spine, data, options);
  const omitted = officialMixPose(spine, data, options, pose => pose[key].forEach(clearMix));
  const rest = officialBoneMatrices(omitted);
  const matrices = officialBoneMatrices(native);
  const active = Array.from(native[key]).filter(constraint => constraint.active);
  const delta = Math.max(...active.flatMap(constraint => Array.from(constraint.bones, bone => {
    const name = bone.data.name, a = matrices[name], b = rest[name];
    assert.ok(a?.every(Number.isFinite) && b?.every(Number.isFinite), name);
    return Math.hypot(a[4] - b[4], a[5] - b[5]);
  })));
  return { delta, active };
}

test("official Mix-and-Match fixture exercises drawable skins, weighted paths and moving IK", { skip: !mixFixtureDir }, async t => {
  const { spine, variants } = await mixFixtures();
  for (const { kind, data } of variants) {
    assert.equal(data.version, "4.2.22");
    assert.equal(data.bones.length, 143);
    assert.equal(data.slots.length, 80);
    assert.equal(data.skins.length, 34);
    const animation = data.findAnimation("walk");
    const time = .5;
    const inputs = [undefined, "default", "skin-base", "accessories/backpack", ...outfitSkins, composedSkins];
    const samples = inputs.map(skin => officialSpineDraws(spine, officialMixPose(spine, data, { skin, animation, time })).length);
    assert.deepEqual(samples, [0, 0, 8, 5, 42, 51, 43, 39, 44], kind);

    const options = { skin: "full-skins/girl-blue-cape", animation, time };
    const ik = motionWithoutConstraints(spine, data, options, "ikConstraints", constraint => { constraint.mix = 0; });
    assert.equal(ik.active.length, 2);
    assert.ok(ik.delta > 10, `${kind} IK transform displacement: ${ik.delta}`);
    const path = motionWithoutConstraints(spine, data, options, "pathConstraints", constraint => {
      constraint.mixRotate = constraint.mixX = constraint.mixY = 0;
    });
    assert.equal(path.active.length, 4);
    assert.ok(path.delta > 10, `${kind} path transform displacement: ${path.delta}`);
    for (const constraint of path.active) {
      const attachment = constraint.target.getAttachment();
      assert.ok(attachment instanceof spine.PathAttachment, constraint.data.name);
      assert.equal(attachment.worldVerticesLength, 12);
      assert.ok(attachment.bones?.length && attachment.constantSpeed && !attachment.closed);
      const world = [];
      attachment.computeWorldVertices(constraint.target, 0, attachment.worldVerticesLength, world, 0, 2);
      assert.equal(world.length, 12);
      assert.ok(world.every(Number.isFinite));
    }
    const defaultPose = officialMixPose(spine, data, { animation, time });
    const dressed = officialMixPose(spine, data, options);
    assert.equal(defaultPose.bones.filter(bone => bone.active).length, 84);
    assert.equal(dressed.bones.filter(bone => bone.active).length, 105);
    assert.equal(defaultPose.transformConstraints.filter(constraint => constraint.active).length, 8);
    assert.equal(dressed.transformConstraints.filter(constraint => constraint.active).length, 14);
    t.diagnostic(JSON.stringify({ kind, samples, noIKMaxWorldPositionDelta: ik.delta, noPathMaxWorldPositionDelta: path.delta }));
  }
});

test("Atölye Mix-and-Match pose drawing matches the independent 4.2.120 runtime", { skip: !mixFixtureDir }, async t => {
  const { spine, atlas, variants } = await mixFixtures();
  const keys = [undefined, "default", ...outfitSkins, ...modularSkins];
  for (const { kind, input, data } of variants) {
    const source = kind === "JSON" ? input : decodeSpineBinary(input, readSpineBinaryAnimations);
    const model = readSpine(source, atlas);
    const measures = { kind, poses: 0, draws: 0, vertices: 0, maxXY: 0, maxUV: 0, maxColor: 0 };
    assert.deepEqual(Object.keys(model.animations), Array.from(data.animations, ({ name }) => name));
    for (const animation of data.animations) {
      assert.equal(model.animations[animation.name], animation.duration, `${kind} ${animation.name} duration`);
      for (const skin of keys) for (const time of mixPoseTimes(spine, animation)) {
        const pose = officialMixPose(spine, data, { animation, skin, time });
        const expected = officialSpineDraws(spine, pose);
        const actual = model.sample({ animationName: animation.name, skinName: skin, time });
        const label = `${kind} ${skin ?? "unset"} ${animation.name} ${time}s`;
        assert.equal(actual.length, expected.length, `${label}: drawable slots`);
        measures.poses++;
        for (const [index, draw] of actual.entries()) {
          const target = expected[index];
          const slot = `${label} ${target.slot}/${target.attachment}`;
          assert.equal(draw.page, target.page, slot);
          assert.equal(draw.blend, target.blend, slot);
          assert.equal(draw.vertices.length, target.vertices.length, `${slot} draw order or topology`);
          if (target.mesh) assert.deepEqual(Array.from(draw.triangles), target.triangles, `${slot} triangles`);
          const light = draw.color ?? [1, 1, 1], dark = draw.dark ?? [0, 0, 0];
          const colorError = Math.max(Math.abs(draw.alpha - target.alpha), ...light.map((value, i) =>
            Math.max(Math.abs(value - target.color[i]), Math.abs(dark[i] - target.dark[i]))));
          assert.ok(colorError < .00005, `${slot} color or alpha drift ${colorError}`);
          measures.maxColor = Math.max(measures.maxColor, colorError);
          measures.draws++;
          for (const [vertex, [x, y, u, v]] of draw.vertices.entries()) {
            const ref = target.mesh ? target.vertices[vertex] : target.vertices.find(([, , ru, rv]) => Math.hypot(u - ru, v - rv) < .002);
            assert.ok(ref, `${slot} atlas corner ${u}, ${v}`);
            const uv = Math.hypot(u - ref[2], v - ref[3]);
            const xy = Math.hypot(x - ref[0], y - ref[1]);
            assert.ok(uv < .002, `${slot} vertex ${vertex} atlas drift ${uv}`);
            assert.ok(xy < .02, `${slot} vertex ${vertex} position drift ${xy}, expected ${ref[0]},${ref[1]}, got ${x},${y}`);
            measures.vertices++;
            measures.maxXY = Math.max(measures.maxXY, xy);
            measures.maxUV = Math.max(measures.maxUV, uv);
          }
        }
      }
    }
    t.diagnostic(JSON.stringify(measures));
  }
});

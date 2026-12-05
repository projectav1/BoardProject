import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { readSpineBinaryAnimations } from "../widgets/studio/fairy-spine-binary-animation.mjs";
import { decodeSpineBinary } from "../widgets/studio/fairy-spine-binary.mjs";
import { readSpine } from "../widgets/studio/fairy-spine.mjs";
import { officialMixPose, officialSpineDraws } from "./fairy-spine-mix-fixture.mjs";

const bytes = (...values) => Buffer.from(values);
const text = value => Buffer.concat([bytes(Buffer.byteLength(value) + 1), Buffer.from(value)]);
function floats(...values) {
  const result = Buffer.alloc(values.length * 4);
  values.forEach((value, index) => result.writeFloatBE(value, 4 * index));
  return result;
}

const ikCurve = [.125, .875, .375, .3125, .1875, 1, .3125, 7];
const positionCurve = [.125, 3, .375, 22];
const mixCurve = [.125, .125, .375, .75, .1875, .625, .4375, .25, .0625, .25, .3125, .75];
const white = bytes(255, 255, 255, 255);
const atlas = "guide.png\nsize:32,32\nmarker\nbounds:0,0,6,4";

function bone(name, parent, x, y, length) {
  return [text(name), ...(parent === null ? [] : [bytes(parent)]), floats(0, x, y, 1, 1, 0, 0, length), bytes(0, 0)];
}

function slot(name, bone, attachment) {
  return [text(name), bytes(bone), white, white, bytes(attachment, 0)];
}

function constraintSkeleton({ pathType = 0, ikControlCount = 2 } = {}) {
  return Buffer.concat([
    Buffer.alloc(8), text("4.2.22"), floats(0, 0, 80, 45, 100), bytes(0),
    bytes(2), text("guide"), text("marker"),
    bytes(4), ...bone("root", null, 0, 0, 0), ...bone("joint", 0, 5, 10, 18),
    ...bone("target", 0, 50, 25, 0), ...bone("follower", 0, 0, 0, 12),
    bytes(3), ...slot("guide", 0, 1), ...slot("joint-marker", 1, 2), ...slot("path-marker", 3, 2),
    bytes(1), text("reach"), bytes(0, 1, 1, 2, 34), // Order 0, joint to target, setup mix 1 and bend positive.
    bytes(0, 1), text("follow"), bytes(1, 0, 1, 3, 0, 18), floats(0, 8, 1, 1, 1),
    bytes(0), // Physics constraints.
    bytes(3, 0, 1, 1, 4, 6), floats(-20, 0, 0, 0, 8, 11, 20, -3, 32, 12, 45, 16, 40, 80),
    bytes(1, 1, 2, 0), floats(7, 0, 1, 1, 6, 4),
    bytes(2, 1, 2, 0), floats(3, 0, 1, 1, 6, 4),
    bytes(0, 0, 1), text("constraints"), bytes(4, 0, 0), // Empty added skins/events and slot/bone timelines.
    bytes(1, 0, 4, ikControlCount),
    bytes(9), floats(0), bytes(151), floats(.5, .25, 8, ...ikCurve),
    bytes(108), floats(1, 2), bytes(1), floats(1.5),
    bytes(0), // Transform constraint timelines.
    bytes(1, 0, 3, pathType, 2, 1), floats(0, 0, .5, 25), bytes(2), floats(...positionCurve),
    bytes(1, 2, 0), floats(0, 8, .75, 16), bytes(1),
    bytes(2, 2, 3), floats(0, 0, .75, .125, .5, .875, .125, 1), bytes(2), floats(...mixCurve),
    bytes(0, 0, 0, 0), // Physics, attachments, draw order and event timelines.
  ]);
}

test("Spine binary IK flags and path controls map to their authored frames", () => {
  const { animations: { constraints } } = decodeSpineBinary(constraintSkeleton(), readSpineBinaryAnimations);
  assert.deepEqual(constraints.ik.reach, [
    { time: 0, mix: 1, softness: 0, bendPositive: true, compress: false, stretch: false, curve: ikCurve },
    { time: .5, mix: .25, softness: 8, bendPositive: false, compress: true, stretch: false, curve: "stepped" },
    { time: 1, mix: 0, softness: 2, bendPositive: true, compress: false, stretch: true },
    { time: 1.5, mix: 1, softness: 0, bendPositive: false, compress: false, stretch: false },
  ]);
  assert.deepEqual(constraints.path.follow.position, [
    { time: 0, value: 0, curve: positionCurve }, { time: .5, value: 25 },
  ]);
  assert.deepEqual(constraints.path.follow.spacing, [
    { time: 0, value: 8, curve: "stepped" }, { time: .75, value: 16 },
  ]);
  assert.deepEqual(constraints.path.follow.mix, [
    { time: 0, mixRotate: 0, mixX: .75, mixY: .125, curve: mixCurve },
    { time: .5, mixRotate: .875, mixX: .125, mixY: 1 },
  ]);
  assert.throws(() => decodeSpineBinary(constraintSkeleton({ pathType: 3 }), readSpineBinaryAnimations),
    /unsupported path timeline type 3 for follow/);
  assert.throws(() => decodeSpineBinary(constraintSkeleton({ ikControlCount: 1 }), readSpineBinaryAnimations),
    /Bézier control count does not match the timeline/);
});

const fixtureDir = process.env.ATOLYE_SPINE_42_FIXTURE_DIR;
async function pinned(directory, path, digest) {
  const buffer = await readFile(join(directory, path));
  assert.equal(createHash("sha256").update(buffer).digest("hex"), digest, path);
  return buffer;
}

async function officialRuntime(directory) {
  const runtime = await pinned(directory, "package/dist/iife/spine-core.js",
    "fc0fc8b45b326d09cee311c15fff59d20dee17a87bc93e738496272a3d06bd66");
  const sandbox = { console };
  runInNewContext(runtime.toString("utf8"), sandbox);
  return sandbox.spine;
}

test("Spine binary IK and all path timeline types match the official parser and poses", { skip: !fixtureDir }, async () => {
  const spine = await officialRuntime(fixtureDir);
  const binary = constraintSkeleton();
  const codec = new spine.SkeletonBinary(new spine.AtlasAttachmentLoader(new spine.TextureAtlas(atlas)));
  const skeleton = codec.readSkeletonData(Uint8Array.from(binary));
  const [clip] = skeleton.animations;
  const model = decodeSpineBinary(binary, readSpineBinaryAnimations);
  const { ik, path } = model.animations.constraints;
  const samples = [
    [spine.IkConstraintTimeline, ik.reach, ["time", "mix", "softness", "bendPositive", "compress", "stretch"]],
    [spine.PathConstraintPositionTimeline, path.follow.position, ["time", "value"]],
    [spine.PathConstraintSpacingTimeline, path.follow.spacing, ["time", "value"]],
    [spine.PathConstraintMixTimeline, path.follow.mix, ["time", "mixRotate", "mixX", "mixY"]],
  ];
  for (const [type, frames, fields] of samples) {
    const native = clip.timelines.find(timeline => timeline.constructor === type);
    const keys = frames.flatMap(frame => fields.map(field => field === "bendPositive" ? frame[field] ? 1 : -1 : Number(frame[field])));
    assert.deepEqual(keys, Array.from(native.frames), type.name);
    for (const [index, frame] of frames.entries()) {
      if (index === frames.length - 1) continue;
      if (frame.curve === "stepped") assert.equal(native.curves[index], 1);
      else if (frame.curve) assert(native.curves[index] >= 2);
      else assert.equal(native.curves[index], 0);
    }
  }
  const board = readSpine(model, atlas);
  assert.equal(board.animations.constraints, clip.duration);
  for (const time of [0, .06, .23, .37, .5, .74, .75, .99, 1, 1.23, 1.5]) {
    const pose = new spine.Skeleton(skeleton);
    clip.apply(pose, 0, time, false, null, 1, spine.MixBlend.setup, spine.MixDirection.mixIn);
    pose.updateWorldTransform(spine.Physics.none);
    const expected = Array.from(pose.drawOrder).filter(slot => slot.attachment instanceof spine.RegionAttachment);
    const actual = board.sample({ animationName: "constraints", time });
    assert.equal(actual.length, expected.length);
    for (const [index, slot] of expected.entries()) {
      const points = [];
      slot.attachment.computeWorldVertices(slot, points, 0, 2);
      for (const [x, y] of actual[index].vertices) {
        const error = Math.min(...Array.from({ length: points.length / 2 }, (_, vertex) =>
          Math.hypot(x - points[vertex * 2], y + points[vertex * 2 + 1])));
        assert(error < .001, `${slot.data.name} at ${time}: ${error}`);
      }
    }
  }
});

const authenticFixtureDir = process.env.ATOLYE_SPINE_CONSTRAINT_FIXTURE_DIR;
const authenticScenes = [
  {
    asset: "stretchyman", poses: [["sneak", .23]],
    json: "58d87bbcfbd6122ea24084eade48d7285b44f04f28789efc3f7802bb095a815a",
    skel: "01c411476f94a843627ac80a56c77ad95dc664554d512462f705a6dc22b4b0a1",
    atlas: "368d9736499f4f04ac9c4a1cb879dae5f7661704a64536fc45ef710600ae6586",
  },
  {
    asset: "raptor", poses: [["gun-holster", .58], ["jump", .58], ["roar", .23]],
    json: "b4dfddb8f288da8be49b7b95956355293e7339b93e8f909283cb102181f8a8a0",
    skel: "db8e756bc1814a2ace08eb6bc78bc0a6660f2267970b0549444f6138c3e6dc65",
    atlas: "29d34ec75707024ce1d8e102862603ae527b58d8e5a6fd647f46458a7ab2cc6b",
  },
];

test("Spine 4.2.22 Stretchyman and Raptor reproduce authentic animated IK in JSON and binary", { skip: !authenticFixtureDir }, async () => {
  const spine = await officialRuntime(authenticFixtureDir);
  for (const { asset, poses, ...digests } of authenticScenes) {
    const atlas = (await pinned(authenticFixtureDir, `${asset}-pma.atlas`, digests.atlas)).toString("utf8");
    const loader = new spine.AtlasAttachmentLoader(new spine.TextureAtlas(atlas));
    for (const format of ["json", "skel"]) {
      const input = await pinned(authenticFixtureDir, `${asset}-pro.${format}`, digests[format]);
      const binary = format === "skel";
      const native = binary ? new spine.SkeletonBinary(loader).readSkeletonData(Uint8Array.from(input)) :
        new spine.SkeletonJson(loader).readSkeletonData(input.toString("utf8"));
      const board = readSpine(binary ? decodeSpineBinary(input, readSpineBinaryAnimations) : input.toString("utf8"), atlas);
      for (const [name, time] of poses) {
        const animation = native.findAnimation(name);
        assert(animation.timelines.some(timeline => timeline instanceof spine.IkConstraintTimeline), `${asset} ${name} has keyed IK`);
        const expected = officialSpineDraws(spine, officialMixPose(spine, native, { animation, time }));
        const actual = board.sample({ animationName: name, time });
        const sample = `${asset} ${format} ${name} ${time}`;
        assert.equal(actual.length, expected.length, sample);
        for (const [index, draw] of actual.entries()) {
          const reference = expected[index];
          assert.equal(draw.page, reference.page, sample);
          assert.equal(draw.vertices.length, reference.vertices.length, sample);
          for (const [x, y, u, v] of draw.vertices) {
            const match = reference.vertices.some(([px, py, tu, tv]) =>
              Math.hypot(x - px, y - py) < .001 && Math.hypot(u - tu, v - tv) < .002);
            assert(match, `${sample} ${reference.slot} (${x}, ${y})`);
          }
        }
      }
    }
  }
});

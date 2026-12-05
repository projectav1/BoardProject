import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { SpineBinaryReader, decodeSpineBinary } from "../widgets/studio/fairy-spine-binary.mjs";
import { readSpineBinaryAnimations } from "../widgets/studio/fairy-spine-binary-animation.mjs";
import { readSpine } from "../widgets/studio/fairy-spine.mjs";

function floats(...values) {
  const bytes = Buffer.alloc(values.length * 4);
  values.forEach((value, index) => bytes.writeFloatBE(value, index * 4));
  return [...bytes];
}

const context = {
  bones: [{ name: "root" }], slots: [{ name: "front" }, { name: "back" }],
  skins: [{ name: "default", attachments: { front: { badge: { type: "mesh" } } } }],
  events: { sound: { string: "fallback", audio: "clip.wav" } }, eventNames: ["sound"],
};
const animationName = [1, 5, ...Buffer.from("pose")];

test("Spine 4.2 binary decodes channel controls, sparse deform, draw offsets, and audio event overrides", () => {
  const translateCurve = [0.125, 1, 0.375, 7, 0.1875, 3, 0.3125, -7];
  const deformCurve = [0.125, 0, 0.375, 1];
  const reader = new SpineBinaryReader(Uint8Array.from([
    ...animationName, 5,
    1, 0, 1, 0, 2, ...floats(0), 1, ...floats(.5), 0,
    1, 0, 1, 1, 2, 2, ...floats(0, 0, 0, .5, 8, -8), 2, ...floats(...translateCurve),
    0, 0, 0, 0,
    1, 0, 1, 0, 1, 1, 0, 2, 1, ...floats(0), 1, 1, ...floats(7, .5), 2, ...floats(...deformCurve), 1, 2, ...floats(4),
    1, ...floats(.25), 1, 1, 255, 255, 255, 255, 15,
    1, ...floats(.375), 0, 5, ...floats(.25), 0, ...floats(.5, -.25),
  ]));
  reader.strings = ["badge"];
  const { pose } = readSpineBinaryAnimations(reader, context);
  assert.equal(reader.remaining, 0);
  assert.deepEqual(pose.slots.front.attachment, [{ time: 0, name: "badge" }, { time: .5, name: null }]);
  assert.deepEqual(pose.bones.root.translate, [
    { time: 0, x: 0, y: 0, curve: translateCurve }, { time: .5, x: 8, y: -8 },
  ]);
  assert.deepEqual(pose.attachments.default.front.badge.deform, [
    { time: 0, offset: 1, vertices: [7], curve: deformCurve }, { time: .5, offset: 2, vertices: [4] },
  ]);
  assert.deepEqual(pose.drawOrder, [{ time: .25, offsets: [{ slot: "back", offset: -1 }] }]);
  assert.deepEqual(pose.events, [{ time: .375, name: "sound", int: -3, float: .25, string: "fallback", volume: .5, balance: -.25 }]);
});

test("Spine 4.2 binary names unsupported timeline types and rejects truncated records", () => {
  const unsupportedBone = new SpineBinaryReader(Uint8Array.from([...animationName, 1, 0, 1, 0, 1, 3, 1]));
  assert.throws(() => readSpineBinaryAnimations(unsupportedBone, context), /pose:.*byte \d+: unsupported bone timeline type 3 for root/);
  const truncatedEvent = new SpineBinaryReader(Uint8Array.from([...animationName, 1, 0, 0, 0, 0, 0, 0, 0, 0, 1]));
  assert.throws(() => readSpineBinaryAnimations(truncatedEvent, context), /pose: Invalid Spine record count/);
});

test("Spine 4.2 binary preserves all two-color and transform mix Bézier channels", () => {
  const controls = count => Array.from({ length: count }, (_, channel) => [0.125, channel + 1, 0.375, channel + 2]).flat();
  const colors = controls(7);
  const mixes = controls(6);
  const start = [0, .125, .25, .375, .5, .625];
  const end = [1, .875, .75, .625, .5, .375];
  const reader = new SpineBinaryReader(Uint8Array.from([
    ...animationName, 2,
    1, 0, 1, 3, 2, 7,
    ...floats(0), 1, 2, 3, 4, 5, 6, 7,
    ...floats(.5), 8, 9, 10, 11, 12, 13, 14, 2, ...floats(...colors),
    0, 0, 1, 0, 2, 6,
    ...floats(0, ...start, .5, ...end), 2, ...floats(...mixes),
    0, 0, 0, 0, 0,
  ]));
  const { pose } = readSpineBinaryAnimations(reader, { ...context, transform: [{ name: "aim" }] });
  assert.equal(reader.remaining, 0);
  assert.deepEqual(pose.slots.front.rgba2, [
    { time: 0, light: "01020304", dark: "050607", curve: colors }, { time: .5, light: "08090a0b", dark: "0c0d0e" },
  ]);
  assert.deepEqual(pose.transform.aim, [
    { time: 0, mixRotate: 0, mixX: .125, mixY: .25, mixScaleX: .375, mixScaleY: .5, mixShearY: .625, curve: mixes },
    { time: .5, mixRotate: 1, mixX: .875, mixY: .75, mixScaleX: .625, mixScaleY: .5, mixShearY: .375 },
  ]);
});

const fixtureDir = process.env.ATOLYE_SPINE_42_FIXTURE_DIR;
const hashes = {
  "alien-ess.skel": "65714583196164d1721ce1eaed932b6011c7a93db88ede9b01a3c1d79174e410",
  "alien-pro.json": "545f25116a16a65cd20d3fd3bafceb469bda6c08273c507c7c3cb8b9e330ac00",
  "alien-pro.skel": "df50138c7fee5580f142672f6c4fa4c9f60e19ac728517ce7571e81c86c2f240",
  "alien-pro.skel": "df50138c7fee5580f142672f6c4fa4c9f60e19ac728517ce7571e81c86c2f240",
  "alien.atlas": "96bf02edf1006e6501d98b8ea992b6fc1fe945a1e07e26a79e5493b7f6408673",
  "spineboy-ess.skel": "39d05198a353e9525637b9c8a808a807a24f5d86d586c828d4673103d8bae4a2",
  "spineboy.atlas": "fc90c2a604c14bb3ae1a81f9c950660863a41654cb29c869423a86e127fa75ae",
  "package/dist/iife/spine-core.js": "fc0fc8b45b326d09cee311c15fff59d20dee17a87bc93e738496272a3d06bd66",
};
async function pinned(name) {
  const bytes = await readFile(join(fixtureDir, name));
  assert.equal(createHash("sha256").update(bytes).digest("hex"), hashes[name], name);
  return bytes;
}

test("Alien PRO 4.2.22 consumes the full binary and matches the official two-color and transform mix keys", { skip: !fixtureDir }, async () => {
  const sandbox = { console };
  const [runtime, bytes, atlasBytes] = await Promise.all([
    pinned("package/dist/iife/spine-core.js"), pinned("alien-pro.skel"), pinned("alien.atlas"),
  ]);
  runInNewContext(runtime.toString("utf8"), sandbox);
  const { spine } = sandbox;
  const loader = new spine.AtlasAttachmentLoader(new spine.TextureAtlas(atlasBytes.toString("utf8")));
  const official = new spine.SkeletonBinary(loader).readSkeletonData(Uint8Array.from(bytes));
  const { animations } = decodeSpineBinary(bytes, readSpineBinaryAnimations);
  assert.deepEqual(Object.keys(animations), Array.from(official.animations, ({ name }) => name));
  const hex = values => values.map(value => Math.round(value * 255).toString(16).padStart(2, "0")).join("");
  const mixed = ["mixRotate", "mixX", "mixY", "mixScaleX", "mixScaleY", "mixShearY"];
  let colorKeys = 0, mixKeys = 0;
  for (const clip of official.animations) {
    const decoded = animations[clip.name];
    const colorTracks = [], mixTracks = [];
    for (const timeline of clip.timelines) {
      const twoColor = timeline instanceof spine.RGBA2Timeline;
      if (!twoColor && !(timeline instanceof spine.TransformConstraintTimeline)) continue;
      const name = twoColor ? official.slots[timeline.slotIndex].name : official.transformConstraints[timeline.constraintIndex].name;
      const keys = twoColor ? decoded.slots[name].rgba2 : decoded.transform[name];
      const width = twoColor ? 8 : 7;
      assert.equal(keys.length * width, timeline.frames.length, name);
      for (const [index, key] of keys.entries()) {
        const [time, ...values] = Array.from(timeline.frames.slice(index * width, (index + 1) * width));
        const expected = twoColor ? { time, light: hex(values.slice(0, 4)), dark: hex(values.slice(4)) } :
          { time, ...Object.fromEntries(mixed.map((field, channel) => [field, values[channel]])) };
        if (index < keys.length - 1 && timeline.curves[index] === 1) expected.curve = "stepped";
        assert.deepEqual(key, expected, `${clip.name} ${name} key ${index}`);
      }
      if (twoColor) {
        colorKeys += keys.length;
        colorTracks.push(name);
      } else {
        mixKeys += keys.length;
        mixTracks.push(name);
      }
    }
    assert.deepEqual(Object.keys(decoded.slots).filter(name => decoded.slots[name].rgba2), colorTracks);
    assert.deepEqual(Object.keys(decoded.transform ?? {}), mixTracks);
  }
  assert.equal(colorKeys, 5);
  assert.equal(mixKeys, 9);
});

function officialPose(spine, skeleton, animation, time) {
  const pose = new spine.Skeleton(skeleton);
  animation.apply(pose, 0, time, false, null, 1, spine.MixBlend.setup, spine.MixDirection.mixIn);
  pose.updateWorldTransform(spine.Physics.none);
  return Array.from(pose.drawOrder).flatMap(slot => {
    const attachment = slot.getAttachment();
    const mesh = attachment instanceof spine.MeshAttachment;
    if (!mesh && !(attachment instanceof spine.RegionAttachment)) return [];
    const alpha = slot.color.a * attachment.color.a;
    if (alpha <= 0) return [];
    const world = [];
    const { width, height } = attachment.region.page;
    if (mesh) attachment.computeWorldVertices(slot, 0, attachment.worldVerticesLength, world, 0, 2);
    else attachment.computeWorldVertices(slot, world, 0, 2);
    const color = ["r", "g", "b"].map(channel => slot.color[channel] * attachment.color[channel]);
    const dark = ["r", "g", "b"].map(channel => slot.darkColor?.[channel] ?? 0);
    return [{ name: slot.data.name, alpha, color, dark, vertices: Array.from({ length: world.length / 2 }, (_, index) => [world[index * 2], -world[index * 2 + 1],
      attachment.uvs[index * 2] * width, attachment.uvs[index * 2 + 1] * height]) }];
  });
}

test("every Alien and Spineboy 4.2.22 essential binary clip matches the pinned official runtime", { skip: !fixtureDir }, async t => {
  const sandbox = { console };
  runInNewContext((await pinned("package/dist/iife/spine-core.js")).toString("utf8"), sandbox);
  const spine = sandbox.spine;
  for (const asset of ["alien", "spineboy"]) {
    const [bytes, atlasBytes] = await Promise.all([pinned(asset + "-ess.skel"), pinned(asset + ".atlas")]);
    const atlas = atlasBytes.toString("utf8");
    const json = decodeSpineBinary(bytes, readSpineBinaryAnimations);
    const model = readSpine(json, atlas);
    const loader = new spine.AtlasAttachmentLoader(new spine.TextureAtlas(atlas));
    const official = new spine.SkeletonBinary(loader).readSkeletonData(Uint8Array.from(bytes));
    assert.deepEqual(Object.keys(model.animations), Array.from(official.animations, ({ name }) => name));
    let maxPositionError = 0, maxUVError = 0, maxAlphaError = 0, vertices = 0, poses = 0, events = 0;
    for (const clip of official.animations) {
      assert.equal(model.animations[clip.name], clip.duration, `${asset} ${clip.name} duration`);
      const expectedEvents = clip.timelines.find(timeline => timeline instanceof spine.EventTimeline)?.events ?? [];
      assert.deepEqual((json.animations[clip.name].events ?? []).map(event => [event.name, event.time, event.int, event.float, event.string]),
        Array.from(expectedEvents, event => [event.data.name, event.time, event.intValue, event.floatValue, event.stringValue]));
      events += expectedEvents.length;
      for (const time of new Set([0, .11, .29, .51, .77, .93, 1].map(fraction => fraction * clip.duration))) {
        const expected = officialPose(spine, official, clip, time);
        const actual = model.sample({ animationName: clip.name, time });
        const sample = `${asset} ${clip.name} at ${time}`;
        assert.equal(actual.length, expected.length, sample);
        poses++;
        for (const [part, { alpha, vertices: actualVertices }] of actual.entries()) {
          maxAlphaError = Math.max(maxAlphaError, Math.abs(alpha - expected[part].alpha));
          assert.equal(actualVertices.length, expected[part].vertices.length, sample);
          for (const [x, y, u, v] of actualVertices) {
            const reference = expected[part].vertices.find(([, , ru, rv]) => Math.hypot(u - ru, v - rv) < .002);
            assert.ok(reference, `${sample} atlas coordinates (${u},${v}) at attachment ${part}`);
            const distance = Math.hypot(x - reference[0], y - reference[1]);
            assert.ok(distance < .001, `${sample} logical position drift ${distance}`);
            maxPositionError = Math.max(maxPositionError, distance);
            maxUVError = Math.max(maxUVError, Math.hypot(u - reference[2], v - reference[3]));
            vertices++;
          }
        }
      }
    }
    assert.ok(maxAlphaError < .00001, `${asset} alpha drift ${maxAlphaError}`);
    t.diagnostic(JSON.stringify({ asset, clips: official.animations.length, poses, vertices, events, maxPositionError, maxUVError, maxAlphaError }));
  }
});

test("Spine 4.2 recalculates a constrained child in its later constrained parent's space and keeps dark tint straight", () => {
  const noRotationOrScale = { mixRotate: 0, mixScaleX: 0, mixShearY: 0 };
  const model = readSpine({
    skeleton: { spine: "4.2.22" },
    bones: [{ name: "root" }, { name: "driver", parent: "root", x: 50 }, { name: "anchor", parent: "root", x: 70 },
      { name: "pivot", parent: "root", x: 10 }, { name: "leaf", parent: "pivot", x: 5 }, { name: "badge", parent: "root", x: 2 }],
    slots: [{ name: "mark", bone: "leaf", attachment: "tile", dark: "ff0000", color: "ffffff80" },
      { name: "badge", bone: "badge", attachment: "tile" }],
    skins: [{ name: "default", attachments: { mark: { tile: { color: "00ffffff" } }, badge: { tile: {} } } }],
    transform: [
      { name: "move-pivot", order: 1, bones: ["pivot"], target: "anchor", ...noRotationOrScale },
      { name: "move-leaf", order: 0, bones: ["leaf"], target: "driver", ...noRotationOrScale },
      { name: "move-badge", order: 2, relative: true, bones: ["badge"], target: "driver", ...noRotationOrScale },
    ],
    animations: {
      tint: { slots: { mark: { rgba2: [
        { time: 1, light: "ff0000ff", dark: "0000ff" }, { time: 2, light: "00ffffff", dark: "ff0000" },
      ] } } },
      shade: { slots: { mark: { rgb2: [{ light: "ffffff", dark: "00ff00" }] } } },
    },
  }, "tiles.png\nsize:16,16\ntile\n  bounds:0,0,2,2");
  const [setup, badge] = model.sample({ animationName: "tint" });
  assert.equal(setup.vertices[0][0], 109);
  assert.equal(badge.vertices[0][0], 51);
  assert.deepEqual(setup.dark, [1, 0, 0]);
  const mix = model.sample({ animationName: "tint", time: 1.5 })[0];
  assert.deepEqual(mix.color, [0, .5, .5]);
  assert.deepEqual(mix.dark, [.5, 0, .5]);
  const shade = model.sample({ animationName: "shade" })[0];
  assert.equal(shade.alpha, 128 / 255);
  assert.deepEqual(shade.dark, [0, 1, 0]);
});

test("Alien PRO JSON and binary match native transforms, draw order, and two-color tint", { skip: !fixtureDir }, async t => {
  const sandbox = { console };
  const [runtime, atlasBytes] = await Promise.all([pinned("package/dist/iife/spine-core.js"), pinned("alien.atlas")]);
  runInNewContext(runtime.toString("utf8"), sandbox);
  const spine = sandbox.spine;
  const atlas = atlasBytes.toString("utf8");
  for (const format of ["json", "skel"]) {
    const bytes = await pinned(`alien-pro.${format}`);
    const input = format === "json" ? bytes.toString("utf8") : decodeSpineBinary(bytes, readSpineBinaryAnimations);
    const model = readSpine(input, atlas);
    const loader = new spine.AtlasAttachmentLoader(new spine.TextureAtlas(atlas));
    const official = format === "json" ? new spine.SkeletonJson(loader).readSkeletonData(input) :
      new spine.SkeletonBinary(loader).readSkeletonData(Uint8Array.from(bytes));
    let poses = 0, vertices = 0, tintedDraws = 0, maxPositionError = 0, maxUVError = 0, maxColorError = 0;
    for (const clip of official.animations) {
      const times = new Set([0, .03, .06, .11, .18, .3, .46, .53, .63, .71, .85, .9, 1].map(fraction => fraction * clip.duration));
      for (const track of clip.timelines) {
        if (!(track instanceof spine.TransformConstraintTimeline || track instanceof spine.RGBA2Timeline ||
          track instanceof spine.AttachmentTimeline || track instanceof spine.DrawOrderTimeline)) continue;
        for (let index = 0; index < track.frames.length; index += track.getFrameEntries()) times.add(track.frames[index]);
      }
      for (const time of times) {
        const expected = officialPose(spine, official, clip, time);
        const actual = model.sample({ animationName: clip.name, time });
        const sample = `${format} ${clip.name} at ${time}`;
        assert.equal(actual.length, expected.length, sample);
        poses++;
        for (const [index, draw] of actual.entries()) {
          const reference = expected[index];
          const color = draw.color ?? [1, 1, 1];
          const dark = draw.dark ?? [0, 0, 0];
          maxColorError = Math.max(maxColorError, Math.abs(draw.alpha - reference.alpha), ...color.map((light, i) =>
            Math.max(Math.abs(light - reference.color[i]), Math.abs(dark[i] - reference.dark[i]))));
          tintedDraws += Number(dark.some(channel => channel !== 0));
          assert.equal(draw.vertices.length, reference.vertices.length, `${sample} ${reference.name} draw order`);
          for (const [x, y, u, v] of draw.vertices) {
            const match = reference.vertices.find(([, , ru, rv]) => Math.hypot(u - ru, v - rv) < .002);
            assert.ok(match, `${sample} ${reference.name} atlas coordinates (${u},${v})`);
            const error = Math.hypot(x - match[0], y - match[1]);
            assert.ok(error < .001, `${sample} ${reference.name} logical position drift ${error}`);
            maxPositionError = Math.max(maxPositionError, error);
            maxUVError = Math.max(maxUVError, Math.hypot(u - match[2], v - match[3]));
            vertices++;
          }
        }
      }
    }
    assert.ok(tintedDraws > 0);
    assert.ok(maxColorError < .00001, `${format} color or alpha drift ${maxColorError}`);
    t.diagnostic(JSON.stringify({ format, clips: official.animations.length, poses, vertices, tintedDraws, maxPositionError, maxUVError, maxColorError }));
  }
});

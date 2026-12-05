import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { readSpine } from "../widgets/studio/fairy-spine.mjs";

const skeleton = { spine: "3.8.55", x: -2, y: -5, width: 40, height: 50 };
const cyan = [0, 1, 1];
const atlas = `page.png
size: 100,100
body
  rotate: true
  xy: 10,20
  size: 4,6
  orig: 8,8
  offset: 2,1

alternate.png
  size: 60,30
shirt
bounds: 12,14,8,8
`;

test("Spine regions keep atlas rotation, whitespace stripping, tint and authored attachment order", () => {
  const model = readSpine({
    skeleton,
    bones: [{ name: "root", x: 10, y: 20 }],
    slots: [
      { name: "main", bone: "root", attachment: "body", color: "00ffff80" },
      { name: "front", bone: "root", attachment: "shirt" },
    ],
    skins: [{ name: "default", attachments: { main: { body: {} }, front: { shirt: {} } } }],
    animations: { move: {
      bones: { root: { translate: [{ curve: "stepped" }, { time: 1, x: 4, y: 6 }] } },
      slots: { front: { attachment: [{ time: 2 }] } },
      drawOrder: [{ time: 1, offsets: [{ slot: "main", offset: 1 }] }],
      events: [{ time: 3, name: "finish" }],
    } },
  }, atlas);
  assert.deepEqual(model.animations, { move: 3 });
  assert.deepEqual(model.skins, ["default"]);
  assert.deepEqual(model.pages, ["page.png", "alternate.png"]);
  assert.deepEqual(model.bounds, { x: -2, y: -45, width: 40, height: 50 });
  const [region, second] = model.sample({ animationName: "move", time: 0.5 });
  assert.equal(region.page, "page.png");
  assert.deepEqual(region.color, cyan);
  assert.equal(region.alpha, 128 / 255);
  assert.deepEqual(region.vertices, [[8, -23, 10, 24], [12, -23, 10, 20], [12, -17, 16, 20], [8, -17, 16, 24]]);
  assert.equal(second.page, "alternate.png");
  const atKey = model.sample({ animationName: "move", time: 1 });
  assert.deepEqual(atKey.map(({ page }) => page), ["alternate.png", "page.png"]);
  assert.deepEqual(atKey[1].vertices[0], [12, -29, 10, 24]);
  assert.equal(model.sample({ animationName: "move", time: 2.5 }).length, 1);
  assert.deepEqual(model.sample({ time: 2.5 })[0].vertices, region.vertices);
});

test("Spine linked skins inherit weighted geometry, sparse deformation and default slots", () => {
  const mesh = {
    type: "mesh", uvs: [0, 0, 1, 0, 1, 1], triangles: [0, 1, 2],
    vertices: [2, 0, 0, 0, .5, 1, 0, 0, .5, 1, 0, 2, 0, 1, 1, 0, 0, 3, 1],
  };
  const model = readSpine({
    skeleton,
    bones: [{ name: "root" }, { name: "other", parent: "root", x: 10 }],
    slots: [{ name: "main", bone: "root", attachment: "body" }, { name: "front", bone: "root", attachment: "shirt" }],
    skins: [
      { name: "default", attachments: { main: { body: mesh }, front: { shirt: {} } } },
      { name: "swap", attachments: { main: { body: { type: "linkedmesh", parent: "body", path: "shirt" } } } },
      { name: "locked", attachments: { main: { body: { type: "linkedmesh", parent: "body", path: "shirt", deform: false } } } },
    ],
    animations: { bend: { deform: { default: { main: { body: [{}, { time: 1, vertices: [4, 8] }] } } } } },
  }, atlas);
  const swapped = model.sample({ animationName: "bend", skinName: "swap", time: 0.5 });
  assert.deepEqual(swapped[0].vertices[0], [6, -2, 12, 14]);
  assert.deepEqual(swapped[0].triangles, [0, 1, 2]);
  assert.deepEqual(swapped[1].vertices[0].map(Math.round), [-4, -4, 12, 14]);
  assert.deepEqual(model.sample({ animationName: "bend", skinName: "locked", time: 0.5 })[0].vertices[0], [5, -0, 12, 14]);
});

test("Spine rejects unsupported versions and constraints explicitly", () => {
  assert.throws(() => readSpine({ skeleton: { spine: "4.1.17" }, bones: [] }, atlas), /Only Spine 3\.8 and 4\.2/);
  assert.throws(() => readSpine({ skeleton, bones: [], ik: [{ name: "constraint" }] }, atlas), /constraints are unsupported/);
});

test("Spine 4.2 uses separate absolute control points for each bone channel", () => {
  const model = readSpine({
    skeleton: { ...skeleton, spine: "4.2.22" },
    bones: [{ name: "root" }],
    slots: [{ name: "main", bone: "root", attachment: "body", blend: "additive" }],
    skins: [{ name: "default", attachments: { main: { body: {} } } }],
    animations: { move: { bones: { root: {
      translate: [{ time: 1, x: 2, y: 10, curve: [1.2, 2, 1.8, 4, 1.2, 12, 1.8, 16] }, { time: 2, x: 4, y: 18 }],
    } } } },
  }, atlas);
  const [draw] = model.sample({ animationName: "move", time: 1.5 });
  assert.deepEqual(draw.vertices[0].map(Math.round), [1, -17, 10, 24]);
  assert.equal(draw.blend, "additive");
});

// Evaluate the public examples in an explicitly prepared fixture directory without bundling the sample artwork or runtime.
const fixtures = process.env.ATOLYE_SPINE_FIXTURE_DIR;
const hashes = {
  "alien-ess.json": "a4bbadba3be982306c02b75be24d303a8a9c58a6a6e8d15b9f099f34818f060a",
  "alien.atlas": "430cc06745f752f3fa8c3759f556d5ed83a39099179d78ff4782c1c82f966236",
  "goblins-pro.json": "e9520be53e1dfb4c58775ca4131cf93c42d415f9da3b41e5b9ab2ce5f877b073",
  "goblins.atlas": "38f8ded833beecf219a2956b00054f39d2efa8aeba915e0d2f77c6dadfc955e5",
  "spine-core.js": "f1e0a31b9906e4d4daf2733857d21381ddbbe75adec7f4d83e1cc9b2b070dfc1",
};
async function official(name) {
  const data = await readFile(join(fixtures, name));
  if (hashes[name]) assert.equal(createHash("sha256").update(data).digest("hex"), hashes[name], name);
  return data.toString("utf8");
}

test("pinned Esoteric examples animate region and weighted linked mesh geometry", { skip: !fixtures }, async () => {
  const alien = readSpine(await official("alien-ess.json"), await official("alien.atlas"));
  assert.deepEqual(alien.animations, { death: 2.4, hit: 0.3333, jump: 0.6667, run: 0.4 });
  const first = alien.sample({ animationName: "run", time: 0 });
  const stride = alien.sample({ animationName: "run", time: .25 });
  assert.equal(first.length, 16);
  assert.equal(stride.length, 16);
  assert.notDeepEqual(first.map(draw => draw.vertices), stride.map(draw => draw.vertices));

  const goblins = readSpine(await official("goblins-pro.json"), await official("goblins.atlas"));
  assert.deepEqual(goblins.animations, { walk: 1 });
  assert.deepEqual(goblins.skins, ["default", "goblin", "goblingirl"]);
  const options = { animationName: "walk", skinName: "goblingirl" };
  const idle = goblins.sample({ ...options, time: 0 });
  const step = goblins.sample({ ...options, time: .25 });
  assert.equal(idle.length, 22);
  assert(step.some(draw => draw.vertices.length > 4));
  assert.notDeepEqual(idle.map(draw => draw.vertices), step.map(draw => draw.vertices));
});

test("pinned Esoteric evaluation runtime independently checks every vertex in animated poses", { skip: !fixtures }, async (t) => {
  const environment = { console };
  runInNewContext(await official("spine-core.js"), environment);
  const spine = environment.spine;
  const examples = [
    ["alien-ess.json", "alien.atlas", [1024, 1024], "default", "run", [0, .03, .07, .13, .19, .23, .25, .35]],
    ["alien-ess.json", "alien.atlas", [1024, 1024], "default", "death", [.149, .37, .71, 1.29, 1.77, 2.31]],
    ["goblins-pro.json", "goblins.atlas", [1024, 128], "goblingirl", "walk", [0, .25, .5, .75, 1]],
  ];
  for (const [skeletonName, atlasName, dimensions, skinName, animationName, times] of examples) {
    const source = await official(skeletonName);
    const atlas = await official(atlasName);
    const texture = new spine.FakeTexture({ width: dimensions[0], height: dimensions[1] });
    const officialAtlas = new spine.TextureAtlas(atlas, () => texture);
    const officialSkeleton = new spine.SkeletonJson(new spine.AtlasAttachmentLoader(officialAtlas)).readSkeletonData(source);
    const animation = officialSkeleton.findAnimation(animationName);
    const actual = readSpine(source, atlas);
    assert.ok(Math.abs(actual.animations[animationName] - animation.duration) < .000001);
    let maxXYError = 0, maxUVError = 0, maxAlphaError = 0, vertices = 0;
    for (const time of times) {
      const pose = new spine.Skeleton(officialSkeleton);
      pose.setSkinByName(skinName);
      pose.setSlotsToSetupPose();
      animation.apply(pose, 0, time, false, null, 1, spine.MixBlend.setup, spine.MixDirection.mixIn);
      pose.updateWorldTransform();
      const expected = [];
      for (const slot of pose.drawOrder) {
        const attachment = slot.getAttachment();
        const alpha = slot.color.a * (attachment?.color?.a ?? 1);
        if (alpha <= 0 || !(attachment instanceof spine.RegionAttachment || attachment instanceof spine.MeshAttachment)) continue;
        const world = [];
        if (attachment instanceof spine.MeshAttachment) {
          attachment.computeWorldVertices(slot, 0, attachment.worldVerticesLength, world, 0, 2);
        } else attachment.computeWorldVertices(slot.bone, world, 0, 2);
        expected.push({ alpha, vertices: Array.from({ length: world.length / 2 }, (_, index) => [
          world[index * 2], -world[index * 2 + 1], attachment.uvs[index * 2] * dimensions[0],
          attachment.uvs[index * 2 + 1] * dimensions[1],
        ]) });
      }
      const sampled = actual.sample({ animationName, skinName, time });
      assert.equal(sampled.length, expected.length, skeletonName + " " + time);
      for (const [index, draw] of sampled.entries()) {
        const reference = expected[index];
        assert.equal(draw.vertices.length, reference.vertices.length);
        maxAlphaError = Math.max(maxAlphaError, Math.abs(draw.alpha - reference.alpha));
        for (const [x, y, u, v] of draw.vertices) {
          const [nearest] = reference.vertices
            .filter(([, , uvX, uvY]) => Math.hypot(uvX - u, uvY - v) < .002)
            .sort(([ax, ay], [bx, by]) => Math.hypot(ax - x, ay - y) - Math.hypot(bx - x, by - y));
          assert.ok(nearest, `${skeletonName} ${time} ${index} UV (${u},${v}) expected ${JSON.stringify(reference.vertices)}`);
          const xyError = Math.hypot(nearest[0] - x, nearest[1] - y);
          maxXYError = Math.max(maxXYError, xyError);
          maxUVError = Math.max(maxUVError, Math.hypot(nearest[2] - u, nearest[3] - v));
          vertices++;
          assert.ok(xyError < .005,
            `${skeletonName} ${time} ${index} XY (${x},${y}) expected (${nearest[0]},${nearest[1]})`);
        }
      }
    }
    assert.ok(maxAlphaError < .00001, skeletonName + " " + animationName + " alpha");
    t.diagnostic(JSON.stringify({ skeletonName, animationName, frames: times.length, vertices, maxXYError, maxUVError, maxAlphaError }));
  }
});

const fixtures42 = process.env.ATOLYE_SPINE_42_FIXTURE_DIR;
const hashes42 = {
  "alien-ess.json": "8a85e4e7697920636f53587eb611fde93df7f44337d5f553b25733aeda618b4d",
  "alien.atlas": "96bf02edf1006e6501d98b8ea992b6fc1fe945a1e07e26a79e5493b7f6408673",
  "spineboy-ess.json": "e2710415faa748ae8a183283453aa40164a8f92301440a27d2670d9f0236ef0e",
  "spineboy.atlas": "fc90c2a604c14bb3ae1a81f9c950660863a41654cb29c869423a86e127fa75ae",
  "goblins-pro.json": "64321cf1cc5864d9c23bb92bc355b9f7f80f61710de413a2bf65e94c734a3472",
  "goblins.atlas": "61223fbbf73a0b4118d8aa65db4a9b76b6989cc2f25a174a98a8c47ffa815191",
  "package/dist/iife/spine-core.js": "fc0fc8b45b326d09cee311c15fff59d20dee17a87bc93e738496272a3d06bd66",
};
async function official42(name) {
  const data = await readFile(join(fixtures42, name));
  assert.equal(createHash("sha256").update(data).digest("hex"), hashes42[name], name);
  return data.toString("utf8");
}

test("official Spine 4.2.22 JSON animations match the pinned 4.2 evaluation runtime", { skip: !fixtures42 }, async (t) => {
  const environment = { console };
  runInNewContext(await official42("package/dist/iife/spine-core.js"), environment);
  const spine = environment.spine;
  for (const [sample, animation, times, skin = "default", edition = "ess"] of [
    ["alien", "run", [.03, .11, .19, .27, .35]],
    ["alien", "death", [.149, .37, .71, 1.29, 1.77, 2.31]],
    ["spineboy", "idle", [.09, .25, .39, .8, 1.1, 1.6]],
    ["spineboy", "run", [.03, .11, .21, .3, .45, .51]],
    ["goblins", "walk", [0, .125, .25, .5, .75, .9], "goblingirl", "pro"],
  ]) {
    const json = await official42(sample + "-" + edition + ".json"), atlas = await official42(sample + ".atlas");
    const stockAtlas = new spine.TextureAtlas(atlas);
    const stock = new spine.SkeletonJson(new spine.AtlasAttachmentLoader(stockAtlas)).readSkeletonData(json);
    const original = stock.findAnimation(animation);
    const board = readSpine(json, atlas);
    let maxPositionError = 0, maxUVError = 0, maxAlphaError = 0, count = 0;
    for (const time of times) {
      const pose = new spine.Skeleton(stock);
      pose.setSkinByName(skin);
      pose.setSlotsToSetupPose();
      original.apply(pose, 0, time, false, null, 1, spine.MixBlend.setup, spine.MixDirection.mixIn);
      pose.updateWorldTransform(spine.Physics.none);
      const expected = [];
      for (const slot of pose.drawOrder) {
        const attachment = slot.getAttachment();
        const alpha = slot.color.a * (attachment?.color?.a ?? 1);
        if (alpha <= 0 || !(attachment instanceof spine.RegionAttachment || attachment instanceof spine.MeshAttachment)) continue;
        const { width, height } = attachment.region.page;
        const world = [];
        if (attachment instanceof spine.MeshAttachment) {
          attachment.computeWorldVertices(slot, 0, attachment.worldVerticesLength, world, 0, 2);
        } else attachment.computeWorldVertices(slot, world, 0, 2);
        expected.push({ alpha, vertices: Array.from({ length: world.length / 2 }, (_, index) => [
          world[index * 2], -world[index * 2 + 1], attachment.uvs[index * 2] * width, attachment.uvs[index * 2 + 1] * height,
        ]) });
      }
      const drawn = board.sample({ animationName: animation, skinName: skin, time });
      assert.equal(drawn.length, expected.length, `${sample} ${animation} ${time}`);
      for (const [index, draw] of drawn.entries()) {
        maxAlphaError = Math.max(maxAlphaError, Math.abs(draw.alpha - expected[index].alpha));
        for (const [x, y, u, v] of draw.vertices) {
          const reference = expected[index].vertices.find(([, , rx, ry]) => Math.hypot(rx - u, ry - v) < .002);
          assert.ok(reference, `${sample} ${animation} ${time} ${index} UV (${u},${v}) expected ${JSON.stringify(expected[index].vertices)}`);
          const error = Math.hypot(reference[0] - x, reference[1] - y);
          assert.ok(error < .005, `${sample} ${animation} ${time} ${index} XY (${x},${y}) expected (${reference[0]},${reference[1]})`);
          maxPositionError = Math.max(maxPositionError, error);
          maxUVError = Math.max(maxUVError, Math.hypot(reference[2] - u, reference[3] - v));
          count++;
        }
      }
    }
    assert.ok(maxAlphaError < .00005, `${sample} ${animation} alpha: ${maxAlphaError}`);
    t.diagnostic(JSON.stringify({ sample, animation, frames: times.length, count, maxPositionError, maxUVError, maxAlphaError }));
  }
});

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { readSpineBinaryBounds, readSpineBinarySetup, decodeSpineBinary } from "../widgets/studio/fairy-spine-binary.mjs";
import { readSpineBinaryAnimations } from "../widgets/studio/fairy-spine-binary-animation.mjs";
import { readSpine } from "../widgets/studio/fairy-spine.mjs";

function text(value) {
  const bytes = Buffer.from(value);
  return Buffer.concat([Buffer.from([bytes.length + 1]), bytes]);
}

function float(...values) {
  const bytes = Buffer.alloc(values.length * 4);
  for (const [index, value] of values.entries()) bytes.writeFloatBE(value, index * 4);
  return bytes;
}

const bytes = (...values) => Buffer.from(values);
const white = bytes(255, 255, 255, 255);

function fixture({ version = "4.2.22", kind = 0, count = 0 } = {}) {
  return Buffer.concat([
    Buffer.alloc(8), text(version), float(0, -9, 12, 20, 100), bytes(0),
    bytes(3), text("placeholder"), text("displayName"), text("body-image"),
    bytes(1), text("root"), float(0, 7, 9, 1, 1, 0, 0, 0), bytes(0, 0),
    bytes(1), text("body"), bytes(0), white, white, bytes(1, 0),
    bytes(0, 0, 0, 0), // Setup constraint counts.
    bytes(1, 0, 1, 1, kind | 8 | 16 | 32), bytes(2, 3, 255, 128, 255, 128),
    float(0, 0, 1, 1, 4, 6),
    bytes(1), text("winter"), bytes(0, 0, 0, 0, 0, 0), // Empty skin, default attachment fallback.
    bytes(0, count), // Events and animations.
  ]);
}

test("Spine 4.2.22 setup preserves optional region fields, inherited slots and binary slice boundaries", () => {
  const content = fixture();
  const framed = Buffer.concat([bytes(255, 255), content, bytes(255)]);
  const packet = new DataView(framed.buffer, framed.byteOffset + 2, content.length);
  const { reader, context, source } = readSpineBinarySetup(packet);
  assert.deepEqual(readSpineBinaryBounds(framed.subarray(2, 33)), { spine: "4.2.22", x: 0, y: -9, width: 12, height: 20 });
  assert.equal(reader.offset, content.length - 1);
  assert.equal(reader.remaining, 1);
  assert.deepEqual(context.eventNames, []);
  assert.deepEqual(source.skins.map(({ name }) => name), ["default", "winter"]);
  const region = source.skins[0].attachments.body.placeholder;
  assert.deepEqual(region, {
    type: "region", name: "displayName", path: "body-image", color: "ff80ff80",
    rotation: 0, x: 0, y: 0, scaleX: 1, scaleY: 1, width: 4, height: 6,
  });
  const decoded = decodeSpineBinary(packet, reader => {
    assert.equal(reader.varuint(), 0);
    return {};
  });
  const model = readSpine(decoded, "page.png\nsize: 20,20\nbody-image\nbounds: 2,3,4,6");
  const sample = model.sample({ skinName: "winter" });
  assert.equal(sample.length, 1);
  assert.equal(sample[0].alpha, 128 / 255);
  assert.deepEqual(sample[0].vertices.map(vertex => vertex.map(Math.round)),
    [[5, -12, 2, 3], [9, -12, 6, 3], [9, -6, 6, 9], [5, -6, 2, 9]]);
});

test("Spine binary setup rejects unrelated versions, unsupported records and incomplete streams", () => {
  assert.throws(() => readSpineBinarySetup(fixture({ version: "4.1.22" })), /Unsupported Spine binary version: 4\.1\.22/);
  assert.throws(() => readSpineBinarySetup(fixture({ kind: 5 })), /Unsupported Spine attachment: point/);
  assert.throws(() => readSpineBinarySetup(fixture().subarray(0, 14)), /Truncated Spine binary/);
  assert.throws(() => readSpineBinarySetup(Buffer.concat([Buffer.alloc(8), bytes(255, 255, 255, 255, 16)])),
    /Invalid Spine variable integer/);
  assert.throws(() => decodeSpineBinary(fixture({ count: 1 }), () => ({})), /Unexpected bytes after Spine animations/);
});

function clippingFixture({ weighted = false, end = weighted ? 2 : 0, count = 3, flags = 0, blend = 2 } = {}) {
  const editorBone = weighted ? [white, bytes(0, 1)] : [];
  const editorSlot = weighted ? [bytes(1)] : [];
  const vertices = weighted ? [
    bytes(1, 0), float(0, 0, 1),
    bytes(2, 0), float(10, 0, .25), bytes(1), float(8, 0, .75),
    bytes(1, 1), float(8, 10, 1),
  ] : [float(0, 0, 10, 0, 10, 10)];
  return Buffer.concat([
    Buffer.alloc(8), text("4.2.22"), float(0, 0, 20, 20, 100), bytes(Number(weighted)),
    ...(weighted ? [float(60), bytes(0, 0)] : []),
    bytes(2), text("mask"), text("polygon"),
    bytes(2), text("root"), float(0, 0, 0, 1, 1, 0, 0, 0), bytes(0, 0), ...editorBone,
    text("child"), bytes(0), float(0, 2, 0, 1, 1, 0, 0, 0), bytes(0, 0), ...editorBone,
    bytes(3), text("clip"), bytes(0), white, white, bytes(1, 0), ...editorSlot,
    text("overlay"), bytes(0), white, white, bytes(0, blend), ...editorSlot,
    text("last"), bytes(0), white, white, bytes(0, 3), ...editorSlot,
    bytes(0, 0, 0, 0),
    bytes(1, 0, 1, 1, 14 | (weighted ? 16 : 0) | flags, 2, end, count), ...vertices,
    ...(weighted ? [bytes(171, 17, 34, 254)] : []),
    bytes(0, 0, 0),
  ]);
}

test("Spine clipping keeps the end slot, weights and optional editor color with all four blend IDs", () => {
  const plain = readSpineBinarySetup(clippingFixture()).source;
  assert.deepEqual(plain.slots.map(slot => slot.blend), ["normal", "multiply", "screen"]);
  assert.equal(readSpineBinarySetup(clippingFixture({ blend: 1 })).source.slots[1].blend, "additive");
  assert.deepEqual(plain.skins[0].attachments.clip.mask, {
    type: "clipping", name: "polygon", end: "clip", vertexCount: 3, vertices: [0, 0, 10, 0, 10, 10],
  });
  const weighted = readSpineBinarySetup(clippingFixture({ weighted: true })).source.skins[0].attachments.clip.mask;
  assert.deepEqual(weighted, {
    type: "clipping", name: "polygon", end: "last", color: "ab1122fe", vertexCount: 3,
    vertices: [1, 0, 0, 0, 1, 2, 0, 10, 0, .25, 1, 8, 0, .75, 1, 1, 8, 10, 1],
  });
  assert.throws(() => readSpineBinarySetup(clippingFixture({ end: 3 })), /Unknown Spine clipping end slot index/);
  assert.throws(() => readSpineBinarySetup(clippingFixture({ count: 2 })), /Invalid Spine clipping vertex count/);
  assert.throws(() => readSpineBinarySetup(clippingFixture({ flags: 32 })), /Unsupported Spine clipping attachment flags/);
  assert.throws(() => readSpineBinarySetup(clippingFixture({ blend: 4 })), /Unknown Spine slot blend mode index/);
});

// The vendor code and samples are optional, separate evaluation inputs, with known checksums.
const directory = process.env.ATOLYE_SPINE_42_FIXTURE_DIR;
const clippingDirectory = process.env.ATOLYE_SPINE_CONSTRAINT_FIXTURE_DIR;
const pin = {
  "alien-ess.skel": "65714583196164d1721ce1eaed932b6011c7a93db88ede9b01a3c1d79174e410",
  "alien.atlas": "96bf02edf1006e6501d98b8ea992b6fc1fe945a1e07e26a79e5493b7f6408673",
  "alien-pro.skel": "df50138c7fee5580f142672f6c4fa4c9f60e19ac728517ce7571e81c86c2f240",
  "mix-and-match-pro.skel": "d4e522ac8a2940a45a75eb1aa03ae476ef43d94381ae70829c4a9bfee742a8b4",
  "mix-and-match-pma.atlas": "d900dafef2a8d48f4c56dff181dad82f65834b8ee27007dcd48aa3ec6b1618ca",
  "spineboy-ess.skel": "39d05198a353e9525637b9c8a808a807a24f5d86d586c828d4673103d8bae4a2",
  "spineboy.atlas": "fc90c2a604c14bb3ae1a81f9c950660863a41654cb29c869423a86e127fa75ae",
  "goblins-pro.skel": "9fb1f92ad04dda866e0bd654301987a6d3c1d6a172a80e54cabee71ae941d883",
  "goblins.atlas": "61223fbbf73a0b4118d8aa65db4a9b76b6989cc2f25a174a98a8c47ffa815191",
  "tank-pro.skel": "b4bb4fd8a6d6386bdfafa2a4cce443cdfd1a81a5e54720c5a9c7af7caf313601",
  "tank-pma.atlas": "5f2dace9944f23be35cac4af6c90cbcda19ea820301ee96623dfe5df4e91d7ed",
  "spineboy-pro.skel": "1345de0e8e4729559f39060ed614429b21ab39bfc09ed2e1f58fcf054a8b5925",
  "spineboy-pma.atlas": "a53dd09fa8d304b395062c0a35a4c3952e979dda00e74b9cd95a5bc264cd6d5d",
  "package/dist/iife/spine-core.js": "fc0fc8b45b326d09cee311c15fff59d20dee17a87bc93e738496272a3d06bd66",
};

async function verified(file, root = directory) {
  const data = await readFile(join(root, file));
  assert.equal(createHash("sha256").update(data).digest("hex"), pin[file], file);
  return data;
}

test("Spine binary Reset reads authored PRO dimensions independently of setup", { skip: !directory }, async () => {
  const alien = await verified("alien-pro.skel");
  const mixAndMatch = await verified("mix-and-match-pro.skel");
  assert.deepEqual(readSpineBinaryBounds(alien), {
    spine: "4.2.22", x: -191.30215454101562, y: -4.505698204040527, width: 368.26409912109375, height: 384.68914794921875,
  });
  assert.deepEqual(readSpineBinaryBounds(mixAndMatch), {
    spine: "4.2.22", x: -240.58131408691406, y: -3.380448818206787, width: 410.3569030761719, height: 806.7792358398438,
  });
  assert.deepEqual(readSpineBinarySetup(alien).source.slots.filter(slot => slot.dark).map(slot => [slot.name, slot.dark]),
    [["burst-bg", "000000"], ["eyeball", "c57c1e"], ["eye-stalk", "000000"]]);
  const model = decodeSpineBinary(mixAndMatch, readSpineBinaryAnimations);
  assert.equal(model.bones.filter(bone => bone.skin).length, 59);
  const pose = readSpine(model, (await verified("mix-and-match-pma.atlas")).toString("utf8"));
  assert.deepEqual(pose.sample({ animationName: "idle" }), []);
  assert.equal(pose.sample({ animationName: "idle", skinName: "full-skins/boy", time: .25 }).length, 42);
});

function stockVertices(attachment) {
  const weights = attachment.bones;
  const coordinates = Array.from(attachment.vertices);
  if (!weights) return coordinates;
  const vertices = [];
  let vertex = 0;
  for (let bone = 0; bone < weights.length;) {
    const count = weights[bone++];
    vertices.push(count);
    for (let i = 0; i < count; i++) vertices.push(weights[bone++], ...coordinates.slice(vertex, vertex += 3));
  }
  return vertices;
}

test("official Tank and Spineboy PRO binaries retain their clipping geometry and blend modes", { skip: !clippingDirectory }, async () => {
  const environment = { console };
  runInNewContext((await verified("package/dist/iife/spine-core.js", clippingDirectory)).toString(), environment);
  const { spine } = environment;
  const blendNames = ["normal", "additive", "multiply", "screen"];
  for (const [asset, end, count, disabledIK] of [
    ["tank", "tank-glow", 32, "machinegun-ik"], ["spineboy", "head-bb", 9, "aim-ik"],
  ]) {
    const file = await verified(asset + "-pro.skel", clippingDirectory);
    const atlas = (await verified(asset + "-pma.atlas", clippingDirectory)).toString();
    const codec = new spine.SkeletonBinary(new spine.AtlasAttachmentLoader(new spine.TextureAtlas(atlas)));
    let firstAnimation;
    const readAnimation = codec.readAnimation;
    codec.readAnimation = function (input, ...rest) {
      firstAnimation ??= input.index;
      return readAnimation.call(this, input, ...rest);
    };
    const stock = codec.readSkeletonData(Uint8Array.from(file));
    const { reader, source } = readSpineBinarySetup(file);
    assert.equal(reader.varuint(), stock.animations.length);
    assert.equal(reader.string(), stock.animations[0].name);
    assert.equal(reader.offset, firstAnimation, asset);
    assert.deepEqual(source.slots.map(slot => [slot.name, slot.blend]),
      Array.from(stock.slots, slot => [slot.name, blendNames[slot.blendMode]]));
    assert.equal(source.ik.find(constraint => constraint.name === disabledIK).mix,
      stock.findIkConstraint(disabledIK).mix);

    const entries = Array.from(stock.defaultSkin.getAttachments()).filter(({ attachment }) => attachment instanceof spine.ClippingAttachment);
    assert.equal(entries.length, 1);
    const [{ name, attachment, slotIndex }] = entries;
    const decoded = source.skins[0].attachments[stock.slots[slotIndex].name][name];
    const color = ["r", "g", "b", "a"].map(channel => Math.round(attachment.color[channel] * 255).toString(16).padStart(2, "0")).join("");
    assert.deepEqual(decoded, {
      type: "clipping", name: attachment.name, end: attachment.endSlot.name, vertexCount: attachment.worldVerticesLength / 2,
      vertices: stockVertices(attachment), color,
    });
    assert.equal(decoded.end, end);
    assert.equal(decoded.vertexCount, count);
    assert.equal(decoded.vertices.length > count * 2, asset === "tank");
    assert.deepEqual(Object.keys(decodeSpineBinary(file, readSpineBinaryAnimations).animations), Array.from(stock.animations, clip => clip.name));
  }
});

test("paired 4.2.22 binaries match the independent setup oracle through the first animation byte", { skip: !directory }, async (t) => {
  const environment = { console };
  runInNewContext((await verified("package/dist/iife/spine-core.js")).toString(), environment);
  const { spine } = environment;
  const fields = value => Object.fromEntries(
    ["length", "rotation", "x", "y", "scaleX", "scaleY", "shearX", "shearY", "width", "height"].flatMap(key =>
      typeof value[key] === "number" ? [[key, value[key]]] : []),
  );
  const color = ({ r, g, b, a }) => [r, g, b, a].map(value => Math.round(value * 255).toString(16).padStart(2, "0")).join("");
  const bit = (data, active) => active ? { ...data, skin: true } : data;
  const mode = (values, index) => values[index].replace(/^./, first => first.toLowerCase());
  for (const [name, edition, offset, atlasName = name + ".atlas"] of [
    ["spineboy", "ess", 2572], ["alien", "ess", 2465], ["goblins", "pro", 9095], ["alien", "pro", 18547],
    ["mix-and-match", "pro", 240007, "mix-and-match-pma.atlas"],
  ]) {
    const file = await verified(name + "-" + edition + ".skel");
    const atlas = (await verified(atlasName)).toString();
    const stockAtlas = new spine.TextureAtlas(atlas);
    const stock = new spine.SkeletonBinary(new spine.AtlasAttachmentLoader(stockAtlas)).readSkeletonData(new Uint8Array(file));
    const { reader, context, source } = readSpineBinarySetup(file);
    assert.equal(reader.offset, offset);
    assert.equal(reader.varuint(), stock.animations.length);
    assert.equal(source.skeleton.spine, stock.version);
    for (const key of ["x", "y", "width", "height", "referenceScale", "fps"]) {
      assert.equal(source.skeleton[key], stock[key], key);
    }
    assert.deepEqual(source.bones.map(({ name, parent, ...bone }) => [name, parent, Boolean(bone.skin), fields(bone)]),
      Array.from(stock.bones, bone => [bone.name, bone.parent?.name, bone.skinRequired, fields(bone)]));
    assert.deepEqual(source.slots.map(slot => [slot.name, slot.bone, slot.color, slot.dark, slot.attachment]),
      Array.from(stock.slots, slot => [slot.name, slot.boneData.name, color(slot.color),
        slot.darkColor ? color(slot.darkColor).slice(0, 6) : undefined, slot.attachmentName || undefined]));
    assert.deepEqual(source.ik ?? [], Array.from(stock.ikConstraints, constraint => bit({
      name: constraint.name, order: constraint.order, bones: Array.from(constraint.bones, bone => bone.name),
      target: constraint.target.name, bendPositive: constraint.bendDirection > 0,
      compress: constraint.compress, stretch: constraint.stretch, uniform: constraint.uniform,
      mix: constraint.mix, softness: constraint.softness,
    }, constraint.skinRequired)));
    assert.deepEqual(source.transform ?? [], Array.from(stock.transformConstraints, constraint => bit({
      name: constraint.name, order: constraint.order, bones: Array.from(constraint.bones, bone => bone.name),
      target: constraint.target.name, local: constraint.local, relative: constraint.relative,
      rotation: constraint.offsetRotation, x: constraint.offsetX, y: constraint.offsetY,
      scaleX: constraint.offsetScaleX, scaleY: constraint.offsetScaleY, shearY: constraint.offsetShearY,
      mixRotate: constraint.mixRotate, mixX: constraint.mixX, mixY: constraint.mixY,
      mixScaleX: constraint.mixScaleX, mixScaleY: constraint.mixScaleY, mixShearY: constraint.mixShearY,
    }, constraint.skinRequired)));
    assert.deepEqual(source.path ?? [], Array.from(stock.pathConstraints, constraint => bit({
      name: constraint.name, order: constraint.order, bones: Array.from(constraint.bones, bone => bone.name),
      target: constraint.target.name, positionMode: mode(spine.PositionMode, constraint.positionMode),
      spacingMode: mode(spine.SpacingMode, constraint.spacingMode), rotateMode: mode(spine.RotateMode, constraint.rotateMode),
      rotation: constraint.offsetRotation, position: constraint.position, spacing: constraint.spacing,
      mixRotate: constraint.mixRotate, mixX: constraint.mixX, mixY: constraint.mixY,
    }, constraint.skinRequired)));
    assert.deepEqual(context.eventNames, Array.from(stock.events, event => event.name));
    assert.deepEqual(source.skins.map(skin => skin.name), Array.from(stock.skins, skin => skin.name));
    let regionCount = 0, meshCount = 0, pathCount = 0;
    for (const [index, stockSkin] of stock.skins.entries()) {
      const { attachments: decoded, ...skin } = source.skins[index];
      assert.deepEqual(skin.bones ?? [], Array.from(stockSkin.bones, bone => bone.name));
      for (const [key, Type] of [["ik", spine.IkConstraintData], ["transform", spine.TransformConstraintData], ["path", spine.PathConstraintData]]) {
        assert.deepEqual(skin[key] ?? [], Array.from(stockSkin.constraints).filter(constraint => constraint instanceof Type).map(constraint => constraint.name));
      }
      for (const entry of stockSkin.getAttachments()) {
        const slot = stock.slots[entry.slotIndex].name;
        const attachment = decoded[slot][entry.name];
        assert.equal(attachment.name, entry.attachment.name);
        if (entry.attachment instanceof spine.RegionAttachment) {
          assert.equal(attachment.type, "region");
          assert.equal(attachment.path ?? attachment.name, entry.attachment.path);
          assert.equal(attachment.color, color(entry.attachment.color));
          assert.deepEqual(fields(attachment), fields(entry.attachment));
          regionCount++;
        } else if (entry.attachment instanceof spine.MeshAttachment) {
          const parent = entry.attachment.getParentMesh();
          if (parent) {
            assert.equal(attachment.type, "linkedmesh");
            const decodedParent = source.skins.find(skin => skin.name === attachment.skin).attachments[slot][attachment.parent];
            assert.equal(decodedParent.name, parent.name);
            assert.equal(attachment.deform, entry.attachment.timelineAttachment !== entry.attachment);
          } else {
            assert.equal(attachment.type, "mesh");
            assert.equal(attachment.hull * 2, entry.attachment.hullLength);
            assert.deepEqual(attachment.uvs, Array.from(entry.attachment.regionUVs));
            assert.deepEqual(attachment.triangles, Array.from(entry.attachment.triangles));
            assert.deepEqual(attachment.vertices, stockVertices(entry.attachment));
          }
          meshCount++;
        } else if (entry.attachment instanceof spine.PathAttachment) {
          assert.deepEqual(attachment, {
            type: "path", name: entry.attachment.name, vertexCount: entry.attachment.worldVerticesLength / 2,
            vertices: stockVertices(entry.attachment), lengths: Array.from(entry.attachment.lengths),
            closed: entry.attachment.closed, constantSpeed: entry.attachment.constantSpeed,
          });
          pathCount++;
        } else {
          assert.equal(attachment.type, "boundingbox");
          assert.deepEqual(attachment.vertices, Array.from(entry.attachment.vertices));
        }
      }
    }
    if (!source.transform?.length) {
      const initial = new spine.Skeleton(stock);
      assert.equal(readSpine(source, atlas).sample().length,
        initial.drawOrder.filter(slot => slot.color.a * slot.getAttachment()?.color?.a > 0 &&
          (slot.getAttachment() instanceof spine.RegionAttachment || slot.getAttachment() instanceof spine.MeshAttachment)).length);
    }
    if (name === "mix-and-match") {
      const animations = decodeSpineBinary(file, readSpineBinaryAnimations).animations;
      assert.deepEqual(Object.keys(animations), Array.from(stock.animations, clip => clip.name));
      const channels = ["time", "mixRotate", "mixX", "mixY", "mixScaleX", "mixScaleY", "mixShearY"];
      let mixKeys = 0;
      for (const clip of stock.animations) {
        const tracks = Array.from(clip.timelines).filter(timeline => timeline instanceof spine.TransformConstraintTimeline);
        const namedTracks = tracks.map(track => [stock.transformConstraints[track.constraintIndex].name, track]);
        const decoded = animations[clip.name].transform ?? {};
        assert.deepEqual(Object.keys(decoded), namedTracks.map(([constraint]) => constraint));
        for (const [constraint, track] of namedTracks) {
          const keys = decoded[constraint];
          assert.deepEqual(keys.flatMap(frame => channels.map(channel => frame[channel])), Array.from(track.frames));
          for (const [index, frame] of keys.slice(0, -1).entries()) {
            const actual = frame.curve === "stepped" ? 1 : Array.isArray(frame.curve) ? 2 : 0;
            assert.equal(actual, Math.min(track.curves[index], 2));
            if (actual === 2) assert.equal(frame.curve.length, 24);
          }
          mixKeys += keys.length;
        }
      }
      t.diagnostic(JSON.stringify({ name, transformKeys: mixKeys, clips: stock.animations.length, binaryBytes: file.length }));
    }
    t.diagnostic(JSON.stringify({ name, edition, offset, bones: source.bones.length, slots: source.slots.length, regionCount, meshCount, pathCount }));
  }
});

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { runInNewContext } from "node:vm";

export const mixFixtureDir = process.env.ATOLYE_SPINE_MIX_FIXTURE_DIR;
const digest = {
  "package/dist/iife/spine-core.js": "fc0fc8b45b326d09cee311c15fff59d20dee17a87bc93e738496272a3d06bd66",
  "mix-and-match-pro.json": "9460fc8b603e2a8ca722f3aa140c3f21c6878194b9424c4f0b22a7758f6cd327",
  "mix-and-match-pro.skel": "d4e522ac8a2940a45a75eb1aa03ae476ef43d94381ae70829c4a9bfee742a8b4",
  "mix-and-match-pma.atlas": "d900dafef2a8d48f4c56dff181dad82f65834b8ee27007dcd48aa3ec6b1618ca",
};

export const outfitSkins = ["full-skins/boy", "full-skins/girl", "full-skins/girl-blue-cape", "full-skins/girl-spring-dress"];
export const modularSkins = ["skin-base", "accessories/backpack", "clothes/dress-blue"];
export const composedSkins = ["skin-base", "accessories/backpack", "clothes/hoodie-orange", "hair/brown",
  "legs/pants-jeans", "eyes/eyes-blue", "eyelids/semiclosed", "nose/short"];

async function fixture(name) {
  const data = await readFile(join(mixFixtureDir, name));
  assert.equal(createHash("sha256").update(data).digest("hex"), digest[name], name);
  return data;
}

let loaded;
export function mixFixtures() {
  return loaded ??= (async () => {
    const [script, json, binary, atlasBytes] = await Promise.all(Object.keys(digest).map(fixture));
    const environment = { console };
    runInNewContext(script.toString("utf8"), environment);
    const { spine } = environment;
    const atlas = atlasBytes.toString("utf8");
    const loader = () => new spine.AtlasAttachmentLoader(new spine.TextureAtlas(atlas));
    return { spine, atlas, variants: [
      { kind: "JSON", input: json.toString("utf8"), data: new spine.SkeletonJson(loader()).readSkeletonData(json.toString("utf8")) },
      { kind: "SKEL", input: binary, data: new spine.SkeletonBinary(loader()).readSkeletonData(Uint8Array.from(binary)) },
    ] };
  })();
}

export function officialMixPose(spine, data, { skin, animation, time }, adjust) {
  const pose = new spine.Skeleton(data);
  if (Array.isArray(skin)) {
    const composed = new spine.Skin("outfit");
    for (const name of skin) composed.addSkin(data.findSkin(name));
    pose.setSkin(composed);
  } else if (skin) pose.setSkinByName(skin);
  pose.setSlotsToSetupPose();
  animation?.apply(pose, 0, time, false, null, 1, spine.MixBlend.setup, spine.MixDirection.mixIn);
  adjust?.(pose);
  pose.updateWorldTransform(spine.Physics.none);
  return pose;
}

export function officialSpineDraws(spine, pose) {
  const draws = [];
  for (const slot of pose.drawOrder) {
    if (!slot.bone.active) continue;
    const attachment = slot.getAttachment();
    const mesh = attachment instanceof spine.MeshAttachment;
    if (!mesh && !(attachment instanceof spine.RegionAttachment)) continue;
    const alpha = slot.color.a * attachment.color.a;
    if (alpha <= 0) continue;
    const world = [];
    if (mesh) attachment.computeWorldVertices(slot, 0, attachment.worldVerticesLength, world, 0, 2);
    else attachment.computeWorldVertices(slot, world, 0, 2);
    const { name: page, width, height } = attachment.region.page;
    draws.push({ slot: slot.data.name, attachment: attachment.name, page, alpha, mesh,
      color: ["r", "g", "b"].map(channel => slot.color[channel] * attachment.color[channel]),
      dark: ["r", "g", "b"].map(channel => slot.darkColor?.[channel] ?? 0),
      blend: slot.data.blendMode === spine.BlendMode.Additive ? "additive" : undefined,
      triangles: mesh ? Array.from(attachment.triangles) : undefined,
      vertices: Array.from({ length: world.length / 2 }, (_, i) => [world[i * 2], -world[i * 2 + 1],
        attachment.uvs[i * 2] * width, attachment.uvs[i * 2 + 1] * height]),
    });
  }
  return draws;
}

export function officialBoneMatrices(pose) {
  return Object.fromEntries(Array.from(pose.bones, bone => [bone.data.name, bone.active ?
    [bone.a, bone.b, bone.c, bone.d, bone.worldX, bone.worldY] : null]));
}

export function mixPoseTimes(spine, animation) {
  const times = new Set([0, .09, .25, .49, .68, .85, 1].map(fraction => fraction * animation.duration));
  for (const track of animation.timelines) {
    // Retain exact authored switch and constraint-mix keys as well as interpolated poses.
    if (!(track instanceof spine.AttachmentTimeline || track instanceof spine.DrawOrderTimeline ||
      track instanceof spine.TransformConstraintTimeline || track instanceof spine.InheritTimeline)) continue;
    for (let i = 0; i < track.frames.length; i += track.getFrameEntries()) times.add(track.frames[i]);
  }
  return [...times].sort((a, b) => a - b);
}

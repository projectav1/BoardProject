import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { runInNewContext } from "node:vm";

export const clipFixtureDir = process.env.ATOLYE_SPINE_CLIP_FIXTURE_DIR;
const digest = {
  "package/dist/iife/spine-core.js": "fc0fc8b45b326d09cee311c15fff59d20dee17a87bc93e738496272a3d06bd66",
  "tank-pro.json": "5035512282471b046711f6bd4d853fd7376321b9bca6cc35588554515af3558c",
  "tank-pro.skel": "b4bb4fd8a6d6386bdfafa2a4cce443cdfd1a81a5e54720c5a9c7af7caf313601",
  "tank-pma.atlas": "5f2dace9944f23be35cac4af6c90cbcda19ea820301ee96623dfe5df4e91d7ed",
  "tank-pma.png": "4059265a08629adb50a1ca6729be3f28af99fd1cdccbf5a17117e4b563f7840c",
  "spineboy-pro.json": "488face411ddfad77ee3239b29431deb574d73f4feca7eca541452ad24bb6bfc",
  "spineboy-pro.skel": "1345de0e8e4729559f39060ed614429b21ab39bfc09ed2e1f58fcf054a8b5925",
  "spineboy-pma.atlas": "a53dd09fa8d304b395062c0a35a4c3952e979dda00e74b9cd95a5bc264cd6d5d",
  "spineboy-pma.png": "eb8a9b9f105517acda7ab5c9961f6c487a6bc2ac28a6a123f6303a6af805dd3f",
};

async function pinned(name) {
  const contents = await readFile(join(clipFixtureDir, name));
  assert.equal(createHash("sha256").update(contents).digest("hex"), digest[name], name);
  return contents;
}

let loaded;
export function clipFixtures() {
  return loaded ??= (async () => {
    const environment = { console };
    runInNewContext((await pinned("package/dist/iife/spine-core.js")).toString("utf8"), environment);
    const { spine } = environment;
    const cases = await Promise.all(["tank", "spineboy"].map(async name => {
      const [jsonBytes, binary, atlasBytes, texture] = await Promise.all(["-pro.json", "-pro.skel", "-pma.atlas", "-pma.png"]
        .map(suffix => pinned(name + suffix)));
      const json = jsonBytes.toString("utf8"), atlas = atlasBytes.toString("utf8");
      const loader = () => new spine.AtlasAttachmentLoader(new spine.TextureAtlas(atlas));
      return { name, atlas, texture, variants: [
        { kind: "JSON", source: json, data: new spine.SkeletonJson(loader()).readSkeletonData(json) },
        { kind: "SKEL", source: binary, data: new spine.SkeletonBinary(loader()).readSkeletonData(Uint8Array.from(binary)) },
      ] };
    }));
    return { spine, cases, digest };
  })();
}

const quad = [0, 1, 2, 2, 3, 0];
const toPoints = flat => Array.from({ length: flat.length / 2 }, (_, i) => [flat[i * 2], -flat[i * 2 + 1]]);

export function triangleArea(vertices, triangles) {
  let total = 0;
  for (let i = 0; i < triangles.length; i += 3) {
    const [a, b, c] = triangles.slice(i, i + 3).map(index => vertices[index]);
    total += Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2;
  }
  return total;
}

export function clipArea(spine, draw) {
  if (!draw.clip) return triangleArea(draw.vertices, draw.triangles);
  const clipper = new spine.SkeletonClipping();
  const contour = draw.clip.flatMap(([x, y]) => [x, -y]);
  clipper.clipStart({}, {
    worldVerticesLength: contour.length,
    computeWorldVertices(_, start, count, result) {
      for (let i = 0; i < count; i++) result[i] = contour[i + start];
    },
  });
  const world = draw.vertices.flatMap(([x, y]) => [x, -y]);
  clipper.clipTriangles(world, Array.from(draw.triangles), draw.triangles.length);
  return triangleArea(toPoints(clipper.clippedVertices), clipper.clippedTriangles);
}

export function officialClipPose(spine, skeleton, name, time) {
  const pose = new spine.Skeleton(skeleton);
  if (name) skeleton.findAnimation(name).apply(pose, 0, time, false, null, 1, spine.MixBlend.setup, spine.MixDirection.mixIn);
  pose.updateWorldTransform(spine.Physics.none);
  const clipper = new spine.SkeletonClipping();
  const spans = [], draws = [];
  let mask;
  for (const [index, slot] of pose.drawOrder.entries()) {
    const attachment = slot.getAttachment();
    const slotName = slot.data.name;
    if (slot.bone.active && attachment instanceof spine.ClippingAttachment) {
      if (clipper.clipStart(slot, attachment)) {
        const contour = [];
        attachment.computeWorldVertices(slot, 0, attachment.worldVerticesLength, contour, 0, 2);
        mask = { slot: slotName, startIndex: index, endSlot: attachment.endSlot?.name, contour: toPoints(contour) };
        spans.push(mask);
      }
      continue;
    }
    const mesh = attachment instanceof spine.MeshAttachment;
    if (slot.bone.active && (mesh || attachment instanceof spine.RegionAttachment)) {
      const alpha = slot.color.a * attachment.color.a;
      if (alpha > 0) {
        const world = [];
        if (mesh) attachment.computeWorldVertices(slot, 0, attachment.worldVerticesLength, world, 0, 2);
        else attachment.computeWorldVertices(slot, world, 0, 2);
        const triangles = mesh ? Array.from(attachment.triangles) : quad;
        const { name: page, width, height } = attachment.region.page;
        const uvs = Array.from(attachment.uvs);
        const pixels = (positions, coordinates) => toPoints(positions).map(([x, y], i) =>
          [x, y, coordinates[i * 2] * width, coordinates[i * 2 + 1] * height]);
        const vertices = pixels(world, uvs);
        const active = clipper.isClipping();
        if (active) clipper.clipTrianglesUnpacked(world, triangles, triangles.length, uvs);
        const clipped = active ? pixels(clipper.clippedVertices, clipper.clippedUVs) : vertices;
        const clippedTriangles = active ? Array.from(clipper.clippedTriangles) : triangles;
        const color = ["r", "g", "b"].map(channel => slot.color[channel] * attachment.color[channel]);
        const dark = ["r", "g", "b"].map(channel => slot.darkColor?.[channel] ?? 0);
        const blend = [undefined, "additive", "multiply", "screen"][slot.data.blendMode];
        draws.push({ index, slot: slotName, attachment: attachment.name, page, alpha, color, dark, blend, mesh, vertices, triangles,
          clip: active ? mask.contour : undefined, maskSlot: active ? mask.slot : undefined,
          clipped, clippedTriangles, area: triangleArea(clipped, clippedTriangles), uncutArea: triangleArea(vertices, triangles) });
      }
    }
    const before = clipper.isClipping();
    clipper.clipEndWithSlot(slot);
    if (before && !clipper.isClipping()) {
      mask.endIndex = index;
      mask.endAttachment = attachment?.constructor.name ?? null;
    }
  }
  clipper.clipEnd();
  return { draws, spans };
}

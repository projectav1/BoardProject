import { decodeSpineBinary, readSpineBinaryBounds } from "./fairy-spine-binary.mjs";
import { readSpineBinaryAnimations } from "./fairy-spine-binary-animation.mjs";

export const isSkeletonLoader = (tag) => tag === "loader3D" || tag === "loader3d";
export const usesImageShader = (resource) => resource.attrs?.shader === "FairyGUI/Image" ||
  resource.kind === "dragonbones" && !resource.attrs?.shader;

export function skeletonColorMatrix(light, dark, tint) {
  const [r, g, b] = [0, 1, 2].map((index) => (light?.[index] ?? 1) * (tint?.[index] ?? 1));
  const [dr, dg, db] = dark ?? [0, 0, 0];
  if (r === 1 && g === 1 && b === 1 && !dr && !dg && !db) return;
  // The straight-alpha form of the Spine two-color shader maps white to light and black to dark.
  return [r - dr, 0, 0, 0, dr, 0, g - dg, 0, 0, dg, 0, 0, b - db, 0, db, 0, 0, 0, 1, 0];
}

export function skeletonOptions(attrs) {
  return { animationName: attrs.animation ?? attrs.animationName, skinName: attrs.skin ?? attrs.skinName };
}

export function skeletonChoices(source, kind) {
  const names = (items) => Array.isArray(items) ? items.map((item) => item?.name).filter((name) => typeof name === "string" && name) : [];
  if (kind === "dragonbones") {
    const rig = source?.armature?.[0];
    const skin = Array.isArray(rig?.skin) ? rig.skin.map((item) => item?.name || "default") : [];
    return { animation: names(rig?.animation), skin };
  }
  return { animation: Object.keys(source?.animations ?? {}),
    skin: Array.isArray(source?.skins) ? names(source.skins) : Object.keys(source?.skins ?? {}) };
}

export function skeletonSourceFormat({ kind, path }) {
  if (kind === "spine" && /\.skel$/i.test(path)) return "binary";
  if ((kind === "spine" || kind === "dragonbones") && /\.json$/i.test(path)) return "json";
}

export function readSkeletonSource(resource, contents) {
  const format = skeletonSourceFormat(resource);
  if (format === "binary") return decodeSpineBinary(contents, readSpineBinaryAnimations);
  if (format === "json") return JSON.parse(contents);
  throw new Error("Unsupported skeletal animation file format.");
}

export function skeletonSourceDimensions(resource, contents) {
  const format = skeletonSourceFormat(resource);
  if (!format) throw new Error("Unsupported skeletal animation file format.");
  const source = format === "json" ? JSON.parse(contents) : readSpineBinaryBounds(contents);
  const f32 = Math.fround;
  if (resource.kind === "spine") {
    const bounds = source.skeleton ?? source;
    const width = f32(bounds.width || 0) >= 1 ? f32(bounds.width) : 100;
    const height = f32(bounds.height || 0) >= 1 ? f32(bounds.height) : 100;
    return [width, height, f32(f32(bounds.x || 0) + width), f32(f32(bounds.y || 0) + height)].map(Math.trunc);
  }
  const atScale = (value) => f32(f32(f32(value || 0) * f32(.01)) * 100);
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const { aabb } of source.armature ?? []) {
    const width = atScale(aabb?.width), height = atScale(aabb?.height);
    if (!width && !height) continue;
    const x = atScale(aabb.x), y = atScale(aabb.y);
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, f32(x + width));
    maxY = Math.max(maxY, f32(y + height));
  }
  if (!Number.isFinite(minX)) return [0, 0, 0, 0];
  return [f32(maxX - minX), f32(maxY - minY), -minX, -minY].map(Math.trunc);
}

export async function readSkeletonAsset(resource, readFile) {
  const { kind, path, dependencies = [] } = resource;
  const format = skeletonSourceFormat(resource);
  if (!format) throw new Error("Unsupported skeletal animation file format.");
  const spine = kind === "spine";
  const atlases = dependencies.filter((entry) => (spine ? /\.atlas$/i : /\.json$/i).test(entry));
  if (!atlases.length) throw new Error("No registered skeleton atlas.");
  const [engine, bytes, ...contents] = await Promise.all([
    spine ? import("./fairy-spine.mjs") : import("./fairy-dragonbones.mjs"),
    readFile(path, format === "binary"),
    ...atlases.map((atlas) => readFile(atlas)),
  ]);
  const source = readSkeletonSource(resource, bytes);
  const model = spine ? engine.readSpine(source, contents.map((atlas) => atlas.trim()).join("\n\n"))
    : engine.readDragonBones(source, contents.flatMap((raw) => {
      const atlas = JSON.parse(raw);
      return atlas?.TextureAtlas ?? atlas?.textureAtlas ?? atlas;
    }).filter((atlas) => Array.isArray(atlas?.SubTexture)));
  const textures = new Map();
  for (const page of model.pages) {
    const name = page.replace(/\\/g, "/").toLowerCase();
    if (name.split("/").some((part) => !part || part === "." || part === ".." || /[:\x00-\x1f]/.test(part))) {
      throw new Error("Invalid skeleton atlas page: " + page);
    }
    const matches = dependencies.filter((entry) => entry.toLowerCase().endsWith("/" + name));
    if (matches.length !== 1) throw new Error("Unresolved skeleton atlas page: " + page);
    textures.set(page, matches[0]);
  }
  return { model, textures };
}

export function skeletonFrameTime(model, kind, animationName, frame) {
  const duration = Object.hasOwn(model.animations, animationName) ? model.animations[animationName] : 0;
  const value = Math.trunc(Number(frame)) || 0;
  if (kind === "spine") return duration * Math.min(1, Math.max(0, value) / 100);
  const frames = Math.round(duration * model.frameRate);
  if (frames <= 1) return 0;
  const d = Math.fround(duration);
  // The Unity adapter passes a uint frame to DragonBones, which seeks with single-precision time.
  const position = Math.fround(Math.fround(d * Math.fround(value >>> 0)) / Math.fround(frames));
  return position === d ? Math.fround(position - Math.fround(1e-6)) : position > d ? position % d : position;
}

export function unpremultiplyAtlas(pixels) {
  for (let index = 0; index < pixels.length; index += 4) {
    const alpha = pixels[index + 3];
    if (alpha === 0 || alpha === 255) continue;
    const scale = 255 / alpha;
    for (let channel = index; channel < index + 3; channel += 1) pixels[channel] *= scale;
  }
}

function textureTransform([x, y, u, v], [x1, y1, u1, v1], [x2, y2, u2, v2]) {
  const du1 = u1 - u, dv1 = v1 - v, du2 = u2 - u, dv2 = v2 - v;
  const det = du1 * dv2 - du2 * dv1;
  if (!Number.isFinite(det) || det === 0) return null;
  const a = ((x1 - x) * dv2 - (x2 - x) * dv1) / det;
  const b = ((y1 - y) * dv2 - (y2 - y) * dv1) / det;
  const c = ((x2 - x) * du1 - (x1 - x) * du2) / det;
  const d = ((y2 - y) * du1 - (y1 - y) * du2) / det;
  const matrix = [a, b, c, d, x - a * u - c * v, y - b * u - d * v];
  return matrix.every(Number.isFinite) ? matrix : null;
}

export function* skeletonPatches({ vertices, triangles }) {
  const order = vertices.length === 4 && triangles.length === 6 ? triangles.join(",") : "";
  if (order === "0,1,2,0,2,3" || order === "0,1,2,2,3,0") {
    const matrix = textureTransform(vertices[0], vertices[1], vertices[2]);
    const [x, y, u, v] = vertices[3];
    if (matrix && Math.abs(matrix[0] * u + matrix[2] * v + matrix[4] - x) < 1e-5 &&
        Math.abs(matrix[1] * u + matrix[3] * v + matrix[5] - y) < 1e-5) {
      yield { points: vertices, matrix };
      return;
    }
  }
  // shortcut: SVG clips each non-affine mesh face, shared-edge rasterization needs a triangle renderer.
  for (let index = 0; index < triangles.length; index += 3) {
    const points = triangles.slice(index, index + 3).map((vertex) => vertices[vertex]);
    if (points.length !== 3 || points.some((point) => !point)) continue;
    const matrix = textureTransform(...points);
    if (matrix) yield { points, matrix };
  }
}

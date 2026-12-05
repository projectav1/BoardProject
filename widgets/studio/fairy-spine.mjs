import { applySpineIK } from "./fairy-spine-ik.mjs";
import { applySpinePathConstraint } from "./fairy-spine-path.mjs";

const radians = Math.PI / 180;
const white = [1, 1, 1, 1];
const zeroWorld = [0, 0, 0, 0, 0, 0];
const constraintKinds = ["ik", "transform", "path"];
const extraInheritance = new Set(["noRotationOrReflection", "noScale", "noScaleOrReflection"]);
const quadTriangles = [0, 1, 2, 2, 3, 0];
const boneTimelines = new Set(["rotate", "translate", "scale", "shear"]);
const slotTimelines = new Set(["attachment", "color", "rgba", "rgba2", "rgb2"]);
const animationTimelines = new Set(["bones", "slots", "ik", "transform", "path", "deform", "attachments", "drawOrder", "draworder", "events"]);
const pathTimelines = new Set(["position", "spacing", "mix"]);
const invisibleAttachments = new Set(["boundingbox", "point"]);

function field(object, key) {
  return object && Object.hasOwn(object, key) ? object[key] : undefined;
}

function parseAtlas(text) {
  if (typeof text !== "string") throw new Error("Spine atlas text is required.");
  const pages = [];
  const premultipliedPages = new Set();
  const regions = new Map();
  let page, region;
  for (const source of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const line = source.trim();
    if (!line) {
      page = region = undefined;
      continue;
    }
    if (!page) {
      page = line;
      pages.push(page);
      continue;
    }
    const colon = line.indexOf(":");
    if (colon < 0) {
      region = { page };
      if (!regions.has(line)) regions.set(line, region);
      continue;
    }
    const name = line.slice(0, colon).trim();
    const value = line.slice(colon + 1).trim();
    if (!region) {
      if (name === "pma" && value === "true") premultipliedPages.add(page);
      continue;
    }
    if (["xy", "size", "bounds", "orig", "offset", "offsets"].includes(name)) {
      region[name] = value.split(",").map(item => Number(item));
    }
    if (name === "rotate") region.rotation = value === "true" ? 90 : value === "false" ? 0 : Number(value);
  }
  if (!pages.length || !regions.size) throw new Error("The Spine atlas has no texture regions.");
  for (const region of regions.values()) {
    const [x, y, width, height] = region.bounds ?? [...(region.xy ?? []), ...(region.size ?? [])];
    const [left, bottom, originalWidth, originalHeight] = region.offsets ??
      [...(region.offset ?? [0, 0]), ...(region.orig ?? [width, height])];
    const rotation = region.rotation ?? 0;
    if (![x, y, width, height, left, bottom, originalWidth, originalHeight].every(Number.isFinite) ||
      width <= 0 || height <= 0 || originalWidth <= 0 || originalHeight <= 0 || ![0, 90, 180, 270].includes(rotation)) {
      throw new Error("A Spine atlas texture region is invalid.");
    }
    Object.assign(region, { x, y, width, height, left, bottom, originalWidth, originalHeight, rotation });
  }
  return { pages, premultipliedPages, regions };
}

function rgba(value) {
  if (typeof value !== "string" || !/^[\da-f]{6}(?:[\da-f]{2})?$/i.test(value)) return white;
  const hex = value.length === 6 ? value + "ff" : value;
  return [0, 2, 4, 6].map(index => parseInt(hex.slice(index, index + 2), 16) / 255);
}

function keyTime(frame, absolute) {
  const time = frame.time ?? 0;
  // The 4.2 runtime stores key times as float32, including JSON timelines.
  return absolute ? Math.fround(time) : time;
}

function currentKey(frames, time, absolute) {
  let start = 0, end = frames?.length ?? 0;
  while (start < end) {
    const middle = Math.floor((start + end) / 2);
    if (keyTime(frames[middle], absolute) <= time) start = middle + 1;
    else end = middle;
  }
  return start - 1;
}

function cubic(t, first, second, start = 0, end = 1) {
  return (1 - t) ** 3 * start + 3 * (1 - t) ** 2 * t * first + 3 * (1 - t) * t ** 2 * second + t ** 3 * end;
}

function curveValue(position, x1, y1, x2, y2, from = 0, to = 1) {
  // Spine evaluates cubic keys on a ten-segment table.
  let previousX = 0, previousY = from;
  for (let segment = 1; segment <= 10; segment++) {
    const t = segment / 10;
    const x = cubic(t, x1, x2);
    const y = cubic(t, y1, y2, from, to);
    if (position <= x) return previousY + (y - previousY) * (position - previousX) / (x - previousX);
    previousX = x;
    previousY = y;
  }
  return to;
}

function interpolation(frame, fraction) {
  if (frame.curve === "stepped") return 0;
  if (typeof frame.curve !== "number" && !Array.isArray(frame.curve)) return fraction;
  const [x1, y1, x2, y2] = Array.isArray(frame.curve) ? frame.curve :
    [frame.curve, frame.c2 ?? 0, frame.c3 ?? 1, frame.c4 ?? 1];
  return curveValue(fraction, x1, y1, x2, y2);
}

function wrapAngle(angle) {
  return ((angle + 180) % 360 + 360) % 360 - 180;
}

function keyValues(frames, time, read, { angle = false, absolute = false, singleCurve = false } = {}) {
  const index = currentKey(frames, time, absolute);
  if (index < 0) return undefined;
  const first = frames[index], next = frames[index + 1];
  const from = read(first);
  const start = keyTime(first, absolute);
  if (!next || time === start) return from;
  const span = keyTime(next, absolute) - start;
  const fraction = (time - start) / span;
  const to = read(next);
  if (absolute && Array.isArray(first.curve) && singleCurve) {
    const [x1, y1, x2, y2] = first.curve;
    const percent = curveValue(fraction, (x1 - start) / span, y1, (x2 - start) / span, y2);
    return from.map((value, i) => value + (to[i] - value) * percent);
  }
  if (absolute && Array.isArray(first.curve)) {
    return from.map((value, i) => {
      const offset = i * 4;
      const x1 = first.curve[offset], y1 = first.curve[offset + 1];
      const x2 = first.curve[offset + 2], y2 = first.curve[offset + 3];
      if (![x1, y1, x2, y2].every(Number.isFinite)) throw new Error("Incomplete Spine 4.2 channel curve.");
      return curveValue(fraction, (x1 - start) / span, y1, (x2 - start) / span, y2, value, to[i]);
    });
  }
  const percent = interpolation(first, fraction);
  return from.map((value, position) => {
    const distance = to[position] - value;
    return value + (angle ? wrapAngle(distance) : distance) * percent;
  });
}

function values(keys, defaults) {
  return frame => keys.map((key, i) => frame[key] ?? defaults[i]);
}

const rotateKey = values(["angle"], [0]);
const rotate42Key = values(["value"], [0]);
const translateKey = values(["x", "y"], [0, 0]);
const scaleKey = values(["x", "y"], [1, 1]);
const colorKey = frame => rgba(frame.color);
const rgba2Key = frame => [...rgba(frame.light), ...rgba(frame.dark).slice(0, 3)];
const rgb2Key = frame => [...rgba(frame.light).slice(0, 3), ...rgba(frame.dark).slice(0, 3)];
const ikKey = values(["mix", "softness"], [1, 0]);
const scalarKey = values(["value"], [0]);

function ikSettings(definition, frames, time) {
  const index = currentKey(frames, time, true);
  if (index < 0) return definition;
  const [mix, softness] = keyValues(frames, time, ikKey, { absolute: true });
  const { bendPositive = true, compress = false, stretch = false } = frames[index];
  return { mix, softness, bendPositive, compress, stretch };
}

function pathMix({ mixRotate = 1, mixX = 1, mixY = mixX }) {
  return [mixRotate, mixX, mixY];
}

function pathSettings(definition, frames, time) {
  if (!frames) return definition;
  const [mixRotate, mixX, mixY] = keyValues(frames.mix, time, pathMix, { absolute: true }) ?? pathMix(definition);
  const [position] = keyValues(frames.position, time, scalarKey, { absolute: true }) ?? [definition.position ?? 0];
  const [spacing] = keyValues(frames.spacing, time, scalarKey, { absolute: true }) ?? [definition.spacing ?? 0];
  return { mixRotate, mixX, mixY, position, spacing };
}

function transformMix({ mixRotate = 1, mixX = 1, mixY = mixX, mixScaleX = 1, mixScaleY = mixScaleX, mixShearY = 1 }) {
  return [mixRotate, mixX, mixY, mixScaleX, mixScaleY, mixShearY];
}

function transform(x, y, rotation, sx, sy, shearX = 0, shearY = 0) {
  const horizontal = (rotation + shearX) * radians;
  const vertical = (rotation + 90 + shearY) * radians;
  return [Math.cos(horizontal) * sx, Math.cos(vertical) * sy, Math.sin(horizontal) * sx, Math.sin(vertical) * sy, x, y];
}

function point([a, b, c, d, x, y], px, py) {
  return [a * px + b * py + x, c * px + d * py + y];
}

function inherit(matrix, parent, onlyTranslation) {
  if (!parent) return matrix;
  const [a, b, c, d] = matrix;
  const [pa, pb, pc, pd] = parent;
  const origin = point(parent, matrix[4], matrix[5]);
  return onlyTranslation ? [a, b, c, d, ...origin] : [pa * a + pb * c, pa * b + pb * d, pc * a + pd * c, pc * b + pd * d, ...origin];
}

function rotationFreeBasis([a, b, c, d]) {
  const lengthSquared = a * a + c * c;
  if (lengthSquared <= .0001) return { axes: [0, -b, 0, d], angle: 90 - Math.atan2(d, b) / radians };
  const height = Math.abs(a * d - b * c) / lengthSquared;
  return { axes: [a, -c * height, c, a * height], angle: Math.atan2(c, a) / radians };
}

function scaleFreeBasis([a, b, c, d], angle, mode) {
  const cos = Math.cos(angle * radians), sin = Math.sin(angle * radians);
  const alongX = a * cos + b * sin, alongY = c * cos + d * sin;
  const length = Math.hypot(alongX, alongY);
  const divisor = length > .00001 ? 1 / length : length;
  const x = alongX * divisor, y = alongY * divisor;
  const sign = mode === "noScale" && a * d - b * c < 0 ? -1 : 1;
  return [x, -y * sign, y, x * sign];
}

function worldBone({ x, y, rotation, sx, sy, shearX, shearY }, parent, mode) {
  if (!parent || !extraInheritance.has(mode)) return inherit(transform(x, y, rotation, sx, sy, shearX, shearY), parent, mode === "onlyTranslation");
  const origin = point(parent, x, y);
  if (mode === "noRotationOrReflection") {
    const { axes, angle } = rotationFreeBasis(parent);
    return inherit(transform(0, 0, rotation - angle, sx, sy, shearX, shearY), [...axes, ...origin], false);
  }
  const axes = scaleFreeBasis(parent, rotation, mode);
  return inherit(transform(0, 0, 0, sx, sy, shearX, shearY), [...axes, ...origin], false);
}

function readConstraints(source, bones, boneIndex, slots, slotIndex, skins) {
  const ordered = Array(constraintKinds.reduce((count, kind) => count + (source[kind]?.length ?? 0), 0));
  const named = Object.fromEntries(constraintKinds.map(kind => [kind, new Set()]));
  for (const kind of constraintKinds) {
    for (const definition of source[kind] ?? []) {
      const { name, order = 0 } = definition;
      const path = kind === "path";
      const targetSlot = path ? slotIndex.get(definition.target) : undefined;
      const target = path ? slots[targetSlot]?.bone : boneIndex.get(definition.target);
      const members = (definition.bones ?? []).map(name => boneIndex.get(name));
      if (!name || named[kind].has(name) || !Number.isInteger(order) || order < 0 || order >= ordered.length || ordered[order] ||
        target === undefined || !members.length || new Set(members).size !== members.length || members.some(index => index === undefined)) {
        throw new Error(`Invalid Spine ${kind} constraint: ${name}`);
      }
      if (kind === "transform" && definition.local) throw new Error("Unsupported Spine local transform constraint: " + name);
      if (kind === "ik" && (members.length > 2 || members.length === 2 && bones[members[1]].parent !== members[0])) {
        throw new Error("Invalid Spine IK bone chain: " + name);
      }
      const entry = { kind, definition, target, targetSlot, members };
      if (path) {
        const dependencies = new Set();
        for (const skin of skins.values()) for (const attachment of skin.get(definition.target)?.values() ?? []) {
          if (attachment.type !== "path") continue;
          if (!attachment.geometry.weights) dependencies.add(target);
          else for (const influences of attachment.geometry.weights) for (const { bone } of influences) dependencies.add(bone);
        }
        entry.dependencies = dependencies;
        entry.path = { ...definition, bones: members };
      } else if (kind === "transform") entry.mix = transformMix(definition);
      ordered[order] = entry;
      named[kind].add(name);
    }
  }
  return { ordered, named };
}

function activeSkinBones(bones, selectedBones) {
  const active = bones.map(bone => !bone.skin);
  for (const index of selectedBones) {
    for (let current = index; current !== undefined; current = bones[current].parent) active[current] = true;
  }
  return active;
}

function posePlanner(bones, ordered) {
  const children = bones.map(() => []);
  for (const [index, bone] of bones.entries()) if (bone.parent !== undefined) children[bone.parent].push(index);
  return (skin) => {
    const active = activeSkinBones(bones, skin?.bones ?? []);
    const current = new Set([...bones.keys()].filter(index => !active[index]));
    const stages = [];
    function ensure(index) {
      if (index === undefined || current.has(index)) return;
      ensure(bones[index].parent);
      stages.push(index);
      current.add(index);
    }
    function invalidate(index) {
      if (active[index] && current.delete(index)) for (const child of children[index]) invalidate(child);
    }
    for (const entry of ordered) {
      const { definition, kind, target, members } = entry;
      if (!active[target] || definition.skin && !skin?.constraints[kind].has(definition.name)) continue;
      if (kind === "path") for (const index of entry.dependencies) ensure(index);
      else ensure(target);
      for (const index of members) ensure(index);
      stages.push(entry);
      for (const index of members) for (const child of children[index]) invalidate(child);
      for (const index of members) current.add(index);
    }
    for (const index of bones.keys()) ensure(index);
    return { active, stages };
  };
}

function angleDelta(angle) {
  if (angle > Math.PI) return angle - Math.PI * 2;
  if (angle < -Math.PI) return angle + Math.PI * 2;
  return angle;
}

function mixWorldTransform(matrix, target, liveTarget, definition, mix) {
  const [rotation, mx, my, sx, sy, shear] = mix;
  const [ta, tb, tc, td] = target;
  const relative = definition.relative ?? false;
  const reflection = ta * td - tb * tc > 0 ? radians : -radians;
  const targetXAngle = Math.atan2(tc, ta);
  const targetYAngle = Math.atan2(td, tb);
  let [a, b, c, d, x, y] = matrix;
  if (rotation) {
    const rotate = angleDelta(targetXAngle - (relative ? 0 : Math.atan2(c, a)) + (definition.rotation ?? 0) * reflection) * rotation;
    const cos = Math.cos(rotate), sin = Math.sin(rotate);
    [a, b, c, d] = [a * cos - c * sin, b * cos - d * sin, a * sin + c * cos, b * sin + d * cos];
  }
  const [tx, ty] = point(liveTarget, definition.x ?? 0, definition.y ?? 0);
  x += (tx - (relative ? 0 : x)) * mx;
  y += (ty - (relative ? 0 : y)) * my;
  const scaleAxis = (length, targetLength, offset, amount) => {
    if (relative) return 1 + (targetLength - 1 + offset) * amount;
    return length ? 1 + (targetLength - length + offset) * amount / length : 0;
  };
  if (sx) {
    const scale = scaleAxis(Math.hypot(a, c), Math.hypot(ta, tc), definition.scaleX ?? 0, sx);
    a *= scale;
    c *= scale;
  }
  if (sy) {
    const scale = scaleAxis(Math.hypot(b, d), Math.hypot(tb, td), definition.scaleY ?? 0, sy);
    b *= scale;
    d *= scale;
  }
  if (shear > 0) {
    const vertical = Math.atan2(d, b);
    const opening = targetYAngle - targetXAngle;
    const difference = relative ? angleDelta(opening) - Math.PI / 2 : angleDelta(opening - (vertical - Math.atan2(c, a)));
    const angle = vertical + (difference + (definition.shearY ?? 0) * reflection) * shear;
    const length = Math.hypot(b, d);
    b = Math.cos(angle) * length;
    d = Math.sin(angle) * length;
  }
  return [a, b, c, d, x, y];
}

function appliedLocal(world, parent, mode, rotation) {
  let [aa, bb, cc, dd, x, y] = world;
  if (parent) {
    const [pa, pb, pc, pd, px, py] = parent;
    const determinant = pa * pd - pb * pc;
    if (determinant) {
      const inverseParent = [pd / determinant, -pb / determinant, -pc / determinant, pa / determinant, 0, 0];
      [x, y] = point(inverseParent, x - px, y - py);
      if (extraInheritance.has(mode)) {
        const [a, b, c, d] = mode === "noRotationOrReflection" ? rotationFreeBasis(parent).axes : scaleFreeBasis(parent, rotation, mode);
        const area = a * d - b * c;
        if (area) [inverseParent[0], inverseParent[1]] = [d / area, -b / area];
      }
      if (mode !== "onlyTranslation") [aa, bb, cc, dd] = inherit(world, inverseParent, false);
    }
  }
  const scaleX = Math.hypot(aa, cc);
  const area = aa * dd - bb * cc;
  const tilt = Math.atan2(aa * bb + cc * dd, area) / radians;
  if (!parent) return { x, y, rotation: Math.atan2(cc, aa) / radians, sx: scaleX, sy: Math.hypot(bb, dd), shearX: 0, shearY: tilt };
  if (scaleX <= .0001) return { x, y, rotation: 90 - Math.atan2(dd, bb) / radians, sx: 0, sy: Math.hypot(bb, dd), shearX: 0, shearY: 0 };
  return { x, y, rotation: Math.atan2(cc, aa) / radians, sx: scaleX, sy: area / scaleX, shearX: 0, shearY: -tilt };
}

function constrainedPose(local, bones, stages, attachments, animation, time) {
  const world = bones.map(() => zeroWorld);
  const rotations = local.map(entry => entry.rotation);
  for (const stage of stages) {
    if (typeof stage === "number") {
      const bone = bones[stage];
      world[stage] = worldBone(local[stage], world[bone.parent], bone.mode);
      continue;
    }
    const { kind, definition, mix, members, target } = stage;
    if (kind === "ik") {
      const sampled = ikSettings(definition, field(animation?.ik, definition.name), time);
      applySpineIK(world, local, bones, members, target, definition, sampled);
      continue;
    }
    if (kind === "path") {
      const attachment = attachments[stage.targetSlot];
      if (attachment?.type !== "path") continue;
      const sampled = pathSettings(definition, field(animation?.path, definition.name), time);
      const [mixRotate, mixX, mixY] = pathMix(sampled);
      if (!mixRotate && !mixX && !mixY) continue;
      const vertices = worldVertices(attachment, world[target], world, animation, time, true);
      applySpinePathConstraint(world, stage.path, { ...attachment.data, vertices }, bones, world[target], sampled);
    } else {
      const sampled = keyValues(field(animation?.transform, definition.name), time, transformMix, { absolute: true }) ?? mix;
      if (sampled.every(value => value === 0)) continue;
      const source = world[target];
      for (const index of members) world[index] = mixWorldTransform(world[index], source, world[target], definition, sampled);
    }
    for (const index of members) {
      const bone = bones[index];
      local[index] = appliedLocal(world[index], world[bone.parent], bone.mode, rotations[index]);
    }
  }
  return world;
}

function atlasPoint(region, x, y) {
  switch (region.rotation) {
    case 90: return [region.x + y, region.y + region.width - x];
    case 180: return [region.x + region.width - x, region.y + region.height - y];
    case 270: return [region.x + region.height - y, region.y + x];
    default: return [region.x + x, region.y + y];
  }
}

function regionGeometry(data, region) {
  const width = (data.width ?? region.originalWidth) / region.originalWidth;
  const height = (data.height ?? region.originalHeight) / region.originalHeight;
  const left = (region.left - region.originalWidth / 2) * width;
  const bottom = (region.bottom - region.originalHeight / 2) * height;
  const right = left + region.width * width, top = bottom + region.height * height;
  const matrix = transform(data.x ?? 0, data.y ?? 0, data.rotation ?? 0, data.scaleX ?? 1, data.scaleY ?? 1);
  return {
    positions: [[left, top], [right, top], [right, bottom], [left, bottom]].map(([x, y]) => point(matrix, x, y)),
    uv: [[0, 0], [region.width, 0], [region.width, region.height], [0, region.height]].map(([x, y]) => atlasPoint(region, x, y)),
    triangles: quadTriangles,
  };
}

function vertexGeometry(vertices, vertexCount, boneCount) {
  if (!Array.isArray(vertices) || !Number.isSafeInteger(vertexCount) || vertexCount < 1 ||
    vertexCount > vertices.length / 2 || !vertices.every(Number.isFinite)) {
    throw new Error("Invalid Spine attachment vertices.");
  }
  if (vertices.length === vertexCount * 2) {
    return { positions: Array.from({ length: vertexCount }, (_, i) => [vertices[2 * i], vertices[2 * i + 1]]), coordinates: vertices.length };
  }
  let cursor = 0, coordinates = 0;
  const weights = Array.from({ length: vertexCount }, () => {
    const count = vertices[cursor++];
    if (!Number.isInteger(count) || count < 1 || cursor + count * 4 > vertices.length) throw new Error("Invalid Spine mesh weights.");
    return Array.from({ length: count }, () => {
      const [bone, x, y, weight] = vertices.slice(cursor, cursor += 4);
      if (!Number.isInteger(bone) || bone < 0 || bone >= boneCount) throw new Error("Invalid Spine mesh bone.");
      const offset = coordinates;
      coordinates += 2;
      return { bone, x, y, weight, offset };
    });
  });
  if (cursor !== vertices.length) throw new Error("Invalid Spine mesh weight count.");
  return { weights, coordinates };
}

function meshGeometry(data, boneCount) {
  const { uvs, triangles, vertices } = data;
  if (!Array.isArray(uvs) || uvs.length % 2 || !uvs.every(Number.isFinite) ||
    !Array.isArray(triangles) || triangles.length % 3 ||
    triangles.some(index => !Number.isInteger(index) || index < 0 || index >= uvs.length / 2)) {
    throw new Error("Invalid Spine mesh geometry.");
  }
  const points = Array.from({ length: uvs.length / 2 }, (_, i) => [uvs[2 * i], uvs[2 * i + 1]]);
  return { ...vertexGeometry(vertices, points.length, boneCount), points, triangles };
}

function attachmentSkins(definitions, regions, boneCount) {
  const skins = new Map();
  for (const definition of definitions) {
    const assignments = new Map();
    for (const [slot, attachments] of Object.entries(definition.attachments ?? {})) {
      const names = new Map();
      for (const [name, data] of Object.entries(attachments)) {
        const type = data.type ?? "region";
        if (invisibleAttachments.has(type)) continue;
        const geometryOnly = type === "path" || type === "clipping";
        if (!geometryOnly && !["region", "mesh", "linkedmesh"].includes(type)) throw new Error("Unsupported Spine attachment: " + type);
        const region = geometryOnly ? null : regions.get(data.path ?? data.name ?? name);
        if (!geometryOnly && !region) throw new Error("Missing Spine atlas region: " + (data.path ?? data.name ?? name));
        names.set(name, { type, data, region, name, slot, skin: definition.name, color: rgba(data.color) });
      }
      assignments.set(slot, names);
    }
    skins.set(definition.name, assignments);
  }
  function prepare(attachment, trail = new Set()) {
    if (attachment.geometry) return attachment;
    if (trail.has(attachment)) throw new Error("Circular Spine linked mesh.");
    trail.add(attachment);
    const { type, data, region } = attachment;
    attachment.deformSource = attachment;
    if (type === "region") {
      attachment.geometry = regionGeometry(data, region);
      return attachment;
    }
    if (type === "path") {
      if (data.vertexCount % 3 || data.vertexCount < (data.closed ? 3 : 6)) throw new Error("Invalid Spine path vertices.");
      attachment.geometry = vertexGeometry(data.vertices, data.vertexCount, boneCount);
      return attachment;
    }
    if (type === "clipping") {
      if (data.vertexCount < 3) throw new Error("Invalid Spine clipping vertices.");
      attachment.geometry = vertexGeometry(data.vertices, data.vertexCount, boneCount);
      return attachment;
    }
    if (type === "linkedmesh") {
      const parent = skins.get(data.skin ?? "default")?.get(attachment.slot)?.get(data.parent);
      if (!parent || !["mesh", "linkedmesh"].includes(parent.type)) throw new Error("Missing Spine linked mesh parent: " + data.parent);
      prepare(parent, trail);
      attachment.mesh = parent.mesh;
      if (data.deform !== false) attachment.deformSource = parent.deformSource;
    } else attachment.mesh = meshGeometry(data, boneCount);
    const top = region.originalHeight - region.height - region.bottom;
    const uv = attachment.mesh.points.map(([u, v]) => atlasPoint(region, u * region.originalWidth - region.left, v * region.originalHeight - top));
    attachment.geometry = { ...attachment.mesh, uv };
    return attachment;
  }
  for (const assignments of skins.values()) {
    for (const names of assignments.values()) for (const attachment of names.values()) prepare(attachment);
  }
  return skins;
}

function duration(node, absolute) {
  if (!node || typeof node !== "object") return 0;
  if (Array.isArray(node)) return node.length ? keyTime(node.at(-1), absolute) : 0;
  return Math.max(0, ...Object.values(node).map(value => duration(value, absolute)));
}

function drawOrder(slots, frame, slotIndex) {
  if (!frame?.offsets?.length) return slots;
  const order = new Array(slots.length);
  const moved = new Set();
  for (const { slot, offset = 0 } of frame.offsets) {
    const index = slotIndex.get(slot), target = index + offset;
    if (!Number.isInteger(target) || target < 0 || target >= slots.length || order[target] || moved.has(index)) {
      throw new Error("Invalid Spine slot draw order.");
    }
    order[target] = slots[index];
    moved.add(index);
  }
  let index = 0;
  for (const [setup, slot] of slots.entries()) if (!moved.has(setup)) {
    while (order[index]) index++;
    order[index++] = slot;
  }
  return order;
}

function deformGeometry(attachment, animated, time, absolute) {
  const { slot, name, skin } = attachment.deformSource;
  const slots = field(absolute ? animated?.attachments : animated?.deform, skin);
  const timeline = field(field(slots, slot), name);
  const frames = absolute ? timeline?.deform : timeline;
  if (!frames) return undefined;
  const count = attachment.geometry.coordinates;
  const read = frame => Array.from({ length: count }, (_, i) => frame.vertices?.[i - (frame.offset ?? 0)] ?? 0);
  return keyValues(frames, time, read, { absolute, singleCurve: true });
}

function slotTint(slot, frames, time, absolute) {
  const [lightTimeline, readKey] = frames?.rgba2 ? [frames.rgba2, rgba2Key] : [frames?.rgb2, rgb2Key];
  const keys = keyValues(lightTimeline, time, readKey, { absolute });
  if (keys?.length === 7) return { light: keys.slice(0, 4), dark: keys.slice(4) };
  if (keys) return { light: [...keys.slice(0, 3), slot.color[3]], dark: keys.slice(3) };
  return { light: keyValues(frames?.rgba ?? frames?.color, time, colorKey, { absolute }) ?? slot.color, dark: slot.dark };
}

function worldVertices(attachment, bone, bones, animation, time, absolute) {
  const { positions, weights } = attachment.geometry;
  const deform = deformGeometry(attachment, animation, time, absolute);
  return weights ? weights.map(influences => {
    let x = 0, y = 0;
    for (const influence of influences) {
      const [wx, wy] = point(bones[influence.bone], influence.x + (deform?.[influence.offset] ?? 0),
        influence.y + (deform?.[influence.offset + 1] ?? 0));
      x += wx * influence.weight;
      y += wy * influence.weight;
    }
    return [x, y];
  }) : positions.map(([x, y], index) => point(bone, x + (deform?.[index * 2] ?? 0), y + (deform?.[index * 2 + 1] ?? 0)));
}

function drawMesh(attachment, bone, bones, animation, time, { light, dark }, blend, absolute) {
  const { page } = attachment.region;
  const { uv, triangles } = attachment.geometry;
  const world = worldVertices(attachment, bone, bones, animation, time, absolute);
  const [r, g, b, alpha] = light.map((value, index) => value * attachment.color[index]);
  return {
    page, vertices: world.map(([x, y], i) => [x, -y, ...uv[i]]), triangles, alpha,
    ...((r !== 1 || g !== 1 || b !== 1) && { color: [r, g, b] }),
    ...(dark?.some(value => value !== 0) && { dark }),
    ...(blend && blend !== "normal" && { blend }),
  };
}

export function readSpine(skeletonJSON, atlasText) {
  const source = typeof skeletonJSON === "string" ? JSON.parse(skeletonJSON.replace(/^\uFEFF/, "")) : skeletonJSON;
  const absolute = /^4\.2(?:\.|$)/.test(source?.skeleton?.spine);
  if ((!absolute && !/^3\.8(?:\.|$)/.test(source?.skeleton?.spine)) || !Array.isArray(source.bones)) {
    throw new Error("Only Spine 3.8 and 4.2 skeleton JSON is supported.");
  }
  if (source.physics?.length) throw new Error("Spine physics constraints are unsupported.");
  if (!absolute && ["ik", "path"].some(name => source[name]?.length)) throw new Error("Spine 3.8 IK and path constraints are unsupported.");
  if (!absolute && source.transform?.length) throw new Error("Spine 3.8 transform constraints are unsupported.");
  const { pages, premultipliedPages, regions } = parseAtlas(atlasText);
  const bones = [], boneIndex = new Map();
  for (const bone of source.bones) {
    const parent = boneIndex.get(bone.parent);
    if ((bone.parent !== undefined && parent === undefined) || boneIndex.has(bone.name)) {
      throw new Error("Invalid Spine bone hierarchy.");
    }
    const mode = absolute ? bone.inherit : bone.transform;
    if ((!absolute && bone.skin) || ![undefined, "normal", "onlyTranslation"].includes(mode) && !(absolute && extraInheritance.has(mode))) {
      throw new Error("Unsupported Spine bone inheritance.");
    }
    boneIndex.set(bone.name, bones.length);
    bones.push({ ...bone, parent, mode });
  }
  const slots = (source.slots ?? []).map(slot => {
    const bone = boneIndex.get(slot.bone);
    if (bone === undefined) throw new Error("Missing Spine slot bone: " + slot.bone);
    if ((!absolute && slot.dark) || ![undefined, "normal", "additive", "multiply", "screen"].includes(slot.blend)) {
      throw new Error("Unsupported Spine slot color or blend mode.");
    }
    return { ...slot, bone, color: rgba(slot.color), dark: slot.dark ? rgba(slot.dark).slice(0, 3) : undefined };
  });
  const slotIndex = new Map(slots.map((slot, index) => [slot.name, index]));
  const skins = attachmentSkins(source.skins ?? [], regions, bones.length);
  const { ordered: constraints, named } = readConstraints(source, bones, boneIndex, slots, slotIndex, skins);
  const skinState = new Map((source.skins ?? []).map(skin => {
    const bones = (skin.bones ?? []).map(name => boneIndex.get(name));
    const constraints = Object.fromEntries(constraintKinds.map(kind => [kind, new Set(skin[kind] ?? [])]));
    if (bones.some(index => index === undefined) || constraintKinds.some(kind => [...constraints[kind]].some(name => !named[kind].has(name)))) {
      throw new Error("Invalid Spine skin membership: " + skin.name);
    }
    return [skin.name, { bones, constraints }];
  }));
  const plan = posePlanner(bones, constraints);
  const plans = new Map();
  const animations = Object.fromEntries(Object.entries(source.animations ?? {}).map(([name, animation]) => {
    if (Object.keys(animation).some(key => !animationTimelines.has(key)) ||
      Object.values(animation.bones ?? {}).some(timelines => Object.keys(timelines).some(key => !boneTimelines.has(key))) ||
      Object.entries(animation.slots ?? {}).some(([slot, timelines]) => Object.keys(timelines).some(key => !slotTimelines.has(key) ||
        ((key === "rgba2" || key === "rgb2") && (!absolute || !slots[slotIndex.get(slot)]?.dark)))) ||
      constraintKinds.some(kind => Object.keys(animation[kind] ?? {}).some(key => !named[kind].has(key))) ||
      Object.values(animation.path ?? {}).some(timelines => Object.keys(timelines).some(key => !pathTimelines.has(key))) ||
      Object.values(animation.attachments ?? {}).some(skin => Object.values(skin).some(slot =>
        Object.values(slot).some(timelines => Object.keys(timelines).some(key => key !== "deform"))))) {
      throw new Error("Unsupported Spine animation timeline: " + name);
    }
    return [name, duration(animation, absolute)];
  }));
  const { x = 0, y = 0, width = 0, height = 0 } = source.skeleton;

  function sample({ animationName, skinName, time = 0 } = {}) {
    const animation = animationName ? field(source.animations, animationName) : undefined;
    const fallback = skins.get("default");
    const selected = skins.has(skinName) ? skinName : absolute || fallback ? undefined : skins.keys().next().value;
    const skin = skins.get(selected);
    const frameTime = Number.isFinite(time) ? Math.max(0, time) : 0;
    if (!plans.has(selected)) plans.set(selected, plan(skinState.get(selected)));
    const { stages, active } = plans.get(selected);
    const local = bones.map((bone, index) => {
      const frames = active[index] ? field(animation?.bones, bone.name) : undefined;
      const [turn = 0] = keyValues(frames?.rotate, frameTime, absolute ? rotate42Key : rotateKey, { angle: !absolute, absolute }) ?? [];
      const [moveX = 0, moveY = 0] = keyValues(frames?.translate, frameTime, translateKey, { absolute }) ?? [];
      const [scaleX = 1, scaleY = 1] = keyValues(frames?.scale, frameTime, scaleKey, { absolute }) ?? [];
      const [shearX = 0, shearY = 0] = keyValues(frames?.shear, frameTime, translateKey, { absolute }) ?? [];
      return { x: (bone.x ?? 0) + moveX, y: (bone.y ?? 0) + moveY, rotation: (bone.rotation ?? 0) + turn,
        sx: (bone.scaleX ?? 1) * scaleX, sy: (bone.scaleY ?? 1) * scaleY, shearX: (bone.shearX ?? 0) + shearX, shearY: (bone.shearY ?? 0) + shearY };
    });
    const slotTimelines = slots.map(slot => field(animation?.slots, slot.name));
    const attachments = slots.map((slot, slotPosition) => {
      if (!active[slot.bone]) return;
      const timeline = slotTimelines[slotPosition];
      const index = currentKey(timeline?.attachment, frameTime, absolute);
      const name = index < 0 ? slot.attachment : timeline.attachment[index].name;
      return skin?.get(slot.name)?.get(name) ?? fallback?.get(slot.name)?.get(name);
    });
    const poses = constrainedPose(local, bones, stages, attachments, animation, frameTime);
    const frames = animation?.drawOrder ?? animation?.draworder;
    const ordered = drawOrder(slots, frames?.[currentKey(frames, frameTime, absolute)], slotIndex);
    const result = [];
    let clip, clipEnd;
    for (const slot of ordered) {
      const index = slotIndex.get(slot.name);
      const attachment = attachments[index];
      if (attachment?.type === "clipping") {
        if (!clip) {
          clip = worldVertices(attachment, poses[slot.bone], poses, animation, frameTime, absolute).map(([x, y]) => [x, -y]);
          clipEnd = attachment.data.end;
        }
        continue;
      }
      if (attachment?.region) {
        const tint = slotTint(slot, slotTimelines[index], frameTime, absolute);
        const draw = drawMesh(attachment, poses[slot.bone], poses, animation, frameTime, tint, slot.blend, absolute);
        if (draw.alpha > 0) result.push(clip ? { ...draw, clip } : draw);
      }
      if (slot.name === clipEnd) clip = clipEnd = undefined;
    }
    return result;
  }

  return { animations, skins: [...skins.keys()], pages, premultipliedPages, bounds: { x, y: -(y + height), width, height }, sample };
}

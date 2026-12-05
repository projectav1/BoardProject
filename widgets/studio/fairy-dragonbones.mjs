const degree = Math.PI / 180;
const turn = Math.PI * 2;
const list = (value) => Array.isArray(value) ? value : [];
const finite = (value, fallback = 0) => Number.isFinite(value) ? value : fallback;
const clamp = (value, min = 0, max = 1) => Math.max(min, Math.min(max, value));
const mix = (from, to, ratio) => from + (to - from) * ratio;
const angle = (value) => ((value + Math.PI) % turn + turn) % turn - Math.PI;
const identity = [1, 0, 0, 1, 0, 0];
const quad = [0, 1, 2, 0, 2, 3];

function readTransform(value = {}) {
  const legacyRotation = finite(value.skY) * degree;
  const legacySkew = finite(value.skX) * degree - legacyRotation;
  const modern = value.rotate !== undefined || value.skew !== undefined;
  return [finite(value.x), finite(value.y), angle(modern ? finite(value.rotate) * degree : legacyRotation),
    modern ? angle(finite(value.skew) * degree) : legacySkew, finite(value.scX, 1), finite(value.scY, 1)];
}

function transformMatrix([x, y, rotate, skew, scaleX, scaleY]) {
  return [Math.cos(rotate) * scaleX, Math.sin(rotate) * scaleX,
    -Math.sin(rotate + skew) * scaleY, Math.cos(rotate + skew) * scaleY, x, y];
}

function concat(parent, local) {
  const [a, b, c, d, x, y] = parent;
  const [aa, bb, cc, dd, xx, yy] = local;
  return [a * aa + c * bb, b * aa + d * bb, a * cc + c * dd, b * cc + d * dd,
    a * xx + c * yy + x, b * xx + d * yy + y];
}

function inverse([a, b, c, d, x, y]) {
  const determinant = a * d - c * b;
  if (!determinant) return null;
  return [d / determinant, -b / determinant, -c / determinant, a / determinant,
    (c * y - d * x) / determinant, (b * x - a * y) / determinant];
}

function point([a, b, c, d, x, y], u, v) {
  return [a * u + c * v + x, b * u + d * v + y];
}

function boneMatrix(bone, local, parent) {
  if (!parent) return transformMatrix(local);
  const [x, y, rotation, skew, sx, sy] = local;
  const [a, b, c, d] = parent;
  const parentRotation = Math.atan2(b, a);
  const translation = bone.inheritTranslation === false ? [x, y] : point(parent, x, y);
  if (bone.inheritScale !== false) {
    const relative = bone.inheritRotation === false ? rotation - parentRotation : rotation;
    const world = concat(parent, transformMatrix([x, y, relative, skew, sx, sy]));
    world[4] = translation[0];
    world[5] = translation[1];
    return world;
  }
  if (bone.inheritRotation === false) return transformMatrix([...translation, rotation, skew, sx, sy]);
  const reflected = a * d - b * c < 0;
  return transformMatrix([...translation, parentRotation + (reflected ? -rotation : rotation),
    reflected && bone.inheritReflection !== false ? skew + Math.PI : skew, sx, sy]);
}

function cubic(t, start, a, b, end) {
  const s = 1 - t;
  return s ** 3 * start + 3 * s * s * t * a + 3 * s * t * t * b + t ** 3 * end;
}

function curveY(curve, x) {
  let index = 0;
  while (index + 8 < curve.length && curve[index + 6] < x) index += 6;
  const [x0, y0, x1, y1, x2, y2, x3, y3] = curve.slice(index, index + 8);
  let low = 0, high = 1, middle = .5;
  while (high - low > .0001) {
    middle = (low + high) / 2;
    if (cubic(middle, x0, x1, x2, x3) < x) low = middle;
    else high = middle;
  }
  return cubic(middle, y0, y1, y2, y3);
}

function ease(frame, ratio) {
  const curve = frame.raw.curve;
  if (Array.isArray(curve) && curve.length >= 4 && curve.every(Number.isFinite)) {
    if ((curve.length - 4) % 6 === 0) {
      const segments = frame.duration + 2;
      const step = ratio * segments;
      const index = Math.floor(step);
      const full = [0, 0, ...curve, 1, 1];
      const sample = (position) => position === 0 ? 0 : position >= segments ? 1 :
        Math.round(curveY(full, position / segments) * 10000) / 10000;
      return mix(sample(index), sample(index + 1), step - index);
    }
    if ((curve.length - 8) % 6 === 0) return curveY(curve, ratio);
  }
  const easing = frame.raw.tweenEasing;
  if (!Number.isFinite(easing) || easing === -2) return 0;
  if (easing < 0) return mix(ratio, ratio * ratio, -easing);
  if (easing <= 1) return mix(ratio, 1 - (1 - ratio) ** 2, easing);
  return mix(ratio, (1 - Math.cos(ratio * Math.PI)) / 2, easing - 1);
}

function frameTrack(frames, get, rotationIndex = -1) {
  let start = 0;
  let previous;
  return list(frames).map((raw) => {
    const duration = Math.max(0, finite(raw.duration, 1));
    const value = get(raw);
    if (previous && rotationIndex >= 0) {
      const rotation = value[rotationIndex], last = previous.value[rotationIndex];
      let wind = finite(previous.raw.clockwise ?? previous.raw.tweenRotate);
      if (wind && (wind > 0 ? rotation >= last : rotation <= last)) wind -= Math.sign(wind);
      value[rotationIndex] = previous.raw.clockwise || previous.raw.tweenRotate
        ? rotation + wind * turn : last + angle(rotation - last);
    }
    const key = { start, duration, raw, value };
    start += duration;
    previous = key;
    return key;
  });
}

function trackFrame(track, at) {
  let low = 0, high = track.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (track[middle].start <= at) low = middle;
    else high = middle - 1;
  }
  return low;
}

function sampleTrack(track, at, loop, rotateIndex = -1) {
  if (!track.length) return null;
  const index = trackFrame(track, at);
  const frame = track[index];
  const next = track[index + 1] ?? (loop && track.length > 1 ? track[0] : null);
  if (!next || !frame.duration || frame.start === at) return frame.value;
  const ratio = ease(frame, clamp((at - frame.start) / frame.duration));
  if (!ratio) return frame.value;
  return frame.value.map((value, axis) => {
    if (next === track[0] && axis === rotateIndex) return value + angle(next.value[axis] - value) * ratio;
    return mix(value, next.value[axis], ratio);
  });
}

function slotColor(frame) {
  const color = frame.value ?? frame.color ?? frame.colorTransform;
  return [finite(color?.aM, 100) / 100];
}

function timelineFrame(track, frames, at, loop) {
  const scale = finite(track?.scale, 1);
  const offset = finite(track?.offset) * frames;
  if (scale === 1 && offset === 0 || !(frames > 0)) return at;
  const shifted = scale ? at / scale + offset : offset;
  if (loop) return ((shifted % frames) + frames) % frames;
  if (shifted < 0 && shifted > -frames) return frames + shifted;
  return clamp(shifted, 0, frames);
}

function compileAnimation(raw, rate) {
  const bones = new Map(list(raw.bone).map((bone) => [bone.name, {
    clock: bone,
    all: frameTrack(bone.frame, (frame) => readTransform(frame.transform), 2),
    position: frameTrack(bone.translateFrame, ({ x, y }) => [finite(x), finite(y)]),
    angle: frameTrack(bone.rotateFrame, ({ rotate, skew }) => [angle(finite(rotate) * degree), finite(skew) * degree], 0),
    scale: frameTrack(bone.scaleFrame, ({ x, y }) => [finite(x, 1), finite(y, 1)]),
  }]));
  const slots = new Map(list(raw.slot).map((slot) => [slot.name, {
    clock: slot,
    display: frameTrack(slot.displayFrame ?? slot.frame, (frame) => [finite(frame.value ?? frame.displayIndex)]),
    color: frameTrack(slot.colorFrame ?? (list(slot.frame).some((i) => i.color || i.colorTransform) ? slot.frame : []), slotColor),
  }]));
  const constraints = new Map(list(raw.ik).map((constraint) =>
    [constraint.name, frameTrack(constraint.frame, ({ weight }) => [finite(weight, 1)])]));
  const frames = Math.max(1, Math.trunc(finite(raw.duration, 1)));
  return { raw, frames, rate, bones, slots, constraints, order: frameTrack(raw.zOrder?.frame, (frame) => list(frame.zOrder)) };
}

function poseOf(bone, track, at, loop) {
  const bind = readTransform(bone.transform);
  if (!track) return bind;
  const all = sampleTrack(track.all, at, loop, 2) ?? [0, 0, 0, 0, 1, 1];
  const position = sampleTrack(track.position, at, loop) ?? all.slice(0, 2);
  const rotation = sampleTrack(track.angle, at, loop, 0) ?? all.slice(2, 4);
  const scale = sampleTrack(track.scale, at, loop) ?? all.slice(4, 6);
  return [bind[0] + position[0], bind[1] + position[1], bind[2] + rotation[0], bind[3] + rotation[1],
    bind[4] * scale[0], bind[5] * scale[1]];
}

function atlasRegions(data) {
  const source = data?.TextureAtlas ?? data?.textureAtlas ?? data;
  const sheets = Array.isArray(source) ? source : [source];
  const pages = new Set();
  const regions = new Map();
  for (const atlas of sheets) {
    const page = atlas?.imagePath || atlas?.name;
    if (typeof page !== "string" || !page) continue;
    pages.add(page);
    for (const region of list(atlas.SubTexture)) {
      if (typeof region?.name !== "string" || !(region.width > 0 && region.height > 0) || regions.has(region.name)) continue;
      regions.set(region.name, { ...region, page, scale: finite(atlas.scale, 1) > 0 ? 1 / finite(atlas.scale, 1) : 1 });
    }
  }
  return { regions, pages: [...pages] };
}

function textureVertex(region, x, y, u, v) {
  if (region.rotated === true || region.rotated === 1 || region.rotated === "true") {
    return [x, y, finite(region.x) + (1 - v) * region.width, finite(region.y) + u * region.height];
  }
  return [x, y, finite(region.x) + u * region.width, finite(region.y) + v * region.height];
}

function imageVertices(region, display, world) {
  const rotated = region.rotated === true || region.rotated === 1 || region.rotated === "true";
  const width = rotated ? region.height : region.width;
  const height = rotated ? region.width : region.height;
  const originX = finite(region.frameX) + finite(display.pivot?.x, display.pivot ? 0 : 0.5) * finite(region.frameWidth, width);
  const originY = finite(region.frameY) + finite(display.pivot?.y, display.pivot ? 0 : 0.5) * finite(region.frameHeight, height);
  return [[0, 0], [1, 0], [1, 1], [0, 1]].map(([u, v]) => {
    const [x, y] = point(world, (u * width - originX) * region.scale, (v * height - originY) * region.scale);
    return textureVertex(region, x, y, u, v);
  });
}

function meshWeights(display, vertices) {
  if (!Array.isArray(display.weights)) return null;
  const slot = list(display.slotPose);
  const bones = list(display.bonePose);
  if (slot.length !== 6 || !slot.every(Number.isFinite)) return null;
  const bind = new Map();
  for (let index = 0; index + 6 < bones.length; index += 7) {
    const values = bones.slice(index + 1, index + 7);
    if (values.every(Number.isFinite)) bind.set(bones[index], inverse(values));
  }
  const weights = [];
  let cursor = 0;
  for (let index = 0; index < vertices.length; index += 2) {
    const count = display.weights[cursor++];
    if (!Number.isInteger(count) || count < 1 || cursor + count * 2 > display.weights.length) return null;
    const p = point(slot, vertices[index], vertices[index + 1]);
    const influences = [];
    for (let j = 0; j < count; j++) {
      const bone = display.weights[cursor++], weight = display.weights[cursor++];
      const inverseBind = bind.get(bone);
      if (!inverseBind || !Number.isFinite(weight)) return null;
      influences.push({ bone, weight, position: point(inverseBind, ...p), matrix: concat(inverseBind, slot) });
    }
    weights.push(influences);
  }
  return weights;
}

function meshVertices(mesh, region, world, boneMatrices, deform) {
  return mesh.vertices.map((vertex, index) => {
    const dx = finite(deform?.[2 * index]), dy = finite(deform?.[2 * index + 1]);
    const influences = mesh.weights?.[index];
    let position;
    if (influences?.every(({ bone }) => boneMatrices[bone])) {
      position = [0, 0];
      for (const { bone, weight, position: [bx, by], matrix: [a, b, c, d] } of influences) {
        const [x, y] = point(boneMatrices[bone], bx + a * dx + c * dy, by + b * dx + d * dy);
        position[0] += x * weight;
        position[1] += y * weight;
      }
    } else position = point(world, vertex[0] + dx, vertex[1] + dy);
    return textureVertex(region, ...position, vertex[2], vertex[3]);
  });
}

function createMesh(display) {
  const values = list(display?.vertices), uv = list(display?.uvs), triangles = list(display?.triangles);
  if (values.length < 6 || values.length % 2 || uv.length !== values.length || triangles.length < 3 || triangles.length % 3 ||
      !values.every(Number.isFinite) || !uv.every(Number.isFinite) ||
      !triangles.every((index) => Number.isInteger(index) && index >= 0 && index < values.length / 2)) return null;
  const vertices = [];
  for (let index = 0; index < values.length; index += 2) vertices.push([values[index], values[index + 1], uv[index], uv[index + 1]]);
  return { vertices, triangles, weights: meshWeights(display, values) };
}

function orderedSlots(slots, offsets) {
  if (!offsets?.length || offsets.length % 2) return slots;
  const result = Array(slots.length).fill(-1);
  const used = new Set();
  for (let index = 0; index < offsets.length; index += 2) {
    const original = offsets[index], target = original + offsets[index + 1];
    if (!Number.isInteger(original) || !Number.isInteger(target) ||
        !slots[original] || result[target] !== -1 || used.has(original)) return slots;
    result[target] = original;
    used.add(original);
  }
  const remaining = slots.map((_, index) => index).filter((index) => !used.has(index));
  let cursor = 0;
  return result.map((index) => slots[index < 0 ? remaining[cursor++] : index]);
}

const skinKey = (name) => name || "default";
const isMesh = (display) => display.type === "mesh" || display.type === 2;
const isImage = (display) => display.type === undefined || display.type === "image" || display.type === 0;
const isArmature = (display) => display.type === "armature" || display.type === 1;

function compileArmature(raw, fallbackRate) {
  const rate = raw.frameRate > 0 && Number.isFinite(raw.frameRate) ? raw.frameRate : Math.max(1, fallbackRate || 24);
  const skins = new Map(list(raw.skin).map((skin) => [skinKey(skin.name),
    new Map(list(skin.slot).map((slot) => [slot.name, list(slot.display)]))]));
  const animations = new Map(list(raw.animation).filter((animation) => typeof animation?.name === "string")
    .map((animation) => [animation.name, compileAnimation(animation, rate)]));
  return { raw, rate, skins, animations, fallbackSkin: skins.get("default") ?? skins.values().next().value, meshes: new WeakMap() };
}

function turnMatrix([a, b, c, d, x, y], delta, translation = [x, y]) {
  const cosine = Math.cos(delta), sine = Math.sin(delta);
  return [a * cosine - b * sine, a * sine + b * cosine, c * cosine - d * sine, c * sine + d * cosine, ...translation];
}

function applyIk(constraint, track, at, loop, resolve, byName, overrides) {
  const goal = resolve(constraint.target), lead = resolve(constraint.bone);
  if (!goal || !lead) return;
  const active = track?.[trackFrame(track, at)];
  const bendPositive = (active?.raw.bendPositive ?? constraint.bendPositive) !== false;
  const weight = clamp(track ? sampleTrack(track, at, loop)?.[0] ?? 1 : finite(constraint.weight, 1));
  if (!weight) return;
  const facing = Math.atan2(lead[1], lead[0]);
  const bone = byName.get(constraint.bone);
  const upper = constraint.chain > 0 ? resolve(bone.parent) : null;
  if (!upper) {
    const desired = Math.atan2(goal[5] - lead[5], goal[4] - lead[4]);
    overrides.set(bone.name, turnMatrix(lead, angle(desired - facing) * weight));
    return;
  }
  const [ux, uy] = upper.slice(4);
  const headAngle = Math.atan2(lead[5] - uy, lead[4] - ux);
  const targetAngle = Math.atan2(goal[5] - uy, goal[4] - ux);
  const upperLength = Math.hypot(lead[4] - ux, lead[5] - uy);
  const lowerLength = Math.hypot(lead[0], lead[1]) * finite(bone.length);
  const targetDistance = Math.hypot(goal[4] - ux, goal[5] - uy);
  let jointAngle = targetAngle;
  if (Math.abs(upperLength - lowerLength) < targetDistance && targetDistance < upperLength + lowerLength) {
    const ancestor = resolve(byName.get(bone.parent)?.parent);
    const mirrored = ancestor && ancestor[0] * ancestor[3] - ancestor[1] * ancestor[2] < 0;
    const cosine = (upperLength ** 2 + targetDistance ** 2 - lowerLength ** 2) / (2 * upperLength * targetDistance);
    jointAngle += Math.acos(clamp(cosine, -1, 1)) * (Boolean(mirrored) === bendPositive ? 1 : -1);
  } else if (targetDistance < upperLength + lowerLength && upperLength < lowerLength) {
    jointAngle += Math.PI;
  }
  const jointTurn = angle(jointAngle - headAngle);
  const nextAngle = headAngle + jointTurn * weight;
  const elbow = [ux + Math.cos(nextAngle) * upperLength, uy + Math.sin(nextAngle) * upperLength];
  const targetFacing = Math.atan2(goal[5] - elbow[1], goal[4] - elbow[0]);
  overrides.set(bone.parent, turnMatrix(upper, jointTurn * weight));
  overrides.set(bone.name, turnMatrix(lead, (jointTurn + angle(targetFacing - jointTurn - facing)) * weight, elbow));
}

function absoluteBones(armature, anim, at, loop) {
  const source = list(armature.raw.bone);
  const byName = new Map(source.filter((bone) => bone?.name).map((bone) => [bone.name, bone]));
  const matrices = new Map();
  const overrides = new Map();
  const visiting = new Set();
  const resolve = (name) => {
    if (overrides.has(name)) {
      const matrix = overrides.get(name);
      matrices.set(name, matrix);
      return matrix;
    }
    if (matrices.has(name)) return matrices.get(name);
    const bone = byName.get(name);
    if (!bone || visiting.has(name)) return null;
    visiting.add(name);
    const parent = resolve(bone.parent);
    const track = anim?.bones.get(name);
    const matrix = boneMatrix(bone, poseOf(bone, track, timelineFrame(track?.clock, anim?.frames, at, loop), loop), parent);
    matrices.set(name, matrix);
    visiting.delete(name);
    return matrix;
  };
  for (const constraint of list(armature.raw.ik).slice().sort((a, b) => finite(a.order) - finite(b.order))) {
    const track = anim?.constraints.get(constraint.name ?? constraint.bone);
    applyIk(constraint, track, at, loop, resolve, byName, overrides);
    matrices.clear();
  }
  const indexed = source.map((bone) => resolve(bone?.name));
  return { matrices, indexed };
}

function deformOf(anim, skin, slot, display, at, loop) {
  const deformation = list(anim?.raw.ffd).find((item) =>
    skinKey(item.skin) === skin && item.slot === slot && item.name === display.name);
  if (!deformation) return null;
  const length = list(display.vertices).length;
  const track = frameTrack(deformation.frame, (raw) => {
    const offset = Math.max(0, finite(raw.offset));
    return Array.from({ length }, (_, index) => finite(raw.vertices?.[index - offset]));
  });
  return sampleTrack(track, timelineFrame(deformation, anim.frames, at, loop), loop);
}

function sampleArmature(armature, armatures, regions, { animationName, skinName, time, loop }, parent, opacity, ancestry) {
  const clip = armature.animations.get(animationName);
  const frame = Math.max(0, finite(time)) * armature.rate;
  const at = clip?.frames > 0 ? (loop ? frame % clip.frames : Math.min(frame, clip.frames)) : 0;
  const { matrices, indexed } = absoluteBones(armature, clip, at, loop);
  const active = armature.skins.get(skinName) ?? armature.fallbackSkin;
  const orderAt = timelineFrame(clip?.raw.zOrder, clip?.frames, at, loop);
  const orderOffsets = clip?.order.length ? clip.order[trackFrame(clip.order, orderAt)].value : null;
  const attachments = [];
  for (const slot of orderedSlots(list(armature.raw.slot), orderOffsets)) {
    const slotTrack = clip?.slots.get(slot.name);
    const slotAt = timelineFrame(slotTrack?.clock, clip?.frames, at, loop);
    const index = slotTrack?.display.length ? slotTrack.display[trackFrame(slotTrack.display, slotAt)].value[0] : finite(slot.displayIndex);
    const displays = active?.get(slot.name) ?? armature.fallbackSkin?.get(slot.name);
    if (!displays?.length || index < 0) continue;
    const display = displays[Math.trunc(index)];
    const bone = matrices.get(slot.parent);
    if (!display || !bone) continue;
    const alpha = clamp((slotTrack ? sampleTrack(slotTrack.color, slotAt, loop)?.[0] : undefined) ?? slotColor(slot)[0]) * opacity;
    const world = concat(bone, transformMatrix(readTransform(display.transform)));
    if (isArmature(display)) {
      const child = armatures.get(display.path || display.name);
      if (child && !ancestry.has(child) && ancestry.size < 16) {
        const first = list(child.raw.defaultActions)[0];
        const childAnimation = child.animations.has(animationName) ? animationName : first?.gotoAndPlay ?? first?.name;
        attachments.push(...sampleArmature(child, armatures, regions, { animationName: childAnimation, skinName, time, loop },
          concat(parent, world), alpha, new Set([...ancestry, child])));
      }
      continue;
    }
    const region = regions.get(display.path || display.name);
    if (!region) continue;
    let vertices, triangles;
    if (isMesh(display)) {
      const geometry = display.share ? displays.find((item) => item?.name === display.share) : display;
      if (!geometry) continue;
      if (!armature.meshes.has(geometry)) armature.meshes.set(geometry, createMesh(geometry));
      const mesh = armature.meshes.get(geometry);
      if (!mesh) continue;
      vertices = meshVertices(mesh, region, world, indexed, deformOf(clip, skinKey(skinName), slot.name, geometry, at, loop));
      triangles = mesh.triangles;
    } else if (isImage(display)) {
      vertices = imageVertices(region, display, world);
      triangles = quad;
    } else continue;
    if (parent !== identity) vertices = vertices.map(([x, y, u, v]) => [...point(parent, x, y), u, v]);
    attachments.push({ page: region.page, vertices, triangles: triangles.slice(), ...(alpha !== 1 ? { alpha } : {}) });
  }
  return attachments;
}

/** Read the first DragonBones JSON armature and sample atlas-mapped vertices in y-down coordinates. */
export function readDragonBones(skeleton, atlas) {
  if (skeleton?.isGlobal === true || skeleton?.isGlobal === 1 || skeleton?.isGlobal === "1") {
    throw new Error("DragonBones global bind poses are unsupported");
  }
  const armatures = new Map(list(skeleton?.armature).filter((raw) => raw && typeof raw.name === "string")
    .map((raw) => [raw.name, compileArmature(raw, finite(skeleton.frameRate, 24))]));
  const armature = armatures.values().next().value;
  if (!armature) throw new Error("DragonBones JSON has no armature");
  const { regions, pages } = atlasRegions(atlas ?? skeleton.textureAtlas);
  if (!regions.size) throw new Error("DragonBones JSON has no texture regions");
  return {
    frameRate: armature.rate,
    pages,
    ...(armature.raw.aabb ? { bounds: { ...armature.raw.aabb } } : {}),
    animations: Object.fromEntries([...armature.animations].map(([name, clip]) => [name, clip.frames / clip.rate])),
    skins: [...armature.skins.keys()],
    sample: (options = {}) => sampleArmature(armature, armatures, regions, options, identity, 1, new Set([armature])),
  };
}

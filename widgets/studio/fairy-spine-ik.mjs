const radians = Math.PI / 180;
const identity = [1, 0, 0, 1, 0, 0];

function mode(bone) {
  return bone.mode ?? bone.inherit ?? "normal";
}

function toLocal([a, b, c, d, x, y], [targetX, targetY]) {
  const determinant = a * d - b * c;
  if (!determinant) return null;
  const dx = targetX - x, dy = targetY - y;
  return [(d * dx - b * dy) / determinant, (a * dy - c * dx) / determinant];
}

function toWorld({ x, y, rotation, sx, sy, shearX, shearY }, parent, translationOnly = false) {
  const horizontal = (rotation + shearX) * radians;
  const vertical = (rotation + shearY + 90) * radians;
  const a = Math.cos(horizontal) * sx, b = Math.cos(vertical) * sy;
  const c = Math.sin(horizontal) * sx, d = Math.sin(vertical) * sy;
  const [pa, pb, pc, pd, px, py] = parent;
  const tx = pa * x + pb * y + px, ty = pc * x + pd * y + py;
  return translationOnly ? [a, b, c, d, tx, ty] :
    [pa * a + pb * c, pa * b + pb * d, pc * a + pd * c, pc * b + pd * d, tx, ty];
}

function mixRotation(current, desired, mix) {
  let difference = (desired - current) % 360;
  if (difference > 180) difference -= 360;
  if (difference < -180) difference += 360;
  return current + difference * mix;
}

function aimBone(world, local, bones, member, target, definition, values, mix) {
  const bone = bones[member];
  const inherit = mode(bone);
  const name = definition.name ?? member;
  if (inherit !== "normal" && inherit !== "onlyTranslation") {
    throw new Error("Unsupported Spine one-bone IK inheritance: " + name);
  }
  const translationOnly = inherit === "onlyTranslation";
  const parent = world[bone.parent] ?? identity;
  const applied = local[member];
  const destination = translationOnly ? target : toLocal(parent, target);
  if (!destination) throw new Error("Unsupported singular Spine IK ancestor transform: " + name);
  const [x, y] = translationOnly ? world[member].slice(4) : [applied.x, applied.y];
  const dx = destination[0] - x, dy = destination[1] - y;
  const { rotation, sx, sy, shearX } = applied;
  const aim = Math.atan2(dy, dx) / radians - shearX - (sx < 0 ? 180 : 0);
  const distance = Math.hypot(dx, dy), length = (bone.length ?? 0) * sx;
  const scale = length > 0 && (values.compress && distance < length || values.stretch && distance > length)
    ? 1 + (distance / length - 1) * mix : 1;
  const next = { ...applied, rotation: mixRotation(rotation, aim, mix), sx: sx * scale, sy: definition.uniform ? sy * scale : sy };
  local[member] = next;
  world[member] = toWorld(next, parent, translationOnly);
}

function ellipseBend(firstLength, xRadius, yRadius, distanceSquared, direction) {
  // A scaled second link traces an ellipse. Its distance from the first pivot
  // is quadratic in the cosine of the bend parameter.
  const quadratic = xRadius ** 2 - yRadius ** 2;
  const linear = 2 * firstLength * xRadius;
  const constant = firstLength ** 2 + yRadius ** 2;
  const discriminant = linear ** 2 - 4 * quadratic * (constant - distanceSquared);
  let cosine;
  if (discriminant >= 0) {
    const denominator = -linear - Math.sqrt(discriminant);
    const near = 2 * (constant - distanceSquared) / denominator;
    const far = denominator / (2 * quadratic);
    if (Math.abs(near) <= 1) cosine = near;
    else if (Math.abs(far) <= 1) cosine = far;
  }
  if (cosine === undefined) {
    const extrema = [-1, 1];
    const vertex = -linear / (2 * quadratic);
    if (Math.abs(vertex) < 1) extrema.push(vertex);
    const error = (point) => Math.abs(constant + linear * point + quadratic * point ** 2 - distanceSquared);
    cosine = extrema.reduce((best, point) => error(point) < error(best) ? point : best);
  }
  return [xRadius * cosine, yRadius * Math.sqrt(Math.max(0, 1 - cosine ** 2)) * direction];
}

function aimChain(world, local, bones, [upper, lower], target, definition, values, mix) {
  const first = bones[upper], second = bones[lower];
  const name = definition.name ?? upper;
  if (second.parent !== upper || mode(first) !== "normal" || mode(second) !== "normal") {
    throw new Error("Unsupported Spine two-bone IK chain: " + name);
  }
  const parent = world[first.parent] ?? identity;
  const destination = toLocal(parent, target);
  if (!destination) throw new Error("Unsupported singular Spine IK ancestor transform: " + name);
  const a = local[upper], b = local[lower];
  const sx = Math.abs(a.sx), sy = Math.abs(a.sy);
  const uniform = Math.abs(sx - sy) <= 0.0001;
  if (!sx || !sy) throw new Error("Unsupported zero Spine two-bone IK scale: " + name);
  const childY = !uniform || values.stretch ? 0 : b.y;
  const jointX = b.x * a.sx, jointY = childY * a.sy;
  const shearX = a.shearX * radians, shearY = a.shearY * radians;
  const firstLength = Math.hypot(jointX * Math.cos(shearX) - jointY * Math.sin(shearY),
    jointX * Math.sin(shearX) + jointY * Math.cos(shearY));
  const rawLength = (second.length ?? 0) * Math.abs(b.sx);
  const secondLength = rawLength * sx;
  if (firstLength < 0.0001) {
    aimBone(world, local, bones, upper, target, definition, { stretch: values.stretch }, mix);
    local[lower] = { ...b, y: childY, rotation: 0 };
    world[lower] = toWorld(local[lower], world[upper]);
    return;
  }
  const dx = destination[0] - a.x, dy = destination[1] - a.y;
  const distanceSquared = dx * dx + dy * dy;
  const distance = Math.sqrt(distanceSquared);
  const reach = firstLength + secondLength;
  const softness = (values.softness ?? 0) * sx * (Math.abs(b.sx) + 1) / 2;
  let solveDistanceSquared = distanceSquared;
  let direction = Math.atan2(dy, dx);
  if (softness > 0 && distance > reach - softness) {
    // The endpoint slows from full speed to rest over the two softness spans.
    const excess = Math.min(2 * softness, distance - reach + softness);
    const endpoint = reach - softness + excess - excess ** 2 / (4 * softness);
    solveDistanceSquared = endpoint ** 2;
    if (endpoint < 0 && distance) direction = Math.atan2(-dy, -dx);
  }

  const bendDirection = values.bendPositive === false ? -1 : 1;
  let linkX, linkY, linkAngle;
  if (uniform || !rawLength) {
    const cosine = secondLength ? (solveDistanceSquared - firstLength ** 2 - secondLength ** 2) / (2 * firstLength * secondLength)
      : Math.sign(distance - firstLength);
    linkAngle = Math.acos(Math.max(-1, Math.min(1, cosine))) * bendDirection;
    linkX = secondLength * Math.cos(linkAngle);
    linkY = secondLength * Math.sin(linkAngle);
  } else {
    [linkX, linkY] = ellipseBend(firstLength, secondLength, rawLength * sy, solveDistanceSquared, bendDirection);
    linkAngle = Math.atan2(linkY, linkX);
  }
  const aim = direction - Math.atan2(linkY, firstLength + linkX);
  const jointAngle = Math.atan2(jointY, jointX);
  const tipAngle = jointAngle + linkAngle;
  const upperRotation = (aim - jointAngle) / radians;
  const reflection = Math.sign(a.sx * a.sy);
  const lowerRotation = Math.atan2(Math.sin(tipAngle) / a.sy, Math.cos(tipAngle) / a.sx) / radians -
    b.shearX * reflection - (b.sx < 0 ? 180 : 0);
  const stretch = uniform && values.stretch && softness <= 0 && distance > reach ? 1 + (distance / reach - 1) * mix : 1;
  local[upper] = { ...a, rotation: mixRotation(a.rotation, upperRotation, mix),
    sx: a.sx * stretch, sy: definition.uniform ? a.sy * stretch : a.sy, shearX: 0, shearY: 0 };
  local[lower] = { ...b, y: childY, rotation: mixRotation(b.rotation, lowerRotation, mix) };
  world[upper] = toWorld(local[upper], parent);
  world[lower] = toWorld(local[lower], world[upper]);
}

// Matrices use Spine's row order. The scheduler supplies already applied bone
// transforms and recomputes unconstrained descendants after the constraint.
export function applySpineIK(world, local, bones, members, target, definition, values = definition) {
  const mix = values.mix ?? 1;
  if (!mix) return;
  const position = world[target].slice(4);
  if (members.length === 1) aimBone(world, local, bones, members[0], position, definition, values, mix);
  else if (members.length === 2) aimChain(world, local, bones, members, position, definition, values, mix);
  else throw new Error("Unsupported Spine IK bone count: " + definition.name);
}

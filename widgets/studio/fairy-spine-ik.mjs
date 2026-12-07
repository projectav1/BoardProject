import { point, radians, worldBone } from "./fairy-spine-bone.mjs";

const identity = [1, 0, 0, 1, 0, 0];

function mode(bone) {
  return bone.mode ?? bone.inherit ?? "normal";
}

function toLocal([a, b, c, d, x, y], [targetX, targetY]) {
  const determinant = a * d - b * c;
  if (Math.abs(determinant) <= .0001) return null;
  const dx = targetX - x, dy = targetY - y;
  const inverse = 1 / determinant;
  return [(d * dx - b * dy) * inverse, (a * dy - c * dx) * inverse];
}

function mixRotation(current, desired, mix) {
  let difference = desired - current;
  if (difference > 180) difference -= 360;
  if (difference < -180) difference += 360;
  return current + difference * mix;
}

function aimBone(world, local, bones, member, target, values, mix, uniform, angleUnit) {
  const bone = bones[member];
  const inherit = mode(bone);
  const parent = world[bone.parent] ?? identity;
  const applied = local[member];
  const translationOnly = inherit === "onlyTranslation";
  const scaleFree = inherit === "noScale" || inherit === "noScaleOrReflection";
  let basis = parent, aimOffset = 0;
  if (inherit === "noRotationOrReflection") {
    const [a, b, c, d, x, y] = parent;
    // The aiming basis keeps the parent X axis and constructs a perpendicular Y axis.
    const height = Math.abs(a * d - b * c) / Math.max(.0001, a * a + c * c);
    basis = [a, -c * height, c, a * height, x, y];
    aimOffset = Math.atan2(c, a) / angleUnit;
  }
  const localTarget = translationOnly ? null : toLocal(basis, target);
  const wx = target[0] - world[member][4], wy = target[1] - world[member][5];
  const dx = translationOnly ? wx : localTarget ? localTarget[0] - applied.x : 0;
  const dy = translationOnly ? wy : localTarget ? localTarget[1] - applied.y : 0;
  const { rotation, sx, sy, shearX } = applied;
  const aim = Math.atan2(dy, dx) / angleUnit + aimOffset - shearX + (sx < 0 ? 180 : 0);
  const length = (bone.length ?? 0) * sx;
  let scale = 1;
  if (length > .0001 && (values.compress || values.stretch)) {
    const distance = scaleFree ? Math.hypot(wx, wy) : Math.hypot(dx, dy);
    if (values.compress && distance < length || values.stretch && distance > length) scale += (distance / length - 1) * mix;
  }
  const next = { ...applied, rotation: mixRotation(rotation, aim, mix), sx: sx * scale, sy: uniform ? sy * scale : sy };
  local[member] = next;
  world[member] = worldBone(next, parent, inherit, angleUnit);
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

function collapsedEllipse(firstLength, xRadius, yRadius, distanceSquared, direction, halfTurn) {
  let reachX = firstLength;
  if (xRadius) {
    // A horizontal ellipse has two possible projections on the target circle.
    const radiusSquared = xRadius * xRadius;
    const scaledDistance = radiusSquared * distanceSquared;
    const root = Math.sqrt(4 * radiusSquared * scaledDistance) / 2;
    const outward = root / radiusSquared, inward = -scaledDistance / root;
    reachX = Math.abs(outward) < Math.abs(inward) ? outward : inward;
  }
  const remaining = distanceSquared - reachX * reachX;
  if (remaining >= 0) {
    const reachY = Math.sqrt(remaining) * direction;
    const horizontal = (reachX - firstLength) / xRadius, vertical = reachY / yRadius;
    let angle = Math.atan2(vertical, horizontal);
    // The collapsed axis can leave the local angle undefined even when the position is finite.
    if (!Number.isFinite(angle)) angle = xRadius ? Math.acos(Math.max(-1, Math.min(1, horizontal))) * direction
      : Math.asin(Math.max(-1, Math.min(1, vertical)));
    return [reachX, reachY, angle];
  }
  const foldsThroughOrigin = xRadius > firstLength;
  const minAngle = foldsThroughOrigin ? Math.acos(-firstLength / xRadius) : halfTurn;
  const minX = foldsThroughOrigin ? firstLength + xRadius * Math.cos(minAngle) : firstLength - xRadius;
  const maxX = firstLength + xRadius;
  return distanceSquared <= (minX * minX + maxX * maxX + yRadius * yRadius) / 2
    ? [minX, 0 * direction, minAngle * direction]
    : [maxX, yRadius * direction, yRadius ? Math.PI / 2 * direction : 0];
}

function aimChain(world, local, bones, [upper, lower], target, definition, values, mix, angleUnit) {
  const first = bones[upper], second = bones[lower];
  const name = definition.name ?? upper;
  if (second.parent !== upper) throw new Error("Unsupported Spine two-bone IK chain: " + name);
  if (mode(first) !== "normal" || mode(second) !== "normal") return;
  const parent = world[first.parent] ?? identity;
  const a = local[upper], b = local[lower];
  const sx = Math.abs(a.sx), sy = Math.abs(a.sy);
  const uniform = Math.abs(sx - sy) <= 0.0001;
  const childY = !uniform || values.stretch ? 0 : b.y;
  // A singular ancestor maps both the joint and the target to the ancestor origin.
  const joint = toLocal(parent, point(world[upper], b.x, childY)) ?? [0, 0];
  const firstX = joint[0] - a.x, firstY = joint[1] - a.y;
  const firstLength = Math.sqrt(firstX * firstX + firstY * firstY);
  const rawLength = (second.length ?? 0) * Math.abs(b.sx);
  const secondLength = rawLength * sx;
  if (firstLength < 0.0001) {
    aimBone(world, local, bones, upper, target, { stretch: values.stretch }, mix, false, angleUnit);
    local[lower] = { ...b, y: childY, rotation: 0 };
    world[lower] = worldBone(local[lower], world[upper], undefined, angleUnit);
    return;
  }
  const destination = toLocal(parent, target) ?? [0, 0];
  let dx = destination[0] - a.x, dy = destination[1] - a.y;
  let distanceSquared = dx * dx + dy * dy;
  const distance = Math.sqrt(distanceSquared);
  const reach = firstLength + secondLength;
  const softness = (values.softness ?? 0) * sx * (Math.abs(b.sx) + 1) / 2;
  const excess = distance - firstLength - secondLength + softness;
  if (softness > 0 && excess > 0 && distance) {
    // Ease the target vector itself so the bend keeps its direction near the pivot.
    const remaining = 1 - Math.min(1, excess / (2 * softness));
    const reduction = (excess - softness * (1 - remaining * remaining)) / distance;
    dx -= reduction * dx;
    dy -= reduction * dy;
    distanceSquared = dx * dx + dy * dy;
  }

  const bendDirection = values.bendPositive === false ? -1 : 1;
  const yRadius = rawLength * sy;
  let reachX, reachY, bend;
  if (uniform || !rawLength) {
    const cosine = secondLength ? (distanceSquared - firstLength ** 2 - secondLength ** 2) / (2 * firstLength * secondLength)
      : distanceSquared > firstLength * firstLength ? 1 : -1;
    bend = Math.acos(Math.max(-1, Math.min(1, cosine))) * bendDirection;
    reachX = firstLength + secondLength * Math.cos(bend);
    reachY = secondLength * Math.sin(bend);
  } else if (!secondLength || !yRadius) {
    [reachX, reachY, bend] = collapsedEllipse(firstLength, secondLength, yRadius, distanceSquared, bendDirection, angleUnit * 180);
  } else {
    const [linkX, linkY] = ellipseBend(firstLength, secondLength, yRadius, distanceSquared, bendDirection);
    reachX = firstLength + linkX;
    reachY = linkY;
    bend = Math.atan2(linkY / yRadius, linkX / secondLength);
  }
  const aim = uniform ? Math.atan2(dy * reachX - dx * reachY, dx * reachX + dy * reachY)
    : Math.atan2(dy, dx) - Math.atan2(reachY, reachX);
  const reflection = (a.sx < 0) === (a.sy < 0) ? 1 : -1;
  const jointAngle = Math.atan2(childY, b.x) * reflection;
  const upperRotation = (aim - jointAngle) / angleUnit + (a.sx < 0 ? 180 : 0);
  const lowerRotation = ((bend + jointAngle) / angleUnit - b.shearX) * reflection + (b.sx < 0 ? 180 : 0);
  const solvedDistance = Math.sqrt(distanceSquared);
  const stretch = uniform && values.stretch && solvedDistance > reach ? 1 + (solvedDistance / reach - 1) * mix : 1;
  local[upper] = { ...a, rotation: mixRotation(a.rotation, upperRotation, mix),
    sx: a.sx * stretch, sy: definition.uniform ? a.sy * stretch : a.sy, shearX: 0, shearY: 0 };
  local[lower] = { ...b, y: childY, rotation: mixRotation(b.rotation, lowerRotation, mix) };
  world[upper] = worldBone(local[upper], parent, undefined, angleUnit);
  world[lower] = worldBone(local[lower], world[upper], undefined, angleUnit);
}

// Matrices use Spine's row order. The scheduler supplies already applied bone
// transforms and recomputes unconstrained descendants after the constraint.
export function applySpineIK(world, local, bones, members, target, definition, values = definition, angleUnit = radians) {
  const mix = values.mix ?? 1;
  if (!mix) return;
  const position = world[target].slice(4);
  if (members.length === 1) aimBone(world, local, bones, members[0], position, values, mix, definition.uniform, angleUnit);
  else if (members.length === 2) aimChain(world, local, bones, members, position, definition, values, mix, angleUnit);
  else throw new Error("Unsupported Spine IK bone count: " + definition.name);
}

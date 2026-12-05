function curvePoint([start, control1, control2, end], t) {
  const u = 1 - t;
  return start.map((origin, axis) => u ** 3 * origin + 3 * u ** 2 * t * control1[axis] +
    3 * u * t ** 2 * control2[axis] + t ** 3 * end[axis]);
}

function bearing([x, y], [nextX, nextY]) {
  return Math.atan2(nextY - y, nextX - x);
}

function curveBearing([start, control1, control2, end], t) {
  if (t < .001) return bearing(start, control1);
  const u = 1 - t;
  const [dx, dy] = start.map((origin, axis) => u ** 2 * (control1[axis] - origin) +
    2 * u * t * (control2[axis] - control1[axis]) + t ** 2 * (end[axis] - control2[axis]));
  return Math.atan2(dy, dx);
}

function chordLengths(curve, count) {
  let previous = curve[0];
  let length = 0;
  return Array.from({ length: count }, (_, index) => {
    const next = curvePoint(curve, (index + 1) / count);
    length += Math.hypot(next[0] - previous[0], next[1] - previous[1]);
    previous = next;
    return length;
  });
}

function extendPath([x, y], angle, distance) {
  return [x + Math.cos(angle) * distance, y + Math.sin(angle) * distance, angle];
}

function worldPath({ vertices, lengths, closed = false, constantSpeed = true }) {
  if (!vertices || vertices.length < (closed ? 3 : 6) || vertices.length % 3) return null;
  // An open Spine path stores one extra point outside either end. A closed path wraps its controls.
  const points = closed ? [...vertices.slice(1), vertices[0], vertices[1]] : vertices.slice(1, -1);
  const curves = [];
  let total = 0;
  for (let index = 0; index + 3 < points.length; index += 3) {
    const vertices = points.slice(index, index + 4);
    total = constantSpeed ? total + chordLengths(vertices, 4)[3] : lengths?.[curves.length];
    if (!Number.isFinite(total)) return null;
    curves.push({ vertices, end: total, chords: constantSpeed ? chordLengths(vertices, 10) : null });
  }
  let curveIndex = 0;
  let chordIndex = 0;
  let lastCurve = -1;
  return {
    length: total,
    point(distance) {
      const first = curves[0].vertices, last = curves.at(-1).vertices;
      if (closed) {
        distance = total ? distance % total : 0;
        if (distance < 0) distance += total;
        curveIndex = 0;
      } else {
        if (distance < 0) return extendPath(first[0], bearing(first[0], first[1]), distance);
        if (distance > total) return extendPath(last[3], bearing(last[2], last[3]), distance - total);
      }
      while (curveIndex < curves.length - 1 && distance > curves[curveIndex].end) curveIndex++;
      const { vertices, end, chords } = curves[curveIndex];
      const start = curves[curveIndex - 1]?.end ?? 0;
      let t = end > start ? (distance - start) / (end - start) : 0;
      if (chords) {
        if (curveIndex !== lastCurve) chordIndex = 0;
        lastCurve = curveIndex;
        const length = t * chords.at(-1);
        while (chordIndex < chords.length - 1 && length > chords[chordIndex]) chordIndex++;
        const before = chords[chordIndex - 1] ?? 0;
        const span = chords[chordIndex] - before;
        t = (chordIndex + (span ? (length - before) / span : 0)) / chords.length;
      }
      return [...curvePoint(vertices, t), curveBearing(vertices, t)];
    },
  };
}

function boneSpaces(setupLengths, worldLengths, count, mode, spacing, pathLength) {
  if (mode === "percent") return Array(count).fill(spacing * pathLength);
  if (mode === "proportional") {
    const length = worldLengths.slice(0, count).reduce((sum, value) => sum + value, 0);
    const ratio = length > 0 ? spacing * pathLength / length : pathLength / (count + 1);
    return setupLengths.slice(0, count).map((setup, index) =>
      (setup < .00001 ? spacing : worldLengths[index]) * ratio);
  }
  return setupLengths.slice(0, count).map((setup, index) => setup < .00001 ? spacing :
    (mode === "length" ? setup + spacing : spacing) * worldLengths[index] / setup);
}

function normalizeAngle(angle) {
  if (angle > Math.PI) return angle - 2 * Math.PI;
  return angle < -Math.PI ? angle + 2 * Math.PI : angle;
}

// Matrices use Spine row order, with [a,b,tx] above [c,d,ty].
export function applySpinePathConstraint(world, definition, attachment, bones, targetMatrix, mix = definition) {
  const { bones: indices, positionMode = "percent", spacingMode = "length", rotateMode = "tangent", rotation = 0 } = definition;
  const { position = 0, spacing = 0, mixRotate = 1, mixX = 1, mixY = mixX } = mix;
  if (!attachment || !indices.length || (!mixRotate && !mixX && !mixY)) return;
  const path = worldPath(attachment);
  if (!path) return;

  const isTangent = rotateMode === "tangent";
  const scaleChain = rotateMode === "chainScale";
  const connectTips = rotateMode === "chain" && !rotation;
  const setupLengths = indices.map(index => bones[index].length ?? 0);
  const worldLengths = indices.map((index, i) => {
    if (spacingMode !== "percent" && setupLengths[i] < .00001) return 0;
    return setupLengths[i] * Math.hypot(world[index][0], world[index][2]);
  });
  const spaces = boneSpaces(setupLengths, worldLengths, indices.length - Number(isTangent), spacingMode, spacing, path.length);
  let distance = position * (positionMode === "percent" ? path.length : 1);
  const positions = [path.point(distance), ...spaces.map(space => path.point(distance += space))];
  let offset = 0;
  if (rotation) {
    const [ta, tb, tc, td] = targetMatrix;
    offset = rotation * Math.PI / 180 * (ta * td - tb * tc > 0 ? 1 : -1);
  }
  let [x, y] = positions[0];
  for (const [i, index] of indices.entries()) {
    let [a, b, c, d, tx, ty] = world[index];
    tx += (x - tx) * mixX;
    ty += (y - ty) * mixY;
    const [nextX, nextY, nextAngle] = positions[i + 1] ?? positions[i];
    const dx = nextX - x, dy = nextY - y;
    x = nextX;
    y = nextY;
    const length = worldLengths[i];
    if (scaleChain && length) {
      const factor = 1 + (Math.hypot(dx, dy) / length - 1) * mixRotate;
      a *= factor;
      c *= factor;
    }
    if (mixRotate > 0) {
      const heading = isTangent ? positions[i][2] : spaces[i] === 0 ? nextAngle : Math.atan2(dy, dx);
      const delta = heading - Math.atan2(c, a);
      if (connectTips) {
        const tip = setupLengths[i] * Math.hypot(a, c);
        x += (Math.cos(heading) * tip - dx) * mixRotate;
        y += (Math.sin(heading) * tip - dy) * mixRotate;
      }
      const angle = normalizeAngle(delta + offset) * mixRotate;
      const cos = Math.cos(angle), sin = Math.sin(angle);
      [a, b, c, d] = [cos * a - sin * c, cos * b - sin * d, sin * a + cos * c, sin * b + cos * d];
    }
    world[index] = [a, b, c, d, tx, ty];
  }
}

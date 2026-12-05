const controlCounts = [0, 2, 4, 0];
export const defaultEaseCurve = "2,0,0,0.2,0.2,0.8,0.8,1,0,1,1";
const finiteCoordinates = (values, count) => Array.isArray(values) && values.length === count &&
  values.every(Number.isFinite);
const validKnots = (knots) => Array.isArray(knots) && knots.length >= 2 && knots.every((knot) =>
  Number.isInteger(knot?.type) && knot.type >= 0 && knot.type <= 3 &&
  finiteCoordinates(knot.position, 2) && finiteCoordinates(knot.controls, controlCounts[knot.type]));

export function readCurveKnots(source) {
  if (!source) return null;
  const tokens = Array.isArray(source) ? source : typeof source === "string" ? source.split(",") : [source];
  const data = tokens.map((value) => value == null || value === "" || value === "-" ? NaN : Number(value));
  const knots = [];
  for (let offset = 0; offset < data.length;) {
    const type = data[offset];
    const count = controlCounts[type];
    const cubic = type === 2;
    // Each knot defines the segment to its successor. A cubic also stores an editor-only smooth flag.
    const end = offset + 3 + count + Number(cubic);
    if (count === undefined || end > data.length) return null;
    const fields = data.slice(offset + 1, end);
    if (!fields.every(Number.isFinite)) return null;
    knots.push({ type, position: fields.slice(0, 2), controls: fields.slice(2, 2 + count),
      smooth: cubic && fields.at(-1) !== 0 });
    offset = end;
  }
  return knots.length >= 2 ? knots : null;
}

export function writeCurveKnots(knots) {
  if (!validKnots(knots)) return null;
  return knots.flatMap(({ type, position, controls, smooth }) => [
    type, ...position, ...controls, ...(type === 2 ? [smooth ? 1 : 0] : []),
  ]).join(",");
}

export function seedMotionPath(startXY, endXY) {
  if (!Array.isArray(startXY) || !Array.isArray(endXY)) return null;
  const f32 = Math.fround;
  const end = [0, 1].map((axis) => Number.isFinite(endXY[axis])
    ? f32(f32(endXY[axis]) - f32(Number.isFinite(startXY[axis]) ? startXY[axis] : 0)) : 0);
  if (!end.every(Number.isFinite)) return null;
  const [dx, dy] = end;
  const distance = f32(Math.sqrt(f32(f32(dx * dx) + f32(dy * dy))));
  const angle = distance ? f32(Math.acos(f32(dx / distance))) : f32(Math.PI / 4);
  const offset = f32(Math.PI / 6);
  const outgoing = f32(angle + offset);
  const incoming = f32(f32(angle + f32(Math.PI)) - offset);
  const handle = (direction, evaluate) => f32(50 * f32(evaluate(direction)));
  const controls = [Math.floor(handle(outgoing, Math.cos)), Math.floor(handle(outgoing, Math.sin)),
    Math.floor(f32(dx + handle(incoming, Math.cos))), Math.floor(f32(dy + handle(incoming, Math.sin)))];
  return writeCurveKnots([
    { type: 2, position: [0, 0], controls, smooth: true },
    { type: 2, position: end, controls: [0, 0, 0, 0], smooth: true },
  ]);
}

function segmentPoint(segment, time) {
  const { type, points, controls } = segment;
  const other = 1 - time;
  if (type === 3) return points[0].map((start, axis) => start + (points[1][axis] - start) * time);
  if (type === 1 || type === 2) {
    return points[0].map((start, axis) => type === 1
      ? other ** 2 * start + 2 * other * time * controls[axis] + time ** 2 * points[1][axis]
      : other ** 3 * start + 3 * other ** 2 * time * controls[axis] +
        3 * other * time ** 2 * controls[axis + 2] + time ** 3 * points[1][axis]);
  }
  const scaled = time * (points.length - 1);
  const index = Math.min(points.length - 2, Math.floor(scaled));
  const t = scaled - index;
  const before = points[Math.max(0, index - 1)];
  const start = points[index];
  const end = points[index + 1];
  const after = points[Math.min(points.length - 1, index + 2)];
  return start.map((value, axis) => {
    const first = before[axis], last = after[axis], next = end[axis];
    return (2 * value + (next - first) * t + (2 * first - 5 * value + 4 * next - last) * t ** 2 +
      (3 * (value - next) + last - first) * t ** 3) / 2;
  });
}

export function createCurveSampler(knots) {
  if (!validKnots(knots)) return null;
  const segments = [];
  const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  for (let index = 0; index < knots.length - 1;) {
    const knot = knots[index];
    if (knot.type === 0) {
      const points = [knot.position];
      let length = 0;
      do {
        length += distance(knots[index].position, knots[index + 1].position);
        points.push(knots[++index].position);
      } while (index < knots.length - 1 && knots[index].type === 0);
      segments.push({ type: 0, points, length });
    } else {
      const end = knots[++index].position;
      segments.push({ type: knot.type, points: [knot.position, end], controls: knot.controls,
        length: distance(knot.position, end) });
    }
  }
  const length = segments.reduce((sum, segment) => sum + segment.length, 0);
  return (progress) => {
    if (progress >= 1) return segmentPoint(segments.at(-1), 1);
    let remaining = Math.min(1, Math.max(0, progress)) * length;
    for (const segment of segments) {
      if (remaining < segment.length) return segmentPoint(segment, remaining / segment.length);
      remaining -= segment.length;
    }
    return [0, 0];
  };
}

export function sampleCurveKnots(knots, count) {
  if (!Number.isSafeInteger(count) || count < 1) return [];
  const sample = createCurveSampler(knots);
  const denominator = Math.max(1, count - 1);
  return sample ? Array.from({ length: count }, (_, index) => sample(index / denominator)) : [];
}

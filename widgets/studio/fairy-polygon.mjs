const float = Math.fround;
const number = (value, fallback = 0) => {
  const text = value?.trim();
  const parsed = Number(text);
  return text && Number.isFinite(parsed) ? parsed : fallback;
};
const limits = (value, min, max) => Math.max(min, Math.min(max, value));
const precision = (value) => Number(value.toFixed(3));

export function isEditablePolygon(type) {
  return type === "polygon" || type === "regular_polygon";
}

export function polygonPoints(value, width, height) {
  const values = (value ?? "").split(",").map((part) => number(part));
  const points = [];
  for (let index = 0; index + 1 < values.length; index += 2) points.push(values.slice(index, index + 2));
  return points.length >= 3 ? points : [[0, 0], [width, 0], [width, height], [0, height]];
}

export function polygonStrokeFragments(points, width) {
  const edges = points.map(([x, y], index) => {
    const [nextX, nextY] = points[(index + 1) % points.length];
    const dx = nextX - x, dy = nextY - y;
    const length = Math.hypot(dx, dy);
    const half = length > .00001 ? width / (2 * length) : 0;
    const sx = dy * half, sy = -dx * half;
    return [[x - sx, y - sy], [x + sx, y + sy], [nextX + sx, nextY + sy], [nextX - sx, nextY - sy]];
  });
  return edges.flatMap((edge, index) => {
    const previous = edges[(index + edges.length - 1) % edges.length];
    return [edge, [previous[3], previous[2], edge[1]], [previous[3], edge[1], edge[0]]];
  });
}

function regularSides(value) {
  const part = value?.trim() ?? "";
  const sides = /^[+-]?\d+$/.test(part) ? Number(part) : 3;
  return Number.isInteger(sides) && sides >= -2147483648 && sides <= 2147483647 ? limits(sides, 3, 100) : 3;
}

export function regularPolygonDistances(attrs) {
  const authored = (attrs.distances ?? "").split(",");
  return Array.from({ length: regularSides(attrs.sides) }, (_, index) => number(authored[index], 1));
}

export function regularPolygonGeometry(attrs, width, height, line = 0) {
  const distances = regularPolygonDistances(attrs);
  const radius = float(Math.min(width, height) / 2);
  const increment = float(float(2 * Math.PI) / distances.length);
  let angle = float(float(number(attrs.startAngle)) * float(Math.PI / 180));
  const outer = [], inner = [];
  let overlaps = false;
  for (const distance of distances) {
    const r = float(radius * float(distance));
    const x = float(Math.cos(angle)), y = float(Math.sin(angle));
    outer.push([float(radius + float(x * r)), float(radius + float(y * r))]);
    if (line) inner.push([float(radius + float(x * (r - line))), float(radius + float(y * (r - line)))]);
    overlaps ||= r < line;
    angle = float(angle + increment);
  }
  return { radius, outer, inner, overlaps };
}

export function polygonVertices(attrs, [width, height]) {
  return attrs.type === "regular_polygon" ? regularPolygonGeometry(attrs, width, height).outer : polygonPoints(attrs.points, width, height);
}

function nearestEdge(points, [x, y]) {
  let best = Infinity, next = 0;
  for (let index = 0; index < points.length; index++) {
    const [ax, ay] = points[(index + points.length - 1) % points.length];
    const [bx, by] = points[index];
    const dx = bx - ax, dy = by - ay;
    const length = dx * dx + dy * dy;
    const ratio = length ? limits(((x - ax) * dx + (y - ay) * dy) / length, 0, 1) : 0;
    const squared = (ax + ratio * dx - x) ** 2 + (ay + ratio * dy - y) ** 2;
    if (squared < best) { best = squared; next = index; }
  }
  return next;
}

export function editPolygon(attrs, size, { type, index, point, distance, locked = false }) {
  if (!isEditablePolygon(attrs.type)) return null;
  const regular = attrs.type === "regular_polygon";
  const points = polygonVertices(attrs, size);
  const values = regular ? regularPolygonDistances(attrs) : points;
  if (type !== "add" && type !== "reset" && (!Number.isInteger(index) || !points[index])) return null;
  if ((type === "move" || type === "add") && (!point || !point.every(Number.isFinite))) return null;

  if (type === "add") {
    if (regular && points.length >= 100) return null;
    index = nearestEdge(points, point);
    values.splice(index, 0, regular ? 1 : point.map(precision));
  } else if (type === "remove") {
    if (points.length <= 3) return null;
    values.splice(index, 1);
    // FGraph.RemoveVertex keeps the configured regular side count and refills the last distance.
    if (regular) values.push(1);
    index = Math.min(index, values.length - 1);
  } else if (type === "reset" && regular) {
    values.fill(1);
  } else if (type === "distance" && regular) {
    if (!Number.isFinite(distance)) return null;
    values[index] = precision(limits(distance, 0, 1));
  } else if (type === "move" && regular) {
    const radius = Math.min(...size) / 2;
    if (!(radius > 0)) return null;
    values[index] = precision(limits(Math.hypot(point[0] - radius, point[1] - radius) / radius, 0, 1));
  } else if (type === "move") {
    const [dx, dy] = point.map((value, axis) => value - points[index][axis]);
    if (locked) {
      for (let at = 0; at < values.length; at++) values[at] = [precision(values[at][0] + dx), precision(values[at][1] + dy)];
    } else values[index] = point.map(precision);
  } else return null;

  const attributes = regular ? { distances: values.every((value) => value === 1) ? null : values.join(",") } :
    { points: values.flat().join(",") };
  if (regular && type === "add") attributes.sides = String(values.length);
  return { attributes, index };
}

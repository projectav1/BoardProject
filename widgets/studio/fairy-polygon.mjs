const float = Math.fround;
const number = (value, fallback = 0) => {
  const text = value?.trim();
  const parsed = Number(text);
  return text && Number.isFinite(parsed) ? parsed : fallback;
};
const limits = (value, min, max) => Math.max(min, Math.min(max, value));
const precision = (value) => Number(value.toFixed(3));
const dot = (x, y, u, v) => float(float(x * u) + float(y * v));

export function isEditablePolygon(type) {
  return type === "polygon" || type === "regular_polygon";
}

export function polygonPoints(value, width, height) {
  const values = (value ?? "").split(",").map((part) => number(part));
  const points = [];
  for (let index = 0; index + 1 < values.length; index += 2) points.push(values.slice(index, index + 2));
  return points.length >= 3 ? points : [[0, 0], [width, 0], [width, height], [0, height]];
}

function triangleContains(point, a, b, c) {
  const cx = float(c[0] - a[0]), cy = float(c[1] - a[1]);
  const bx = float(b[0] - a[0]), by = float(b[1] - a[1]);
  const px = float(point[0] - a[0]), py = float(point[1] - a[1]);
  const d00 = dot(cx, cy, cx, cy), d01 = dot(cx, cy, bx, by), d02 = dot(cx, cy, px, py);
  const d11 = dot(bx, by, bx, by), d12 = dot(bx, by, px, py);
  const inverse = float(1 / float(float(d00 * d11) - float(d01 * d01)));
  const u = float(float(float(d11 * d02) - float(d01 * d12)) * inverse);
  const v = float(float(float(d00 * d12) - float(d01 * d02)) * inverse);
  return u >= 0 && v >= 0 && float(u + v) < 1;
}

function fillTriangles(points) {
  const rest = points.slice(), triangles = [];
  while (rest.length > 3) {
    const count = rest.length;
    let clipped = false;
    for (let index = 0; index < count; index++) {
      const a = rest[index], b = rest[(index + 1) % count], c = rest[(index + 2) % count];
      const turn = float(float(float(a[1] - b[1]) * float(c[0] - b[0])) +
        float(float(b[0] - a[0]) * float(c[1] - b[1])));
      if (!(turn >= 0)) continue;
      let ear = true;
      for (let offset = 3; offset < count; offset++) {
        if (triangleContains(rest[(index + offset) % count], a, b, c)) {
          ear = false;
          break;
        }
      }
      if (!ear) continue;
      triangles.push([a, b, c]);
      rest.splice((index + 1) % count, 1);
      clipped = true;
      break;
    }
    if (!clipped) break;
  }
  // FairyGUI emits the first remaining triangle even if it could not clip another ear.
  triangles.push(rest.slice(0, 3));
  return triangles;
}

function simpleOutline(points) {
  const turn = (a, b, [x, y]) => Math.sign((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]));
  const overlaps = (a, b, c, d) => Math.max(Math.min(a, b), Math.min(c, d)) <= Math.min(Math.max(a, b), Math.max(c, d));
  const count = points.length;
  for (let i = 0; i < count; i++) {
    const a = points[i], b = points[(i + 1) % count];
    if (a[0] === b[0] && a[1] === b[1]) return false;
    for (let j = i + 2; j < (i === 0 ? count - 1 : count); j++) {
      const c = points[j], d = points[(j + 1) % count];
      if (!overlaps(a[0], b[0], c[0], d[0]) || !overlaps(a[1], b[1], c[1], d[1])) continue;
      if (turn(a, b, c) * turn(a, b, d) <= 0 && turn(c, d, a) * turn(c, d, b) <= 0) return false;
    }
  }
  return true;
}

function strokeFragments(points, width) {
  const edges = points.map(([x, y], index) => {
    const [nextX, nextY] = points[(index + 1) % points.length];
    const dx = float(nextX - x), dy = float(nextY - y);
    const length = float(Math.sqrt(float(float(dx * dx) + float(dy * dy))));
    const offset = (axis) => length > .00001 ? float(float(float(axis / length) * width) * .5) : 0;
    const sx = offset(dy), sy = offset(-dx);
    return [[float(x - sx), float(y - sy)], [float(x + sx), float(y + sy)],
      [float(nextX + sx), float(nextY + sy)], [float(nextX - sx), float(nextY - sy)]];
  });
  const joint = (previous, edge) => [[previous[3], previous[2], edge[1]], [previous[3], edge[1], edge[0]]];
  const fragments = edges.flatMap((edge, index) => index ? [edge, ...joint(edges[index - 1], edge)] : [edge]);
  return fragments.concat(joint(edges.at(-1), edges[0]));
}

export function polygonMesh(value, width, height, lineWidth) {
  const points = polygonPoints(value, width, height).map((point) => point.map(float));
  const fill = fillTriangles(points);
  // A shared path avoids antialiasing seams between adjacent triangles of a simple polygon.
  const mergeFill = fill.length === 1 || fill.length === points.length - 2 && simpleOutline(points);
  return { fill, mergeFill, outline: lineWidth ? strokeFragments(points, float(lineWidth)) : [] };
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

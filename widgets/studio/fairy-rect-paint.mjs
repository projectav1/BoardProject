const identity = [1, 0, 0, 1, 0, 0];

function compose([a, b, c, d, x, y], [e, f, g, h, u, v]) {
  return [a * e + c * f, b * e + d * f, a * g + c * h, b * g + d * h, a * u + c * v + x, b * u + d * v + y];
}

function transformOf(node) {
  const list = node.transform?.baseVal;
  let matrix = identity;
  if (list) {
    for (let index = 0; index < list.numberOfItems; index++) {
      const { a, b, c, d, e, f } = list.getItem(index).matrix;
      matrix = compose(matrix, [a, b, c, d, e, f]);
    }
    return matrix;
  }
  for (const [, name, argumentsText] of (node.getAttribute("transform") ?? "").matchAll(/(matrix|translate|rotate|scale)\(([^)]*)\)/g)) {
    const values = argumentsText.trim().split(/[\s,]+/).map(Number);
    const [x, y] = values;
    if (name === "matrix") matrix = compose(matrix, values);
    else if (name === "translate") matrix = compose(matrix, [1, 0, 0, 1, x, y ?? 0]);
    else if (name === "scale") matrix = compose(matrix, [x, 0, 0, y ?? x, 0, 0]);
    else {
      const angle = x * Math.PI / 180;
      const cos = Math.cos(angle), sin = Math.sin(angle);
      matrix = compose(matrix, [cos, sin, -sin, cos, 0, 0]);
    }
  }
  return matrix;
}

function rectangleCorners(rectangle) {
  const [x, y, width, height] = ["x", "y", "width", "height"].map((name) => Number(rectangle.getAttribute(name)));
  const [a, b, c, d, tx, ty] = transformOf(rectangle);
  return [[x, y], [x + width, y], [x + width, y + height], [x, y + height]].map(([u, v]) =>
    [a * u + c * v + tx, b * u + d * v + ty]);
}

function localPoints(points, [a, b, c, d, x, y]) {
  const determinant = a * d - b * c;
  return determinant === 0 ? [] : points.map(([u, v]) =>
    [(d * (u - x) - c * (v - y)) / determinant, (a * (v - y) - b * (u - x)) / determinant]);
}

function transformBetween(element, viewport) {
  let matrix = identity;
  for (let node = element; node !== viewport; node = node.parentNode) {
    if (!node) return null;
    matrix = compose(transformOf(node), matrix);
  }
  return matrix;
}

function cornersOf({ x, y, width, height }) {
  return [[x, y], [x + width, y], [x + width, y + height], [x, y + height]];
}

export function viewportBoundsIn(element, viewport, rectangle) {
  const matrix = transformBetween(element, viewport);
  if (!matrix) return null;
  const corners = localPoints(cornersOf(rectangle), matrix);
  if (!corners.length) return null;
  const xs = corners.map(([value]) => value), ys = corners.map(([, value]) => value);
  const left = Math.min(...xs), top = Math.min(...ys);
  return { x: left, y: top, width: Math.max(...xs) - left, height: Math.max(...ys) - top };
}

export function paintingClipPoints(element, stage, rectangles) {
  const matrix = transformBetween(element, stage);
  if (!matrix || !rectangles.length) return [];
  let left = -Infinity, top = -Infinity, right = Infinity, bottom = Infinity;
  for (const [viewport, bounds] of rectangles) {
    const transform = transformBetween(viewport, stage);
    if (!transform || !(bounds.width > 0 && bounds.height > 0)) return [];
    const [a, b, c, d, x, y] = transform;
    const corners = cornersOf(bounds);
    const xs = corners.map(([u, v]) => a * u + c * v + x);
    const ys = corners.map(([u, v]) => b * u + d * v + y);
    left = Math.max(left, Math.min(...xs));
    top = Math.max(top, Math.min(...ys));
    right = Math.min(right, Math.max(...xs));
    bottom = Math.min(bottom, Math.max(...ys));
  }
  if (!(right > left && bottom > top)) return [];
  return localPoints(cornersOf({ x: left, y: top, width: right - left, height: bottom - top }), matrix);
}

export function createRectPaintBranches({ viewport, content, rectangle, create, appendDefinition, nextId, copies, exempt, wrapped, boundaries }) {
  const wrappers = new Map();
  let mixed = new WeakMap();
  let watched = new Set();
  const paintVariable = "--" + nextId() + "-viewport-paint";

  function position() {
    const corners = rectangleCorners(rectangle);
    const viewFrom = new Map([[viewport, identity]]);
    function matrixAt(node) {
      if (!node) return null;
      if (viewFrom.has(node)) return viewFrom.get(node);
      const parent = matrixAt(node.parentNode);
      if (!parent) return null;
      const matrix = compose(parent, transformOf(node));
      viewFrom.set(node, matrix);
      return matrix;
    }
    for (const { group, outline } of wrappers.values()) {
      const matrix = matrixAt(group.parentNode);
      if (!matrix) continue;
      const points = localPoints(corners, matrix).map((point) => point.join(",")).join(" ");
      if (outline.getAttribute("points") !== points) outline.setAttribute("points", points);
    }
  }

  function reconcile() {
    mixed = new WeakMap();
    watched = new Set();
    function includesExemption(node) {
      if (boundaries?.has(node) || node.localName === "defs") return false;
      if (mixed.has(node)) return mixed.get(node);
      const source = copies.get(node);
      const result = exempt.has(node) || Boolean(source && includesExemption(source)) || [...node.children].some(includesExemption);
      mixed.set(node, result);
      return result;
    }
    const targets = new Set();
    const split = includesExemption(content);
    function collect(parent) {
      watched.add(parent);
      for (const child of parent.children) {
        if (child.localName === "defs") continue;
        const node = wrapped.get(child) ?? child;
        if (!includesExemption(node)) targets.add(node);
        // An artwork copy shares the source group reached through the input plane.
        else if (!exempt.has(node) && !copies.has(node)) collect(node);
      }
    }
    if (split) collect(content);
    for (const [node, { group, path }] of wrappers) {
      if (targets.has(node)) continue;
      if (group.parentNode) group.before(...group.children);
      group.remove();
      path.remove();
      wrappers.delete(node);
    }
    for (const node of targets) {
      if (wrappers.has(node)) continue;
      const id = nextId();
      const path = create("clipPath", { id });
      const outline = create("polygon");
      const reference = "url(#" + id + ")";
      const group = create("g", { "clip-path": reference, "data-fairy-viewport-branch": "" });
      group.style.clipPath = `var(${paintVariable}, ${reference})`;
      path.append(outline);
      appendDefinition(path);
      node.before(group);
      group.append(node);
      wrapped.set(group, node);
      wrappers.set(node, { group, path, outline });
    }
    position();
    return split;
  }

  return { reconcile, position, paintVariable, mixed: (node) => mixed.get(node), watches: (node) => watched.has(node) };
}

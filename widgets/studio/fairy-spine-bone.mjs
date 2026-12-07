export const radians = Math.PI / 180;
// The Spine 4.2 IK conversion preserves target direction at coincident pivots.
export const spineIKRadians = 3.1415927 / 180;
export const extraInheritance = new Set(["noRotationOrReflection", "noScale", "noScaleOrReflection"]);

export function transform(x, y, rotation, sx, sy, shearX = 0, shearY = 0, angleUnit = radians) {
  const horizontal = (rotation + shearX) * angleUnit;
  const vertical = (rotation + 90 + shearY) * angleUnit;
  return [Math.cos(horizontal) * sx, Math.cos(vertical) * sy, Math.sin(horizontal) * sx, Math.sin(vertical) * sy, x, y];
}

export function point([a, b, c, d, x, y], px, py) {
  return [a * px + b * py + x, c * px + d * py + y];
}

export function inherit(matrix, parent, onlyTranslation) {
  if (!parent) return matrix;
  const [a, b, c, d] = matrix;
  const [pa, pb, pc, pd] = parent;
  const origin = point(parent, matrix[4], matrix[5]);
  return onlyTranslation ? [a, b, c, d, ...origin] : [pa * a + pb * c, pa * b + pb * d, pc * a + pd * c, pc * b + pd * d, ...origin];
}

export function rotationFreeBasis([a, b, c, d], angleUnit = radians) {
  const lengthSquared = a * a + c * c;
  if (lengthSquared <= .0001) return { axes: [0, -b, 0, d], angle: 90 - Math.atan2(d, b) / angleUnit };
  const height = Math.abs(a * d - b * c) / lengthSquared;
  return { axes: [a, -c * height, c, a * height], angle: Math.atan2(c, a) / angleUnit };
}

export function scaleFreeBasis([a, b, c, d], angle, mode, angleUnit = radians) {
  const cos = Math.cos(angle * angleUnit), sin = Math.sin(angle * angleUnit);
  const alongX = a * cos + b * sin, alongY = c * cos + d * sin;
  const length = Math.hypot(alongX, alongY);
  const divisor = length > .00001 ? 1 / length : length;
  const x = alongX * divisor, y = alongY * divisor;
  const sign = mode === "noScale" && a * d - b * c < 0 ? -1 : 1;
  return [x, -y * sign, y, x * sign];
}

export function worldBone({ x, y, rotation, sx, sy, shearX, shearY }, parent, mode, angleUnit = radians) {
  if (!parent || !extraInheritance.has(mode)) return inherit(transform(x, y, rotation, sx, sy, shearX, shearY, angleUnit), parent, mode === "onlyTranslation");
  const origin = point(parent, x, y);
  if (mode === "noRotationOrReflection") {
    const { axes, angle } = rotationFreeBasis(parent, angleUnit);
    return inherit(transform(0, 0, rotation - angle, sx, sy, shearX, shearY, angleUnit), [...axes, ...origin], false);
  }
  const axes = scaleFreeBasis(parent, rotation, mode, angleUnit);
  return inherit(transform(0, 0, 0, sx, sy, shearX, shearY, angleUnit), [...axes, ...origin], false);
}

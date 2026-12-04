const finiteNumber = (value, fallback = 0) => {
  if (value == null || value === "" || value === "-") return fallback;
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
};
const enabled = (value) => value === true || value === "true" || value === "1" || value === 1;
const tuple = (value) => Array.isArray(value) ? value : typeof value === "string" ? value.split(",") : [value];
const lerp = (from, to, progress) => from + (to - from) * progress;
const unit = (value) => Math.min(1, Math.max(0, value));
const vectorTypes = new Map([
  ["XY", ["xy", [0, 0]]], ["Size", ["size", [0, 0]]], ["Scale", ["scale", [1, 1]]],
  ["Pivot", ["pivot", [0, 0]]], ["Skew", ["skew", [0, 0]]],
  ["Alpha", ["alpha", [1]]], ["Rotation", ["rotation", [0]]],
  ["ColorFilter", ["colorFilter", [0, 0, 0, 0]]]
]);
const easingFamilies = ["sine", "quad", "cubic", "quart", "quint", "expo", "circ", "elastic", "back", "bounce"];
const parsedCurves = new WeakMap();

function readShake(item) {
  const [amplitude, duration] = tuple(item.value ?? item.startValue);
  return {
    amplitude: Math.max(0, finiteNumber(amplitude)),
    duration: Math.max(0, finiteNumber(duration, .3))
  };
}

function readCue(item) {
  if (item.type !== "Sound" && item.type !== "Transition") return undefined;
  const [name = "", setting] = tuple(item.value ?? item.startValue);
  return item.type === "Sound" ? {
    sound: name, volume: unit(Math.trunc(finiteNumber(setting, 100)) / 100)
  } : { name, playTimes: Math.trunc(finiteNumber(setting, 1)) };
}

function transitionExtents(items) {
  let authoredDuration = 0, finiteDuration = 0, infinite = false;
  for (const item of items) {
    authoredDuration = Math.max(authoredDuration, item.start + (item.shake ? 0 : item.length));
    const loops = item.length > 0 && item.repeats === -1;
    infinite ||= loops;
    const cycles = loops ? (enabled(item.yoyo) ? 2 : 1) : item.repeats + 1;
    finiteDuration = Math.max(finiteDuration, item.start + item.length * cycles);
  }
  return { authoredDuration, finiteDuration, duration: infinite ? Infinity : finiteDuration };
}

export function readTransition(node) {
  const attrs = node?.attrs ?? {};
  const authoredRate = finiteNumber(attrs.frameRate, 24);
  const frameRate = authoredRate > 0 ? authoredRate : 24;
  const items = (node?.children ?? []).filter((item) => item.tag === "item").map((item, index) => {
    const value = item.attrs ?? {};
    const shake = value.type === "Shake" ? readShake(value) : undefined;
    const cue = readCue(value);
    const tween = !shake && !cue && enabled(value.tween);
    return {
      ...value,
      sourceOrder: index,
      start: Math.max(0, finiteNumber(value.time)) / frameRate,
      length: shake?.duration ?? (tween ? Math.max(0, finiteNumber(value.duration)) / frameRate : 0),
      repeats: shake || cue ? 0 : Math.max(-1, Math.trunc(finiteNumber(value.repeat))),
      ...(shake && { shake, frameRate }),
      ...(cue && { cue })
    };
  }).sort((left, right) => left.start - right.start);
  const options = Math.trunc(finiteNumber(attrs.options));
  return {
    name: attrs.name,
    frameRate,
    ...transitionExtents(items),
    items,
    autoPlay: enabled(attrs.autoPlay),
    autoPlayTimes: Math.trunc(finiteNumber(attrs.autoPlayRepeat ?? attrs.autoPlayTimes, 1)),
    autoPlayDelay: Math.max(0, finiteNumber(attrs.autoPlayDelay)),
    ignoreDisplayController: Boolean(options & 1) || enabled(attrs.ignoreDisplayController),
    autoStopDisabled: Boolean(options & 2) || enabled(attrs.autoStopDisabled),
    autoStopAtEnd: Boolean(options & 4) || enabled(attrs.autoStopAtEnd)
  };
}

export function reverseTransition(transition) {
  const authoredDuration = transition.authoredDuration ?? transitionExtents(transition.items).authoredDuration;
  const items = transition.items.map((item) => ({
    ...item,
    start: authoredDuration - (item.start + item.length),
    // The native player swaps endpoints while keeping the authored easing and relative path.
    ...(!item.shake && !item.cue && enabled(item.tween) && { startValue: item.endValue, endValue: item.startValue }),
  })).sort((left, right) => (left.start - right.start) || (right.sourceOrder - left.sourceOrder));
  return { ...transition, ...transitionExtents(items), authoredDuration, items };
}

function decodePath(value) {
  if (!value) return null;
  const data = tuple(value).map((part) => finiteNumber(part, NaN));
  const knots = [];
  for (let offset = 0; offset < data.length;) {
    const type = data[offset];
    // A cubic knot also stores the Editor's smooth-handle flag at its end.
    const size = [3, 5, 8, 3][type];
    if (!size || offset + size > data.length) return null;
    const points = data.slice(offset + 1, offset + size);
    if (!points.every(Number.isFinite)) return null;
    knots.push({ type, position: points.slice(0, 2), controls: type === 1 ? points.slice(2, 4) : points.slice(2, 6) });
    offset += size;
  }
  if (knots.length < 2) return null;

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
  return { segments, length: segments.reduce((sum, segment) => sum + segment.length, 0) };
}

function segmentPoint(segment, time) {
  const { type, points, controls } = segment;
  const other = 1 - time;
  if (type === 3) return points[0].map((start, axis) => lerp(start, points[1][axis], time));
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

function pathPoint(path, progress) {
  if (progress >= 1) return segmentPoint(path.segments.at(-1), 1);
  let distance = unit(progress) * path.length;
  for (const segment of path.segments) {
    if (distance < segment.length) return segmentPoint(segment, distance / segment.length);
    distance -= segment.length;
  }
  return [0, 0];
}

function curvesFor(item) {
  const previous = parsedCurves.get(item);
  if (previous && previous.pathText === item.path && previous.easeText === item.customEase) return previous;
  const path = decodePath(item.path);
  const ease = decodePath(item.customEase);
  // Unity's CustomEase evaluates against 201 path samples ordered by their x coordinate.
  const points = ease ? Array.from({ length: 201 }, (_, index) =>
    index === 0 || index === 200 ? [index / 200, index / 200] : pathPoint(ease, index / 200)
  ).sort((a, b) => a[0] - b[0]) : null;
  const result = { pathText: item.path, easeText: item.customEase, path, points };
  parsedCurves.set(item, result);
  return result;
}

function evaluateCustom(points, value) {
  if (!points || value <= 0 || value >= 1) return value;
  let low = 0;
  let high = points.length - 1;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (points[middle][0] < value) low = middle + 1;
    else high = middle;
  }
  const [x, y] = points[low];
  const [nextX, nextY] = points[low + 1] ?? [1, 1];
  return x === nextX ? y : lerp(y, nextY, (value - x) / (nextX - x));
}

function bounceOut(value) {
  if (value < 1 / 2.75) return 7.5625 * value ** 2;
  if (value < 2 / 2.75) return 7.5625 * (value - 1.5 / 2.75) ** 2 + .75;
  if (value < 2.5 / 2.75) return 7.5625 * (value - 2.25 / 2.75) ** 2 + .9375;
  return 7.5625 * (value - 2.625 / 2.75) ** 2 + .984375;
}

function easingName(value) {
  if (value == null || value === "") return ["quad", "out"];
  const source = String(value).toLowerCase();
  if (source === "linear" || source === "0") return ["linear"];
  if (source === "custom" || source === "31") return ["custom"];
  const number = Number(source);
  if (Number.isInteger(number) && number >= 1 && number <= 30) {
    return [easingFamilies[Math.floor((number - 1) / 3)], ["in", "out", "inout"][(number - 1) % 3]];
  }
  const pair = /^([a-z]+?)\.?(inout|out|in)$/.exec(source);
  return pair && easingFamilies.includes(pair[1]) ? pair.slice(1) : ["quad", "out"];
}

function easingProgress(value, family, direction, custom) {
  if (value <= 0 || value >= 1 || family === "linear") return value;
  if (family === "custom") return evaluateCustom(custom, value);
  const amplitude = 1.70158;
  const curve = (t) => {
    switch (family) {
      case "sine": return 1 - Math.cos(t * Math.PI / 2);
      case "quad": return t ** 2;
      case "cubic": return t ** 3;
      case "quart": return t ** 4;
      case "quint": return t ** 5;
      case "expo": return 2 ** (10 * (t - 1));
      case "circ": return 1 - Math.sqrt(1 - t ** 2);
      case "elastic": {
        const period = direction === "inout" ? .45 : .3;
        const shift = period * Math.asin(1 / amplitude) / (2 * Math.PI);
        return -amplitude * 2 ** (10 * (t - 1)) * Math.sin((t - 1 - shift) * 2 * Math.PI / period);
      }
      case "back": {
        const overshoot = direction === "inout" ? amplitude * 1.525 : amplitude;
        return t ** 2 * ((overshoot + 1) * t - overshoot);
      }
      case "bounce": return 1 - bounceOut(1 - t);
      default: return t;
    }
  };
  if (direction === "out") return 1 - curve(1 - value);
  if (direction === "inout") return value < .5 ? curve(value * 2) / 2 : 1 - curve((1 - value) * 2) / 2;
  return curve(value);
}

export function sampleEasing(progress, settings) {
  const [family, direction] = easingName(settings.ease);
  return easingProgress(progress, family, direction, family === "custom" ? curvesFor(settings).points : undefined);
}

function tweenProgress(item, elapsed) {
  const cycles = elapsed / item.length;
  const repeat = item.repeats ?? 0;
  const yoyo = enabled(item.yoyo);
  if (repeat >= 0 && cycles >= repeat + 1) return yoyo && repeat % 2 ? 0 : 1;
  const cycle = Math.floor(cycles);
  const value = cycles - cycle;
  return yoyo && cycle % 2 ? 1 - value : value;
}

function numberChannels(raw, amounts, key, context) {
  const values = tuple(raw);
  return amounts.map((_, axis) => {
    const value = finiteNumber(values[axis], NaN);
    if (!Number.isFinite(value)) return undefined;
    if (key === "xy" && !context.ownerTarget && values.length >= 4) {
      const extent = finiteNumber(context.ownerSize?.[axis], NaN);
      if (Number.isFinite(extent)) return finiteNumber(values[axis + 2], value / (extent || 1)) * extent;
    }
    return value;
  });
}

function colorChannels(value) {
  const raw = typeof value === "string" ? value.replace(/^#/, "") : "";
  if (!/^(?:[\da-f]{6}|[\da-f]{8})$/i.test(raw)) return undefined;
  return (raw.length === 8 ? raw : "ff" + raw).match(/../g).map((channel) => Number.parseInt(channel, 16));
}

function formatColor(channels) {
  return "#" + channels.map((channel) => Math.round(Math.max(0, Math.min(255, channel))).toString(16).padStart(2, "0")).join("");
}

function shakeAt(item, index, playhead, context) {
  const { amplitude, duration } = item.shake ?? readShake(item);
  const elapsed = playhead - item.start;
  if (!amplitude || duration <= 0 || elapsed < 0) return null;
  const remaining = 1 - elapsed / duration;
  if (!(remaining > Number.EPSILON)) return null;
  const amount = amplitude * remaining;
  const frameRate = Math.max(1, finiteNumber(item.frameRate ?? context.frameRate, 24));
  const frame = Math.floor(elapsed * frameRate + 1e-7);
  // Deterministic per-frame signs make scrubbing repeatable along the native linear envelope.
  const identity = [String(context.shakeSeed ?? ""), item.target, item.start, index, frame].join("|");
  let hash = 0x811c9dc5;
  for (let position = 0; position < identity.length; position++) {
    hash = Math.imul(hash ^ identity.charCodeAt(position), 0x01000193);
  }
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35);
  const signs = hash ^ (hash >>> 16);
  return [(signs & 1) ? amount : -amount, (signs & 2) ? amount : -amount];
}

export function sampleTransition(attrs, items, time, onUnsupported = () => {}, context = {}) {
  const playhead = finiteNumber(time);
  const tracks = new Map();
  const read = (key, at) => tracks.has(key) ? tracks.get(key)(at) : attrs[key];
  let shakeOffset;
  for (const [index, item] of (items ?? []).entries()) {
    if (playhead < item.start) continue;
    if (item.type === "Shake") {
      const offset = shakeAt(item, index, playhead, context);
      if (offset) {
        shakeOffset ??= [0, 0];
        shakeOffset[0] += offset[0];
        shakeOffset[1] += offset[1];
      }
      continue;
    }
    if (item.type === "Sound" || item.type === "Transition") continue;
    const tweened = enabled(item.tween) || item.length > 0;
    const value = tweened ? item.endValue ?? item.value ?? item.startValue : item.value ?? item.endValue ?? item.startValue;
    if (["Visible", "Text", "Icon", "Animation"].includes(item.type)) {
      if (value === undefined) continue;
      if (item.type === "Animation") {
        const [frame, playing, animationName, skinName] = tuple(value);
        if (finiteNumber(frame, -1) >= 0) tracks.set("frame", () => frame);
        if (playing != null && playing !== "") tracks.set("playing", () => playing === "p" || enabled(playing));
        if (animationName) tracks.set("animationName", () => animationName);
        if (skinName) tracks.set("skinName", () => skinName);
      } else {
        const key = { Visible: "visible", Text: "text", Icon: "url" }[item.type];
        tracks.set(key, () => item.type === "Visible" ? enabled(value) : value);
      }
      continue;
    }
    const fields = vectorTypes.get(item.type);
    if (!fields && item.type !== "Color") {
      onUnsupported(item, "type");
      continue;
    }
    const [family, direction] = easingName(item.ease);
    const curves = item.path || item.customEase ? curvesFor(item) : null;
    if (item.path && (!curves.path || (item.type !== "XY" && item.type !== "Size"))) onUnsupported(item, "path");
    if (family === "custom" && item.customEase && !curves?.points) onUnsupported(item, "customEase");
    const progress = (at) => item.length > 0
      ? easingProgress(tweenProgress(item, at - item.start), family, direction, curves?.points) : 1;
    if (item.type === "Color") {
      const key = context.targetType === "graph" ? "fillColor" : "color";
      const prior = colorChannels(read(key, item.start)) ?? [255, 255, 255, 255];
      const start = tweened ? colorChannels(item.startValue) ?? prior : prior;
      const end = colorChannels(value);
      if (end) tracks.set(key, (at) => formatColor(start.map((channel, index) => lerp(channel, end[index], progress(at)))));
      continue;
    }
    const [key, defaults] = fields;
    const previous = tracks.get(key);
    const current = tuple(attrs[key]);
    const base = defaults.map((fallback, axis) => finiteNumber(current[axis],
      key === "size" ? finiteNumber(context.targetSize?.[axis], NaN) : fallback));
    const priorAt = (at) => previous ? tuple(previous(at)).map((amount) => finiteNumber(amount, NaN)) : base;
    const offset = key === "xy" && context.ownerTarget ? context.ownerBasePosition ?? base : defaults.map(() => 0);
    const prior = priorAt(item.start);
    const from = tweened ? numberChannels(item.startValue, defaults, key, context) : [];
    const to = numberChannels(value, defaults, key, context);
    const start = prior.map((coordinate, axis) => from[axis] ?? finiteNumber(coordinate, defaults[axis]) - offset[axis]);
    const end = start.map((coordinate, axis) => to[axis] ?? coordinate);
    const motion = item.length > 0 && (item.type === "XY" || item.type === "Size") ? curves?.path : null;
    const change = start.map((_, axis) => from[axis] !== undefined || to[axis] !== undefined);
    if (!motion && !change.some(Boolean)) continue;
    tracks.set(key, (at) => {
      const t = progress(at);
      if (motion) return pathPoint(motion, t).map((point, axis) => offset[axis] + start[axis] + point).join(",");
      const fallback = change.every(Boolean) ? null : priorAt(at);
      return start.map((coordinate, axis) => {
        if (change[axis]) return lerp(coordinate, end[axis], t) + offset[axis];
        return Number.isFinite(fallback[axis]) ? fallback[axis] : "";
      }).join(",");
    });
  }
  for (const [key, evaluate] of tracks) attrs[key] = evaluate(playhead);
  if (shakeOffset) attrs.shakeOffset = shakeOffset;
  else delete attrs.shakeOffset;
  return attrs;
}

import { createCurveSampler, readCurveKnots, sampleCurveKnots } from "./fairy-curve.mjs";

const finiteNumber = (value, fallback = 0) => {
  if (value == null || value === "" || value === "-") return fallback;
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
};
const enabled = (value) => value === true || value === "true" || value === "1" || value === 1;
const tuple = (value) => Array.isArray(value) ? value : typeof value === "string" ? value.split(",") : [value];
const lerp = (from, to, progress) => from + (to - from) * progress;
const unit = (value) => Math.min(1, Math.max(0, value));

export function readTransitionAnimation(value) {
  const [frame, playing, animationName, skinName] = tuple(value);
  const number = finiteNumber(frame, NaN);
  return {
    frame: Number.isFinite(number) ? Math.trunc(number) : undefined,
    playing: playing === "p",
    animationName: animationName === "-" ? undefined : animationName,
    skinName: skinName === "-" ? undefined : skinName,
  };
}

export function writeTransitionAnimation({ frame, playing, animationName, skinName }) {
  const parts = [frame ?? "-", playing ? "p" : "s"];
  if (animationName != null || skinName != null) parts.push(animationName ?? "-", skinName ?? "-");
  return parts.join(",");
}

export function seekTransitionAnimation(items, time, frame) {
  // The editor starts counting clip time at the first Animation cue.
  let playingSince;
  let elapsed = 0;
  let reached = false;
  for (const item of items) {
    if (item.start > time + 1e-9) break;
    if (item.type !== "Animation") continue;
    const value = item.value ?? item.endValue ?? item.startValue;
    if (value === undefined) continue;
    reached = true;
    const next = readTransitionAnimation(value);
    if (next.frame >= 0) {
      frame = next.frame;
      elapsed = 0;
      playingSince = next.playing ? item.start : undefined;
    } else if (next.playing) playingSince ??= item.start;
    else if (playingSince !== undefined) {
      elapsed += item.start - playingSince;
      playingSince = undefined;
    }
  }
  if (!reached) return;
  if (playingSince !== undefined) elapsed += Math.max(0, time - playingSince);
  return { frame, milliseconds: elapsed * 1000 };
}

export function movieTimelineSteps(tracks) {
  const manual = (tracks ?? []).filter(({ manual }) => manual).sort((left, right) => left.movieOrder - right.movieOrder);
  const steps = [];
  for (const { items, time, movieTime = time } of manual) {
    if (movieTime > 1e-9) {
      const step = seekTransitionAnimation(items, movieTime);
      if (step) steps.push(step);
    } else {
      // At a call's exact start the editor applies the keys directly, including unset frame slots.
      for (const item of items) {
        if (item.start > 1e-9) break;
        if (item.type !== "Animation") continue;
        const value = item.value ?? item.endValue ?? item.startValue;
        if (value === undefined) continue;
        const { frame } = readTransitionAnimation(value);
        steps.push({ frame: frame >= 0 ? frame : undefined, milliseconds: 0, atStart: true });
      }
    }
  }
  return steps.length ? steps : undefined;
}

export function moviePlaybackCommands(tracks, after = -Infinity) {
  const commands = [];
  for (const { items, time, began, manual, stoppedAt } of tracks ?? []) {
    if (manual || !Number.isFinite(began) || Math.min(began + time, stoppedAt ?? Infinity) <= after + 1e-9) continue;
    for (const item of items) {
      if (item.start > time + 1e-9) break;
      const at = Math.min(began + item.start, stoppedAt ?? Infinity);
      if (item.type !== "Animation" || at <= after + 1e-9) continue;
      const value = item.value ?? item.endValue ?? item.startValue;
      if (value === undefined) continue;
      const { frame, playing } = readTransitionAnimation(value);
      commands.push({ at, frame: frame >= 0 ? frame : undefined, playing });
    }
  }
  return commands.sort((left, right) => left.at - right.at);
}

const vectorTypes = new Map([
  ["XY", ["xy", [0, 0]]], ["Size", ["size", [0, 0]]], ["Scale", ["scale", [1, 1]]],
  ["Pivot", ["pivot", [0, 0]]], ["Skew", ["skew", [0, 0]]],
  ["Alpha", ["alpha", [1]]], ["Rotation", ["rotation", [0]]],
  ["ColorFilter", ["colorFilter", [0, 0, 0, 0]]]
]);
const tweenTypes = new Set(["XY", "Size", "Scale", "Skew", "Alpha", "Rotation", "Color", "ColorFilter"]);
const plainFrameFields = new Set(["type", "target", "time", "value", "label", "tween"]);
const easingFamilies = ["sine", "quad", "cubic", "quart", "quint", "expo", "circ", "elastic", "back", "bounce"];
const parsedCurves = new WeakMap();
const parsedTweens = new WeakMap();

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

export function transitionSupportsTween(type) {
  return tweenTypes.has(type);
}

export function durationlessTransition(attrs) {
  return transitionSupportsTween(attrs.type) && enabled(attrs.tween) && finiteNumber(attrs.duration) <= 0;
}

export function singleTransitionFields(attrs) {
  return { value: attrs.startValue ?? attrs.value ?? attrs.endValue ?? null, tween: null, duration: null, startValue: null, endValue: null,
    ease: null, customEase: null, repeat: null, yoyo: null, label2: null, path: null };
}

const transitionFrameTime = (attrs) => Math.max(0, finiteNumber(attrs.time));
const sameTransitionTrack = (left, right) => left.type === right.type && (left.target ?? "") === (right.target ?? "");
const transitionFrameValue = (attrs) => enabled(attrs.tween) ? attrs.startValue ?? attrs.value : attrs.value ?? attrs.startValue;

export function transitionTweenEdit(transition, item, active) {
  const { attrs } = item;
  if (!transitionSupportsTween(attrs.type) || active === enabled(attrs.tween)) return;
  const peers = transition.children.filter((node) => node.tag === "item" && node !== item && sameTransitionTrack(node.attrs, attrs));
  const time = transitionFrameTime(attrs);
  if (active) {
    let next, until = Infinity;
    for (const peer of peers) {
      const at = transitionFrameTime(peer.attrs);
      if (at <= time || at > until) continue;
      next = peer;
      until = at;
    }
    const start = attrs.value ?? attrs.startValue ?? null;
    const end = next && transitionFrameValue(next.attrs);
    const consume = end != null && !enabled(next.attrs.tween) && !next.children?.length &&
      Object.keys(next.attrs).every((attribute) => plainFrameFields.has(attribute));
    return {
      fields: { tween: "true", value: null, startValue: start, endValue: end ?? attrs.endValue ?? start,
        duration: end != null ? String(until - time) : null, label2: end != null ? next.attrs.label ?? null : null },
      ...(consume && { remove: next.key }),
    };
  }
  const duration = finiteNumber(attrs.duration);
  const endTime = time + duration;
  const fields = singleTransitionFields(attrs);
  if (duration <= 0 || attrs.endValue == null || peers.some((peer) => transitionFrameTime(peer.attrs) === endTime)) return { fields };
  return { fields, insert: { time: String(endTime), type: attrs.type, ...(attrs.target && { target: attrs.target }),
    value: attrs.endValue, ...(attrs.label2 != null && { label: attrs.label2 }) } };
}

export function transitionBoundaryEdits(transition, item, attribute) {
  const { attrs } = item;
  const active = enabled(attrs.tween);
  const label = attribute === "label" || attribute === "label2";
  const end = attribute === "endValue" || attribute === "label2";
  const duration = finiteNumber(attrs.duration);
  if (!transitionSupportsTween(attrs.type) || end && (!active || duration <= 0) ||
      !label && !end && attribute !== (active ? "startValue" : "value")) return [];
  const time = transitionFrameTime(attrs) + (end ? duration : 0);
  const peers = [];
  for (const peer of transition.children) {
    if (peer.tag !== "item" || peer === item || !sameTransitionTrack(attrs, peer.attrs)) continue;
    const frame = transitionFrameTime(peer.attrs);
    const tween = enabled(peer.attrs.tween);
    const length = finiteNumber(peer.attrs.duration);
    if (end && frame === time) peers.push({ node: peer, attribute: label ? "label" : tween ? "startValue" : "value" });
    else if (tween && length > 0 && frame + length === time) peers.push({ node: peer, attribute: label ? "label2" : "endValue" });
  }
  return peers;
}

export function readTransition(node) {
  const attrs = node?.attrs ?? {};
  const authoredRate = finiteNumber(attrs.frameRate, 24);
  const frameRate = authoredRate > 0 ? authoredRate : 24;
  const rows = (node?.children ?? []).filter((item) => item.tag === "item");
  const frameKey = (attrs, frame) => JSON.stringify([attrs.type, attrs.target ?? "", frame]);
  const frames = rows.some(({ attrs }) => transitionSupportsTween(attrs?.type) && enabled(attrs.tween) && finiteNumber(attrs.duration) > 0)
    ? new Map(rows.filter(({ attrs }) => attrs).map(({ attrs }) => [frameKey(attrs, transitionFrameTime(attrs)), attrs])) : null;
  const items = rows.map((item, index) => {
    const source = item.attrs ?? {};
    const next = frames && transitionSupportsTween(source.type) && enabled(source.tween) && finiteNumber(source.duration) > 0
      ? frames.get(frameKey(source, transitionFrameTime(source) + finiteNumber(source.duration))) : null;
    const end = next && transitionFrameValue(next);
    const value = end != null ? { ...source, endValue: end, label2: next.label } : source;
    const shake = value.type === "Shake" ? readShake(value) : undefined;
    const cue = readCue(value);
    const alpha = value.type === "Alpha";
    const instant = durationlessTransition(value);
    const tween = !shake && !cue && !instant && enabled(value.tween) && (!alpha || value.endValue != null);
    return {
      ...value,
      ...(instant && { tween: false, value: value.startValue ?? value.value ?? value.endValue }),
      ...(alpha && (tween ? { tween, startValue: finiteNumber(value.startValue, 1), endValue: finiteNumber(value.endValue, 1) }
        : { tween, value: finiteNumber(value.value ?? value.startValue, 1) })),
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
  return { ...transition, ...transitionExtents(items), authoredDuration, items, reversed: !transition.reversed };
}

function curvesFor(item) {
  const previous = parsedCurves.get(item);
  if (previous && previous.pathText === item.path && previous.easeText === item.customEase) return previous;
  const path = createCurveSampler(readCurveKnots(item.path));
  const points = sampleCurveKnots(readCurveKnots(item.customEase), 201);
  // Unity's CustomEase evaluates against 201 path samples ordered by their x coordinate.
  if (points.length) {
    points[0] = [0, 0];
    points[200] = [1, 1];
    points.sort((a, b) => a[0] - b[0]);
  }
  const result = { pathText: item.path, easeText: item.customEase, path, points: points.length ? points : null };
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

function numberChannels(raw) {
  return tuple(raw).map((channel) => finiteNumber(channel, null));
}

function projectTweenPosition(values, ownerSize) {
  if (values.length < 4) return values;
  return [0, 1].map((axis) => {
    const value = values[axis];
    const extent = finiteNumber(ownerSize?.[axis], NaN);
    return value != null && Number.isFinite(extent) ? (values[axis + 2] ?? value / (extent || 1)) * extent : value;
  });
}

function colorChannels(value) {
  const raw = typeof value === "string" ? value.replace(/^#/, "") : "";
  if (!/^(?:[\da-f]{6}|[\da-f]{8})$/i.test(raw)) return undefined;
  return (raw.length === 8 ? raw : "ff" + raw).match(/../g).map((channel) => Number.parseInt(channel, 16));
}

function tweenChannels(item, first, last) {
  const { type, ease } = item;
  const previous = parsedTweens.get(item);
  if (previous && previous.type === type && previous.ease === ease && previous.first === first && previous.last === last) return previous;
  const channels = type === "Color" ? colorChannels : numberChannels;
  const [family, direction] = easingName(ease);
  const result = { type, ease, first, last, family, direction, from: channels(first), to: channels(last) };
  if (!Array.isArray(first) && !Array.isArray(last)) parsedTweens.set(item, result);
  return result;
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
        const { frame, playing, animationName, skinName } = readTransitionAnimation(value);
        if (frame >= 0) tracks.set("frame", () => frame);
        tracks.set("playing", () => playing);
        if (animationName !== undefined) tracks.set("animationName", () => animationName);
        if (skinName !== undefined) tracks.set("skinName", () => skinName);
      } else {
        const key = { Visible: "visible", Text: "text", Icon: "url" }[item.type];
        tracks.set(key, () => item.type === "Visible" ? enabled(value) : value);
        if (item.type === "Text") context.onText?.(item.sourceOrder ?? index);
      }
      continue;
    }
    const fields = vectorTypes.get(item.type);
    if (!fields && item.type !== "Color") {
      onUnsupported(item, "type");
      continue;
    }
    const { family, direction, from: recordedStart, to: recordedEnd } = tweenChannels(item, tweened ? item.startValue : undefined, value);
    const curves = item.path || item.customEase ? curvesFor(item) : null;
    if (item.path && (!curves.path || (item.type !== "XY" && item.type !== "Size"))) onUnsupported(item, "path");
    if (family === "custom" && item.customEase && !curves?.points) onUnsupported(item, "customEase");
    const progress = (at) => item.length > 0
      ? easingProgress(tweenProgress(item, at - item.start), family, direction, curves?.points) : 1;
    if (item.type === "Color") {
      const key = context.targetType === "graph" ? "fillColor" : "color";
      const prior = colorChannels(read(key, item.start)) ?? [255, 255, 255, 255];
      const start = recordedStart ?? prior;
      if (recordedEnd) tracks.set(key, (at) => formatColor(start.map((channel, index) => lerp(channel, recordedEnd[index], progress(at)))));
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
    const percentage = key === "xy" && !context.ownerTarget;
    const from = percentage ? projectTweenPosition(recordedStart, context.ownerSize) : recordedStart;
    const to = percentage ? projectTweenPosition(recordedEnd, context.ownerSize) : recordedEnd;
    const start = prior.map((coordinate, axis) => from[axis] ?? finiteNumber(coordinate, defaults[axis]) - offset[axis]);
    const end = start.map((coordinate, axis) => to[axis] ?? coordinate);
    const motion = item.length > 0 && (item.type === "XY" || item.type === "Size") ? curves?.path : null;
    const change = start.map((_, axis) => from[axis] != null || to[axis] != null);
    if (!motion && !change.some(Boolean)) continue;
    tracks.set(key, (at) => {
      const t = progress(at);
      if (motion) return motion(t).map((point, axis) => offset[axis] + start[axis] + point).join(",");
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

import { reverseTransition } from "./fairy-transition.mjs";

const cycles = (count) => count < 0 ? Infinity : Math.max(1, Math.trunc(count || 0));

const reversedTimelines = new WeakMap();

const span = (transition, count) => transition.duration > 0 ? transition.duration * count : 0;

function playhead(transition, elapsed, count, cutoff = Infinity) {
  const duration = transition.duration;
  const total = Math.min(span(transition, count), cutoff);
  const offset = Math.max(0, Math.min(elapsed, total));
  const active = elapsed < total;
  if (!(duration > 0) || duration === Infinity) return { time: offset, elapsed: offset, cycle: 0, active, shift: 0 };
  const cycle = active ? Math.floor(offset / duration) : Math.max(0, Math.ceil(offset / duration - 1e-9) - 1);
  const shift = cycle * duration;
  return { time: offset - shift, elapsed: offset, cycle, active, shift };
}

function sample(track, now) {
  const { transition, start, count, end } = track;
  if (now < start) return { transition, time: 0, cycle: 0, active: true, waiting: true };
  const head = playhead(transition, end ?? now - start, count, end);
  return { transition, ...head, began: start + head.shift, active: end === undefined && head.active, waiting: false, stoppedAt: track.stoppedAt };
}

function begin(transition, now, times, delay) {
  return { transition, start: now + Math.max(0, delay || 0), count: cycles(times) };
}

function finish(track, at, complete) {
  const result = sample(track, at);
  if (!result.active) return track;
  if (result.waiting) return null;
  const { duration, finiteDuration } = track.transition;
  const end = complete ? result.shift + (Number.isFinite(duration) ? duration : finiteDuration ?? result.time) : result.elapsed;
  return { ...track, end, quiet: true, stoppedAt: complete ? at : undefined };
}

export function attachTransitionCues(transition, invocations) {
  const sounds = transition.items.filter((item) => item.type === "Sound" && item.cue?.sound);
  let duration = transition.duration;
  let finiteDuration = transition.finiteDuration;
  for (const invocation of invocations) {
    const { start, stopAfter = Infinity, model, playTimes } = invocation;
    const length = Math.min(span(model, cycles(playTimes)), stopAfter);
    duration = Math.max(duration, start + length);
    finiteDuration = Math.max(finiteDuration, start + (Number.isFinite(length) ? length : model.finiteDuration));
  }
  return { ...transition, duration, finiteDuration, invocations, sounds,
    hasSound: sounds.length > 0 || invocations.some(({ model }) => model.hasSound) };
}

export function reverseTransitionTimeline(transition) {
  if (!reversedTimelines.has(transition)) {
    const reversed = reverseTransition(transition);
    const invocations = [...transition.invocations ?? []].reverse().map((invocation) => ({
      ...invocation,
      start: reversed.authoredDuration - invocation.start,
      model: reverseTransitionTimeline(invocation.model)
    }));
    reversedTimelines.set(transition, attachTransitionCues(reversed, invocations));
  }
  return reversedTimelines.get(transition);
}

export function nestedFrames(frame) {
  const result = [];
  for (const { model, start, stopAfter, targetKey, playTimes } of frame.transition.invocations ?? []) {
    if (frame.time + 1e-9 < start) continue;
    const progress = playhead(model, frame.time - start, cycles(playTimes), stopAfter);
    // A manual movie seek uses the caller's frame offset even past the child transition's duration.
    const offset = Math.max(0, Math.min((frame.movieTime ?? frame.time) - start, stopAfter ?? Infinity));
    const movieTime = frame.manual ? Math.max(0, offset * frame.transition.frameRate / model.frameRate - progress.shift) : undefined;
    result.push({ transition: model, ...progress, targetKey, active: frame.active && progress.active,
      began: (frame.began ?? 0) + start + progress.shift, manual: frame.manual, movieTime, stoppedAt: frame.stoppedAt });
  }
  return result;
}

const cueLimit = 64;
const cueEpsilon = 1e-9;

function collectSounds(model, start, after, through, count, cutoff, cues) {
  if (!model.hasSound || cues.length >= cueLimit || through + cueEpsilon < start) return;
  const duration = model.duration;
  const total = Math.min(span(model, count), cutoff);
  const repeats = duration > 0 && Number.isFinite(duration);
  const first = repeats ? Math.max(0, Math.floor((after - start) / duration) - 1) : 0;
  const last = repeats ? Math.min(Math.max(0, Math.ceil(total / duration - cueEpsilon) - 1),
    Math.floor((through - start + cueEpsilon) / duration)) : 0;
  // shortcut: bound catch-up after a suspended tab, raise the limit if preview depends on dense audio timelines.
  for (let cycle = Math.max(first, last - cueLimit + 1); cycle <= last && cues.length < cueLimit; cycle++) {
    const shift = repeats ? cycle * duration : 0;
    const began = start + shift;
    const length = Math.min(duration, total - shift);
    const until = Math.min(through, began + length);
    for (const cue of model.sounds) {
      const time = began + cue.start;
      if (time > after + cueEpsilon && time <= until + cueEpsilon && cues.length < cueLimit) {
        cues.push({ ...cue.cue, at: time });
      }
    }
    for (const invocation of model.invocations) {
      if (invocation.start > length + cueEpsilon) continue;
      collectSounds(invocation.model, began + invocation.start, after, until, cycles(invocation.playTimes),
        Math.min(invocation.stopAfter ?? Infinity, length - invocation.start), cues);
    }
  }
}

function emitSounds(track, at, sounds) {
  if (!track?.transition.hasSound || track.quiet || at + cueEpsilon < track.start) return track;
  const previous = track.heardThrough ?? -Infinity;
  if (at <= previous) return track;
  collectSounds(track.transition, track.start, previous, at, track.count, Infinity, sounds);
  return { ...track, heardThrough: at };
}

export function advanceTransitions(definitions, previous, events, now) {
  const names = new Map(definitions.map((definition) => [definition.name, definition]));
  const tracks = new Map([...previous?.tracks ?? []].filter(([name]) => names.has(name)));
  const bindings = new Map(previous?.bindings);
  const missing = new Set();
  const sounds = [];
  const timeOf = (event) => Number.isFinite(event.at) ? Math.min(now, event.at) : now;
  for (const event of [...events].sort((left, right) => timeOf(left) - timeOf(right))) {
    const { key, transition: name, phase, delay, playTimes } = event;
    const definition = names.get(name);
    if (!definition) {
      if (phase === "enter") missing.add(name);
      continue;
    }
    const at = timeOf(event);
    const track = emitSounds(tracks.get(name), at, sounds);
    if (phase === "leave") {
      if (bindings.get(key) !== name) continue;
      bindings.delete(key);
      if (!track || track.start > at && !track.previous) {
        if (track) tracks.delete(name);
      } else {
        const stopped = finish(track, at, true) ?? track.previous;
        if (stopped) tracks.set(name, stopped); else tracks.delete(name);
      }
    } else {
      if (track && bindings.get(key) === name && sample(track, at).active) {
        const completed = definition.duration > 0 && Number.isFinite(definition.duration)
          ? Math.floor(Math.max(0, at - track.start) / definition.duration) : 0;
        tracks.set(name, { ...track, count: completed + cycles(playTimes) });
      } else {
        // While a delayed replay waits, the visual state left by the previous run persists.
        const previous = track && (finish(track, at, true) ?? track.previous);
        tracks.delete(name);
        tracks.set(name, { ...begin(definition, at, playTimes, delay), previous });
      }
      bindings.set(key, name);
    }
  }
  if (!previous?.attached) {
    for (const transition of definitions) {
      const existing = tracks.get(transition.name);
      if (!transition.autoPlay || existing && sample(existing, now).active) continue;
      tracks.delete(transition.name);
      tracks.set(transition.name, { ...begin(transition, now, transition.autoPlayTimes, transition.autoPlayDelay), previous: existing });
    }
  }

  const samples = [];
  let active = false;
  for (const [name, pending] of tracks) {
    const track = emitSounds(pending, now, sounds);
    const result = sample(track, now);
    if (result.active) active = true;
    if (result.waiting) {
      if (track.previous) samples.push(sample(track.previous, now));
    } else {
      samples.push(result);
      tracks.set(name, track.previous ? { ...track, previous: undefined } : track);
    }
  }
  return { attached: true, tracks, bindings, samples, active, missing, sounds: sounds.sort((left, right) => left.at - right.at) };
}

export function detachTransitions(previous, now) {
  if (!previous.attached) return previous;
  const tracks = new Map();
  for (const [name, track] of previous.tracks) {
    const ended = track.transition.autoStopDisabled ? track : finish(track, now, track.transition.autoStopAtEnd) ?? track.previous;
    if (ended) tracks.set(name, ended);
  }
  return { attached: false, tracks, bindings: previous.bindings };
}

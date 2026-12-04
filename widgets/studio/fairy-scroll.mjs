const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const returnTime = 300;
const scrollCommandTime = 300;

export function scrollMotionOptions(flags, settings = {}) {
  const effect = (on, off, fallback) => Boolean(flags & on) ||
    !(flags & off) && ![false, 0, "false", "0"].includes(fallback);
  return {
    touch: effect(16, 32, settings.defaultScrollTouchEffect),
    bounce: effect(64, 128, settings.defaultScrollBounceEffect),
    inertia: !(flags & 256),
    pageMode: Boolean(flags & 8),
    snap: Boolean(flags & 2),
  };
}

export function alignScrollPage(target, extent, limit, threshold, start, released) {
  if (start === undefined) return clamp(Math.round(target / extent) * extent, 0, limit);
  let page = Math.floor(target / extent);
  const change = target - start;
  const fraction = Math.abs(change) > extent ? .5 : change > 0 ? threshold : 1 - threshold;
  const available = Math.min(extent, limit - page * extent);
  if (target > limit) page = Math.ceil(limit / extent);
  else if (target - page * extent > available * fraction) page++;
  const initialPage = Math.floor(start / extent);
  if (Math.abs(Math.floor(released / extent) - initialPage) <= 1) {
    page = clamp(page, initialPage - 1, initialPage + 1);
  }
  return clamp(page * extent, 0, limit);
}

export function snapScrollItems(items, values, threshold, start) {
  const result = values.slice();
  let index = 0;
  for (const axis of [1, 0]) {
    const value = values[axis];
    if (value <= 0) continue;
    while (index < items.length && value >= items[index][axis]) index++;
    const before = items[index - 1];
    const direction = start ? Math.sign(value - start[axis]) : 0;
    const fraction = direction > 0 ? threshold : direction < 0 ? 1 - threshold : .5;
    result[axis] = !before ? 0 : index < items.length && value - before[axis] > before[axis + 2] * fraction
      ? items[index][axis] : before[axis];
    index = Math.max(0, index - 1);
  }
  return result;
}

export function listItemScrollPosition(position, viewport, limit, rect, pageMode) {
  const target = position.slice();
  for (const axis of [1, 0]) {
    if (limit[axis] <= 0) continue;
    const start = rect[axis];
    const length = rect[axis + 2];
    const extent = viewport[axis];
    const edge = position[axis] + extent;
    if (start <= position[axis] || length >= extent) {
      if (start + length >= edge) return target;
      target[axis] = start;
    } else if (start + length > edge) {
      target[axis] = start + length - extent;
      if (length <= extent / 2) target[axis] += length;
    } else continue;
    if (pageMode) target[axis] = Math.floor(start / extent) * extent;
    target[axis] = clamp(target[axis], 0, limit[axis]);
  }
  return target;
}

function motionTracks(pane, from, hold, time, cancelled) {
  const elapsedFrames = Math.max(0, (time - hold.lastTime) * .06 - 1);
  const outside = from.some((value, axis) => value < 0 || value > pane.limit[axis]);
  const durations = [returnTime, returnTime];
  let target = from.map((value, axis) => {
    if (outside) return clamp(value, 0, pane.limit[axis]);
    if (cancelled || !pane.inertia || !pane.axes[axis]) return value;
    const velocity = hold.velocity[axis] * (elapsedFrames > 1 ? .833 ** elapsedFrames : 1);
    const scale = hold.scale[axis] * (hold.touch ? pane.touchStageScale() : 1);
    const speed = Math.abs(velocity * scale);
    const threshold = pane.pageMode || !hold.touch ? 500 : 1000;
    const gain = clamp((speed - threshold) / threshold, 0, 1) ** 2;
    if (!gain) return value;
    const seconds = Math.log(60 / (speed * gain)) / Math.log(pane.deceleration) / 60;
    durations[axis] = Math.max(returnTime, seconds * 1000);
    return value + Math.trunc(velocity * gain * seconds * .4);
  });
  if (!outside) target = pane.align(target, hold.initial, from);
  return target.map((value, axis) => {
    const to = pane.bounce ? value : clamp(value, 0, pane.limit[axis]);
    return { from: from[axis], to, start: time, duration: durations[axis] };
  });
}

export function createScrollPlayback(mount) {
  const window = mount.ownerDocument.defaultView;
  let panes = new Map();
  const motions = new Map();
  let hold;
  let frame = 0;
  let cancelClick;

  function stopMotion(key) {
    const stopped = motions.delete(key);
    if (stopped && !motions.size && frame) {
      window.cancelAnimationFrame(frame);
      frame = 0;
    }
    return stopped;
  }

  function blockClick() {
    cancelClick?.abort();
    const listeners = cancelClick = new AbortController();
    const options = { capture: true, signal: listeners.signal };
    mount.addEventListener("click", (event) => {
      if (event.detail === 0) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      listeners.abort();
    }, options);
    window.addEventListener("pointerdown", (event) => {
      if (event.button === 0 && event.isPrimary !== false) listeners.abort();
    }, options);
  }

  function drawMotion(time) {
    frame = 0;
    for (const [key, tracks] of motions) {
      const pane = panes.get(key);
      if (!pane?.viewport.isConnected) { motions.delete(key); continue; }
      const position = tracks.map((track, axis) => {
        if (track.from === track.to) return track.to;
        const phase = clamp((time - track.start) / track.duration, 0, 1);
        let value = phase === 1 ? track.to : track.from + Math.trunc((track.to - track.from) * (1 - (1 - phase) ** 3));
        const edge = clamp(value, 0, pane.limit[axis]);
        if (!pane.bounce && edge !== value) {
          value = edge;
          track.from = track.to = edge;
        } else if (edge !== value && (phase === 1 || Math.abs(value - edge) > 20 &&
            Math.sign(track.to - track.from) === Math.sign(value - edge))) {
          Object.assign(track, { from: value, to: edge, start: time, duration: returnTime });
        } else if (phase === 1) track.from = track.to;
        return value;
      });
      const done = tracks.every((track) => track.from === track.to);
      if (done) motions.delete(key);
      pane.move(position);
      if (done) pane.idle();
    }
    if (motions.size) frame = window.requestAnimationFrame(drawMotion);
  }

  function release(event, cancelled = false, discard = false) {
    if (!hold || (event && event.pointerId !== hold.id)) return;
    const ended = hold;
    hold = undefined;
    ended.listeners.abort();
    const pane = panes.get(ended.key);
    pane?.viewport.removeAttribute("data-fairy-scroll-dragging");
    if (mount.hasPointerCapture?.(ended.id)) mount.releasePointerCapture(ended.id);
    if (!pane || discard) return;
    const now = event?.timeStamp ?? window.performance.now();
    const tracks = motionTracks(pane, pane.position, ended, now, cancelled);
    if (tracks.some(({ from, to }) => from !== to)) {
      motions.set(ended.key, tracks);
      if (!frame) frame = window.requestAnimationFrame(drawMotion);
    } else pane.idle();
  }

  function local(viewport, x, y) {
    const matrix = viewport.getScreenCTM();
    if (!matrix) return null;
    const m = matrix.inverse();
    const point = [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f];
    return point.every(Number.isFinite) ? { point, scale: [Math.hypot(matrix.a, matrix.b), Math.hypot(matrix.c, matrix.d)] } : null;
  }

  function begin(pane, event) {
    if (panes.get(pane.key) !== pane || event.defaultPrevented || event.button !== 0 || event.isPrimary === false ||
        event.target.closest?.("input, textarea, select, [contenteditable], [role=slider], [data-fairy-scrollbar]")) return;
    if (!hold) {
      const listeners = new AbortController();
      hold = {
        id: event.pointerId, touch: event.pointerType === "touch", listeners, candidates: [],
        screenStart: [event.clientX, event.clientY], lastTime: event.timeStamp, velocity: [0, 0],
      };
      const options = { capture: true, signal: listeners.signal };
      window.addEventListener("pointermove", move, options);
      window.addEventListener("pointerup", release, options);
      window.addEventListener("pointercancel", (pointer) => release(pointer, true), options);
      window.addEventListener("blur", (blur) => {
        if (blur.target === window) release(null, true);
      }, options);
      mount.addEventListener("lostpointercapture", (pointer) => {
        if (pointer.target === mount) release(pointer, true);
      }, options);
    }
    if (hold.id !== event.pointerId) return;
    hold.candidates.push(pane.key);
    if (hold.key === undefined && stopMotion(pane.key)) {
      pin(pane, hold.screenStart);
      blockClick();
    }
  }

  function pin(pane, point) {
    const coords = local(pane.viewport, ...point);
    if (!coords) return false;
    hold.key = pane.key;
    hold.initial = pane.position.slice();
    hold.origin = hold.last = coords.point;
    hold.scale = coords.scale;
    return true;
  }

  function move(event) {
    if (event.pointerId !== hold?.id) return;
    if (!hold.dragging) {
      const candidates = hold.candidates.map((key) => panes.get(key)).filter((pane) => pane?.viewport.isConnected);
      const competing = [0, 1].map((axis) => candidates.some((pane) => pane.axes[axis]));
      const chosen = candidates.find((pane) => {
        const start = local(pane.viewport, ...hold.screenStart);
        const now = local(pane.viewport, event.clientX, event.clientY);
        if (!start || !now) return false;
        const distances = now.point.map((point, axis) => Math.abs(point - start.point[axis]));
        const threshold = hold.touch ? pane.touchSensitivity : 8;
        return pane.axes.some((eligible, axis) => eligible && distances[axis] >= threshold &&
          (pane.axes[1 - axis] || !competing[1 - axis] || distances[axis] >= distances[1 - axis]));
      });
      if (!chosen || !pin(chosen, hold.screenStart)) return;
      stopMotion(chosen.key);
      try { mount.setPointerCapture(event.pointerId); }
      catch { release(null, true); return; }
      hold.dragging = true;
      chosen.viewport.setAttribute("data-fairy-scroll-dragging", "");
      blockClick();
    }
    const pane = panes.get(hold.key);
    const coords = pane && local(pane.viewport, event.clientX, event.clientY);
    if (!coords) return;
    event.preventDefault();
    const step = Math.max(1 / 60, (event.timeStamp - hold.lastTime) / 1000);
    const frames = step * 60 - 1;
    const blend = Math.min(1, step * 10);
    const position = coords.point.map((point, axis) => {
      if (!pane.axes[axis]) return pane.position[axis];
      const decay = frames > 1 ? .833 ** frames : 1;
      hold.velocity[axis] = hold.velocity[axis] * decay * (1 - blend) - (point - hold.last[axis]) / step * blend;
      const moved = Math.trunc(hold.initial[axis] + hold.origin[axis] - point);
      const edge = clamp(moved, 0, pane.limit[axis]);
      if (!pane.bounce) return edge;
      return edge + Math.trunc(clamp((moved - edge) / 2, -pane.extent[axis] / 2, pane.extent[axis] / 2));
    });
    hold.scale = coords.scale;
    hold.last = coords.point;
    hold.lastTime = event.timeStamp;
    pane.move(position);
  }

  return {
    attach(pane) {
      pane.viewport.setAttribute("data-fairy-scroll-draggable", "");
      pane.viewport.addEventListener("pointerdown", (event) => begin(pane, event));
    },
    stopMotion,
    animateTo(key, position) {
      const pane = panes.get(key);
      if (!pane || !window?.requestAnimationFrame) return false;
      const start = window.performance.now();
      motions.set(key, position.map((to, axis) => ({ from: pane.position[axis], to, start, duration: scrollCommandTime })));
      if (!frame) frame = window.requestAnimationFrame(drawMotion);
      return true;
    },
    moving: (key) => hold?.key === key || motions.has(key),
    commit(next) {
      const before = panes;
      panes = next;
      for (const key of new Set([hold?.key, ...motions.keys()])) {
        if (key === undefined) continue;
        const pane = panes.get(key);
        if (pane && before.has(key)) {
          pane.move(before.get(key).position, false);
          if (hold?.key === key && hold.dragging) pane.viewport.setAttribute("data-fairy-scroll-dragging", "");
        } else {
          stopMotion(key);
          if (hold?.key === key) release(null, true, true);
        }
      }
    },
    dispose() {
      release(null, true, true);
      cancelClick?.abort();
      for (const key of motions.keys()) stopMotion(key);
      panes.clear();
    },
  };
}

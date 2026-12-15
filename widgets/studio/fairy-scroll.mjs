const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const returnTime = 300;
// FairyGUI Editor Test uses a half-second tween for programmatic scrolling.
const scrollCommandTime = .5;
const f32 = Math.fround;

export function scrollScreenScale(node) {
  const matrix = node.getScreenCTM();
  return [matrix && Math.hypot(matrix.a, matrix.b) || 1, matrix && Math.hypot(matrix.c, matrix.d) || 1];
}

export function encodeScrollWheel(svg, event) {
  if (event.ctrlKey || event.metaKey) return;
  const mode = event.deltaMode;
  const delta = [event.deltaX, event.deltaY];
  if (!delta.every(Number.isFinite) || !delta.some(Boolean)) return;
  const page = mode === 2;
  const scale = scrollScreenScale(svg);
  return {
    delta: delta.map((value, axis) => clamp(page ? value : value * (mode === 1 ? 16 : 1) / scale[axis], -4096, 4096)),
    page,
    shift: Boolean(event.shiftKey),
  };
}

export function dispatchScrollWheel(svg, key, { delta, page, shift }) {
  if (!svg) return;
  const { CSS, WheelEvent } = svg.ownerDocument.defaultView;
  const pane = svg.querySelector(`[data-fairy-scroll-key="${CSS.escape(key)}"]`);
  if (!pane?.getClientRects().length) return;
  const scale = scrollScreenScale(svg);
  pane.dispatchEvent(new WheelEvent("wheel", {
    deltaX: page ? delta[0] : delta[0] * scale[0],
    deltaY: page ? delta[1] : delta[1] * scale[1],
    deltaMode: page ? 2 : 0, shiftKey: shift, bubbles: true, cancelable: true,
  }));
}

export function scrollMotionOptions(flags, settings = {}) {
  const effect = (on, off, fallback) => Boolean(flags & on) ||
    !(flags & off) && ![false, 0, "false", "0"].includes(fallback);
  return {
    touch: effect(16, 32, settings.defaultScrollTouchEffect),
    bounce: effect(64, 128, settings.defaultScrollBounceEffect),
    inertia: !(flags & 256),
    pageMode: Boolean(flags & 8),
    snap: Boolean(flags & 2),
    displayInDemand: Boolean(flags & 4),
    floating: Boolean(flags & 1024),
    barOnLeft: Boolean(flags & 1),
    maskDisabled: Boolean(flags & 512),
    dontClipMargin: Boolean(flags & 2048),
  };
}

export function alignScrollPage(target, extent, limit, contentLength, threshold, start, released) {
  let page = Math.floor(target / extent);
  const change = target - start;
  const fraction = Math.abs(change) > extent ? .5 : change > 0 ? threshold : 1 - threshold;
  const available = Math.min(extent, contentLength - (page + 1) * extent);
  if (target > limit) page = Math.ceil(limit / extent);
  else if (target - page * extent > available * fraction) page++;
  const initialPage = Math.floor(start / extent);
  if (released !== undefined && Math.abs(Math.floor(released / extent) - initialPage) <= 1) {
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

export function listItemScrollPosition(position, viewport, limit, rect, pageMode, unityPlay) {
  const target = position.slice();
  for (const axis of [1, 0]) {
    if (limit[axis] <= 0) continue;
    const start = rect[axis];
    const length = rect[axis + 2];
    const extent = viewport[axis];
    const edge = position[axis] + extent;
    const leading = start <= position[axis] || length >= extent;
    if (leading) {
      if (start + length >= edge) return target;
      target[axis] = start;
    } else if (start + length > edge) {
      target[axis] = start + length - extent;
      if (length <= extent / 2) target[axis] += length;
    } else continue;
    // Unity ScrollToView queues the exact X after its page request on the leading edge.
    if (pageMode && !(unityPlay && axis === 0 && leading)) target[axis] = Math.floor(start / extent) * extent;
    target[axis] = clamp(target[axis], 0, limit[axis]);
  }
  return target;
}

export function scrollRefreshGeometry(axis, position, extent, length, limit) {
  const before = -position[axis];
  const after = position[axis] - limit[axis];
  const start = limit[axis] > 0 ? length[axis] - position[axis] :
    Math.max(extent[axis] - position[axis], extent[axis] - length[axis]);
  return [
    before > 0 ? { start: 0, size: before } : null,
    after > 0 ? { start, size: limit[axis] > 0 ? after : extent[axis] - start } : null,
  ];
}

function motionTracks(pane, from, drag, time, cancelled, start) {
  const elapsedFrames = Math.max(0, (time - drag.lastTime) * .06 - 1);
  const outside = from.some((value, axis) => value < 0 || value > pane.limit[axis]);
  const durations = [returnTime, returnTime];
  let target = from.map((value, axis) => {
    if (outside) return clamp(value, 0, pane.limit[axis]);
    if (cancelled || !pane.inertia || !pane.axes[axis]) return value;
    const velocity = drag.velocity[axis] * (elapsedFrames > 1 ? .833 ** elapsedFrames : 1);
    const scale = drag.scale[axis] * (drag.touch ? pane.touchStageScale() : 1);
    const speed = Math.abs(velocity * scale);
    const threshold = pane.pageMode || !drag.touch ? 500 : 1000;
    const gain = clamp((speed - threshold) / threshold, 0, 1) ** 2;
    if (!gain) return value;
    const seconds = Math.log(60 / (speed * gain)) / Math.log(pane.deceleration) / 60;
    durations[axis] = Math.max(returnTime, seconds * 1000);
    return value + Math.trunc(velocity * gain * seconds * .4);
  });
  if (!outside) target = pane.align(target, drag.initial, from);
  return target.map((value, axis) => {
    const to = pane.bounce ? value : clamp(value, 0, pane.limit[axis]);
    return { from: from[axis], to, start, duration: durations[axis] };
  });
}

export function createScrollPlayback(mount, unity = false) {
  const window = mount.ownerDocument.defaultView;
  let panes = new Map();
  let bars = new Map();
  const motions = new Map();
  let hold, remote, localBar;
  let frame = 0;
  let cancelClick;

  function stopMotion(key, finishCommand = false) {
    const motion = motions.get(key);
    if (!motion) return false;
    motions.delete(key);
    if (finishCommand && motion.destination) panes.get(key)?.move(motion.destination, false);
    if (!motions.size && frame) {
      window.cancelAnimationFrame(frame);
      frame = 0;
    }
    return true;
  }

  function animateTo(key, position) {
    const pane = panes.get(key);
    if (!pane || !window?.requestAnimationFrame) return false;
    const destination = position.map((value, axis) => Math.trunc(clamp(value, 0, pane.limit[axis])));
    if (destination.every((value, axis) => value === pane.position[axis])) {
      stopMotion(key);
      return true;
    }
    motions.set(key, { origin: pane.position.slice(), destination, at: window.performance.now(), elapsed: 0 });
    pane.move(pane.position, false);
    if (!frame) frame = window.requestAnimationFrame(drawMotion);
    return true;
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
    for (const [key, motion] of motions) {
      const pane = panes.get(key);
      if (!pane?.viewport.isConnected) { motions.delete(key); continue; }
      if (motion.destination) {
        motion.elapsed = f32(motion.elapsed + f32(Math.max(0, time - motion.at) / 1000));
        motion.at = time;
        const done = motion.elapsed >= scrollCommandTime;
        const shifted = f32(f32(motion.elapsed / scrollCommandTime) - 1);
        const eased = f32(f32(f32(shifted * shifted) * shifted) + 1);
        const position = done ? motion.destination : motion.origin.map((from, axis) => {
          const delta = f32(motion.destination[axis] - from);
          return clamp(f32(from + Math.trunc(f32(delta * eased))), 0, pane.limit[axis]);
        });
        if (done) motions.delete(key);
        pane.move(position, false);
        if (done) pane.idle();
        continue;
      }
      const position = motion.tracks.map((track, axis) => {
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
      const done = motion.tracks.every((track) => track.from === track.to);
      if (done) motions.delete(key);
      pane.move(position);
      if (done) pane.idle();
    }
    if (motions.size) frame = window.requestAnimationFrame(drawMotion);
  }

  function release(event, cancelled = false, discard = false) {
    if (!hold || (event && event.pointerId !== hold.id)) return;
    const screen = event && [event.clientX, event.clientY];
    finishHold(event?.timeStamp ?? window.performance.now(), cancelled, discard, screen?.every(Number.isFinite) ? screen : null);
  }

  function finishHold(time, cancelled, discard, screen) {
    const ended = hold;
    hold = undefined;
    ended.listeners?.abort();
    const order = new Set();
    // FairyGUI releases the hit ancestry before the remaining captured panes.
    const hit = !discard && screen && mount.ownerDocument.elementFromPoint?.(...screen);
    for (let node = hit && mount.contains(hit) ? hit : null; node && node !== mount; node = node.parentNode) {
      const key = node.getAttribute?.("data-fairy-scroll-gesture");
      if (ended.drags.has(key)) order.add(key);
    }
    for (const key of ended.drags.keys()) order.add(key);
    if (ended.captured && mount.hasPointerCapture?.(ended.id)) mount.releasePointerCapture(ended.id);
    const start = ended.listeners ? time : window.performance.now();
    for (const key of order) {
      const pane = panes.get(key);
      if (!pane) continue;
      pane.viewport.removeAttribute("data-fairy-scroll-dragging");
      const drag = ended.drags.get(key);
      if (discard || !drag.dragging && !drag.interrupted) continue;
      const tracks = motionTracks(pane, pane.position, drag, time, cancelled, start);
      if (tracks.some(({ from, to }) => from !== to)) {
        motions.set(key, { tracks });
        if (!frame) frame = window.requestAnimationFrame(drawMotion);
      } else pane.idle();
    }
  }

  function local(viewport, x, y, matrix = viewport.getScreenCTM()) {
    if (!matrix) return null;
    const m = matrix.inverse();
    const point = [f32(m.a * x + m.c * y + m.e), f32(m.b * x + m.d * y + m.f)];
    return point.every(Number.isFinite) ? { point, scale: [Math.hypot(matrix.a, matrix.b), Math.hypot(matrix.c, matrix.d)] } : null;
  }

  function begin(pane, event) {
    if (panes.get(pane.key) !== pane || localBar || event.isTrusted === false || event.defaultPrevented || event.button !== 0 || event.isPrimary === false ||
        event.target.closest?.("input, textarea, select, [contenteditable], [role=slider], [data-fairy-scrollbar]")) return;
    cancelRemote();
    if (!hold) {
      const listeners = new AbortController();
      startHold(event.pointerId, event.pointerType === "touch", [event.clientX, event.clientY], event.timeStamp, listeners);
      const options = { capture: true, signal: listeners.signal };
      window.addEventListener("pointermove", move, options);
      window.addEventListener("pointerup", release, options);
      window.addEventListener("pointercancel", release, options);
      window.addEventListener("blur", (blur) => {
        if (blur.target === window) release(null, true);
      }, options);
      mount.addEventListener("lostpointercapture", (pointer) => {
        if (pointer.target === mount) release(pointer, true);
      }, options);
    }
    if (hold.id === event.pointerId) addCandidate(pane);
  }

  function startHold(id, touch, screenStart, time, listeners) {
    hold = { id, touch, listeners, screenStart, time, drags: new Map(), axisFlags: 0 };
  }

  function addCandidate(pane) {
    if (hold.drags.has(pane.key)) return;
    const coords = local(pane.viewport, ...hold.screenStart);
    if (!coords) return;
    const interrupted = stopMotion(pane.key, true);
    hold.drags.set(pane.key, {
      origin: coords.point, last: coords.point, scale: coords.scale, initial: pane.position.slice(),
      velocity: [0, 0], lastTime: hold.time, touch: hold.touch, interrupted,
    });
    if (interrupted && !hold.consumed) {
      hold.consumed = true;
      if (hold.listeners) blockClick();
    }
  }

  function crossedThreshold(gesture, pane, drag, point) {
    const [x, y] = point.map((value, axis) => Math.abs(f32(value - drag.origin[axis])));
    const threshold = drag.touch ? pane.touchSensitivity : 8;
    const [horizontal, vertical] = pane.axes;
    const flags = (horizontal ? 1 : 0) | (vertical ? 2 : 0);
    gesture.axisFlags |= flags;
    if (horizontal && vertical) return Math.max(x, y) >= threshold;
    return horizontal ? x >= threshold && (!(gesture.axisFlags & 2) || x >= y)
      : y >= threshold && (!(gesture.axisFlags & 1) || y >= x);
  }

  function move(event) {
    if (event.pointerId === hold?.id && moveHold([event.clientX, event.clientY], event.timeStamp)) event.preventDefault();
  }

  function moveHold(screen, time, fixedPane) {
    const gesture = hold;
    let moved = false;
    for (const [key, drag] of gesture.drags) {
      if (hold !== gesture) break;
      if (gesture.owner !== undefined && gesture.owner !== key) continue;
      const pane = panes.get(key);
      const coords = pane?.viewport.isConnected && local(pane.viewport, screen[0], screen[1],
        fixedPane?.viewport === pane.viewport ? fixedPane.matrix : undefined);
      if (!coords) continue;
      if (!drag.dragging) {
        if (!crossedThreshold(gesture, pane, drag, coords.point)) continue;
        stopMotion(key);
        if (gesture.listeners && !gesture.captured) {
          try { mount.setPointerCapture(gesture.id); }
          catch { release(null, true); return moved; }
          gesture.captured = true;
        }
        if (!gesture.consumed && gesture.listeners) blockClick();
        if (unity) gesture.owner = key;
        drag.dragging = gesture.consumed = true;
        pane.viewport.setAttribute("data-fairy-scroll-dragging", "");
      }
      movePane(pane, drag, coords, time);
      moved = true;
    }
    return moved;
  }

  function movePane(pane, drag, coords, time) {
    const step = Math.max(1 / 60, (time - drag.lastTime) / 1000);
    const frames = step * 60 - 1;
    const blend = Math.min(1, step * 10);
    const position = coords.point.map((point, axis) => {
      if (!pane.axes[axis]) return pane.position[axis];
      const decay = frames > 1 ? .833 ** frames : 1;
      drag.velocity[axis] = drag.velocity[axis] * decay * (1 - blend) - (point - drag.last[axis]) / step * blend;
      const travel = -f32(f32(point - f32(drag.initial[axis])) - drag.origin[axis]);
      const moved = unity ? Math.trunc(travel) : travel;
      const edge = clamp(moved, 0, pane.limit[axis]);
      if (!pane.bounce) return edge;
      if (pane.pullLimits) {
        const [header, footer] = pane.pullLimits;
        return f32(edge + Math.trunc(clamp(f32(moved - edge) / 2, -footer[axis], header[axis])));
      }
      const overshoot = clamp(f32(moved - edge), -pane.extent[axis], pane.extent[axis]);
      return f32(edge + Math.trunc(overshoot / 2));
    });
    drag.scale = coords.scale;
    drag.last = coords.point;
    drag.lastTime = time;
    pane.move(position);
  }

  function scrollPoint([x, y], m = mount.firstElementChild?.getScreenCTM()) {
    const point = m && [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f];
    return point?.every(Number.isFinite) ? point : null;
  }

  function closeRemote(cancelled, discard = false) {
    if (!remote) return false;
    const ended = remote;
    remote = undefined;
    window.clearTimeout(ended.timeout);
    const content = hold?.id === ended;
    const consumed = !content || Boolean(hold.consumed);
    if (content) finishHold(ended.elapsed, cancelled, discard, !cancelled && scrollPoint(ended.point));
    return consumed;
  }

  function cancelRemote(discard = false) {
    return closeRemote(true, discard);
  }

  function relay(key, origin, { id, phase, samples, touch }) {
    if (phase === "start") {
      if (remote || hold || localBar) return false;
      const point = scrollPoint(samples[0]);
      if (!point) return false;
      const bar = bars.get(key);
      const pane = panes.get(key);
      const next = { id, key, origin, elapsed: 0, point: samples[0] };
      if (bar?.node.isConnected) {
        const grab = bar.grab(point);
        if (!Number.isFinite(grab)) return false;
        next.grab = grab;
      } else if (pane?.viewport.isConnected && pane.viewport.hasAttribute("data-fairy-scroll-gesture")) {
        startHold(next, touch, point, 0);
        for (let node = pane.viewport; node && node !== mount; node = node.parentNode) {
          const candidate = panes.get(node.getAttribute?.("data-fairy-scroll-gesture"));
          if (candidate?.viewport === node) addCandidate(candidate);
        }
        if (!hold.drags.size) { hold = undefined; return false; }
      } else return false;
      remote = next;
    } else {
      if (remote?.id !== id || remote.origin !== origin || remote.key !== key) return false;
      if (phase === "cancel") return cancelRemote();
      const bar = bars.get(key);
      // Only the content moves inside a single pane. Read its geometry before the
      // first transform write, but keep remeasuring nested panes as their parents move.
      const stage = samples.length > 1 ? mount.firstElementChild?.getScreenCTM() : undefined;
      const viewport = stage && hold?.drags.size === 1 && panes.get(key)?.viewport;
      const fixedPane = viewport ? { viewport, matrix: viewport.getScreenCTM() } : undefined;
      for (const [index, [x, y, time]] of samples.entries()) {
        if (time < remote.elapsed) continue;
        const moved = x !== remote.point[0] || y !== remote.point[1];
        const terminal = phase === "end" && index === samples.length - 1;
        if (moved || !terminal) {
          const point = scrollPoint([x, y], stage);
          if (!point) return cancelRemote();
          if (hold?.id === remote) moveHold(point, time, fixedPane);
          else bar?.move?.(point, remote.grab);
          remote.point = [x, y];
        }
        remote.elapsed = time;
      }
      if (phase === "end") return closeRemote(false);
    }
    window.clearTimeout(remote.timeout);
    remote.timeout = window.setTimeout(cancelRemote, 3000);
    return hold?.id === remote ? Boolean(hold.consumed) : true;
  }

  return {
    attach(pane) {
      pane.viewport.setAttribute("data-fairy-scroll-draggable", "");
      pane.viewport.addEventListener("pointerdown", (event) => begin(pane, event));
    },
    stopMotion,
    animateTo,
    destination: (key) => motions.get(key)?.destination,
    moving(key) {
      const drag = hold?.drags.get(key);
      return drag?.dragging || drag?.interrupted || motions.has(key);
    },
    relay, cancelRemote,
    claimBar(node) { cancelRemote(); localBar = node; },
    releaseBar(node) { if (localBar === node) localBar = undefined; },
    commit(next, nextBars = new Map()) {
      const before = panes;
      panes = next;
      bars = nextBars;
      if (!localBar?.isConnected) localBar = undefined;
      for (const key of before.keys()) if (!panes.has(key)) stopMotion(key);
      if (hold) {
        for (const key of hold.drags.keys()) {
          if (panes.get(key)?.viewport.hasAttribute("data-fairy-scroll-gesture")) continue;
          before.get(key)?.viewport.removeAttribute("data-fairy-scroll-dragging");
          hold.drags.delete(key);
          if (hold.owner === key) hold.owner = undefined;
        }
        if (!hold.drags.size) {
          if (hold.id === remote) cancelRemote(true);
          else release(null, true, true);
        }
      }
      if (remote && !hold && !bars.has(remote.key)) cancelRemote(true);
      for (const [key, pane] of panes) {
        const previous = before.get(key);
        const binding = pane.pageBinding;
        const older = previous?.pageBinding;
        const sameBinding = binding && older?.controller === binding.controller && older.axis === binding.axis;
        const dragging = hold?.drags.get(key)?.dragging;
        const newPage = sameBinding && binding.id !== older.id;
        const resized = sameBinding && (previous.extent[binding.axis] !== pane.extent[binding.axis] ||
          previous.limit[binding.axis] !== pane.limit[binding.axis]);
        if (newPage && !dragging && window?.requestAnimationFrame) {
          const target = pane.position.slice();
          pane.move(previous.position.map((value, axis) => clamp(value, 0, pane.limit[axis])), false);
          animateTo(key, target);
        } else if (newPage || resized || ((binding || older) && !sameBinding)) {
          stopMotion(key);
        } else if (previous && (sameBinding || hold?.drags.has(key) || motions.has(key))) {
          pane.move(previous.position, false);
        }
        if (dragging) pane.viewport.setAttribute("data-fairy-scroll-dragging", "");
        if (binding) pane.observe();
      }
    },
    dispose() {
      cancelRemote(true);
      if (hold) release(null, true, true);
      cancelClick?.abort();
      for (const key of motions.keys()) stopMotion(key);
      panes.clear();
      bars.clear();
    },
  };
}

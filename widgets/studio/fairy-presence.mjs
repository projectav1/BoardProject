import { panelCursorAt, panelCursorControl, validPanelCursorKey } from "./fairy-live-panels.mjs";
import { toolbarCursorArea, toolbarCursorSelector } from "./fairy-cursor-controls.mjs";
import { diffLiveScene, patchLiveScene } from "./fairy-live-scene.mjs";

const interval = 120;
const liveInterval = 50;
const outgoingLimit = 20;
const dragSampleLimit = 32;
const interactionRetryLifetime = 4000;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const within = ([x, y], { left, top, width, height }) => x >= left && x < left + width && y >= top && y < top + height;
const finitePair = (value) => Array.isArray(value) && value.length === 2 && value.every(Number.isFinite);
const unitPair = (value) => finitePair(value) && value.every((axis) => axis >= 0 && axis <= 1);
const mirroredAreas = new Set(["library", "hierarchy", "inspector", "states", "tabs"]);

const isDragMove = (action) => action?.kind === "play-scroll-drag" && action.value.phase === "move";
export const isSliderSample = (action) => action?.kind === "play-slider" && typeof action.value === "number";
export const isLatestPlaySample = (action) => action?.kind === "play-input" && typeof action.value === "string" || isSliderSample(action);

export function enqueueCanvasInteraction(queue, action) {
  const tail = queue.at(-1);
  const sameTarget = tail?.path === action.path && tail?.revision === action.revision && tail?.key === action.key &&
    tail?.playSession === action.playSession;
  const latest = isLatestPlaySample(action);
  if (sameTarget && latest && tail?.kind === action.kind && isLatestPlaySample(tail)) {
    queue[queue.length - 1] = action;
    return true;
  }
  if (sameTarget && action.kind === "play-scroll-drag" && action.value.phase !== "start" &&
      isDragMove(tail) && tail.value.id === action.value.id) {
    const value = action.value;
    if (value.phase === "cancel") queue[queue.length - 1] = action;
    else {
      const firstTime = value.samples[0]?.[2] ?? Infinity;
      const earlier = tail.value.samples.filter(([, , time]) => time <= firstTime);
      const samples = [...earlier, ...value.samples].slice(-dragSampleLimit);
      queue[queue.length - 1] = { ...action, value: { ...value, samples } };
    }
    return true;
  }
  if (queue.length >= outgoingLimit) {
    if (isDragMove(action)) return false;
    let disposable = queue.findIndex(isLatestPlaySample);
    if (disposable === -1 && !latest) disposable = queue.findIndex(isDragMove);
    if (disposable === -1) return false;
    queue.splice(disposable, 1);
  }
  queue.push(action);
  return true;
}

function artFrame(svg) {
  const matrix = svg?.getScreenCTM();
  const box = svg?.viewBox?.baseVal;
  if (!(matrix?.a > 0 && matrix.d > 0 && box?.width > 0 && box.height > 0)) return null;
  return { left: matrix.e + matrix.a * box.x, top: matrix.f + matrix.d * box.y,
    width: matrix.a * box.width, height: matrix.d * box.height };
}

export function installCanvasPresence({ viewport, scene, context, request, followedCanvas, onRevision, onLive, onInteraction }) {
  const session = crypto.randomUUID();
  const layer = document.createElement("div");
  layer.className = "canvas-presence";
  layer.setAttribute("aria-hidden", "true");
  const regions = new Map([
    ["topbar", document.querySelector(".topbar")],
    ["library", document.getElementById("packages-panel")],
    ["hierarchy", document.querySelector(".hierarchy-panel")],
    ["inspector", document.getElementById("right-panel")],
    ["tabs", document.querySelector(".canvas-top")],
    ["tools", document.getElementById("preview-tools")],
    ["states", document.getElementById("states-strip")],
    ["strip", document.getElementById("preview-strip")],
    ["rail", document.getElementById("canvas-rail")],
    ["footer", document.querySelector(".canvas-footer")],
    ["canvas", viewport],
    ["workspace", document.getElementById("workspace")],
  ]);
  const app = document.documentElement;
  const cursors = new Map();
  const art = () => scene.querySelector(":scope > svg");
  const appFrame = () => ({ left: 0, top: 0, width: app.clientWidth, height: app.clientHeight });
  const regionElement = (area) => (mirroredAreas.has(area) && document.querySelector(`[data-fairy-live-panel="${area}"]`)) || regions.get(area);
  const frameOf = (element) => {
    const bounds = element?.getBoundingClientRect();
    return bounds?.width > 0 && bounds.height > 0 ? bounds : null;
  };
  const regionFrame = (area) => area === "canvas" ? artFrame(art()) : frameOf(regionElement(area));
  const canvasFrame = () => {
    const { left, top } = viewport.getBoundingClientRect();
    return { left: left + viewport.clientLeft, top: top + viewport.clientTop, width: viewport.clientWidth, height: viewport.clientHeight };
  };
  let scope = null, workspace = null, url, pointer, timer, pending, pendingWait, away;
  let sequence = 0, lastRequest = -Infinity, retryAt = 0;
  let presenceVersion;
  let presenceGzip = false, gzipUnavailable = false;
  let liveVersion = 0, publication, watched;
  let publicationBlocked = false;
  let acknowledgedVersion = 0, acknowledgedSceneVersion = 0, acknowledgedScene;
  let sharesSceneDelta = false;
  let livePeers = [], participants = [];
  let pendingInteraction, interactionAck = 0, reliableInteractions = false, scopedPlaySessions = false, sharesTooltips = false;
  const outgoing = [];

  function position(animate = false) {
    if (!url || !cursors.size) {
      layer.remove();
      return;
    }
    if (!layer.isConnected) document.body.append(layer);
    const view = appFrame();
    const followed = followedCanvas?.();
    const clip = followed ? followed.viewport.getBoundingClientRect() : canvasFrame();
    const frames = new Map();
    const project = (point, frame) => [frame.left + frame.width * point[0], frame.top + frame.height * point[1]];
    for (const { marker, label, area, point, screen, target, moved, liveId, followedOnly } of cursors.values()) {
      if (!frames.has(area)) frames.set(area, area === "canvas" && followed ? artFrame(followed.svg) : regionFrame(area));
      const matchesFollowed = liveId === followed?.id;
      const visibleHere = !followedOnly || matchesFollowed;
      const frame = visibleHere && (area !== "canvas" || !followed || matchesFollowed) ? frames.get(area) : null;
      let coordinate = frame && project(point, frame);
      if (visibleHere && target) {
        const toolbar = toolbarCursorArea(target.key) === area;
        const control = toolbar ? document.getElementById(target.key.slice(8)) : panelCursorControl(regionElement(area), target.key);
        const bounds = frameOf(control);
        const region = toolbar ? frameOf(regions.get(area)) : frame;
        const tip = bounds && project(target.point, bounds);
        if (tip && region && within(tip, region)) coordinate = tip;
      }
      if (visibleHere && area !== "canvas" && (!coordinate || !within(coordinate, view)) && screen) {
        coordinate = project(screen, view).map((axis, index) => Math.min(axis, (index === 0 ? view.width : view.height) - 1));
      }
      marker.hidden = !coordinate || !within(coordinate, view) || (area === "canvas" && !within(coordinate, clip));
      if (marker.hidden) continue;
      const [x, y] = coordinate;
      marker.toggleAttribute("data-moving", animate && moved);
      marker.style.transform = `translate(${x}px, ${y}px)`;
      const leftRoom = x - 18;
      const rightRoom = view.width - x - 17;
      const left = rightRoom < Math.min(200, label.scrollWidth) && leftRoom > rightRoom;
      marker.toggleAttribute("data-left", left);
      label.style.maxWidth = clamp(left ? leftRoom : rightRoom, 0, 200) + "px";
      marker.toggleAttribute("data-up", y + label.offsetHeight + 16 > view.height);
    }
  }

  function paint(peers) {
    const seen = new Set();
    for (const { id, liveId, name, color, area = "canvas", point, screen, target, followedOnly } of peers) {
      if (!regions.has(area) || !(area === "canvas" ? finitePair(point) : unitPair(point))) continue;
      seen.add(id);
      let cursor = cursors.get(id);
      if (!cursor) {
        const marker = document.createElement("div");
        marker.className = "canvas-peer-cursor";
        const shape = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        shape.setAttribute("viewBox", "0 0 18 21");
        const arrow = document.createElementNS(shape.namespaceURI, "path");
        arrow.setAttribute("d", "M1.4 1.4v16.3l4.4-4.3 3.1 6 2.9-1.5-3-5.9 6-.8z");
        shape.append(arrow);
        const label = document.createElement("bdi");
        marker.append(shape, label);
        layer.append(marker);
        cursor = { marker, label };
        cursors.set(id, cursor);
      }
      if (cursor.label.textContent !== name) cursor.label.textContent = name;
      cursor.marker.style.setProperty("--peer-color", color);
      const fallback = unitPair(screen) ? screen : undefined;
      const known = toolbarCursorArea(target?.key) === area || mirroredAreas.has(area) && validPanelCursorKey(target?.key);
      const control = known && unitPair(target.point) ? target : undefined;
      cursor.moved = Boolean(cursor.point && (cursor.area !== area || cursor.point.some((axis, index) => axis !== point[index]) ||
        fallback?.some((axis, index) => axis !== cursor.screen?.[index]) || control?.key !== cursor.target?.key ||
        control?.point.some((axis, index) => axis !== cursor.target?.point[index])));
      cursor.area = area;
      cursor.liveId = liveId;
      cursor.followedOnly = followedOnly;
      cursor.point = point;
      cursor.screen = fallback;
      cursor.target = control;
    }
    for (const [id, { marker }] of cursors) {
      if (seen.has(id)) continue;
      marker.remove();
      cursors.delete(id);
    }
    position(true);
  }

  async function send(target, location, { keepalive = false, signal, live, watch, command, ack, since, active } = {}) {
    const body = JSON.stringify({ session, sequence: ++sequence, ...(location ?? { point: null }), active, live, watch,
      interaction: command?.action, interactionSequence: command?.id, interactionAck: ack, since });
    if ((live?.scene || live?.delta) && presenceGzip && !gzipUnavailable && body.length >= 4096 && typeof CompressionStream === "function") {
      const compressed = await new Response(new Blob([body]).stream().pipeThrough(new CompressionStream("gzip"))).blob().catch(() => null);
      if (compressed && compressed.size < body.length) {
        try {
          return await request(target, { method: "POST", body: compressed, signal,
            headers: { "Content-Type": "application/json", "Content-Encoding": "gzip" } });
        } catch (error) {
          if (error?.status !== 415) throw error;
          gzipUnavailable = true;
        }
      }
    }
    return request(target, { method: "POST", body, keepalive, signal });
  }

  function coordinates() {
    const view = appFrame();
    if (!pointer || !within(pointer.position, view)) return null;
    const [x, y] = pointer.position;
    // Pointer capture can retarget moves to the canvas while the pointer is over a panel.
    const target = document.elementFromPoint(x, y) ?? pointer.target;
    const toolbarControl = target?.closest?.(toolbarCursorSelector);
    const toolbarKey = toolbarControl && "control:" + toolbarControl.id;
    const toolbarArea = toolbarCursorArea(toolbarKey);
    let area = toolbarArea ?? [...regions.keys()].find((name) => target && regionElement(name)?.contains(target)) ?? "workspace";
    let frame = toolbarArea ? frameOf(regions.get(area)) : regionFrame(area);
    if (area === "canvas" && frame && within(pointer.position, canvasFrame())) {
      const point = [(x - frame.left) / frame.width, (y - frame.top) / frame.height];
      if (point.every((axis) => Math.abs(axis) <= 1000)) return { area, point: point.map((axis) => Number(axis.toFixed(5))) };
    }
    if (area === "canvas" || !frame) {
      area = "workspace";
      frame = regionFrame(area) ?? view;
    }
    const normalize = ({ left, top, width, height }) => [(x - left) / width, (y - top) / height]
      .map((axis) => Number(clamp(axis, 0, 1).toFixed(5)));
    const component = new URLSearchParams(url.split("?", 2)[1]).get("path");
    const anchor = toolbarArea && component ? { key: toolbarKey, control: toolbarControl }
      : mirroredAreas.has(area) ? panelCursorAt(regionElement(area), target) : undefined;
    const bounds = frameOf(anchor?.control);
    return { area, point: normalize(frame), screen: normalize(view),
      target: bounds && within(pointer.position, bounds)
        ? { key: anchor.key, point: normalize(bounds) } : undefined };
  }

  function schedule(delay = 0, changed = false) {
    if (!url) return;
    if (pending) {
      // A held poll has no unconfirmed edits or Play commands. Send locally generated work without waiting for it.
      if (!changed || !pendingWait) return;
      pending.abort();
      pending = undefined;
      pendingWait = false;
    }
    clearTimeout(timer);
    const now = performance.now();
    timer = setTimeout(sync, Math.max(delay, lastRequest + (presenceVersion === undefined ? interval : liveInterval) - now, retryAt - now));
  }

  function resetAcknowledgment() {
    acknowledgedVersion = 0;
    acknowledgedSceneVersion = 0;
    acknowledgedScene = undefined;
  }

  function notifyLive(view) {
    onLive?.({ peers: livePeers, view, participants });
  }

  function publishLive(nextScene, dirty = false, tooltip = null) {
    if ((context() || null) !== scope) refresh();
    if (!scope || publicationBlocked) return;
    const next = nextScene ?? null;
    const previous = publication?.scene ?? null;
    const changedDirty = Boolean(next && dirty);
    if (next === previous && changedDirty === Boolean(publication?.dirty) && tooltip === (publication?.tooltip ?? null)) return;
    publication = { version: ++liveVersion, dirty: changedDirty, scene: next,
      gesture: next === previous ? publication?.gesture ?? null : null, tooltip };
    schedule(0, true);
  }

  function publishGesture(nextGesture) {
    if ((context() || null) !== scope) refresh();
    if (!publication?.scene) return;
    const gesture = nextGesture ?? null;
    if (gesture === publication.gesture || JSON.stringify(gesture) === JSON.stringify(publication.gesture)) return;
    publication = { ...publication, version: ++liveVersion, gesture };
    schedule(0, true);
  }

  function watchLive(id) {
    if ((context() || null) !== scope) refresh();
    const next = scope && typeof id === "string" && id ? id : null;
    if ((watched?.id ?? null) === next) return;
    outgoing.length = 0;
    pendingInteraction = undefined;
    watched = next ? { id: next, version: 0 } : undefined;
    notifyLive(null);
    schedule(0, true);
  }

  function interact(id, action) {
    if (!url || watched?.id !== id || !enqueueCanvasInteraction(outgoing, action)) return false;
    schedule(0, true);
    return true;
  }

  function receiveLive(descriptors, view, watch, roster) {
    livePeers = Array.isArray(descriptors) ? descriptors : [];
    participants = Array.isArray(roster) ? roster : [];
    let accepted;
    if (watch && watched === watch) {
      const available = livePeers.some((peer) => peer?.id === watch.id);
      if (available && view?.id === watch.id && Number.isSafeInteger(view.version) && view.version > watch.version) {
        let scene = view.scene;
        if (!scene && watch.scene && watch.sceneVersion !== undefined) {
          if (view.sceneVersion === watch.sceneVersion) scene = watch.scene;
          else if (view.delta?.base === watch.sceneVersion) scene = patchLiveScene(watch.scene, view.delta.changes);
        }
        if (scene) {
          watch.version = view.version;
          watch.sceneVersion = view.sceneVersion;
          watch.scene = scene;
          accepted = { ...view, scene };
        } else {
          watch.sceneVersion = undefined;
          watch.scene = undefined;
          presenceVersion = undefined;
        }
      } else if (watch.version && (view === null || !available)) {
        watch.version = 0;
        watch.sceneVersion = undefined;
        watch.scene = undefined;
        accepted = null;
      }
    }
    notifyLive(accepted);
  }

  async function sync() {
    if (!url || pending) return;
    if ((context() || null) !== scope) { refresh(); return; }
    const target = url;
    const location = coordinates();
    const update = publication?.version !== acknowledgedVersion ? publication : undefined;
    let scene = update?.scene !== acknowledgedScene ? update?.scene : undefined;
    if (scene?.options.playSession && !scopedPlaySessions) {
      scene = { ...scene, options: { ...scene.options, playSession: undefined } };
    }
    const changes = scene && sharesSceneDelta && acknowledgedScene && diffLiveScene(acknowledgedScene, scene);
    const delta = changes && Object.keys(changes).length ? { base: acknowledgedSceneVersion, changes } : undefined;
    const live = update && (update.scene ? { version: update.version, dirty: update.dirty,
      ...(delta ? { delta } : { scene }), gesture: update.gesture,
      ...(sharesTooltips && { tooltip: update.tooltip }) } : null);
    const watch = watched;
    const acceptsSceneDelta = sharesSceneDelta && watch?.sceneVersion !== undefined;
    const now = performance.now();
    if (pendingInteraction?.expires <= now) pendingInteraction = undefined;
    if (watch && outgoing.length && !pendingInteraction) {
      pendingInteraction = { action: outgoing.shift(), id: reliableInteractions ? ++sequence : undefined,
        expires: now + interactionRetryLifetime };
    }
    const command = watch && pendingInteraction;
    let publicationDenied = false;
    const controller = new AbortController();
    const timeout = command?.id === undefined ? 3000 : Math.min(3000, Math.ceil(command.expires - now));
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(timeout)]);
    pending = controller;
    const since = live === undefined && !command ? presenceVersion : undefined;
    pendingWait = since !== undefined;
    lastRequest = now;
    try {
      const { peers, revision, livePeers: descriptors, participants: roster, liveView, publishedVersion, interactions,
        interactionSequence, interactionVersion, interactionReliable, playSessionScoped, tooltipPresence,
        presenceVersion: receivedPresenceVersion, presenceGzip: acceptsPublicationGzip, presenceSceneDelta } =
        await (await send(target, location, { signal, live,
          watch: watch && { id: watch.id, version: watch.version, sceneVersion: watch.sceneVersion, delta: acceptsSceneDelta || undefined },
          command, ack: interactionAck, since })).json();
      if (pending === controller) {
        if ((context() || null) !== scope) { refresh(); return; }
        pendingWait = false;
        presenceVersion = Number.isSafeInteger(receivedPresenceVersion) ? receivedPresenceVersion : undefined;
        presenceGzip = acceptsPublicationGzip === true;
        sharesSceneDelta = presenceSceneDelta === true;
        reliableInteractions = interactionReliable === true;
        if (command && pendingInteraction === command && (!reliableInteractions || interactionSequence === command.id)) pendingInteraction = undefined;
        if (update && (!sharesSceneDelta || !update.scene || publishedVersion === update.version)) {
          acknowledgedVersion = update.version;
          acknowledgedScene = update.scene;
          if (scene) acknowledgedSceneVersion = update.version;
          if (!update.scene && publication === update) publication = undefined;
        }
        const scoped = playSessionScoped === true;
        const scopeChanged = scoped !== scopedPlaySessions;
        const tooltipSupportChanged = sharesTooltips !== (tooltipPresence === true);
        scopedPlaySessions = scoped;
        sharesTooltips = tooltipPresence === true;
        if (publication?.scene && (publishedVersion === 0 || sharesSceneDelta && update?.scene && publishedVersion !== update.version ||
            scopeChanged && publication.scene.options.playSession ||
            tooltipSupportChanged && publication.tooltip)) {
          resetAcknowledgment();
          if (Number.isSafeInteger(publishedVersion)) liveVersion = Math.max(liveVersion, publishedVersion);
          publication = { ...publication, version: ++liveVersion };
        }
        retryAt = 0;
        paint(Array.isArray(peers) ? peers : []);
        receiveLive(descriptors, liveView, watch, roster);
        if (Array.isArray(interactions) && (interactionVersion === undefined || interactionVersion > interactionAck)) {
          for (const action of interactions) onInteraction?.(action);
          if (Number.isSafeInteger(interactionVersion)) interactionAck = interactionVersion;
        }
        if (pending === controller && Number.isSafeInteger(revision) && revision > 0) onRevision?.(revision);
      }
    } catch (error) {
      if (pending === controller) {
        publicationDenied = error?.status === 403 && Boolean(live);
        if (publicationDenied) {
          publicationBlocked = true;
          publication = acknowledgedScene ? { version: ++liveVersion, scene: null } : undefined;
        }
        resetAcknowledgment();
        const needsScene = error?.details?.error === "presence_scene_required";
        const rejectedDelta = error?.status === 400 && (delta || acceptsSceneDelta);
        if (rejectedDelta) {
          sharesSceneDelta = false;
          presenceVersion = undefined;
          if (watch) watch.sceneVersion = undefined;
        }
        const retryable = !error?.status || error.status >= 500 || [408, 429].includes(error.status);
        if (command && pendingInteraction === command &&
            (command.id === undefined || !publicationDenied && !needsScene && !rejectedDelta && !retryable)) {
          pendingInteraction = undefined;
        }
        const quickRetry = reliableInteractions && retryAt === 0 && retryable && (pendingInteraction || publication?.scene);
        retryAt = publicationDenied || needsScene || rejectedDelta ? 0 : performance.now() + (quickRetry ? 250 : 2000);
        if (!publicationDenied) paint([]);
      }
    } finally {
      if (pending === controller) {
        pending = undefined;
        pendingWait = false;
        const livePending = publication && publication.version !== acknowledgedVersion;
        const idle = !location && !pointer && !cursors.size && !watched && !outgoing.length && !livePending && !publicationDenied;
        schedule(idle && presenceVersion === undefined ? 600 : 0);
      }
    }
  }

  function refresh() {
    const nextScope = context() || null;
    const next = away || document.hidden ? null : nextScope;
    const changedScope = scope !== nextScope;
    const nextWorkspace = nextScope?.split("?", 1)[0] ?? workspace;
    const changedWorkspace = workspace !== nextWorkspace;
    if (url === next && !changedScope) { position(); return; }
    pending?.abort();
    pending = undefined;
    pendingWait = false;
    presenceVersion = undefined;
    presenceGzip = false;
    sharesSceneDelta = false;
    outgoing.length = 0;
    pendingInteraction = undefined;
    if (url && (!next || changedWorkspace)) void send(url, null, { keepalive: true, live: null, active: false }).catch(() => {});
    scope = nextScope;
    url = next;
    workspace = nextWorkspace;
    if (changedScope) {
      publication = undefined;
      publicationBlocked = false;
    } else if (!url) {
      if (publication?.scene) publication = { ...publication, version: ++liveVersion, gesture: null, tooltip: null };
    }
    resetAcknowledgment();
    pointer = null;
    lastRequest = -Infinity;
    retryAt = 0;
    clearTimeout(timer);
    paint([]);
    if (changedWorkspace || !nextScope) {
      reliableInteractions = false;
      scopedPlaySessions = false;
      sharesTooltips = false;
      watched = undefined;
      livePeers = [];
      participants = [];
      notifyLive(null);
    }
    schedule();
  }

  function stopPointer() {
    if (!pointer) return;
    pointer = null;
    schedule(0, true);
  }

  document.addEventListener("pointermove", (event) => {
    if (!url || event.pointerType === "touch" || event.isPrimary === false) return;
    pointer = { id: event.pointerId, position: [event.clientX, event.clientY], target: event.target };
    schedule(0, true);
  }, { capture: true, passive: true });
  const leave = (event) => { if (pointer?.id === event.pointerId) stopPointer(); };
  app.addEventListener("pointerleave", leave);
  document.addEventListener("pointercancel", leave, true);
  document.addEventListener("scroll", () => position(), { capture: true, passive: true });
  window.addEventListener("resize", () => position(), { passive: true });
  if (typeof ResizeObserver === "function") {
    const observer = new ResizeObserver(() => position());
    for (const region of regions.values()) if (region) observer.observe(region);
  }
  document.addEventListener("visibilitychange", refresh);
  window.addEventListener("blur", stopPointer);
  window.addEventListener("pagehide", () => { away = true; refresh(); });
  window.addEventListener("pageshow", () => { away = false; refresh(); });
  return { refresh, position, publishLive, publishGesture, watchLive, interact };
}

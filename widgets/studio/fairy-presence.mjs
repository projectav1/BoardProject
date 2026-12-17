import { browserUUID } from "./fairy-uuid.mjs";
import { panelCursorAt, panelCursorControl, panelPopupCursorAt, panelPopupCursorControl, validPanelCursorKey } from "./fairy-live-panels.mjs";
import { toolbarCursorArea, toolbarCursorSelector, validPanelPopupCursorKey } from "./fairy-cursor-controls.mjs";
import { diffLiveScene, isLatestSharedSample, patchLiveScene } from "./fairy-live-scene.mjs";

const interval = 120;
const liveInterval = 50;
const scrollInterval = 16;
const outgoingLimit = 20;
const interactionBatchBytes = 6 * 1024;
const dragSampleLimit = 32;
const interactionRetryLifetime = 4000;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const within = ([x, y], { left, top, width, height }) => x >= left && x < left + width && y >= top && y < top + height;
const finitePair = (value) => Array.isArray(value) && value.length === 2 && value.every(Number.isFinite);
const unitPair = (value) => finitePair(value) && value.every((axis) => axis >= 0 && axis <= 1);
const mirroredAreas = new Set(["library", "hierarchy", "inspector", "states", "tabs"]);

const isDragMove = (action) => action?.kind === "play-scroll-drag" && action.value.phase === "move";
const isPlayScroll = (action) => action.kind === "play-scroll" || action.kind === "play-scroll-drag";

export function enqueueCanvasInteraction(queue, action) {
  const tail = queue.at(-1);
  const sameTarget = tail?.path === action.path && tail?.revision === action.revision && tail?.key === action.key &&
    tail?.playSession === action.playSession;
  const latest = isLatestSharedSample(action);
  if (sameTarget && latest && tail?.kind === action.kind && isLatestSharedSample(tail)) {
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
    let disposable = queue.findIndex(isLatestSharedSample);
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

export function installCanvasPresence({ viewport, scene, context, request, followedCanvas, onRevision, onLive, onInteraction, onNoteChanges }) {
  const session = browserUUID();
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
  let scope = null, workspace = null, url, pointer, timer, pending, pendingKind, away;
  let sequence = 0, lastRequest = -Infinity, lastUpdateRequest = -Infinity, retryAt = 0;
  let lastRequestCanYield = false, readNetworkRetry = false;
  let presenceVersion, confirmedLocation;
  let presenceGzip = false, gzipUnavailable = false;
  let liveVersion = 0, publication, liveSample, watched;
  let publicationBlocked = false;
  let acknowledgedVersion = 0, acknowledgedSceneVersion = 0, acknowledgedScene;
  let sharesSceneDelta = false, sharesFollowedCursors = false, sharesFollowedPanelCursors = false, sharesPopupCursors = false, sharesPopupScroll = false;
  let sharesRootAttrs = false, sharesObservationDelta = false, sharesTemplateAttrs = false;
  let sharesMoviePlayback = false;
  let sharesSkeletonPlayback = false;
  let serverClock;
  let livePeers = [], participants = [];
  let noteVersions = new Map();
  let batchesInteractions = false;
  let sharesDoubleClick = false;
  let pendingInteraction, interactionAck = 0, reliableInteractions = false, scopedPlaySessions = false, sharesTooltips = false;
  let presenceStream, presenceStreamRetryAt = 0;
  let cursorFrame;
  const outgoing = [];

  function position() {
    if (!url || !cursors.size) {
      layer.remove();
      return;
    }
    // Cursor packets and the followed layout can change before the same paint.
    cursorFrame ??= window.requestAnimationFrame(() => {
      cursorFrame = undefined;
      if (url && cursors.size) paintPositions();
    });
  }

  function paintPositions() {
    if (!layer.isConnected) document.body.append(layer);
    const view = appFrame();
    const followed = followedCanvas?.();
    let clip;
    const frames = new Map();
    const rectangles = new Map();
    const controls = new Map();
    function boundsOf(element) {
      if (!element) return null;
      if (!rectangles.has(element)) rectangles.set(element, frameOf(element));
      return rectangles.get(element);
    }
    function cursorControl(area, key, popup) {
      const cacheKey = area + "/" + key;
      if (!controls.has(cacheKey)) {
        const panel = regionElement(area);
        controls.set(cacheKey, popup ? panelPopupCursorControl(panel, key) :
          toolbarCursorArea(key) === area ? { control: document.getElementById(key.slice(8)), viewport: regions.get(area) } :
          panelCursorControl(panel, key));
      }
      return controls.get(cacheKey);
    }
    const project = (point, frame) => [frame.left + frame.width * point[0], frame.top + frame.height * point[1]];
    const positions = [];
    for (const cursor of cursors.values()) {
      const { area, point, screen, target, liveId, canvasId, watchedCanvas, followedOnly } = cursor;
      const matchesFollowed = (canvasId ?? liveId) === followed?.id &&
        (!watchedCanvas || watchedCanvas[0] === followed?.path && watchedCanvas[1] === followed?.revision);
      const side = area === "library" || area === "hierarchy" ? "fairyLayoutLibrary" : area === "inspector" ? "fairyLayoutInspector" : undefined;
      const visibleHere = (!followedOnly || matchesFollowed) && (!side || regions.get("workspace")?.dataset[side] !== "closed");
      if (!visibleHere || area === "canvas" && followed && !matchesFollowed) {
        positions.push({ cursor, coordinate: null });
        continue;
      }
      if (!frames.has(area)) frames.set(area, area === "canvas" && followed ? artFrame(followed.svg) : regionFrame(area));
      const frame = frames.get(area);
      const popup = target && validPanelPopupCursorKey(target.key);
      let coordinate = !popup && frame && project(point, frame);
      let clippedAnchor = false;
      if (target) {
        const match = cursorControl(area, target.key, popup);
        const bounds = boundsOf(match?.control);
        const region = boundsOf(match?.viewport);
        const tip = bounds && project(target.point, bounds);
        if (tip && region && within(tip, region) && (popup || !frame || within(tip, frame))) coordinate = tip;
        else if (match && !popup && mirroredAreas.has(area) && toolbarCursorArea(target.key) !== area) {
          coordinate = null;
          clippedAnchor = true;
        }
      }
      if (!popup && !clippedAnchor && area !== "canvas" && (!coordinate || !within(coordinate, view)) && screen) {
        coordinate = project(screen, view).map((axis, index) => Math.min(axis, (index === 0 ? view.width : view.height) - 1));
      }
      if (area === "canvas") clip ??= followed ? followed.viewport.getBoundingClientRect() : canvasFrame();
      const visible = coordinate && within(coordinate, view) && (area !== "canvas" || within(coordinate, clip));
      positions.push({ cursor, coordinate: visible ? coordinate : null });
    }
    for (const { cursor: { marker }, coordinate } of positions) {
      if (marker.hidden !== !coordinate) marker.hidden = !coordinate;
    }
    // Measure names after visibility changes and before writing any cursor positions.
    for (const { cursor, coordinate } of positions) {
      if (!coordinate || cursor.labelSize) continue;
      const { label } = cursor;
      cursor.labelSize = [Math.min(200, label.scrollWidth), label.offsetHeight];
    }
    for (const { cursor, coordinate } of positions) {
      const { marker, label, moved } = cursor;
      cursor.moved = false;
      if (!coordinate) continue;
      const [width, height] = cursor.labelSize;
      const [x, y] = coordinate;
      marker.toggleAttribute("data-moving", Boolean(moved));
      marker.style.transform = `translate(${x}px, ${y}px)`;
      const leftRoom = x - 18;
      const rightRoom = view.width - x - 17;
      const left = rightRoom < width && leftRoom > rightRoom;
      marker.toggleAttribute("data-left", left);
      label.style.maxWidth = clamp(left ? leftRoom : rightRoom, 0, 200) + "px";
      marker.toggleAttribute("data-up", y + height + 16 > view.height);
    }
  }

  function paint(peers) {
    const seen = new Set();
    for (const { id, liveId, canvasId, watchedCanvas, name, color, area = "canvas", point, screen, target, followedOnly } of peers) {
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
      if (cursor.label.textContent !== name) {
        cursor.label.textContent = name;
        cursor.labelSize = undefined;
      }
      if (cursor.color !== color) {
        cursor.marker.style.setProperty("--peer-color", color);
        cursor.color = color;
      }
      const fallback = unitPair(screen) ? screen : undefined;
      const known = toolbarCursorArea(target?.key) === area || mirroredAreas.has(area) &&
        (validPanelCursorKey(target?.key) || validPanelPopupCursorKey(target?.key));
      const control = known && unitPair(target.point) ? target : undefined;
      cursor.moved ||= Boolean(cursor.point && (cursor.area !== area || cursor.point.some((axis, index) => axis !== point[index]) ||
        fallback?.some((axis, index) => axis !== cursor.screen?.[index]) || control?.key !== cursor.target?.key ||
        control?.point.some((axis, index) => axis !== cursor.target?.point[index])));
      cursor.area = area;
      cursor.liveId = liveId;
      cursor.canvasId = canvasId;
      cursor.watchedCanvas = watchedCanvas;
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
    position();
  }

  async function send(target, location, { keepalive = false, signal, live, watch, command, ack, since, active, onSend } = {}) {
    const body = JSON.stringify({ session, sequence: ++sequence, ...(location ?? { point: null }), active, live, watch,
      interaction: command?.action, interactionBatch: command?.actions, interactionSequence: command?.id, interactionAck: ack, since });
    const post = (body, headers) => {
      onSend?.(performance.now());
      return request(target, { method: "POST", body, keepalive, signal, headers });
    };
    if ((live?.scene || live?.delta) && presenceGzip && !gzipUnavailable && body.length >= 4096 && typeof CompressionStream === "function") {
      const compressed = await new Response(new Blob([body]).stream().pipeThrough(new CompressionStream("gzip"))).blob().catch(() => null);
      if (compressed && compressed.size < body.length) {
        try {
          return await post(compressed, { "Content-Type": "application/json", "Content-Encoding": "gzip" });
        } catch (error) {
          if (error?.status !== 415) throw error;
          gzipUnavailable = true;
        }
      }
    }
    return post(body);
  }

  function calibrateClock(timestamps, sent) {
    if (!Array.isArray(timestamps) || timestamps.length !== 3 || !timestamps.every(Number.isFinite) ||
        !Number.isFinite(performance.timeOrigin) || !Number.isFinite(sent)) return;
    const [origin, entered, leaving] = timestamps;
    const received = performance.now();
    // The server's processing time includes the long poll wait.
    const roundTrip = received - sent - (leaving - entered);
    if (entered < 0 || leaving < entered || roundTrip < -2) return;
    if (serverClock?.origin === origin && serverClock.roundTrip < roundTrip && received - serverClock.received < 30_000) return;
    const offset = entered - sent + (leaving - entered - (received - sent)) / 2 - performance.timeOrigin;
    serverClock = { origin, offset, roundTrip: Math.max(0, roundTrip), received };
  }

  function movieAge(at, clock) {
    if (!finitePair(clock)) return undefined;
    if (clock[0] !== serverClock?.origin) return 0;
    return performance.timeOrigin - at + performance.now() + (serverClock.offset - clock[1]);
  }

  function coordinates() {
    if (!pointer) return null;
    const view = appFrame();
    if (!within(pointer.position, view)) return null;
    const [x, y] = pointer.position;
    // Pointer capture can retarget moves to the canvas while the pointer is over a panel.
    const target = document.elementFromPoint(x, y) ?? pointer.target;
    const followed = followedCanvas?.();
    const normalize = ({ left, top, width, height }) => [(x - left) / width, (y - top) / height]
      .map((axis) => Number(clamp(axis, 0, 1).toFixed(5)));
    const popup = target && panelPopupCursorAt(target);
    if (popup) {
      if (!sharesPopupCursors || popup.mirrored && (!followed || watched?.id !== followed.id)) return null;
      const bounds = frameOf(popup.control);
      const clip = frameOf(popup.viewport);
      if (!bounds || !clip || !within(pointer.position, bounds) || !within(pointer.position, clip)) return null;
      const point = normalize(bounds);
      return { area: popup.area, point, target: { key: popup.key, point },
        ...(popup.mirrored && { watchedCanvas: [followed.path, followed.revision] }) };
    }
    const canvasPoint = (frame) => {
      const point = [(x - frame.left) / frame.width, (y - frame.top) / frame.height];
      return point.every((axis) => Math.abs(axis) <= 1000) ? point.map((axis) => Number(axis.toFixed(5))) : null;
    };
    if (target && followed?.viewport.contains(target)) {
      const frame = sharesFollowedCursors && watched?.id === followed.id && artFrame(followed.svg);
      const point = frame && canvasPoint(frame);
      if (!point || !within(pointer.position, followed.viewport.getBoundingClientRect())) return null;
      return { area: "canvas", point, watchedCanvas: [followed.path, followed.revision] };
    }
    // The canvas and toolbars are separate. Avoid searching every mirrored pane
    // for each canvas sample, but keep measuring the current SVG after zoom/pan.
    const onCanvas = target && regions.get("canvas")?.contains(target);
    const toolbarControl = !onCanvas && target?.closest?.(toolbarCursorSelector);
    const toolbarKey = toolbarControl && "control:" + toolbarControl.id;
    const toolbarArea = toolbarCursorArea(toolbarKey);
    let area = onCanvas ? "canvas" : toolbarArea;
    if (!area && target) {
      for (const name of regions.keys()) {
        if (regionElement(name)?.contains(target)) { area = name; break; }
      }
    }
    area ??= "workspace";
    let frame = toolbarArea ? frameOf(regions.get(area)) : regionFrame(area);
    if (area === "canvas" && frame && within(pointer.position, canvasFrame())) {
      const point = canvasPoint(frame);
      if (point) return { area, point };
    }
    if (area === "canvas" || !frame) {
      area = "workspace";
      frame = regionFrame(area) ?? view;
    }
    const component = toolbarArea && new URLSearchParams(url.split("?", 2)[1]).get("path");
    const panel = mirroredAreas.has(area) && !toolbarArea && regionElement(area);
    const anchor = toolbarArea && component ? { key: toolbarKey, control: toolbarControl }
      : panel ? panelCursorAt(panel, target) : undefined;
    const bounds = frameOf(anchor?.control);
    const followedPanel = sharesFollowedPanelCursors && followed && watched?.id === followed.id && panel?.matches?.("[data-fairy-live-panel]");
    return { area, point: normalize(frame), screen: normalize(view),
      target: bounds && within(pointer.position, bounds)
        ? { key: anchor.key, point: normalize(bounds) } : undefined,
      ...(followedPanel && { watchedCanvas: [followed.path, followed.revision] }) };
  }

  function schedule(delay = 0, change) {
    if (!url) return;
    if (pending) {
      // Cursor samples must leave each other time to complete. Scene updates and Play commands take priority.
      if (!change || pendingKind === "update" || pendingKind === "cursor" && change === "pointer") return;
      lastRequestCanYield = true;
      pending.abort();
      pending = undefined;
      pendingKind = undefined;
    }
    clearTimeout(timer);
    const now = performance.now();
    // A wait or a preempted cursor never spends the next scene or interaction slot.
    const workQueued = liveSample || publication && publication.version !== acknowledgedVersion || outgoing.length || pendingInteraction?.expires > now;
    if (workQueued && readNetworkRetry) {
      retryAt = 0;
      readNetworkRetry = false;
    }
    const last = lastRequestCanYield && workQueued ? lastUpdateRequest : lastRequest;
    const scrolling = (sharesObservationDelta && (liveSample?.scroll || outgoing.some(isPlayScroll))) ||
      (sharesSceneDelta && liveSample?.panels && !liveSample.scroll);
    const spacing = presenceVersion === undefined ? interval : scrolling ? scrollInterval : liveInterval;
    timer = setTimeout(sync, Math.max(delay, last + spacing - now, retryAt - now));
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
    liveSample = undefined;
    if (updateLive(nextScene, dirty, tooltip)) schedule(0, "update");
  }

  function queueLiveSample(read) {
    if (liveSample?.read === read) return;
    if ((context() || null) !== scope) refresh();
    if (!scope || publicationBlocked) return;
    // A full motion sample includes both panel and Play scroll positions.
    liveSample = { read };
    schedule(0, "update");
  }

  function queueLiveScroll(read) {
    if (liveSample?.read || liveSample?.scroll === read) return;
    if ((context() || null) !== scope) refresh();
    const options = publication?.scene?.options;
    if (!scope || publicationBlocked || watched || options?.playing !== true || !options.observation) return;
    liveSample = { ...liveSample, scroll: read };
    schedule(0, "update");
  }

  function queueLivePanelScroll(read) {
    if (liveSample?.read || liveSample?.panels === read) return true;
    if ((context() || null) !== scope) refresh();
    if (!scope || publicationBlocked || watched || !publication?.scene?.panels) return false;
    liveSample = { ...liveSample, panels: read };
    schedule(0, "update");
    return true;
  }

  function withPlayScroll(scene, read) {
    const rows = read(scene.options.playSession);
    if (!Array.isArray(rows)) return scene;
    const previous = scene.options.observation.scroll;
    if (previous?.length === rows.length && rows.every(([key, [x, y]], index) =>
      previous[index][0] === key && previous[index][1][0] === x && previous[index][1][1] === y)) return scene;
    // Detach mutable Play offsets while retaining the rest of the committed scene.
    const scroll = rows.map(([key, [x, y]]) => [key, [x, y]]);
    return patchLiveScene(scene, { observationDelta: { scroll } });
  }

  function updateLiveScroll({ scroll, panels }) {
    const { scene } = publication;
    let next = scroll ? withPlayScroll(scene, scroll) : scene;
    // Read the latest immutable panel window only when the transport is ready.
    // Merge with any Play movement in this sample and retain the session metadata.
    const nextPanels = panels?.();
    if (nextPanels && nextPanels !== scene.panels) next = { ...next, panels: nextPanels };
    if (next !== scene) publication = { ...publication, version: ++liveVersion, scene: next };
  }

  function updateLive(nextScene, dirty = false, tooltip = null) {
    const next = nextScene ?? null;
    const previous = publication?.scene ?? null;
    const changedDirty = Boolean(next && dirty);
    if (next === previous && changedDirty === Boolean(publication?.dirty) && tooltip === (publication?.tooltip ?? null)) return;
    if (!next && !watched) stopPresenceStream();
    publication = { version: ++liveVersion, dirty: changedDirty, scene: next,
      gesture: next === previous ? publication?.gesture ?? null : null, tooltip };
    return true;
  }

  function publishGesture(nextGesture) {
    if ((context() || null) !== scope) refresh();
    if (!publication?.scene) return;
    const gesture = nextGesture ?? null;
    if (gesture === publication.gesture || JSON.stringify(gesture) === JSON.stringify(publication.gesture)) return;
    publication = { ...publication, version: ++liveVersion, gesture };
    schedule(0, "update");
  }

  function watchLive(id) {
    if ((context() || null) !== scope) refresh();
    const next = scope && typeof id === "string" && id ? id : null;
    if ((watched?.id ?? null) === next) return;
    stopPresenceStream();
    if (liveSample && !liveSample.read) liveSample = undefined;
    outgoing.length = 0;
    pendingInteraction = undefined;
    watched = next ? { id: next, version: 0 } : undefined;
    notifyLive(null);
    schedule(0, "update");
  }

  function interact(id, action) {
    if (action?.kind === "close" && !sharesPopupCursors) return false;
    if (action?.kind === "popup-scroll" && !sharesPopupScroll) return false;
    if (!sharesDoubleClick && action.kind === "play-release" && action.value?.doubleClick === true) {
      const { shiftKey, ctrlKey, metaKey } = action.value;
      action = { ...action, value: shiftKey || ctrlKey || metaKey ? { shiftKey, ctrlKey, metaKey } : "click" };
    }
    if (!url || watched?.id !== id || !enqueueCanvasInteraction(outgoing, action)) return false;
    schedule(0, "update");
    return true;
  }

  function compatibleScene(scene) {
    if (sharesPopupScroll || scene?.panels?.popupScroll === undefined) return scene;
    const { popupScroll, ...panels } = scene.panels;
    return { ...scene, panels };
  }

  function watchSnapshot(watch) {
    return watch?.needsScene ? { version: watch.version } : watch && { version: watch.version, sceneVersion: watch.sceneVersion, scene: watch.scene };
  }

  function expandWatchFrame(view, base) {
    let scene = view.scene;
    if (!scene && base?.scene && base.sceneVersion !== undefined) {
      if (view.sceneVersion === base.sceneVersion) scene = base.scene;
      else if (view.delta?.base === base.sceneVersion) scene = patchLiveScene(base.scene, view.delta.changes);
    }
    return scene && { ...view, scene };
  }

  function acceptWatchFrame(watch, frame) {
    watch.version = frame?.version ?? 0;
    watch.sceneVersion = frame?.sceneVersion;
    watch.scene = frame?.scene;
    watch.needsScene = false;
    return frame;
  }

  function receiveLive(descriptors, view, watch, roster, base, version) {
    const stale = watched && Number.isSafeInteger(version) && version < (watched.snapshotVersion ?? 0);
    const keptPeer = stale && livePeers.find(peer => peer?.id === watched.id);
    livePeers = Array.isArray(descriptors) ? descriptors : [];
    participants = Array.isArray(roster) ? roster : [];
    if (stale) {
      livePeers = livePeers.filter(peer => peer?.id !== watched.id);
      if (keptPeer) livePeers.push(keptPeer);
    }
    let accepted;
    if (!stale && watch && watched === watch) {
      if (Number.isSafeInteger(version)) watch.snapshotVersion = version;
      const available = livePeers.some(peer => peer?.id === watch.id);
      if (available && view?.id === watch.id && Number.isSafeInteger(view.version) && view.version > watch.version) {
        const frame = expandWatchFrame(view, base);
        if (frame) accepted = acceptWatchFrame(watch, frame);
        else {
          watch.needsScene = true;
          presenceVersion = undefined;
        }
      } else if (watch.version && (view === null || !available)) {
        accepted = acceptWatchFrame(watch, null);
      }
    }
    notifyLive(accepted);
  }

  function receiveStreamView(watch, base, view, version) {
    if (watched !== watch || !Number.isSafeInteger(version)) return;
    if (view !== null && (view?.id !== watch.id || !Number.isSafeInteger(view.version))) return;
    const frame = view === null ? null : expandWatchFrame(view, base);
    if (frame === undefined) throw new Error("Live scene stream lost its base");
    // The stream chain must advance even when a newer POST snapshot is already visible.
    base.scene = frame?.scene;
    base.sceneVersion = frame?.sceneVersion;
    if (version < (watch.snapshotVersion ?? 0) || frame && frame.version <= watch.version) return;
    watch.snapshotVersion = version;
    livePeers = livePeers.filter(peer => peer?.id !== watch.id);
    if (frame) {
      const { id, name, color, path, revision, version, dirty, followKey } = frame;
      livePeers.push({ id, name, color, path, revision, version, dirty, followKey });
    }
    return acceptWatchFrame(watch, frame);
  }

  function receiveNoteVersions(versions) {
    if (!Array.isArray(versions)) return;
    const next = new Map(versions.filter((entry) => Array.isArray(entry) && typeof entry[0] === "string" &&
      Number.isSafeInteger(entry[1]) && entry[1] >= 0));
    const changed = [...next].filter(([path, version]) => version !== (noteVersions.get(path) ?? 0)).map(([path]) => path);
    noteVersions = next;
    if (changed.length) onNoteChanges?.(changed);
  }

  function receiveInteractions(interactions, version) {
    if (!Array.isArray(interactions) || version !== undefined && !(version > interactionAck)) return;
    for (const action of interactions) onInteraction?.(action);
    if (Number.isSafeInteger(version)) interactionAck = version;
  }

  function stopPresenceStream() {
    presenceStream?.abort();
    presenceStream = undefined;
    presenceStreamRetryAt = 0;
  }

  async function openPresenceStream(target, watch) {
    if (presenceStream || performance.now() < presenceStreamRetryAt || typeof TextDecoderStream !== "function") return;
    const controller = new AbortController();
    presenceStream = controller;
    try {
      const separator = target.includes("?") ? "&" : "?";
      const params = new URLSearchParams({ session });
      const base = watchSnapshot(watch);
      if (watch) {
        params.set("watch", watch.id);
        params.set("version", base.version);
        if (base.sceneVersion !== undefined) params.set("sceneVersion", base.sceneVersion);
        if (sharesRootAttrs) params.set("rootAttrs", "1");
        if (sharesObservationDelta) params.set("observationDelta", "1");
        if (sharesTemplateAttrs) params.set("templateAttrs", "1");
      }
      const response = await request(target + separator + params, { signal: controller.signal });
      if (!response.headers.get("Content-Type")?.startsWith("application/x-ndjson") || !response.body) return;
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffered = "";
      while (presenceStream === controller) {
        const { done, value } = await reader.read();
        if (presenceStream !== controller || (context() || null) !== scope || done) break;
        buffered += value;
        let consumed = 0, newest, newline;
        try {
          while ((newline = buffered.indexOf("\n", consumed)) !== -1 && presenceStream === controller) {
            const line = buffered.slice(consumed, newline);
            consumed = newline + 1;
            if (!line) continue;
            const { interactions, interactionVersion, liveView, presenceVersion } = JSON.parse(line);
            if (watch) {
              const accepted = receiveStreamView(watch, base, liveView, presenceVersion);
              if (accepted === null) {
                newest = undefined;
                notifyLive(null);
              } else if (accepted !== undefined) newest = accepted;
            } else if (Number.isSafeInteger(interactionVersion)) {
              receiveInteractions(interactions, interactionVersion);
              schedule();
            }
          }
        } finally {
          // The delta chain includes every frame. Paint only the latest state available in this chunk.
          if (newest && presenceStream === controller && watched === watch) notifyLive(newest);
        }
        buffered = buffered.slice(consumed);
      }
    } catch {
      // POST continues to recover live state and unacknowledged commands after an interrupted stream.
    } finally {
      controller.abort();
      if (presenceStream === controller) {
        presenceStream = undefined;
        presenceStreamRetryAt = performance.now() + 2000;
      }
    }
  }

  async function sync() {
    if (!url || pending) return;
    if ((context() || null) !== scope) { refresh(); return; }
    if (liveSample) {
      const sample = liveSample;
      liveSample = undefined;
      try {
        if (!sample.read) updateLiveScroll(sample);
        else {
          const snapshot = sample.read();
          if (snapshot) updateLive(...snapshot);
        }
      } catch (error) {
        globalThis.reportError?.(error);
      }
    }
    const target = url;
    const location = coordinates();
    const locationKey = JSON.stringify(location);
    const update = publication?.version !== acknowledgedVersion ? publication : undefined;
    let scene = update?.scene !== acknowledgedScene ? compatibleScene(update?.scene) : undefined;
    if (scene?.options.playSession && !scopedPlaySessions) {
      scene = { ...scene, options: { ...scene.options, playSession: undefined } };
    }
    const observed = update?.scene?.options.observation;
    if (scene && (observed?.movies && !sharesMoviePlayback || observed?.skeletons && !sharesSkeletonPlayback)) {
      const observation = { ...observed };
      if (!sharesMoviePlayback) delete observation.movies;
      if (!sharesSkeletonPlayback) delete observation.skeletons;
      scene = { ...scene, options: { ...scene.options, observation } };
    }
    const changes = scene && sharesSceneDelta && acknowledgedScene &&
      diffLiveScene(compatibleScene(acknowledgedScene), scene, sharesRootAttrs, sharesObservationDelta, sharesTemplateAttrs);
    const delta = changes && Object.keys(changes).length ? { base: acknowledgedSceneVersion, changes } : undefined;
    // A fresh full snapshot can match the last scroll patch. Keep its scene base for metadata-only updates.
    if (changes && !delta) scene = undefined;
    const live = update && (update.scene ? { version: update.version, dirty: update.dirty,
      ...(delta ? { delta } : { scene }), gesture: update.gesture,
      ...(serverClock && (sharesMoviePlayback && observed?.movies?.length || sharesSkeletonPlayback && observed?.skeletons?.length) &&
        { movieClock: [serverClock.origin, serverClock.offset] }),
      ...(sharesTooltips && { tooltip: update.tooltip }) } : null);
    const watch = watched;
    const watchBase = watchSnapshot(watch);
    const acceptsSceneDelta = sharesSceneDelta && watchBase?.sceneVersion !== undefined;
    const now = performance.now();
    if (pendingInteraction?.expires <= now) pendingInteraction = undefined;
    if (watch && outgoing.length && !pendingInteraction) {
      const actions = [outgoing.shift()];
      if (reliableInteractions && batchesInteractions) {
        const encoder = new TextEncoder();
        let bytes = encoder.encode(JSON.stringify(actions)).length;
        while (outgoing.length && actions.length < outgoingLimit) {
          const nextBytes = encoder.encode(JSON.stringify(outgoing[0])).length + 1;
          if (bytes + nextBytes > interactionBatchBytes) break;
          bytes += nextBytes;
          actions.push(outgoing.shift());
        }
      }
      pendingInteraction = { ...(actions.length > 1 ? { actions } : { action: actions[0] }),
        id: reliableInteractions ? ++sequence : undefined, expires: now + interactionRetryLifetime };
    }
    const command = watch && pendingInteraction;
    let publicationDenied = false;
    const controller = new AbortController();
    const timeout = command?.id === undefined ? 3000 : Math.min(3000, Math.ceil(command.expires - now));
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(timeout)]);
    pending = controller;
    const cursorOnly = live === undefined && !command;
    const since = cursorOnly && locationKey === confirmedLocation ? presenceVersion : undefined;
    pendingKind = since !== undefined ? "wait" : cursorOnly ? "cursor" : "update";
    lastRequest = now;
    lastRequestCanYield = since !== undefined;
    if (live !== undefined || command) lastUpdateRequest = now;
    try {
      let sent;
      const { peers, revision, livePeers: descriptors, participants: roster, liveView, publishedVersion, interactions, noteVersions: notes,
        interactionSequence, interactionVersion, interactionReliable, interactionBatch, interactionStream: streamsInteractions, playSessionScoped, playDoubleClick, tooltipPresence,
        presenceVersion: receivedPresenceVersion, presenceGzip: acceptsPublicationGzip, presenceSceneDelta, presenceSceneStream,
        presenceRootAttrs, presenceObservationDelta, presenceTemplateAttrs, presenceFollowedCursors, presenceFollowedPanelCursors, presencePopupCursors,
        moviePlaybackPresence, skeletonPlaybackPresence, presencePopupScroll, presenceClock } =
        await (await send(target, location, { signal, live,
          watch: watch && { id: watch.id, version: watchBase.version, sceneVersion: watchBase.sceneVersion,
            delta: acceptsSceneDelta || undefined, rootAttrs: acceptsSceneDelta && sharesRootAttrs || undefined,
            observationDelta: acceptsSceneDelta && sharesObservationDelta || undefined,
            templateAttrs: acceptsSceneDelta && sharesTemplateAttrs || undefined },
          command, ack: interactionAck, since, onSend: (at) => { sent = at; } })).json();
      if (pending === controller) {
        if ((context() || null) !== scope) { refresh(); return; }
        pendingKind = "update";
        confirmedLocation = locationKey;
        if (watched && receivedPresenceVersion < presenceVersion) {
          watched.snapshotVersion = undefined;
          stopPresenceStream();
        }
        presenceVersion = Number.isSafeInteger(receivedPresenceVersion) ? receivedPresenceVersion : undefined;
        presenceGzip = acceptsPublicationGzip === true;
        sharesFollowedCursors = presenceFollowedCursors === true;
        sharesFollowedPanelCursors = presenceFollowedPanelCursors === true;
        sharesPopupCursors = presencePopupCursors === true;
        const popupScrollSupportChanged = sharesPopupScroll !== (presencePopupScroll === true);
        sharesPopupScroll = presencePopupScroll === true;
        sharesSceneDelta = presenceSceneDelta === true;
        sharesRootAttrs = sharesSceneDelta && presenceRootAttrs === true;
        sharesObservationDelta = sharesSceneDelta && presenceObservationDelta === true;
        sharesTemplateAttrs = sharesSceneDelta && presenceTemplateAttrs === true;
        reliableInteractions = interactionReliable === true;
        batchesInteractions = interactionBatch === true;
        sharesDoubleClick = playDoubleClick === true;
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
        const movieSupportChanged = sharesMoviePlayback !== (moviePlaybackPresence === true);
        const skeletonSupportChanged = sharesSkeletonPlayback !== (skeletonPlaybackPresence === true);
        const oldClock = serverClock?.origin;
        calibrateClock(presenceClock, sent);
        const movieClockChanged = oldClock !== serverClock?.origin;
        scopedPlaySessions = scoped;
        sharesTooltips = tooltipPresence === true;
        sharesMoviePlayback = moviePlaybackPresence === true;
        sharesSkeletonPlayback = skeletonPlaybackPresence === true;
        const pendingObservation = publication?.scene?.options.observation;
        if (publication?.scene && (publishedVersion === 0 || sharesSceneDelta && update?.scene && publishedVersion !== update.version ||
            scopeChanged && publication.scene.options.playSession ||
            tooltipSupportChanged && publication.tooltip ||
            popupScrollSupportChanged && publication.scene.panels?.popupScroll ||
            (movieSupportChanged || movieClockChanged && sharesMoviePlayback) && pendingObservation?.movies ||
            (skeletonSupportChanged || movieClockChanged && sharesSkeletonPlayback) && pendingObservation?.skeletons)) {
          resetAcknowledgment();
          if (Number.isSafeInteger(publishedVersion)) liveVersion = Math.max(liveVersion, publishedVersion);
          publication = { ...publication, version: ++liveVersion };
        }
        retryAt = 0;
        readNetworkRetry = false;
        paint(Array.isArray(peers) ? peers : []);
        receiveLive(descriptors, liveView, watch, roster, watchBase, presenceVersion);
        receiveNoteVersions(notes);
        receiveInteractions(interactions, interactionVersion);
        if (pending === controller && watched === watch &&
            (watch ? presenceSceneStream === true : publishedVersion && publication?.scene && streamsInteractions === true)) {
          void openPresenceStream(target, watch);
        }
        if (pending === controller && Number.isSafeInteger(revision) && revision > 0) onRevision?.(revision);
      }
    } catch (error) {
      if (pending === controller) {
        publicationDenied = error?.status === 403 && Boolean(live);
        if (publicationDenied) {
          publicationBlocked = true;
          liveSample = undefined;
          publication = acknowledgedScene ? { version: ++liveVersion, scene: null } : undefined;
        }
        const needsScene = error?.details?.error === "presence_scene_required";
        const rejectedDelta = error?.status === 400 && (delta || acceptsSceneDelta);
        if (update || needsScene || rejectedDelta) resetAcknowledgment();
        if (rejectedDelta) {
          sharesSceneDelta = false;
          sharesRootAttrs = false;
          sharesObservationDelta = false;
          sharesTemplateAttrs = false;
          presenceVersion = undefined;
          if (watch) watch.needsScene = true;
        }
        const retryable = !error?.status || error.status >= 500 || [408, 429].includes(error.status);
        if (command && pendingInteraction === command &&
            (command.id === undefined || !publicationDenied && !needsScene && !rejectedDelta && !retryable)) {
          pendingInteraction = undefined;
        }
        const quickRetry = reliableInteractions && retryAt === 0 && retryable && (pendingInteraction || publication?.scene);
        retryAt = publicationDenied || needsScene || rejectedDelta ? 0 : performance.now() + (quickRetry ? 250 : 2000);
        readNetworkRetry = cursorOnly && !error?.status;
        if (readNetworkRetry) lastRequestCanYield = true;
        if (!publicationDenied) paint([]);
      }
    } finally {
      if (pending === controller) {
        pending = undefined;
        pendingKind = undefined;
        const livePending = liveSample || publication && publication.version !== acknowledgedVersion;
        const idle = !location && !pointer && !cursors.size && !watched && !outgoing.length && !livePending && !publicationDenied;
        schedule(idle && presenceVersion === undefined ? 600 : 0);
      }
    }
  }

  function refresh({ roleChanged = false } = {}) {
    const nextScope = context() || null;
    const changedScope = roleChanged || scope !== nextScope;
    const nextWorkspace = nextScope?.split("?", 1)[0] ?? workspace;
    const changedWorkspace = workspace !== nextWorkspace;
    // A background presenter can still have active followers in this workspace.
    const next = away || document.hidden && (changedWorkspace || roleChanged || !publication?.scene) ? null : nextScope;
    if (url === next && !changedScope) { position(); return; }
    stopPresenceStream();
    pending?.abort();
    pending = undefined;
    pendingKind = undefined;
    presenceVersion = undefined;
    confirmedLocation = undefined;
    presenceGzip = false;
    sharesFollowedCursors = false;
    sharesFollowedPanelCursors = false;
    sharesPopupCursors = false;
    sharesPopupScroll = false;
    sharesSceneDelta = false;
    sharesRootAttrs = false;
    sharesObservationDelta = false;
    sharesTemplateAttrs = false;
    sharesDoubleClick = false;
    sharesMoviePlayback = false;
    sharesSkeletonPlayback = false;
    serverClock = undefined;
    outgoing.length = 0;
    pendingInteraction = undefined;
    if (url && (!next || changedWorkspace)) void send(url, null, { keepalive: true, live: null, active: false }).catch(() => {});
    scope = nextScope;
    url = next;
    workspace = nextWorkspace;
    if (changedScope) {
      publication = undefined;
      liveSample = undefined;
      publicationBlocked = false;
    } else if (!url) {
      if (publication?.scene) publication = { ...publication, version: ++liveVersion, gesture: null, tooltip: null };
    }
    resetAcknowledgment();
    pointer = null;
    lastRequest = lastUpdateRequest = -Infinity;
    lastRequestCanYield = readNetworkRetry = false;
    retryAt = 0;
    clearTimeout(timer);
    paint([]);
    if (changedWorkspace || !nextScope) {
      reliableInteractions = false;
      batchesInteractions = false;
      scopedPlaySessions = false;
      sharesTooltips = false;
      watched = undefined;
      livePeers = [];
      participants = [];
      noteVersions.clear();
      notifyLive(null);
    } else if (watched) watched.snapshotVersion = undefined;
    schedule();
  }

  function stopPointer() {
    if (!pointer) return;
    pointer = null;
    schedule(0, "pointer");
  }

  document.addEventListener("pointermove", (event) => {
    if (!url || document.hidden || event.pointerType === "touch" || event.isPrimary === false) return;
    pointer = { id: event.pointerId, position: [event.clientX, event.clientY], target: event.target };
    schedule(0, "pointer");
  }, { capture: true, passive: true });
  const leave = (event) => { if (pointer?.id === event.pointerId) stopPointer(); };
  app.addEventListener("pointerleave", leave);
  document.addEventListener("pointercancel", leave, true);
  document.addEventListener("scroll", () => position(), { capture: true, passive: true });
  function refreshLabelSizes() {
    for (const cursor of cursors.values()) cursor.labelSize = undefined;
    position();
  }
  window.addEventListener("resize", refreshLabelSizes, { passive: true });
  document.fonts?.addEventListener("loadingdone", refreshLabelSizes);
  if (typeof ResizeObserver === "function") {
    const observer = new ResizeObserver(() => position());
    for (const region of regions.values()) if (region) observer.observe(region);
  }
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stopPointer();
    refresh();
  });
  window.addEventListener("blur", stopPointer);
  window.addEventListener("pagehide", () => { away = true; refresh(); });
  window.addEventListener("pageshow", () => { away = false; refresh(); });
  return { refresh, position, publishLive, queueLiveSample, queueLiveScroll, queueLivePanelScroll, publishGesture, watchLive, interact, movieAge };
}

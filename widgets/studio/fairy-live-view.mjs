import { t } from "./fairy-i18n.mjs";
import { validSharedInputEdit, validSharedInputRestore, validSharedInputText } from "./fairy-input.mjs";
import { applyObservedPreviewButtons, applyObservedPreviewPositions, applyObservedPreviewScroll, cancelPreviewRender, preservePreviewInputFocus, previewPopupDismissKey, previewSliderControl, previewSoundTarget, refreshPreviewClips, refreshPreviewSafeArea, setPreviewInputValue, trackPlayClick, treeClickCount } from "./fairy-preview.mjs";
import { encodeScrollWheel } from "./fairy-scroll.mjs";
import { editCanvasHit } from "./fairy-hit-test.mjs";
import { installCanvasNotes } from "./fairy-notes.mjs";
import { dismissPreviewTooltip, showPresentedTooltip } from "./fairy-tooltips.mjs";
import { sizeCanvasArtwork } from "./fairy-viewport.mjs";
import { sameLiveXml } from "./fairy-live-scene.mjs";

const sameComponent = (left, right) => left && right && left.path === right.path && left.revision === right.revision;
const sameArtworkSource = (left, right) => left && sameLiveXml(left.root, right.root) &&
  sameArtworkDrafts(left.templateDrafts, right.templateDrafts);
function sameArtworkDrafts(before, after) {
  return before === after || Boolean(before && after && before.length === after.length && after.every((entry, index) => {
    const previous = before[index];
    return entry === previous || entry[0] === previous[0] && entry[1] === previous[1] && sameLiveXml(entry[2], previous[2]);
  }));
}
const canvasSignature = (selection, layout, frame, scroll) => JSON.stringify(selection) + "\n" + layout + "\n" + frame + "\n" + scroll;
const finishedFrames = (observation) => (observation?.frames ?? []).every(([, frames]) => frames.every(({ active }) => active === false));
const componentName = (path) => path.split("/").at(-1).replace(/\.xml$/i, "");
const validPeer = (peer) => typeof peer?.id === "string" && peer.id && typeof peer.name === "string" &&
  typeof peer.path === "string" && peer.path && Number.isSafeInteger(peer.revision) && peer.revision > 0 &&
  Number.isSafeInteger(peer.version) && peer.version > 0;
const validColor = (color) => /^#[0-9a-f]{6}$/i.test(color);
const validParticipant = (person) => typeof person?.id === "string" && person.id && typeof person.name === "string";
const playTarget = '[data-fairy-play-key]:is([role="button"], [role="option"], [role="treeitem"], [role="slider"])';
const inputTarget = "[data-fairy-shared-input]";
const separateOptions = ["observation", "showSafeArea", "templateDrafts"];
const separateObservation = ["buttons", "frames", "safeLayouts", "scroll"];

// Nested Controller overrides and single-select page indicators are stored as Play interactions.
function pageInteraction([key, value]) {
  if (key.includes(":controller:")) return typeof value === "string" || value?.type === "page" && typeof value.value === "string";
  return typeof value?.controllerPage === "string" && Number.isInteger(value.anchor) &&
    Array.isArray(value.rows) && value.rows.length === 1 && value.rows[0] === value.anchor && Object.keys(value).length === 3;
}

function sameLayoutFields(before, after, separate) {
  if (before === after) return true;
  if (!before || !after) return false;
  const beforeKeys = Object.keys(before).filter(key => !separate.includes(key));
  const afterKeys = Object.keys(after).filter(key => !separate.includes(key));
  return beforeKeys.length === afterKeys.length && beforeKeys.every((key, index) =>
    key === afterKeys[index] && before[key] === after[key]);
}

export function installFairyLiveView({ viewport, roster, context, watch, panels, sendInteraction, render, equivalentDevice, move, onCanvasChange, notes,
  applyPositions = applyObservedPreviewPositions, applyScroll = applyObservedPreviewScroll, applyButtons = applyObservedPreviewButtons }) {
  const document = viewport.ownerDocument;
  const window = document.defaultView;
  const stage = viewport.parentElement;
  const create = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  };
  const picker = create("select", "fairy-live-picker");
  picker.id = "fairy-live-peer";
  picker.setAttribute("aria-label", t("İzlenecek ekip üyesi", "Team member to follow"));
  picker.hidden = true;
  (stage.parentElement.querySelector(".preview-tools") ?? stage).append(picker);
  const peopleSummary = create("summary");
  const peopleList = create("div", "active-people-list");
  roster?.append(peopleSummary, peopleList);

  const overlay = create("section", "fairy-live-stage");
  overlay.hidden = true;
  overlay.setAttribute("aria-label", t("Canlı ekip tuvali", "Live team canvas"));
  const bar = create("header", "fairy-live-bar");
  const attribution = create("div", "fairy-live-attribution");
  attribution.setAttribute("aria-live", "polite");
  const dot = create("span", "fairy-live-dot");
  dot.setAttribute("aria-hidden", "true");
  const source = create("bdi", "fairy-live-source");
  const resource = create("bdi", "fairy-live-resource");
  attribution.append(dot, source, resource);
  const ownLabel = t("Kendi tuvaline dön", "Return to my canvas");
  const own = create("button", "button quiet fairy-live-own", ownLabel);
  own.type = "button";
  own.hidden = true;
  own.title = ownLabel;
  own.setAttribute("aria-label", ownLabel);
  bar.append(attribution);
  const canvasTools = stage.parentElement.querySelector(".canvas-top > .canvas-tools");
  const narrow = window.matchMedia("(max-width: 880px)");
  function positionReturn() {
    if (narrow.matches && canvasTools) {
      own.textContent = t("Tuvalime dön", "My canvas");
      canvasTools.before(own);
    } else {
      own.textContent = ownLabel;
      bar.append(own);
    }
  }
  narrow.addEventListener("change", positionReturn);
  positionReturn();
  const frame = create("div", "fairy-live-frame");
  frame.tabIndex = 0;
  const artwork = create("div", "fairy-live-artwork");
  artwork.inert = true;
  artwork.setAttribute("aria-hidden", "true");
  const notice = create("p", "canvas-message");
  notice.setAttribute("role", "status");
  frame.append(artwork);
  overlay.append(bar, frame, notice);
  stage.append(overlay);

  let peers = new Map(), participants = [];
  let workspaceId, followed, latest, pending, shown, failedVersion, pickerLabels, rosterLabels, playPress;
  let pendingBranchFollow;
  let gestureFrame, pendingGesture;
  let observedFrame, queuedObservation = false;
  let sliderGesture, scrollGesture, nextScrollId = 0;
  const pendingInputs = new Map();
  const treeClicks = {};
  let noteUrl, fitReference;
  const noteContext = () => shown?.editing && !shown.stale && !shown.playing && {
    key: workspaceId + "/" + followed.path,
    url: notes.url(followed.path, followed.revision), visible: true, readOnly: true,
  };
  const canvasNotes = notes && installCanvasNotes({
    viewport: frame, scene: frame, stage: () => shown?.mount.firstElementChild,
    context: noteContext, request: notes.request, onLayout: layoutCanvas,
  });

  function fitArtwork(mount, svg, canvas) {
    const { width, height } = svg.viewBox?.baseVal ?? {};
    const { offsetWidth, offsetHeight } = frame;
    if (!(width > 0 && height > 0 && offsetWidth > 0 && offsetHeight > 0)) return;
    // Only the first presented frame sets the zoom reference.
    const reference = fitReference ?? [width, height];
    const noteClearance = canvasNotes && canvas.editing && !canvas.playing ? 17 : 0;
    const gutter = Math.min(20, Math.max(5, noteClearance, (window.innerWidth ?? offsetWidth) * .02));
    const scale = Math.min(Math.max(1, offsetWidth - 2 * gutter) / reference[0],
      Math.max(1, offsetHeight - 2 * gutter) / reference[1]);
    const canvasWidth = width * scale, canvasHeight = height * scale;
    if (canvas.canvasWidth !== canvasWidth || canvas.canvasHeight !== canvasHeight) {
      sizeCanvasArtwork(svg, canvasWidth, canvasHeight);
      canvas.canvasWidth = canvasWidth;
      canvas.canvasHeight = canvasHeight;
    }
    const insets = canvasNotes?.insets([width, height]) ?? [0, 0, 0, 0];
    const padding = insets.map((amount) => gutter + Math.ceil(amount * scale));
    const basePadding = padding.map((amount) => amount + "px").join(" ");
    if (canvas.basePadding !== basePadding) {
      mount.style.padding = canvas.padding = basePadding;
      canvas.basePadding = basePadding;
    }
    return { reference, offsetWidth, offsetHeight, noteClearance, gutter, padding };
  }

  function layoutCanvas() {
    const mount = shown?.mount;
    if (mount && !shown.stale) {
      const svg = mount.firstElementChild;
      const fit = fitArtwork(mount, svg, shown);
      if (fit) {
        fitReference ??= fit.reference;
        const { offsetWidth, offsetHeight, noteClearance, gutter, padding: [top, right, bottom, left] } = fit;
        // Keep a fitting axis centered when the other axis gains a classic scrollbar.
        const { clientWidth, clientHeight } = frame;
        const centerRoom = noteClearance ? gutter - noteClearance : Infinity;
        const x = clientWidth < offsetWidth && mount.offsetWidth <= clientWidth ? Math.min(right, centerRoom, (offsetWidth - clientWidth) / 2) : 0;
        const y = clientHeight < offsetHeight && mount.offsetHeight <= clientHeight ? Math.min(bottom, centerRoom, (offsetHeight - clientHeight) / 2) : 0;
        const adjustedPadding = `${top + y}px ${right - x}px ${bottom - y}px ${left + x}px`;
        if (shown.padding !== adjustedPadding) mount.style.padding = shown.padding = adjustedPadding;
      }
      refreshPreviewClips(svg);
    }
    canvasNotes?.paint();
  }

  function syncNotes() {
    const url = canvasNotes && noteContext()?.url;
    if (url !== noteUrl) {
      noteUrl = url;
      void canvasNotes?.refresh();
    }
    layoutCanvas();
  }

  function position() {
    if (overlay.hidden) return;
    const { offsetLeft, offsetTop, offsetWidth, offsetHeight } = viewport;
    Object.assign(overlay.style, { left: offsetLeft + "px", top: offsetTop + "px",
      width: offsetWidth + "px", height: offsetHeight + "px" });
    layoutCanvas();
    onCanvasChange?.();
  }

  function queueGesture(canvas, value) {
    const signature = JSON.stringify(value);
    if (!pendingGesture && canvas.gesture === signature) return;
    pendingGesture = { canvas, value, signature };
    if (gestureFrame !== undefined) return;
    const paint = () => {
      gestureFrame = undefined;
      const next = pendingGesture;
      pendingGesture = undefined;
      if (!next || next.canvas !== shown || shown.gesture === next.signature) return;
      move(shown.mount, next.value);
      shown.gesture = next.signature;
      layoutCanvas();
      onCanvasChange?.("gesture");
    };
    if (window.requestAnimationFrame) gestureFrame = window.requestAnimationFrame(paint);
    else paint();
  }
  const ResizeObserver = document.defaultView?.ResizeObserver;
  if (ResizeObserver) {
    const observer = new ResizeObserver(position);
    observer.observe(stage);
    observer.observe(viewport);
    observer.observe(frame, { box: "border-box" });
  }
  frame.addEventListener("scroll", () => refreshPreviewClips(shown?.mount.firstElementChild), { passive: true });

  function message(text) {
    if (notice.textContent !== text) notice.textContent = text;
    notice.hidden = !text;
  }

  function discardPending() {
    if (!pending) return;
    const { mount } = pending;
    pending = undefined;
    cancelPreviewRender(mount);
    mount.remove();
  }

  function clearArtwork(preservePanels = false, retainFrame = false) {
    clearPendingInputs();
    discardPending();
    pendingGesture = undefined;
    clearObservedFrame();
    treeClicks.last = undefined;
    if (shown) cancelPreviewRender(shown.mount);
    latest = failedVersion = undefined;
    artwork.inert = true;
    artwork.setAttribute("aria-hidden", "true");
    if (retainFrame && shown) {
      shown.stale = true;
      showPresentedTooltip(shown.mount, null);
    } else {
      shown = undefined;
      artwork.replaceChildren();
    }
    syncNotes();
    panels?.hide({ preserveVisibility: preservePanels });
  }

  function label(peer) {
    if (source.textContent !== peer.name) source.textContent = peer.name;
    const text = [componentName(peer.path), `R${peer.revision}`, !shown?.stale && shown?.mode].filter(Boolean).join(" · ");
    if (resource.textContent !== text) resource.textContent = text;
    resource.title = peer.path;
    dot.style.backgroundColor = validColor(peer.color) ? peer.color : "";
  }

  function follow(peer) {
    const last = followed;
    if (!peer && !last) return;
    if (peer && last?.id === peer.id && sameComponent(peer, last)) {
      followed = peer;
      label(peer);
      return;
    }
    finishSliderGesture();
    finishScrollGesture();
    finishPlayPress();
    const focusWasOnCanvas = viewport.contains(document.activeElement);
    const focusWasOnOverlay = overlay.contains(document.activeElement) || document.activeElement === own;
    if (peer) pendingBranchFollow = undefined;
    followed = peer || undefined;
    fitReference = undefined;
    const samePresenter = Boolean(peer && last?.id === peer.id);
    clearArtwork(samePresenter, samePresenter);
    if (!shown) frame.scrollLeft = frame.scrollTop = 0;
    overlay.hidden = !peer;
    own.hidden = !peer;
    if (peer) {
      label(peer);
      message(shown ? t("Yeni görünüm yükleniyor. Önceki görünüm gösteriliyor.", "Loading the new view. Showing the previous view.")
        : t("Canlı görünüm yükleniyor…", "Loading live view…"));
      position();
      if (focusWasOnCanvas) own.focus({ preventScroll: true });
    } else if (focusWasOnOverlay) {
      (peers.size ? picker : viewport).focus({ preventScroll: true });
    }
    onCanvasChange?.();
    if (peer?.id !== last?.id) watch(peer?.id ?? null);
  }

  function showOwn() {
    pendingBranchFollow = undefined;
    follow(null);
    refresh();
  }

  function followTarget() {
    if (!followed || !workspaceId) return;
    const { id, name, color, path, revision, version, dirty, followKey } = followed;
    return { workspaceId, peer: { id, name, color, path, revision, version, dirty, ...(followKey && { followKey }) } };
  }

  function moveFollowToBranch(nextWorkspace) {
    const key = followed?.followKey ?? pendingBranchFollow?.key;
    pendingBranchFollow = nextWorkspace && key ? { workspaceId: nextWorkspace, key } : undefined;
  }

  function restoreFollow(target) {
    if (!target || context()?.workspaceId !== target.workspaceId) return;
    refresh();
    if (followed) return;
    follow(peers.get(target.peer.id) ?? target.peer);
    refresh();
  }

  function interact(action) {
    const peer = followed;
    if (!peers.has(peer?.id) || !latest?.view.scene) return false;
    const play = action.kind.startsWith("play");
    if (shown?.stale && (play || action.kind === "select-node")) return false;
    const playSession = shown?.playSession;
    if (play && (!shown?.playing || !latest.view.scene.options.playing || playSession !== latest.view.scene.options.playSession)) return false;
    return sendInteraction?.(peer.id, { ...action, ...(play && playSession && { playSession }),
      path: peer.path, revision: peer.revision }) ?? false;
  }

  function sharedInputAt(target) {
    const input = target?.closest?.(inputTarget);
    if (input && shown?.playing && !shown.stale && shown.mount.contains(input)) return input;
  }

  function dismissPopupAt(target) {
    const popup = shown?.playing && shown.mount.querySelector("[data-fairy-combo-popup]");
    if (!popup || target && popup.contains(target)) return false;
    return interact({ kind: "play", key: previewPopupDismissKey });
  }

  function inputComposing() {
    const options = latest?.view.scene.options;
    return options?.playing && options.playSession === shown?.playSession &&
      sharedInputAt(document.activeElement)?.hasAttribute("data-fairy-composing");
  }

  function clearPendingInput(key) {
    window.clearTimeout(pendingInputs.get(key)?.timeout);
    pendingInputs.delete(key);
  }

  function clearPendingInputs() {
    for (const key of pendingInputs.keys()) clearPendingInput(key);
  }

  function shareInput(mount, key, value, edit) {
    if (shown?.mount !== mount || !latest?.view.scene.options.playing || !validSharedInputText(value) ||
        edit && !validSharedInputEdit(edit) && !validSharedInputRestore(edit) ||
        !interact({ kind: "play-input", key, value: edit ?? value })) return false;
    clearPendingInput(key);
    const input = { value, afterVersion: latest.view.version, restore: edit?.restore === true };
    input.timeout = window.setTimeout(() => {
      if (pendingInputs.get(key) !== input) return;
      pendingInputs.delete(key);
      if (shown) shown.signature = undefined;
      drawLatest();
    }, 3000);
    pendingInputs.set(key, input);
    return true;
  }

  function canvasAction(target) {
    if (shown?.stale) return null;
    if (shown?.playing) {
      const item = target?.closest?.(playTarget);
      const sound = target?.closest?.(previewSoundTarget);
      if (sound && (!item || item.contains(sound) && item.getAttribute("role") !== "slider")) {
        return { kind: "play", key: sound.dataset.fairyPlaySound, sound: true };
      }
      if (item && item.getAttribute("aria-disabled") !== "true") {
        const key = item.dataset.fairyPlayKey;
        return item.getAttribute("role") === "slider" ? { kind: "play-slider", key, node: item } : { kind: "play", key };
      }
    } else if (shown?.editing) {
      const item = target?.closest?.("[data-fairy-key]");
      if (item) return { kind: "select-node", key: item.dataset.fairyKey };
    }
    return null;
  }

  function startPlayPress(key, input) {
    if (playPress || !interact({ kind: "play-press", key })) return false;
    const heartbeat = window.setInterval(() => interact({ kind: "play-press", key }), 900);
    playPress = { ...input, key, heartbeat };
    return true;
  }

  function playClickModifiers(event, rightClick = false, doubleClick = false) {
    const shiftKey = event.shiftKey === true;
    const ctrlKey = event.ctrlKey === true;
    const metaKey = event.metaKey === true;
    if (rightClick || doubleClick || shiftKey || ctrlKey || metaKey) {
      return { shiftKey, ctrlKey, metaKey, ...(rightClick && { button: 2 }), ...(doubleClick && { doubleClick }) };
    }
  }

  function finishPlayPress(click = false, event) {
    if (!playPress) return;
    const { key, pointerId, heartbeat, treeFolder } = playPress;
    playPress = undefined;
    window.clearInterval(heartbeat);
    releasePointer(pointerId);
    const treeClick = click && treeFolder && pointerId !== undefined;
    const doubleClick = treeClick && treeClickCount(treeClicks, shown?.mount.firstElementChild, event) === 2;
    if (!treeClick) treeClicks.last = undefined;
    interact({ kind: "play-release", key, ...(click && { value: playClickModifiers(event, false, doubleClick) ?? "click" }) });
  }

  function releasePointer(id) {
    if (id !== undefined && playPress?.pointerId !== id && scrollGesture?.pointerId !== id &&
        sliderGesture?.pointerId !== id && artwork.hasPointerCapture(id)) {
      artwork.releasePointerCapture(id);
    }
  }

  function sendSlider(key, fraction) {
    return Number.isFinite(fraction) && interact({ kind: "play-slider", key, value: fraction });
  }

  function finishSliderGesture() {
    const pointerId = sliderGesture?.pointerId;
    sliderGesture = undefined;
    releasePointer(pointerId);
  }

  function handleSlider({ key, node }, event) {
    if (!latest?.view.scene.options.playing || !shown.mount.contains(node)) return;
    const control = previewSliderControl(node);
    if (event.type === "keydown") {
      if (control?.acceptsKey(event.key)) interact({ kind: "play-slider", key, value: event.key });
      return;
    }
    if (event.type !== "pointerdown" || event.button !== 0 || event.isPrimary === false ||
        sliderGesture || scrollGesture || playPress) return;
    const gesture = control?.pointer(event);
    if (!gesture) return;
    node.focus?.({ preventScroll: true });
    if (gesture.drag) {
      sliderGesture = { key, pointerId: event.pointerId, ...gesture };
      if (event.isTrusted) artwork.setPointerCapture(event.pointerId);
    } else sendSlider(key, gesture.fraction(event));
  }

  function scrollSample({ inverse: m, started }, { clientX: x, clientY: y, timeStamp }) {
    const sample = [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f, Math.max(0, timeStamp - started)];
    return sample.every(Number.isFinite) && sample.slice(0, 2).every((axis) => Math.abs(axis) <= 1e7) ? sample : null;
  }

  function sendScrollGesture({ key, id, touch }, phase, samples = []) {
    return interact({ kind: "play-scroll-drag", key,
      value: { id, phase, samples, ...(phase === "start" && { touch }) } });
  }

  function startScrollGesture(event) {
    if (scrollGesture || !latest?.view.scene.options.playing) return false;
    const target = event.target.closest?.("[data-fairy-scroll-gesture]");
    if (!target || !shown.mount.contains(target)) return false;
    const control = event.target.closest?.("input, textarea, select, [contenteditable], [role=slider], [data-fairy-scrollbar-arrow], [data-fairy-scrollbar]");
    if (control && !control.contains(target)) return false;
    const inverse = shown.mount.firstElementChild.getScreenCTM()?.inverse();
    if (!inverse) return false;
    const gesture = { key: target.getAttribute("data-fairy-scroll-gesture"), id: ++nextScrollId,
      pointerId: event.pointerId, inverse, started: event.timeStamp, touch: event.pointerType === "touch" };
    const sample = scrollSample(gesture, event);
    if (!sample || !sendScrollGesture(gesture, "start", [sample])) return false;
    gesture.heartbeat = window.setInterval(() => sendScrollGesture(gesture, "move"), 900);
    scrollGesture = gesture;
    return true;
  }

  function finishScrollGesture(event) {
    if (!scrollGesture) return;
    const gesture = scrollGesture;
    scrollGesture = undefined;
    window.clearInterval(gesture.heartbeat);
    releasePointer(gesture.pointerId);
    const sample = event && scrollSample(gesture, event);
    sendScrollGesture(gesture, sample ? "end" : "cancel", sample ? [sample] : []);
  }

  function options() {
    const choices = [...peers.values()];
    if (followed && !peers.has(followed.id)) choices.unshift(followed);
    const labels = choices.map(({ id, name, path }) => [id, `${name} · ${componentName(path)}`]);
    const signature = JSON.stringify(labels);
    if (signature !== pickerLabels) {
      pickerLabels = signature;
      picker.replaceChildren(create("option", "", t("Ekip görünümü", "Team view")), ...labels.map(([id, text]) => {
        const item = create("option", "", text);
        item.value = id;
        item.dir = "auto";
        return item;
      }));
      picker.firstElementChild.value = "";
    }
    picker.hidden = labels.length === 0;
    const selected = followed?.id ?? "";
    if (picker.value !== selected) picker.value = selected;
  }

  function paintRoster(scope) {
    if (!roster) return;
    const unique = new Map();
    for (const person of participants) {
      if (!validParticipant(person)) continue;
      const canvas = person.self ? scope : peers.get(person.canvasId) ?? person;
      if (!sameComponent(canvas, scope)) continue;
      const previous = unique.get(person.id);
      if (!previous || person.self || !previous.self && peers.has(person.liveId)) unique.set(person.id, person);
    }
    const people = [...unique.values()].sort((left, right) => Number(Boolean(right.self)) - Number(Boolean(left.self)));
    const rows = people.map(({ liveId, name, color, self }) => ({ liveId, name, color, self, canFollow: peers.has(liveId) }));
    const signature = JSON.stringify([followed?.id, rows]);
    if (rosterLabels === signature) return;
    rosterLabels = signature;
    roster.hidden = rows.length === 0;
    if (roster.hidden) roster.open = false;
    const avatar = ({ name, color }) => {
      const initials = name.trim().split(/\s+/).slice(0, 2).map((word) => Array.from(word)[0] ?? "").join("").toUpperCase();
      const icon = create("span", "active-person-avatar", initials);
      icon.setAttribute("aria-hidden", "true");
      if (validColor(color)) icon.style.setProperty("--person-color", color);
      return icon;
    };
    peopleSummary.setAttribute("aria-label", t(`${rows.length} etkin kişi`, `${rows.length} active people`));
    peopleSummary.title = rows.map(({ name }) => name).join(", ");
    peopleSummary.replaceChildren(...rows.slice(0, 4).map(avatar));
    if (rows.length > 4) peopleSummary.append(create("span", "active-people-more", `+${rows.length - 4}`));
    peopleList.replaceChildren(...rows.map((person) => {
      const row = create(person.canFollow ? "button" : "div", person.canFollow ? "bare active-person" : "active-person");
      const name = person.self ? t(`${person.name} (Siz)`, `${person.name} (You)`) : person.name;
      const label = create("bdi", "", name);
      label.title = name;
      row.append(avatar(person), label);
      if (person.canFollow) {
        row.type = "button";
        row.title = t(`${person.name} adlı kişiyi izle`, `Follow ${person.name}`);
        if (person.liveId === followed?.id) row.setAttribute("aria-current", "true");
        row.addEventListener("click", () => {
          const peer = peers.get(person.liveId);
          if (!peer) return;
          follow(peer);
          refresh();
          roster.open = false;
          peopleSummary.focus({ preventScroll: true });
        });
      }
      return row;
    }));
  }

  function refresh(nextPeers, nextParticipants) {
    const local = context();
    if (workspaceId !== local?.workspaceId) {
      workspaceId = local?.workspaceId;
      peers.clear();
      participants = [];
      follow(null);
    }
    if (local && Array.isArray(nextPeers)) {
      const updated = new Map();
      for (const peer of nextPeers) {
        if (!validPeer(peer)) continue;
        const previous = peers.get(peer.id);
        updated.set(peer.id, previous?.version > peer.version ? previous : peer);
      }
      peers = updated;
    }
    if (local && Array.isArray(nextParticipants)) participants = nextParticipants;
    if (!followed && pendingBranchFollow && pendingBranchFollow.workspaceId === local?.workspaceId) {
      const peer = [...peers.values()].find(({ followKey }) => followKey === pendingBranchFollow.key);
      if (peer) follow(peer);
    }
    const active = followed && peers.get(followed.id);
    if (active) follow(active);
    else if (followed) {
      finishSliderGesture();
      finishScrollGesture();
      finishPlayPress();
      if (latest || pending || shown) {
        clearArtwork(true);
        onCanvasChange?.();
      }
      label(followed);
      message(t("Takım üyesinin görünümü bekleniyor…", "Waiting for this team member…"));
    }
    options();
    paintRoster(followed ?? local);
  }

  function deferObservedFrame() {
    if (!window.requestAnimationFrame) return false;
    if (observedFrame !== undefined) {
      queuedObservation = true;
      return true;
    }
    // Apply the first sample immediately and keep only the latest additional sample in this frame.
    const frame = window.requestAnimationFrame(() => {
      if (observedFrame !== frame) return;
      observedFrame = undefined;
      if (!queuedObservation) return;
      queuedObservation = false;
      drawLatest();
    });
    observedFrame = frame;
    return false;
  }

  function clearObservedFrame() {
    if (observedFrame !== undefined) window.cancelAnimationFrame?.(observedFrame);
    observedFrame = undefined;
    queuedObservation = false;
  }

  function syncSafeAreaGuide(canvas, show) {
    if (canvas.showSafeArea === show) return;
    refreshPreviewSafeArea(canvas.mount, show);
    canvas.showSafeArea = show;
  }

  // A page indicator or hovered row may repaint while the same list keeps moving.
  // Require the same source and viewport. Only controller pages and button states may differ.
  function canCarryScroll(canvas, target) {
    const { observation } = target.view.scene.options;
    return canvas.playing && canvas.gesture === "null" && !target.view.gesture && !pendingGesture?.value &&
      canvas.scrollSignature !== target.scrollSignature && Array.isArray(observation?.scroll) &&
      canvas.scrollLayoutSignature === target.scrollLayoutSignature && canvas.frameSignature === target.frameSignature &&
      finishedFrames(observation);
  }

  function carryScroll(canvas, target) {
    if (!applyScroll(canvas.mount, canvas.root, canvas.playSession, target.view.scene.options.observation.scroll)) return false;
    // The page and version still describe this canvas, even if the presenter returns to it.
    canvas.scrollSignature = target.scrollSignature;
    canvas.scrollVersion = target.view.version;
    canvas.signature = canvasSignature(null, canvas.layoutSignature, canvas.frameSignature, canvas.scrollSignature);
    return true;
  }

  function drawLatest(skippedFrame = false) {
    if (!latest || latest.view.version === failedVersion) return;
    const target = latest;
    const { signature, view, root, templateDrafts, layoutSignature, buttonLayoutSignature, scrollSignature, frameSignature } = target;
    const showSafeArea = view.scene.options.showSafeArea;
    const sameSource = !shown?.stale && sameArtworkSource(shown, target);
    const sameLayout = sameSource && shown.layoutSignature === layoutSignature;
    if (sameLayout) syncSafeAreaGuide(shown, showSafeArea);
    if (sameLayout && (shown.signature === signature || shown.editing &&
        shown.scrollSignature === scrollSignature && shown.frameSignature === frameSignature)) {
      discardPending();
      showPresentedTooltip(shown.mount, view.tooltip);
      if (!inputComposing() && shown.version !== view.version) {
        if (shown.signature !== signature) {
          const before = new Set(shown.selection);
          const after = new Set(view.scene.selection);
          shown.selectionLayers ??= new Map([...shown.mount.querySelectorAll("[data-fairy-key]")]
            .map((group) => [group.dataset.fairyKey, group]));
          for (const key of new Set([...before, ...after])) {
            const selected = after.has(key);
            if (selected === before.has(key)) continue;
            const group = shown.selectionLayers.get(key);
            group?.toggleAttribute("data-fairy-selected", selected);
            group?.setAttribute("tabindex", selected ? "0" : "-1");
          }
          shown.mount.toggleAttribute("data-object-selection", after.size > 0);
          shown.selection = view.scene.selection;
          shown.signature = signature;
        }
        queueGesture(shown, view.gesture ?? null);
        shown.version = view.version;
      }
      return;
    }
    if (inputComposing()) return;
    const scrollingDuringRender = sameSource && (pending || !sameLayout) && canCarryScroll(shown, target);
    if (pending) {
      if (!scrollingDuringRender) return;
      if (!sameLayout) {
        if (!deferObservedFrame()) carryScroll(shown, target);
        return;
      }
      if (pending.layoutSignature === shown.layoutSignature) return;
      discardPending();
    }
    const displayed = shown;
    const motionAvailable = () => shown === displayed && !pending && !pendingInputs.size && !sliderGesture && !scrollGesture && !playPress;
    const observation = view.scene.options.observation;
    const sameScroll = shown?.scrollSignature === scrollSignature;
    const buttonSample = sameSource && !sameLayout && shown.playing && shown.buttonLayoutSignature === buttonLayoutSignature &&
        shown.frameSignature === frameSignature && (sameScroll || scrollingDuringRender) &&
        shown.gesture === "null" && !view.gesture && motionAvailable();
    // Completed transition samples describe the pose already painted on the canvas.
    const positionOrScrollSample = sameLayout && shown.playing &&
        shown.gesture === "null" && !view.gesture && (sameScroll ? motionAvailable()
          : shown.frameSignature === frameSignature && finishedFrames(observation));
    if ((buttonSample || positionOrScrollSample) && deferObservedFrame()) return;
    queuedObservation = false;
    if (buttonSample && applyButtons(shown.mount, shown.root, shown.playSession, observation?.buttons,
      sameScroll ? undefined : observation.scroll)) {
      syncSafeAreaGuide(shown, showSafeArea);
      shown.signature = signature;
      shown.layoutSignature = layoutSignature;
      shown.scrollSignature = scrollSignature;
      shown.version = view.version;
      showPresentedTooltip(shown.mount, view.tooltip);
      return;
    }
    if (positionOrScrollSample && (sameScroll
          ? applyPositions(shown.mount, shown.root, shown.playSession, observation, () =>
            motionAvailable() && latest.signature === signature && sameArtworkSource(latest, target) && !latest.view.gesture && !inputComposing())
          : applyScroll(shown.mount, shown.root, shown.playSession, observation?.scroll))) {
      shown.signature = signature;
      shown.scrollSignature = scrollSignature;
      shown.frameSignature = frameSignature;
      shown.version = view.version;
      showPresentedTooltip(shown.mount, view.tooltip);
      return;
    }
    if (!sameLayout && scrollingDuringRender) {
      if (!deferObservedFrame()) carryScroll(shown, target);
    } else clearObservedFrame();
    // Keep SVG measurements available while staging a frame behind the visible one.
    const mount = create("div", "fairy-live-mount");
    mount.dataset.staging = "";
    const prepared = { editing: view.scene.editing, playing: view.scene.options.playing, playSession: view.scene.options.playSession,
      signature, root, templateDrafts, layoutSignature, buttonLayoutSignature, scrollSignature, frameSignature, mount,
      pageSignature: target.pageSignature, scrollLayoutSignature: target.scrollLayoutSignature, gesture: JSON.stringify(view.gesture ?? null) };
    const job = { mount, layoutSignature };
    pending = job;
    artwork.append(mount);
    void (async () => {
      let success;
      try {
        success = await render(mount, view, (key, value, edit) => shareInput(mount, key, value, edit), shown?.mount,
          (svg) => fitArtwork(mount, svg, prepared));
      }
      catch { success = false; }
      if (pending !== job) return;
      pending = undefined;
      if (inputComposing()) { cancelPreviewRender(mount); mount.remove(); return; }
      const sameArtwork = sameArtworkSource(latest, target);
      let sameScene = latest.signature === signature && sameArtwork;
      // Skip one superseded source or Controller frame, then allow progress during sustained edits.
      const skipFrame = success && !sameScene && shown && !skippedFrame &&
        (!sameArtwork || target.pageSignature !== latest.pageSignature);
      // Bring a slow first paint or a replacement up to date before making it visible.
      if (success && !skipFrame && !sameScene && sameArtwork && canCarryScroll(prepared, latest) && carryScroll(prepared, latest)) {
        sameScene = prepared.signature === latest.signature;
      }
      // A replacement may have lost the pane. Do not rewind a newer offset already shown.
      const wouldRewind = shown?.scrollVersion > view.version && prepared.scrollSignature !== latest.scrollSignature;
      if (!success || skipFrame || !sameScene && (wouldRewind || (shown?.version ?? 0) > view.version)) {
        cancelPreviewRender(mount);
        mount.remove();
        if (!sameScene) drawLatest(skippedFrame || skipFrame);
        else {
          failedVersion = latest.view.version;
          message(t("Canlı görünüm açılamadı.", "Could not open the live view."));
        }
        return;
      }
      const presented = sameScene ? latest.view : view;
      move(mount, presented.gesture ?? null);
      delete mount.dataset.staging;
      const { scene } = view;
      const { playing, playSession } = scene.options;
      const interactive = Boolean(sendInteraction && (playing || scene.editing));
      const active = document.activeElement;
      const focusedInput = playing && playSession === shown?.playSession && sharedInputAt(active);
      const restoreInput = focusedInput && preservePreviewInputFocus(focusedInput);
      const focus = artwork.contains(active) && canvasAction(active);
      const svg = mount.firstElementChild;
      svg.id = "atolye-followed-canvas";
      if (interactive) svg.style.pointerEvents = "auto";
      const previousMount = shown?.mount;
      if (previousMount) cancelPreviewRender(previousMount);
      artwork.replaceChildren(mount);
      if (shown?.stale) frame.scrollLeft = frame.scrollTop = 0;
      artwork.inert = !interactive;
      if (interactive) artwork.removeAttribute("aria-hidden");
      else artwork.setAttribute("aria-hidden", "true");
      const mode = playing ? t("Oynatılıyor", "Playing") : undefined;
      shown = { ...prepared, version: presented.version, mode, showSafeArea,
        selection: scene.selection, gesture: JSON.stringify(presented.gesture ?? null) };
      syncSafeAreaGuide(shown, presented.scene.options.showSafeArea);
      syncNotes();
      if (latest.view.scene.options.playing && latest.view.scene.options.playSession === playSession) {
        showPresentedTooltip(mount, presented.tooltip, previousMount);
      }
      if (sliderGesture) {
        const target = mount.querySelector(`[role="slider"][data-fairy-play-key="${CSS.escape(sliderGesture.key)}"]`);
        if (!sliderGesture.rebind(previewSliderControl(target))) finishSliderGesture();
        else sliderGesture.last = undefined;
      }
      if (focus) {
        const attribute = focus.kind === "select-node" ? "data-fairy-key" : "data-fairy-play-key";
        mount.querySelector(`[${attribute}="${CSS.escape(focus.key)}"]`)?.focus({ preventScroll: true });
      }
      const findInput = (key) => mount.querySelector(`${inputTarget}[data-fairy-play-key="${CSS.escape(key)}"]`);
      if (pendingInputs.size) {
        const values = new Map(scene.options.interactions);
        for (const [key, { value, afterVersion, restore }] of pendingInputs) {
          const echoed = presented.version > afterVersion && values.get(key) === value;
          const target = findInput(key);
          if (echoed || !target || !restore && !setPreviewInputValue(target, value, { publish: false })) clearPendingInput(key);
        }
      }
      if (restoreInput) {
        const input = findInput(focusedInput.getAttribute("data-fairy-play-key"));
        if (input) restoreInput(input);
      }
      label(followed);
      message("");
      onCanvasChange?.();
      drawLatest();
    })();
  }

  function update({ peers: nextPeers, view, participants: nextParticipants } = {}) {
    refresh(nextPeers, nextParticipants);
    const active = followed;
    if (!validPeer(view) || view.id !== active?.id ||
        view.version < active.version || view.version <= (latest?.view.version ?? 0) || !view.scene) return;
    const switchedComponent = !sameComponent(view, active);
    if (switchedComponent && view.version === active.version) return;
    // The committed frame can arrive before its roster descriptor.
    if (view.version > active.version) {
      const { id, name, color, path, revision, version, dirty, followKey = active.followKey } = view;
      const peer = { id, name, color, path, revision, version, dirty, followKey };
      peers.set(id, peer);
      follow(peer);
      if (switchedComponent || active.name !== name || active.color !== color) {
        options();
        paintRoster(peer);
      }
    }
    const { panels: presentedPanels, ...canvas } = view.scene;
    const previous = latest?.view.scene;
    const movieClockOrigin = view.movieClock?.[0];
    const sameCanvas = previous && canvas.root === previous.root && canvas.options === previous.options &&
      canvas.selection === previous.selection && canvas.editing === previous.editing && movieClockOrigin === latest.view.movieClock?.[0];
    let { layoutDevice, layoutSignature, buttonLayoutSignature, pageSignature, scrollLayoutSignature,
      signature, scrollSignature, frameSignature } = latest ?? {};
    if (!sameCanvas) {
      const { observation, device } = canvas.options;
      const old = previous?.options;
      const oldObservation = old?.observation;
      const previousDevice = layoutDevice;
      if (device !== layoutDevice) {
        const unchangedViewport = device === old?.device && canvas.options.orientation === old?.orientation &&
          canvas.options.size === old?.size && canvas.options.safeArea === old?.safeArea &&
          canvas.root?.attrs?.size === previous?.root?.attrs?.size;
        if (!unchangedViewport && !equivalentDevice?.(view, layoutDevice)) layoutDevice = device;
      }
      const { buttons, frames, safeLayouts, scroll } = observation ?? {};
      // Observation deltas retain the arrays for unchanged fields.
      const sameButtonLayout = previous && layoutDevice === previousDevice && canvas.editing === previous.editing &&
        (canvas.editing || canvas.selection === previous.selection) && movieClockOrigin === latest.view.movieClock?.[0] &&
        sameLayoutFields(old, canvas.options, separateOptions) &&
        sameLayoutFields(oldObservation, observation, separateObservation);
      if (!sameButtonLayout) {
        const { observation, showSafeArea, templateDrafts, pages, interactions, ...options } = canvas.options;
        if (device !== layoutDevice) options.device = layoutDevice;
        const { buttons, frames, safeLayouts, scroll, controllers, ...layout } = observation ?? {};
        const pageInputs = [], otherInputs = [];
        for (const entry of interactions ?? []) (pageInteraction(entry) ? pageInputs : otherInputs).push(entry);
        pageSignature = JSON.stringify([pages, controllers, pageInputs]);
        scrollLayoutSignature = JSON.stringify([options, otherInputs, observation && layout, canvas.editing ? null : canvas.selection,
          canvas.editing, movieClockOrigin]);
        buttonLayoutSignature = pageSignature + "\n" + scrollLayoutSignature;
      }
      if (!sameButtonLayout || buttons !== oldObservation?.buttons) {
        layoutSignature = JSON.stringify(buttons) + "\n" + buttonLayoutSignature;
      }
      if (!previous || frames !== oldObservation?.frames || safeLayouts !== oldObservation?.safeLayouts) {
        frameSignature = JSON.stringify([frames, safeLayouts]);
      }
      if (!previous || scroll !== oldObservation?.scroll) scrollSignature = JSON.stringify(scroll);
      signature = canvasSignature(canvas.editing ? canvas.selection : null, layoutSignature, frameSignature, scrollSignature);
    }
    latest = { view, signature, root: canvas.root, templateDrafts: canvas.options.templateDrafts,
      layoutDevice, layoutSignature, buttonLayoutSignature, pageSignature, scrollLayoutSignature, scrollSignature, frameSignature };
    if (!view.tooltip || view.scene.options.playSession !== shown?.playSession) showPresentedTooltip(shown?.mount, null);
    if (!view.scene.options.playing || view.scene.options.playSession !== shown?.playSession) {
      clearPendingInputs();
      finishSliderGesture();
      finishScrollGesture();
      finishPlayPress();
      treeClicks.last = undefined;
    }
    if (presentedPanels !== previous?.panels) {
      if (presentedPanels) panels?.show(presentedPanels);
      else panels?.hide({ preserveVisibility: true });
      onCanvasChange?.("panels");
    }
    drawLatest();
  }

  picker.addEventListener("change", () => {
    const peer = peers.get(picker.value);
    if (context() && peer) { follow(peer); refresh(); }
    else if (!picker.value) showOwn();
  });
  own.addEventListener("click", showOwn);
  window.addEventListener("pointermove", (event) => {
    if (playPress?.pointerId === event.pointerId) playPress.checkClick?.(event);
    if (sliderGesture && sliderGesture.pointerId === event.pointerId) {
      const value = sliderGesture.fraction(event);
      if (value !== sliderGesture.last && sendSlider(sliderGesture.key, value)) sliderGesture.last = value;
      event.preventDefault();
      return;
    }
    if (scrollGesture?.pointerId !== event.pointerId) return;
    const sample = scrollSample(scrollGesture, event);
    if (sample) sendScrollGesture(scrollGesture, "move", [sample]);
    event.preventDefault();
  }, { capture: true, passive: false });
  for (const type of ["pointerup", "pointercancel"]) {
    window.addEventListener(type, (event) => {
      if (sliderGesture?.pointerId === event.pointerId) finishSliderGesture();
      if (scrollGesture?.pointerId === event.pointerId) finishScrollGesture(type === "pointerup" ? event : undefined);
      if (!playPress || playPress.pointerId !== event.pointerId) return;
      if (type === "pointerup" && playPress.checkClick) {
        const attribute = playPress.sound ? "data-fairy-play-sound" : "data-fairy-play-key";
        const original = shown?.mount.querySelector(`[${attribute}="${CSS.escape(playPress.key)}"]`);
        finishPlayPress(Boolean(original && (playPress.sound || original.getAttribute("data-fairy-button-template") === playPress.template) &&
          original.getAttribute("aria-disabled") !== "true" && playPress.checkClick(event)), event);
        return;
      }
      // A fresh live frame can replace the SVG between press and release.
      const target = type === "pointerup" && document.elementFromPoint(event.clientX, event.clientY);
      finishPlayPress(Boolean(target && artwork.contains(target) && canvasAction(target)?.key === playPress.key), event);
    }, true);
  }
  artwork.addEventListener("lostpointercapture", (event) => {
    if (sliderGesture?.pointerId === event.pointerId) finishSliderGesture();
    if (scrollGesture?.pointerId === event.pointerId) finishScrollGesture();
    if (playPress?.pointerId === event.pointerId) finishPlayPress();
  });
  artwork.addEventListener("compositionend", () => queueMicrotask(drawLatest));
  artwork.addEventListener("focusout", () => queueMicrotask(drawLatest));
  window.addEventListener("keyup", (event) => {
    if (!playPress || playPress.keyboard !== event.key) return;
    const target = document.activeElement;
    finishPlayPress(artwork.contains(target) && canvasAction(target)?.key === playPress.key, event);
    event.preventDefault();
  }, true);
  window.addEventListener("blur", () => {
    finishSliderGesture();
    finishScrollGesture();
    finishPlayPress();
  });
  for (const type of ["contextmenu", "auxclick"]) {
    artwork.addEventListener(type, (event) => {
      if (!shown?.playing || shown.stale || !sendInteraction || event.button !== 2 || event.defaultPrevented ||
          event.target?.closest?.("input,textarea,[contenteditable]")) return;
      const row = event.target?.closest?.("[data-fairy-list-right-click]");
      if (!row || !shown.mount.contains(row)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (type === "auxclick") {
        treeClicks.last = undefined;
        interact({ kind: "play", key: row.dataset.fairyListRightClick, value: playClickModifiers(event, true) });
      }
    }, { capture: true });
  }
  for (const type of ["pointerdown", "pointerup", "click", "dblclick", "keydown", "keyup", "wheel"]) {
    artwork.addEventListener(type, (event) => {
      if (!shown || shown.stale || !sendInteraction) return;
      const press = shown.playing && event.type === "pointerdown" && event.button === 0 && event.isPrimary !== false;
      if (press) dismissPreviewTooltip(shown.mount);
      if (sharedInputAt(event.target) && latest?.view.scene.options.playing) {
        if (press) dismissPopupAt(event.target);
        return;
      }
      if (event.type === "keydown" && (event.key === "Tab" || event.key === "Escape")) return;
      if (event.type === "wheel") {
        const pane = shown.playing && latest?.view.scene.options.playing && event.target.closest?.("[data-fairy-scroll-key]");
        if (pane && shown.mount.contains(pane)) {
          const value = encodeScrollWheel(shown.mount.firstElementChild, event);
          if (value) interact({ kind: "play-scroll", key: pane.dataset.fairyScrollKey, value });
          event.preventDefault();
          event.stopImmediatePropagation();
        }
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      const action = canvasAction(shown?.editing && event.type === "click" ? editCanvasHit(event) : event.target);
      if (action?.kind === "play-slider") {
        if (press) dismissPopupAt(event.target);
        handleSlider(action, event);
        return;
      }
      if (press) {
        if (!action) dismissPopupAt(event.target);
        const target = action?.sound ? null : event.target.closest?.(playTarget);
        const template = target?.getAttribute("data-fairy-button-template");
        const treeFolder = target?.hasAttribute("data-fairy-tree-double-click");
        const pressed = action?.kind === "play" && startPlayPress(action.key, { pointerId: event.pointerId,
          template, treeFolder, sound: action.sound,
          ...((template || treeFolder || action.sound) && { checkClick: trackPlayClick(shown.mount.firstElementChild, event) }),
        });
        const scrolling = startScrollGesture(event);
        if ((pressed || scrolling) && event.isTrusted) artwork.setPointerCapture(event.pointerId);
        return;
      }
      if (!action) return;
      if (action.kind === "play") {
        if (!action.sound && ["Enter", " "].includes(event.key)) {
          const arrow = event.target.closest?.("[data-fairy-scrollbar-arrow]");
          if (arrow && event.type === "keyup") interact(action);
          if (!arrow && event.type === "keydown" && !event.repeat) startPlayPress(action.key, { keyboard: event.key });
        } else if (event.type === "click" && event.button === 0 && event.detail === 0) {
          const value = playClickModifiers(event);
          interact({ kind: "play", key: action.key, value });
        }
      } else if (event.type === "click" && event.button === 0 || event.type === "keyup" && ["Enter", " "].includes(event.key)) {
        interact(action);
      }
    }, { capture: true, passive: false });
  }
  overlay.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !sharedInputAt(event.target)) {
      event.preventDefault();
      event.stopPropagation();
      if (!dismissPopupAt()) showOwn();
    }
  }, true);
  return {
    update, refresh: () => refresh(), showOwn, interact, followTarget, restoreFollow, moveFollowToBranch,
    refreshNotes: (paths) => {
      if (!paths || paths.includes(followed?.path)) return canvasNotes?.refresh();
    },
    followedCanvas: () => {
      const active = shown?.stale ? undefined : shown;
      return followed && { id: followed.id, path: followed.path, revision: followed.revision, svg: active?.mount.firstElementChild, viewport: frame,
        editing: active?.editing, playing: Boolean(active?.playing) };
    },
  };
}

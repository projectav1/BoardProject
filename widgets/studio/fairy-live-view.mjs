import { t } from "./fairy-i18n.mjs";

const sameComponent = (left, right) => left && right && left.path === right.path && left.revision === right.revision;
const componentName = (path) => path.split("/").at(-1).replace(/\.xml$/i, "");
const validPeer = (peer) => typeof peer?.id === "string" && peer.id && typeof peer.name === "string" &&
  typeof peer.path === "string" && peer.path && Number.isSafeInteger(peer.revision) && peer.revision > 0 &&
  Number.isSafeInteger(peer.version) && peer.version > 0;
const validColor = (color) => /^#[0-9a-f]{6}$/i.test(color);
const validParticipant = (person) => typeof person?.id === "string" && person.id && typeof person.name === "string";
const playTarget = '[data-fairy-play-key]:is([role="button"], [role="option"], [role="treeitem"])';

export function installFairyLiveView({ viewport, roster, context, watch, panels, sendInteraction, render, move, onCanvasChange }) {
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
  const artwork = create("div", "fairy-live-artwork");
  artwork.inert = true;
  artwork.setAttribute("aria-hidden", "true");
  const notice = create("p", "canvas-message");
  notice.setAttribute("role", "status");
  frame.append(artwork, notice);
  overlay.append(bar, frame);
  stage.append(overlay);

  let peers = new Map(), participants = [];
  let workspaceId, followed, latest, pending, shown, failedVersion, pickerLabels, rosterLabels, playPress;

  function position() {
    if (overlay.hidden) return;
    const { offsetLeft, offsetTop, offsetWidth, offsetHeight } = viewport;
    Object.assign(overlay.style, { left: offsetLeft + "px", top: offsetTop + "px",
      width: offsetWidth + "px", height: offsetHeight + "px" });
    onCanvasChange?.();
  }
  const ResizeObserver = document.defaultView?.ResizeObserver;
  if (ResizeObserver) {
    const observer = new ResizeObserver(position);
    observer.observe(stage);
    observer.observe(viewport);
  }

  function message(text) {
    if (notice.textContent !== text) notice.textContent = text;
    notice.hidden = !text;
  }

  function clearArtwork() {
    latest = pending = shown = failedVersion = undefined;
    artwork.inert = true;
    artwork.setAttribute("aria-hidden", "true");
    artwork.replaceChildren();
    panels?.hide();
  }

  function label(peer) {
    if (source.textContent !== peer.name) source.textContent = peer.name;
    const text = [componentName(peer.path), `R${peer.revision}`, shown?.mode].filter(Boolean).join(" · ");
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
    finishPlayPress();
    const focusWasOnCanvas = viewport.contains(document.activeElement);
    const focusWasOnOverlay = overlay.contains(document.activeElement) || document.activeElement === own;
    followed = peer || undefined;
    clearArtwork();
    overlay.hidden = !peer;
    own.hidden = !peer;
    if (peer) {
      label(peer);
      message(t("Canlı görünüm yükleniyor…", "Loading live view…"));
      position();
      if (focusWasOnCanvas) own.focus({ preventScroll: true });
    } else if (focusWasOnOverlay) {
      (peers.size ? picker : viewport).focus({ preventScroll: true });
    }
    if (!peer) onCanvasChange?.();
    if (peer?.id !== last?.id) watch(peer?.id ?? null);
  }

  function showOwn() {
    follow(null);
    refresh();
  }

  function interact(action) {
    const peer = followed;
    if (!peers.has(peer?.id) || !latest?.view.scene) return false;
    return sendInteraction?.(peer.id, { ...action, path: peer.path, revision: peer.revision }) ?? false;
  }

  function canvasAction(target) {
    if (shown?.playing) {
      const item = target?.closest?.(playTarget);
      if (item && item.getAttribute("aria-disabled") !== "true") return { kind: "play", key: item.dataset.fairyPlayKey };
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

  function finishPlayPress(click = false) {
    if (!playPress) return;
    const { key, pointerId, heartbeat } = playPress;
    playPress = undefined;
    window.clearInterval(heartbeat);
    if (pointerId !== undefined && artwork.hasPointerCapture(pointerId)) artwork.releasePointerCapture(pointerId);
    interact({ kind: "play-release", key, ...(click && { value: "click" }) });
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
      if (!validParticipant(person) || !sameComponent(person, scope)) continue;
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
    const active = followed && peers.get(followed.id);
    if (active) follow(active);
    else if (followed) {
      finishPlayPress();
      if (latest || pending || shown) clearArtwork();
      label(followed);
      message(t("Takım üyesinin görünümü bekleniyor…", "Waiting for this team member…"));
    }
    options();
    paintRoster(followed ?? local);
  }

  function drawLatest() {
    if (!latest || latest.view.version === failedVersion) return;
    if (shown?.signature === latest.signature) {
      if (shown.version !== latest.view.version) {
        move(shown.mount, latest.view.gesture ?? null);
        shown.version = latest.view.version;
      }
      return;
    }
    if (pending) return;
    const { signature, view } = latest;
    // Keep SVG measurements available while staging a frame behind the visible one.
    const mount = create("div", "fairy-live-mount");
    mount.dataset.staging = "";
    const job = { signature, view, mount };
    pending = job;
    artwork.append(mount);
    void (async () => {
      let success;
      try { success = await render(mount, view); }
      catch { success = false; }
      if (pending !== job) return;
      pending = undefined;
      const sameScene = latest.signature === signature;
      if (!success || !sameScene && (shown?.version ?? 0) > view.version) {
        mount.remove();
        if (!sameScene) drawLatest();
        else {
          failedVersion = latest.view.version;
          message(t("Canlı görünüm açılamadı.", "Could not open the live view."));
        }
        return;
      }
      const frame = sameScene ? latest.view : view;
      move(mount, frame.gesture ?? null);
      delete mount.dataset.staging;
      const { scene } = view;
      const { playing } = scene.options;
      const interactive = Boolean(sendInteraction && (playing || scene.editing));
      const active = document.activeElement;
      const focus = artwork.contains(active) && canvasAction(active);
      const svg = mount.firstElementChild;
      svg.id = "atolye-followed-canvas";
      if (interactive) svg.style.pointerEvents = "auto";
      artwork.replaceChildren(mount);
      artwork.inert = !interactive;
      if (interactive) artwork.removeAttribute("aria-hidden");
      else artwork.setAttribute("aria-hidden", "true");
      const mode = playing ? t("Oynatılıyor", "Playing") : undefined;
      shown = { signature, mount, version: frame.version, mode, playing, editing: scene.editing };
      if (focus) {
        const attribute = focus.kind === "play" ? "data-fairy-play-key" : "data-fairy-key";
        mount.querySelector(`[${attribute}="${CSS.escape(focus.key)}"]`)?.focus({ preventScroll: true });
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
    if (!validPeer(view) || view.id !== active?.id || !sameComponent(view, active) ||
        view.version < active.version || view.version <= (latest?.view.version ?? 0) || !view.scene) return;
    if (!view.scene.options.playing) finishPlayPress();
    const { panels: presentedPanels, ...canvas } = view.scene;
    latest = { view, signature: JSON.stringify(canvas) };
    if (presentedPanels) panels?.show(presentedPanels);
    else panels?.hide();
    onCanvasChange?.();
    drawLatest();
  }

  picker.addEventListener("change", () => {
    const peer = peers.get(picker.value);
    if (context() && peer) { follow(peer); refresh(); }
    else if (!picker.value) showOwn();
  });
  own.addEventListener("click", showOwn);
  for (const type of ["pointerup", "pointercancel"]) {
    window.addEventListener(type, (event) => {
      if (!playPress || playPress.pointerId !== event.pointerId) return;
      // A fresh live frame can replace the SVG between press and release.
      const target = type === "pointerup" && document.elementFromPoint(event.clientX, event.clientY);
      finishPlayPress(Boolean(target && artwork.contains(target) && canvasAction(target)?.key === playPress.key));
    }, true);
  }
  artwork.addEventListener("lostpointercapture", (event) => {
    if (playPress?.pointerId === event.pointerId) finishPlayPress();
  });
  window.addEventListener("keyup", (event) => {
    if (!playPress || playPress.keyboard !== event.key) return;
    const target = document.activeElement;
    finishPlayPress(artwork.contains(target) && canvasAction(target)?.key === playPress.key);
    event.preventDefault();
  }, true);
  window.addEventListener("blur", () => finishPlayPress());
  for (const type of ["pointerdown", "pointerup", "click", "dblclick", "keydown", "keyup", "wheel"]) {
    artwork.addEventListener(type, (event) => {
      if (!shown || !sendInteraction) return;
      if (event.type === "keydown" && (event.key === "Tab" || event.key === "Escape")) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const action = canvasAction(event.target);
      if (!action) return;
      if (action.kind === "play") {
        if (event.type === "pointerdown" && event.button === 0 && event.isPrimary !== false &&
            startPlayPress(action.key, { pointerId: event.pointerId })) {
          if (event.isTrusted) artwork.setPointerCapture(event.pointerId);
        } else if (event.type === "keydown" && !event.repeat && ["Enter", " "].includes(event.key)) {
          startPlayPress(action.key, { keyboard: event.key });
        } else if (event.type === "click" && event.button === 0 && event.detail === 0) {
          interact(action);
        }
      } else if (event.type === "click" && event.button === 0 || event.type === "keyup" && ["Enter", " "].includes(event.key)) {
        interact(action);
      }
    }, { capture: true, passive: false });
  }
  overlay.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      showOwn();
    }
  });
  return {
    update, refresh: () => refresh(), showOwn, interact,
    followedCanvas: () => followed && { id: followed.id, svg: shown?.mount.firstElementChild, viewport: frame },
  };
}

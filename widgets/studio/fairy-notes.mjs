import { browserUUID } from "./fairy-uuid.mjs";
import { t } from "./fairy-i18n.mjs";

let popoverCount = 0;

export function installCanvasNotes({ viewport, scene, stage = () => scene.querySelector(":scope > svg"), context, request, showDialog, onLayout }) {
  const document = viewport.ownerDocument;
  let records = [];
  let contextKey, painted, anchor, openId, restoringFocus;
  let epoch = 0;
  const markers = new Map();
  const layer = document.createElement("div");
  layer.className = "canvas-note-layer";
  layer.setAttribute("role", "group");
  layer.setAttribute("aria-label", t("Tuval notları", "Canvas notes"));
  const popup = document.createElement("div");
  popup.className = "canvas-note-popover";
  popup.hidden = true;
  popup.id = "canvas-note-popover-" + ++popoverCount;
  const header = document.createElement("div");
  header.className = "canvas-note-heading";
  const author = document.createElement("strong");
  const revise = document.createElement("button");
  revise.type = "button";
  revise.className = "button quiet";
  revise.textContent = t("Düzenle", "Edit");
  const dismiss = document.createElement("button");
  dismiss.type = "button";
  dismiss.className = "icon-button canvas-note-close";
  dismiss.textContent = "×";
  dismiss.title = t("Notu kapat", "Close note");
  dismiss.setAttribute("aria-label", dismiss.title);
  const message = document.createElement("div");
  message.className = "canvas-note-text";
  header.append(author, revise, dismiss);
  popup.append(header, message);
  document.body.append(popup);
  const noteAuthor = (note) => note.author || t("Yerel kullanıcı", "Local user");
  const noteTarget = "[data-fairy-note-id], [data-fairy-object-id]";

  function hide() {
    anchor?.removeAttribute("aria-describedby");
    anchor = undefined;
    popup.hidden = true;
  }

  function close(restore = false) {
    const marker = markers.get(openId)?.marker;
    openId = undefined;
    marker?.setAttribute("aria-expanded", "false");
    hide();
    if (restore) {
      restoringFocus = true;
      marker?.focus({ preventScroll: true });
      restoringFocus = false;
    }
  }
  dismiss.addEventListener("click", () => close(true));
  revise.addEventListener("click", () => {
    const active = context();
    const note = markers.get(openId)?.note;
    if (active?.key === contextKey && !active.readOnly && note) edit(active, note);
  });
  popup.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    close(true);
  });

  function placePopup() {
    if (!anchor?.isConnected || popup.hidden) return;
    const bounds = anchor.getBoundingClientRect();
    const frame = viewport.getBoundingClientRect();
    popup.style.maxWidth = Math.max(1, Math.min(340, frame.width - 16)) + "px";
    popup.style.maxHeight = Math.max(1, frame.height - 16) + "px";
    const x = Math.max(frame.left + 8, Math.min(bounds.left, frame.right - popup.offsetWidth - 8));
    const above = bounds.top - popup.offsetHeight - 8;
    const y = above >= frame.top + 8 ? above : bounds.bottom + 8;
    popup.style.left = x + "px";
    popup.style.top = Math.max(frame.top + 8, Math.min(y, frame.bottom - popup.offsetHeight - 8)) + "px";
  }

  function objectFrame(object) {
    const size = object?.getAttribute("data-fairy-note-size")?.split(",");
    const hit = size ? null : object?.querySelector(":scope > [data-fairy-hit]");
    const width = Number(size?.[0] ?? hit?.getAttribute("width"));
    const height = Number(size?.[1] ?? hit?.getAttribute("height"));
    const transform = object?.getScreenCTM();
    return width > 0 && height > 0 && transform ? { width, height, transform } : null;
  }

  function screenPoint(note, stage, transform) {
    if (note.anchor) {
      const id = CSS.escape(note.anchor.id);
      const frame = objectFrame(stage.querySelector(`[data-fairy-note-id="${id}"], [data-fairy-object-id="${id}"]`));
      if (frame) return new DOMPoint(note.anchor.x * frame.width, note.anchor.y * frame.height).matrixTransform(frame.transform);
    }
    return new DOMPoint(note.x, note.y).matrixTransform(transform);
  }

  function pointerAnchor(stage, target, pointer) {
    for (let object = target.closest?.(noteTarget); object && stage.contains(object); object = object.parentElement?.closest(noteTarget)) {
      const frame = objectFrame(object);
      const id = object.getAttribute("data-fairy-note-id") ?? object.getAttribute("data-fairy-object-id");
      if (!frame || !id || id.length > 256) continue;
      const local = pointer.matrixTransform(frame.transform.inverse());
      const x = local.x / frame.width, y = local.y / frame.height;
      if ([x, y].every((axis) => axis >= 0 && axis <= 1)) return { id, x, y };
    }
  }

  function position() {
    if (!layer.isConnected || !markers.size) return;
    const svg = stage();
    const transform = svg?.getScreenCTM();
    if (!transform) return;
    const origin = layer.getBoundingClientRect();
    const positions = [...markers.values()].map(({ marker, note }) => ({ marker, point: screenPoint(note, svg, transform) }));
    for (const { marker, point: { x, y } } of positions) {
      marker.style.left = x - origin.left + "px";
      marker.style.top = y - origin.top + "px";
    }
    placePopup();
  }

  function show(marker, note, pinned = false) {
    if (!pinned && (openId || restoringFocus)) return;
    if (openId && openId !== note.id) markers.get(openId)?.marker.setAttribute("aria-expanded", "false");
    anchor?.removeAttribute("aria-describedby");
    anchor = marker;
    openId = pinned ? note.id : undefined;
    marker.setAttribute("aria-expanded", String(pinned));
    if (!pinned) marker.setAttribute("aria-describedby", popup.id);
    popup.setAttribute("role", pinned ? "dialog" : "tooltip");
    popup.toggleAttribute("data-open", pinned);
    popup.setAttribute("aria-label", t("Tuval notu", "Canvas note") + " · " + noteAuthor(note));
    author.textContent = noteAuthor(note);
    revise.hidden = !pinned || context()?.readOnly;
    dismiss.hidden = !pinned;
    message.textContent = !pinned && note.text.length > 240 ? note.text.slice(0, 240) + "…" : note.text;
    popup.hidden = false;
    placePopup();
  }

  function makeMarker(note) {
    const marker = document.createElement("button");
    const name = noteAuthor(note);
    marker.type = "button";
    marker.className = "canvas-note-marker";
    marker.dataset.canvasNote = note.id;
    marker.setAttribute("aria-label", t("Tuval notu", "Canvas note") + " · " + name);
    marker.setAttribute("aria-controls", popup.id);
    marker.setAttribute("aria-expanded", "false");
    const initials = document.createElement("span");
    initials.textContent = name.trim().split(/\s+/u).slice(0, 2).map((part) => [...part][0]).join("").toLocaleUpperCase();
    initials.setAttribute("aria-hidden", "true");
    marker.append(initials);
    const avatar = typeof note.avatarUrl === "string" && URL.parse(note.avatarUrl);
    if (avatar && ["http:", "https:"].includes(avatar.protocol) && !avatar.username && !avatar.password) {
      const img = document.createElement("img");
      img.alt = "";
      img.referrerPolicy = "no-referrer";
      img.addEventListener("load", () => { initials.hidden = true; }, { once: true });
      img.addEventListener("error", () => { img.remove(); initials.hidden = false; }, { once: true });
      img.src = avatar.href;
      marker.append(img);
    }
    const endPreview = () => { if (!openId && anchor === marker) hide(); };
    marker.addEventListener("pointerenter", () => show(marker, note));
    marker.addEventListener("pointerleave", endPreview);
    marker.addEventListener("focus", () => { if (marker.matches(":focus-visible")) show(marker, note); });
    marker.addEventListener("blur", endPreview);
    marker.addEventListener("click", (event) => {
      event.stopPropagation();
      show(marker, note, true);
      dismiss.focus({ preventScroll: true });
    });
    return marker;
  }

  function paint() {
    const active = context();
    if (!stage() || !active?.visible || active.key !== contextKey || !records.length) {
      close();
      layer.remove();
      return;
    }
    if (!layer.isConnected) scene.append(layer);
    if (painted !== records) {
      painted = records;
      layer.replaceChildren();
      markers.clear();
      for (const note of records) {
        const marker = makeMarker(note);
        markers.set(note.id, { marker, note });
        layer.append(marker);
      }
      const reopened = markers.get(openId);
      if (reopened) show(reopened.marker, reopened.note, true); else close();
    }
    position();
  }

  function insets([width, height]) {
    const bounds = [0, 0, 0, 0];
    const active = context();
    if (!active?.visible || active.key !== contextKey) return bounds;
    const svg = records.some((note) => note.anchor) ? stage() : undefined;
    const transform = svg?.getScreenCTM(), inverse = transform?.inverse();
    for (const note of records) {
      const { x, y } = note.anchor && inverse ? screenPoint(note, svg, transform).matrixTransform(inverse) : note;
      [-y, x - width, y - height, -x].forEach((extent, side) => { bounds[side] = Math.max(bounds[side], extent); });
    }
    return bounds;
  }

  async function refresh() {
    const active = context();
    const requestId = ++epoch;
    if (active?.key !== contextKey) {
      contextKey = active?.key;
      records = [];
      close();
      onLayout();
    }
    if (!active) return;
    try {
      const result = await (await request(active.url)).json();
      if (requestId === epoch && context()?.key === active.key && JSON.stringify(records) !== JSON.stringify(result.notes)) {
        records = result.notes;
        if (context()?.visible) onLayout();
      }
    } catch {}
  }

  function edit(active, note) {
    close();
    const form = document.createElement("form");
    form.className = "canvas-note-form";
    const input = document.createElement("textarea");
    input.className = "field-input";
    input.required = true;
    input.maxLength = 2000;
    input.value = note.text || "";
    input.setAttribute("aria-label", t("Not metni", "Note text"));
    const error = document.createElement("p");
    error.className = "error";
    error.setAttribute("role", "status");
    const actions = document.createElement("div");
    actions.className = "dialog-actions";
    const submit = document.createElement("button");
    submit.className = "button primary";
    submit.type = "submit";
    submit.textContent = t("Notu kaydet", "Save note");
    actions.append(submit);
    let remove;
    if (note.text) {
      remove = document.createElement("button");
      remove.className = "button secondary";
      remove.type = "button";
      remove.textContent = t("Notu sil", "Delete note");
      remove.addEventListener("click", () => void persist(true));
      actions.prepend(remove);
    }
    form.append(input, error, actions);
    const id = note.id || browserUUID();
    async function persist(deleting = false) {
      submit.disabled = true;
      if (remove) remove.disabled = true;
      const writeEpoch = ++epoch;
      try {
        const url = deleting ? active.url + "&" + new URLSearchParams({ note: id }) : active.url;
        const payload = deleting ? { method: "DELETE" } :
          { method: "POST", body: JSON.stringify({ id, x: note.x, y: note.y, text: input.value, anchor: note.anchor }) };
        const result = await (await request(url, payload)).json();
        if (context()?.key === active.key) {
          if (writeEpoch === epoch) {
            contextKey = active.key;
            records = result.notes;
            onLayout();
          } else void refresh();
        }
        form.closest("dialog")?.close();
      } catch (cause) {
        const fallback = deleting
          ? t("Not silinemedi.", "Could not delete the note.")
          : t("Not kaydedilemedi.", "Could not save the note.");
        error.textContent = cause instanceof TypeError ? fallback : cause?.message || fallback;
      } finally {
        submit.disabled = false;
        if (remove) remove.disabled = false;
      }
    }
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      void persist();
    });
    showDialog(note.text ? t("Tuval notu", "Canvas note") : t("Tuvale not ekle", "Add canvas note"), [form]);
    input.focus();
  }

  viewport.addEventListener("contextmenu", (event) => {
    const svg = stage(), active = context();
    if (!svg || !active?.visible || active.readOnly) return;
    const marker = event.target.closest?.("[data-canvas-note]");
    const existing = marker && records.find((note) => note.id === marker.dataset.canvasNote);
    if (existing) {
      event.preventDefault();
      edit(active, existing);
      return;
    }
    const transform = svg.getScreenCTM();
    if (!transform) return;
    const pointer = new DOMPoint(event.clientX, event.clientY);
    const { x, y } = pointer.matrixTransform(transform.inverse());
    if (![x, y].every(Number.isFinite)) return;
    event.preventDefault();
    edit(active, { x: Number(x.toFixed(2)), y: Number(y.toFixed(2)), anchor: pointerAnchor(svg, event.target, pointer) });
  });
  viewport.addEventListener("scroll", () => { if (openId) placePopup(); else hide(); });
  return { refresh, paint, position, insets, close };
}

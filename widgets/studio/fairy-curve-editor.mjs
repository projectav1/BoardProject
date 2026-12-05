import { readCurveKnots, sampleCurveKnots, writeCurveKnots } from "./fairy-curve.mjs";
import { fieldChoices } from "./fairy-fields.mjs";
import { t } from "./fairy-i18n.mjs";
import { sampleEasing } from "./fairy-transition.mjs";

const svgNS = "http://www.w3.org/2000/svg";
const plotWidth = 540, plotHeight = 330, inset = 29;
const middle = ([ax, ay], [bx, by]) => [(ax + bx) / 2, (ay + by) / 2];
const copyKnots = knots => knots.map(knot => ({ ...knot, position: [...knot.position], controls: [...knot.controls] }));

function viewport(knots, ease, reference) {
  const points = knots.flatMap(({ position, controls }, index) => index === knots.length - 1 ? [position] :
    [position, ...Array.from({ length: controls.length / 2 }, (_, handle) => controls.slice(handle * 2, handle * 2 + 2))]);
  if (ease || !points.length) points.push([0, 0], [1, 1]);
  points.push(...reference);
  const x = points.map(point => point[0]), y = points.map(point => point[1]);
  const left = Math.min(...x), top = Math.min(...y), right = Math.max(...x), bottom = Math.max(...y);
  const size = Math.max(right - left, bottom - top, ease ? 1 : 10);
  const horizontal = Math.max(right - left, size / 12), vertical = Math.max(bottom - top, size / 12);
  const scale = Math.min((plotWidth - inset * 2) / horizontal, (plotHeight - inset * 2) / vertical);
  const center = [(left + right) / 2, (top + bottom) / 2];
  const direction = ease ? -1 : 1;
  return {
    toPlot: ([x, y]) => [plotWidth / 2 + (x - center[0]) * scale, plotHeight / 2 + (y - center[1]) * scale * direction],
    fromPlot: ([x, y]) => [center[0] + (x - plotWidth / 2) / scale, center[1] + (y - plotHeight / 2) / scale * direction],
  };
}

function splitKnot(knots, index) {
  const knot = knots[index], next = knots[index + 1];
  const from = knot.position, to = next.position;
  const created = { type: knot.type, position: middle(from, to), controls: [], smooth: false };
  if (knot.type === 1) {
    const left = middle(from, knot.controls), right = middle(knot.controls, to);
    created.position = middle(left, right);
    knot.controls = left;
    created.controls = right;
  } else if (knot.type === 2) {
    const outgoing = knot.controls.slice(0, 2), incoming = knot.controls.slice(2, 4);
    const a = middle(from, outgoing), b = middle(outgoing, incoming), c = middle(incoming, to);
    const left = middle(a, b), right = middle(b, c);
    created.position = middle(left, right);
    knot.controls = [...a, ...left];
    created.controls = [...right, ...c];
    created.smooth = true;
  }
  return created;
}

export function openCurveEditor({ value, kind, title, canEdit, onSave, seed, element, button }) {
  const original = typeof value === "string" && value.trim() ? value : undefined;
  const parsed = readCurveKnots(original ?? seed);
  let knots = parsed ?? [];
  const initial = parsed && writeCurveKnots(parsed);
  const ease = kind === "ease";
  const allowed = () => Boolean(typeof canEdit === "function" ? canEdit() : canEdit);
  const modal = element("dialog", "curve-editor-dialog");
  const doc = modal.ownerDocument;
  const restoreFocus = doc.activeElement;
  let selected = 0, focusPart = "point", saving = false, drag;
  let reference = [], projection = viewport(knots, ease, reference);
  const fit = () => { projection = viewport(knots, ease, reference); };
  const editable = () => Boolean(initial && allowed() && !saving);
  const endpoint = index => index === 0 || index === knots.length - 1;
  const positionAllowed = index => index !== 0 && (!ease || !endpoint(index));
  const canRemove = () => knots.length > 2 && positionAllowed(selected);

  const heading = element("h2", "", title);
  modal.setAttribute("aria-label", title);
  const header = element("header", "dialog-header");
  const close = button(t("Kapat", "Close"), dismiss, "close", "icon");
  header.append(heading, close);
  const body = element("div", "dialog-body curve-editor-body");
  const workbench = element("div", "curve-editor-workbench");
  const graph = doc.createElementNS(svgNS, "svg");
  graph.setAttribute("class", "curve-editor-plot");
  graph.setAttribute("viewBox", `0 0 ${plotWidth} ${plotHeight}`);
  graph.setAttribute("tabindex", "0");
  graph.setAttribute("role", "group");
  graph.setAttribute("aria-label", ease ? t("Easing eğrisi", "Easing curve") : t("Hareket yolu", "Motion path"));
  const detail = element("div", "curve-editor-properties");
  const knotSelect = element("select", "field-input");
  const smooth = element("input");
  smooth.type = "checkbox";
  const field = (label, input) => {
    const wrapper = element("label", "dialog-field");
    input.setAttribute("aria-label", label);
    wrapper.append(element("span", "", label), input);
    return wrapper;
  };
  const knotField = field(t("Düğüm", "Knot"), knotSelect);
  const referenceSelect = element("select", "field-input");
  const referenceField = field(t("Referans eğri", "Reference curve"), referenceSelect);
  if (ease) {
    const options = fieldChoices({ tag: "item", attrs: {} }, "ease", { parent: { tag: "transition" } });
    for (const [value, label] of [["", t("Yok", "None")], ...options.filter(([key]) => key !== "Custom")]) {
      const option = element("option", "", label);
      option.value = value;
      referenceSelect.append(option);
    }
    referenceSelect.addEventListener("change", () => {
      const name = referenceSelect.value;
      reference = name ? Array.from({ length: 81 }, (_, index) => [index / 80, sampleEasing(index / 80, { ease: name })]) : [];
      fit();
      paintGraph();
    });
  }
  const smoothField = element("label", "curve-editor-smooth");
  smoothField.append(smooth, element("span", "", t("Kolları aynı doğrultuda tut", "Align control handles")));
  const pointFields = new Map();
  const pointLabels = [
    ["point", t("Konum", "Position")], ["in", t("Giriş kolu", "Incoming handle")],
    ["out", t("Çıkış kolu", "Outgoing handle")], ["quadratic", t("Kontrol noktası", "Control point")],
  ];
  for (const [part, name] of pointLabels) {
    const wrap = element("div", "curve-editor-coordinate");
    const axes = [];
    const fields = ["X", "Y"].map((axis, index) => {
      const input = element("input", "field-input");
      input.type = "number";
      input.step = "any";
      input.setAttribute("aria-label", `${name} ${axis}`);
      input.addEventListener("change", () => {
        const point = pointFor(selected, part);
        if (point && input.value.trim() && Number.isFinite(Number(input.value))) {
          point[index] = Number(input.value);
          changePoint(selected, part, point, true);
        }
        paint();
      });
      const labelled = element("label", "curve-editor-axis");
      labelled.append(element("span", "", axis), input);
      axes.push(labelled);
      return input;
    });
    wrap.append(element("span", "", name), ...axes);
    pointFields.set(part, { wrap, fields });
  }
  const actions = element("div", "curve-editor-point-actions");
  const add = button(t("Ekle", "Add knot"), insert, "plus", "secondary");
  const remove = button(t("Sil", "Remove knot"), removeKnot, "delete", "quiet");
  actions.append(add, remove);
  detail.append(knotField, ...[...pointFields.values()].map(({ wrap }) => wrap), smoothField, actions);
  if (ease) detail.append(referenceField);
  workbench.append(graph, detail);
  const footer = element("div", "dialog-actions curve-editor-footer");
  const status = element("p", "curve-editor-status");
  status.setAttribute("role", "status");
  const cancel = button(allowed() ? t("İptal", "Cancel") : t("Kapat", "Close"), dismiss, null, "quiet");
  const save = button(t("Kaydet", "Save"), commit, "save", "primary");
  footer.append(status, cancel, save);
  body.append(workbench, footer);
  modal.append(header, body);

  function pointFor(index, part) {
    const current = knots[index];
    if (part === "point") return current ? [...current.position] : undefined;
    if (part === "in") return knots[index - 1]?.type === 2 ? knots[index - 1].controls.slice(2, 4) : undefined;
    if (index >= knots.length - 1) return;
    if (part === "out" && current?.type === 2 || part === "quadratic" && current?.type === 1) return current.controls.slice(0, 2);
  }

  function changePoint(index, part, position, fitView = false) {
    if (!editable() || !pointFor(index, part) || part === "point" && !positionAllowed(index)) return;
    const knot = knots[index], previous = knots[index - 1];
    if (part === "point") {
      const delta = position.map((value, axis) => value - knot.position[axis]);
      if (knot.type === 2 && index < knots.length - 1) knot.controls.splice(0, 2, ...knot.controls.slice(0, 2).map((value, axis) => value + delta[axis]));
      if (previous?.type === 2) previous.controls.splice(2, 2, ...previous.controls.slice(2).map((value, axis) => value + delta[axis]));
      knot.position = position;
    } else {
      const incoming = part === "in";
      (incoming ? previous : knot).controls.splice(incoming ? 2 : 0, 2, ...position);
      if (part !== "quadratic" && knot.smooth) {
        const opposite = pointFor(index, incoming ? "out" : "in");
        const delta = position.map((value, axis) => value - knot.position[axis]);
        const length = Math.hypot(...delta);
        if (opposite && length) {
          const distance = Math.hypot(...opposite.map((value, axis) => value - knot.position[axis]));
          const aligned = knot.position.map((value, axis) => value - delta[axis] * distance / length);
          (incoming ? knot : previous).controls.splice(incoming ? 0 : 2, 2, ...aligned);
        }
      }
    }
    if (fitView) fit();
    paint();
  }

  function insert() {
    if (!editable()) return;
    const index = Math.min(selected, knots.length - 2);
    const next = knots[index + 1].position;
    const knot = splitKnot(knots, index);
    if (ease && knot.type !== 2) {
      const control = knot.type === 1 ? knot.controls : middle(knot.position, next);
      const from = knot.position.map((value, axis) => value + (control[axis] - value) * 2 / 3);
      const to = next.map((value, axis) => value + (control[axis] - value) * 2 / 3);
      knot.type = 2;
      knot.controls = [...from, ...to];
      knot.smooth = true;
    }
    knots.splice(index + 1, 0, knot);
    selected = index + 1;
    focusPart = "point";
    fit();
    paint(true);
  }

  function removeKnot() {
    if (!editable() || !canRemove()) return;
    const previous = knots[selected - 1], current = knots[selected];
    if (previous?.type === 2 && current.type === 2 && selected < knots.length - 1) previous.controls.splice(2, 2, ...current.controls.slice(2));
    knots.splice(selected, 1);
    selected = Math.min(selected, knots.length - 1);
    focusPart = "point";
    fit();
    paint(true);
  }

  function svg(tag, attributes) {
    const node = doc.createElementNS(svgNS, tag);
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    return node;
  }

  function paintGraph() {
    const nodes = [];
    for (let x = inset; x < plotWidth; x += 30) nodes.push(svg("line", { x1: x, y1: 0, x2: x, y2: plotHeight, class: "curve-editor-grid" }));
    for (let y = inset; y < plotHeight; y += 30) nodes.push(svg("line", { x1: 0, y1: y, x2: plotWidth, y2: y, class: "curve-editor-grid" }));
    if (ease) {
      const [ax, ay] = projection.toPlot([0, 0]), [bx, by] = projection.toPlot([1, 1]);
      nodes.push(svg("rect", { x: ax, y: by, width: bx - ax, height: ay - by, class: "curve-editor-domain" }));
    }
    if (reference.length) nodes.push(svg("polyline", { points: reference.map(point => projection.toPlot(point).join(",")).join(" "), class: "curve-editor-reference" }));
    const samples = sampleCurveKnots(knots, Math.max(80, knots.length * 20));
    if (samples.length) nodes.push(svg("polyline", { points: samples.map(point => projection.toPlot(point).join(",")).join(" "), class: "curve-editor-line" }));
    const marker = (point, index, part, classes) => {
      const [cx, cy] = projection.toPlot(point);
      const active = index === selected && part === focusPart;
      nodes.push(svg("circle", { cx, cy, r: part === "point" ? 6 : 4.5,
        "data-curve-marker": part, "data-curve-index": index,
        ...(part === "point" && !positionAllowed(index) && { "data-locked": "" }), class: classes + (active ? " is-selected" : "") }));
    };
    for (const [part] of pointLabels.slice(1)) {
      const handle = pointFor(selected, part);
      if (!handle) continue;
      const [x1, y1] = projection.toPlot(knots[selected].position), [x2, y2] = projection.toPlot(handle);
      nodes.push(svg("line", { x1, y1, x2, y2, class: "curve-editor-handle-line" }));
      if (part === "quadratic") {
        const [toX, toY] = projection.toPlot(knots[selected + 1].position);
        nodes.push(svg("line", { x1: toX, y1: toY, x2, y2, class: "curve-editor-handle-line" }));
      }
      marker(handle, selected, part, "curve-editor-handle");
    }
    knots.forEach((knot, index) => marker(knot.position, index, "point", "curve-editor-knot"));
    graph.replaceChildren(...nodes);
  }

  function paint(rerenderKnots = false) {
    paintGraph();
    const canChange = editable(), knot = knots[selected];
    if (rerenderKnots) knotSelect.replaceChildren(...knots.map((_, index) => {
      const option = element("option", "", String(index + 1));
      option.value = String(index);
      return option;
    }));
    knotSelect.value = knot ? String(selected) : "";
    knotSelect.disabled = !knot;
    smoothField.hidden = knot?.type !== 2 || !pointFor(selected, "out") || !pointFor(selected, "in");
    smooth.checked = Boolean(knot?.smooth);
    smooth.disabled = !canChange;
    for (const [part, { wrap, fields }] of pointFields) {
      const point = pointFor(selected, part);
      wrap.hidden = !point;
      fields.forEach((input, axis) => {
        input.value = point ? String(point[axis]) : "";
        input.readOnly = !canChange || part === "point" && !positionAllowed(selected);
      });
    }
    add.disabled = !canChange;
    remove.disabled = !canChange || !canRemove();
    actions.hidden = !allowed();
    graph.toggleAttribute("data-editable", canChange);
    save.hidden = !allowed() && !saving;
    save.disabled = !canChange;
    cancel.disabled = saving;
    close.disabled = saving;
  }

  function select(index, part = "point") {
    selected = index;
    focusPart = part;
    paint();
  }

  function eventPosition(event) {
    const matrix = graph.getScreenCTM?.();
    if (matrix?.inverse) {
      const { a, b, c, d, e, f } = matrix.inverse();
      return projection.fromPlot([a * event.clientX + c * event.clientY + e, b * event.clientX + d * event.clientY + f]);
    }
    const { left, top, width, height } = graph.getBoundingClientRect();
    const scale = Math.min(width / plotWidth, height / plotHeight);
    return projection.fromPlot([(event.clientX - left - (width - plotWidth * scale) / 2) / scale,
      (event.clientY - top - (height - plotHeight * scale) / 2) / scale]);
  }

  function clearDrag(rollback = false) {
    if (!drag) return;
    const previous = drag;
    drag = undefined;
    if (rollback) knots = previous.knots;
    if (graph.hasPointerCapture?.(previous.pointer)) graph.releasePointerCapture(previous.pointer);
    fit();
    paint();
  }

  function dismiss() {
    if (saving) return;
    if (typeof modal.close === "function") modal.close();
    else finish();
  }

  function finish() {
    modal.remove();
    if (restoreFocus?.isConnected) restoreFocus.focus({ preventScroll: true });
  }

  async function commit() {
    if (saving || !initial) return;
    if (!allowed()) {
      status.textContent = t("Eğri artık düzenlenemiyor.", "The curve is no longer editable.");
      paint();
      return;
    }
    for (const { fields } of pointFields.values()) {
      if (fields.includes(doc.activeElement)) doc.activeElement.blur();
    }
    if (drag) clearDrag();
    const serialized = writeCurveKnots(knots);
    if (!serialized) return;
    saving = true;
    paint();
    try {
      const result = await onSave(original && serialized === initial ? original : serialized);
      saving = false;
      if (result !== false) dismiss();
      else status.textContent = t("Eğri kaydedilemedi. Açık taslak korunuyor.", "The curve could not be saved. Your draft is still open.");
    } catch (error) {
      status.textContent = error.message ?? String(error);
    } finally {
      saving = false;
      if (modal.isConnected) paint();
    }
  }

  knotSelect.addEventListener("change", () => select(Number(knotSelect.value)));
  smooth.addEventListener("change", () => {
    if (!editable() || !pointFor(selected, "out") || !pointFor(selected, "in")) return;
    knots[selected].smooth = smooth.checked;
    if (smooth.checked) changePoint(selected, "out", pointFor(selected, "out"), true);
    paint();
  });
  graph.addEventListener("pointerdown", event => {
    if (event.button !== 0 || event.isPrimary === false || drag) return;
    const part = event.target.getAttribute?.("data-curve-marker");
    if (!part) return;
    const index = Number(event.target.getAttribute("data-curve-index"));
    graph.focus({ preventScroll: true });
    select(index, part);
    if (!editable() || part === "point" && !positionAllowed(index)) return;
    event.preventDefault();
    drag = { pointer: event.pointerId, origin: eventPosition(event), position: pointFor(index, part), knots: copyKnots(knots) };
    graph.setPointerCapture?.(event.pointerId);
  });
  graph.addEventListener("pointermove", event => {
    if (drag?.pointer !== event.pointerId) return;
    const position = eventPosition(event).map((value, axis) => value - drag.origin[axis] + drag.position[axis]);
    if (!position.every(Number.isFinite)) return;
    const precision = ease ? 10000 : 100;
    changePoint(selected, focusPart, position.map(value => Math.round(value * precision) / precision));
  });
  graph.addEventListener("pointerup", event => { if (drag?.pointer === event.pointerId) clearDrag(); });
  graph.addEventListener("pointercancel", event => { if (drag?.pointer === event.pointerId) clearDrag(true); });
  graph.addEventListener("lostpointercapture", event => { if (drag?.pointer === event.pointerId) clearDrag(true); });
  graph.addEventListener("keydown", event => {
    if (!editable() || event.ctrlKey || event.metaKey || event.altKey || drag) return;
    if (event.key === "Delete" && canRemove()) {
      event.preventDefault();
      removeKnot();
      return;
    }
    const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, ease ? 1 : -1], ArrowDown: [0, ease ? -1 : 1] }[event.key];
    const point = pointFor(selected, focusPart);
    if (!direction || !point) return;
    const step = (event.shiftKey ? 10 : 1) * (ease ? .01 : 1);
    event.preventDefault();
    changePoint(selected, focusPart, point.map((value, axis) => value + direction[axis] * step), true);
  });
  modal.addEventListener("keydown", event => {
    if (event.key === "Escape" && drag) {
      event.preventDefault();
      clearDrag(true);
    }
    if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "s") {
      event.preventDefault();
      if (!event.repeat) void commit();
    }
  });
  modal.addEventListener("cancel", event => {
    if (saving || drag) event.preventDefault();
    if (drag) clearDrag(true);
  });
  modal.addEventListener("close", finish, { once: true });
  if (!initial) status.textContent = t("Eğri verisi okunamadı.", "The curve data could not be read.");
  doc.body.append(modal);
  paint(true);
  if (typeof modal.showModal === "function") modal.showModal();
  else modal.setAttribute("open", "");
  return modal;
}

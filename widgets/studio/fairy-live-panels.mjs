import { browserUUID } from "./fairy-uuid.mjs";
import { t } from "./fairy-i18n.mjs";
import { validPanelPopupCursorKey } from "./fairy-cursor-controls.mjs";
import { freezeLivePanels, validLivePopupScroll } from "./fairy-live-scene.mjs";

const panes = {
  library: { root: "#packages-panel", scroller: ".component-list" },
  hierarchy: { root: ".hierarchy-panel", scroller: ".object-tree" },
  inspector: { root: "#right-panel", scroller: ".inspector" },
  tabs: { root: "#component-tabs" },
  states: { root: "#states-strip" },
};
const panelScrollers = Object.values(panes).map(({ scroller }) => scroller).filter(Boolean).join(", ");
const htmlTags = new Set("aside section nav div span h2 h3 h4 h5 p small strong em b i br dl dt dd ul ol li label output details summary button select option optgroup input textarea fieldset legend img kbd code pre a".split(" "));
const svgTags = new Set("svg g path circle rect line polyline polygon ellipse title desc use".split(" "));
const svgNS = "http://www.w3.org/2000/svg";
const svgAttributes = ["viewBox", "d", "points", "transform", "x", "y", "x1", "y1", "x2", "y2", "cx", "cy", "r", "rx", "ry",
  "width", "height", "fill", "fill-rule", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "stroke-dasharray"];
const inputTypes = new Set(["text", "search", "number", "color", "checkbox", "radio", "range"]);
const presentation = /^(?:(?:library|property|pivot|state|selection|asset|field|sidebar|row|tree|control|gear|relation|hierarchy|effect|size|rgb|tuple|project-card|inspector|editor-hidden|icon|panel-heading|color|source|raw|template|detail|warning|variable|inline|filter|empty-note|muted|selected|secondary|quiet|primary|button|preview-strip|right-panel|component-list|component-tab|object-tree|disclosure)(?:-[a-z0-9]+)*|notice|switch|focus|stack|error|badge|form-grid|tabs|component-tabs)$/;
const allowedData = ["data-fairy-type", "data-image-ready", "data-error", "data-open", "data-scrubbing", "data-active"];
const accessible = ["aria-label", "aria-hidden", "aria-pressed", "aria-expanded", "aria-checked", "aria-selected", "aria-current", "aria-valuemin",
  "aria-valuemax", "aria-valuenow", "aria-valuetext", "aria-orientation"];
const htmlCopyAttributes = [...accessible, ...allowedData, "role", "title", "hidden"];
const svgCopyAttributes = [...htmlCopyAttributes, ...svgAttributes];
const interactionKinds = new Set(["activate", "select", "edit-select", "filter", "scroll"]);
const tokenPattern = /^(?:view|edit)-[a-z0-9-]{1,70}$/;
const stateCursorPattern = /^state:0(?::\d{1,7}){1,12}:[a-z\d_-]{1,40}$/i;
const statePageControl = "button.state-page[data-preview-controller][data-controller-page]";
const cursorAttribute = "data-fairy-panel-cursor";
const partNames = new Set(["library-count", "warning-count"]);
const maxMarkup = 60000;
const maxPaneBytes = 120000;
const panelOverscan = 180;
const encoder = new TextEncoder();

export function validPanelCursorKey(key) {
  return typeof key === "string" && (tokenPattern.test(key) || stateCursorPattern.test(key));
}

function panelCursorKey(element, fallback) {
  if (element.matches(statePageControl)) {
    const { previewController, controllerPage } = element.dataset;
    const key = "state:" + previewController + ":" + controllerPage;
    if (stateCursorPattern.test(key)) return key;
  }
  return validPanelCursorKey(fallback) ? fallback : undefined;
}

export function panelCursorAt(region, element) {
  const control = element?.closest?.(statePageControl + ", [" + cursorAttribute + "]");
  if (!control || !region?.contains(control)) return;
  const key = panelCursorKey(control, control.getAttribute(cursorAttribute));
  if (key) return { key, control };
}

export function panelCursorControl(region, key) {
  if (!region || !validPanelCursorKey(key)) return;
  let control = region.querySelector('[' + cursorAttribute + '="' + key + '"]');
  if (!control && stateCursorPattern.test(key)) {
    const boundary = key.lastIndexOf(":");
    control = region.querySelector('button.state-page[data-preview-controller="' + key.slice(6, boundary) +
      '"][data-controller-page="' + key.slice(boundary + 1) + '"]');
  }
  if (!control) return;
  const scroller = control.closest(panelScrollers);
  return { control, viewport: scroller && region.contains(scroller) ? scroller : region };
}

export function panelPopupCursorAt(element) {
  const viewport = element?.closest?.(".fairy-live-select-popup");
  const area = viewport?.dataset.fairyPanelPopupArea;
  if (area !== "inspector" && area !== "library") return;
  const mirrored = viewport.dataset.fairyPanelPopupOrigin === "mirror";
  const row = element.closest("[data-fairy-panel-popup-index]");
  const key = row && "popup:" + viewport.dataset.fairyPanelPopup + ":" + row.dataset.fairyPanelPopupIndex;
  return { area, mirrored, viewport, ...(row && viewport.contains(row) && validPanelPopupCursorKey(key) && { key, control: row }) };
}

export function panelPopupCursorControl(region, key) {
  if (!region || !validPanelPopupCursorKey(key)) return;
  const boundary = key.lastIndexOf(":");
  const token = key.slice(6, boundary);
  const select = region.querySelector('[data-fairy-panel-cursor="' + token + '"]');
  if (!select) return;
  const viewport = region.ownerDocument.querySelector('.fairy-live-select-popup[data-fairy-panel-popup="' + token + '"]');
  if (!viewport || (viewport.dataset.fairyPanelPopupOrigin === "mirror") !== region.matches("[data-fairy-live-panel]")) return;
  const control = viewport.querySelector('[data-fairy-panel-popup-index="' + key.slice(boundary + 1) + '"]');
  if (control) return { control, viewport };
}

function svgValue(name, value) {
  if (name === "fill" || name === "stroke") {
    return /^(?:[a-z]+|#[\da-f]{3,8}|(?:rgb|hsl)a?\([\d.% ,+\-]+\))$/i.test(value);
  }
  if (name === "d") return /^[mlhvcsqtaz\d.e\s,+\-]+$/i.test(value);
  if (name === "transform") return /^(?:(?:matrix|translate|rotate|scale|skewX|skewY)\([\d.eE\s,+\-]+\)\s*)+$/.test(value);
  if (name === "fill-rule") return /^(?:evenodd|nonzero)$/.test(value);
  if (name === "stroke-linecap" || name === "stroke-linejoin") return /^(?:butt|round|square|arcs|bevel|miter|miter-clip)$/.test(value);
  return /^[\d.eE\s,%+\-]+$/.test(value) || name === "stroke-dasharray" && value === "none";
}

function classify(part, element) {
  if (element.matches("select:not([multiple])") && element.size < 2) {
    if (part === "inspector" && element.closest(".inspector")) return "edit-select";
    if (part === "library" && ["package-filter", "resource-kind", "library-view"].includes(element.id)) return "select";
  }
  if (element.matches("input[type=search]") && ["component-search", "node-search"].includes(element.id)) return "filter";
  if (element.matches("summary")) {
    if (part === "library" && element.parentElement?.matches(".library-folder") ||
        part === "hierarchy" && element.parentElement?.matches(".hierarchy-preview") ||
        part === "inspector" && element.closest(".inspector")) return "activate";
  }
  if (!element.matches("button")) return;
  if (part === "library" && (element.matches("#library-tabs > button[data-library-pane]") ||
      element.matches(".component-list .row-main") && /\.xml$/i.test(element.title))) return "activate";
  if (part === "hierarchy" && element.matches("#hierarchy-tabs > button[data-object-pane], #object-tree .row-main[data-key], #object-tree .disclosure, #object-tree [data-object-control=visible]")) return "activate";
  if (part === "inspector" && element.matches("#properties-tab, #validation-tab, .inspector button[data-shortcut=Enter]")) return "activate";
  if (part === "tabs" && element.matches(".component-tab-open")) return "activate";
  if (part === "states" && element.matches("button.state-page[data-controller-page]")) return "activate";
}

function imageAddress(value, document) {
  if (!value || value.length > 1800) return;
  try {
    const url = new URL(value, document.baseURI);
    const keys = [...url.searchParams.keys()];
    const path = url.searchParams.get("path");
    const direct = keys.length === 2 && /\.(?:png|jpe?g|gif|webp|bmp|svg|avif|ico)$/i.test(path);
    const tga = keys.length === 3 && url.searchParams.get("view") === "png" && /\.tga$/i.test(path);
    if (url.origin === document.location.origin && /^\/api\/workspaces\/[a-f\d-]{36}\/file$/i.test(url.pathname) &&
        (direct || tga) && keys.includes("path") && keys.includes("rev") && /^\d{1,12}$/.test(url.searchParams.get("rev")) &&
        /^assets(?:_[^/]+)?\//.test(path) && !path.split("/").some((part) => !part || part === "." || part === "..")) return url.pathname + url.search;
  } catch {}
}

function safeTree(source, document, { control, viewport, read = false, maxNodes = 900 } = {}) {
  let nodes = maxNodes, characters = maxMarkup;
  function copy(node, depth) {
    if (depth > 32 || --nodes < 0 || characters <= 0) return;
    if (node.nodeType === 3) {
      const text = node.data.slice(0, Math.min(2500, characters));
      characters -= text.length;
      return document.createTextNode(text);
    }
    if (node.nodeType !== 1 || node.matches(".panel-resize, .section-resize, [popover]")) return;
    const tag = node.localName;
    const svg = node.namespaceURI === svgNS;
    if (!(svg ? svgTags : htmlTags).has(tag)) return;
    const result = svg ? document.createElementNS(svgNS, tag) : document.createElement(tag);
    const classes = (node.getAttribute("class") || "").split(/\s+/).filter((name) => name.length <= 45 && (presentation.test(name) || name === "object-toggle"));
    if (classes.length) result.setAttribute("class", classes.join(" "));
    const objectControl = node.getAttribute("data-object-control");
    if (tag === "button" && ["visible", "locked"].includes(objectControl)) result.setAttribute("data-object-control", objectControl);
    for (const name of svg ? svgCopyAttributes : htmlCopyAttributes) {
      const value = node.getAttribute(name);
      if (value === null) continue;
      if (svg && svgAttributes.includes(name) && !svgValue(name, value)) continue;
      const clean = value.slice(0, svg ? 850 : 300);
      result.setAttribute(name, clean);
      characters -= clean.length;
    }
    for (const name of ["--depth", "--pivot-x", "--pivot-y"]) {
      const value = node.style?.getPropertyValue(name)?.trim();
      if (/^\d{1,3}(?:\.\d{1,3})?%?$/.test(value)) result.style.setProperty(name, value);
    }
    const staticPart = read ? node.getAttribute("data-fairy-panel-part") : node.id;
    if (partNames.has(staticPart)) result.dataset.fairyPanelPart = staticPart;
    if (node.hasAttribute("data-fairy-panel-gap")) {
      const height = Number(node.getAttribute("data-fairy-panel-gap"));
      if (tag === "div" && Number.isFinite(height) && height > 0) return spacer(height);
    }
    const binding = control?.(node) ?? (read ? {
      key: node.getAttribute("data-fairy-panel-key"), kind: node.getAttribute("data-fairy-panel-control"),
    } : null);
    const kind = interactionKinds.has(binding?.kind) && tokenPattern.test(binding.key) ? binding.kind : null;
    if (kind && (kind === "activate" && ["button", "summary"].includes(tag) ||
        ["select", "edit-select"].includes(kind) && tag === "select" || kind === "filter" && tag === "input" && node.type === "search" ||
        kind === "scroll" && tag === "div")) {
      result.dataset.fairyPanelKey = binding.key;
      result.dataset.fairyPanelControl = kind;
      if (read && kind === "scroll") result.tabIndex = 0;
      const cursor = kind !== "scroll" && (read ? node.getAttribute(cursorAttribute) : panelCursorKey(node, binding.key));
      if (validPanelCursorKey(cursor)) result.setAttribute(cursorAttribute, cursor);
    }
    if (["button", "input", "select", "textarea"].includes(tag) && !result.hasAttribute("aria-label")) {
      const caption = Array.from(node.labels ?? []).map((label) => label.textContent.trim()).join(" ");
      if (caption) result.setAttribute("aria-label", caption.slice(0, 250));
    }
    if (tag === "button") {
      result.type = "button";
      result.disabled = node.disabled;
      if (read && !kind) {
        result.tabIndex = -1;
        result.setAttribute("aria-disabled", "true");
      }
    }
    if (tag === "select") {
      const disabled = read ? node.hasAttribute("data-fairy-panel-native-disabled") || node.disabled : node.disabled;
      if (disabled) result.dataset.fairyPanelNativeDisabled = "";
      result.disabled = !read && disabled || !kind;
      if (node.selectedIndex < 0 || node.hasAttribute("data-fairy-panel-empty")) result.dataset.fairyPanelEmpty = "";
    }
    if (tag === "optgroup") { result.label = node.label.slice(0, 250); result.disabled = node.disabled; }
    if (tag === "option") {
      result.value = node.value.slice(0, 4096);
      result.defaultSelected = read ? node.hasAttribute("selected") : node.selected;
      result.disabled = node.disabled;
    }
    if (tag === "input") {
      if (!inputTypes.has(node.type)) return;
      result.type = node.type;
      result.defaultValue = node.value.slice(0, 4096);
      result.defaultChecked = node.checked;
      for (const name of ["placeholder", "min", "max", "step"]) {
        if (node.hasAttribute(name)) result.setAttribute(name, node.getAttribute(name).slice(0, 160));
      }
      if (kind === "filter") result.maxLength = 240;
      else if (["checkbox", "radio", "range", "color"].includes(node.type)) result.disabled = read || node.disabled;
      else result.readOnly = read || node.readOnly;
    }
    if (tag === "textarea") {
      result.readOnly = read || node.readOnly;
      result.textContent = node.value.slice(0, 4096);
      return result;
    }
    if (tag === "img") {
      const address = imageAddress(node.getAttribute("src"), document);
      if (!address) return;
      result.alt = node.alt.slice(0, 250);
      if (node.hasAttribute("width")) result.width = Math.min(240, node.width);
      if (node.hasAttribute("height")) result.height = Math.min(240, node.height);
      result.loading = "lazy";
      result.decoding = "async";
      result.src = address;
    }
    if (tag === "use") {
      const href = node.getAttribute("href");
      if (href !== "#atolye-active-canvas" && href !== "#atolye-followed-canvas") return;
      result.setAttribute("href", "#atolye-followed-canvas");
    }
    if (tag === "details") result.open = node.open;
    const windowed = viewport && (node === viewport.target || node.matches(".library-folder-items"));
    let gap = 0;
    for (const child of node.childNodes) {
      if (tag === "details" && !node.open && child.nodeType === 1 && child.localName !== "summary") continue;
      if (windowed && child.nodeType === 1) {
        let box = viewport.rects.get(child);
        if (!box) {
          box = child.getBoundingClientRect();
          viewport.rects.set(child, box);
        }
        const { top, bottom, height } = box;
        if (height && (bottom < viewport.top || top > viewport.bottom)) { gap += height; continue; }
      }
      if (gap) { result.append(spacer(gap)); gap = 0; }
      const next = copy(child, depth + 1);
      if (next) result.append(next);
      if (nodes < 0 || characters <= 0) break;
    }
    if (gap) result.append(spacer(gap));
    if (tag === "select" && result.hasAttribute("data-fairy-panel-empty")) result.selectedIndex = -1;
    return result;
  }
  function spacer(height) {
    const gap = document.createElement("div");
    gap.dataset.fairyPanelGap = String(Math.min(900000, Math.round(height)));
    gap.style.height = gap.dataset.fairyPanelGap + "px";
    gap.setAttribute("aria-hidden", "true");
    return gap;
  }
  const result = copy(source, 0);
  if (viewport) viewport.truncated = nodes < 0 || characters <= 0;
  return result;
}

export function installFairyLivePanels({ document, onPublish, onInteract, onLayout, onPopupLayout, canEdit = () => false }) {
  const win = document.defaultView;
  const workspace = document.getElementById("workspace");
  const libraryPanel = document.getElementById("left-panel");
  const inspectorPanel = document.getElementById("right-panel");
  const parts = new Map();
  const tokens = new WeakMap();
  const restoredScroll = new WeakMap();
  const salt = browserUUID(win.crypto).slice(0, 8);
  let nextToken = 0, menu, authorPopup, followedPopup, dismissedPopup, pendingOpen, searchTimer;
  let mirroredLayout;
  let measuredLayout;
  let capturedPanels;
  let presentedPanels;
  const panelOpen = new Map();
  const panelWidths = new Map();
  const sideOf = (name) => name === "library" || name === "hierarchy" ? "library" : name === "inspector" ? "inspector" : undefined;
  const sideOpen = (side, layout) => panelOpen.get(side) ?? layout?.[side + "Open"] ?? true;

  function dirty(part) {
    part.dirty = true;
    if (!part.mirror) onPublish?.();
  }

  function layoutChanged() {
    measuredLayout = undefined;
    onPublish?.();
  }

  const layoutObserver = new win.MutationObserver(layoutChanged);
  const layoutResize = win.ResizeObserver && new win.ResizeObserver(layoutChanged);
  if (workspace) layoutObserver.observe(workspace, { attributes: true, attributeFilter: ["style", "class"] });
  if (libraryPanel) layoutObserver.observe(libraryPanel, { attributes: true, attributeFilter: ["style"] });
  if (libraryPanel) layoutResize?.observe(libraryPanel, { box: "border-box" });
  if (inspectorPanel) layoutResize?.observe(inspectorPanel, { box: "border-box" });

  function layoutSnapshot() {
    if (!workspace || !libraryPanel || !inspectorPanel) return;
    if (measuredLayout) return measuredLayout;
    const { width: library, height } = libraryPanel.getBoundingClientRect();
    const { width: inspector } = inspectorPanel.getBoundingClientRect();
    const packages = height ? Math.min(100, (parts.get("library")?.source.getBoundingClientRect().height ?? 0) / height * 100) : 48;
    const layout = { library, inspector, packages, libraryOpen: library > 0, inspectorOpen: inspector > 0 };
    if (layoutResize) measuredLayout = layout;
    return layout;
  }

  function showLayout(layout) {
    if (!workspace || !libraryPanel) return;
    if (!layout || ![layout.library, layout.inspector, layout.packages].every((value) => Number.isFinite(value) && value >= 0) ||
        layout.library > 10000 || layout.inspector > 10000 || layout.packages > 100 ||
        typeof layout.libraryOpen !== "boolean" || typeof layout.inspectorOpen !== "boolean") layout = undefined;
    const key = layout && JSON.stringify([layout, [...panelOpen]]);
    if (key === mirroredLayout) return;
    mirroredLayout = key;
    measuredLayout = undefined;
    if (layout) {
      for (const side of ["library", "inspector"]) {
        if (layout[side] > 0) panelWidths.set(side, layout[side]);
        workspace.dataset[side === "library" ? "fairyLayoutLibrary" : "fairyLayoutInspector"] = sideOpen(side, layout) ? "open" : "closed";
        const width = panelWidths.get(side);
        if (width) workspace.style.setProperty("--live-" + side + "-width", width + "px");
        else workspace.style.removeProperty("--live-" + side + "-width");
      }
      libraryPanel.style.setProperty("--live-packages-height", layout.packages + "%");
    } else {
      delete workspace.dataset.fairyLayoutLibrary;
      delete workspace.dataset.fairyLayoutInspector;
      workspace.style.removeProperty("--live-library-width");
      workspace.style.removeProperty("--live-inspector-width");
      libraryPanel.style.removeProperty("--live-packages-height");
    }
    onLayout?.();
    return true;
  }

  function bind(part, element, kind) {
    if (!kind) return;
    let record = tokens.get(element);
    if (!record || record.kind !== kind) {
      const prefix = kind === "edit-select" ? "edit-" : "view-";
      record = { key: prefix + salt + "-" + (++nextToken).toString(36), kind, element, part };
      tokens.set(element, record);
    }
    const cursor = kind !== "scroll" && panelCursorKey(element, record.key);
    if (cursor && element.getAttribute(cursorAttribute) !== cursor) element.setAttribute(cursorAttribute, cursor);
    return record;
  }

  function controlKind(part, element) {
    return part.scroller && part.target === element ? "scroll" : classify(part.name, element);
  }

  for (const [name, settings] of Object.entries(panes)) {
    const source = document.querySelector(settings.root);
    if (!source) continue;
    const target = settings.scroller ? source.querySelector(settings.scroller) : source;
    const part = { name, source, target, scroller: settings.scroller, dirty: true, controls: new Map() };
    parts.set(name, part);
    if (name === "library") layoutResize?.observe(source, { box: "border-box" });
    const changed = () => dirty(part);
    const observer = new win.MutationObserver((entries) => {
      if (entries.some((entry) => !["data-fairy-panel-origin", cursorAttribute].includes(entry.attributeName))) changed();
    });
    observer.observe(source, { childList: true, subtree: true, attributes: true, characterData: true });
    source.addEventListener("input", changed, true);
    source.addEventListener("change", changed, true);
    source.addEventListener("toggle", changed, true);
    target?.addEventListener("scroll", () => {
      part.scrolled = true;
      if (!part.mirror) onPublish?.("scroll");
      if (menu) positionMenu();
    }, { passive: true });
    if (target && win.ResizeObserver) new win.ResizeObserver(changed).observe(target);
  }

  const scrollAt = (element) => element ? [Math.max(0, Math.round(element.scrollLeft)), Math.max(0, Math.round(element.scrollTop))] : [0, 0];
  function capture(part) {
    if ((!part.dirty && !part.scrolled) || (part.mirror && part.html !== undefined)) return;
    part.scrolled = false;
    part.scroll = scrollAt(part.target);
    // Keep half of the captured margin ahead of the viewer. Compare with the
    // last rebuilt window, so multiple small scrolls cannot drift past it.
    if (!part.dirty && (!part.scroller || part.windowTop !== undefined &&
        Math.abs(part.scroll[1] - part.windowTop) <= panelOverscan / 2)) return;
    part.windowTop = undefined;
    const box = part.scroller && part.target?.getBoundingClientRect();
    const viewport = box?.height ? { target: part.target, top: box.top - panelOverscan, bottom: box.bottom + panelOverscan, rects: new WeakMap() } : undefined;
    for (const maxNodes of [900, 420, 160, 64]) {
      const controls = new Map();
      const root = safeTree(part.source, document, { viewport, maxNodes, control(element) {
        const record = bind(part, element, controlKind(part, element));
        if (record) controls.set(record.key, record);
        return record;
      } });
      const html = root?.outerHTML;
      if (html && html.length <= maxMarkup && encoder.encode(html).length <= maxPaneBytes) {
        part.html = html;
        part.controls = controls;
        if (viewport && !viewport.truncated) part.windowTop = part.scroll[1];
        break;
      }
    }
    part.dirty = false;
  }

  function snapshot() {
    const output = {}, scroll = {};
    const layout = layoutSnapshot();
    if (layout) output.layout = layout;
    for (const [name, part] of parts) {
      capture(part);
      if (part.html !== undefined) output[name] = part.html;
      scroll[name] = (part.mirror ? part.ownScroll ?? part.scroll : part.scroll) ?? [0, 0];
    }
    if (authorPopup && [...parts.values()].some((part) => part.controls.get(authorPopup)?.element.isConnected)) {
      output.popup = authorPopup;
      if (menu.scrollAnchor) output.popupScroll = menu.scrollAnchor;
    }
    if (capturedPanels && capturedPanels.layout === layout && capturedPanels.popup === output.popup &&
        capturedPanels.popupScroll === output.popupScroll &&
        [...parts.keys()].every((name) => {
          const previous = capturedPanels.scroll[name];
          return capturedPanels[name] === output[name] && previous[0] === scroll[name][0] && previous[1] === scroll[name][1];
        })) return capturedPanels;
    if (parts.size) output.scroll = scroll;
    return capturedPanels = freezeLivePanels(output);
  }

  function mirrorAnchor(key) {
    if (!tokenPattern.test(key ?? "")) return;
    for (const part of parts.values()) {
      const anchor = part.mirror?.querySelector(`select[data-fairy-panel-key="${key}"]`);
      if (anchor) return anchor;
    }
  }

  function drop(part) {
    if (!part.mirror) return;
    win.clearTimeout(part.scrollTimer);
    win.clearTimeout(part.scrollEchoTimer);
    part.scrollTimer = part.scrollRequest = undefined;
    part.scrollEchoTimer = undefined;
    part.mirror.remove();
    part.mirror = undefined;
    part.mirrorHTML = undefined;
    part.receiver = part.mirrorScroll = part.scrollClamped = undefined;
    part.source.removeAttribute("data-fairy-panel-origin");
    part.source.inert = part.ownInert;
    if (part.ownScroll) part.target?.scrollTo(...part.ownScroll);
    part.ownScroll = undefined;
    dirty(part);
  }

  function restoreMirrorScroll(part) {
    win.clearTimeout(part.scrollEchoTimer);
    part.scrollEchoTimer = undefined;
    const { receiver, mirrorScroll } = part;
    if (!receiver || !mirrorScroll) return;
    const before = scrollAt(receiver);
    if (mirrorScroll.every((axis, index) => axis === before[index])) {
      part.scrollClamped = false;
      return;
    }
    receiver.scrollTo(...mirrorScroll);
    const after = scrollAt(receiver);
    part.scrollClamped = mirrorScroll.some((axis, index) => axis !== after[index]);
    if (after.some((axis, index) => axis !== before[index])) restoredScroll.set(receiver, after.join(","));
  }

  function show(payload) {
    if (!payload) return hide();
    presentedPanels = payload;
    const changedLayout = showLayout(payload.layout);
    if (menu?.origin === "author") closeMenu();
    let transferFocus, scrollUpdates;
    for (const [name, part] of parts) {
      const side = sideOf(name);
      if (side && !sideOpen(side, payload.layout)) { drop(part); continue; }
      const markup = payload[name];
      if (typeof markup !== "string" || markup.length > maxMarkup) { drop(part); continue; }
      if (markup !== part.mirrorHTML) {
        const inertMarkup = document.createElement("template");
        inertMarkup.innerHTML = markup;
        const root = inertMarkup.content.firstElementChild;
        if (root?.localName !== part.source.localName) { drop(part); continue; }
        const mirror = safeTree(root, document, { read: true, maxNodes: 2000 });
        if (!mirror) { drop(part); continue; }
        mirror.classList.add(...part.source.classList);
        mirror.dataset.fairyLivePanel = name;
        if (part.mirror) {
          const previousFocus = part.mirror.contains(document.activeElement) && document.activeElement.dataset.fairyPanelKey;
          if (previousFocus && tokenPattern.test(previousFocus)) transferFocus = mirror.querySelector(`[data-fairy-panel-key="${previousFocus}"]`);
          part.mirror.replaceWith(mirror);
        } else {
          capture(part);
          part.ownInert = part.source.inert;
          part.ownScroll = scrollAt(part.target);
          part.source.inert = true;
          part.source.dataset.fairyPanelOrigin = "";
          part.source.after(mirror);
        }
        part.mirror = mirror;
        part.mirrorHTML = markup;
        part.receiver = part.scroller ? mirror.querySelector(part.scroller) : mirror;
        part.mirrorScroll = part.scrollClamped = undefined;
      }
      const scroll = payload.scroll?.[name];
      if (Array.isArray(scroll) && scroll.length === 2 && scroll.every((axis) => Number.isFinite(axis) && axis >= 0)) {
        // A canvas update can repeat the presenter’s old offset while the follower is scrolling.
        if (changedLayout || scroll.some((axis, index) => axis !== part.mirrorScroll?.[index])) {
          part.mirrorScroll = scroll;
          (scrollUpdates ??= []).push(part);
        }
      } else part.mirrorScroll = part.scrollClamped = undefined;
    }
    // Each pane's scroll limit depends on the final layout of the mirrored panels.
    scrollUpdates?.forEach(restoreMirrorScroll);
    transferFocus?.focus({ preventScroll: true });
    const key = tokenPattern.test(payload.popup ?? "") ? payload.popup : null;
    if (key !== followedPopup) dismissedPopup = undefined;
    followedPopup = key;
    if (pendingOpen?.key === key) pendingOpen = undefined;
    const open = key ?? pendingOpen?.key;
    const anchor = open !== dismissedPopup && mirrorAnchor(open);
    if (anchor && menu?.control !== anchor) openMenu(anchor, open, "mirror", menu?.origin === "mirror" && menu.element.contains(document.activeElement));
    else if (!anchor && menu?.origin === "mirror") closeMenu();
    syncPopupScroll(payload, changedLayout);
  }

  function hide({ preserveVisibility = false } = {}) {
    presentedPanels = undefined;
    if (!preserveVisibility) {
      panelOpen.clear();
      panelWidths.clear();
    }
    if (menu?.origin === "mirror") closeMenu();
    followedPopup = dismissedPopup = pendingOpen = undefined;
    win.clearTimeout(searchTimer);
    for (const part of parts.values()) drop(part);
    showLayout(undefined);
  }

  function setPanelOpen(side, open) {
    if (!presentedPanels || !["library", "inspector"].includes(side) || typeof open !== "boolean") return false;
    panelOpen.set(side, open);
    win.clearTimeout(searchTimer);
    show(presentedPanels);
    return true;
  }

  function send(interaction) {
    onInteract?.(interaction);
  }

  function choose(control, value) {
    const index = Array.from(control.options).findIndex((option) => option.value === value && !option.disabled &&
      !(option.parentElement.localName === "optgroup" && option.parentElement.disabled) && !option.hidden && !option.parentElement.hidden);
    if (index < 0 || control.disabled) return false;
    if (control.selectedIndex !== index) {
      control.selectedIndex = index;
      control.dispatchEvent(new win.Event("change", { bubbles: true }));
    }
    return true;
  }

  function apply(interaction, permissions = {}) {
    const { kind, key, value } = interaction ?? {};
    if (!tokenPattern.test(key ?? "")) return false;
    if (kind === "close") {
      if (menu?.origin !== "author" || menu.key !== key) return false;
      closeMenu();
      return true;
    }
    if (kind === "popup-scroll") {
      if (menu?.origin !== "author" || menu.key !== key || !validLivePopupScroll(value) || !setPopupScroll(menu, value)) return false;
      publishPopupScroll(menu);
      return true;
    }
    const match = [...parts.values()].map((part) => part.controls.get(key)).find(Boolean);
    if (!match || match.part.mirror || !match.element.isConnected || !match.part.source.contains(match.element) ||
        match.element.disabled || controlKind(match.part, match.element) !== match.kind) return false;
    const { element } = match;
    if (kind === "activate" && match.kind === "activate") { element.click(); return true; }
    if (kind === "open" && ["select", "edit-select"].includes(match.kind)) { openMenu(element, key, "author"); return true; }
    if (kind !== "choose" || typeof value !== "string") return false;
    if (match.kind === "scroll" && /^\d{1,6},\d{1,6}$/.test(value)) {
      element.scrollTo(...value.split(",").map(Number));
      return true;
    }
    if (match.kind === "filter" && value.length <= 240) {
      element.value = value;
      element.dispatchEvent(new win.Event("input", { bubbles: true }));
      return true;
    }
    if (match.kind !== "select" && !(match.kind === "edit-select" && permissions.canEdit && canEdit())) return false;
    if (menu?.control === element) closeMenu();
    return choose(element, value);
  }

  function closeMenu(restore = false) {
    if (!menu) return;
    const { origin, control, element, expanded } = menu;
    if (menu.scrollTimer !== undefined) win.clearTimeout(menu.scrollTimer);
    menu = undefined;
    element.remove();
    if (expanded === null) control.removeAttribute("aria-expanded");
    else control.setAttribute("aria-expanded", expanded);
    if (restore && control.isConnected) control.focus({ preventScroll: true });
    if (origin === "author") { authorPopup = undefined; onPublish?.(); }
    onPopupLayout?.();
  }

  function popupScrollAnchor({ element, rows }) {
    const top = element.scrollTop;
    let low = 0, high = rows.length;
    while (low + 1 < high) {
      const middle = (low + high) >> 1;
      if (rows[middle].offsetTop <= top) low = middle;
      else high = middle;
    }
    const row = rows[low];
    const fraction = Math.max(0, Math.min(.99999, (top - row.offsetTop) / (row.offsetHeight || 1)));
    return Object.freeze([Number(row.dataset.fairyPanelPopupIndex), Number(fraction.toFixed(5))]);
  }

  function setPopupScroll({ element, rows }, [index, fraction]) {
    const row = rows.find((option) => Number(option.dataset.fairyPanelPopupIndex) === index);
    if (!row) return false;
    element.scrollTop = row === rows[0] && fraction === 0 ? 0 : row.offsetTop + row.offsetHeight * fraction;
    return true;
  }

  function publishPopupScroll(active) {
    const anchor = popupScrollAnchor(active);
    if (active.scrollAnchor?.every((value, index) => value === anchor[index])) return;
    const opening = !active.scrollAnchor;
    active.scrollAnchor = anchor;
    onPublish?.(opening ? "open" : "scroll");
  }

  function syncPopupScroll(payload, layoutChanged) {
    const scroll = payload?.popupScroll;
    if (!menu || menu.origin !== "mirror" || menu.key !== payload?.popup ||
        menu.scrollTimer !== undefined || !validLivePopupScroll(scroll) ||
        !layoutChanged && menu.scrollAnchor?.every((value, index) => value === scroll[index])) return;
    if (setPopupScroll(menu, scroll)) {
      menu.scrollAnchor = scroll;
      menu.restoredTop = menu.element.scrollTop;
      onPopupLayout?.();
    }
  }

  function dismissMenu(restore = false) {
    if (menu?.origin === "mirror") {
      const { key, control } = menu;
      dismissedPopup = key;
      pendingOpen = undefined;
      if (!control.hasAttribute("data-fairy-panel-native-disabled")) send({ kind: "close", key });
    }
    closeMenu(restore);
  }

  function positionMenu() {
    if (!menu) return;
    const { control, element } = menu;
    const box = control.getBoundingClientRect();
    if (!control.isConnected || !box.width || !box.height) { closeMenu(); return; }
    const { clientWidth, clientHeight } = document.documentElement;
    const above = box.top - 6, below = clientHeight - box.bottom - 6;
    const up = below < Math.min(200, element.scrollHeight) && above > below;
    element.style.minWidth = Math.min(box.width, clientWidth - 12) + "px";
    element.style.maxHeight = Math.max(30, Math.min(360, up ? above : below)) + "px";
    element.style.left = Math.max(6, Math.min(box.left, clientWidth - element.offsetWidth - 6)) + "px";
    element.style.top = (up ? Math.max(6, box.top - element.offsetHeight - 3) : box.bottom + 3) + "px";
    onPopupLayout?.();
  }

  function openMenu(control, key, origin, focus = false) {
    if (!control.options.length || menu?.control === control) return;
    closeMenu();
    const element = document.createElement("div");
    element.className = "fairy-live-select-popup";
    element.dataset.fairyPanelPopup = key;
    element.dataset.fairyPanelPopupArea = origin === "mirror" ? control.closest("[data-fairy-live-panel]")?.dataset.fairyLivePanel
      : tokens.get(control)?.part.name;
    element.dataset.fairyPanelPopupOrigin = origin;
    element.addEventListener("scroll", () => {
      onPopupLayout?.();
      const active = menu;
      if (active?.element !== element) return;
      if (origin === "author") {
        publishPopupScroll(active);
      } else if (active.restoredTop !== element.scrollTop && active.scrollTimer === undefined) {
        active.restoredTop = undefined;
        active.scrollTimer = win.setTimeout(() => {
          active.scrollTimer = undefined;
          if (menu === active) send({ kind: "popup-scroll", key, value: popupScrollAnchor(active) });
        }, 60);
      }
    }, { passive: true });
    element.setAttribute("role", "listbox");
    element.setAttribute("aria-label", control.getAttribute("aria-label") ||
      Array.from(control.labels ?? []).map((label) => label.textContent.trim()).filter(Boolean).join(" ") ||
      t("Seçenekler", "Options"));
    const blocked = origin === "mirror" && (control.hasAttribute("data-fairy-panel-native-disabled") ||
      control.dataset.fairyPanelControl === "edit-select" && !canEdit());
    const rows = [];
    for (const [index, option] of Array.from(control.options).entries()) {
      if (option.hidden || option.parentElement.hidden) continue;
      const row = document.createElement("button");
      row.type = "button";
      row.dataset.fairyPanelPopupIndex = String(index);
      row.tabIndex = -1;
      row.setAttribute("role", "option");
      row.setAttribute("aria-selected", String(option.selected));
      const unavailable = option.disabled || option.parentElement.localName === "optgroup" && option.parentElement.disabled;
      row.setAttribute("aria-disabled", String(blocked || unavailable));
      row.textContent = option.label;
      row.addEventListener("click", () => {
        if (blocked || unavailable) return;
        if (origin === "mirror") {
          dismissedPopup = key;
          pendingOpen = undefined;
          closeMenu(true);
          send({ kind: "choose", key, value: option.value });
        } else {
          closeMenu(true);
          choose(control, option.value);
        }
      });
      rows.push(row);
      element.append(row);
    }
    if (!rows.length) return;
    element.addEventListener("keydown", (event) => {
      const index = rows.indexOf(document.activeElement);
      if (event.key === "Escape" || event.key === "Tab") {
        if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); }
        dismissMenu(true);
        return;
      }
      if (["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) {
        event.preventDefault();
        const next = event.key === "Home" ? 0 : event.key === "End" ? rows.length - 1 :
          (index + (event.key === "ArrowUp" ? -1 : 1) + rows.length) % rows.length;
        rows[next].focus();
      }
    });
    const expanded = control.getAttribute("aria-expanded");
    control.setAttribute("aria-expanded", "true");
    menu = { control, key, origin, element, expanded, rows };
    document.body.append(element);
    positionMenu();
    if (menu?.element !== element) return;
    const selected = rows.find((row) => row.getAttribute("aria-selected") === "true") ?? rows[0];
    if (focus) selected.focus({ preventScroll: true });
    selected.scrollIntoView({ block: "nearest" });
    if (origin === "author") {
      authorPopup = key;
      publishPopupScroll(menu);
    } else menu.restoredTop = element.scrollTop;
  }

  function bindingAt(target) {
    const mirror = target?.closest?.("[data-fairy-live-panel]");
    if (mirror) {
      const name = mirror.dataset?.fairyLivePanel;
      if (name && parts.get(name)?.mirror !== mirror) return;
      const control = target.closest("[data-fairy-panel-key]");
      return { mirror, control, key: control?.dataset.fairyPanelKey, kind: control?.dataset.fairyPanelControl };
    }
    if (!target?.matches?.("select")) return;
    for (const [name, part] of parts) {
      if (part.source.contains(target) && !target.disabled) {
        const kind = classify(name, target);
        const record = ["select", "edit-select"].includes(kind) && bind(part, target, kind);
        if (record) return { control: target, ...record };
      }
    }
  }

  function toggle(binding) {
    const { control, mirror, key } = binding;
    if (menu?.control === control) {
      dismissMenu(true);
    } else if (mirror) {
      dismissedPopup = undefined;
      const opening = pendingOpen = { key };
      openMenu(control, key, "mirror", true);
      win.setTimeout(() => {
        if (pendingOpen !== opening) return;
        pendingOpen = undefined;
        show(presentedPanels);
      }, 1500);
      if (!control.hasAttribute("data-fairy-panel-native-disabled")) send({ kind: "open", key });
    } else {
      control.focus({ preventScroll: true });
      dirty(binding.part);
      openMenu(control, key, "author", true);
    }
  }

  document.addEventListener("pointerdown", (event) => {
    if (menu && !menu.element.contains(event.target) && !menu.control.contains(event.target)) {
      dismissMenu();
    }
    if (event.button === 0 && bindingAt(event.target)?.control?.matches("select")) event.preventDefault();
  }, true);
  document.addEventListener("mousedown", (event) => {
    if (event.button === 0 && bindingAt(event.target)?.control?.matches("select")) event.preventDefault();
  }, true);
  document.addEventListener("click", (event) => {
    const binding = bindingAt(event.target);
    if (binding?.control?.matches("select")) {
      event.preventDefault();
      event.stopPropagation();
      toggle(binding);
    } else if (binding?.mirror && binding.kind !== "filter") {
      event.preventDefault();
      event.stopPropagation();
      if (binding.kind === "activate" && !binding.control.disabled) send({ kind: "activate", key: binding.key });
    }
  }, true);
  document.addEventListener("keydown", (event) => {
    const binding = bindingAt(event.target);
    if (binding?.control?.matches("select") && ["Enter", " ", "ArrowUp", "ArrowDown"].includes(event.key)) {
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) toggle(binding);
    }
  }, true);
  document.addEventListener("input", (event) => {
    const binding = bindingAt(event.target);
    if (binding?.mirror && binding.kind === "filter") {
      const value = binding.control.value;
      win.clearTimeout(searchTimer);
      searchTimer = win.setTimeout(() => send({ kind: "choose", key: binding.key, value }), 60);
    }
  }, true);
  win.addEventListener("resize", () => {
    for (const part of parts.values()) if (part.scrollClamped) restoreMirrorScroll(part);
    positionMenu();
    syncPopupScroll(presentedPanels, true);
  });
  document.addEventListener("scroll", (event) => {
    const scroller = event.target;
    const mirror = scroller.closest?.("[data-fairy-live-panel]");
    if (!mirror) return;
    positionMenu();
    const part = parts.get(mirror.dataset.fairyLivePanel);
    const key = scroller.dataset?.fairyPanelKey;
    if (scroller.dataset?.fairyPanelControl !== "scroll" || !tokenPattern.test(key ?? "") || part?.mirror !== mirror) return;
    const value = scrollAt(scroller).join(",");
    const restored = restoredScroll.get(scroller);
    restoredScroll.delete(scroller);
    if (value === restored) return;
    // The sender holds the full pane. Update its viewport to request a new section from a windowed mirror.
    win.clearTimeout(part.scrollEchoTimer);
    part.scrollEchoTimer = undefined;
    part.scrollRequest = { kind: "choose", key, value };
    part.scrollTimer ??= win.setTimeout(() => {
      part.scrollTimer = undefined;
      const request = part.scrollRequest;
      part.scrollRequest = undefined;
      if (request) {
        part.scrollEchoTimer = win.setTimeout(() => restoreMirrorScroll(part), 4500);
        send(request);
      }
    }, 60);
  }, { capture: true, passive: true });

  return { snapshot, show, hide, apply, setPanelOpen };
}

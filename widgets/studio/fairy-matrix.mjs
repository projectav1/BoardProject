import { readController } from "./fairy-controller-data.mjs";
import { locale, t } from "./fairy-i18n.mjs";

export function matrixControllers(root) {
  return (root?.children ?? []).filter((node) => node.tag === "controller").map(readController)
    .filter(({ attrs, pages }) => attrs.name && pages.length > 1)
    .map(({ attrs, pages }) => ({ name: attrs.name, label: attrs.alias || attrs.name, pages }));
}

export function createMatrixArtworkImageIndex() {
  const images = new Map();
  let length = 0;
  return (source) => {
    const found = images.get(source);
    if (found !== undefined) return found;
    if (length + source.length > 24 * 1024 * 1024) return;
    const id = images.size;
    length += source.length;
    // Copy the value so a short image does not retain its entire serialized SVG.
    images.set(JSON.parse(JSON.stringify(source)), id);
    return id;
  };
}

export function matrixArtworkSignature(art, imageIndex) {
  const source = art?.outerHTML;
  if (!source) return;
  let markup = source;
  if (imageIndex) {
    // Double literal separators so they cannot be mistaken for image references.
    markup = source.replaceAll("\u0001", "\u0001\u0001").replace(
      /\bhref="(data:image\/[\w.+-]+;base64,[^"]+)"/g, (attribute, image) => {
        const id = imageIndex(image);
        return id === undefined ? attribute : `href="\u0001${id};"`;
      });
  }
  markup = markup.replace(/<[^>]*>/g, (tag) => tag.includes("fairy-") ? tag.replace(
    /((?:\sid="|\bhref="#|url\(#)fairy-)\d+-(?=\d+[")])/g, "$1") : tag);
  const fields = [...(art.querySelectorAll?.("input, textarea, select") ?? [])]
    .map(({ value, checked, selectedIndex }) => [value, checked, selectedIndex]);
  return markup.length + ":" + markup + JSON.stringify(fields);
}

const resourceKey = ({ packageId, id, path }) => id && packageId ? packageId + "/" + id : path;
const resourceName = ({ name }) => name.replace(/\.xml$/i, "");

export function installControllerMatrix({ document, board, viewport, loadComponent, editorUrl, changed }) {
  const $ = (id) => document.getElementById(id);
  const deviceSelect = $("matrix-device"), progress = $("matrix-progress");
  const previousComponents = $("matrix-component-previous"), nextComponents = $("matrix-component-next");
  const previousSelection = $("matrix-selection-previous"), nextSelection = $("matrix-selection-next");
  const canvasLabel = t("Bileşen ölçüsü", "Component size");
  const defaultLabel = t("Varsayılan", "Default");
  const selectionLimit = 40, cellLimit = 48;
  const packages = new Map();
  let workspace, packageName, query, mode, refreshSelection, renderId = 0, componentPage = 0, selectionPage = 0;
  let selectedDevices, allDevices = false;

  function el(tag, className, value) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (value !== undefined) node.textContent = value;
    return node;
  }

  function button(label, click) {
    const control = el("button", "button quiet", label);
    control.type = "button";
    control.addEventListener("click", click);
    return control;
  }

  function paintDeviceChoices(devices) {
    const pending = deviceSelect.value;
    const available = devices.filter((device) => !selectedDevices.includes(device));
    deviceSelect.replaceChildren(...available.map((device) => new Option(device || canvasLabel, device)));
    if (available.includes(pending)) deviceSelect.value = pending;
    deviceSelect.disabled = allDevices || !available.length;
    $("matrix-add-device").disabled = deviceSelect.disabled;
    $("matrix-all-devices").disabled = allDevices || !devices.some(Boolean);
    const chosen = allDevices ? [t("Tüm cihazlar", "All devices")] : selectedDevices;
    $("matrix-devices").replaceChildren(...chosen.map((device) => {
      const label = device || canvasLabel;
      const chip = button(label + " ×", () => {
        selectedDevices = allDevices ? [""] : selectedDevices.filter((entry) => entry !== device);
        allDevices = false;
        changed();
      });
      chip.className += " matrix-device-chip";
      chip.setAttribute("aria-label", t("Cihazı kaldır · ", "Remove device · ") + label);
      chip.disabled = !allDevices && selectedDevices.length === 1;
      return chip;
    }));
  }

  function paintSelection(state, resources, matching, startAtTop) {
    const list = $("matrix-components");
    const scrollTop = startAtTop ? 0 : list.scrollTop;
    const focused = document.activeElement?.dataset?.matrixComponent;
    let restoreFocus;
    selectionPage = Math.min(selectionPage, Math.max(0, Math.ceil(matching.length / selectionLimit) - 1));
    const start = selectionPage * selectionLimit;
    list.replaceChildren(...matching.slice(start, start + selectionLimit).map((resource) => {
      const key = resourceKey(resource);
      const label = el("label", "matrix-component-option");
      label.title = resource.path;
      const input = el("input");
      input.type = "checkbox";
      input.dataset.matrixComponent = key;
      input.checked = isSelected(state, resource);
      input.addEventListener("change", () => {
        if (input.checked === state.all) state.exceptions.delete(key);
        else state.exceptions.add(key);
        componentPage = 0;
        changed();
      });
      if (key === focused) restoreFocus = input;
      label.append(input, el("span", "", resourceName(resource)));
      return label;
    }));
    restoreFocus?.focus({ preventScroll: true });
    list.scrollTop = scrollTop;
    previousSelection.hidden = nextSelection.hidden = matching.length <= selectionLimit;
    previousSelection.disabled = selectionPage === 0;
    nextSelection.disabled = start + selectionLimit >= matching.length;
    const count = resources.filter((resource) => isSelected(state, resource)).length;
    $("matrix-select-all").disabled = count === resources.length;
    $("matrix-select-none").disabled = count === 0;
    $("matrix-selection-status").textContent = t(`${count} / ${resources.length} seçili`, `${count} of ${resources.length} selected`);
  }

  function isSelected({ all, exceptions }, resource) {
    return all !== exceptions.has(resourceKey(resource));
  }

  function setMessage(message) {
    $("board-status").hidden = !message;
    $("board-status").textContent = message;
  }

  function paintComponent(section, resource, controllers, columns, rowLimit, state, request, options, scenes) {
    const header = el("div", "matrix-component-header");
    header.append(el("h2", "", resourceName(resource)));
    if (options.host && options.host.path !== resource.path) header.append(el("span", "matrix-scene-host muted", resourceName(options.host)));
    const key = resourceKey(resource);
    const saved = state.views.get(key) ?? { name: undefined, page: 0 };
    const controller = controllers.find(({ name }) => name === saved.name) ?? controllers[0];
    const pages = scenes ?? controller?.pages ?? [{ id: null, name: defaultLabel }];
    const pageIndex = saved.name === controller?.name ? Math.min(saved.page, Math.ceil(pages.length / rowLimit) - 1) : 0;
    const start = pageIndex * rowLimit;
    const rows = pages.slice(start, start + rowLimit);
    function change(controllerName, page) {
      if (renderId !== request) return;
      options.cancelCards?.(section);
      state.views.set(key, { name: controllerName, page });
      paintComponent(section, resource, controllers, columns, rowLimit, state, request, options, scenes);
    }

    if (controller) {
      const label = el("label", "board-filter matrix-controller");
      const select = el("select");
      select.replaceChildren(...controllers.map(({ name, label }) => new Option(label, name)));
      select.value = controller.name;
      select.addEventListener("change", () => change(select.value, 0));
      label.append(el("span", "", "Controller"), select);
      header.append(label);
    }
    if (pages.length > rowLimit) {
      const controls = el("div", "matrix-state-controls");
      const previous = button(t("Önceki durumlar", "Previous states"), () => change(controller?.name, pageIndex - 1));
      const next = button(t("Sonraki durumlar", "Next states"), () => change(controller?.name, pageIndex + 1));
      previous.disabled = pageIndex === 0;
      next.disabled = start + rows.length === pages.length;
      controls.append(previous, el("span", "muted", `${start + 1}–${start + rows.length} / ${pages.length}`), next);
      header.append(controls);
    }
    const states = el("div", "matrix-states");
    section.replaceChildren(header, states);
    const drawnRows = [];
    const artworkIds = new Map();
    const comparableRows = rows.filter((page) => !page.error).length;
    let completedRows = 0;
    function combineIdenticalRows() {
      const byArtwork = new Map();
      for (const row of drawnRows) {
        row.element.hidden = false;
        row.merged.textContent = "";
        if (row.artwork === undefined) continue;
        const first = byArtwork.get(row.artwork);
        if (!first) { byArtwork.set(row.artwork, row); continue; }
        row.element.hidden = true;
        first.merged.textContent += (first.merged.textContent ? " · " : "") + row.label;
      }
    }

    for (const page of rows) {
      const label = controller ? (page.name || t("Adsız sayfa", "Unnamed page")) + " [" + page.id + "]" : page.name;
      const row = el("section", "matrix-state"), heading = el("h3"), merged = el("small", "matrix-aliases muted");
      const grid = el("ul", "matrix-device-grid");
      grid.setAttribute("role", "list");
      heading.append(el("strong", "", label), merged);
      if (page.description) heading.append(el("small", "matrix-scene-controllers", page.description));
      if (page.error) {
        row.append(heading, el("p", "matrix-status muted", page.error));
        states.append(row);
        continue;
      }
      row.append(heading, grid);
      states.append(row);
      const signatures = new Map();
      const comparisonRow = { element: row, label, merged, artwork: undefined };
      drawnRows.push(comparisonRow);
      const scene = options.placement?.page(controller?.name ?? null, page.id) ?? page;
      const editorView = scene.editorView ?? { controller: controller?.name ?? null, page: page.id };
      const editorPath = scene.editorPath ?? resource.path;
      const sceneKey = JSON.stringify([editorPath, resource.path, editorView]);
      for (const device of columns) {
        const cell = el("li"), card = el("a", "board-card matrix-card");
        const deviceName = device || canvasLabel;
        card.href = editorUrl(editorPath, { ...editorView, device, branch: options.branch ?? "" });
        card.title = t("Düzenleyicide aç", "Open in editor");
        card.setAttribute("aria-label", label + " · " + deviceName);
        const art = el("div", "board-art"), caption = el("span", "board-card-name");
        art.setAttribute("aria-hidden", "true");
        caption.append(el("small"));
        const name = el("span", "matrix-device-name", deviceName);
        name.title = deviceName;
        card.append(name, art, caption);
        cell.append(card);
        grid.append(cell);
        const previewOptions = scene.options ?? { pages: controller ? new Map([[controller.name, page.id]]) : undefined };
        options.schedule(art, scene.resource ?? resource, { ...previewOptions, device: device || undefined },
          rows.length <= 1 ? undefined : (signature) => {
            if (renderId !== request || section.children[1] !== states || comparisonRow.artwork !== undefined) return;
            if (signature === undefined) return;
            // Compare exact markup once and assemble row identities from small integers.
            if (!artworkIds.has(signature)) artworkIds.set(signature, artworkIds.size);
            signatures.set(device, artworkIds.get(signature));
            if (signatures.size === columns.length) {
              comparisonRow.artwork = columns.map((column) => signatures.get(column)).join(",");
              signatures.clear();
              combineIdenticalRows();
              if (++completedRows === comparableRows) artworkIds.clear();
            }
          }, sceneKey);
      }
    }
  }

  for (const [id, all] of [["matrix-select-all", true], ["matrix-select-none", false]]) {
    $(id).addEventListener("click", () => {
      const state = packages.get(packageName);
      if (!state) return;
      state.all = all;
      state.exceptions.clear();
      componentPage = 0;
      changed();
    });
  }
  $("matrix-add-device").addEventListener("click", () => {
    if (deviceSelect.disabled || selectedDevices.includes(deviceSelect.value)) return;
    selectedDevices = [...selectedDevices, deviceSelect.value];
    changed();
  });
  $("matrix-all-devices").addEventListener("click", () => { allDevices = true; changed(); });
  for (const [control, move, redraw] of [[previousComponents, () => componentPage--, changed], [nextComponents, () => componentPage++, changed],
    [previousSelection, () => selectionPage--, () => refreshSelection(true)], [nextSelection, () => selectionPage++, () => refreshSelection(true)]]) {
    control.addEventListener("click", () => { if (!control.disabled) { move(); redraw(); } });
  }

  return {
    async render(nextContext, preserveView) {
      const request = ++renderId;
      const devices = ["", ...new Set(nextContext.deviceProfiles.map(({ name }) => name).filter(Boolean))];
      if (workspace !== nextContext.workspace) {
        packages.clear();
        workspace = nextContext.workspace;
        packageName = undefined;
        allDevices = false;
        const referenceDevices = [/ipad.*(?:7th|7\.\s*nesil|2019)/i, /\biphone 12$/i, /\bpixel 5$/i]
          .map((name) => devices.find((device) => name.test(device))).filter(Boolean);
        const preferred = nextContext.preferredDevice;
        selectedDevices = preferred && devices.includes(preferred) ? [preferred] : referenceDevices.length ? referenceDevices : [""];
      }
      const selectionChanged = packageName !== nextContext.packageName || query !== nextContext.query || mode !== nextContext.mode;
      if (selectionChanged) componentPage = selectionPage = 0;
      mode = nextContext.mode;
      packageName = nextContext.packageName;
      query = nextContext.query;
      if (!packages.has(packageName)) packages.set(packageName, { all: true, exceptions: new Set(), views: new Map() });
      const state = packages.get(packageName);
      selectedDevices = selectedDevices.filter((device) => devices.includes(device));
      if (!selectedDevices.length) selectedDevices = [""];
      if (devices.length === 1) allDevices = false;
      paintDeviceChoices(devices);

      const { resources, preferredComponent } = nextContext;
      const matching = query ? resources.filter((resource) => (resource.name + " " + resource.path).toLocaleLowerCase(locale).includes(query)) : resources;
      refreshSelection = (startAtTop) => paintSelection(state, resources, matching, startAtTop);
      refreshSelection(selectionChanged);
      const eligible = matching.filter((resource) => isSelected(state, resource));
      const preferred = eligible.findIndex(({ path }) => path === preferredComponent);
      if (preferred > 0) eligible.unshift(...eligible.splice(preferred, 1));
      const columns = allDevices ? devices.slice(1) : selectedDevices;
      // Keep the complete device grid for each state. Page components and states to bound work.
      const groupLimit = Math.max(1, Math.min(3, Math.floor(cellLimit / (columns.length * 3))));
      componentPage = Math.min(componentPage, Math.max(0, Math.ceil(eligible.length / groupLimit) - 1));
      const first = componentPage * groupLimit, visible = eligible.slice(first, first + groupLimit);
      const rowLimit = Math.max(1, Math.floor(cellLimit / Math.max(1, visible.length * columns.length)));
      previousComponents.disabled = componentPage === 0;
      nextComponents.disabled = first + visible.length >= eligible.length;
      previousComponents.hidden = nextComponents.hidden = eligible.length <= groupLimit;
      progress.textContent = visible.length ? t(`Bileşenler ${first + 1}–${first + visible.length} / ${eligible.length}`,
        `Components ${first + 1}–${first + visible.length} of ${eligible.length}`) : "";
      setMessage(visible.length ? "" : !resources.length ? t("Bu pakette önizlenebilir bileşen yok.", "This package has no previewable components.") :
        query ? t("Aramaya uyan seçili bileşen yok.", "No selected components match your search.") :
        t("Karşılaştırmak için en az bir bileşen seç.", "Choose at least one component to compare."));
      const position = preserveView === true ? [viewport.scrollLeft, viewport.scrollTop] : [0, 0];
      const sections = visible.map((resource) => {
        const section = el("section", "matrix-comparison");
        section.append(el("h2", "", resourceName(resource)), el("p", "matrix-status muted", t("Önizleme hazırlanıyor…", "Preparing preview…")));
        return section;
      });
      board.replaceChildren(...sections);
      viewport.scrollTo(...position);
      await Promise.all(visible.map(async (resource, index) => {
        const section = sections[index];
        try {
          const scenes = nextContext.scenes && await nextContext.scenes(resource);
          const placement = nextContext.placement && await nextContext.placement(resource);
          const controllers = scenes ? [] : matrixControllers(placement?.root ?? (await loadComponent(resource.path)).root);
          if (renderId !== request) return;
          paintComponent(section, resource, controllers, columns, rowLimit, state, request,
            { ...nextContext, placement, host: placement?.host ?? nextContext.host }, scenes);
        } catch (error) {
          if (renderId === request) section.replaceChildren(el("h2", "", resourceName(resource)), el("p", "matrix-status muted", error.message));
        }
      }));
      if (renderId === request && preserveView === true) viewport.scrollTo(...position);
    },
  };
}

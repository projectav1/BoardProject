import { browserUUID } from "./fairy-uuid.mjs";
import { assetFileUrl, assetPreviewUrl, decodeTga, encodeTgaCrop, imageSize, tgaPng, withinImagePreviewLimit } from "./fairy-image-binary.mjs";
import { locale, t } from "./fairy-i18n.mjs";

const MAX_IMAGE_BYTES = 64 * 1024 * 1024;
const integer = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
const fileSize = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
const percentage = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 });

function fetchResource(url, options) {
  const headers = new Headers(options?.headers);
  headers.set("Accept-Language", locale);
  return fetch(url, { ...options, headers });
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(text, className, action) {
  const node = element("button", "button " + className, text);
  node.type = "button";
  node.addEventListener("click", action);
  return node;
}

function radios(name, label, values, change) {
  const group = element("div", "fairy-image-choice");
  group.setAttribute("role", "radiogroup");
  group.setAttribute("aria-label", label);
  const inputs = values.map(([value, title]) => {
    const option = element("label");
    const field = element("input");
    Object.assign(field, { type: "radio", name, value });
    field.addEventListener("change", () => field.checked && change(value));
    option.append(field, element("span", "", title));
    group.append(option);
    return field;
  });
  return { group, inputs };
}

function select(options, value) {
  const node = element("select");
  for (const [key, title] of options) {
    const option = element("option", "", title);
    option.value = key;
    node.append(option);
  }
  if (!options.some(([key]) => key === value)) {
    const option = element("option", "", value);
    option.value = value;
    node.append(option);
  }
  node.value = value;
  return node;
}

function line(label, control, className = "") {
  const item = element(control.tagName === "DIV" ? "div" : "label", "fairy-image-field " + className);
  item.append(element("span", "", label), control);
  return item;
}

function bytesLabel(bytes) {
  if (bytes < 1024) return integer.format(bytes) + " B";
  const megabytes = bytes >= 1024 ** 2;
  return fileSize.format(bytes / (megabytes ? 1024 ** 2 : 1024)) +
    (megabytes ? " MiB" : " KiB");
}

function numericalInput(label, min, max) {
  const input = element("input");
  input.type = "number";
  input.min = String(min);
  input.max = String(max);
  input.step = "1";
  input.setAttribute("aria-label", label);
  return input;
}

export function visibleAlphaBounds(pixels, width, height) {
  let left = width, top = height, right = -1, bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (pixels[(y * width + x) * 4 + 3] === 0) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      bottom = y;
    }
  }
  return right < 0 ? null : [left, top, right - left + 1, bottom - top + 1];
}

function adjustedSlice(grid, [left, top, width, height]) {
  if (!grid[2] && !grid[3]) return [0, 0, 0, 0];
  const x = Math.max(0, grid[0] - left);
  const y = Math.max(0, grid[1] - top);
  const right = Math.min(width, grid[0] + grid[2] - left);
  const bottom = Math.min(height, grid[1] + grid[3] - top);
  return (grid[2] ? right > x : right === x) && (grid[3] ? bottom > y : bottom === y)
    ? [x, y, right - x, bottom - y] : null;
}

export async function openImageResource({ resource, assetUrl, workspaceId, revision, readOnly = false, request = fetchResource, onSaved }) {
  if (resource?.kind !== "image" || !workspaceId) return;
  const vector = /\.svg$/i.test(resource.path);
  const endpoint = "/api/workspaces/" + encodeURIComponent(workspaceId) + "/image-resource?" +
    new URLSearchParams({ path: resource.path, ...(resource.id && { resourceId: resource.id }) });
  let info;
  let image;
  let previewUrl;
  let replacement;
  let trimmedSlice;
  let retry;
  let closed = false;
  let busy = false;
  let loading = true;
  let zoom = "fit";
  let guideDrag;
  const initialRequest = new AbortController();

  const dialog = element("dialog", "fairy-image-dialog");
  dialog.setAttribute("aria-labelledby", "fairy-image-title");
  const title = element("h2", "", resource.name);
  title.id = "fairy-image-title";
  dialog.append(title);

  const layout = element("div", "fairy-image-layout");
  const preview = element("section", "fairy-image-preview");
  const viewport = element("div", "fairy-image-viewport");
  viewport.tabIndex = 0;
  viewport.setAttribute("aria-label", t("Görsel önizlemesi", "Image preview"));
  const content = element("div", "fairy-image-content");
  const art = element("div", "fairy-image-art");
  if (vector) art.dataset.vector = "";
  art.hidden = true;
  const guides = element("span", "fairy-image-guides");
  guides.hidden = true;
  guides.setAttribute("aria-hidden", "true");
  const guideLines = ["left", "top", "right", "bottom"].map((edge, index) => {
    const line = element("span", "fairy-image-guide");
    line.dataset.axis = index % 2 === 0 ? "x" : "y";
    line.dataset.edge = edge;
    line.addEventListener("pointerdown", (event) => startGuideDrag(event, index));
    return line;
  });
  guides.append(...guideLines);
  art.append(guides);
  const notice = element("p", "fairy-image-notice", t("Görsel yükleniyor…", "Loading image…"));
  content.append(art, notice);
  viewport.append(content);
  const zoomControl = radios("fairy-image-zoom", t("Önizleme yakınlaştırması", "Preview zoom"), [
    ["fit", t("Sığdır", "Fit")], ...[1, 2, 4].map((value) => [String(value), percentage.format(value)])
  ], (value) => { zoom = value; paint(); });
  zoomControl.inputs[0].checked = true;
  preview.append(viewport, zoomControl.group);

  const form = element("fieldset", "fairy-image-settings");
  form.setAttribute("aria-label", t("Kaynak ayarları", "Resource settings"));
  const imageDimensions = element("div", "fairy-image-measures");
  if (vector) imageDimensions.dataset.vector = "";
  const dimensionFields = [t("Görsel genişliği", "Image width"), t("Görsel yüksekliği", "Image height")].map((label) => {
    if (vector) return numericalInput(label, 1, 16384);
    const output = element("output", "", "—");
    output.setAttribute("aria-label", label);
    return output;
  });
  const size = element("output", "", "—");
  const sizeField = element("div", "fairy-image-field");
  sizeField.append(element("span", "", t("Dosya boyutu", "Data size")), size);
  size.setAttribute("aria-label", t("Dosya boyutu", "Data size"));
  for (const [index, value] of dimensionFields.entries()) {
    const dimension = element("span");
    dimension.append(element("small", "", index === 0 ? "W" : "H"), value);
    imageDimensions.append(dimension);
  }
  const scaleLabel = t("Ölçekleme", "Scaling");
  const mode = radios("fairy-image-scale", scaleLabel, [
    ["none", t("Yok", "None")], ["9grid", t("Dilim", "Slice")], ["tile", t("Döşe", "Tile")]
  ], () => {
    if (scale() === "9grid" && sliceFields.some((field) => field.value === "") && image) {
      const [w, h] = previewSize();
      const grid = [Math.floor(w / 3), Math.floor(h / 3), Math.ceil(w / 3), Math.ceil(h / 3)];
      sliceFields.forEach((field, index) => { field.value = String(grid[index]); });
    }
    update();
  });
  const sliceFields = ["X", "Y", "W", "H"].map((label) => numericalInput(t("Dilim ", "Slice ") + label, 0, 16384));
  const sliceValues = element("div", "fairy-image-slices");
  for (const [index, item] of sliceFields.entries()) {
    const field = element("label");
    field.append(element("small", "", ["X", "Y", "W", "H"][index]), item);
    sliceValues.append(field);
  }
  const sliceRow = line(t("Dilim alanı", "Slice rectangle"), sliceValues);
  const tileLabel = t("Döşenen dilimler", "Tiled slices");
  const tileValues = element("div", "fairy-image-choice fairy-image-tiles");
  tileValues.setAttribute("role", "group");
  tileValues.setAttribute("aria-label", tileLabel);
  const tileFields = [];
  for (const [bit, name] of [
    [0], [1, t("Üst", "Top")], [0],
    [4, t("Sol", "Left")], [16, t("Orta", "Center")], [8, t("Sağ", "Right")],
    [0], [2, t("Alt", "Bottom")], [0],
  ]) {
    if (!bit) {
      const corner = element("i");
      corner.setAttribute("aria-hidden", "true");
      tileValues.append(corner);
      continue;
    }
    const label = element("label");
    const input = element("input");
    input.type = "checkbox";
    label.append(input, element("span", "", name));
    tileValues.append(label);
    tileFields.push({ bit, input });
  }
  const tileRow = line(tileLabel, tileValues);
  const smoothing = element("input");
  smoothing.type = "checkbox";
  const qualityChoices = [["default", t("Proje ayarı", "Project default")], ["source", t("Kaynak", "Source")], ["custom", t("Özel", "Custom")]];
  let qualityOption = select(qualityChoices, "default");
  qualityOption.title = t("Uyumlu platformlarda yayınlama sıkıştırmasının kalitesini belirler.", "Sets the compression quality for publishing on supported platforms.");
  const qualityRow = line(t("Kalite", "Quality"), qualityOption);
  const quality = numericalInput(t("Özel kalite yüzdesi", "Custom quality percentage"), 0, 100);
  const customQuality = line(t("Özel kalite %", "Custom quality (%)"), quality);
  const mainAtlas = ["default", t("Ana atlas", "Main atlas")];
  let atlas = select([mainAtlas], "default");
  const atlasRow = line("Atlas", atlas);
  const padding = element("input");
  padding.type = "checkbox";
  padding.title = t("Atlas üretilirken görselin kenar piksellerini bir piksel genişletir.", "Extends the image edge pixels by one pixel when generating the atlas.");
  const trim = element("input");
  trim.type = "checkbox";
  trim.title = t("Yayınlama sırasında bu görselin saydam kenarlarının otomatik kırpılmasını engeller.", "Keeps the image’s transparent edges when publishing.");
  form.append(
    line(t("Görsel boyutu", "Image size"), imageDimensions), sizeField,
    line(scaleLabel, mode.group), sliceRow, tileRow, line(t("Yumuşatma", "Smoothing"), smoothing),
    qualityRow, customQuality, atlasRow, line(t("Kenar pikselini çoğalt", "Duplicate padding"), padding),
    line(t("Atlas kırpmasını engelle", "Prevent atlas trimming"), trim)
  );
  layout.append(preview, form);
  dialog.append(layout);

  const actions = element("footer", "fairy-image-actions");
  const status = element("p", "fairy-image-status");
  status.setAttribute("role", "status");
  const fileInput = element("input");
  fileInput.type = "file";
  fileInput.hidden = true;
  const importing = button(t("İçe aktar…", "Import…"), "secondary", () => fileInput.click());
  const cut = button(t("Saydam kenarı kırp", "Trim transparent edges"), "secondary", () => void crop());
  const save = button(t("Kaydet", "Save"), "primary", () => void persist(true));
  const apply = button(t("Uygula", "Apply"), "secondary", () => void persist(false));
  const close = button(t("Kapat", "Close"), "quiet", requestClose);
  const left = element("div", "fairy-image-action-group");
  left.append(importing, cut);
  const right = element("div", "fairy-image-action-group");
  right.append(save, apply, close);
  actions.append(left, status, right);
  dialog.append(actions, fileInput);

  function say(message = "", error = false) {
    status.textContent = message;
    status.classList.toggle("error", error);
  }

  function scale() {
    return mode.inputs.find((field) => field.checked)?.value ?? "none";
  }

  function setSliceFields(grid) {
    sliceFields.forEach((field, index) => { field.value = grid?.[index] ?? ""; });
  }

  function sliceGrid() {
    return sliceFields.map((field) => field.valueAsNumber);
  }

  function sourceSize() {
    const decoded = [image?.width, image?.height];
    const registered = [info?.file.width, info?.file.height];
    return vector ? registered.map((value, axis) => value ?? decoded[axis]) : decoded.map((value, axis) => value ?? registered[axis]);
  }

  function previewSize() {
    const edited = vector && dimensionFields.map((field) => field.valueAsNumber);
    return edited && withinImagePreviewLimit(...edited) ? edited : sourceSize();
  }

  function guidePosition(event, axis) {
    const box = art.getBoundingClientRect();
    const [w, h] = previewSize();
    return axis === 0 ? (event.clientX - box.left) * w / box.width : (event.clientY - box.top) * h / box.height;
  }

  function startGuideDrag(event, edge) {
    if (event.button !== 0 || guideDrag || form.disabled || guides.hidden) return;
    const [x, y, w, h] = sliceGrid();
    const bounds = [x, y, x + w, y + h];
    const offset = bounds[edge] - guidePosition(event, edge % 2);
    if (!Number.isFinite(offset)) return;
    event.preventDefault();
    art.setPointerCapture(event.pointerId);
    guideDrag = { pointerId: event.pointerId, edge, bounds, offset };
  }

  art.addEventListener("pointermove", (event) => {
    if (guideDrag?.pointerId !== event.pointerId || form.disabled || guides.hidden) return;
    const { edge, bounds, offset } = guideDrag;
    const axis = edge % 2;
    const coordinate = Math.round(guidePosition(event, axis) + offset);
    if (!Number.isFinite(coordinate)) return;
    const limit = previewSize()[axis];
    const next = bounds.slice();
    next[edge] = edge < 2 ? Math.max(0, Math.min(bounds[edge + 2], coordinate))
      : Math.max(bounds[edge - 2], Math.min(limit, coordinate));
    setSliceFields([next[0], next[1], next[2] - next[0], next[3] - next[1]]);
    update();
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) art.addEventListener(type, ({ pointerId }) => {
    if (guideDrag?.pointerId === pointerId) guideDrag = undefined;
  });

  function settings() {
    const scaling = scale();
    const original = vector && sourceSize();
    const vectorSize = info?.settings.vectorSize && dimensionFields.map((field) => field.valueAsNumber);
    return {
      ...(vectorSize?.some((value, axis) => (Number.isNaN(value) ? undefined : value) !== original[axis]) && { vectorSize }),
      scale: scaling,
      grid: scaling === "9grid" ? sliceGrid() : null,
      trimmedSlice: scaling === "9grid" ? undefined : trimmedSlice,
      gridTile: scaling === "9grid" ? tileFields.reduce((mask, { bit, input }) => input.checked ? mask | bit : mask, 0) : 0,
      smoothing: smoothing.checked, qualityOption: qualityOption.value,
      quality: qualityOption.value === "custom" ? quality.valueAsNumber : 80,
      atlas: atlas.value, duplicatePadding: padding.checked, disableTrim: trim.checked,
    };
  }

  function dirty() {
    if (!info || readOnly) return false;
    const before = { ...info.settings };
    if (before.scale !== "9grid") before.grid = null;
    before.gridTile = before.scale === "9grid" ? before.gridTile ?? 0 : 0;
    if (before.qualityOption !== "custom") before.quality = 80;
    return Boolean(replacement) || Object.entries(settings()).some(([key, value]) =>
      Array.isArray(value) ? value.join(",") !== before[key]?.join(",") : value !== before[key]);
  }

  function paint() {
    if (!image) return;
    const [width, height] = previewSize();
    const ratio = zoom === "fit"
      ? Math.max(.01, Math.min(1, (viewport.clientWidth - 28) / width, (viewport.clientHeight - 28) / height))
      : Number(zoom);
    art.style.width = Math.round(width * ratio) + "px";
    art.style.height = Math.round(height * ratio) + "px";
    image.node.style.imageRendering = smoothing.checked ? "auto" : "pixelated";
    const [x, y, w, h] = sliceGrid();
    const shown = scale() === "9grid" && [x, y, w, h].every(Number.isInteger) &&
      x >= 0 && y >= 0 && w >= 0 && h >= 0 && x + w <= width && y + h <= height;
    guides.hidden = !shown;
    if (shown) {
      guideLines[0].style.left = (x / width * 100) + "%";
      guideLines[1].style.top = (y / height * 100) + "%";
      guideLines[2].style.left = ((x + w) / width * 100) + "%";
      guideLines[3].style.top = ((y + h) / height * 100) + "%";
    }
  }

  function update() {
    form.disabled = !info || readOnly || busy || loading;
    if (vector) for (const field of dimensionFields) field.disabled = !info?.settings.vectorSize;
    guides.classList.toggle("editable", !form.disabled);
    importing.disabled = !info?.file.mime || readOnly || busy || loading;
    cut.disabled = !["image/png", "image/x-tga"].includes(info?.file.mime) || !image || readOnly || busy || loading;
    save.disabled = apply.disabled = busy || loading || !dirty();
    close.disabled = busy;
    sliceRow.hidden = scale() !== "9grid";
    tileRow.hidden = sliceRow.hidden;
    customQuality.hidden = qualityOption.value !== "custom";
    paint();
  }

  function showMeasures(bytes) {
    const dimensions = sourceSize();
    for (const [axis, field] of dimensionFields.entries()) {
      const value = dimensions[axis];
      field.value = vector ? String(value ?? "") : Number.isFinite(value) ? integer.format(value) : "—";
    }
    size.value = bytesLabel(bytes);
    size.title = integer.format(bytes) + " " + t("bayt", bytes === 1 ? "byte" : "bytes");
  }

  function syncFields(metadata) {
    info = metadata;
    trimmedSlice = undefined;
    const state = info.settings;
    for (const field of mode.inputs) field.checked = field.value === state.scale;
    setSliceFields(state.grid);
    for (const { bit, input } of tileFields) input.checked = Boolean(state.gridTile & bit);
    smoothing.checked = state.smoothing;
    const qualitySelect = select(qualityChoices, state.qualityOption);
    qualitySelect.title = qualityOption.title;
    qualityOption.replaceWith(qualitySelect);
    qualityOption = qualitySelect;
    quality.value = Number.isInteger(state.quality) ? String(state.quality) : "";
    const atlasSelect = select([
      mainAtlas,
      ...info.atlases.map(({ value, name }) => [value, name]),
      ["alone", t("Tekil · 2’nin kuvveti", "Standalone · power of two")],
      ["alone_npot", t("Tekil · orijinal boyut", "Standalone · original size")],
      ["alone_mof", t("Tekil · 4’ün katı", "Standalone · multiple of four")]
    ], state.atlas);
    atlas.replaceWith(atlasSelect);
    atlas = atlasSelect;
    padding.checked = state.duplicatePadding;
    trim.checked = state.disableTrim;
    showMeasures(info.file.size);
    update();
  }

  async function loadPreview(data, sourceSize = data.size) {
    const url = URL.createObjectURL(data);
    const node = element("img");
    node.alt = resource.name;
    node.src = url;
    try {
      await node.decode().catch(() => { throw new Error(t("Görsel çözümlenemedi.", "The image could not be decoded.")); });
      if (closed) return false;
      if (!node.naturalWidth || !node.naturalHeight) throw new Error(t("Görsel boyutu okunamadı.", "Could not read the image dimensions."));
      const old = previewUrl;
      if (image) image.node.replaceWith(node);
      else art.prepend(node);
      image = { node, width: node.naturalWidth, height: node.naturalHeight };
      previewUrl = url;
      if (old) URL.revokeObjectURL(old);
      notice.hidden = true;
      art.hidden = false;
      showMeasures(sourceSize);
      return true;
    } finally {
      if (previewUrl !== url) URL.revokeObjectURL(url);
    }
  }

  async function stage(data) {
    const { mime } = info.file;
    const bytes = data.size <= MAX_IMAGE_BYTES ? new Uint8Array(await data.arrayBuffer()) : null;
    const dimensions = imageSize(bytes, mime);
    if (!dimensions) {
      const format = mime === "image/png" ? "PNG" : mime === "image/x-tga" ? "TGA" : "JPEG";
      throw new Error(t(
        `Kaynak ile aynı biçimde bir ${format} seçin. Dosya boyutu 64 MiB sınırını aşmamalı.`,
        `Choose a ${format} file to match the source. The file must be 64 MiB or smaller.`
      ));
    }
    if (!withinImagePreviewLimit(...dimensions)) throw new Error(t("Yeni görsel önizleme boyutu sınırını aşıyor.", "The replacement image exceeds the preview size limit."));
    const source = data.type === mime ? data : data.slice(0, data.size, mime);
    const preview = mime === "image/x-tga" ? await tgaPng(bytes) : source;
    if (!preview) throw new Error(t("TGA görseli çözümlenemedi.", "The TGA image could not be decoded."));
    if (!await loadPreview(preview, source.size)) return false;
    replacement = source;
    say(t("Görsel kaydedilmeye hazır.", "The image is ready to save."));
    return true;
  }

  async function crop() {
    if (cut.disabled) return;
    const w = image.width, h = image.height;
    if (!withinImagePreviewLimit(w, h)) {
      say(t("16 megapikselden büyük görseller kırpılamıyor.", "Trimming supports images up to 16 megapixels."), true);
      return;
    }
    busy = true;
    update();
    try {
      let canvas, pixels, decoded;
      if (info.file.mime === "image/x-tga") {
        const sourceUrl = assetFileUrl(workspaceId, info.file.path, info.revision);
        const source = replacement ?? await checkedRequest(sourceUrl, { signal: initialRequest.signal });
        decoded = decodeTga(new Uint8Array(await source.arrayBuffer()));
        if (decoded?.width !== w || decoded?.height !== h) {
          throw new Error(t("TGA görseli çözümlenemedi.", "The TGA image could not be decoded."));
        }
        pixels = decoded.pixels;
      } else {
        canvas = element("canvas");
        canvas.width = w;
        canvas.height = h;
        const context = canvas.getContext("2d", { willReadFrequently: true });
        context.drawImage(image.node, 0, 0);
        pixels = context.getImageData(0, 0, w, h).data;
      }
      const bounds = visibleAlphaBounds(pixels, w, h);
      if (!bounds || (bounds[2] === w && bounds[3] === h)) {
        say(bounds
          ? t("Kırpılacak saydam kenar yok.", "There are no transparent edges to trim.")
          : t("Görselin tamamı saydam.", "The entire image is transparent."));
        return;
      }
      let data;
      if (decoded) {
        const bytes = encodeTgaCrop(decoded, bounds);
        if (bytes) data = new Blob([bytes], { type: "image/x-tga" });
      } else {
        const next = element("canvas");
        next.width = bounds[2];
        next.height = bounds[3];
        next.getContext("2d").drawImage(canvas, ...bounds, 0, 0, bounds[2], bounds[3]);
        data = await new Promise((resolve) => next.toBlob(resolve, "image/png"));
      }
      if (!data) throw new Error(t("Kırpılan görsel oluşturulamadı.", "Could not create the trimmed image."));
      const grid = sliceGrid();
      if (!await stage(data)) return;
      if (grid.every(Number.isSafeInteger)) {
        trimmedSlice = adjustedSlice(grid, bounds);
        setSliceFields(trimmedSlice);
        if (!trimmedSlice && scale() === "9grid") {
          say(t("Kırpılan görsel için dilim alanını yeniden girin.", "Enter a new slice rectangle for the trimmed image."));
        }
      }
    } catch (error) {
      say(error.message, true);
    } finally {
      busy = false;
      update();
    }
  }

  async function checkedRequest(url, options) {
    let response;
    try { response = await request(url, options); }
    catch (cause) {
      if (cause instanceof TypeError) throw new Error(t("Görsel kaynağı servisine bağlanılamadı.", "Could not connect to the image resource service."));
      throw cause;
    }
    if (!response.ok) {
      const failure = await response.json().catch(() => ({}));
      throw new Error(failure.message || t("Görsel kaynağı işlemi tamamlanamadı.", "Could not complete the image resource operation."));
    }
    return response;
  }

  async function persist(closeAfter) {
    if (readOnly || busy || loading || !dirty()) return;
    const proposed = settings();
    if (proposed.vectorSize && !withinImagePreviewLimit(...proposed.vectorSize)) {
      say(t("SVG boyutları pozitif tam sayı olmalı ve önizleme sınırını aşmamalı.",
        "SVG dimensions must be positive integers within the preview limit."), true);
      return;
    }
    if (proposed.scale === "9grid" && (!proposed.grid.every(Number.isInteger) ||
        !sliceFields.every((field) => field.checkValidity()))) {
      say(t("Dilim için geçerli X, Y, W ve H değerleri girin.", "Enter valid X, Y, W and H values for the slice."), true);
      return;
    }
    if (proposed.qualityOption === "custom" && (!Number.isInteger(proposed.quality) || !quality.checkValidity())) {
      say(t("Özel kalite 0 ile 100 arasında olmalı.", "Custom quality must be between 0 and 100."), true);
      return;
    }
    const values = JSON.stringify(proposed);
    if (!retry || retry.values !== values || retry.replacement !== replacement) {
      retry = { values, replacement, mutationId: browserUUID() };
    }
    busy = true;
    update();
    say(t("Kaydediliyor…", "Saving…"));
    try {
      const packed = encodeURIComponent(JSON.stringify({
        baseRevision: info.revision, mutationId: retry.mutationId,
        registryHash: info.registry.hash, imageHash: info.file.hash, settings: proposed
      }));
      const response = await checkedRequest(endpoint, {
        method: "POST", body: replacement,
        headers: { "Content-Type": "application/octet-stream", "X-Atolye-Image-Edit": packed }
      });
      const result = await response.json();
      replacement = undefined;
      retry = undefined;
      syncFields(result.image);
      say(result.applied ? t("Görsel kaynağı güncellendi.", "Image resource updated.") : t("Kaydedilecek değişiklik yok.", "No changes to save."));
      try { await onSaved?.(result); }
      catch { say(t("Görsel kaydedildi. Editörü yeniden açarak görünümü güncelleyebilirsiniz.", "Image saved. Reopen the editor to refresh the view."), true); }
      if (closeAfter) dialog.close();
    } catch (error) {
      say(error.message, true);
    } finally {
      busy = false;
      if (!closed) update();
    }
  }

  function requestClose() {
    if (busy) return;
    if (!dirty() || window.confirm(t("Kaydedilmeyen görsel değişiklikleri silinsin mi?", "Discard unsaved changes to this image?"))) dialog.close();
  }

  fileInput.addEventListener("change", async () => {
    const file = fileInput.files?.[0];
    fileInput.value = "";
    if (!file || importing.disabled) return;
    busy = true;
    update();
    try {
      if (await stage(file)) {
        if (trimmedSlice !== undefined && scale() !== "9grid") setSliceFields(info.settings.grid);
        trimmedSlice = undefined;
      }
    } catch (error) { say(error.message, true); }
    finally { busy = false; update(); }
  });
  form.addEventListener("input", update);
  form.addEventListener("change", update);
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    requestClose();
  });
  const observer = new ResizeObserver(paint);
  dialog.addEventListener("close", () => {
    closed = true;
    initialRequest.abort();
    observer.disconnect();
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    dialog.remove();
  }, { once: true });
  document.body.append(dialog);
  update();
  dialog.showModal();
  observer.observe(viewport);
  try {
    const metadataUrl = Number.isSafeInteger(revision) ? endpoint + "&rev=" + encodeURIComponent(revision) : endpoint;
    const response = await checkedRequest(metadataUrl, { signal: initialRequest.signal });
    const metadata = await response.json();
    if (closed) return;
    syncFields(metadata);
    if (info.file.mime === "image/png") fileInput.accept = ".png,image/png";
    else if (info.file.mime === "image/jpeg") fileInput.accept = ".jpg,.jpeg,image/jpeg";
    else if (info.file.mime === "image/x-tga") fileInput.accept = ".tga,image/x-tga,image/x-targa";
    if (readOnly) say(t("Bu revizyon salt okunur.", "This revision is read-only."));
    const imageUrl = assetUrl?.(info.file.path, info.revision) ?? assetPreviewUrl(workspaceId, info.file.path, info.revision);
    if (info.file.mime && (!info.file.width || !info.file.height)) {
      notice.textContent = t("Görsel biçimi okunamadı.", "Could not read the image format.");
    } else if (info.file.width && info.file.height && !withinImagePreviewLimit(info.file.width, info.file.height)) {
      notice.textContent = t("Görsel önizleme sınırını aşıyor.", "The image exceeds the preview size limit.");
    } else {
      const source = await checkedRequest(imageUrl, { signal: initialRequest.signal });
      const data = await source.blob();
      if (!closed) await loadPreview(data, info.file.size);
    }
  } catch (error) {
    if (!closed) {
      notice.textContent = t("Görsel önizlenemedi.", "Could not preview the image.");
      say(error.message, true);
    }
  }
  loading = false;
  if (!closed) update();
}

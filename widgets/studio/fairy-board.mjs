import { refreshPreviewClips, renderPreview } from "./fairy-preview.mjs";
import { readPreviewColorSpace } from "./fairy-blend.mjs";
import { installMiddlePan } from "./fairy-viewport.mjs";
import { initLanguage, locale, t } from "./fairy-i18n.mjs";

initLanguage();
const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const scroll = $("board-scroll");
const board = $("board-groups");
const boardPan = installMiddlePan(scroll, () => board.childElementCount ? board : null, () => refreshPreviewClips(board));
const headers = new Headers({ "Accept-Language": locale });
if (params.get("user")) headers.set("X-Atolye-User", encodeURIComponent(params.get("user")));
if (params.get("role") === "viewer") headers.set("X-Atolye-Role", "viewer");
const components = new Map();
const targets = new WeakMap();
const scheduled = new Set();
let project, catalog, packageName, branch, observer, youTrackSession, colorSpace;
let revision, active = 0, zoom = 1, groupCount = 0;
let editorWindow = window.opener;
const dimensions = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 });

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

async function json(url) {
  let response;
  try { response = await fetch(url, { headers, cache: "no-store" }); }
  catch { throw new Error(t("Ekran panosu servisine bağlanılamadı.", "Could not connect to the screen board service.")); }
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.message || t(
      `Ekran verisi alınamadı (${response.status}).`,
      `Could not load screen data (${response.status}).`
    ));
  }
  return response.json();
}

function apiPath(action, path) {
  const query = new URLSearchParams({ rev: revision });
  if (path) query.set("path", path);
  return "/api/workspaces/" + encodeURIComponent(project.id) + "/" + action + "?" + query;
}

function editorUrl(path) {
  const query = new URLSearchParams({ workspace: project.id });
  if (!youTrackSession) for (const key of ["user", "role"]) if (params.has(key)) query.set(key, params.get(key));
  if (params.has("lang")) query.set("lang", locale);
  if (params.has("rev") && revision != null) query.set("rev", revision);
  if (path) query.set("path", path);
  return "fairy.html?" + query;
}

function openInEditor(event) {
  if (!project || event.defaultPrevented || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const link = event.target.closest("a");
  if (!link) return;
  const url = new URL(link.href);
  if (url.origin !== location.origin) return;
  const request = {
    workspace: project.id,
    path: url.searchParams.get("path"),
    revision: params.has("rev") && revision < project.revision ? revision : null,
  };
  try {
    if (editorWindow && !editorWindow.closed && editorWindow.location.origin === location.origin &&
        !editorWindow.dispatchEvent(new CustomEvent("atolye:open-component", { detail: request, cancelable: true }))) {
      event.preventDefault();
      editorWindow.focus();
      return;
    }
  } catch {
    // A linked tab can navigate away from Atölye.
  }
  const opened = window.open(url.href, "_blank");
  if (opened) {
    editorWindow = opened;
    event.preventDefault();
  }
}

function loadComponent(path) {
  if (!components.has(path)) {
    components.set(path, json(apiPath("component", path)).catch((error) => {
      components.delete(path);
      throw error;
    }));
  }
  return components.get(path);
}

async function renderCard(mount, resource, variant) {
  try {
    const component = await loadComponent(resource.path);
    if (!mount.isConnected) return;
    const result = await renderPreview({
      mount, component, catalog, loadComponent,
      assetUrl: (path) => apiPath("file", path),
      options: { branch: variant, animateMovies: false, colorSpace },
    });
    if (!result.committed) throw new Error(t("Önizleme hazırlanamadı.", "Could not prepare the preview."));
    mount.parentElement.querySelector("small").textContent = result.sourceSize.map((axis) => dimensions.format(axis)).join(" × ");
  } catch (error) {
    mount.replaceChildren(el("span", "muted", error.message));
  }
}

function drain() {
  while (active < 2 && scheduled.size) {
    const mount = scheduled.values().next().value;
    scheduled.delete(mount);
    if (!mount.isConnected) continue;
    observer.unobserve(mount);
    active++;
    const { resource, variant } = targets.get(mount);
    renderCard(mount, resource, variant).finally(() => { active--; drain(); });
  }
}

function groups() {
  const resources = new Map();
  for (const source of catalog.resources) {
    if (source.packageName !== packageName || source.kind !== "component" || source.branch && source.branch !== branch) continue;
    if (source.branch || !resources.has(source.id)) resources.set(source.id, source);
  }
  return [...Map.groupBy(resources.values(), ({ path }) => path.split("/").slice(2, -1).join(" / "))]
    .sort(([a], [b]) => a.localeCompare(b, locale));
}

function nameOf(resource) {
  return resource.name.replace(/\.xml$/i, "");
}

function renderGroups() {
  observer?.disconnect();
  scheduled.clear();
  observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (entry.isIntersecting) scheduled.add(entry.target); else scheduled.delete(entry.target);
    }
    drain();
  }, { root: scroll, rootMargin: "140px 180px" });
  const query = $("board-search").value.trim();
  const search = query.toLocaleLowerCase(locale);
  const fallbackSearch = query.toLowerCase();
  const rendered = [], nav = [new Option(t("Grup seç", "Choose a group"), "")];
  groupCount = 0;
  for (const [folder, resources] of groups()) {
    const label = folder || t("Paket kökü", "Package root");
    if (search && ![label, ...resources.map(nameOf)].some((name) =>
      name.toLocaleLowerCase(locale).includes(search) || name.toLowerCase().includes(fallbackSearch))) continue;
    const group = el("section", "board-group");
    group.tabIndex = -1;
    group.id = "ekran-grubu-" + rendered.length;
    const heading = el("h2", "", label);
    heading.id = group.id + "-ad";
    group.setAttribute("aria-labelledby", heading.id);
    const row = el("div", "board-row");
    const primary = folder.split(" / ").at(-1).toLowerCase();
    const ordered = resources.sort((a, b) => Number(nameOf(b).toLowerCase() === primary) - Number(nameOf(a).toLowerCase() === primary) || nameOf(a).localeCompare(nameOf(b), locale));
    groupCount = Math.max(groupCount, ordered.length);
    for (const resource of ordered) {
      const card = el("a", "board-card");
      card.href = editorUrl(resource.path);
      card.title = resource.path;
      const art = el("div", "board-art");
      art.setAttribute("aria-hidden", "true");
      const caption = el("span", "board-card-name");
      caption.append(el("strong", "", nameOf(resource)), el("small"));
      card.append(art, caption);
      row.append(card);
      targets.set(art, { resource, variant: branch });
    }
    group.append(heading, row);
    rendered.push(group);
    nav.push(new Option(label, group.id));
  }
  board.replaceChildren(...rendered);
  for (const art of board.querySelectorAll(".board-art")) observer.observe(art);
  $("board-group").replaceChildren(...nav);
  $("board-status").hidden = rendered.length > 0;
  $("board-status").textContent = search
    ? t("Bu aramaya uyan ekran grubu bulunamadı.", "No screen groups match this search.")
    : t("Pakette gösterilecek bileşen bulunamadı.", "This package has no components to display.");
}

function openPackage() {
  for (const button of $("board-packages").children) button.setAttribute("aria-current", button.value === packageName);
  params.set("workspace", project.id);
  params.set("package", packageName);
  if (branch) params.set("branch", branch); else params.delete("branch");
  history.replaceState(null, "", "?" + params);
  boardPan.reset();
  scroll.scrollTo(0, 0);
  renderGroups();
}

function setZoom(value) {
  if (!Number.isFinite(value)) return;
  const previous = zoom;
  zoom = Math.min(3, Math.max(.4, value));
  scroll.style.setProperty("--board-zoom", zoom);
  scroll.scrollLeft = scroll.scrollLeft * zoom / previous;
  scroll.scrollTop = scroll.scrollTop * zoom / previous;
  refreshPreviewClips(board);
  const select = $("board-zoom");
  const option = Array.from(select.options).find((item) => Number(item.value) === zoom);
  const readout = select.options[select.options.length - 1];
  readout.hidden = Boolean(option);
  readout.textContent = percent.format(zoom);
  select.value = option?.value ?? "current";
}

$("board-group").addEventListener("change", () => {
  const group = $($("board-group").value);
  if (group) {
    boardPan.reset();
    group.scrollIntoView({ block: "nearest", inline: "start" });
    group.focus({ preventScroll: true });
  }
});
$("board-search").addEventListener("input", renderGroups);
$("board-editor").addEventListener("click", openInEditor);
board.addEventListener("click", openInEditor);
$("board-branch").addEventListener("change", () => { branch = $("board-branch").value; openPackage(); });
$("board-zoom").addEventListener("change", (event) => {
  const width = scroll.clientWidth - 72 - Math.max(0, groupCount - 1) * 7;
  if (event.target.value === "fit") boardPan.reset();
  setZoom(event.target.value === "fit" ? width / Math.max(1, groupCount) / 240 : Number(event.target.value));
});
for (const [id, factor] of [["board-out", 1 / 1.2], ["board-in", 1.2]]) {
  $(id).addEventListener("click", () => setZoom(zoom * factor));
}
scroll.addEventListener("wheel", (event) => {
  if (!event.ctrlKey && !event.metaKey) return;
  event.preventDefault();
  setZoom(zoom * (event.deltaY < 0 ? 1.15 : 1 / 1.15));
}, { passive: false });

try {
  const requested = params.get("workspace");
  const { workspaces, youTrack, nativeColorSpace } = await json("/api/workspaces" + (requested ? "?" + new URLSearchParams({ workspace: requested }) : ""));
  colorSpace = readPreviewColorSpace() ?? nativeColorSpace;
  youTrackSession = Boolean(youTrack);
  if (youTrackSession) {
    headers.delete("X-Atolye-User");
    headers.delete("X-Atolye-Role");
    if (youTrack.subject) headers.set("X-Atolye-Subject", youTrack.subject);
  }
  project = workspaces.find(({ id }) => id === requested);
  if (!project && !params.has("workspace")) project = workspaces[0];
  if (!project) throw new Error(t("Panoyu açmak için önce Atölye’de bir FairyGUI projesi seçin.", "Open a FairyGUI project in Atölye before using the screen board."));
  revision = params.has("rev") ? Number(params.get("rev")) : project.revision;
  catalog = await json(apiPath("catalog"));
  const packages = [...new Set(catalog.packages.map((item) => item.name))];
  packageName = packages.includes(params.get("package")) ? params.get("package") : packages[0];
  const variants = (catalog.branches ?? []).filter(Boolean);
  branch = variants.includes(params.get("branch")) ? params.get("branch") : "";
  const select = $("board-branch");
  select.replaceChildren(new Option(t("Ana kaynak", "Main branch"), ""), ...variants.map((variant) => new Option(variant, variant)));
  select.value = branch;
  $("board-branch-field").hidden = !variants.length;
  $("board-editor").href = editorUrl();
  $("board-title").textContent = project.name;
  $("board-revision").textContent = "R" + catalog.revision;
  for (const name of packages) {
    const button = el("button", "board-package", name);
    button.type = "button";
    button.value = name;
    button.addEventListener("click", () => { packageName = name; openPackage(); });
    $("board-packages").append(button);
  }
  openPackage();
} catch (error) {
  $("board-status").textContent = error.message;
}

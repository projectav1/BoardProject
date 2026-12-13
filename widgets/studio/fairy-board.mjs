import { cancelPreviewRender, createPreviewThumbnail, previewDeviceKey, refreshPreviewClips, renderPreview, setPreviewClipMounts } from "./fairy-preview.mjs";
import { readPreviewColorSpace } from "./fairy-blend.mjs";
import { installMiddlePan } from "./fairy-viewport.mjs";
import { initLanguage, locale, t } from "./fairy-i18n.mjs";
import { matchesYouTrackSubject, youTrackSessionError } from "./fairy-youtrack-session.mjs";
import { createMatrixArtworkImageIndex, installControllerMatrix, matrixArtworkSignature } from "./fairy-matrix.mjs";
import { createMatrixScenes } from "./fairy-matrix-scenarios.mjs";

initLanguage();
const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const scroll = $("board-scroll");
const board = $("board-groups");
const visibleMounts = new Set();
setPreviewClipMounts(scroll, visibleMounts);
const boardPan = installMiddlePan(scroll, () => board.childElementCount ? board : null, () => refreshPreviewClips(scroll));
const headers = new Headers({ "Accept-Language": locale });
if (params.get("user")) headers.set("X-Atolye-User", encodeURIComponent(params.get("user")));
if (params.get("role") === "viewer") headers.set("X-Atolye-Role", "viewer");
const components = new Map();
const targets = new WeakMap();
const scheduled = new Set();
const rendering = new Map();
let project, catalog, packageName, branch, observer, youTrackSession, colorSpace;
let revision, zoom = 1, groupCount = 0;
let matrixAssetsFrom;
let readyMatrixThumbnails;
let detachedArtwork = new WeakMap();
let wheelZoom, wheelZoomFrame;
let sessionProblem, sessionCheck, sessionCheckQueued = false, sessionGeneration = 0;
let editorWindow = window.opener;
const dimensions = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 });
const matrixMode = document.documentElement?.dataset?.boardMode === "matrix";
const matrix = matrixMode ? installControllerMatrix({ document, board, viewport: scroll,
  loadComponent, editorUrl, changed: () => renderGroups() }) : null;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

async function requestJson(url, signal) {
  let response;
  try { response = await fetch(url, { headers, cache: "no-store", signal }); }
  catch { throw new Error(t("Ekran panosu servisine bağlanılamadı.", "Could not connect to the screen board service.")); }
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    const message = error.message || t(
      `Ekran verisi alınamadı (${response.status}).`,
      `Could not load screen data (${response.status}).`
    );
    throw Object.assign(new Error(message), { status: response.status, code: error.error });
  }
  return response.json();
}

async function json(url, signal) {
  if (sessionProblem) throw sessionProblem;
  const generation = sessionGeneration;
  try { return await requestJson(url, signal); }
  catch (error) {
    if (generation === sessionGeneration && youTrackSessionError(error.status, error.code)) pauseBoardSession(error);
    throw error;
  }
}

const workspacesUrl = (id) => "/api/workspaces" + (id ? "?" + new URLSearchParams({ workspace: id }) : "");
const boardWorkspaceId = () => project?.id ?? params.get("workspace");

function pauseBoardSession(error) {
  const first = !sessionProblem;
  sessionProblem = error;
  if (first) {
    readyMatrixThumbnails = undefined;
    resetCardQueue();
  }
  $("board-session-title").textContent = error.message;
  $("board-session-notice").hidden = false;
  board.inert = $("board-editor").inert = true;
  if (first && !sessionCheck && headers.has("X-Atolye-Subject")) void resumeBoardSession();
}

function rememberBoardSession(session) {
  youTrackSession = true;
  headers.delete("X-Atolye-User");
  headers.delete("X-Atolye-Role");
  headers.set("X-Atolye-Subject", session.subject);
}

function resumeBoardSession() {
  const expectedSubject = headers.get("X-Atolye-Subject");
  if (document.hidden || !sessionProblem && !expectedSubject) return;
  if (sessionCheck) {
    if (sessionProblem) sessionCheckQueued = true;
    return sessionCheck;
  }
  const id = boardWorkspaceId();
  const button = $("board-reconnect");
  button.disabled = true;
  sessionCheck = requestJson(workspacesUrl(id), AbortSignal.timeout(5000)).then(async (data) => {
    if (id !== boardWorkspaceId() || expectedSubject !== headers.get("X-Atolye-Subject")) return;
    if (!matchesYouTrackSubject(data.youTrack, expectedSubject, id)) {
      pauseBoardSession(new Error(t("Devam etmek için Atölye’yi önceki YouTrack hesabınızla açın.", "Open Atölye with your previous YouTrack account to continue.")));
      return;
    }
    if (!data.workspaces.some((item) => !id || item.id === id)) {
      pauseBoardSession(new Error(t("Bu çalışma alanına erişilemiyor.", "This workspace is unavailable.")));
      return;
    }
    if (!sessionProblem && expectedSubject === data.youTrack.subject && catalog) return;
    rememberBoardSession(data.youTrack);
    sessionProblem = undefined;
    sessionGeneration++;
    $("board-session-notice").hidden = true;
    board.inert = $("board-editor").inert = false;
    await initialLoad;
    if (catalog) {
      components.clear();
      renderGroups(true);
    } else await loadBoard(data);
  }).catch((error) => {
    if (sessionProblem || youTrackSessionError(error.status, error.code)) pauseBoardSession(error);
  }).finally(() => {
    button.disabled = false;
    sessionCheck = undefined;
    if (sessionCheckQueued) {
      sessionCheckQueued = false;
      if (sessionProblem) void resumeBoardSession();
    }
  });
  return sessionCheck;
}

function apiPath(action, path, atRevision = revision) {
  const query = new URLSearchParams({ rev: atRevision });
  if (path) query.set("path", path);
  return "/api/workspaces/" + encodeURIComponent(project.id) + "/" + action + "?" + query;
}

function editorUrl(path, matrixView) {
  const query = new URLSearchParams({ workspace: project.id });
  if (!youTrackSession) for (const key of ["user", "role"]) if (params.has(key)) query.set(key, params.get(key));
  if (params.has("lang")) query.set("lang", locale);
  if (params.has("rev") && revision != null) query.set("rev", revision);
  if (path) query.set("path", path);
  if (matrixView) query.set("matrixView", JSON.stringify(matrixView));
  return "fairy.html?" + query;
}

function openInEditor(event) {
  if (sessionProblem) { event.preventDefault(); return; }
  if (!project || event.defaultPrevented || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const link = event.target.closest("a");
  if (!link) return;
  const url = new URL(link.href);
  if (url.origin !== location.origin) return;
  const request = {
    workspace: project.id,
    path: url.searchParams.get("path"),
    revision: params.has("rev") && revision < project.revision ? revision : null,
    subject: headers.get("X-Atolye-Subject"),
    matrixView: url.searchParams.get("matrixView"),
  };
  if (request.matrixView) request.sourceRevision = revision;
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

function loadComponent(path, atRevision = revision) {
  const key = atRevision + ":" + path;
  if (!components.has(key)) {
    const pending = json(apiPath("component", path, atRevision)).catch((error) => {
      if (components.get(key) === pending) components.delete(key);
      throw error;
    });
    components.set(key, pending);
  }
  return components.get(key);
}

function copyCardThumbnail(mount, { canvas, guide }) {
  const copy = canvas.cloneNode();
  const context = copy.getContext("2d");
  if (!context) return false;
  context.drawImage(canvas, 0, 0);
  mount.replaceChildren(copy, ...(guide ? [guide.cloneNode(true)] : []));
  return true;
}

function cardThumbnailWidth(mount, width = mount.clientWidth) {
  // shortcut: Cap card backing stores at 768 px wide, use the editor for native-size detail.
  const pixels = width * (mount.ownerDocument?.defaultView?.devicePixelRatio || 1);
  return pixels > 0 ? Math.min(768, Math.ceil(pixels / 64) * 64) : 768;
}

function cardRasterReady(mount, target) {
  const canvas = mount.firstElementChild;
  return target.rasterized && canvas?.localName === "canvas" && canvas.width >= (target.thumbnailWidth ?? cardThumbnailWidth(mount));
}

function restoreCardThumbnail(mount, { thumbnails, viewportKey, finished, thumbnailWidth = cardThumbnailWidth(mount) }) {
  const cached = thumbnails?.get(viewportKey);
  if (!cached || cached.canvas.width < thumbnailWidth ||
      (finished && cached.signature === undefined) || !copyCardThumbnail(mount, cached)) return false;
  detachedArtwork.delete(mount);
  thumbnails.delete(viewportKey);
  thumbnails.set(viewportKey, cached);
  mount.parentElement.querySelector("small").textContent = cached.label;
  finished?.(cached.signature);
  return true;
}

async function renderCard(mount, target) {
  const job = rendering.get(mount);
  const current = () => job && rendering.get(mount) === job && mount.isConnected;
  const atRevision = revision;
  const load = (path) => current() ? loadComponent(path, atRevision) : undefined;
  let releaseThumbnail;
  try {
    const { thumbnails, pendingThumbnails, finished, resource, variant, options: { component: scene, ...previewOptions } = {} } = target;
    let art = target.artwork;
    let component;
    if (!art) {
      component = scene ?? await load(resource.path);
      if (!current()) return;
      if (thumbnails && target.viewportKey === undefined) {
        target.viewportKey = JSON.stringify([variant, target.sceneKey, previewDeviceKey(component.root, catalog, previewOptions)]);
      }
    }
    const key = target.viewportKey;
    if (thumbnails && key) {
      if (restoreCardThumbnail(mount, target)) return;
      const pending = pendingThumbnails.get(key);
      if (pending) return { waitingForThumbnail: pending };
      const { promise, resolve } = Promise.withResolvers();
      pendingThumbnails.set(key, promise);
      releaseThumbnail = () => {
        if (pendingThumbnails.get(key) === promise) pendingThumbnails.delete(key);
        resolve();
      };
      job.signal.addEventListener("abort", releaseThumbnail, { once: true });
    }
    if (!art) {
      const pending = renderPreview({
        mount, component, catalog, loadComponent: load, assetsFrom: matrix ? matrixAssetsFrom : undefined,
        assetUrls: target.assetUrls,
        assetUrl: (path) => apiPath("file", path, atRevision),
        options: { branch: variant, animateMovies: false, colorSpace,
          ...(matrix && { showSafeArea: true, staticThumbnail: true }), ...previewOptions },
      });
      if (matrix) matrixAssetsFrom = mount;
      const result = await pending;
      if (!current()) return;
      if (!result.committed) throw new Error(t("Önizleme hazırlanamadı.", "Could not prepare the preview."));
      target.label = (matrix ? result.size : result.sourceSize).map((axis) => dimensions.format(axis)).join(" × ");
      mount.parentElement.querySelector("small").textContent = target.label;
      target.artwork = art = mount.firstElementChild;
      if (thumbnails && finished) target.signature = matrixArtworkSignature(art, target.imageIndex);
      finished?.(target.signature);
    }
    if (!current()) return;
    let rasterWidth;
    if (matrix && art?.localName === "svg") {
      const width = target.thumbnailWidth ?? cardThumbnailWidth(mount);
      const thumbnail = await createPreviewThumbnail(art, target.assets, current, job.signal, width);
      if (!current()) return;
      if (thumbnail) {
        rasterWidth = width;
        detachedArtwork.delete(mount);
        const canvas = thumbnail.localName === "canvas" ? thumbnail : thumbnail.firstElementChild;
        const entry = thumbnails && { canvas, guide: canvas.nextElementSibling, label: target.label, signature: target.signature };
        if (!entry || !copyCardThumbnail(mount, entry)) mount.replaceChildren(thumbnail);
        else {
          // Keep the reusable source detached so it never retains a replaced grid.
          thumbnails.delete(target.viewportKey);
          thumbnails.set(target.viewportKey, entry);
          if (thumbnails.size > 32) thumbnails.delete(thumbnails.keys().next().value);
        }
      }
    }
    if (!visibleMounts.has(mount)) detachCardArtwork(mount);
    return { rasterWidth };
  } catch (error) {
    if (current() && !sessionProblem) mount.replaceChildren(el("span", "muted", error.message));
  } finally {
    if (releaseThumbnail) {
      job.signal.removeEventListener("abort", releaseThumbnail);
      releaseThumbnail();
    }
  }
}

function detachCardArtwork(mount) {
  const artwork = matrix && mount.firstElementChild;
  if (artwork?.localName === "canvas" && targets.get(mount)?.rasterized) {
    // The shared thumbnail remains in the bounded cache.
    artwork.width = artwork.height = 0;
    mount.replaceChildren();
    return;
  }
  if (artwork?.localName !== "svg") return;
  detachedArtwork.set(mount, artwork);
  artwork.remove();
}

function cancelCardRender(mount) {
  const job = rendering.get(mount);
  if (!job) return;
  rendering.delete(mount);
  job.abort();
  cancelPreviewRender(mount);
}

const viewportMounts = new Set();
let viewportObserver, thumbnailResizeObserver, matrixScrollTimer;

function resetCardQueue() {
  observer?.disconnect();
  viewportObserver?.disconnect();
  thumbnailResizeObserver?.disconnect();
  observer = undefined;
  viewportObserver = undefined;
  thumbnailResizeObserver = undefined;
  matrixAssetsFrom = undefined;
  detachedArtwork = new WeakMap();
  scheduled.clear();
  visibleMounts.clear();
  viewportMounts.clear();
  if (matrixScrollTimer !== undefined) {
    clearTimeout(matrixScrollTimer);
    matrixScrollTimer = undefined;
  }
  for (const mount of rendering.keys()) cancelCardRender(mount);
}

function drain() {
  const scrolling = matrixScrollTimer !== undefined;
  if (!sessionProblem && scrolling) for (const mount of rendering.keys()) {
    if (viewportMounts.has(mount)) continue;
    cancelCardRender(mount);
    if (visibleMounts.has(mount)) scheduled.add(mount);
  }
  const concurrency = scrolling ? 1 : 2;
  while (!sessionProblem && scheduled.size && rendering.size < concurrency) {
    let foreground;
    for (const mount of scheduled) {
      if (viewportMounts.has(mount)) { foreground = mount; break; }
    }
    if (scrolling && !foreground) return;
    const mount = foreground ?? scheduled.values().next().value;
    scheduled.delete(mount);
    const target = targets.get(mount);
    if (!target || !mount.isConnected || target.waitingForThumbnail || rendering.has(mount) || cardRasterReady(mount, target)) continue;
    const job = new AbortController();
    rendering.set(mount, job);
    renderCard(mount, target).then(({ waitingForThumbnail, rasterWidth } = {}) => {
      if (rendering.get(mount) !== job) return;
      rendering.delete(mount);
      if (waitingForThumbnail) {
        target.waitingForThumbnail = waitingForThumbnail;
        void waitingForThumbnail.then(() => {
          target.waitingForThumbnail = undefined;
          if (targets.get(mount) !== target || !visibleMounts.has(mount) || !mount.isConnected) return;
          scheduled.add(mount);
          drain();
        });
      } else if (target.thumbnails && mount.firstElementChild?.localName === "canvas") {
        target.rasterized = true;
        delete target.finished;
        // A zoom during decoding can rerasterize the same artwork before releasing it.
        if (target.thumbnailWidth > rasterWidth && !cardRasterReady(mount, target)) scheduled.add(mount);
        else delete target.artwork;
      } else {
        targets.delete(mount);
        thumbnailResizeObserver?.unobserve(mount);
      }
      drain();
    });
  }
}

function settleMatrixScroll() {
  const started = matrixScrollTimer === undefined;
  clearTimeout(matrixScrollTimer);
  matrixScrollTimer = setTimeout(() => {
    matrixScrollTimer = undefined;
    drain();
  }, 120);
  if (started) drain();
}

function observeCards() {
  const resizeBox = typeof ResizeObserverEntry === "function" && "devicePixelContentBoxSize" in ResizeObserverEntry.prototype
    ? { box: "device-pixel-content-box" } : undefined;
  if (matrix) {
    if (typeof ResizeObserver === "function") {
      const resizedCards = new ResizeObserver((entries) => {
        if (thumbnailResizeObserver !== resizedCards) return;
        for (const { target: mount, contentRect } of entries) {
          const target = targets.get(mount);
          if (!target || !mount.isConnected || !visibleMounts.has(mount)) continue;
          target.thumbnailWidth = cardThumbnailWidth(mount, contentRect.width);
          if (target.rasterized && !rendering.has(mount) && !cardRasterReady(mount, target) &&
              !restoreCardThumbnail(mount, target)) scheduled.add(mount);
        }
        drain();
      });
      thumbnailResizeObserver = resizedCards;
    }
    const viewportCards = new IntersectionObserver((entries) => {
      if (viewportObserver !== viewportCards) return;
      for (const { target: mount, isIntersecting } of entries) {
        if (isIntersecting && mount.isConnected && targets.has(mount)) viewportMounts.add(mount);
        else viewportMounts.delete(mount);
      }
      drain();
    }, { root: scroll });
    viewportObserver = viewportCards;
  }
  const visibleCards = new IntersectionObserver((entries) => {
    if (observer !== visibleCards) return;
    for (const { target: mount, isIntersecting, boundingClientRect } of entries) {
      if (!isIntersecting || !mount.isConnected) {
        visibleMounts.delete(mount);
        viewportMounts.delete(mount);
        scheduled.delete(mount);
        thumbnailResizeObserver?.unobserve(mount);
        if (matrix) cancelCardRender(mount);
        if (mount.isConnected) detachCardArtwork(mount);
        continue;
      }
      const entered = !visibleMounts.has(mount);
      visibleMounts.add(mount);
      const target = targets.get(mount);
      if (entered && target?.thumbnails) target.thumbnailWidth = cardThumbnailWidth(mount, boundingClientRect?.width);
      if (target && !rendering.has(mount) && (!target.rasterized ||
          !cardRasterReady(mount, target) && !restoreCardThumbnail(mount, target))) scheduled.add(mount);
      if (entered) {
        if (target) thumbnailResizeObserver?.observe(mount, resizeBox);
        const artwork = detachedArtwork.get(mount);
        if (artwork) {
          detachedArtwork.delete(mount);
          mount.append(artwork);
        }
        if (mount.firstElementChild) refreshPreviewClips(mount.firstElementChild);
      }
    }
    drain();
  }, { root: scroll, rootMargin: "140px 180px" });
  observer = visibleCards;
  return visibleCards;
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

function renderMatrixHosts(context) {
  const select = $("matrix-host");
  select.disabled = !context;
  const options = [new Option(t("Otomatik", "Automatic"), "auto"),
    new Option(t("Tüm bileşenler · Tek başına", "All components · Standalone"), "standalone")];
  if (context?.hasProfile) options.unshift(new Option(t("Proje senaryoları", "Project scenarios"), "profile"));
  for (const host of context?.hosts ?? []) {
    const label = host.path.split("/").slice(1).join(" / ").replace(/\.xml$/i, "");
    options.push(new Option(label, host.path));
  }
  select.replaceChildren(...options);
  select.value = context?.mode ?? "auto";
  select.title = select.selectedOptions[0]?.textContent ?? "";
}

function renderGroups(preserveView = false) {
  if (!catalog) return;
  const groupSelect = $("board-group");
  const selectedGroup = groupSelect.value;
  const position = preserveView === true && [scroll.scrollLeft, scroll.scrollTop];
  resetCardQueue();
  const visibleCards = observeCards();
  if (matrix) {
    if (readyMatrixThumbnails?.catalog !== catalog || readyMatrixThumbnails.revision !== revision ||
        readyMatrixThumbnails.generation !== sessionGeneration ||
        readyMatrixThumbnails.colorSpace !== colorSpace) {
      readyMatrixThumbnails = { catalog, revision, generation: sessionGeneration, colorSpace,
        thumbnails: new Map(), pendingThumbnails: new Map(), assets: new Map(), assetUrls: new Map(),
        imageIndex: createMatrixArtworkImageIndex() };
    }
    const cache = readyMatrixThumbnails;
    const { thumbnails, pendingThumbnails, assets, assetUrls, imageIndex } = cache;
    const query = $("board-search").value.trim().toLocaleLowerCase(locale);
    const deviceProfiles = [...catalog.settings?.Adaptation?.devices ?? [], ...catalog.deviceProfiles ?? []];
    const atRevision = revision;
    const mode = params.get("matrixHost"), linkedPath = params.get("component");
    if (cache.packageName !== packageName || cache.branch !== branch || cache.mode !== mode || cache.linkedPath !== linkedPath) {
      cache.packageName = packageName;
      cache.branch = branch;
      cache.mode = mode;
      cache.linkedPath = linkedPath;
      cache.context = createMatrixScenes(catalog, packageName, branch, (path) => loadComponent(path, atRevision), { mode, linkedPath });
      renderMatrixHosts(cache.context);
      const linked = linkedPath && catalog.resources.find(({ path }) => path === linkedPath);
      cache.preferredComponent = linked && cache.context?.resources.find(({ id, packageId }) => id === linked.id && packageId === linked.packageId)?.path;
    }
    const context = cache.context;
    return matrix.render({ workspace: project.id, packageName, query, branch, deviceProfiles, preferredComponent: cache.preferredComponent, preferredDevice: params.get("device"),
      host: context?.host, scenes: context?.scenes, mode: context?.mode, placement: context?.placement,
      resources: context?.resources ?? [],
      schedule(mount, resource, options, finished, sceneKey) {
        if (observer !== visibleCards) return;
        targets.set(mount, { resource, variant: branch, options, finished, sceneKey, thumbnails, pendingThumbnails, assets, assetUrls, imageIndex });
        viewportObserver?.observe(mount);
        visibleCards.observe(mount);
      },
      cancelCards(section) {
        for (const mount of section.querySelectorAll(".board-art")) {
          scheduled.delete(mount);
          visibleMounts.delete(mount);
          viewportMounts.delete(mount);
          targets.delete(mount);
          detachedArtwork.delete(mount);
          viewportObserver?.unobserve(mount);
          thumbnailResizeObserver?.unobserve(mount);
          visibleCards.unobserve(mount);
          cancelCardRender(mount);
        }
        drain();
      },
    }, preserveView);
  }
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
  groupSelect.replaceChildren(...nav);
  if (position) {
    groupSelect.value = selectedGroup;
    scroll.scrollTo(...position);
  }
  $("board-status").hidden = rendered.length > 0;
  $("board-status").textContent = search
    ? t("Bu aramaya uyan ekran grubu bulunamadı.", "No screen groups match this search.")
    : t("Pakette gösterilecek bileşen bulunamadı.", "This package has no components to display.");
}

function openPackage(preserveView = false) {
  for (const button of $("board-packages").children) button.setAttribute("aria-current", button.value === packageName);
  params.set("workspace", project.id);
  if (packageName) params.set("package", packageName); else params.delete("package");
  if (branch) params.set("branch", branch); else params.delete("branch");
  history.replaceState(null, "", "?" + params);
  const matrixLink = $("board-matrix");
  if (matrixLink) matrixLink.href = "fairy-matrix.html?" + params;
  const overview = $("board-overview");
  if (overview) overview.href = "fairy-board.html?" + params;
  if (!preserveView) {
    boardPan.reset();
    scroll.scrollTo(0, 0);
  }
  return renderGroups(preserveView);
}

function setZoom(value) {
  if (!Number.isFinite(value)) return;
  wheelZoom = undefined;
  const previous = zoom;
  zoom = Math.min(3, Math.max(.4, value));
  if (zoom !== previous) {
    const { scrollLeft, scrollTop } = scroll;
    scroll.style.setProperty("--board-zoom", zoom);
    scroll.scrollTo(scrollLeft * zoom / previous, scrollTop * zoom / previous);
    refreshPreviewClips(scroll);
  }
  const select = $("board-zoom");
  const option = Array.from(select.options).find((item) => Number(item.value) === zoom);
  const readout = select.options[select.options.length - 1];
  readout.hidden = Boolean(option);
  readout.textContent = percent.format(zoom);
  select.value = option?.value ?? "current";
}

function zoomFromWheel(event) {
  if (!event.ctrlKey && !event.metaKey || !event.deltaY) return;
  event.preventDefault();
  const previous = wheelZoom ?? zoom;
  const next = Math.min(3, Math.max(.4, previous * (event.deltaY < 0 ? 1.15 : 1 / 1.15)));
  if (next === previous) return;
  wheelZoom = next;
  if (wheelZoomFrame !== undefined) return;
  wheelZoomFrame = window.requestAnimationFrame(() => {
    wheelZoomFrame = undefined;
    if (wheelZoom !== undefined) setZoom(wheelZoom);
  });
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
if (matrix) scroll.addEventListener("scroll", settleMatrixScroll, { passive: true });
$("board-editor").addEventListener("click", openInEditor);
board.addEventListener("click", openInEditor);
$("board-branch").addEventListener("change", () => { branch = $("board-branch").value; openPackage(); });
if (matrix) $("matrix-host").addEventListener("change", (event) => {
  params.set("matrixHost", event.target.value);
  openPackage();
});
$("board-zoom").addEventListener("change", (event) => {
  const width = scroll.clientWidth - 72 - Math.max(0, groupCount - 1) * 7;
  if (event.target.value === "fit") boardPan.reset();
  setZoom(event.target.value === "fit" ? (matrix ? 1 : width / Math.max(1, groupCount) / 240) : Number(event.target.value));
});
for (const [id, factor] of [["board-out", 1 / 1.2], ["board-in", 1.2]]) {
  $(id).addEventListener("click", () => setZoom(zoom * factor));
}
scroll.addEventListener("wheel", zoomFromWheel, { passive: false });

function renderBoardNavigation() {
  const packages = [...new Set(catalog.packages.map((item) => item.name))];
  if (!packages.includes(packageName)) {
    const withComponents = new Set(catalog.resources.filter(item => item.kind === "component" && !item.branch).map(item => item.packageName));
    packageName = packages.find(name => withComponents.has(name)) ?? packages[0];
    params.delete("matrixHost");
  }
  const variants = (catalog.branches ?? []).filter(Boolean);
  if (!variants.includes(branch)) branch = "";
  const select = $("board-branch");
  select.replaceChildren(new Option(t("Ana kaynak", "Main branch"), ""), ...variants.map((variant) => new Option(variant, variant)));
  select.value = branch;
  $("board-branch-field").hidden = !variants.length;
  $("board-editor").href = editorUrl();
  $("board-title").textContent = project.name;
  $("board-revision").textContent = "R" + catalog.revision;
  $("board-packages").replaceChildren(...packages.map((name) => {
    const button = el("button", "board-package", name);
    button.type = "button";
    button.value = name;
    button.addEventListener("click", () => {
      if (packageName !== name) params.delete("matrixHost");
      packageName = name;
      openPackage();
    });
    return button;
  }));
}

async function refreshBoard() {
  const button = $("board-refresh"), status = $("board-refresh-status");
  if (button.disabled || !project || !catalog || sessionProblem) return;
  if (params.has("rev")) {
    status.textContent = t(`Geçmiş revizyon R${revision} açık.`, `Historical revision R${revision} is open.`);
    return;
  }
  const generation = sessionGeneration, owner = project.id;
  const current = () => generation === sessionGeneration && owner === project?.id && !sessionProblem;
  button.disabled = true;
  status.textContent = t("Revizyon denetleniyor…", "Checking revision…");
  try {
    const { revision: nextRevision } = await json(apiPath("view"), AbortSignal.timeout(8000));
    if (!current()) { status.textContent = ""; return; }
    if (nextRevision === revision) {
      status.textContent = t(`R${revision} güncel.`, `R${revision} is up to date.`);
      return;
    }
    const invalid = t("Pano revizyonu doğrulanamadı.", "Could not verify the board revision.");
    if (!Number.isSafeInteger(nextRevision) || nextRevision < revision) throw new Error(invalid);
    const nextCatalog = await json(apiPath("catalog", undefined, nextRevision), AbortSignal.timeout(30000));
    if (!current()) { status.textContent = ""; return; }
    if (nextCatalog.revision !== nextRevision || nextCatalog.workspaceId !== owner) throw new Error(invalid);
    revision = nextRevision;
    catalog = nextCatalog;
    project = { ...project, revision };
    components.clear();
    renderBoardNavigation();
    await openPackage(true);
    status.textContent = current() ? t(`R${revision} yüklendi.`, `Loaded R${revision}.`) : "";
  } catch (error) {
    status.textContent = sessionProblem ? error.message : current() ? error.message : "";
  } finally {
    button.disabled = false;
  }
}

async function loadBoard(data) {
  try {
    const requested = params.get("workspace");
    const { workspaces, youTrack, nativeColorSpace } = data ?? await json(workspacesUrl(requested));
    colorSpace = readPreviewColorSpace() ?? nativeColorSpace;
    if (youTrack) rememberBoardSession(youTrack);
    project = workspaces.find(({ id }) => id === requested);
    if (!project && !params.has("workspace")) project = workspaces[0];
    if (!project) throw new Error(t("Panoyu açmak için önce Atölye’de bir FairyGUI projesi seçin.", "Open a FairyGUI project in Atölye before using the screen board."));
    revision = params.has("rev") ? Number(params.get("rev")) : project.revision;
    catalog = await json(apiPath("catalog"));
    packageName = params.get("package");
    branch = params.get("branch");
    renderBoardNavigation();
    openPackage();
    if (matrix) $("board-refresh").disabled = false;
  } catch (error) {
    $("board-status").textContent = error.message;
  }
}

$("board-reconnect").addEventListener("click", resumeBoardSession);
$("board-refresh")?.addEventListener("click", refreshBoard);
for (const type of ["focus", "pageshow", "online"]) window.addEventListener(type, resumeBoardSession);
document.addEventListener("visibilitychange", resumeBoardSession);
const initialLoad = loadBoard();

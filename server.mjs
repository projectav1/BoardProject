import { randomUUID } from 'node:crypto';
import { createReadStream, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { lstat, readdir, readFile, realpath, stat } from 'node:fs/promises';
import { createServer as createHttpServer } from 'node:http';
import { homedir } from 'node:os';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { constants as zlibConstants, createGzip, gzip, gunzip } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { inspectProject, parseXml, applyXmlOperations, normalizeLegacyLoader3D } from './lib/fairy-project.mjs';
import { openFairyStore, pathKey, RequestError, sha256 } from './lib/fairy-store.mjs';
import { sourceZip } from './lib/fairy-zip.mjs';
import { createNativePublisher } from './lib/fairy-native.mjs';
import { createLanAccess } from './lib/fairy-lan.mjs';
import { prepareResourcePackage, readResourcePackage } from './lib/fairy-transfer.mjs';
import { createYouTrackBridge, youTrackConnectPage } from './lib/fairy-youtrack.mjs';
import { imageRegistry, imageSize, rasterMime, readImageResource, readStaticPngSize, replacementSize, updateImageResource } from './lib/fairy-image.mjs';
import { tgaPng } from './widgets/studio/fairy-image-binary.mjs';
import { toolbarCursorArea, validPanelPopupCursorKey } from './widgets/studio/fairy-cursor-controls.mjs';
import { validSharedInputEdit, validSharedInputRestore, validSharedInputText } from './widgets/studio/fairy-input.mjs';
import { isLatestSharedSample, liveObservationFields, livePanelFields, livePanelNames, liveSceneField, liveSceneFields, liveXmlName,
  patchLiveScene, validLivePopupScroll } from './widgets/studio/fairy-live-scene.mjs';
import { apiLanguage, localizedError, localizedWarnings, localizedJob, localizedHistory } from './lib/fairy-api-language.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const gzipBytes = promisify(gzip);
const gunzipBytes = promisify(gunzip);
const uuidPattern = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const hashPattern = /^[a-f0-9]{64}$/;
const maxFile = 64 * 1024 * 1024;
const maxProject = 1024 * 1024 * 1024;
const maxFiles = 10000;
const uploadLifetime = 30 * 60 * 1000;
const cursorLifetime = 5000;
const cursorWait = 650;
const cursorColors = ['#7fbcff', '#f5a66b', '#57dbc3', '#cd9eff', '#ff91a8', '#b4d978', '#f4d272', '#8bbeef', '#ffaaed', '#86dc88', '#a4aaff', '#75dbe9'];
const cursorAreas = new Set(['canvas', 'topbar', 'library', 'hierarchy', 'inspector', 'tabs', 'tools', 'states', 'strip', 'rail', 'footer', 'workspace']);
const liveBodyLimit = 1024 * 1024;
const liveViewerBodyLimit = 8 * 1024;
const liveNodeLimit = 4500;
const liveStringLimit = 64 * 1024;
const livePanelLength = 60000;
const livePanelLimit = 512 * 1024;
const liveInteractionLifetime = 3000;
const liveInteractionLimit = 32;
const liveInteractionBatchLimit = 20;
const liveInteractionBatchBytes = 6 * 1024;
const liveDragMoveLimit = 8;
const liveDragSampleLimit = 32;
const liveDragElapsedLimit = 86_400_000;
const livePlayKinds = new Set(['play', 'play-press', 'play-release', 'play-scroll', 'play-scroll-drag', 'play-slider', 'play-input']);
const livePlayModifierKeys = ['shiftKey', 'ctrlKey', 'metaKey'];
const liveInteractionKinds = new Set(['activate', 'open', 'close', 'choose', 'popup-scroll', 'select-node', ...livePlayKinds]);
const liveCoordinateLimit = 1e7;
const liveScrollDeltaLimit = 4096;
const livePeerPattern = /^[a-f0-9]{24}$/;
const liveKeyPattern = /^[A-Za-z0-9_:-]{1,500}$/;
const liveScrollKeyPattern = /^root[:/][A-Za-z0-9_:-]+(?:\/[A-Za-z0-9_:-]+)*$/;
const prototypeKeys = new Set(['__proto__', 'constructor', 'prototype']);
const liveMapOptions = ['pages', 'objectVisibility', 'interactions'];
const liveOptions = ['device', 'orientation', 'safeArea', 'showSafeArea', 'branch', 'transition', 'sampleValues', 'playing', 'playSession',
  'hiddenIds', 'observation', 'groupScope', 'colorSpace', 'templateDrafts', 'visibilityByScope', ...liveMapOptions];
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const projectAssets = /^assets(?:_[^/]+)?\//;
const jsonSettings = /^settings\/[^/]+\.json$/i;
const commonSettingsPath = 'settings/Common.json';
const componentPreloadLimit = 48;
const componentPreloadInput = 512 * 1024;
const componentPreloadOutput = 1024 * 1024;

// An optional local comparison preset is independent of the project source and exports.
// Never interpret paths or executable code from an uploaded project description.
const comparisonDirectory = join(process.env.LOCALAPPDATA || join(homedir(), '.config'), 'Atolye', 'profiles');

export async function readMatrixProfile(catalog) {
  if (!/^[a-zA-Z0-9_-]{1,96}$/.test(catalog.id)) return;
  let profile;
  try {
    const file = join(comparisonDirectory, 'project-' + catalog.id + '.json');
    profile = JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, ''));
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn('Cannot load comparison preset:', error.message);
    return;
  }
  if (profile?.projectId !== catalog.id || !Array.isArray(profile.packages)) return;
  const ids = new Set(catalog.packages.map(item => item.id));
  const strings = value => Array.isArray(value) && value.every(item => typeof item === 'string');
  const pairs = value => Array.isArray(value) && value.every(pair => strings(pair) && pair.length === 2);
  const packages = profile.packages.filter(recipe => ids.has(recipe?.packageId) &&
    typeof recipe.host === 'string' && recipe.host && Array.isArray(recipe.cases) && recipe.cases.length &&
    recipe.cases.every(row => Array.isArray(row) && typeof row[0] === 'string' && typeof row[1] === 'string' && pairs(row[2])) &&
    Object.values(recipe.external ?? {}).every(item => item && typeof item === 'object' && pairs(item.pages ?? []) && strings(item.show ?? [])) &&
    Object.values(recipe.showByScenario ?? {}).every(strings) &&
    Object.values(recipe.instanceControllers ?? {}).every(name => typeof name === 'string'));
  if (packages.length) return { projectId: catalog.id, packages };
}

function invalid(message) {
  return new RequestError(400, 'invalid_request', message);
}

function removeStage(filename) {
  try { unlinkSync(filename); } catch (error) { if (error.code !== 'ENOENT') throw error; }
}

function authoringFile(path) {
  return /^[^/]+\.fairy$/i.test(path) || projectAssets.test(path) ||
    /^(?:settings|plugins)\//.test(path) || path === '.objs/fonts.json' || path.startsWith('.objs/metas/');
}

function projectPath(path) {
  if (typeof path !== 'string' || !path || path.length > 460 ||
      path.split('/').some(part => !part || /[<>:"\\|?*\x00-\x1f\x7f]/.test(part) ||
        /[. ]$/.test(part) || /^(?:(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)|\.(?:git|svn|hg|env)(?:\.|$))/i.test(part)) ||
      !authoringFile(path)) {
    throw invalid('Dosya yolu FairyGUI proje köküne ait olmalı.');
  }
  return path;
}

function nativeChild(rootPath, filePath) {
  const distance = relative(rootPath, filePath);
  return !!distance && !isAbsolute(distance) && distance !== '..' && !distance.startsWith('..' + sep);
}

function nameValue(value, fallback) {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || !value.trim() || value.length > 120 || /[\x00-\x1f\x7f]/.test(value)) {
    throw invalid('Çalışma alanı adı 1–120 karakter olmalı.');
  }
  return value.trim();
}

function decodeXml(buffer) {
  return utf8.decode(buffer);
}

function fileRevision(url) {
  const value = url.searchParams.get('rev');
  if (value === null) return undefined;
  if (!/^[1-9][0-9]*$/.test(value) || !Number.isSafeInteger(Number(value))) {
    throw invalid('Revizyon pozitif bir tam sayı olmalı.');
  }
  return Number(value);
}

function checkLocal(request, api, hostedOrigin) {
  const address = request.socket.remoteAddress;
  const host = request.headers.host || '';
  const origin = request.headers.origin;
  const acceptedHost = hostedOrigin ? hostedOrigin === 'https://' + host.toLowerCase() :
    /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?$/i.test(host);
  if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(address) ||
      !acceptedHost || (origin && origin !== (hostedOrigin ?? 'http://' + host)) ||
      (api && request.headers['sec-fetch-site'] === 'cross-site')) {
    throw new RequestError(403, 'forbidden', 'Bu servis yalnızca yerel Atölye oturumuna açıktır.');
  }
}

function localAuthorization(request) {
  const role = request.headers['x-atolye-role'] ?? 'editor';
  let name = request.headers['x-atolye-user'] ?? 'Yerel kullanıcı';
  if (typeof name === 'string' && /%[a-fA-F0-9]{2}/.test(name)) {
    try { name = decodeURIComponent(name); } catch { throw invalid('Kullanıcı adı geçersiz.'); }
  }
  return { role, name };
}

async function body(request, max) {
  const limitError = () => new RequestError(413, 'payload_limit', 'Dosya veya istek boyutu sınırı aşıldı.');
  if (Number(request.headers['content-length'] ?? 0) > max) {
    request.resume();
    throw limitError();
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > max) {
      request.resume();
      throw limitError();
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

async function jsonBody(request, optional = false, limit = 8 * 1024 * 1024, allowGzip = false) {
  const encoding = request.headers['content-encoding']?.toLowerCase();
  if (encoding && encoding !== 'identity' && !(allowGzip && encoding === 'gzip')) {
    request.resume();
    throw new RequestError(415, 'content_encoding', 'İstek sıkıştırması desteklenmiyor.');
  }
  let bytes = await body(request, limit);
  if (optional && bytes.length === 0) return {};
  if (!/^application\/json(?:;|$)/i.test(request.headers['content-type'] || '')) {
    throw new RequestError(415, 'content_type', 'İstek JSON biçiminde olmalı.');
  }
  if (encoding === 'gzip') {
    try { bytes = await gunzipBytes(bytes, { maxOutputLength: limit }); }
    catch (error) {
      if (error.code === 'ERR_BUFFER_TOO_LARGE') throw new RequestError(413, 'payload_limit', 'Dosya veya istek boyutu sınırı aşıldı.');
      throw invalid('JSON okunamadı.');
    }
  }
  let input;
  try { input = JSON.parse(utf8.decode(bytes)); } catch { throw invalid('JSON okunamadı.'); }
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw invalid('JSON nesnesi bekleniyor.');
  return input;
}

const presenceObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const presenceShape = (value, fields) => presenceObject(value) && Object.keys(value).every(key => fields.includes(key));
const presencePoint = (values, min, max) => Array.isArray(values) && values.length === 2 &&
  values.every(axis => Number.isFinite(axis) && axis >= min && axis <= max);
const liveKeys = value => Array.isArray(value) && value.length <= liveNodeLimit &&
  value.every(key => typeof key === 'string' && liveKeyPattern.test(key) && !prototypeKeys.has(key));
const liveMap = value => Array.isArray(value) && value.length <= liveNodeLimit && value.every(entry =>
  Array.isArray(entry) && entry.length === 2 && typeof entry[0] === 'string' && !prototypeKeys.has(entry[0]));
const liveControlText = (value, min) => typeof value === 'string' && value.length >= min && value.length <= 500 &&
  !/[\x00-\x1f\x7f]/.test(value);

function validLivePanels(panels) {
  if (!presenceShape(panels, livePanelFields) ||
      (panels.popup !== undefined && !liveControlText(panels.popup, 1)) ||
      (panels.popupScroll !== undefined && (panels.popup === undefined || !validLivePopupScroll(panels.popupScroll)))) return false;
  const layout = panels.layout;
  if (layout !== undefined && (!presenceShape(layout, ['library', 'inspector', 'packages', 'libraryOpen', 'inspectorOpen']) ||
      !presencePoint([layout.library, layout.inspector], 0, 10000) || !Number.isFinite(layout.packages) ||
      layout.packages < 0 || layout.packages > 100 || typeof layout.libraryOpen !== 'boolean' ||
      typeof layout.inspectorOpen !== 'boolean')) return false;
  let bytes = 0;
  for (const name of livePanelNames) {
    const html = panels[name];
    if (html === undefined) continue;
    if (typeof html !== 'string' || html.length > livePanelLength) return false;
    bytes += Buffer.byteLength(html);
  }
  return bytes <= livePanelLimit && (panels.scroll === undefined || presenceShape(panels.scroll, livePanelNames) &&
    Object.values(panels.scroll).every(offset => presencePoint(offset, 0, liveCoordinateLimit)));
}

function validLiveScrollDrag(value) {
  if (!presenceShape(value, ['id', 'phase', 'samples', 'touch']) ||
      !Number.isSafeInteger(value.id) || value.id < 1 ||
      !Array.isArray(value.samples) || value.samples.length > liveDragSampleLimit) return false;
  const { phase, samples, touch } = value;
  if (phase === 'start') {
    if (typeof touch !== 'boolean' || samples.length !== 1 || samples[0]?.[2] !== 0) return false;
  } else {
    if (Object.hasOwn(value, 'touch')) return false;
    if (phase === 'cancel') return samples.length === 0;
    if (phase !== 'move' && (phase !== 'end' || !samples.length)) return false;
  }
  return samples.every((sample, index) => Array.isArray(sample) && sample.length === 3 &&
    presencePoint(sample.slice(0, 2), -liveCoordinateLimit, liveCoordinateLimit) &&
    Number.isFinite(sample[2]) && sample[2] >= (samples[index - 1]?.[2] ?? 0) && sample[2] <= liveDragElapsedLimit);
}

function validLiveInteraction(interaction) {
  if (!presenceShape(interaction, ['path', 'revision', 'kind', 'key', 'value', 'playSession']) ||
      !liveInteractionKinds.has(interaction.kind) || !liveControlText(interaction.key, 1) ||
      !Number.isSafeInteger(interaction.revision) || interaction.revision < 1) return false;
  if (interaction.playSession !== undefined && (!livePlayKinds.has(interaction.kind) ||
      typeof interaction.playSession !== 'string' || !uuidPattern.test(interaction.playSession))) return false;
  projectPath(interaction.path);
  if (interaction.kind === 'choose') return liveControlText(interaction.value, 0);
  if (interaction.kind === 'popup-scroll') return validLivePopupScroll(interaction.value);
  if (interaction.kind === 'play-scroll') {
    const { key, value } = interaction;
    return liveScrollKeyPattern.test(key) && presenceShape(value, ['delta', 'page', 'shift']) &&
      typeof value.page === 'boolean' && typeof value.shift === 'boolean' &&
      presencePoint(value.delta, -liveScrollDeltaLimit, liveScrollDeltaLimit) &&
      value.delta.some(axis => axis !== 0);
  }
  if (interaction.kind === 'play-scroll-drag') {
    return liveScrollKeyPattern.test(interaction.key) && validLiveScrollDrag(interaction.value);
  }
  if (interaction.kind === 'play-slider') {
    const { key, value } = interaction;
    return (key === 'root:slider' || key.startsWith('root/') && liveScrollKeyPattern.test(key)) &&
      (Number.isFinite(value) && value >= 0 && value <= 1 ||
        ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(value));
  }
  if (interaction.kind === 'play-input') {
    const { key, value } = interaction;
    return key.startsWith('root/') && liveScrollKeyPattern.test(key) &&
      (typeof value === 'string' ? validSharedInputText(value) : validSharedInputEdit(value) || validSharedInputRestore(value));
  }
  const { kind, value } = interaction;
  if (value === undefined || kind === 'play-release' && value === 'click') return true;
  const rightClick = kind === 'play' && value?.button === 2;
  const doubleClick = kind === 'play-release' && value?.doubleClick === true;
  return (kind === 'play' || kind === 'play-release') &&
    presenceShape(value, rightClick ? [...livePlayModifierKeys, 'button']
      : doubleClick ? [...livePlayModifierKeys, 'doubleClick'] : livePlayModifierKeys) &&
    livePlayModifierKeys.every(key => Object.hasOwn(value, key) && typeof value[key] === 'boolean') &&
    (rightClick || doubleClick || livePlayModifierKeys.some(key => value[key]));
}

function interactionMatchesPlay(action, { playing, playSession }) {
  return !livePlayKinds.has(action.kind) || playing === true && action.playSession === playSession;
}

function isLiveDragMove(action) {
  return action.kind === 'play-scroll-drag' && action.value.phase === 'move';
}

function queueLiveInteraction(entry, action, now) {
  const pending = (entry.interactions ?? []).filter(command => command.expires > now);
  entry.interactions = pending;
  // Keep sent actions in the same capacity budget without coalescing them after delivery.
  const delivered = entry.interactionDelivery?.pending.filter(command => command.expires > now) ?? [];
  const limit = liveInteractionLimit - delivered.length;
  const latest = isLatestSharedSample(action);
  const tail = pending.at(-1)?.action;
  const next = { action, expires: now + liveInteractionLifetime };
  if (latest && tail?.kind === action.kind && isLatestSharedSample(tail) && tail.origin === action.origin &&
      tail.path === action.path && tail.revision === action.revision && tail.key === action.key) {
    pending[pending.length - 1] = next;
    return true;
  }
  if (isLiveDragMove(action)) {
    if ([...delivered, ...pending].filter(command => isLiveDragMove(command.action)).length >= liveDragMoveLimit) return;
  } else if (pending.length >= limit) {
    let disposable = pending.findIndex(command => isLatestSharedSample(command.action));
    if (disposable === -1 && !latest) disposable = pending.findIndex(command => isLiveDragMove(command.action));
    if (disposable !== -1) pending.splice(disposable, 1);
  }
  if (pending.length >= limit) return false;
  pending.push(next);
  return true;
}

function validLiveOrders(orders) {
  const scopes = new Set();
  for (const [scope, keys] of orders) {
    if (scope.length > 500 || (scope !== 'root' && !liveScrollKeyPattern.test(scope)) || scopes.has(scope) ||
        !liveKeys(keys) || new Set(keys).size !== keys.length) return false;
    scopes.add(scope);
  }
  return true;
}

// Scene patches replace arrays. Reuse a validated array's cost only at the same
// depth, and still charge its full contents to each new scene's node budget.
const liveOptionArraySizes = new WeakMap();
function validLiveOptions(options, previous) {
  if (!presenceShape(options, liveOptions) || liveMapOptions.some(key =>
      options[key] !== previous?.[key] && options[key] !== undefined && !liveMap(options[key])) ||
      (options.playing !== undefined && typeof options.playing !== 'boolean') ||
      (options.playSession !== undefined && (options.playing !== true || typeof options.playSession !== 'string' ||
        !uuidPattern.test(options.playSession))) ||
      (options.colorSpace !== undefined && options.colorSpace !== 'gamma' && options.colorSpace !== 'linear') ||
      (options.groupScope !== undefined && !liveControlText(options.groupScope, 1)) ||
      (options.hiddenIds !== previous?.hiddenIds && options.hiddenIds !== undefined &&
        (!Array.isArray(options.hiddenIds) || options.hiddenIds.some(id => typeof id !== 'string')))) return false;
  const scopes = options.visibilityByScope;
  if (scopes !== previous?.visibilityByScope && scopes !== undefined && (!liveMap(scopes) || scopes.some(([scope, items]) =>
    scope.length > 500 || !liveScrollKeyPattern.test(scope) || !liveMap(items) || items.some(([id, view]) =>
      !liveControlText(id, 1) || !presenceShape(view, ['visible']) || typeof view.visible !== 'boolean')))) return false;
  const sample = options.observation;
  if (sample !== undefined && !presenceShape(sample, liveObservationFields)) return false;
  // Only arrays retained from the last accepted server snapshot have already
  // passed the field validators. Fresh JSON, including a full update, is checked.
  const observation = sample && previous?.observation
    ? Object.fromEntries(Object.entries(sample).filter(([key, value]) => value !== previous.observation[key]))
    : sample;
  if (observation && (Object.values(observation).some(value => !liveMap(value)) ||
      observation.controllers?.some(([, pages]) => !liveMap(pages)))) return false;
  if ((observation?.orders !== undefined && !validLiveOrders(observation.orders)) ||
      observation?.buttonProperties?.some(([scope, button]) =>
        !liveScrollKeyPattern.test(scope) || !presenceShape(button, ['checked', 'pages']) || typeof button.checked !== 'boolean' ||
        !Array.isArray(button.pages) || button.pages.some(row => !Array.isArray(row) || row.length !== 3 ||
          !['text', 'icon'].includes(row[0]) || typeof row[1] !== 'string' || typeof row[2] !== 'boolean')) ||
      observation?.textAlpha?.some(([, fallback]) => fallback !== true) ||
      observation?.fontSizes?.some(([scope, items]) => scope.length > 500 ||
        (scope !== 'root' && !liveScrollKeyPattern.test(scope)) || !liveMap(items) ||
        items.some(([key, size]) => !liveKeyPattern.test(key) || !Number.isInteger(size) || size < 1 || size > 2147483647)) ||
      observation?.movies?.some(([key, clip]) => key.length > 500 || !liveScrollKeyPattern.test(key) ||
        !presenceShape(clip, ['path', 'frame', 'elapsed', 'reversed', 'repeated', 'at']) || !liveControlText(clip.path, 1) ||
        !Number.isSafeInteger(clip.frame) || clip.frame < 0 || clip.frame >= 2048 ||
        !Number.isFinite(clip.elapsed) || clip.elapsed < 0 || clip.elapsed > Number.MAX_SAFE_INTEGER ||
        typeof clip.reversed !== 'boolean' || typeof clip.repeated !== 'boolean' ||
        (clip.at !== undefined && (!Number.isSafeInteger(clip.at) || clip.at < 0))) ||
      observation?.skeletons?.some(([key, clip]) => key.length > 500 || !liveScrollKeyPattern.test(key) ||
        !presenceShape(clip, ['path', 'animation', 'time', 'at']) || !liveControlText(clip.path, 1) ||
        !liveControlText(clip.animation, 0) || !Number.isFinite(clip.time) || clip.time < 0 || clip.time > Number.MAX_SAFE_INTEGER ||
        (clip.at !== undefined && (!Number.isSafeInteger(clip.at) || clip.at < 0))) ||
      observation?.scroll?.some(([, point]) => !presencePoint(point, -Number.MAX_VALUE, Number.MAX_VALUE)) ||
      observation?.positions?.some(([, items]) => !liveMap(items) ||
        items.some(([, point]) => !presencePoint(point, -liveCoordinateLimit, liveCoordinateLimit))) ||
      observation?.loaderSizes?.some(([, items]) => !liveMap(items) ||
        items.some(([, size]) => !presencePoint(size, 0, liveCoordinateLimit))) ||
      [observation?.layouts, observation?.safeLayouts].some(layouts => layouts?.some(([, items]) => !liveMap(items) ||
        items.some(([, box]) => !Array.isArray(box) || box.length !== 4 ||
          !presencePoint(box.slice(0, 2), -liveCoordinateLimit, liveCoordinateLimit) ||
          !presencePoint(box.slice(2), 0, liveCoordinateLimit)))) ||
      observation?.frames?.some(([, frames]) => !Array.isArray(frames) ||
        frames.some(frame => !presenceObject(frame) || typeof frame.name !== 'string')) ||
      observation?.gears?.some(([, gear]) => !presenceObject(gear) || !Array.isArray(gear.sample) ||
        !gear.sample.every(Number.isFinite) || typeof gear.displayLock !== 'boolean')) return false;

  let remaining = 12000;
  function inspect(value, depth, reusable = false) {
    if (--remaining < 0 || depth > 16) return false;
    if (value === null || typeof value === 'boolean') return true;
    if (typeof value === 'string') return value.length <= liveStringLimit;
    if (typeof value === 'number') return Number.isFinite(value);
    if (Array.isArray(value)) {
      if (value.length > liveNodeLimit) return false;
      const known = reusable ? liveOptionArraySizes.get(value) : undefined;
      if (known?.depth === depth) {
        remaining -= known.descendants;
        return remaining >= 0;
      }
      const before = remaining;
      if (!value.every(entry => inspect(entry, depth + 1))) return false;
      if (reusable) liveOptionArraySizes.set(value, { depth, descendants: before - remaining });
      return true;
    }
    // Only top-level options and observation fields can survive a delta independently.
    return presenceObject(value) && Object.entries(value).every(([key, entry]) =>
      key.length <= 500 && !prototypeKeys.has(key) && inspect(entry, depth + 1, depth === 0 || value === sample));
  }
  if (options.templateDrafts === undefined) return inspect(options, 0);
  const { templateDrafts, ...fields } = options;
  if (templateDrafts === previous?.templateDrafts) return inspect(fields, 0);
  if (!Array.isArray(templateDrafts) || templateDrafts.length > liveNodeLimit) return false;
  const paths = new Set();
  for (const [index, entry] of templateDrafts.entries()) {
    if (!Array.isArray(entry) || entry.length !== 3) return false;
    const [path, hash, root] = entry;
    if (typeof path !== 'string' || path.length > 1024 || !projectAssets.test(path) || !/\.xml$/i.test(path) ||
        /[\\\x00-\x1f]/.test(path) || path.split('/').some(part => !part || part === '.' || part === '..') ||
        paths.has(path) || typeof hash !== 'string' || !hashPattern.test(hash) ||
        entry !== previous?.templateDrafts?.[index] && !validLiveXml(root)) return false;
    paths.add(path);
  }
  return inspect(fields, 0);
}

function validLiveScene(scene, validated) {
  if (!presenceShape(scene, ['root', 'options', 'selection', 'editing', 'panels']) || scene.root?.tag !== 'component' ||
      scene.root.key !== '0' || typeof scene.editing !== 'boolean' || !liveKeys(scene.selection) ||
      ((!validated || scene.options !== validated.options) && !validLiveOptions(scene.options, validated?.options)) ||
      (scene.panels !== undefined && scene.panels !== validated?.panels && !validLivePanels(scene.panels))) return false;
  return scene.root === validated?.root || validLiveXml(scene.root);
}

const validatedLiveNodes = new WeakSet();
function validLiveXml(root) {
  if (root?.tag !== 'component' || root.key !== '0') return false;
  const keys = new Set();
  function inspect(node, depth) {
    if (depth > 64 || keys.size >= liveNodeLimit) return false;
    // Attribute patches replace nodes. Key uniqueness and tree limits still apply to the whole tree.
    if (!validatedLiveNodes.has(node)) {
      if (!presenceShape(node, ['tag', 'key', 'attrs', 'children']) ||
          typeof node.tag !== 'string' || !liveXmlName.test(node.tag) || prototypeKeys.has(node.tag) || typeof node.key !== 'string' ||
          !liveKeyPattern.test(node.key) || prototypeKeys.has(node.key) ||
          !presenceObject(node.attrs) || !Array.isArray(node.children) || node.children.length > liveNodeLimit) return false;
      const attrs = Object.entries(node.attrs);
      if (attrs.length > 128 || attrs.some(([key, value]) => !liveXmlName.test(key) || prototypeKeys.has(key) ||
          typeof value !== 'string' || value.length > liveStringLimit)) return false;
      validatedLiveNodes.add(node);
    }
    if (keys.has(node.key)) return false;
    keys.add(node.key);
    return node.children.every(child => inspect(child, depth + 1));
  }
  return inspect(root, 0);
}

const liveObjectLengths = new WeakMap();
const liveRecordLengths = new WeakMap();
const encodedLiveWatchFrames = new WeakMap();
function liveXmlBytes(node) {
  let bytes = liveObjectLengths.get(node);
  if (bytes === undefined) {
    const { children } = node;
    bytes = Buffer.byteLength(JSON.stringify(children.length ? { ...node, children: [] } : node));
    bytes = children.reduce((total, entry) => total + liveXmlBytes(entry), bytes + Math.max(0, children.length - 1));
    liveObjectLengths.set(node, bytes);
  }
  return bytes;
}
function liveTemplateBytes(entry) {
  let bytes = liveObjectLengths.get(entry);
  if (bytes === undefined) {
    bytes = Buffer.byteLength(JSON.stringify(entry.slice(0, 2))) + 1 + liveXmlBytes(entry[2]);
    liveObjectLengths.set(entry, bytes);
  }
  return bytes;
}
function liveRecordBytes(record, previous) {
  const cached = liveRecordLengths.get(record);
  if (cached) return cached.bytes;
  const before = previous && liveRecordLengths.get(previous);
  const fields = new Map();
  let bytes = 2;
  for (const [key, value] of Object.entries(record)) {
    if (value === undefined) continue;
    const old = before?.fields.get(key);
    const length = old?.value === value ? old.length :
      Buffer.byteLength(JSON.stringify(key)) + 1 + (key === 'observation' ? liveRecordBytes(value, old?.value) :
        key === 'templateDrafts' ? value.reduce((sum, entry) => sum + liveTemplateBytes(entry), 2 + Math.max(0, value.length - 1)) :
          Buffer.byteLength(JSON.stringify(value)));
    if (fields.size) bytes++;
    bytes += length;
    fields.set(key, { value, length });
  }
  liveRecordLengths.set(record, { bytes, fields });
  return bytes;
}
function liveSceneBytes(scene, previous) {
  const { root, options, panels, ...fields } = scene;
  // Required fields remain, so each omitted object contributes its key, colon and comma.
  return Buffer.byteLength(JSON.stringify(fields)) + Buffer.byteLength('"root":,') + liveXmlBytes(root) +
    Buffer.byteLength('"options":,') + liveRecordBytes(options, previous?.options) +
    (panels === undefined ? 0 : Buffer.byteLength('"panels":,') + liveRecordBytes(panels, previous?.panels));
}

function validLiveDraft(live) {
  if (!presenceShape(live, ['version', 'dirty', 'scene', 'delta', 'gesture', 'tooltip', 'movieClock']) || !Number.isSafeInteger(live.version) ||
      (live.movieClock !== undefined && !presencePoint(live.movieClock, -Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER)) ||
      live.version < 1 || typeof live.dirty !== 'boolean' || (live.scene !== undefined && !validLiveScene(live.scene))) return false;
  const delta = live.delta;
  if (delta !== undefined && (live.scene !== undefined || !presenceShape(delta, ['base', 'changes']) ||
      !Number.isSafeInteger(delta.base) || delta.base < 1 || delta.base >= live.version ||
      !presenceShape(delta.changes, liveSceneFields) || !Object.keys(delta.changes).length ||
      delta.changes.panels !== undefined && typeof delta.changes.panels !== 'boolean')) return false;
  const { tooltip } = live;
  if (tooltip != null && (!Array.isArray(tooltip) || tooltip.length !== 2 || !liveControlText(tooltip[0], 1) ||
      !liveScrollKeyPattern.test(tooltip[0]) || !presencePoint(tooltip[1], -liveCoordinateLimit, liveCoordinateLimit))) return false;
  const { gesture } = live;
  if (gesture === null) return true;
  if (!presenceShape(gesture, ['keys', 'offset', 'resize']) || !liveKeys(gesture.keys) ||
      !presencePoint(gesture.offset, -liveCoordinateLimit, liveCoordinateLimit)) return false;
  return gesture.resize === undefined || presenceShape(gesture.resize, ['extent', 'origin']) &&
    presencePoint(gesture.resize.extent, 0, liveCoordinateLimit) && presencePoint(gesture.resize.origin, -liveCoordinateLimit, liveCoordinateLimit);
}

function json(response, data, code = 200, language, request) {
  return jsonBytes(response, Buffer.from(JSON.stringify(data)), code, language, request);
}

function jsonBytes(response, bytes, code, language, request) {
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': bytes.length,
    'Cache-Control': 'no-store',
    ...(language && { 'Content-Language': language, Vary: 'Accept-Language' })
  };
  if (request && bytes.length >= 4096) {
    headers.Vary = language ? 'Accept-Language, Accept-Encoding' : 'Accept-Encoding';
    if (acceptsGzip(request.headers['accept-encoding'])) {
      return gzipBytes(bytes, { level: 1 }).then(compressed => {
        if (!response.destroyed) response.writeHead(code, {
          ...headers, 'Content-Length': compressed.length, 'Content-Encoding': 'gzip',
        }).end(compressed);
      });
    }
  }
  response.writeHead(code, headers).end(bytes);
}

function checkImportSize(files, size) {
  if (files > maxFiles || size > maxProject) {
    throw new RequestError(413, 'project_limit', 'Proje en fazla 10.000 dosya ve 1 GiB olabilir.');
  }
}

async function sourceFiles(path) {
  const source = await realpath(path);
  const files = [];
  const keys = new Set();
  let size = 0;
  async function walk(directory, prefix = '') {
    for (const child of await readdir(directory, { withFileTypes: true })) {
      const entry = prefix + child.name;
      if (child.isSymbolicLink() || child.name === 'node_modules' ||
          /^(?:\.git|\.svn|\.hg|\.env)(?:\.|$)/i.test(child.name)) continue;
      const filename = join(directory, child.name);
      if (child.isDirectory()) {
        if (entry === '.objs' || entry === '.objs/metas' || authoringFile(entry + '/')) {
          const resolved = await realpath(filename);
          if (!nativeChild(source, resolved)) throw invalid('Kaynak klasörün dışındaki dosya açılmadı.');
          await walk(resolved, entry + '/');
        }
      } else if (child.isFile() && authoringFile(entry)) {
        const path = projectPath(entry);
        const key = pathKey(path);
        if (keys.has(key)) throw invalid('Aynı ada çözümlenen proje dosyaları var.');
        keys.add(key);
        const info = await lstat(filename);
        if (!info.isFile() || info.size > maxFile) throw invalid('Kaynak dosya türü veya boyutu desteklenmiyor.');
        size += info.size;
        checkImportSize(files.length + 1, size);
        files.push({ path, filename, size: info.size, mtimeMs: info.mtimeMs, ino: info.ino });
      }
    }
  }
  await walk(source);
  return { path: source, files };
}

function unchanged(entry, info) {
  return info.isFile() && info.size === entry.size && info.mtimeMs === entry.mtimeMs && info.ino === entry.ino;
}

async function stableSourceRead(rootPath, entry) {
  if (!nativeChild(rootPath, await realpath(entry.filename)) || !unchanged(entry, await lstat(entry.filename))) {
    throw new RequestError(409, 'source_changed', 'FairyGUI kaynağı içe aktarma sırasında değişti.');
  }
  const bytes = await readFile(entry.filename);
  if (bytes.length !== entry.size || !unchanged(entry, await lstat(entry.filename))) {
    throw new RequestError(409, 'source_changed', 'FairyGUI kaynağı içe aktarma sırasında değişti.');
  }
  return bytes;
}

async function inspect(files, read) {
  const map = new Map(files.map(file => [file.path, file]));
  try {
    return await inspectProject([...map.keys()], async path => {
      const file = map.get(path);
      if (!file) throw new Error('Kaynak dosya bulunamadı.');
      return decodeXml(await read(file));
    });
  } catch (error) {
    if (error instanceof RequestError) throw error;
    throw new RequestError(422, 'project_invalid', 'FairyGUI projesi okunamadı.', { detail: error.message });
  }
}

const staticTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.otf': 'font/otf',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8'
};
const compressedStatic = new Map();
const compressibleStaticTypes = new Set(['.html', '.js', '.mjs', '.css', '.svg', '.wasm', '.txt']);

function acceptsGzip(header) {
  let allowed, wildcard;
  for (const coding of (header ?? '').split(',')) {
    const [name, ...params] = coding.trim().toLowerCase().split(';');
    const quality = params.map(param => param.trim()).find(param => param.startsWith('q='));
    const enabled = quality === undefined || Number(quality.slice(2)) > 0;
    if (name.trim() === 'gzip') allowed = enabled;
    if (name.trim() === '*') wildcard = enabled;
  }
  return allowed ?? wildcard ?? false;
}

function matchesStaticTag(header, tag) {
  const opaqueTag = tag.replace(/^W\//, '');
  return header?.split(',').some(value => {
    const token = value.trim();
    return token === '*' || token.replace(/^W\//, '') === opaqueTag;
  });
}

async function staticGzip(filename, tag) {
  let entry = compressedStatic.get(filename);
  compressedStatic.delete(filename);
  if (entry?.tag !== tag) {
    const promise = readFile(filename).then(bytes => gzipBytes(bytes, { level: 4 })).catch(error => {
      if (compressedStatic.get(filename)?.promise === promise) compressedStatic.delete(filename);
      throw error;
    });
    entry = { tag, promise };
  }
  compressedStatic.set(filename, entry);
  if (compressedStatic.size > 64) compressedStatic.delete(compressedStatic.keys().next().value);
  return entry.promise;
}

const previewTypes = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.ttc': 'font/collection',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
  '.xml': 'text/plain; charset=utf-8',
  '.json': 'application/json; charset=utf-8'
};

async function staticFile(path, request, response) {
  let filename;
  if (path === '/') path = '/index.html';
  if (path === '/fairy') path = '/fairy.html';
  if (path === '/lib/fairy-project.mjs') filename = join(root, 'lib', 'fairy-project.mjs');
  else {
    const match = /^\/(?:widgets\/studio\/)?([a-zA-Z0-9_-]+\.(?:html|css|m?js|png|svg)|source-han-sans-cn-medium(?:\.otf|-license\.txt)|fairy-font-atlas\.wasm|freetype-license\.txt)$/.exec(path);
    if (!match) return false;
    filename = join(root, 'widgets', 'studio', match[1]);
  }
  let info;
  try { info = await stat(filename); } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
  if (!info.isFile()) return false;
  const extension = extname(filename);
  const tag = `W/"${info.ino}-${info.size}-${info.mtimeMs}-${info.ctimeMs}"`;
  const compressible = info.size >= 1024 && info.size <= 4 * 1024 * 1024 && compressibleStaticTypes.has(extension);
  const headers = { 'Cache-Control': 'no-cache', ETag: tag, ...(compressible && { Vary: 'Accept-Encoding' }) };
  if (matchesStaticTag(request.headers['if-none-match'], tag)) {
    response.writeHead(304, headers).end();
    return true;
  }
  const compressed = compressible && acceptsGzip(request.headers['accept-encoding']) ? await staticGzip(filename, tag) : undefined;
  response.writeHead(200, { ...headers, 'Content-Type': staticTypes[extension],
    'Content-Length': compressed?.length ?? info.size, ...(compressed && { 'Content-Encoding': 'gzip' }) });
  if (request.method === 'HEAD') response.end();
  else if (compressed) response.end(compressed);
  else await pipeline(createReadStream(filename), response);
  return true;
}

function operations(input, kind) {
  const restore = kind === 'restore';
  const { baseRevision, sourceRevision, mutationId, requireCurrentBase } = input;
  if (!Number.isSafeInteger(baseRevision) || baseRevision < 1 ||
      (restore && (!Number.isSafeInteger(sourceRevision) || sourceRevision < 1)) ||
      (requireCurrentBase !== undefined && typeof requireCurrentBase !== 'boolean') ||
      typeof mutationId !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(mutationId) ||
      !Array.isArray(input.files) || input.files.length < 1 || input.files.length > 512) {
    throw invalid('Revizyon, işlem kimliği ve dosya listesi gerekli.');
  }
  const message = input.message ?? (restore ? 'Revizyondan geri yüklendi' : 'FairyGUI bileşeni düzenlendi');
  if (typeof message !== 'string' || !message.trim() || message.length > 300) {
    throw invalid('Değişiklik açıklaması 1–300 karakter olmalı.');
  }
  const seen = new Set();
  const files = input.files.map(file => {
    if (!file || typeof file !== 'object' ||
        (file.hash !== null && (typeof file.hash !== 'string' || !hashPattern.test(file.hash)))) {
      throw invalid('Dosya özeti geçersiz.');
    }
    const path = projectPath(file.path);
    const key = pathKey(path);
    if (seen.has(key)) throw invalid('Bir dosya aynı istekte birden fazla kez değiştirilemez.');
    seen.add(key);
    if (restore) return { path, hash: file.hash };
    if (!Array.isArray(file.operations) || file.operations.length < 1 || file.operations.length > 128) {
      throw invalid('Dosya için geçerli düzenleme işlemleri gerekli.');
    }
    if (jsonSettings.test(path) && (file.hash !== null || path === commonSettingsPath)) {
      const op = file.operations[0];
      if (file.operations.length !== 1 || op?.type !== 'replace-json' || typeof op.text !== 'string' || op.text.length > 1024 * 1024) {
        throw invalid('Ayarlar için geçerli bir JSON değişikliği gerekli.');
      }
      return { path, hash: file.hash, operations: [{ type: op.type, text: op.text }] };
    }
    if (file.hash === null) {
      const op = file.operations[0];
      if (!componentRegistry(path) || file.operations.length !== 1 || op?.type !== 'create-xml' ||
          typeof op.text !== 'string' || op.text.length > 1024 * 1024) {
        throw invalid('Yeni dosya geçerli bir FairyGUI bileşen tanımı olmalı.');
      }
      return { path, hash: null, operations: [{ type: op.type, text: op.text }] };
    }
    if (!projectAssets.test(path) || extname(path).toLowerCase() !== '.xml') {
      throw invalid('Bu dosyada XML düzenleme desteklenmiyor.');
    }
    const changes = file.operations.map(op => {
      if (!op || typeof op.key !== 'string' || op.key.length > 500) {
        throw invalid('Kaynak düzenleme işlemi geçersiz.');
      }
      const { type, key } = op;
      if (type === 'set' && typeof op.attribute === 'string' &&
          (op.value === null || (typeof op.value === 'string' && op.value.length <= 1024 * 1024))) {
        return { type, key, attribute: op.attribute, value: op.value };
      }
      if (type === 'insert' && typeof op.xml === 'string' && op.xml.length <= 1024 * 1024 &&
          (op.before == null || (typeof op.before === 'string' && op.before.length <= 500))) {
        return op.before === undefined ? { type, key, xml: op.xml } : { type, key, xml: op.xml, before: op.before };
      }
      if (type === 'remove') return { type, key };
      if (type === 'move' && (op.before === null || (typeof op.before === 'string' && op.before.length <= 500))) {
        return { type, key, before: op.before };
      }
      throw invalid('Kaynak düzenleme işlemi geçersiz.');
    });
    return { path, hash: file.hash, operations: changes };
  });
  if (!restore) {
    const addition = files.find(file => file.hash === null && file.path !== commonSettingsPath);
    if (addition) {
      const registry = files.find(file => file.path === componentRegistry(addition.path));
      if (files.length !== 2 || !registry?.hash || registry.operations.length !== 1 || registry.operations[0].type !== 'insert') {
        throw invalid('Yeni bileşen ve paket kaydı aynı işlemde eklenmeli.');
      }
    }
  }
  return { baseRevision, ...(restore && { sourceRevision }), ...(requireCurrentBase && { requireCurrentBase }), mutationId, files, message: message.trim() };
}

function componentRegistry(path) {
  const match = /^assets\/([^/]+)\/(.+\.xml)$/i.exec(path);
  if (!match || /^package(?:_branch)?\.xml$/i.test(match[2].split('/').at(-1))) return null;
  return 'assets/' + match[1] + '/package.xml';
}

function packageResources(bytes) {
  const parsed = parseXml(decodeXml(bytes));
  const resources = parsed.children.filter(node => node.tag === 'resources');
  if (parsed.tag !== 'packageDescription' || !parsed.attrs.id || resources.length !== 1) {
    throw new Error('Paket kaynak kaydı geçersiz.');
  }
  return { root: parsed, id: parsed.attrs.id, members: resources[0].children };
}

function packageShape(root, omitted) {
  return JSON.stringify(root, (key, value) => {
    if (Array.isArray(value?.children)) {
      return { tag: value.tag, attrs: value.attrs, children: value.children.filter(child => child !== omitted) };
    }
    return value;
  });
}

function matchingResources(members, registry, target) {
  const folder = registry.slice(0, -'package.xml'.length);
  const key = pathKey(target);
  const matches = [];
  for (const member of members) {
    const { name, path } = member.attrs;
    if (member.tag === 'folder' || !name || /[/\\]/.test(name)) continue;
    const subdirectory = (path ?? '').replaceAll('\\', '/').replace(/^\/+|\/+$/g, '');
    const location = folder + (subdirectory ? subdirectory + '/' : '') + name;
    if (pathKey(location) === key) matches.push({ member, location });
  }
  return matches;
}

function validateDefinitionPair(drafts, read, restore) {
  const transitions = drafts.filter(draft => draft.path !== commonSettingsPath && Boolean(draft.head) !== (restore ? Boolean(draft.source) : true));
  if (!transitions.length) return;
  const [definition] = transitions;
  const registry = drafts.find(draft => draft.path === componentRegistry(definition.path));
  if (transitions.length !== 1 || drafts.length !== 2 || !registry?.head || (restore && !registry.source)) {
    throw new RequestError(422, 'definition_pair_required', 'Bileşen tanımı ve paket kaydı birlikte değiştirilmeli.');
  }
  try {
    const before = packageResources(read(registry.head));
    const after = packageResources(restore ? read(registry.source) : registry.bytes);
    if (before.id !== after.id) throw new Error('Paket kimliği değiştirilemez.');
    const previous = matchingResources(before.members, registry.path, definition.path);
    const next = matchingResources(after.members, registry.path, definition.path);
    const removes = restore && !definition.source;
    const membersWithDefinition = removes ? before.members : after.members;
    const existing = removes ? previous : next;
    const absent = removes ? next : previous;
    const target = existing[0];
    if (absent.length || existing.length !== 1 || target.location !== definition.path ||
        target.member.tag !== 'component' || target.member.children.length ||
        !/^[A-Za-z0-9_-]{1,80}$/.test(target.member.attrs.id ?? '') ||
        membersWithDefinition.filter(member => member.tag !== 'folder' &&
          member.attrs.id?.toLowerCase() === target.member.attrs.id.toLowerCase()).length !== 1) {
      throw new Error('Bileşen dosyası paket kaydı ve benzersiz kaynak kimliğiyle eşleşmeli.');
    }
    if (!removes && before.members.some(member => member.tag !== 'folder' &&
        member.attrs.id?.toLowerCase() === target.member.attrs.id.toLowerCase())) {
      throw new Error('Kaynak kimliği pakette zaten kullanılıyor.');
    }
    if (packageShape(before.root, removes ? target.member : null) !== packageShape(after.root, removes ? null : target.member)) {
      throw new Error('Bu işlem paketin diğer kayıtlarını değiştiremez.');
    }
  } catch (error) {
    throw new RequestError(422, 'definition_invalid', 'FairyGUI bileşeni paket kaydıyla doğrulanamadı.', {
      path: definition.path, detail: error.message
    });
  }
}

function transformFile(original, change) {
  try {
    if (change.operations[0].type === 'replace-json') {
      const text = change.operations[0].text;
      const value = JSON.parse(text.replace(/^\uFEFF/, ''));
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('JSON nesnesi bekleniyor.');
      return Buffer.from(text, 'utf8');
    }
    if (change.hash === null) {
      const { text } = change.operations[0];
      const parsed = parseXml(text);
      if (parsed.tag !== 'component') throw new Error('Bileşen XML kökü component olmalı.');
      const displayLists = parsed.children.filter(child => child.tag === 'displayList');
      if (displayLists.length > 1) throw new Error('Bileşenin bir nesne listesi olmalı.');
      const ids = new Set();
      for (const child of displayLists[0]?.children ?? []) {
        const id = child.attrs.id;
        if (!id || ids.has(id)) throw new Error('Bileşen nesnelerinin kimlikleri benzersiz olmalı.');
        ids.add(id);
      }
      return Buffer.from(text, 'utf8');
    }
    return Buffer.from(applyXmlOperations(decodeXml(original), change.operations), 'utf8');
  } catch (error) {
    throw new RequestError(422, 'edit_invalid', 'FairyGUI değişikliği uygulanamadı.', {
      path: change.path, detail: error.message
    });
  }
}

export function createServer({ source, editor, trustedLuaRoot, authorize = localAuthorization, store: injectedStore, youTrack, lan } = {}) {
  if (lan && (youTrack || source || editor || trustedLuaRoot)) {
    throw new Error('Yerel ağ kipi YouTrack, sunucu klasöründen içe aktarma veya yerel FairyGUI yayın ayarlarıyla birlikte çalıştırılamaz.');
  }
  const data = join(root, '.fairyboard');
  const store = injectedStore ?? openFairyStore(data);
  const hosted = createYouTrackBridge(youTrack, store.workspace);
  function grantWorkspace(id, access = hosted && id !== undefined ? store.access?.(id) : undefined) {
    if (!hosted || id === undefined) return id;
    return access?.grantWorkspaceId && access.grantOrigin === hosted.origin ? access.grantWorkspaceId : id;
  }
  const authorizeRequest = hosted ? (request, options) => hosted.authorize(request,
    { ...options, workspaceId: grantWorkspace(options.workspaceId) }) : authorize;
  function workspaceSummary(workspace, actor, access = store.access?.(workspace.id)) {
    const creator = access?.creatorIdentity;
    const owner = Boolean(creator && creator === actor.identity);
    return { ...workspace, canManageView: owner, canDeleteBranch: owner && actor.role === 'editor' && Boolean(workspace.sourceWorkspaceId) };
  }
  function clearWorkspacePresence(id) {
    const state = cursors.get(id);
    if (!state) return;
    state.room.clear();
    for (const reader of [...state.presenceReaders.values()]) reader.close();
    wakeCursors(state);
    cursors.delete(id);
  }
  function requireTeamView(id) {
    if (store.workspace(id).teamVisible === false) throw new RequestError(403, 'team_view_private', 'Bu projenin ekip görünümü kapalı.');
  }
  const imports = new Map();
  const cursors = new Map();
  const catalogs = new Map();
  const rasterSizes = new Map();
  const tgaPreviews = new Map();
  function tgaPreview(file, filename) {
    let pending = tgaPreviews.get(file.hash);
    if (!pending) {
      pending = readFile(filename).then(tgaPng).then(async png => {
        if (!png) throw new RequestError(422, 'image_resource_invalid', 'TGA görseli çözümlenemedi veya önizleme sınırını aşıyor.');
        if (png.size > 4 * 1024 * 1024 && tgaPreviews.get(file.hash) === pending) tgaPreviews.delete(file.hash);
        return Buffer.from(await png.arrayBuffer());
      }).catch(error => {
        if (tgaPreviews.get(file.hash) === pending) tgaPreviews.delete(file.hash);
        throw error;
      });
    }
    tgaPreviews.delete(file.hash);
    tgaPreviews.set(file.hash, pending);
    if (tgaPreviews.size > 8) tgaPreviews.delete(tgaPreviews.keys().next().value);
    return pending;
  }
  function cachedRasterSize(file) {
    let reading = rasterSizes.get(file.hash);
    if (!reading) {
      reading = Promise.resolve().then(() => readStaticPngSize(store.blobPath(file.hash, file.size), file.size))
        .catch(() => {
          if (rasterSizes.get(file.hash) === reading) rasterSizes.delete(file.hash);
          return undefined;
        });
      rasterSizes.set(file.hash, reading);
      if (rasterSizes.size > 16_384) rasterSizes.delete(rasterSizes.keys().next().value);
    }
    return reading;
  }

  async function populateRasterSizes(catalog, files) {
    const byPath = new Map(files.map(file => [file.path, file]));
    const images = catalog.resources.filter(resource => /\.png$/i.test(resource.path) && byPath.has(resource.path));
    let next = 0;
    let complete = true;
    async function readSizes() {
      while (next < images.length) {
        const resource = images[next++];
        const file = byPath.get(resource.path);
        const dimensions = await cachedRasterSize(file);
        if (dimensions) resource.pixelSize = dimensions;
        if (dimensions === undefined) complete = false;
      }
    }
    await Promise.all(Array.from({ length: Math.min(12, images.length) }, readSizes));
    return complete;
  }
  function revisionCatalog(id, revision) {
    const workspace = store.workspace(id);
    const selected = revision ?? workspace.revision;
    const key = id + ':' + selected;
    const now = Date.now();
    let entry = catalogs.get(key);
    catalogs.delete(key);
    if (!entry || entry.expires <= now) {
      const state = store.snapshot(id, selected);
      entry = { expires: now + 5 * 60 * 1000, compressed: new Map() };
      const discard = () => { if (catalogs.get(key) === entry) catalogs.delete(key); };
      entry.promise = inspect(state.files, file => readFile(store.blobPath(file.hash, file.size))).then(async catalog => {
        const [complete, profile] = await Promise.all([populateRasterSizes(catalog, state.files), readMatrixProfile(catalog)]);
        if (profile) catalog.matrixProfile = profile;
        const value = { ...catalog, revision: state.revision, workspaceId: id, workspaceName: state.name, supportsCurrentBase: true };
        if (!complete || Buffer.byteLength(JSON.stringify(value)) > 2 * 1024 * 1024) discard();
        return value;
      }).catch(error => {
        discard();
        throw error;
      });
    }
    catalogs.set(key, entry);
    if (catalogs.size > 6) catalogs.delete(catalogs.keys().next().value);
    return entry;
  }
  async function componentDocument(path, file, filename) {
    try {
      const parsed = parseXml(decodeXml(await readFile(filename)));
      return { path, hash: file.hash, root: parsed, revision: file.revision };
    } catch (error) {
      throw new RequestError(422, 'component_invalid', 'Bileşen XML dosyası okunamadı.', { detail: error.message });
    }
  }
  async function directComponents(id, source, response, outputLimit) {
    const cached = catalogs.get(id + ':' + source.revision);
    if (!cached || cached.expires <= Date.now() || source.root.tag !== 'component' || outputLimit <= 0) return [];
    const catalog = await cached.promise.catch(() => null);
    if (!catalog || response.destroyed) return [];
    const components = new Map(catalog.resources.filter(({ kind }) => kind === 'component').map(item => [item.path, item]));
    const owner = components.get(source.path);
    if (!owner) return [];
    const targets = new Set();
    for (const reference of catalog.references) {
      if (reference.path !== source.path || reference.target === source.path) continue;
      const target = components.get(reference.target);
      if (target && (!target.branch || target.branch === owner.branch)) targets.add(target.path);
      if (targets.size >= componentPreloadLimit) break;
    }
    const files = [];
    let input = 0;
    for (const requested of targets) {
      try {
        const path = projectPath(requested);
        if (!projectAssets.test(path) || extname(path).toLowerCase() !== '.xml') continue;
        const file = store.file(id, path, source.revision);
        if (!Number.isSafeInteger(file.size) || file.size <= 0 || input + file.size > componentPreloadInput) continue;
        files.push({ path, file });
        input += file.size;
      } catch {
        // A failed speculative read stays eligible for the normal component route.
      }
    }
    const dependencies = [];
    let output = 0;
    for (let offset = 0; offset < files.length && !response.destroyed && output < outputLimit; offset += 8) {
      const batch = await Promise.allSettled(files.slice(offset, offset + 8).map(async ({ path, file }) => {
        const document = await componentDocument(path, file, store.blobPath(file.hash, file.size));
        return document.root.tag === 'component' ? JSON.stringify(document) : null;
      }));
      for (const result of batch) {
        if (result.status !== 'fulfilled' || !result.value) continue;
        const bytes = Buffer.byteLength(result.value) + 1;
        if (output + bytes > outputLimit) continue;
        dependencies.push(result.value);
        output += bytes;
      }
    }
    return dependencies;
  }
  function wakeCursors(state) {
    if (!state) return;
    state.version += 1;
    state.roomVersion = state.version;
    for (const finish of state.waiting.values()) finish();
  }
  function wakeLiveCursors(state, liveId) {
    // Scene frames retain their monotone presence version. Stationary room readers can keep waiting;
    // a matching healthy stream already delivers the followed scene without another POST.
    state.version += 1;
    for (const [key, finish] of state.waiting) {
      if (state.room.get(key)?.watchId === liveId && !state.presenceReaders.get(key)?.receivesLiveView(liveId)) finish();
    }
  }
  function expireCursors(state, now) {
    let expired;
    for (const [key, entry] of state.room) {
      if (now - entry.seen < cursorLifetime) continue;
      state.room.delete(key);
      state.presenceReaders.get(key)?.close();
      (expired ??= []).push(entry);
    }
    if (expired) {
      wakeCursors(state);
      for (const entry of expired) if (entry.live) wakeLiveView(state, entry.liveId);
    }
  }
  function wakeLiveView(state, liveId) {
    for (const reader of state.presenceReaders.values()) {
      if (reader.followed === liveId) void reader.flush();
    }
  }
  function waitForCursors(state, key, response) {
    return new Promise(resolve => {
      const finish = () => {
        clearTimeout(timer);
        response.off('close', finish);
        state.waiting.delete(key);
        resolve();
      };
      const timer = setTimeout(finish, cursorWait);
      state.waiting.get(key)?.();
      state.waiting.set(key, finish);
      response.once('close', finish);
    });
  }
  const pruneCursors = setInterval(() => {
    const now = Date.now();
    for (const [id, state] of cursors) {
      expireCursors(state, now);
      if (!state.room.size) cursors.delete(id);
    }
  }, cursorLifetime).unref();
  const nativePublisher = createNativePublisher({ editor, directory: join(data, 'native'), trustedLuaRoot });
  let sourcePending;

  async function imageState(id, path, revision, resourceId) {
    try {
      const registry = store.file(id, imageRegistry(path), revision);
      const file = store.file(id, path, registry.revision);
      const xml = decodeXml(await readFile(store.blobPath(registry.hash, registry.size)));
      const trunkPath = registry.path
        .replace(/^assets_[^/]+\//, 'assets/')
        .replace(/\/package_branch\.xml$/, '/package.xml');
      let trunkText;
      if (trunkPath !== registry.path) {
        try {
          const trunk = store.file(id, trunkPath, registry.revision);
          trunkText = decodeXml(await readFile(store.blobPath(trunk.hash, trunk.size)));
        } catch (error) {
          if (error.status !== 404) throw error;
        }
      }
      const image = readImageResource(xml, registry.path, file.path, trunkText, resourceId);
      const mime = rasterMime(file.path);
      const cachedSize = mime === 'image/png' ? await cachedRasterSize(file) : null;
      const size = cachedSize ?? (mime ? imageSize(await readFile(store.blobPath(file.hash, file.size)), mime) : image.settings.vectorSize);
      return {
        xml, image, trunkText, registry, file,
        metadata: {
          revision: file.revision,
          file: { path: file.path, hash: file.hash, size: file.size, mime,
            width: size ? size[0] : Number(image.attrs.width) || null,
            height: size ? size[1] : Number(image.attrs.height) || null },
          registry: { path: registry.path, hash: registry.hash },
          attrs: image.attrs, settings: image.settings, atlases: image.atlases,
        }
      };
    } catch (error) {
      if (error instanceof RequestError) throw error;
      throw new RequestError(422, 'image_resource_invalid', error.message);
    }
  }

  async function saveImageResource(request, id, path, actor, resourceId) {
    const header = request.headers['x-atolye-image-edit'];
    if (typeof header !== 'string' || !header || header.length > 4096 ||
        !/^application\/octet-stream(?:;|$)/i.test(request.headers['content-type'] || '')) {
      throw invalid('Görsel değişikliği başlığı ve kaynak biçimi gerekli.');
    }
    let input;
    try { input = JSON.parse(decodeURIComponent(header)); } catch { throw invalid('Görsel değişikliği okunamadı.'); }
    if (!input || !Number.isSafeInteger(input.baseRevision) || input.baseRevision < 1 ||
        typeof input.mutationId !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(input.mutationId) ||
        typeof input.registryHash !== 'string' || !hashPattern.test(input.registryHash) ||
        typeof input.imageHash !== 'string' || !hashPattern.test(input.imageHash)) {
      throw invalid('Görsel revizyonu ve kaynak özetleri gerekli.');
    }
    const state = await imageState(id, path, input.baseRevision, resourceId);
    const replacement = await body(request, maxFile);
    const { registry, file, image } = state;
    const { mime, width, height } = state.metadata.file;
    let dimensions = image.settings.vectorSize ?? (width > 0 && height > 0 ? [width, height] : null);
    let xml;
    let nextImage;
    try {
      if (replacement.length) dimensions = replacementSize(replacement, mime);
      xml = updateImageResource(state.xml, image, input.settings, dimensions, { replacing: replacement.length > 0 });
      nextImage = readImageResource(xml, registry.path, file.path, state.trunkText, resourceId);
      dimensions = nextImage.settings.vectorSize ?? dimensions;
    } catch (error) {
      throw new RequestError(422, 'image_edit_invalid', error.message);
    }
    const files = [
      { path: registry.path, hash: input.registryHash },
      { path: file.path, hash: input.imageHash },
    ];
    const edit = { baseRevision: input.baseRevision, mutationId: input.mutationId, files,
      message: ('Görsel kaynağı düzenlendi · ' + image.attrs.name).slice(0, 300) };
    const signatureParts = [edit, input.settings, replacement.length ? sha256(replacement) : null];
    if (resourceId !== undefined) signatureParts.push(resourceId);
    const signature = sha256(JSON.stringify(signatureParts));
    const result = store.commit(id, edit, actor.name, signature, (original, change) => {
      if (change.path === registry.path) return Buffer.from(xml, 'utf8');
      return replacement.length ? replacement : original;
    });
    if (result.applied) wakeCursors(cursors.get(id));
    const hashes = new Map(result.files.map((version) => [version.path, version.hash]));
    return {
      ...result,
      baseRevision: result.revision - (result.applied ? 1 : 0),
      files: result.files.map((version) => ({ ...version, beforeHash: files.find((item) => item.path === version.path)?.hash })),
      image: {
        revision: result.revision,
        registry: { path: registry.path, hash: hashes.get(registry.path) },
        file: { path: file.path, hash: hashes.get(file.path), size: replacement.length || file.size, mime,
          width: dimensions?.[0] ?? null, height: dimensions?.[1] ?? null },
        attrs: nextImage.attrs, settings: nextImage.settings, atlases: nextImage.atlases,
      }
    };
  }

  function discard(id) {
    const current = imports.get(id);
    imports.delete(id);
    for (const file of current?.files.values() ?? []) removeStage(file.filename);
  }

  function expireImports() {
    for (const [id, upload] of imports) {
      if (!upload.finishing && !upload.pending && Date.now() - upload.touched > uploadLifetime) discard(id);
    }
  }

  function findImport(id, actor) {
    expireImports();
    const upload = imports.get(id);
    if (!upload || upload.owner !== actor.name) {
      throw new RequestError(404, 'import_not_found', 'İçe aktarma oturumu bulunamadı.');
    }
    upload.touched = Date.now();
    return upload;
  }

  async function importSource(actor) {
    if (!source) throw new RequestError(404, 'source_not_configured', 'Sunucuda seçili bir FairyGUI kaynağı yok.');
    const projectRoot = await realpath(source).catch(() => {
      throw new RequestError(404, 'source_not_found', 'Yapılandırılmış FairyGUI kaynağı bulunamadı.');
    });
    const sourceKey = sha256(Buffer.from(pathKey(projectRoot)));
    const existing = store.bySource(sourceKey);
    if (existing) return existing;
    const input = await sourceFiles(projectRoot);
    const read = file => stableSourceRead(input.path, file);
    const catalog = await inspect(input.files, read);
    const files = [];
    for (const file of input.files) files.push({ path: file.path, ...store.put(await read(file)) });
    const current = await sourceFiles(projectRoot);
    const currentFiles = new Map(current.files.map(file => [file.path, file]));
    if (input.files.length !== current.files.length || input.files.some(file => {
      const newFile = currentFiles.get(file.path);
      return !newFile || file.size !== newFile.size || file.mtimeMs !== newFile.mtimeMs || file.ino !== newFile.ino;
    })) {
      throw new RequestError(409, 'source_changed', 'FairyGUI kaynağı içe aktarma sırasında değişti.');
    }
    return store.create({ files, name: basename(projectRoot) || catalog.name, entry: catalog.entry, sourceKey, author: actor.name, creatorIdentity: actor.identity });
  }

  async function auth(request, workspaceId, write = false, recoverSubject = false) {
    const actor = await authorizeRequest(request, { workspaceId, write });
    if (workspaceId !== undefined) (store.requireWorkspace ?? store.workspace)(workspaceId);
    if (!actor && hosted?.canRequestSession(grantWorkspace(workspaceId), write)) {
      throw new RequestError(401, 'youtrack_session_required', 'YouTrack oturumu gerekli. Atölye’yi YouTrack proje sekmesinden yeniden açın.');
    }
    const expectedSubject = hosted ? request.headers['x-atolye-subject'] : undefined;
    const previousSubject = actor && expectedSubject !== undefined && actor.subject !== expectedSubject &&
      hosted?.previousSubject(actor, grantWorkspace(workspaceId), expectedSubject);
    if (actor && expectedSubject !== undefined && actor.subject !== expectedSubject) {
      if (!previousSubject) {
        throw new RequestError(403, 'youtrack_account_changed', 'YouTrack hesabı değişti. Devam etmek için önceki hesabınızla Atölye’yi açın.');
      }
      if (!recoverSubject) {
        throw new RequestError(401, 'youtrack_session_required', 'YouTrack oturumu gerekli. Atölye’yi YouTrack proje sekmesinden yeniden açın.');
      }
    }
    if (!actor || !['viewer', 'editor'].includes(actor.role) ||
        typeof actor.name !== 'string' || !actor.name.trim() || actor.name.length > 120 ||
        /[\x00-\x1f\x7f]/.test(actor.name) || (write && actor.role !== 'editor')) {
      throw new RequestError(403, 'forbidden', 'Bu çalışma alanı için gerekli izin yok.');
    }
    const avatar = typeof actor.avatarUrl === 'string' && actor.avatarUrl.length <= 2048 && URL.parse(actor.avatarUrl);
    const avatarUrl = avatar && ['https:', 'http:'].includes(avatar.protocol) && !avatar.username && !avatar.password ? avatar.href : null;
    const name = actor.name.trim();
    const identity = typeof actor.id === 'string' && actor.id.trim() && actor.id.length <= 256 ? 'id:' + actor.id.trim() : 'name:' + name;
    return { role: actor.role, name, avatarUrl, identity, subject: hosted ? actor.subject : undefined,
      ...(recoverSubject && previousSubject && { previousSubject }) };
  }

  function peerIdentity(request, id, session, actor) {
    const local = authorizeRequest === localAuthorization && request.headers['x-atolye-user'] === undefined;
    const peerId = sha256((local ? 'session:' + session : actor.identity) + '\n' + id).slice(0, 24);
    return { local, peerId, key: peerId + ':' + session };
  }

  function stageInteractionDelivery(entry, now) {
    if (!entry?.live || entry.interactionDelivery || !entry.interactions?.length) return;
    const pending = entry.interactions.filter(({ action, expires }) => expires > now &&
      interactionMatchesPlay(action, entry.live.scene.options));
    // Each acknowledged batch advances with a POST sequence, shared by both delivery paths.
    if (pending.length) entry.interactionDelivery = { version: entry.sequence, pending };
    entry.interactions = undefined;
  }

  function livePeerDescriptor(entry, localLabel) {
    return { id: entry.liveId, name: entry.local ? localLabel + entry.local : entry.name, color: entry.color,
      path: entry.path, revision: entry.revision, version: entry.live.version, dirty: entry.live.dirty, followKey: entry.followKey };
  }

  function liveWatchFrame(entry, watch, descriptor) {
    const { version, scene, sceneVersion, sceneBase, fieldVersions, rootDelta, optionsDelta, gesture, tooltip, movieClock } = entry.live;
    if (version <= watch.version) return;
    const frame = { ...descriptor, sceneVersion, gesture, tooltip, movieClock };
    if (watch.delta && watch.sceneVersion >= sceneBase && watch.sceneVersion < sceneVersion) {
      const changes = {};
      for (const [field, changedAt] of Object.entries(fieldVersions)) {
        if (changedAt <= watch.sceneVersion) continue;
        if (field === 'root' && watch.rootAttrs && rootDelta && watch.sceneVersion >= rootDelta.base) {
          changes.rootAttrs = rootDelta.edits;
        } else if (field === 'options' && optionsDelta && watch.sceneVersion >= optionsDelta.base &&
            (!optionsDelta.changes.observationDelta || watch.observationDelta) &&
            (!optionsDelta.changes.templateAttrs || watch.templateAttrs)) {
          Object.assign(changes, optionsDelta.changes);
        } else changes[field] = liveSceneField(scene, field);
      }
      frame.delta = { base: watch.sceneVersion, changes };
    } else if (watch.sceneVersion !== sceneVersion) frame.scene = scene;
    return frame;
  }

  function encodedLiveWatchFrame(entry, watch, localLabel) {
    const { live } = entry;
    if (live.version <= watch.version) return;
    const descriptor = livePeerDescriptor(entry, localLabel);
    const delta = watch.delta && watch.sceneVersion >= live.sceneBase && watch.sceneVersion < live.sceneVersion;
    const base = delta ? watch.sceneVersion : watch.sceneVersion === live.sceneVersion ? live.sceneVersion : undefined;
    const flags = delta ? (Number(watch.rootAttrs) | (Number(watch.observationDelta) << 1) | (Number(watch.templateAttrs) << 2)) : 0;
    const { name, color } = descriptor;
    const cached = encodedLiveWatchFrames.get(live);
    if (cached && cached.base === base && cached.flags === flags && cached.name === name && cached.color === color) return cached;
    const view = liveWatchFrame(entry, watch, descriptor);
    const encoded = { base, flags, name, color, version: view.version, sceneVersion: view.sceneVersion, json: JSON.stringify(view) };
    // Retain only the most recent encoding per publication, even when followers have different bases.
    encodedLiveWatchFrames.set(live, encoded);
    return encoded;
  }

  function streamPresence(request, response, id, url, actor, language) {
    const session = url.searchParams.get('session');
    if (!uuidPattern.test(session ?? '')) throw invalid('İmleç oturumu geçersiz.');
    const followed = url.searchParams.get('watch');
    const sourceVersion = url.searchParams.get('sceneVersion');
    const sentView = { version: Number(url.searchParams.get('version') ?? 0),
      sceneVersion: sourceVersion === null ? undefined : Number(sourceVersion), delta: true,
      rootAttrs: url.searchParams.get('rootAttrs') === '1', observationDelta: url.searchParams.get('observationDelta') === '1',
      templateAttrs: url.searchParams.get('templateAttrs') === '1' };
    if (followed !== null && (!livePeerPattern.test(followed) || !Number.isSafeInteger(sentView.version) || sentView.version < 0 ||
        sentView.sceneVersion !== undefined && (!Number.isSafeInteger(sentView.sceneVersion) ||
          sentView.sceneVersion < 1 || sentView.sceneVersion > sentView.version))) {
      throw invalid('Canlı izleme isteği geçersiz.');
    }
    const { key } = peerIdentity(request, id, session, actor);
    const state = cursors.get(id);
    const path = url.searchParams.get('path') ?? undefined;
    const revision = fileRevision(url);
    const matches = (entry) => entry?.active && (followed ? entry.watchId === followed : entry.live) && entry.path === path &&
      entry.revision === revision && Date.now() - entry.seen < cursorLifetime;
    if (!matches(state?.room.get(key))) return response.writeHead(204, { 'Cache-Control': 'no-store' }).end();
    if (response.destroyed) return;
    const readers = state.presenceReaders;
    readers.get(key)?.close();
    let sending = false, sent = 0, timer;
    const localLabel = language === 'tr' ? 'Yerel oturum ' : 'Local session ';
    const publisher = (own) => {
      if (!followed) return;
      for (const entry of state.room.values()) {
        if (entry !== own && entry.liveId === followed && entry.active && entry.live &&
            Date.now() - entry.seen < cursorLifetime) return entry;
      }
    };
    const reader = { close, flush, followed, receivesLiveView(liveId) {
      return followed === liveId && matches(state.room.get(key)) && !response.destroyed && !output.destroyed &&
        !output.writableNeedDrain && !response.writableNeedDrain;
    } };
    readers.set(key, reader);
    response.once('close', cleanup);
    const compressed = Boolean(followed) && acceptsGzip(request.headers['accept-encoding']);
    const output = compressed ? createGzip({ level: 1, flush: zlibConstants.Z_SYNC_FLUSH }) : response;
    output.on('drain', () => void flush());
    if (compressed) {
      output.on('error', error => response.destroy(error));
      response.on('drain', () => void flush());
      output.pipe(response);
    }
    response.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no', Vary: 'Accept-Encoding',
      ...(compressed && { 'Content-Encoding': 'gzip' }) });
    output.write('\n');
    timer = setInterval(() => void flush(true), cursorLifetime).unref();
    void flush();

    function cleanup() {
      clearInterval(timer);
      releaseReader();
      if (compressed) output.destroy();
    }
    function releaseReader() {
      if (readers.get(key) !== reader) return;
      readers.delete(key);
      // A stream failure must immediately release the pending fallback read.
      state.waiting.get(key)?.();
    }
    function close() {
      clearInterval(timer);
      releaseReader();
      if (output.writableNeedDrain || response.writableNeedDrain) response.destroy();
      else if (!response.destroyed) output.end();
    }
    async function flush(heartbeat = false) {
      let entry = state.room.get(key);
      if (!matches(entry)) return close();
      if (sending || output.writableNeedDrain || response.writableNeedDrain) return;
      const source = publisher(entry);
      const viewPending = followed && (source ? source.live.version > sentView.version : sentView.version > 0);
      if (!heartbeat && !viewPending && (followed || !entry.interactions?.length && !(entry.interactionDelivery?.version > sent))) return;
      sending = true;
      try {
        const current = await auth(request, id, !followed);
        requireTeamView(id);
        if (response.destroyed || readers.get(key) !== reader) return;
        entry = state.room.get(key);
        if (!matches(entry) || current.identity !== actor.identity || current.subject !== actor.subject || current.role !== actor.role) return close();
        if (followed) {
          const latest = publisher(entry);
          const frame = latest && encodedLiveWatchFrame(latest, sentView, localLabel);
          if (frame || !latest && sentView.version > 0) {
            output.write('{"liveView":' + (frame?.json ?? 'null') + ',"presenceVersion":' + state.version + '}\n');
            // Written frames define the delta chain for this connection, independently of POST acknowledgements.
            sentView.version = frame?.version ?? 0;
            sentView.sceneVersion = frame?.sceneVersion;
          } else if (heartbeat) output.write('\n');
        } else {
          const now = Date.now();
          stageInteractionDelivery(entry, now);
          const delivery = entry.interactionDelivery;
          if (delivery?.version > sent) {
            const interactions = delivery.pending.filter(({ expires }) => expires > now).map(({ action }) => action);
            if (interactions.length) output.write(JSON.stringify({ interactions, interactionVersion: delivery.version }) + '\n');
            sent = delivery.version;
          } else if (heartbeat) output.write('\n');
        }
      } catch { close(); }
      finally { sending = false; }
    }
  }

  async function cursorPresence(request, response, id, url, actor, language, requestTime) {
    const suppliedPath = url.searchParams.get('path');
    const path = suppliedPath === null ? undefined : projectPath(suppliedPath);
    if (path && (!projectAssets.test(path) || extname(path).toLowerCase() !== '.xml' || /^package(?:_branch)?\.xml$/i.test(basename(path)))) {
      throw invalid('İmleç konumu bir FairyGUI bileşenine bağlanır.');
    }
    const editor = actor.role === 'editor';
    const input = await jsonBody(request, false, editor ? liveBodyLimit : liveViewerBodyLimit, editor);
    requireTeamView(id);
    const { session, sequence, point, area = 'canvas', screen, target, live, watch, watchedCanvas, interaction, interactionBatch, interactionAck,
      interactionSequence, since, active = true } = input;
    if (typeof session !== 'string' || !uuidPattern.test(session) || !Number.isSafeInteger(sequence) || sequence < 1 ||
        typeof active !== 'boolean' || since !== undefined && (!Number.isSafeInteger(since) || since < 0) ||
        Object.keys(input).some(key => prototypeKeys.has(key)) || !cursorAreas.has(area) ||
        (screen !== undefined && !presencePoint(screen, 0, 1)) ||
        (point !== null && (area === 'canvas' ? !path && watchedCanvas === undefined || !presencePoint(point, -1000, 1000) : !presencePoint(point, 0, 1)))) {
      throw invalid('İmleç oturumu veya konumu geçersiz.');
    }
    const popupCursor = validPanelPopupCursorKey(target?.key) && (area === 'inspector' || area === 'library');
    if (target !== undefined) {
      const toolbar = toolbarCursorArea(target?.key);
      const known = toolbar ? path && toolbar === area : popupCursor || livePanelNames.includes(area) &&
        typeof target?.key === 'string' && !target.key.startsWith('control:') && !target.key.startsWith('popup:') && /^[a-z\d:_-]{1,160}$/i.test(target.key);
      if (!known || point === null || !presenceShape(target, ['key', 'point']) || !presencePoint(target.point, 0, 1)) {
        throw invalid('İmleç oturumu veya konumu geçersiz.');
      }
    }
    if (watch !== undefined && (!presenceShape(watch, ['id', 'version', 'sceneVersion', 'delta', 'rootAttrs', 'observationDelta', 'templateAttrs']) || typeof watch.id !== 'string' ||
        !livePeerPattern.test(watch.id) || !Number.isSafeInteger(watch.version) || watch.version < 0 ||
        watch.delta !== undefined && typeof watch.delta !== 'boolean' ||
        watch.rootAttrs !== undefined && typeof watch.rootAttrs !== 'boolean' ||
        watch.observationDelta !== undefined && typeof watch.observationDelta !== 'boolean' ||
        watch.templateAttrs !== undefined && typeof watch.templateAttrs !== 'boolean' ||
        watch.sceneVersion !== undefined && (!Number.isSafeInteger(watch.sceneVersion) ||
          watch.sceneVersion < 1 || watch.sceneVersion > watch.version))) {
      throw invalid(language === 'tr' ? 'Canlı izleme isteği geçersiz.' : 'The live watch request is invalid.');
    }
    if (watchedCanvas !== undefined && (!watch || (area !== 'canvas' && !livePanelNames.includes(area)) || point === null || !Array.isArray(watchedCanvas) ||
        watchedCanvas.length !== 2 || typeof watchedCanvas[0] !== 'string' || !watchedCanvas[0] || watchedCanvas[0].length > 460 ||
        !Number.isSafeInteger(watchedCanvas[1]) || watchedCanvas[1] < 1)) throw invalid('İzlenen tuval konumu geçersiz.');
    const commands = interactionBatch ?? (interaction === undefined ? [] : [interaction]);
    if (interactionBatch !== undefined && (interaction !== undefined || !Array.isArray(interactionBatch) ||
        !interactionBatch.length || interactionBatch.length > liveInteractionBatchLimit ||
        Buffer.byteLength(JSON.stringify(interactionBatch)) > liveInteractionBatchBytes || interactionSequence === undefined) ||
        !Array.isArray(commands) || commands.some(action => !active || !watch || !validLiveInteraction(action)) ||
        interactionAck !== undefined && (!Number.isSafeInteger(interactionAck) || interactionAck < 0 || interactionAck >= sequence) ||
        interactionSequence !== undefined && (!commands.length || !Number.isSafeInteger(interactionSequence) ||
          interactionSequence < 1 || interactionSequence > sequence)) {
      throw invalid(language === 'tr' ? 'Canlı etkileşim isteği geçersiz.' : 'The live interaction request is invalid.');
    }
    const publishing = live !== undefined && live !== null;
    if (publishing) {
      if (actor.role !== 'editor') throw new RequestError(403, 'forbidden', 'Bu çalışma alanı için gerekli izin yok.');
      if (!path || !validLiveDraft(live)) throw invalid(language === 'tr' ? 'Canlı taslak veya sahne geçersiz.' : 'The live draft or scene is invalid.');
      if (response.destroyed) return;
      const writer = await auth(request, id, true);
      if (writer.identity !== actor.identity) throw new RequestError(403, 'forbidden', 'Bu çalışma alanı için gerekli izin yok.');
    }
    if (response.destroyed) return;
    requireTeamView(id);
    const workspace = store.workspace(id);
    let head = workspace.revision;
    const revision = fileRevision(url) ?? head;
    if (revision > head) throw new RequestError(404, 'revision_not_found', 'Bu revizyon bulunamadı.', { revision: head });
    const component = path ? store.file(id, path, revision).path : undefined;
    let state = cursors.get(id);
    if (!state) cursors.set(id, state = { room: new Map(), waiting: new Map(), presenceReaders: new Map(), noteVersions: new Map(), version: 0, roomVersion: 0 });
    const { room } = state;
    let now = Date.now();
    expireCursors(state, now);

    const { local: localSession, peerId, key } = peerIdentity(request, id, session, actor);
    const previous = room.get(key);
    const liveId = previous?.liveId ?? (localSession ? peerId : sha256(key).slice(0, 24));
    const fresh = !previous || sequence > previous.sequence;
    const receivedInteraction = previous?.interactionSequence ?? 0;
    const enqueueInteraction = fresh && commands.length > 0 &&
      (interactionSequence === undefined || interactionSequence > receivedInteraction);
    let interactions;
    if (fresh) {
      state.waiting.get(key)?.();
      const sessions = [...room.values()];
      const sameUser = sessions.filter(entry => entry.peerId === peerId);
      if (!previous && (room.size >= 128 || sameUser.length >= 12)) {
        throw new RequestError(429, 'presence_limit', 'Canlı imleç oturumu sınırına ulaşıldı.');
      }
      const assigned = sameUser[0]?.color;
      const first = parseInt(peerId.slice(0, 8), 16) % cursorColors.length;
      const used = new Set(sessions.map(entry => entry.color));
      const color = assigned ?? cursorColors.slice(first).concat(cursorColors.slice(0, first)).find(choice => !used.has(choice)) ?? cursorColors[first];
      const moved = !previous || previous.path !== component || previous.revision !== revision || previous.area !== area ||
        Boolean(point) !== Boolean(previous.point) ||
        Boolean(watchedCanvas) !== Boolean(previous.watchedCanvas) ||
        watchedCanvas?.some((part, index) => part !== previous.watchedCanvas?.[index]) ||
        point?.some((axis, index) => axis !== previous.point?.[index]) || target?.key !== previous.target?.key ||
        target?.point.some((axis, index) => axis !== previous.target?.point[index]);
      const sameScope = previous?.path === component && previous?.revision === revision;
      let publication = active && sameScope && actor.role === 'editor' && live !== null ? previous.live : undefined;
      let liveVersion = previous?.liveVersion ?? 0;
      if (active && publishing && live.version > liveVersion) {
        let scene = live.scene ?? publication?.scene;
        if (!scene || live.delta && live.delta.base !== publication?.sceneVersion) {
          throw new RequestError(409, 'presence_scene_required', language === 'tr' ?
          'Canlı taslağın tam sahnesini yeniden gönderin.' : 'Send the full live draft scene again.');
        }
        let sceneBase = publication?.sceneBase;
        let fieldVersions = publication?.fieldVersions;
        let rootDelta = publication?.rootDelta;
        let optionsDelta = publication?.optionsDelta;
        if (live.scene) {
          sceneBase = live.version;
          fieldVersions = {};
          rootDelta = undefined;
          optionsDelta = undefined;
        } else if (live.delta) {
          const { changes } = live.delta;
          if (!(changes.panels ?? Boolean(scene.panels)) &&
              livePanelFields.some(field => changes[field] != null)) {
            throw invalid(language === 'tr' ? 'Canlı panel değişikliği geçersiz.' : 'The live panel update is invalid.');
          }
          const patched = patchLiveScene(scene, changes);
          if (!validLiveScene(patched, scene) || liveSceneBytes(patched, scene) > liveBodyLimit) {
            throw invalid(language === 'tr' ? 'Canlı taslak veya sahne geçersiz.' : 'The live draft or scene is invalid.');
          }
          scene = patched;
          // Keep the last patch per field. Lagging watchers receive the canonical field.
          if (changes.rootAttrs) rootDelta = { base: fieldVersions.root ?? sceneBase, edits: changes.rootAttrs };
          else if (Object.hasOwn(changes, 'root')) rootDelta = undefined;
          const { observationDelta, templateAttrs } = changes;
          if (observationDelta || templateAttrs) {
            // Observation fields replace whole arrays. A newer sample that covers all
            // previous fields can also catch up a slow viewer directly from the older base.
            const prior = optionsDelta?.changes;
            const replacesPrior = observationDelta && prior?.observationDelta && !prior.templateAttrs &&
              Object.keys(prior.observationDelta).every(key => Object.hasOwn(observationDelta, key));
            optionsDelta = { base: replacesPrior ? optionsDelta.base : fieldVersions.options ?? sceneBase,
              changes: { ...(observationDelta && { observationDelta }), ...(templateAttrs && { templateAttrs }) } };
          } else if (Object.hasOwn(changes, 'options')) optionsDelta = undefined;
          fieldVersions = { ...fieldVersions };
          for (const field of Object.keys(changes)) {
            fieldVersions[field === 'rootAttrs' ? 'root' : field === 'observationDelta' || field === 'templateAttrs' ? 'options' : field] = live.version;
          }
          if (changes.panels === false) {
            for (const field of livePanelFields) fieldVersions[field] = live.version;
          }
        }
        liveVersion = live.version;
        publication = { version: live.version, dirty: live.dirty, scene, sceneBase, fieldVersions, rootDelta, optionsDelta,
          sceneVersion: live.scene || live.delta ? live.version : publication.sceneVersion, gesture: live.gesture,
          movieClock: live.movieClock?.[0] === performance.timeOrigin &&
            (scene.options.observation?.movies?.length || scene.options.observation?.skeletons?.length)
            ? live.movieClock : undefined,
          tooltip: scene.options.playing === true ? live.tooltip ?? undefined : undefined };
      }
      let queued, interactionDelivery;
      if (sameScope && publication) {
        const valid = ({ action, expires }) => expires > now && interactionMatchesPlay(action, publication.scene.options);
        queued = previous.interactions?.filter(valid);
        if (interactionAck === undefined) {
          if (queued?.length) interactions = queued.map(({ action }) => action);
          queued = undefined;
        } else {
          const previousDelivery = previous.interactionDelivery;
          if (previousDelivery?.version > interactionAck) {
            const pending = previousDelivery.pending.filter(valid);
            if (pending.length) interactionDelivery = { version: previousDelivery.version, pending };
          }
          if (!interactionDelivery && queued?.length) {
            // The client sequence stays monotone even if this presence entry expires.
            interactionDelivery = { version: sequence, pending: queued };
            queued = undefined;
          }
        }
      }
      room.set(key, { peerId, name: actor.name, local: localSession ? session.slice(0, 4).toUpperCase() : null, color, path: component,
        revision, area, point, screen, target, sequence, active, watchId: watch?.id, watchedCanvas, seen: now, moved: moved ? now : previous.moved,
        liveId, followKey: previous?.followKey ?? sha256(JSON.stringify([workspace.branchRootId ?? id, actor.identity, session])).slice(0, 24),
        liveVersion, live: publication, interactions: queued, interactionDelivery,
        interactionSequence: receivedInteraction });
      void state.presenceReaders.get(key)?.flush();
      const changedPublication = publication !== previous?.live;
      const changedDescriptor = changedPublication && (!publication || !previous?.live || publication.dirty !== previous.live.dirty);
      if (moved || active !== previous?.active || changedDescriptor || watch?.id !== previous?.watchId ||
          actor.name !== previous?.name || color !== previous?.color || Boolean(screen) !== Boolean(previous?.screen) ||
          screen?.some((axis, index) => axis !== previous?.screen?.[index])) wakeCursors(state);
      else if (changedPublication) wakeLiveCursors(state, liveId);
      if (changedPublication) wakeLiveView(state, liveId);
    }
    if (enqueueInteraction) {
      for (const [sessionKey, entry] of room) {
        if (sessionKey === key || !entry.active || !entry.live || watch?.id !== entry.liveId) continue;
        const destination = interactionSequence === undefined ? entry : { ...entry, interactions: [...(entry.interactions ?? [])] };
        for (const interaction of commands) {
          if (interaction.path !== entry.path || interaction.revision !== entry.revision ||
              !interactionMatchesPlay(interaction, entry.live.scene.options)) continue;
          const action = { ...interaction, role: actor.role };
          if (livePlayKinds.has(action.kind) && action.kind !== 'play') action.origin = liveId;
          if (queueLiveInteraction(destination, action, now)) {
            if (interactionSequence === undefined) wakeCursors(state);
          } else if (interactionSequence !== undefined) {
            throw new RequestError(429, 'presence_limit', 'Live interaction queue is full.');
          }
        }
        if (interactionSequence !== undefined) {
          entry.interactions = destination.interactions;
          wakeCursors(state);
        }
        void state.presenceReaders.get(sessionKey)?.flush();
        break;
      }
      if (interactionSequence !== undefined) room.get(key).interactionSequence = interactionSequence;
    }
    const unseenLiveView = watch && !state.presenceReaders.get(key)?.receivesLiveView(watch.id) &&
      [...room.values()].some(entry => entry.active && entry.liveId === watch.id && entry.live?.version > watch.version);
    if (active && fresh && since >= state.roomVersion && since <= state.version && !unseenLiveView && live === undefined && !commands.length &&
        interactionAck !== undefined && !room.get(key)?.interactionDelivery) {
      await waitForCursors(state, key, response);
      if (response.destroyed) return;
      const current = await auth(request, id);
      if (response.destroyed) return;
      if (current.identity !== actor.identity || current.role !== actor.role) {
        throw new RequestError(403, 'forbidden', 'Bu çalışma alanı için gerekli izin yok.');
      }
      requireTeamView(id);
      head = store.workspace(id).revision;
      now = Date.now();
      const entry = room.get(key);
      if (entry?.sequence === sequence) stageInteractionDelivery(entry, now);
    }
    const localLabel = language === 'tr' ? 'Yerel oturum ' : 'Local session ';
    const peers = new Map();
    const livePeers = [];
    const participants = [];
    const publishers = new Map();
    for (const entry of room.values()) if (entry.active && entry.live) publishers.set(entry.liveId, entry);
    const own = room.get(key);
    let liveView, watchedCursor;
    for (const [sessionKey, entry] of room) {
      if (!entry.active) continue;
      const name = entry.local ? localLabel + entry.local : entry.name;
      const viewing = publishers.get(entry.watchId) ?? entry;
      if (viewing.path) participants.push({ id: entry.peerId, liveId: entry.liveId, name, color: entry.color,
        canvasId: viewing.liveId, path: viewing.path, revision: viewing.revision, self: sessionKey === key });
      if (entry.live && sessionKey !== key) {
        const descriptor = livePeerDescriptor(entry, localLabel);
        livePeers.push(descriptor);
        if (watch?.id === entry.liveId) {
          watchedCursor = entry;
          liveView = liveWatchFrame(entry, watch, descriptor);
        }
      }
      if (!entry.point || entry.peerId === peerId || peers.get(entry.peerId)?.moved > entry.moved) continue;
      if (entry.watchedCanvas) {
        const canvas = publishers.get(entry.watchId);
        const [path, revision] = entry.watchedCanvas;
        if (!canvas || canvas.path !== path || canvas.revision !== revision || (canvas !== own && canvas.liveId !== watch?.id)) continue;
      } else if (entry.area === 'canvas' && (entry.path !== component || entry.revision !== revision)) continue;
      peers.set(entry.peerId, entry);
    }
    if (watchedCursor?.point && !watchedCursor.watchedCanvas) peers.set(watchedCursor.peerId, watchedCursor);
    const delivery = own?.interactionDelivery;
    let interactionVersion;
    if (interactionAck !== undefined && delivery?.version > interactionAck) {
      const pending = delivery.pending.filter(({ expires }) => expires > now);
      if (pending.length) {
        interactions = pending.map(({ action }) => action);
        interactionVersion = delivery.version;
      }
    }
    return json(response, { revision: head, presenceVersion: state.version, peers: [...peers.values()].map((entry) => ({
      id: entry.peerId, liveId: entry.liveId, name: entry.local ? localLabel + entry.local : entry.name,
      color: entry.color, area: entry.area, point: entry.point, screen: entry.screen,
      canvasId: entry.watchedCanvas ? entry.watchId : undefined,
      watchedCanvas: entry.watchedCanvas,
      target: entry.watchedCanvas && entry.area !== 'canvas' || entry === watchedCursor || entry.path === component && entry.revision === revision ? entry.target : undefined,
      followedOnly: entry.watchedCanvas ? entry.watchId !== own?.liveId : entry === watchedCursor &&
        (entry.peerId === peerId || entry.area === 'canvas' && (entry.path !== component || entry.revision !== revision)),
    })), livePeers, participants, liveView, interactions, interactionVersion,
      noteVersions: [...new Set([component, watchedCursor?.path].filter(Boolean))].map(path => [path, state.noteVersions.get(path) ?? 0]),
      interactionReliable: interactionAck !== undefined ? true : undefined,
      interactionBatch: interactionAck !== undefined ? true : undefined,
      interactionStream: editor && interactionAck !== undefined ? true : undefined,
      presenceSceneStream: true,
      presenceFollowedCursors: true,
      presenceFollowedPanelCursors: true,
      presencePopupCursors: true,
      presencePopupScroll: true,
      playSessionScoped: interactionAck !== undefined ? true : undefined,
      playDoubleClick: true,
      presenceGzip: editor || undefined,
      presenceSceneDelta: true,
      presenceRootAttrs: true,
      presenceObservationDelta: true,
      presenceTemplateAttrs: true,
      tooltipPresence: true,
      moviePlaybackPresence: true,
      skeletonPlaybackPresence: true,
      presenceClock: [performance.timeOrigin, requestTime, performance.now()],
      interactionSequence: interactionSequence !== undefined && interactionSequence <= own?.interactionSequence ? interactionSequence : undefined,
      publishedVersion: own?.live?.version ?? 0 }, 200, undefined, liveView && request);
  }

  async function uploadRoute(request, response, url, parts, actor) {
    if (parts.length === 2 && request.method === 'POST') {
      await jsonBody(request, true);
      expireImports();
      if (imports.size >= 4) throw new RequestError(429, 'import_limit', 'Önce açık içe aktarma oturumlarını tamamlayın.');
      const id = randomUUID();
      imports.set(id, { owner: actor.name, files: new Map(), size: 0, pending: 0, touched: Date.now(), finishing: false });
      return json(response, { id }, 201);
    }
    const id = parts[2];
    if (!uuidPattern.test(id ?? '')) throw invalid('İçe aktarma kimliği geçersiz.');
    const upload = findImport(id, actor);
    if (parts.length === 4 && parts[3] === 'file' && request.method === 'PUT') {
      const path = projectPath(url.searchParams.get('path'));
      if (upload.finishing || upload.pending >= 6) throw new RequestError(409, 'import_busy', 'İçe aktarma oturumu meşgul.');
      upload.pending += 1;
      try {
        const bytes = await body(request, maxFile);
        const hash = sha256(bytes);
        const key = pathKey(path);
        const prior = upload.files.get(key);
        if (prior) {
          if (prior.path !== path || prior.hash !== hash) throw new RequestError(409, 'duplicate_file', 'Aynı proje yolu farklı içerikle gönderildi.');
          return json(response, { path, size: prior.size, hash });
        }
        checkImportSize(upload.files.size + 1, upload.size + bytes.length);
        const filename = join(data, 'upload-' + randomUUID());
        try { writeFileSync(filename, bytes, { flag: 'wx' }); } catch (error) {
          removeStage(filename);
          throw error;
        }
        upload.files.set(key, { path, filename, size: bytes.length, hash });
        upload.size += bytes.length;
        return json(response, { path, size: bytes.length, hash }, 201);
      } finally {
        upload.pending -= 1;
        upload.touched = Date.now();
      }
    }
    if (parts.length === 4 && parts[3] === 'finish' && request.method === 'POST') {
      const input = await jsonBody(request, true);
      if (upload.pending || upload.finishing) throw new RequestError(409, 'import_busy', 'Önce dosya yüklemelerinin bitmesini bekleyin.');
      upload.finishing = true;
      try {
        const staged = [...upload.files.values()];
        const catalog = await inspect(staged, file => readFile(file.filename));
        const name = nameValue(input.name, catalog.name);
        const files = staged.map(file => ({ path: file.path, ...store.put(readFileSync(file.filename)) }));
        const result = store.create({ files, entry: catalog.entry, name, sourceKey: null, author: actor.name, creatorIdentity: actor.identity });
        discard(id);
        return json(response, result, 201);
      } finally {
        upload.finishing = false;
      }
    }
    if (parts.length === 3 && request.method === 'DELETE' && !upload.pending && !upload.finishing) {
      discard(id);
      response.writeHead(204).end();
      return;
    }
    throw new RequestError(404, 'not_found', 'İşlem bulunamadı.');
  }

  async function handle(request, response, language) {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('X-Frame-Options', 'DENY');
    response.setHeader('Referrer-Policy', 'no-referrer');
    const url = new URL(request.url, 'http://localhost');
    const parts = url.pathname.split('/').filter(Boolean);
    const api = parts[0] === 'api';
    if (lan) {
      const { host, origin, 'sec-fetch-site': site } = request.headers;
      if (!lan.accepts(request) || origin !== undefined && origin !== 'http://' + host ||
          api && site && site !== 'same-origin' && site !== 'none') {
        throw new RequestError(403, 'forbidden', 'İstek Atölye yerel ağ adresinden gelmeli.');
      }
      if (!lan.authorized(request)) {
        response.setHeader('WWW-Authenticate', 'Basic realm="Atolye LAN", charset="UTF-8"');
        throw new RequestError(401, 'lan_access_required', 'Atölye yerel ağ anahtarı gerekli.');
      }
    } else checkLocal(request, api, hosted?.origin);
    if (hosted && url.pathname === '/fairy/connect' && request.method === 'GET') {
      const connectLanguage = url.searchParams.get('lang');
      return youTrackConnectPage(response, ['en', 'tr'].includes(connectLanguage) ? connectLanguage : language);
    }
    if (url.pathname === '/fairy/' && ['GET', 'HEAD'].includes(request.method)) {
      response.writeHead(308, { Location: '/fairy.html' + url.search }).end();
      return;
    }
    if (!api && ['GET', 'HEAD'].includes(request.method) && await staticFile(url.pathname, request, response)) return;
    if (api && parts[1] === 'health' && parts.length === 2 && request.method === 'GET') return json(response, { ok: true });
    if (hosted && url.pathname === '/api/youtrack/launch' && request.method === 'POST') {
      hosted.requireService(request);
      return json(response, hosted.launch(await jsonBody(request, false, 4096)), 201);
    }
    if (hosted && url.pathname === '/api/youtrack/session' && request.method === 'POST') {
      const { ticket } = await jsonBody(request, false, 1024);
      const { workspaceId, cookie } = hosted.exchange(request, ticket);
      response.setHeader('Set-Cookie', cookie);
      return json(response, { workspaceId });
    }
    if (api && parts[1] === 'imports') {
      return uploadRoute(request, response, url, parts, await auth(request, undefined, true));
    }
    if (!api || parts[1] !== 'workspaces') throw new RequestError(404, 'not_found', 'İşlem bulunamadı.');

    if (parts.length === 2 && request.method === 'GET') {
      const requested = hosted ? url.searchParams.get('workspace') ?? undefined : undefined;
      const actor = await auth(request, requested, false, true);
      const workspaces = [];
      const expectedSubject = hosted ? request.headers['x-atolye-subject'] : undefined;
      const grants = hosted?.workspaceGrants(request);
      const candidates = grants ? store.list({ workspaceIds: [...grants.keys()], grantOrigin: hosted.origin }) : store.list();
      for (const workspace of candidates) {
        const local = grants ? null : await authorizeRequest(request, { workspaceId: workspace.id, write: false });
        const access = store.access?.(workspace.id);
        if (store.access && !access) continue;
        const permitted = grants ? grants.get(grantWorkspace(workspace.id, access)) : local;
        if (permitted && ['viewer', 'editor'].includes(permitted.role) &&
            (expectedSubject === undefined || permitted.subject === actor.subject)) {
          workspaces.push({ ...workspaceSummary(workspace, { role: permitted.role, identity: typeof permitted.id === 'string' ? 'id:' + permitted.id.trim() : 'name:' + permitted.name.trim() }, access), ...(hosted && { role: permitted.role }) });
        }
      }
      const configured = !hosted && source ? await realpath(source).catch(() => null) : null;
      const imported = configured ? store.bySource(sha256(Buffer.from(pathKey(configured)))) : null;
      const preset = !hosted && source ? { name: basename(source), imported: !!imported } : undefined;
      const choices = workspaces.map((item) => imported?.id === item.id ? { ...item, name: preset.name } : item);
      const nativeColorSpace = hosted ? undefined : await nativePublisher?.colorSpace();
      return json(response, { workspaces: choices, preset, nativePublish: !!nativePublisher,
        nativeLua: !!nativePublisher?.luaAvailable, nativeColorSpace,
        youTrack: hosted ? { role: actor.role, subject: actor.subject, ...(actor.previousSubject && { previousSubject: actor.previousSubject }) } : undefined });
    }
    if (parts.length === 3 && parts[2] === 'import-source' && request.method === 'POST') {
      const actor = await auth(request, undefined, true);
      await jsonBody(request, true);
      sourcePending ??= importSource(actor).finally(() => { sourcePending = undefined; });
      const imported = await sourcePending;
      return json(response, { ...imported, name: basename(source) || imported.name });
    }
    if (parts.length === 3 && parts[2] === 'import-resource' && request.method === 'POST') {
      const actor = await auth(request, undefined, true);
      const transfer = readResourcePackage(await body(request, maxFile), url.searchParams.get('name') || 'FairyGUI.fairypackage');
      const files = transfer.files.map((file) => ({ path: projectPath(file.path), ...store.put(file.bytes) }));
      await inspect(files, file => readFile(store.blobPath(file.hash, file.size)));
      return json(response, store.create({ files, entry: transfer.entry, name: transfer.name, sourceKey: null, author: actor.name, creatorIdentity: actor.identity }), 201);
    }
    const [, , id, action] = parts;
    if (parts.length === 3 && uuidPattern.test(id ?? '') && request.method === 'DELETE') {
      const actor = await auth(request, id, true);
      if (!workspaceSummary(store.workspace(id), actor).canDeleteBranch) {
        throw new RequestError(403, 'forbidden', 'Yalnızca oluşturduğunuz çalışma dalını silebilirsiniz.');
      }
      const result = store.deleteBranch(id);
      clearWorkspacePresence(id);
      for (const key of catalogs.keys()) if (key.startsWith(id + ':')) catalogs.delete(key);
      return json(response, result);
    }
    if (parts.length !== 4 || !uuidPattern.test(id ?? '')) throw new RequestError(404, 'not_found', 'İşlem bulunamadı.');
    if (request.method === 'POST' && action === 'presence') {
      const requestTime = performance.now();
      const actor = await auth(request, id);
      requireTeamView(id);
      return cursorPresence(request, response, id, url, actor, language, requestTime);
    }
    if (request.method === 'GET' && action === 'presence') {
      const actor = await auth(request, id, !url.searchParams.has('watch'));
      requireTeamView(id);
      return streamPresence(request, response, id, url, actor, language);
    }
    const actor = await auth(request, id, request.method !== 'GET' && action !== 'view');

    if (request.method === 'POST' && action === 'copy') {
      const input = await jsonBody(request);
      const source = store.workspace(id);
      const name = nameValue(input.name, source.name + ' kopyası');
      if (input.revision !== undefined && !Number.isSafeInteger(input.revision)) throw invalid('Revizyon geçersiz.');
      const result = store.copy(id, { name, revision: input.revision, author: actor.name, creatorIdentity: actor.identity,
        grantWorkspaceId: hosted ? grantWorkspace(id) : null, grantOrigin: hosted?.origin });
      return json(response, workspaceSummary(result, actor), 201);
    }
    if (action === 'view' && ['GET', 'POST'].includes(request.method)) {
      if (request.method === 'POST') {
        const input = await jsonBody(request);
        if (typeof input.teamVisible !== 'boolean') throw invalid('Ekip görünümü geçersiz.');
        if (!workspaceSummary(store.workspace(id), actor).canManageView) throw new RequestError(403, 'forbidden', 'Yalnızca proje sahibi ekip görünümünü değiştirebilir.');
        store.setTeamVisible(id, input.teamVisible);
        if (!input.teamVisible) clearWorkspacePresence(id);
      }
      return json(response, { ...workspaceSummary(store.workspace(id), actor), ...(hosted && { role: actor.role }) });
    }
    if (request.method === 'GET' && action === 'catalog') {
      const entry = revisionCatalog(id, fileRevision(url));
      const catalog = await entry.promise;
      const compress = acceptsGzip(request.headers['accept-encoding']);
      const metadata = workspaceSummary(store.workspace(id), actor);
      const encode = () => Buffer.from(JSON.stringify({ ...catalog, ...metadata, revision: catalog.revision, workspaceId: id,
        warnings: localizedWarnings(catalog.warnings, language) }));
      const compressionKey = language + ':' + JSON.stringify(metadata);
      if (compress && !entry.compressed.has(compressionKey)) {
        entry.compressed.set(compressionKey, gzipBytes(encode(), { level: 4 }).catch(error => {
          entry.compressed.delete(compressionKey);
          throw error;
        }));
      }
      const bytes = compress ? await entry.compressed.get(compressionKey) : encode();
      response.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8', 'Content-Length': bytes.length, 'Cache-Control': 'no-store',
        'Content-Language': language, Vary: 'Accept-Language, Accept-Encoding', ...(compress && { 'Content-Encoding': 'gzip' }),
        ...(actor.subject && { 'X-Atolye-Subject': actor.subject }),
      });
      return response.end(bytes);
    }
    if (request.method === 'GET' && action === 'history') {
      return json(response, { revisions: localizedHistory(store.history(id), language) }, 200, language);
    }
    if (action === 'notes') {
      const path = projectPath(url.searchParams.get('path'));
      if (!projectAssets.test(path) || extname(path).toLowerCase() !== '.xml' || basename(path) === 'package.xml') {
        throw invalid('Notlar bir FairyGUI bileşenine bağlanır.');
      }
      store.file(id, path, fileRevision(url));
      let changed = false;
      if (request.method === 'POST') {
        const input = await jsonBody(request);
        const message = typeof input?.text === 'string' ? input.text.trim() : '';
        if (!uuidPattern.test(input?.id ?? '') || !message || message.length > 2000 ||
            ![input.x, input.y].every(axis => Number.isFinite(axis) && Math.abs(axis) <= 1e6)) {
          throw invalid('Not metni veya tuval konumu geçersiz.');
        }
        const anchor = input.anchor;
        if (anchor !== undefined && (typeof anchor?.id !== 'string' || !anchor.id || anchor.id.length > 256 ||
            ![anchor.x, anchor.y].every(axis => Number.isFinite(axis) && axis >= 0 && axis <= 1))) {
          throw invalid('Not metni veya tuval konumu geçersiz.');
        }
        const target = anchor && { id: anchor.id, x: anchor.x, y: anchor.y };
        store.saveNote(id, path, { id: input.id, x: input.x, y: input.y, text: message, avatarUrl: actor.avatarUrl, anchor: target }, actor.name);
        changed = true;
      } else if (request.method === 'DELETE') {
        const noteId = url.searchParams.get('note');
        if (!uuidPattern.test(noteId ?? '')) throw invalid('Not kimliği geçersiz.');
        changed = store.deleteNote(id, path, noteId).changes > 0;
      } else if (request.method !== 'GET') throw new RequestError(405, 'method_not_allowed', 'İşlem desteklenmiyor.');
      const state = cursors.get(id);
      if (changed && state) {
        wakeCursors(state);
        state.noteVersions.set(path, state.version);
      }
      return json(response, { notes: store.notes(id, path) });
    }
    if (action === 'image-resource') {
      const path = projectPath(url.searchParams.get('path'));
      const resourceId = url.searchParams.get('resourceId') ?? undefined;
      if (request.method === 'GET') return json(response, (await imageState(id, path, fileRevision(url), resourceId)).metadata);
      if (request.method === 'POST') return json(response, await saveImageResource(request, id, path, actor, resourceId));
    }
    if (request.method === 'GET' && (action === 'file' || action === 'component')) {
      const path = projectPath(url.searchParams.get('path'));
      const file = store.file(id, path, fileRevision(url));
      const filename = store.blobPath(file.hash, file.size);
      const etag = '"' + file.hash + '"';
      response.setHeader('ETag', etag);
      if (action === 'component') {
        if (!projectAssets.test(path) || extname(path).toLowerCase() !== '.xml') throw invalid('Bileşen yolu XML olmalı.');
        const component = await componentDocument(path, file, filename);
        if (url.searchParams.get('dependencies') !== 'direct') return json(response, component);
        const prefix = JSON.stringify(component).slice(0, -1) + ',"dependencies":[';
        const dependencies = await directComponents(id, component, response, componentPreloadOutput - Buffer.byteLength(prefix) - 2);
        if (response.destroyed) return;
        // The root's file hash is not a validator for this larger representation.
        response.removeHeader('ETag');
        return jsonBytes(response, Buffer.from(prefix + dependencies.join(',') + ']}'), 200, undefined, request);
      }
      if (/\.tga$/i.test(path) && url.searchParams.get('view') === 'png') {
        const tag = 'W/"tga-png-v1-' + file.hash + '"';
        const headers = { 'ETag': tag, 'Cache-Control': 'private, no-cache' };
        if (matchesStaticTag(request.headers['if-none-match'], tag)) return response.writeHead(304, headers).end();
        const bytes = await tgaPreview(file, filename);
        if (response.destroyed) return;
        return response.writeHead(200, { ...headers, 'Content-Type': 'image/png', 'Content-Length': bytes.length,
          'Content-Security-Policy': "sandbox; default-src 'none'" }).end(bytes);
      }
      const font = projectAssets.test(path) && /\.(?:ttf|otf|ttc)$/i.test(path) &&
        file.size >= 4096 && file.size <= 2 * 1024 * 1024;
      const useGzip = font && acceptsGzip(request.headers['accept-encoding']);
      const representation = useGzip ? 'W/"' + file.hash + '-gzip"' : etag;
      if (font) {
        response.setHeader('ETag', representation);
        response.setHeader('Vary', 'Accept-Encoding');
        response.setHeader('Cache-Control', 'private, no-cache');
      }
      const validator = request.headers['if-none-match'];
      if (font ? matchesStaticTag(validator, representation) : validator === etag) {
        response.writeHead(304).end();
        return;
      }
      const compressed = useGzip ? await staticGzip(filename, representation) : undefined;
      if (response.destroyed) return;
      const contentType = previewTypes[extname(path).toLowerCase()] || 'application/octet-stream';
      response.writeHead(200, {
        'Content-Type': contentType,
        'Content-Length': compressed?.length ?? file.size,
        'Cache-Control': 'private, no-cache',
        'Content-Security-Policy': "sandbox; default-src 'none'",
        ...(compressed && { 'Content-Encoding': 'gzip' }),
        ...(contentType === 'application/octet-stream' && { 'Content-Disposition': 'attachment' })
      });
      if (compressed) response.end(compressed);
      else await pipeline(createReadStream(filename), response);
      return;
    }
    if (request.method === 'GET' && action === 'export') {
      const state = store.snapshot(id, fileRevision(url));
      const prefix = state.entry.slice(0, state.entry.lastIndexOf('/') + 1);
      const zip = sourceZip(state.files, store.blobPath, async ({ path }, filename) => {
        if (!path.startsWith(prefix) || !/^assets(?:_[^/]+)?\/[^/]+\/.+\.xml$/i.test(path.slice(prefix.length))) return;
        const data = await readFile(filename);
        let original;
        try { original = decodeXml(data); } catch { return data; }
        const normalized = normalizeLegacyLoader3D(original);
        return normalized === original ? data : Buffer.from(normalized, 'utf8');
      });
      const name = state.name.replace(/[^\p{L}\p{N}_ -]+/gu, '_').trim() || 'FairyGUI';
      const filename = encodeURIComponent(name + '-r' + state.revision + '.zip').replace(/'/g, '%27');
      response.writeHead(200, {
        'Content-Type': 'application/zip',
        'Content-Disposition': "attachment; filename=\"FairyGUI-r" + state.revision + '.zip"; filename*=UTF-8\'\'' + filename,
        'Cache-Control': 'no-store'
      });
      await pipeline(zip.stream, response);
      return;
    }
    if (request.method === 'GET' && action === 'resource-package') {
      const path = projectPath(url.searchParams.get('path'));
      const state = store.snapshot(id, fileRevision(url));
      const index = new Map(state.files.map((file) => [file.path, file]));
      const read = (file) => readFile(store.blobPath(file.hash, file.size));
      const catalog = await inspect(state.files, read);
      const transfer = await prepareResourcePackage({
        path, catalog, files: state.files,
        readText: async (filePath) => decodeXml(await read(index.get(filePath))),
        readBytes: (filePath) => read(index.get(filePath)),
        put: store.put,
      });
      const name = transfer.name + '.fairypackage';
      if (url.searchParams.get('check') === '1') return json(response, { name, count: transfer.entries.length });
      const zip = sourceZip(transfer.entries, store.blobPath);
      response.writeHead(200, {
        'Content-Type': 'application/zip',
        'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(name).replace(/'/g, '%27'),
        'Content-Length': zip.bytes,
        'Cache-Control': 'no-store',
      });
      await pipeline(zip.stream, response);
      return;
    }
    if (action === 'publish' && nativePublisher) {
      if (request.method === 'POST') {
        const input = await jsonBody(request);
        const branch = input.branch ?? '';
        const invalidRevision = input.rev !== undefined && (!Number.isSafeInteger(input.rev) || input.rev <= 0);
        if (invalidRevision || typeof branch !== 'string' || branch && !/^[\p{L}\p{N}_][\p{L}\p{N}_ -]{0,79}$/u.test(branch) ||
            input.lua !== undefined && typeof input.lua !== 'boolean') {
          throw invalid('Yayın revizyonu veya FairyGUI dalı geçersiz.');
        }
        const state = store.snapshot(id, input.rev);
        const job = nativePublisher.start({
          workspaceId: id, revision: state.revision, entry: state.entry, files: state.files,
          blobPath: store.blobPath, branch, lua: input.lua === true,
        });
        return json(response, localizedJob(job, language), 202, language);
      }
      if (request.method === 'GET') {
        const jobId = url.searchParams.get('id');
        const job = uuidPattern.test(jobId ?? '') ? nativePublisher.status(jobId, id) : null;
        if (!job) throw new RequestError(404, 'publish_not_found', 'FairyGUI yayın işi bulunamadı.');
        const artifact = url.searchParams.get('artifact');
        if (!artifact) return json(response, localizedJob(job, language), 200, language);
        const file = nativePublisher.artifact(jobId, id, artifact);
        const info = file ? await lstat(file.filename).catch(() => null) : null;
        if (!info?.isFile() || info.size !== file.size ||
            pathKey(await realpath(file.filename)) !== pathKey(file.filename)) {
          throw new RequestError(404, 'artifact_not_found', 'Yayın dosyası bulunamadı.');
        }
        const name = encodeURIComponent(basename(file.filename)).replace(/'/g, '%27');
        response.writeHead(200, {
          'Content-Type': 'application/octet-stream',
          'Content-Disposition': "attachment; filename*=UTF-8''" + name,
          'Content-Length': file.size,
          'Cache-Control': 'no-store',
        });
        await pipeline(createReadStream(file.filename), response);
        return;
      }
    }
    if (request.method === 'POST' && (action === 'edits' || action === 'restore')) {
      const input = operations(await jsonBody(request), action);
      const result = store.commit(id, input, actor.name, sha256(JSON.stringify(input)), transformFile, validateDefinitionPair);
      if (result.applied) wakeCursors(cursors.get(id));
      return json(response, result);
    }
    throw new RequestError(404, 'not_found', 'İşlem bulunamadı.');
  }

  const server = createHttpServer({ requestTimeout: 120000 }, (request, response) => {
    const language = apiLanguage(request.headers['accept-language']);
    handle(request, response, language).catch(error => {
      if (response.destroyed) return;
      if (response.headersSent) {
        response.destroy();
      } else if (error instanceof RequestError) {
        if (error.status === 401 && error.body.error === 'youtrack_session_required') {
          response.setHeader('WWW-Authenticate', 'AtolyeSession realm="Atolye"');
        }
        json(response, localizedError(error.body, language), error.status, language);
      } else {
        console.error(error);
        json(response, localizedError({ error: 'internal_error', message: 'Atölye işlemi tamamlanamadı.' }, language), 500, language);
      }
    });
  });
  server.on('close', () => {
    clearInterval(pruneCursors);
    for (const id of imports.keys()) discard(id);
    store.close();
  });
  return server;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  let source = process.env.FAIRYBOARD_SOURCE;
  let editor = process.env.FAIRYBOARD_EDITOR;
  let trustedLuaRoot = process.env.FAIRYBOARD_LUA_PLUGIN;
  let port = Number(process.env.FAIRYBOARD_PORT ?? 4173);
  let lanRequested = false, lanAddress;
  for (let index = 0; index < args.length; index++) {
    const option = args[index];
    if (option === '--lan') {
      lanRequested = true;
      if (args[index + 1] && !args[index + 1].startsWith('--')) lanAddress = args[++index];
      continue;
    }
    const value = args[++index];
    if (!value || value.startsWith('--') || !['--source', '--editor', '--lua-plugin', '--port'].includes(option)) {
      throw new Error('Kullanım: node server.mjs [--lan [IPV4]] [--source PROJE_KLASÖRÜ] [--editor EDITOR_DOSYASI] [--lua-plugin LUA_EKLENTISI] [--port PORT]');
    }
    if (option === '--source') source = value;
    else if (option === '--editor') editor = value;
    else if (option === '--lua-plugin') trustedLuaRoot = value;
    else port = Number(value);
  }
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Port 0–65535 arasında olmalı.');
  const { FAIRYBOARD_YOUTRACK_ORIGIN: origin, FAIRYBOARD_YOUTRACK_SECRET: secret,
    FAIRYBOARD_YOUTRACK_PREVIOUS_SECRET: previousSecret,
    FAIRYBOARD_YOUTRACK_WORKSPACES: mapping } = process.env;
  const youTrack = origin !== undefined || secret !== undefined || previousSecret !== undefined || mapping !== undefined
    ? { origin, secret, previousSecret, workspaces: JSON.parse(mapping ?? '{}') } : undefined;
  const lan = lanRequested ? createLanAccess(lanAddress) : undefined;
  const server = createServer({
    source: source ? resolve(source) : undefined,
    editor: editor ? resolve(editor) : undefined,
    trustedLuaRoot: trustedLuaRoot ? resolve(trustedLuaRoot) : undefined,
    youTrack, lan,
  });
  const address = lan?.address ?? '127.0.0.1';
  server.listen(port, address, () => {
    console.log(`Atölye http://${address}:${server.address().port}/fairy.html`);
    if (lan) console.log(`Yerel ağ girişi: kullanıcı atolye, parola ${lan.password}`);
  });
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.close());
}

import { randomUUID } from 'node:crypto';
import { createReadStream, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { lstat, readdir, readFile, realpath, stat } from 'node:fs/promises';
import { createServer as createHttpServer } from 'node:http';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { inspectProject, parseXml, applyXmlOperations } from './lib/fairy-project.mjs';
import { openFairyStore, pathKey, RequestError, sha256 } from './lib/fairy-store.mjs';
import { sourceZip } from './lib/fairy-zip.mjs';
import { createNativePublisher } from './lib/fairy-native.mjs';
import { prepareResourcePackage, readResourcePackage } from './lib/fairy-transfer.mjs';
import { imageRegistry, imageSize, rasterMime, readImageResource, replacementSize, updateImageResource } from './lib/fairy-image.mjs';
import { toolbarCursorArea } from './widgets/studio/fairy-cursor-controls.mjs';
import { apiLanguage, localizedError, localizedWarnings, localizedJob, localizedHistory } from './lib/fairy-api-language.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const uuidPattern = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const hashPattern = /^[a-f0-9]{64}$/;
const maxFile = 64 * 1024 * 1024;
const maxProject = 1024 * 1024 * 1024;
const maxFiles = 10000;
const uploadLifetime = 30 * 60 * 1000;
const cursorLifetime = 5000;
const cursorColors = ['#7fbcff', '#f5a66b', '#57dbc3', '#cd9eff', '#ff91a8', '#b4d978', '#f4d272', '#8bbeef', '#ffaaed', '#86dc88', '#a4aaff', '#75dbe9'];
const cursorAreas = new Set(['canvas', 'topbar', 'library', 'hierarchy', 'inspector', 'tabs', 'tools', 'states', 'strip', 'rail', 'footer', 'workspace']);
const liveBodyLimit = 1024 * 1024;
const liveNodeLimit = 4500;
const liveStringLimit = 64 * 1024;
const livePanelLength = 60000;
const livePanelLimit = 512 * 1024;
const livePanelNames = ['library', 'hierarchy', 'inspector', 'states', 'tabs'];
const liveInteractionLifetime = 3000;
const liveInteractionLimit = 32;
const livePlayKinds = new Set(['play', 'play-press', 'play-release']);
const liveInteractionKinds = new Set(['activate', 'open', 'choose', 'select-node', ...livePlayKinds]);
const liveCoordinateLimit = 1e7;
const livePeerPattern = /^[a-f0-9]{24}$/;
const liveKeyPattern = /^[A-Za-z0-9_:-]{1,500}$/;
const liveXmlName = /^[:_\p{L}][:_\p{L}\p{M}\p{N}.\-\u00b7\u200c\u200d\u203f\u2040]{0,127}$/u;
const prototypeKeys = new Set(['__proto__', 'constructor', 'prototype']);
const liveMapOptions = ['pages', 'objectVisibility', 'interactions'];
const liveObservationFields = ['scroll', 'controllers', 'buttons', 'frames', 'gears'];
const liveOptions = ['device', 'orientation', 'safeArea', 'showSafeArea', 'branch', 'transition', 'sampleValues', 'playing',
  'hiddenIds', 'observation', ...liveMapOptions];
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const projectAssets = /^assets(?:_[^/]+)?\//;
const jsonSettings = /^settings\/[^/]+\.json$/i;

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

function checkLocal(request, api) {
  const address = request.socket.remoteAddress;
  const host = request.headers.host || '';
  const origin = request.headers.origin;
  if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(address) ||
      !/^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?$/i.test(host) ||
      (origin && origin !== 'http://' + host) || (api && request.headers['sec-fetch-site'] === 'cross-site')) {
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

async function jsonBody(request, optional = false, limit = 8 * 1024 * 1024) {
  const bytes = await body(request, limit);
  if (optional && bytes.length === 0) return {};
  if (!/^application\/json(?:;|$)/i.test(request.headers['content-type'] || '')) {
    throw new RequestError(415, 'content_type', 'İstek JSON biçiminde olmalı.');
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
  if (!presenceShape(panels, [...livePanelNames, 'popup', 'scroll', 'layout']) ||
      (panels.popup !== undefined && !liveControlText(panels.popup, 1))) return false;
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

function validLiveInteraction(interaction) {
  if (!presenceShape(interaction, ['path', 'revision', 'kind', 'key', 'value']) ||
      !liveInteractionKinds.has(interaction.kind) || !liveControlText(interaction.key, 1) ||
      !Number.isSafeInteger(interaction.revision) || interaction.revision < 1) return false;
  projectPath(interaction.path);
  if (interaction.kind === 'choose') return liveControlText(interaction.value, 0);
  return interaction.value === undefined || interaction.kind === 'play-release' && interaction.value === 'click';
}

function validLiveOptions(options) {
  if (!presenceShape(options, liveOptions) || liveMapOptions.some(key => options[key] !== undefined && !liveMap(options[key])) ||
      (options.playing !== undefined && typeof options.playing !== 'boolean') ||
      (options.hiddenIds !== undefined && (!Array.isArray(options.hiddenIds) || options.hiddenIds.some(id => typeof id !== 'string')))) return false;
  const observation = options.observation;
  if (observation !== undefined && (!presenceShape(observation, liveObservationFields) ||
      liveObservationFields.some(key => observation[key] !== undefined && !liveMap(observation[key])) ||
      observation.controllers?.some(([, pages]) => !liveMap(pages)))) return false;
  if (observation?.scroll?.some(([, point]) => !presencePoint(point, 0, Number.MAX_VALUE)) ||
      observation?.frames?.some(([, frames]) => !Array.isArray(frames) ||
        frames.some(frame => !presenceObject(frame) || typeof frame.name !== 'string')) ||
      observation?.gears?.some(([, gear]) => !presenceObject(gear) || !Array.isArray(gear.sample) ||
        !gear.sample.every(Number.isFinite) || typeof gear.displayLock !== 'boolean')) return false;

  let remaining = 12000;
  function inspect(value, depth) {
    if (--remaining < 0 || depth > 16) return false;
    if (value === null || typeof value === 'boolean') return true;
    if (typeof value === 'string') return value.length <= liveStringLimit;
    if (typeof value === 'number') return Number.isFinite(value);
    if (Array.isArray(value)) {
      return value.length <= liveNodeLimit && value.every(entry => inspect(entry, depth + 1));
    }
    return presenceObject(value) && Object.entries(value).every(([key, entry]) =>
      key.length <= 500 && !prototypeKeys.has(key) && inspect(entry, depth + 1));
  }
  return inspect(options, 0);
}

function validLiveScene(scene) {
  if (!presenceShape(scene, ['root', 'options', 'selection', 'editing', 'panels']) || scene.root?.tag !== 'component' ||
      scene.root.key !== '0' || typeof scene.editing !== 'boolean' || !liveKeys(scene.selection) || !validLiveOptions(scene.options) ||
      (scene.panels !== undefined && !validLivePanels(scene.panels))) return false;
  const keys = new Set();
  function inspect(node, depth) {
    if (depth > 64 || keys.size >= liveNodeLimit || !presenceShape(node, ['tag', 'key', 'attrs', 'children']) ||
        typeof node.tag !== 'string' || !liveXmlName.test(node.tag) || prototypeKeys.has(node.tag) || typeof node.key !== 'string' ||
        !liveKeyPattern.test(node.key) || prototypeKeys.has(node.key) || keys.has(node.key) ||
        !presenceObject(node.attrs) || !Array.isArray(node.children) || node.children.length > liveNodeLimit) return false;
    const attrs = Object.entries(node.attrs);
    if (attrs.length > 128 || attrs.some(([key, value]) => !liveXmlName.test(key) || prototypeKeys.has(key) ||
        typeof value !== 'string' || value.length > liveStringLimit)) return false;
    keys.add(node.key);
    return node.children.every(child => inspect(child, depth + 1));
  }
  return inspect(scene.root, 0);
}

function validLiveDraft(live) {
  if (!presenceShape(live, ['version', 'dirty', 'scene', 'gesture']) || !Number.isSafeInteger(live.version) ||
      live.version < 1 || typeof live.dirty !== 'boolean' || (live.scene !== undefined && !validLiveScene(live.scene))) return false;
  const { gesture } = live;
  if (gesture === null) return true;
  if (!presenceShape(gesture, ['keys', 'offset', 'resize']) || !liveKeys(gesture.keys) ||
      !presencePoint(gesture.offset, -liveCoordinateLimit, liveCoordinateLimit)) return false;
  return gesture.resize === undefined || presenceShape(gesture.resize, ['extent', 'origin']) &&
    presencePoint(gesture.resize.extent, 0, liveCoordinateLimit) && presencePoint(gesture.resize.origin, -liveCoordinateLimit, liveCoordinateLimit);
}

function json(response, data, code = 200, language) {
  const bytes = Buffer.from(JSON.stringify(data));
  response.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': bytes.length,
    'Cache-Control': 'no-store',
    ...(language && { 'Content-Language': language, Vary: 'Accept-Language' })
  });
  response.end(bytes);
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
  '.png': 'image/png'
};

const previewTypes = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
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
    const match = /^\/(?:widgets\/studio\/)?([a-zA-Z0-9_-]+\.(?:html|css|m?js|png|svg))$/.exec(path);
    if (!match) return false;
    filename = join(root, 'widgets', 'studio', match[1]);
  }
  let info;
  try { info = await stat(filename); } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
  if (!info.isFile()) return false;
  response.writeHead(200, {
    'Content-Type': staticTypes[extname(filename)],
    'Content-Length': info.size,
    'Cache-Control': 'no-cache'
  });
  if (request.method === 'HEAD') response.end();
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
    if (file.hash === null) {
      const op = file.operations[0];
      if (!componentRegistry(path) || file.operations.length !== 1 || op?.type !== 'create-xml' ||
          typeof op.text !== 'string' || op.text.length > 1024 * 1024) {
        throw invalid('Yeni dosya geçerli bir FairyGUI bileşen tanımı olmalı.');
      }
      return { path, hash: null, operations: [{ type: op.type, text: op.text }] };
    }
    if (jsonSettings.test(path)) {
      const op = file.operations[0];
      if (file.operations.length !== 1 || op?.type !== 'replace-json' || typeof op.text !== 'string' || op.text.length > 1024 * 1024) {
        throw invalid('Ayarlar için geçerli bir JSON değişikliği gerekli.');
      }
      return { path, hash: file.hash, operations: [{ type: op.type, text: op.text }] };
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
    const addition = files.find(file => file.hash === null);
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
  const transitions = drafts.filter(draft => Boolean(draft.head) !== (restore ? Boolean(draft.source) : true));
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
    if (jsonSettings.test(change.path)) {
      const text = change.operations[0].text;
      const value = JSON.parse(text.replace(/^\uFEFF/, ''));
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('JSON nesnesi bekleniyor.');
      return Buffer.from(text, 'utf8');
    }
    return Buffer.from(applyXmlOperations(decodeXml(original), change.operations), 'utf8');
  } catch (error) {
    throw new RequestError(422, 'edit_invalid', 'FairyGUI değişikliği uygulanamadı.', {
      path: change.path, detail: error.message
    });
  }
}

export function createServer({ source, editor, trustedLuaRoot, authorize = localAuthorization, store: injectedStore } = {}) {
  const data = join(root, '.fairyboard');
  const store = injectedStore ?? openFairyStore(data);
  const imports = new Map();
  const cursors = new Map();
  const pruneCursors = setInterval(() => {
    const cutoff = Date.now() - cursorLifetime;
    for (const [id, room] of cursors) {
      for (const [session, entry] of room) if (entry.seen < cutoff) room.delete(session);
      if (!room.size) cursors.delete(id);
    }
  }, cursorLifetime).unref();
  const nativePublisher = createNativePublisher({ editor, directory: join(data, 'native'), trustedLuaRoot });
  let sourcePending;

  async function imageState(id, path, revision) {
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
      const image = readImageResource(xml, registry.path, file.path, trunkText);
      const mime = rasterMime(file.path);
      const size = mime ? imageSize(await readFile(store.blobPath(file.hash, file.size)), mime) : null;
      return {
        xml, image, trunkText, registry, file,
        metadata: {
          revision: file.revision,
          file: { path: file.path, hash: file.hash, size: file.size, mime,
            width: size?.[0] ?? (Number(image.attrs.width) || null),
            height: size?.[1] ?? (Number(image.attrs.height) || null) },
          registry: { path: registry.path, hash: registry.hash },
          attrs: image.attrs, settings: image.settings, atlases: image.atlases,
        }
      };
    } catch (error) {
      if (error instanceof RequestError) throw error;
      throw new RequestError(422, 'image_resource_invalid', error.message);
    }
  }

  async function saveImageResource(request, id, path, actor) {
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
    const state = await imageState(id, path, input.baseRevision);
    const replacement = await body(request, maxFile);
    const { registry, file, image } = state;
    const { mime, width, height } = state.metadata.file;
    let dimensions = width > 0 && height > 0 ? [width, height] : null;
    let xml;
    let nextImage;
    try {
      if (replacement.length) dimensions = replacementSize(replacement, mime);
      xml = updateImageResource(state.xml, image, input.settings, dimensions, { replacing: replacement.length > 0 });
      nextImage = readImageResource(xml, registry.path, file.path, state.trunkText);
    } catch (error) {
      throw new RequestError(422, 'image_edit_invalid', error.message);
    }
    const files = [
      { path: registry.path, hash: input.registryHash },
      { path: file.path, hash: input.imageHash },
    ];
    const edit = { baseRevision: input.baseRevision, mutationId: input.mutationId, files,
      message: ('Görsel kaynağı düzenlendi · ' + image.attrs.name).slice(0, 300) };
    const signature = sha256(JSON.stringify([edit, input.settings, replacement.length ? sha256(replacement) : null]));
    const result = store.commit(id, edit, actor.name, signature, (original, change) => {
      if (change.path === registry.path) return Buffer.from(xml, 'utf8');
      return replacement.length ? replacement : original;
    });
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
    return store.create({ files, name: basename(projectRoot) || catalog.name, entry: catalog.entry, sourceKey, author: actor.name });
  }

  async function auth(request, workspaceId, write = false) {
    const actor = await authorize(request, { workspaceId, write });
    if (!actor || !['viewer', 'editor'].includes(actor.role) ||
        typeof actor.name !== 'string' || !actor.name.trim() || actor.name.length > 120 ||
        /[\x00-\x1f\x7f]/.test(actor.name) || (write && actor.role !== 'editor')) {
      throw new RequestError(403, 'forbidden', 'Bu çalışma alanı için gerekli izin yok.');
    }
    const avatar = typeof actor.avatarUrl === 'string' && actor.avatarUrl.length <= 2048 && URL.parse(actor.avatarUrl);
    const avatarUrl = avatar && ['https:', 'http:'].includes(avatar.protocol) && !avatar.username && !avatar.password ? avatar.href : null;
    const name = actor.name.trim();
    const identity = typeof actor.id === 'string' && actor.id.trim() && actor.id.length <= 256 ? 'id:' + actor.id.trim() : 'name:' + name;
    return { role: actor.role, name, avatarUrl, identity };
  }

  async function cursorPresence(request, response, id, url, actor, language) {
    const suppliedPath = url.searchParams.get('path');
    const path = suppliedPath === null ? undefined : projectPath(suppliedPath);
    if (path && (!projectAssets.test(path) || extname(path).toLowerCase() !== '.xml' || /^package(?:_branch)?\.xml$/i.test(basename(path)))) {
      throw invalid('İmleç konumu bir FairyGUI bileşenine bağlanır.');
    }
    const input = await jsonBody(request, false, actor.role === 'editor' ? liveBodyLimit : 4096);
    const { session, sequence, point, area = 'canvas', screen, target, live, watch, interaction, active = true } = input;
    if (typeof session !== 'string' || !uuidPattern.test(session) || !Number.isSafeInteger(sequence) || sequence < 1 ||
        typeof active !== 'boolean' || Object.keys(input).some(key => prototypeKeys.has(key)) || !cursorAreas.has(area) ||
        (screen !== undefined && !presencePoint(screen, 0, 1)) ||
        (point !== null && (area === 'canvas' ? !path || !presencePoint(point, -1000, 1000) : !presencePoint(point, 0, 1)))) {
      throw invalid('İmleç oturumu veya konumu geçersiz.');
    }
    if (target !== undefined) {
      const toolbar = toolbarCursorArea(target?.key);
      const known = toolbar ? path && toolbar === area : livePanelNames.includes(area) &&
        typeof target?.key === 'string' && !target.key.startsWith('control:') && /^[a-z\d:_-]{1,160}$/i.test(target.key);
      if (!known || point === null || !presenceShape(target, ['key', 'point']) || !presencePoint(target.point, 0, 1)) {
        throw invalid('İmleç oturumu veya konumu geçersiz.');
      }
    }
    if (watch !== undefined && (!presenceShape(watch, ['id', 'version']) || typeof watch.id !== 'string' ||
        !livePeerPattern.test(watch.id) || !Number.isSafeInteger(watch.version) || watch.version < 0)) {
      throw invalid(language === 'tr' ? 'Canlı izleme isteği geçersiz.' : 'The live watch request is invalid.');
    }
    if (interaction !== undefined && (!active || !watch || !validLiveInteraction(interaction))) {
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
    const head = store.workspace(id).revision;
    const revision = fileRevision(url) ?? head;
    if (revision > head) throw new RequestError(404, 'revision_not_found', 'Bu revizyon bulunamadı.', { revision: head });
    const component = path ? store.file(id, path, revision).path : undefined;
    let room = cursors.get(id);
    if (!room) cursors.set(id, room = new Map());
    const now = Date.now();
    for (const [key, entry] of room) if (now - entry.seen >= cursorLifetime) room.delete(key);

    const localSession = authorize === localAuthorization && request.headers['x-atolye-user'] === undefined;
    const peerId = sha256((localSession ? 'session:' + session : actor.identity) + '\n' + id).slice(0, 24);
    const key = peerId + ':' + session;
    const previous = room.get(key);
    const liveId = previous?.liveId ?? (localSession ? peerId : sha256(key).slice(0, 24));
    const fresh = !previous || sequence > previous.sequence;
    const playInteraction = livePlayKinds.has(interaction?.kind);
    let interactions;
    if (fresh) {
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
        point?.some((axis, index) => axis !== previous.point?.[index]) || target?.key !== previous.target?.key ||
        target?.point.some((axis, index) => axis !== previous.target?.point[index]);
      const sameScope = previous?.path === component && previous?.revision === revision;
      let publication = active && sameScope && actor.role === 'editor' && live !== null ? previous.live : undefined;
      let liveVersion = previous?.liveVersion ?? 0;
      if (active && publishing && live.version > liveVersion) {
        const scene = live.scene ?? publication?.scene;
        if (!scene) throw new RequestError(409, 'presence_scene_required', language === 'tr' ?
          'Canlı taslağın tam sahnesini yeniden gönderin.' : 'Send the full live draft scene again.');
        liveVersion = live.version;
        publication = { version: live.version, dirty: live.dirty, scene, gesture: live.gesture };
      }
      room.set(key, { peerId, name: actor.name, local: localSession ? session.slice(0, 4).toUpperCase() : null, color, path: component,
        revision, area, point, screen, target, sequence, active, watchId: watch?.id, seen: now, moved: moved ? now : previous.moved,
        liveId, liveVersion, live: publication });
      if (sameScope && publication && previous.interactions) {
        const playing = publication.scene.options.playing === true;
        const pending = previous.interactions.filter(({ action, expires }) => expires > now &&
          (playing || !livePlayKinds.has(action.kind)));
        if (pending.length) interactions = pending.map(({ action }) => action);
      }
    }
    const localLabel = language === 'tr' ? 'Yerel oturum ' : 'Local session ';
    const peers = new Map();
    const livePeers = [];
    const participants = [];
    const publishers = new Map();
    for (const entry of room.values()) if (entry.active && entry.live) publishers.set(entry.liveId, entry);
    let liveView, watchedCursor;
    for (const [sessionKey, entry] of room) {
      if (!entry.active) continue;
      const name = entry.local ? localLabel + entry.local : entry.name;
      const viewing = publishers.get(entry.watchId) ?? entry;
      if (viewing.path) participants.push({ id: entry.peerId, liveId: entry.liveId, name, color: entry.color,
        path: viewing.path, revision: viewing.revision, self: sessionKey === key });
      if (entry.live && sessionKey !== key) {
        const { version, dirty, scene, gesture } = entry.live;
        const descriptor = { id: entry.liveId, name, color: entry.color,
          path: entry.path, revision: entry.revision, version, dirty };
        livePeers.push(descriptor);
        if (watch?.id === entry.liveId) {
          watchedCursor = entry;
          if (version > watch.version) liveView = { ...descriptor, scene, gesture };
          if (fresh && interaction && interaction.path === entry.path && interaction.revision === entry.revision &&
              (!playInteraction || scene.options.playing === true)) {
            entry.interactions = (entry.interactions ?? []).filter(command => command.expires > now);
            if (entry.interactions.length < liveInteractionLimit) {
              const action = { ...interaction, role: actor.role };
              if (playInteraction && interaction.kind !== 'play') action.origin = liveId;
              entry.interactions.push({ action, expires: now + liveInteractionLifetime });
            }
          }
        }
      }
      if (!entry.point || entry.peerId === peerId || (entry.area === 'canvas' && (entry.path !== component || entry.revision !== revision)) ||
          peers.get(entry.peerId)?.moved > entry.moved) continue;
      peers.set(entry.peerId, entry);
    }
    if (watchedCursor?.point) peers.set(watchedCursor.peerId, watchedCursor);
    return json(response, { revision: head, peers: [...peers.values()].map((entry) => ({
      id: entry.peerId, liveId: entry.liveId, name: entry.local ? localLabel + entry.local : entry.name,
      color: entry.color, area: entry.area, point: entry.point, screen: entry.screen,
      target: entry === watchedCursor || entry.path === component && entry.revision === revision ? entry.target : undefined,
      followedOnly: entry === watchedCursor && (entry.peerId === peerId ||
        entry.area === 'canvas' && (entry.path !== component || entry.revision !== revision)),
    })), livePeers, participants, liveView, interactions, publishedVersion: room.get(key)?.live?.version ?? 0 });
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
        const result = store.create({ files, entry: catalog.entry, name, sourceKey: null, author: actor.name });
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
    checkLocal(request, api);
    if (url.pathname === '/fairy/' && ['GET', 'HEAD'].includes(request.method)) {
      response.writeHead(308, { Location: '/fairy.html' + url.search }).end();
      return;
    }
    if (!api && ['GET', 'HEAD'].includes(request.method) && await staticFile(url.pathname, request, response)) return;
    if (api && parts[1] === 'health' && parts.length === 2 && request.method === 'GET') return json(response, { ok: true });
    if (api && parts[1] === 'imports') {
      return uploadRoute(request, response, url, parts, await auth(request, undefined, true));
    }
    if (!api || parts[1] !== 'workspaces') throw new RequestError(404, 'not_found', 'İşlem bulunamadı.');

    if (parts.length === 2 && request.method === 'GET') {
      await auth(request);
      const workspaces = [];
      for (const workspace of store.list()) {
        const actor = await authorize(request, { workspaceId: workspace.id, write: false });
        if (actor && ['viewer', 'editor'].includes(actor.role)) workspaces.push(workspace);
      }
      const configured = source ? await realpath(source).catch(() => null) : null;
      const imported = configured ? store.bySource(sha256(Buffer.from(pathKey(configured)))) : null;
      const preset = source ? { name: basename(source), imported: !!imported } : undefined;
      const choices = workspaces.map((item) => imported?.id === item.id ? { ...item, name: preset.name } : item);
      return json(response, { workspaces: choices, preset, nativePublish: !!nativePublisher, nativeLua: !!nativePublisher?.luaAvailable });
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
      return json(response, store.create({ files, entry: transfer.entry, name: transfer.name, sourceKey: null, author: actor.name }), 201);
    }
    const [, , id, action] = parts;
    if (parts.length !== 4 || !uuidPattern.test(id ?? '')) throw new RequestError(404, 'not_found', 'İşlem bulunamadı.');
    if (request.method === 'POST' && action === 'presence') {
      return cursorPresence(request, response, id, url, await auth(request, id), language);
    }
    const actor = await auth(request, id, request.method !== 'GET');

    if (request.method === 'GET' && action === 'catalog') {
      const state = store.snapshot(id, fileRevision(url));
      const catalog = await inspect(state.files, file => readFile(store.blobPath(file.hash, file.size)));
      return json(response, {
        ...catalog, warnings: localizedWarnings(catalog.warnings, language),
        revision: state.revision, workspaceId: id, workspaceName: state.name, supportsCurrentBase: true
      }, 200, language);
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
      } else if (request.method === 'DELETE') {
        const noteId = url.searchParams.get('note');
        if (!uuidPattern.test(noteId ?? '')) throw invalid('Not kimliği geçersiz.');
        store.deleteNote(id, path, noteId);
      } else if (request.method !== 'GET') throw new RequestError(405, 'method_not_allowed', 'İşlem desteklenmiyor.');
      return json(response, { notes: store.notes(id, path) });
    }
    if (action === 'image-resource') {
      const path = projectPath(url.searchParams.get('path'));
      if (request.method === 'GET') return json(response, (await imageState(id, path, fileRevision(url))).metadata);
      if (request.method === 'POST') return json(response, await saveImageResource(request, id, path, actor));
    }
    if (request.method === 'GET' && (action === 'file' || action === 'component')) {
      const path = projectPath(url.searchParams.get('path'));
      const file = store.file(id, path, fileRevision(url));
      const filename = store.blobPath(file.hash, file.size);
      const etag = '"' + file.hash + '"';
      response.setHeader('ETag', etag);
      if (action === 'component') {
        if (!projectAssets.test(path) || extname(path).toLowerCase() !== '.xml') throw invalid('Bileşen yolu XML olmalı.');
        let parsed;
        try { parsed = parseXml(decodeXml(await readFile(filename))); } catch (error) {
          throw new RequestError(422, 'component_invalid', 'Bileşen XML dosyası okunamadı.', { detail: error.message });
        }
        return json(response, { path, hash: file.hash, root: parsed, revision: file.revision });
      }
      if (request.headers['if-none-match'] === etag) {
        response.writeHead(304).end();
        return;
      }
      const contentType = previewTypes[extname(path).toLowerCase()] || 'application/octet-stream';
      response.writeHead(200, {
        'Content-Type': contentType,
        'Content-Length': file.size,
        'Cache-Control': 'private, no-cache',
        'Content-Security-Policy': "sandbox; default-src 'none'",
        ...(contentType === 'application/octet-stream' && { 'Content-Disposition': 'attachment' })
      });
      await pipeline(createReadStream(filename), response);
      return;
    }
    if (request.method === 'GET' && action === 'export') {
      const state = store.snapshot(id, fileRevision(url));
      const zip = sourceZip(state.files, store.blobPath);
      const name = state.name.replace(/[^\p{L}\p{N}_ -]+/gu, '_').trim() || 'FairyGUI';
      const filename = encodeURIComponent(name + '-r' + state.revision + '.zip').replace(/'/g, '%27');
      response.writeHead(200, {
        'Content-Type': 'application/zip',
        'Content-Disposition': "attachment; filename=\"FairyGUI-r" + state.revision + '.zip"; filename*=UTF-8\'\'' + filename,
        'Content-Length': zip.bytes,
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
      return json(response, store.commit(id, input, actor.name, sha256(JSON.stringify(input)), transformFile, validateDefinitionPair));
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
  for (let index = 0; index < args.length; index += 2) {
    const [option, value] = args.slice(index, index + 2);
    if (!value || !['--source', '--editor', '--lua-plugin', '--port'].includes(option)) {
      throw new Error('Kullanım: node server.mjs [--source PROJE_KLASÖRÜ] [--editor EDITOR_DOSYASI] [--lua-plugin LUA_EKLENTISI] [--port PORT]');
    }
    if (option === '--source') source = value;
    else if (option === '--editor') editor = value;
    else if (option === '--lua-plugin') trustedLuaRoot = value;
    else port = Number(value);
  }
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Port 0–65535 arasında olmalı.');
  const server = createServer({
    source: source ? resolve(source) : undefined,
    editor: editor ? resolve(editor) : undefined,
    trustedLuaRoot: trustedLuaRoot ? resolve(trustedLuaRoot) : undefined,
  });
  server.listen(port, '127.0.0.1', () => {
    console.log('Atölye http://127.0.0.1:' + server.address().port);
  });
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.close());
}

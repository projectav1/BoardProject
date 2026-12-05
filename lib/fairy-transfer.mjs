import { randomUUID } from 'node:crypto';
import { posix } from 'node:path';
import { crc32, inflateRawSync } from 'node:zlib';
import { applyXmlOperations, highResolutionImageStem, indexHighResolutionImages, normalizeLegacyLoader3D, parseXml,
  referenceAttributes, skeletonRequirementIds, transitionResourceUrl } from './fairy-project.mjs';
import { pathKey, RequestError } from './fairy-store.mjs';
import { parseBitmapFont } from '../widgets/studio/fairy-bitmap-font.mjs';

export const MAX_RESOURCE_PACKAGE_BYTES = 64 * 1024 * 1024;
const maxDecoded = 128 * 1024 * 1024;
const maxRegistry = 4 * 1024 * 1024;
const maxEntries = 2048;
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const idPattern = /^[A-Za-z0-9_-]{1,80}$/;
const atlasIndex = value => /^(?:0|[1-9]\d{0,2})$/.test(value) && Number(value) <= 255;
const atlasBoolean = value => value === 'true' || value === 'false';
const atlasOptions = new Map([
  ['maxAtlasIndex', atlasIndex],
  ['maxAtlasSize', value => /^[1-9]\d{0,4}$/.test(value) && Number(value) <= 16384],
  ['sizeOption', value => /^(?:pot|npot|mof)$/.test(value)],
  ['square', atlasBoolean],
  ['rotation', atlasBoolean],
  ['multiPage', atlasBoolean],
  ['extractAlpha', atlasBoolean],
]);
const transferableAtlasOption = ([attribute, value]) => atlasOptions.get(attribute)?.(value) === true;
const assetExtensions = {
  component: /\.xml$/i,
  image: /\.(?:png|jpe?g|bmp|gif|webp|tga)$/i,
  font: /\.(?:ttf|otf|ttc|fnt)$/i,
  movieclip: /\.jta$/i,
  sound: /\.(?:wav|mp3|ogg|aac|m4a)$/i,
  spine: /\.(?:json|skel)$/i,
  dragonbones: /\.(?:json|dbbin)$/i,
  misc: /\.(?:atlas(?:\.txt)?|json)$/i,
};

function invalid(message, details) {
  return new RequestError(422, 'resource_package_invalid', message, details);
}

function tooLarge() {
  return new RequestError(413, 'resource_package_limit', 'Kaynak paketi boyut veya dosya sayısı sınırını aşıyor. Proje ZIP’i kullanılabilir.');
}

function checkPath(path) {
  if (typeof path !== 'string' || path.length > 400 || path.split('/').some(part =>
    !part || part.startsWith('.') || /[. ]$/.test(part) || /[<>:"\\|?*\x00-\x1f\x7f]/.test(part) ||
    /^(?:(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)|plugins$|node_modules$)/i.test(part))) {
    throw invalid('Kaynak paketindeki dosya yolu güvenli değil.');
  }
  return path;
}

function xml(text) {
  try {
    return parseXml(text);
  } catch (error) {
    throw invalid('Kaynak paketi XML dosyası okunamadı.', { detail: error.message });
  }
}

function assetPath(kind, attrs) {
  const { path = '', name } = attrs;
  const vectorImage = kind === 'image' && /\.svg$/i.test(name);
  if (!Object.hasOwn(assetExtensions, kind) || !name || /[/\\]/.test(name) || (!vectorImage && !assetExtensions[kind].test(name))) {
    throw invalid('Kaynak türü veya dosya uzantısı desteklenmiyor.', { kind, name });
  }
  const folder = path.replace(/^\/+|\/+$/g, '');
  const relative = checkPath(folder ? folder + '/' + name : name);
  if (pathKey(relative) === 'package.xml') throw invalid('Kaynak dosyası paket kaydının üzerine yazamaz.');
  return relative;
}

function checkPaths(entries) {
  const paths = new Map();
  for (const { path, directory = false } of entries) {
    checkPath(path);
    const parts = path.split('/');
    let prefix = '';
    for (let index = 0; index < parts.length; index++) {
      prefix = prefix ? prefix + '/' + parts[index] : parts[index];
      const key = pathKey(prefix);
      const folder = index < parts.length - 1 || directory;
      const prior = paths.get(key);
      if (prior && (prior.path !== prefix || !folder || !prior.folder)) {
        throw invalid('Kaynak paketi yinelenen veya çakışan bir yol içeriyor.', { path });
      }
      paths.set(key, { folder, path: prefix });
    }
  }
}

function manifest(text) {
  const registry = xml(text);
  const resources = registry.children.find(node => node.tag === 'resources');
  const publish = registry.children.find(node => node.tag === 'publish');
  if (registry.tag !== 'packageDescription' || !idPattern.test(registry.attrs.id ?? '') ||
      !resources || registry.children.length !== (publish ? 2 : 1)) {
    throw invalid('Kaynak paketi tek bir FairyGUI paket kaydı içermeli.');
  }
  if (publish && (Object.entries(publish.attrs).some(option => !transferableAtlasOption(option)) ||
      publish.children.some(({ tag, attrs, children }) => tag !== 'atlas' || children.length ||
        Object.keys(attrs).some(attribute => attribute !== 'name' && attribute !== 'index') ||
        !atlasIndex(attrs.index ?? '0') || attrs.name && !packageName(attrs.name)))) {
    throw invalid('Kaynak paketindeki atlas tanımı geçersiz.');
  }
  if (!resources.children.length || resources.children.length >= maxEntries) {
    throw invalid('Paket kaydındaki kaynak sayısı geçersiz.');
  }
  const ids = new Set();
  const members = resources.children.map(({ tag, attrs, children }) => {
    if (children.length || !idPattern.test(attrs.id ?? '') || ids.has(pathKey(attrs.id))) {
      throw invalid('Paket kaydında yinelenen veya geçersiz kaynak kimliği var.');
    }
    ids.add(pathKey(attrs.id));
    return { id: attrs.id, kind: tag, name: attrs.name, path: assetPath(tag, attrs), attrs };
  });
  checkPaths(members);
  return { id: registry.attrs.id, name: registry.attrs.name, members };
}

function componentReferences(text, path) {
  const component = xml(text);
  if (component.tag !== 'component') throw invalid('Bileşen dosyası component kökü içermeli.', { path });
  const nodes = [component];
  const references = [];
  for (let index = 0; index < nodes.length; index++) {
    const { tag, attrs, children } = nodes[index];
    if (attrs.src) references.push({ id: attrs.src, packageId: attrs.pkg });
    for (const [attribute, value] of Object.entries(attrs)) {
      const cueUrl = transitionResourceUrl(tag, attrs, attribute);
      if (cueUrl || referenceAttributes.has(attribute) || (tag === 'gearIcon' && ['values', 'default'].includes(attribute)) ||
          (tag === 'property' && attribute === 'value' && attrs.propertyId === '1')) {
        const parts = cueUrl ? [cueUrl] : ['scrollBarRes', 'ptrRes'].includes(attribute) ? value.split(',') :
          attribute === 'values' ? value.split('|') : [value];
        for (const url of parts) if (url.startsWith('ui://') && url.length > 5) references.push({ url });
      }
      for (const match of value.matchAll(/\[font=(?:"(ui:\/\/[^"\]]+)"|'(ui:\/\/[^'\]]+)'|(ui:\/\/[^\]\r\n]+))\]|\[img\](ui:\/\/[^\r\n]+?)\[\/img\]/gi)) {
        references.push({ url: match[1] ?? match[2] ?? match[3] ?? match[4] });
      }
      for (const [, fields] of value.matchAll(/<img(?=[\s/>])((?:"[^"]*"|'[^']*'|[^"'<>])*)>/gi)) {
        const source = [...fields.matchAll(/\s+([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)]
          .findLast(([, name]) => name.toLowerCase() === 'src');
        const url = source && (source[2] ?? source[3]);
        if (url?.startsWith('ui://') && url.length > 5) references.push({ url });
      }
    }
    for (const child of children) nodes.push(child);
  }
  return references;
}

function resourceLookup(resources, packageId, packageName) {
  const byId = new Map();
  const byUrl = new Map();
  for (const item of resources) {
    if (item.branch) continue;
    byId.set(item.packageId + '/' + item.id, item);
    const stem = item.name.replace(/\.[^.]+$/, '');
    for (const url of new Set([item.packageId + item.id, item.packageName + '/' + item.name, item.packageName + '/' + stem])) {
      byUrl.set(url, byUrl.has(url) ? null : item);
    }
  }
  return (reference, path) => {
    const address = reference.url?.slice(5);
    const sourcePackage = reference.packageId || packageId;
    const target = address ? byUrl.get(address) : byId.get(sourcePackage + '/' + reference.id);
    const display = reference.url ?? (sourcePackage + '/' + reference.id);
    if ((!address && sourcePackage !== packageId) ||
        (address?.includes('/') && !address.startsWith(packageName + '/')) || (target && target.packageId !== packageId)) {
      throw new RequestError(422, 'external_dependencies', 'Bileşen başka bir paketteki kaynağı kullanıyor. Tam proje ZIP’ini kullanın.', { path, dependency: display });
    }
    if (!target) {
      throw new RequestError(422, 'unresolved_dependency', 'Bileşenin kaynak bağımlılığı çözülemedi. Tam proje ZIP’ini kullanın.', { path, dependency: display });
    }
    return target;
  };
}

const isBitmapFont = ({ kind, path }) => kind === 'font' && /\.fnt$/i.test(path);

function bitmapDependencies(source, item, resolve, resourcesByPath) {
  const { path, attrs } = item;
  const font = parseBitmapFont(typeof source === 'string' ? source : new TextDecoder().decode(source));
  if (!font) throw invalid('Bit eşlem yazı tipi okunamadı.', { path });
  const images = new Set();
  const files = new Set();
  function addImage(image) {
    if (image.kind !== 'image') throw invalid('Bit eşlem yazı tipi bir görsel kaynağına bağlanmalı.', { path, dependency: image.path });
    images.add(image);
  }
  const imageById = (value) => resolve(value.startsWith('ui://') ? { url: value } : { id: value }, path);
  if (font.kind === 'images') {
    for (const { image } of font.glyphs.values()) if (image) addImage(imageById(image));
  } else if (attrs.texture) {
    addImage(imageById(attrs.texture));
  } else {
    const name = font.atlasFile;
    if (!name || !assetExtensions.image.test(name)) throw invalid('Bit eşlem yazı tipi atlası bulunamadı.', { path });
    const directory = path.slice(0, path.lastIndexOf('/') + 1);
    const relative = checkPath(directory + checkPath(name));
    const registered = resourcesByPath.get(relative);
    if (registered) addImage(registered);
    else files.add(relative);
  }
  return { images, files };
}

function skeletonDependencies(item, ids, resolve) {
  const descriptors = item.kind === 'spine' ? /\.atlas(?:\.txt)?$/i : /\.json$/i;
  const dependencies = ids.map(id => resolve({ id }, item.path));
  const atlases = dependencies.filter(({ kind, name }) => kind === 'misc' && descriptors.test(name));
  const textures = dependencies.filter(({ kind, name }) => kind === 'image' && assetExtensions.image.test(name));
  if (!atlases.length || !textures.length || atlases.length + textures.length !== dependencies.length) {
    throw invalid('İskelet kaynağı atlas tanımı ve görsellerine bağlanmalı.', { path: item.path });
  }
  for (const name of String(item.attrs.atlasNames ?? '').split(',').filter(Boolean)) checkPath(name);
  return { atlases, textures };
}

function validateSkeletonAtlas(item, atlas, textures, text, folder = '') {
  let pages;
  if (item.kind === 'spine') {
    // Atlas pages begin after an empty line. Region names within a page may contain slashes.
    const groups = text.replace(/\r\n?/g, '\n').trim().split(/\n[\t ]*\n/);
    pages = groups.map((group, i) => {
      const lines = group.trim().split('\n');
      // Spine 4.x permits header fields before its first page.
      return (i === 0 ? lines.find(line => !line.includes(':')) : lines[0])?.trim();
    });
  } else {
    try {
      pages = [JSON.parse(text.replace(/^\uFEFF/, '')).imagePath];
    } catch {
      throw invalid('DragonBones atlas tanımı okunamadı.', { path: atlas.path });
    }
  }
  const prefix = folder ? folder + '/' : '';
  const directory = atlas.path.slice(prefix.length, atlas.path.lastIndexOf('/') + 1);
  const paths = new Set(textures.map(({ path }) => pathKey(path)));
  for (const page of pages) {
    if (typeof page !== 'string' || !assetExtensions.image.test(page)) {
      throw invalid('İskelet atlası kayıtlı bir görsele bağlanmalı.', { path: atlas.path, texture: page });
    }
    for (const segment of page.split('/')) {
      if (segment !== '.' && segment !== '..') checkPath(segment);
    }
    const target = prefix + checkPath(posix.normalize(directory + page));
    if (!paths.has(pathKey(target))) {
      throw invalid('İskelet atlası kayıtlı bir görsele bağlanmalı.', { path: atlas.path, texture: page });
    }
  }
}

export async function prepareResourcePackage({ path, catalog, files, readText, readBytes = readText, put }) {
  const selected = catalog.resources.find(resource => resource.path === path && resource.kind === 'component');
  if (!selected) throw invalid('Dışa aktarmak için bir FairyGUI bileşeni seçin.');
  if (selected.branch) throw invalid('Dal kaynakları tam proje ZIP’iyle taşınabilir.');
  const pack = catalog.packages.find(item => !item.branch && item.id === selected.packageId && item.name === selected.packageName);
  if (!pack) throw invalid('Bileşenin paket kaydı bulunamadı.');

  const inventory = new Map(files.map(item => [item.path, item]));
  const resolve = resourceLookup(catalog.resources, pack.id, pack.name);
  const resourcesByPath = new Map(catalog.resources.filter(item => !item.branch && item.packageId === pack.id && item.packageName === pack.name)
    .map(item => [item.path, item]));
  const highResolutionImages = indexHighResolutionImages(resourcesByPath.values());
  const folder = pack.path.slice(0, -'/package.xml'.length);
  const chosen = new Map([[selected.id, selected]]);
  const queue = [selected];
  const entries = [];
  const companions = new Set();
  let total = 22;
  function append(entry, relative) {
    total += 76 + 2 * Buffer.byteLength(relative) + entry.size;
    if (total > MAX_RESOURCE_PACKAGE_BYTES || entries.length >= maxEntries - 1) throw tooLarge();
    entries.push({ ...entry, path: relative });
  }
  function choose(target) {
    if (chosen.has(target.id)) return;
    if (queue.length >= maxEntries - 1) throw tooLarge();
    chosen.set(target.id, target);
    queue.push(target);
  }
  for (const item of queue) {
    const entry = inventory.get(item.path);
    const relative = assetPath(item.kind, item.attrs);
    if (!entry || item.path !== folder + '/' + relative) {
      throw invalid('Paketin kayıtlı kaynak dosyası bulunamadı.', { path: item.path });
    }
    if (item.kind === 'misc' && entry.size > maxRegistry) throw tooLarge();
    if (item.kind === 'component') {
      if (entry.size > maxRegistry) throw tooLarge();
      const source = await readText(item.path);
      const normalized = normalizeLegacyLoader3D(source);
      if (normalized === source) append(entry, relative);
      else {
        const data = Buffer.from(normalized, 'utf8');
        append({ ...entry, data, size: data.length, crc: crc32(data) }, relative);
      }
      for (const reference of componentReferences(normalized, item.path)) choose(resolve(reference, item.path));
      continue;
    }
    append(entry, relative);
    if (item.kind === 'image') {
      for (const { resource } of highResolutionImages.get(highResolutionImageStem(item.path)) ?? []) {
        if (inventory.has(resource.path)) choose(resource);
      }
    }
    if (isBitmapFont(item)) {
      if (entry.size > maxRegistry) throw tooLarge();
      const dependencies = bitmapDependencies(await readBytes(item.path), item, resolve, resourcesByPath);
      for (const image of dependencies.images) choose(image);
      for (const file of dependencies.files) companions.add(file);
    } else {
      const ids = skeletonRequirementIds(item);
      if (!ids) continue;
      const { atlases, textures } = skeletonDependencies(item, ids, resolve);
      for (const atlas of atlases) {
        const atlasEntry = inventory.get(atlas.path);
        if (!atlasEntry) throw invalid('İskelet atlas dosyası bulunamadı.', { path: atlas.path });
        if (atlasEntry.size > maxRegistry) throw tooLarge();
        validateSkeletonAtlas(item, atlas, textures, await readText(atlas.path), folder);
        choose(atlas);
      }
      for (const texture of textures) choose(texture);
    }
  }
  for (const file of companions) {
    const entry = inventory.get(file);
    if (!entry) throw invalid('Bit eşlem yazı tipi görsel dosyası bulunamadı.', { path: file });
    append(entry, file.slice(folder.length + 1));
  }
  checkPaths(entries);

  const packageEntry = inventory.get(pack.path);
  if (!packageEntry) throw invalid('Paketin kaynak kaydı bulunamadı.');
  if (packageEntry.size > maxRegistry) throw tooLarge();
  const original = await readText(pack.path);
  const registry = xml(original);
  const resourceList = registry.children.find(child => child.tag === 'resources');
  if (registry.tag !== 'packageDescription' || registry.attrs.id !== pack.id || !resourceList) {
    throw invalid('Paketin kaynak kaydı geçersiz.');
  }
  const atlasResources = [...chosen.values()].filter(({ kind }) => kind === 'image' || kind === 'movieclip');
  const usedAtlases = new Set(atlasResources
    .map(({ attrs }) => !attrs.atlas || attrs.atlas === 'default' ? '0' : attrs.atlas).filter(atlasIndex));
  const publish = atlasResources.length ? registry.children.find(child => child.tag === 'publish') : undefined;
  const atlases = publish?.children.filter(({ tag, attrs }) => tag === 'atlas' && usedAtlases.has(attrs.index ?? '0')) ?? [];
  const options = Object.entries(publish?.attrs ?? {});
  const publishRecord = atlases.length || options.some(transferableAtlasOption) ? publish : undefined;
  const removals = [
    ...registry.children.filter(child => child !== resourceList && child !== publishRecord),
    ...resourceList.children.filter(child => child.tag === 'folder' || !chosen.has(child.attrs.id)),
    ...(publishRecord?.children.filter(child => !atlases.includes(child)) ?? [])
  ].map(child => ({ type: 'remove', key: child.key }));
  const sourceSettings = publishRecord ? options.filter(option => !transferableAtlasOption(option))
    .map(([attribute]) => ({ type: 'set', key: publishRecord.key, attribute, value: null })) : [];
  const subset = applyXmlOperations(original, [...removals, ...sourceSettings]);
  const declared = manifest(subset).members;
  if (declared.length !== chosen.size || declared.some(member => {
    const item = chosen.get(member.id);
    return !item || item.kind !== member.kind || item.path !== folder + '/' + member.path;
  })) {
    throw invalid('Seçilen dosyalar paket kaydıyla eşleşmiyor.');
  }
  const bytes = Buffer.from(subset, 'utf8');
  if (total + 76 + 2 * 'package.xml'.length + bytes.length > MAX_RESOURCE_PACKAGE_BYTES) throw tooLarge();
  return { name: pack.name, entries: [{ path: 'package.xml', ...await put(bytes) }, ...entries] };
}

function zipDirectory(bytes) {
  if (!Buffer.isBuffer(bytes)) {
    if (!(bytes instanceof Uint8Array)) throw invalid('Kaynak paketi baytları okunamadı.');
    bytes = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  if (bytes.length > MAX_RESOURCE_PACKAGE_BYTES) throw tooLarge();
  const broken = () => invalid('ZIP yapısı eksik veya desteklenmiyor.');
  let end = bytes.length - 22;
  const last = Math.max(0, end - 0xffff);
  while (end >= last && (bytes.readUInt32LE(end) !== 0x06054b50 || end + 22 + bytes.readUInt16LE(end + 20) !== bytes.length)) end--;
  if (end < last || bytes.readUInt16LE(end + 4) || bytes.readUInt16LE(end + 6)) throw broken();
  const count = bytes.readUInt16LE(end + 10);
  if (!count || count > maxEntries) throw tooLarge();
  const first = bytes.readUInt32LE(end + 16);
  if (bytes.readUInt16LE(end + 8) !== count || first + bytes.readUInt32LE(end + 12) !== end) throw broken();
  const records = [];
  const names = new Set();
  let expanded = 0;
  let cursor = first;
  for (let index = 0; index < count; index++) {
    if (cursor + 46 > end || bytes.readUInt32LE(cursor) !== 0x02014b50) throw broken();
    const flag = bytes.readUInt16LE(cursor + 8);
    const method = bytes.readUInt16LE(cursor + 10);
    const crc = bytes.readUInt32LE(cursor + 16);
    const compressed = bytes.readUInt32LE(cursor + 20);
    const size = bytes.readUInt32LE(cursor + 24);
    const nameLength = bytes.readUInt16LE(cursor + 28);
    const extraLength = bytes.readUInt16LE(cursor + 30);
    const tail = cursor + 46 + nameLength + extraLength + bytes.readUInt16LE(cursor + 32);
    const mode = bytes.readUInt32LE(cursor + 38) >>> 16 & 0xf000;
    const offset = bytes.readUInt32LE(cursor + 42);
    const allowed = 0x0808 | (method === 8 ? 6 : 0);
    if (!nameLength || tail > end || bytes.readUInt16LE(cursor + 34) || (method !== 0 && method !== 8) ||
        flag & ~allowed || (method === 0 && compressed !== size)) throw broken();
    const nameBytes = bytes.subarray(cursor + 46, cursor + 46 + nameLength);
    let name;
    try { name = utf8.decode(nameBytes); } catch { throw broken(); }
    const directory = name.endsWith('/');
    const path = checkPath(directory ? name.slice(0, -1) : name);
    if ((mode && mode !== (directory ? 0x4000 : 0x8000)) || (directory && size) || names.has(pathKey(path))) {
      throw invalid('ZIP içinde çakışan veya özel türde bir dosya var.', { path });
    }
    names.add(pathKey(path));
    expanded += size;
    if (size > MAX_RESOURCE_PACKAGE_BYTES || expanded > maxDecoded) throw tooLarge();
    if (offset + 30 > first || bytes.readUInt32LE(offset) !== 0x04034b50 ||
        bytes.readUInt16LE(offset + 6) !== flag || bytes.readUInt16LE(offset + 8) !== method ||
        bytes.readUInt16LE(offset + 26) !== nameLength) throw broken();
    const data = offset + 30 + nameLength + bytes.readUInt16LE(offset + 28);
    let finish = data + compressed;
    if (finish > first || !bytes.subarray(offset + 30, offset + 30 + nameLength).equals(nameBytes)) throw broken();
    const matches = (position, limit) => position + 12 <= limit &&
      bytes.readUInt32LE(position) === crc && bytes.readUInt32LE(position + 4) === compressed &&
      bytes.readUInt32LE(position + 8) === size;
    if (flag & 8) {
      if (finish + 16 <= first && bytes.readUInt32LE(finish) === 0x08074b50 && matches(finish + 4, first)) finish += 16;
      else if (matches(finish, first)) finish += 12;
      else throw broken();
    } else if (!matches(offset + 14, offset + 26)) throw broken();
    records.push({ path, directory, method, size, crc, offset, finish, compressed: bytes.subarray(data, data + compressed) });
    cursor = tail;
  }
  if (cursor !== end) throw broken();
  records.sort((left, right) => left.offset - right.offset);
  let localEnd = 0;
  for (const record of records) {
    if (record.offset !== localEnd) throw broken();
    localEnd = record.finish;
  }
  if (localEnd !== first) throw broken();
  checkPaths(records);
  return records;
}

function unzip(record) {
  let result;
  try {
    if (record.method === 0) result = record.compressed;
    else {
      const inflated = inflateRawSync(record.compressed, { maxOutputLength: Math.max(1, record.size), info: true });
      if (inflated.engine.bytesWritten !== record.compressed.length) throw new Error('Truncated DEFLATE stream');
      result = inflated.buffer;
    }
  } catch {
    throw invalid('ZIP içindeki dosya açılamadı.', { path: record.path });
  }
  if (result.length !== record.size || crc32(result) !== record.crc) {
    throw invalid('ZIP içindeki dosyanın CRC doğrulaması başarısız.', { path: record.path });
  }
  return result;
}

export function readZipMember(bytes, path, maxBytes) {
  const record = zipDirectory(bytes).find(member => !member.directory && member.path === path);
  return record && record.size <= maxBytes ? unzip(record) : undefined;
}

function decode(bytes, path) {
  try { return utf8.decode(bytes); } catch { throw invalid('Paket XML dosyası UTF-8 değil.', { path }); }
}

function packageName(name) {
  if (typeof name !== 'string' || name.length > 120 || name.includes('/')) return null;
  try { return checkPath(name); } catch { return null; }
}

export function readResourcePackage(bytes, name) {
  const records = zipDirectory(bytes);
  const archiveFiles = new Map(records.filter(record => !record.directory).map(record => [record.path, record]));
  const registry = archiveFiles.get('package.xml');
  if (!registry) throw invalid('ZIP kökünde package.xml bulunamadı.');
  if (registry.size > maxRegistry) throw tooLarge();
  const registryBytes = unzip(registry);
  const declared = manifest(decode(registryBytes, registry.path));
  const expected = new Set(['package.xml', ...declared.members.map(member => member.path)]);
  if ([...expected].some(path => !archiveFiles.has(path))) {
    throw invalid('ZIP içeriği package.xml kaynak kayıtlarıyla eşleşmiyor.');
  }
  const decoded = declared.members.map(member => {
    const record = archiveFiles.get(member.path);
    if ((['component', 'misc'].includes(member.kind) || isBitmapFont(member)) && record.size > maxRegistry) throw tooLarge();
    return { ...member, bytes: unzip(record) };
  });
  const references = new Map(decoded.filter(member => member.kind === 'component').map(member =>
    [member.path, componentReferences(decode(member.bytes, member.path), member.path)]));
  const names = new Set();
  for (const list of references.values()) {
    for (const ref of list) {
      const address = ref.url?.slice(5);
      if (address?.includes('/')) names.add(address.split('/')[0]);
    }
  }
  const filename = typeof name === 'string' ? name.replace(/\.fairypackage$/i, '').trim() : '';
  const label = packageName(declared.name) ?? packageName(names.size === 1 ? [...names][0] : filename) ??
    packageName(filename) ?? 'FairyPackage';
  const resources = decoded.map(member => ({ ...member, packageId: declared.id, packageName: label }));
  const resolve = resourceLookup(resources, declared.id, label);
  for (const [path, list] of references) for (const ref of list) resolve(ref, path);
  const resourcesByPath = new Map(resources.map(resource => [resource.path, resource]));
  const companions = new Set();
  for (const item of resources) {
    if (isBitmapFont(item)) {
      for (const path of bitmapDependencies(item.bytes, item, resolve, resourcesByPath).files) companions.add(path);
    }
    const ids = skeletonRequirementIds(item);
    if (!ids) continue;
    const { atlases, textures } = skeletonDependencies(item, ids, resolve);
    for (const atlas of atlases) validateSkeletonAtlas(item, atlas, textures, decode(atlas.bytes, atlas.path));
  }
  for (const path of companions) expected.add(path);
  if (archiveFiles.size !== expected.size || [...expected].some(path => !archiveFiles.has(path))) {
    throw invalid('ZIP içeriği package.xml kaynak kayıtları ve bağımlılıklarla eşleşmiyor.');
  }
  for (const record of records) if (record.directory) {
    if (![...expected].some(path => path.startsWith(record.path + '/'))) {
      throw invalid('ZIP içinde paket kaydına ait olmayan bir klasör var.', { path: record.path });
    }
    unzip(record);
  }
  const entry = label + '.fairy';
  const folder = 'assets/' + label + '/';
  const project = '<?xml version="1.0" encoding="utf-8"?>\n<projectDescription id="' +
    randomUUID().replaceAll('-', '') + '" type="Unity" version="5.0"/>\n';
  const files = [
    { path: entry, bytes: Buffer.from(project, 'utf8') },
    { path: folder + 'package.xml', bytes: registryBytes },
    ...decoded.map(member => ({ path: folder + member.path, bytes: member.bytes })),
    ...[...companions].map(path => ({ path: folder + path, bytes: unzip(archiveFiles.get(path)) }))
  ];
  if (files.some(file => file.path.length > 460)) throw invalid('İçe aktarılan kaynak yolu çok uzun.');
  return { entry, name: label, files };
}

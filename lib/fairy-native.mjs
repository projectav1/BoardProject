import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import * as fs from 'node:fs/promises';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { applyXmlOperations, inspectProject, parseXml } from './fairy-project.mjs';

const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const indexFile = /^assets(?:_[^/]+)?\/[^/]+\/package(?:_branch)?\.xml$/;
const assetFile = /^assets(?:_[^/]+)?\//;
const settingFile = /^settings\/[^/]+\.json$/;
const maxLog = 512 * 1024;
const luaPlugin = 'plugins/gencode-lua/';
const luaIdentifier = /^[A-Za-z_][A-Za-z0-9_]*$/;
const luaPluginFile = /^(?:package\.json|main\.lua|GenCode_Lua\.lua|icon\.png|(?:generators|templates)\/[A-Za-z_][A-Za-z0-9_]*\.lua|templates\/README\.md)$/;
const luaKeywords = new Set('and break do else elseif end false for function goto if in local nil not or repeat return then true until while'.split(' '));

function safeSegment(name) {
  return typeof name === 'string' && Boolean(name) &&
    !/[<>:"/\\|?*\x00-\x1f\x7f]|[. ]$/.test(name) &&
    !/^(?:con(?:in\$|out\$)?|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(name);
}

function safePath(path) {
  return typeof path === 'string' && path.split('/').every(safeSegment);
}

function nativePath(path) {
  return path.split(sep).join('/');
}

function samePath(left, right) {
  return process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right;
}

function projectFailure(code, message) {
  return Object.assign(new Error(message), { publicCode: code });
}

function unsafeLuaInput() {
  return projectFailure('lua_unsafe_inputs', 'Paket, bileşen ya da kod üretim ayarları güvenli Lua çıktısı için uygun değil.');
}

async function verifyLuaPlugin(io, job, entryPrefix, trusted) {
  if (!trusted) {
    throw projectFailure('lua_not_configured', 'Güvenilir yerel gencode-lua klasörü yapılandırılmadı.');
  }
  const mismatch = () => projectFailure('lua_plugin_mismatch', 'Revizyondaki gencode-lua dosyaları güvenilir yerel eklentiyle birebir eşleşmiyor.');
  try {
    const root = await io.lstat(trusted);
    if (!root.isDirectory() || root.isSymbolicLink() || !samePath(await io.realpath(trusted), trusted)) throw mismatch();
    const prefix = entryPrefix + luaPlugin;
    const frozen = new Map();
    for (const item of job.files) {
      if (!item.path.startsWith(prefix)) continue;
      const path = item.path.slice(prefix.length);
      if (!luaPluginFile.test(path) || frozen.has(path)) throw mismatch();
      frozen.set(path, item);
    }

    const verified = new Map();
    const entries = await io.readdir(trusted, { recursive: true, withFileTypes: true });
    for (const item of entries) {
      const filename = join(item.parentPath, item.name);
      const path = nativePath(relative(trusted, filename));
      const info = await io.lstat(filename);
      if (!safePath(path) || info.isSymbolicLink() || !samePath(await io.realpath(filename), filename)) throw mismatch();
      if (info.isDirectory() && (path === 'generators' || path === 'templates')) continue;
      const record = frozen.get(path);
      if (!record || !info.isFile() || !luaPluginFile.test(path) || info.size !== record.size) throw mismatch();
      const bytes = await io.readFile(filename);
      if (createHash('sha256').update(bytes).digest('hex') !== record.hash) throw mismatch();
      const immutableBytes = await io.readFile(await job.blobPath(record.hash, record.size));
      if (!bytes.equals(immutableBytes)) throw mismatch();
      verified.set(path, bytes);
    }
    if (verified.size !== frozen.size || !verified.has('main.lua') || !verified.has('GenCode_Lua.lua') ||
        !verified.has('generators/TemplateLoader.lua') || !verified.has('templates/ComponentTemplate.lua')) throw mismatch();
    const metadata = JSON.parse(utf8.decode(verified.get('package.json')).replace(/^\uFEFF/, ''));
    if (metadata?.name !== 'gencode' || metadata.main !== 'main.lua') throw mismatch();
    return verified;
  } catch {
    throw mismatch();
  }
}

async function validateLuaInputs(catalog, codeGeneration, branch, read) {
  const { classNamePrefix, memberNamePrefix, packageName } = codeGeneration;
  if ([classNamePrefix, memberNamePrefix].some(value => value != null && value !== '' &&
    (typeof value !== 'string' || !luaIdentifier.test(value)))) throw unsafeLuaInput();
  if (packageName != null && packageName !== '' && (typeof packageName !== 'string' ||
      !packageName.split('.').every(name => luaIdentifier.test(name) && !luaKeywords.has(name)))) throw unsafeLuaInput();
  const directories = new Map();
  for (const item of catalog.packages.filter(item => !item.branch || item.branch === branch)) {
    // The generator strips Package before selecting the destination beneath _UI.
    const folder = item.name.replace(/Package$/, '');
    const key = folder.toLowerCase();
    if (!luaIdentifier.test(item.name) || !safeSegment(folder) ||
        (directories.has(key) && directories.get(key) !== item.id)) throw unsafeLuaInput();
    directories.set(key, item.id);
  }
  for (const resource of catalog.resources.filter(item => item.kind === 'component' &&
      (!item.branch || item.branch === branch))) {
    const stem = resource.name.replace(/\.xml$/i, '');
    const className = (classNamePrefix ?? '') + stem;
    const folder = resource.attrs.path ?? '/';
    if (stem === resource.name || !luaIdentifier.test(stem) ||
        !luaIdentifier.test(className) || luaKeywords.has(className) || !safeSegment(className + '.lua') ||
        folder.includes('\\') || folder.split('/').filter(Boolean).some(segment => !safeSegment(segment))) {
      throw unsafeLuaInput();
    }
    const component = parseXml(await read(resource.path));
    const members = component.children.filter(node => node.tag === 'controller' || node.tag === 'transition')
      .concat(component.children.find(node => node.tag === 'displayList')?.children ?? []);
    if (members.some(node => /["\\\x00-\x1f\x7f]/.test(node.attrs.name ?? ''))) throw unsafeLuaInput();
  }
}

async function settingsFile(io, path) {
  try {
    const value = JSON.parse(utf8.decode(await io.readFile(path)).replace(/^\uFEFF/, ''));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
    return value;
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    throw projectFailure('invalid_settings', 'FairyGUI yayın ayarları okunamadı.');
  }
}

async function prefix(io, path, length, tail = false) {
  const file = await io.open(path, 'r');
  try {
    const buffer = Buffer.alloc(length);
    const { size } = await file.stat();
    const offset = tail ? Math.max(0, size - length) : 0;
    const { bytesRead } = await file.read(buffer, 0, buffer.length, offset);
    return buffer.subarray(0, bytesRead);
  } finally {
    await file.close();
  }
}

function runEditor(launch, editor, args, timeoutMs) {
  return new Promise((resolveExit, reject) => {
    const child = launch(editor, args, {
      cwd: dirname(editor), windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'pipe']
    });
    let output = '';
    const append = chunk => { output = (output + chunk.toString('utf8')).slice(-32768); };
    child.stdout?.on('data', append);
    child.stderr?.on('data', append);
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      try { child.kill('SIGKILL'); } catch {}
      resolveExit({ timedOut, exitCode: null, signal: null, output });
    }, timeoutMs);
    child.once('error', () => {
      clearTimeout(timer);
      reject(projectFailure('editor_unavailable', 'FairyGUI Editor işlemi başlatılamadı.'));
    });
    child.once('close', (exitCode, signal) => {
      clearTimeout(timer);
      resolveExit({ timedOut, exitCode, signal, output });
    });
  });
}

function readPackageId(header) {
  if (header.length < 12 || header.subarray(0, 4).toString('ascii') !== 'FGUI') return null;
  const length = header.readUInt16BE(9);
  return length && header.length >= 11 + length ? header.subarray(11, 11 + length).toString('utf8') : null;
}

const luaStringOrMember = /--\[(?<commentEquals>=*)\[[\s\S]*?\]\k<commentEquals>\]|--[^\r\n]*|\[(?<stringEquals>=*)\[[\s\S]*?\]\k<stringEquals>\]|(?<quote>['"])(?:\\[\s\S]|(?!\k<quote>)[^\\])*\k<quote>|(?<![\p{L}\p{M}\p{N}_])self\.(?<member>[\p{L}_][\p{L}\p{M}\p{N}_]*)/gu;

export function normalizeDesignerMembers(source) {
  let repairs = 0;
  const text = source.replace(luaStringOrMember, (token, ...match) => {
    const { member } = match.at(-1);
    if (!member || luaIdentifier.test(member) && !luaKeywords.has(member)) return token;
    // Lua allows UTF-8 table keys through string indexing.
    repairs++;
    return "self[" + JSON.stringify(member) + "]";
  });
  return { text, repairs };
}

async function outputs(io, directory, lua) {
  const entries = await io.readdir(directory, { recursive: true, withFileTypes: true });
  const artifacts = [];
  const packages = new Set();
  let atlases = 0;
  let luaCount = 0;
  let luaMemberRepairs = 0;
  let designerFound = false;
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    const relativePath = nativePath(relative(directory, path));
    if (!safePath(relativePath)) continue;
    const info = await io.lstat(path);
    if (!info.isFile() || !info.size || info.isSymbolicLink() || !samePath(await io.realpath(path), path)) continue;
    const extension = extname(entry.name).toLowerCase();
    let size = info.size;
    if (extension === '.bytes') {
      const id = readPackageId(await prefix(io, path, 512));
      if (id) packages.add(id);
    } else if (/_atlas/i.test(entry.name) && ['.png', '.jpg', '.jpeg'].includes(extension)) {
      const header = await prefix(io, path, 12);
      if (extension === '.png' ? header.subarray(0, 8).equals(pngSignature) :
        header.length >= 3 && header[0] === 255 && header[1] === 216 && header[2] === 255) atlases++;
    } else if (lua && extension === '.lua' && relativePath.startsWith('_UI/')) {
      let source;
      try { source = utf8.decode(await io.readFile(path)); } catch {}
      if (!source?.trim() || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(source)) {
        throw projectFailure('lua_invalid_output', 'Üretilen Lua dosyalarından biri okunamadı.');
      }
      luaCount++;
      if (/_Designer\.lua$/i.test(entry.name)) {
        const adjusted = normalizeDesignerMembers(source);
        if (adjusted.repairs) {
          const bytes = Buffer.from(adjusted.text, "utf8");
          await io.writeFile(path, bytes);
          size = bytes.length;
          luaMemberRepairs += adjusted.repairs;
        }
        if (!designerFound) {
          const declaration = /^([A-Za-z_][A-Za-z0-9_]*)[ \t]*=[ \t]*fgui\.extension_class\(["']ui:\/\//m.exec(adjusted.text);
          const result = /\breturn[ \t]+([A-Za-z_][A-Za-z0-9_]*)[ \t\r\n]*$/.exec(adjusted.text);
          designerFound = Boolean(declaration && declaration[1] === result?.[1]);
        }
      }
    }
    artifacts.push({ path: relativePath, size });
  }
  artifacts.sort((left, right) => left.path.localeCompare(right.path, 'en'));
  return { artifacts, packages, atlases, luaCount, designerFound, luaMemberRepairs };
}

async function stageProject(io, job, copy, output, trustedLuaRoot) {
  const records = [];
  const entryPrefix = job.entry.slice(0, job.entry.lastIndexOf('/') + 1);
  const plugin = job.lua ? await verifyLuaPlugin(io, job, entryPrefix, trustedLuaRoot) : null;
  const entry = job.entry.slice(entryPrefix.length);
  const paths = new Set();
  for (const file of job.files) {
    if (!safePath(file.path)) throw projectFailure('invalid_project', 'FairyGUI proje dosyası yolu geçersiz.');
    if (!file.path.startsWith(entryPrefix)) continue;
    const relativePath = file.path.slice(entryPrefix.length);
    if (relativePath !== entry && !assetFile.test(relativePath) && !settingFile.test(relativePath)) continue;
    const key = relativePath.normalize('NFC').toLowerCase();
    if (paths.has(key)) throw projectFailure('invalid_project', 'FairyGUI proje dosyası yolu yineleniyor.');
    paths.add(key);
    const target = join(copy, ...relativePath.split('/'));
    await io.mkdir(dirname(target), { recursive: true });
    await io.copyFile(await job.blobPath(file.hash, file.size), target, constants.COPYFILE_EXCL);
    records.push(relativePath);
  }
  const read = async path => utf8.decode(await io.readFile(join(copy, ...path.split('/'))));
  const catalog = await inspectProject(records, read);
  if (catalog.entry !== entry || catalog.engine.toLowerCase() !== 'unity' || !catalog.packages.length ||
      catalog.warnings.some(warning => ['invalid-package', 'invalid-component', 'invalid-resource-path',
        'duplicate-resource-id', 'missing-resource'].includes(warning.code))) {
    throw projectFailure('invalid_project', 'Yayın kopyası geçerli bir Unity FairyGUI projesi olarak doğrulanamadı.');
  }
  if (job.branch && !catalog.branches.includes(job.branch)) {
    throw projectFailure('unknown_branch', 'Yayınlanacak FairyGUI dalı bulunamadı.');
  }
  const languageConfig = await settingsFile(io, join(copy, 'settings', 'i18n.json'));
  if (Array.isArray(languageConfig.langFiles) && languageConfig.langFiles.some(path => !safePath(path) || !records.includes(path))) {
    throw projectFailure('external_language_file', 'Yayın için kullanılan dil dosyaları proje kopyasında bulunmalı.');
  }
  const publishPath = join(copy, 'settings', 'Publish.json');
  await io.mkdir(dirname(publishPath), { recursive: true });
  const publish = await settingsFile(io, publishPath);
  const outputPath = nativePath(output) + '/';
  const remapped = { path: outputPath, branchPath: outputPath, codePath: outputPath + (job.lua ? '_UI/' : 'code/') };
  if (job.lua) await validateLuaInputs(catalog, publish.codeGeneration ?? {}, job.branch, read);
  await io.writeFile(publishPath, JSON.stringify({
    ...publish, path: remapped.path, branchPath: remapped.branchPath,
    fileExtension: 'bytes', binaryFormat: true,
    codeGeneration: { ...publish.codeGeneration, allowGenCode: job.lua, codePath: remapped.codePath }
  }, null, 2));
  for (const path of records.filter(path => indexFile.test(path))) {
    const source = await read(path);
    const registry = parseXml(source);
    if (job.lua && registry.attrs.name && registry.attrs.name !== basename(dirname(path))) throw unsafeLuaInput();
    const settings = registry.children.find(node => node.tag === 'publish');
    if (!settings) continue;
    if ((settings.attrs.name && !safeSegment(settings.attrs.name)) ||
        settings.children.some(node => node.tag === 'atlas' && node.attrs.name && !safeSegment(node.attrs.name))) {
      throw projectFailure('invalid_publish_name', 'Paket yayın adı proje klasörünün dışında bir yol içeriyor.');
    }
    const operations = Object.entries(remapped).filter(([attribute]) => Object.hasOwn(settings.attrs, attribute))
      .map(([attribute, value]) => ({ type: 'set', key: settings.key, attribute, value }));
    if (!job.lua && settings.attrs.genCode === 'true') {
      operations.push({ type: 'set', key: settings.key, attribute: 'genCode', value: 'false' });
    }
    if (operations.length) await io.writeFile(join(copy, ...path.split('/')), applyXmlOperations(source, operations));
  }
  if (plugin) {
    // The generator may load its own previous manifest, so this output folder starts empty.
    await io.mkdir(join(output, '_UI'));
    for (const [path, bytes] of plugin) {
      const target = join(copy, ...luaPlugin.split('/').filter(Boolean), ...path.split('/'));
      await io.mkdir(dirname(target), { recursive: true });
      await io.writeFile(target, bytes, { flag: 'wx' });
    }
  }
  return { descriptor: join(copy, entry), packageIds: new Set(catalog.packages.filter(pkg => !pkg.branch).map(pkg => pkg.id)),
    needsAtlas: catalog.resources.some(resource => (!resource.branch || resource.branch === job.branch) &&
      (resource.kind === 'image' || resource.kind === 'movieclip')) };
}

export function createNativePublisher({ editor, directory, trustedLuaRoot, timeoutMs = 180000 } = {}, { io = fs, launch = spawn } = {}) {
  if (!editor) return null;
  if (typeof editor !== 'string' || !isAbsolute(editor) || typeof directory !== 'string' ||
      !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2147483647) {
    throw new Error('Yerel FairyGUI yayınlama yapılandırması geçersiz.');
  }
  if (trustedLuaRoot && (typeof trustedLuaRoot !== 'string' || !isAbsolute(trustedLuaRoot) ||
      basename(resolve(trustedLuaRoot)).toLowerCase() !== 'gencode-lua')) {
    throw new Error('Güvenilir Lua üreticisi için yerel gencode-lua klasörü verilmelidir.');
  }
  const trusted = trustedLuaRoot ? resolve(trustedLuaRoot) : null;
  const root = resolve(directory);
  const jobs = new Map();
  const queue = [];
  let busy = false;
  const snapshot = job => ({ ...job.view, artifacts: job.view.artifacts.map(file => ({ ...file })) });

  async function run(job) {
    const view = job.view;
    view.state = 'running';
    view.message = 'FairyGUI Editor yayın kopyası işleniyor.';
    view.startedAt = new Date().toISOString();
    try {
      const info = await io.lstat(editor).catch(() => null);
      if (!info?.isFile()) throw projectFailure('editor_unavailable', 'Yapılandırılan FairyGUI Editor dosyası bulunamadı.');
      if (!samePath(await io.realpath(dirname(root)), dirname(root))) {
        throw projectFailure('invalid_directory', 'Yerel yayın klasörü doğrudan Atölye veri dizininde olmalı.');
      }
      await io.mkdir(root, { recursive: true });
      if (!samePath(await io.realpath(root), root)) throw projectFailure('invalid_directory', 'Yerel yayın klasörü geçersiz.');
      const directory = join(root, view.id);
      await io.mkdir(directory);
      const copy = join(directory, 'source');
      const output = join(directory, 'publish');
      const log = join(directory, 'editor.log');
      await io.mkdir(copy);
      await io.mkdir(output);
      const plan = await stageProject(io, job, copy, output, trusted);
      view.luaPluginVerified = job.lua;
      const args = ['-batchmode', '-p', plan.descriptor, '-o', output, '-logFile', log];
      if (job.branch) args.push('-t', job.branch);
      const result = await runEditor(launch, editor, args, timeoutMs);
      view.exitCode = result.exitCode;
      if (result.timedOut) {
        view.state = 'timeout';
        view.code = 'timed_out';
        view.message = 'FairyGUI Editor yayınlama süresini aştı.';
        return;
      }
      const logTail = await prefix(io, log, maxLog, true).catch(() => Buffer.alloc(0));
      const report = logTail.toString('utf8') + '\n' + result.output;
      if (/only (?:available|avaliable) in professional FairyGUI[- ]Editor|CheckProLicense|需要.*专业版/i.test(report)) {
        throw projectFailure('license_required', 'Komut satırıyla yayınlama için FairyGUI Editor Professional lisansı gerekiyor.');
      }
      if (result.exitCode !== 0 || result.signal ||
          /\b(?:publish(?:ing)?\s+(?:failed|error)|(?:failed|unable)\s+to\s+publish|[A-Za-z]\w*Exception:)|发布失败|打包失败/i.test(report)) {
        throw projectFailure('editor_publish_failed', 'FairyGUI Editor yayın sırasında hata bildirdi.');
      }
      const { artifacts, packages, atlases, luaCount, designerFound, luaMemberRepairs } = await outputs(io, output, job.lua);
      if (!packages.size || [...plan.packageIds].some(id => !packages.has(id)) || (plan.needsAtlas && !atlases)) {
        throw projectFailure('missing_output', 'FairyGUI Editor beklenen paket ve atlas çıktısını üretmedi.');
      }
      if (job.lua && (!luaCount || !designerFound)) {
        throw projectFailure('lua_missing_output', 'FairyGUI Editor doğrulanabilir bir Lua Designer dosyası üretmedi.');
      }
      view.state = 'success';
      view.message = job.lua ? 'FairyGUI paketleri ve Lua yayın dosyaları doğrulandı.' :
        'FairyGUI paketleri ve yayın dosyaları doğrulandı.';
      view.artifacts = artifacts;
      view.packageCount = packages.size;
      view.atlasCount = atlases;
      view.luaCount = luaCount;
      view.luaMemberRepairs = luaMemberRepairs;
    } catch (error) {
      view.state = 'failed';
      view.code = error.publicCode ?? 'native_publish_failed';
      view.message = error.publicCode ? error.message : 'Yerel FairyGUI yayın kopyası hazırlanamadı veya yayın çalıştırılamadı.';
    } finally {
      view.finishedAt = new Date().toISOString();
      delete job.files;
      delete job.blobPath;
    }
  }

  function drain() {
    if (busy || !queue.length) return;
    busy = true;
    void run(queue.shift()).finally(() => { busy = false; drain(); });
  }

  return {
    luaAvailable: Boolean(trusted),
    start({ workspaceId, revision, entry, files, blobPath, branch = '', lua = false }) {
      if (typeof workspaceId !== 'string' || !workspaceId || !Number.isSafeInteger(revision) || revision < 1 || !safePath(entry) ||
          !/\.fairy$/i.test(entry) || !Array.isArray(files) || typeof blobPath !== 'function' ||
          typeof branch !== 'string' || typeof lua !== 'boolean' ||
          (branch && (!safeSegment(branch) || branch.startsWith('-')))) {
        throw new Error('Yerel FairyGUI yayınlama isteği geçersiz.');
      }
      for (const { view } of jobs.values()) {
        if (view.workspaceId === workspaceId && view.revision === revision && view.branch === branch && view.lua === lua &&
            ['queued', 'running'].includes(view.state)) {
          return { ...view, artifacts: [] };
        }
      }
      const id = randomUUID();
      const view = { id, workspaceId, revision, branch, lua, state: 'queued', message: 'FairyGUI yayını sırada.',
        code: null, artifacts: [], packageCount: 0, atlasCount: 0, luaCount: 0, luaMemberRepairs: 0, exitCode: null, luaPluginVerified: false,
        startedAt: null, finishedAt: null,
        pluginsOmitted: files.some(file => /(?:^|\/)plugins\//i.test(file.path) &&
          !(lua && file.path.startsWith(entry.slice(0, entry.lastIndexOf('/') + 1) + luaPlugin))) };
      const job = { view, entry, files: files.map(file => ({ path: file.path, hash: file.hash, size: file.size })), blobPath, branch, lua };
      jobs.set(id, job);
      queue.push(job);
      queueMicrotask(drain);
      return snapshot(job);
    },
    status(id, workspaceId) {
      const job = jobs.get(id);
      return job && job.view.workspaceId === workspaceId ? snapshot(job) : null;
    },
    artifact(id, workspaceId, path) {
      const job = jobs.get(id);
      if (job?.view.workspaceId !== workspaceId || job?.view.state !== 'success') return null;
      const file = job.view.artifacts.find(item => item.path === path);
      return file ? { filename: join(root, id, 'publish', ...file.path.split('/')), size: file.size } : null;
    }
  };
}

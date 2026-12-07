import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { matchesYouTrackSubject, youTrackSessionError } from '../widgets/studio/fairy-youtrack-session.mjs';
import { parseXml } from '../lib/fairy-project.mjs';
import { readController } from '../widgets/studio/fairy-controller-data.mjs';
import { createMatrixScenes } from '../widgets/studio/fairy-matrix-scenarios.mjs';
import { createPreviewThumbnail, previewDeviceKey } from '../widgets/studio/fairy-preview.mjs';
import { createMatrixArtworkImageIndex, matrixArtworkSignature } from '../widgets/studio/fairy-matrix.mjs';

const readStudio = name => readFile(new URL(`../widgets/studio/${name}.mjs`, import.meta.url), 'utf8');
const workspace = '11111111-1111-4111-8111-111111111111';

test('board coalesces component failures and resumes only after the same account is verified', async () => {
  const source = await readStudio('fairy-board');
  const controls = new Map();
  const requests = [];
  const renders = [];
  const headers = new Headers({ 'X-Atolye-Subject': 'original' });
  const board = {};
  const context = {
    AbortSignal, URLSearchParams, headers, board, project: { id: workspace }, catalog: {}, params: new URLSearchParams(),
    readyMatrixThumbnails: { thumbnails: new Map([['old', {}]]) },
    document: { hidden: false }, initialLoad: Promise.resolve(), components: new Map([['old', Promise.resolve({})]]),
    matchesYouTrackSubject, youTrackSessionError, t: (_tr, en) => en,
    renderGroups: preserveView => renders.push(preserveView),
    resetCardQueue() {},
    loadBoard: () => assert.fail('an open board must not be initialized again'),
    $(id) {
      if (!controls.has(id)) controls.set(id, {});
      return controls.get(id);
    },
    fetch(url, options) {
      const response = Promise.withResolvers();
      requests.push({ url, subject: options.headers.get('X-Atolye-Subject'), ...response });
      return response.promise;
    },
  };
  runInNewContext(`let sessionProblem, sessionCheck, sessionCheckQueued = false, sessionGeneration = 0, youTrackSession;
    ${source.slice(source.indexOf('async function requestJson'), source.indexOf('function apiPath'))}`, context);
  const reply = (index, status, body) => requests[index].resolve({ status, ok: status === 200, json: async () => body });
  const expired = { error: 'youtrack_session_required' };
  const wrongAccount = { error: 'youtrack_account_changed' };

  const failed = Promise.allSettled([context.json('/component/one'), context.json('/component/two')]);
  const late = assert.rejects(context.json('/component/late'), { status: 401 });
  reply(0, 401, expired);
  reply(1, 401, expired);
  assert.deepEqual((await failed).map(result => result.reason.status), [401, 401]);
  assert.equal(requests.length, 4);
  assert.equal(requests[3].url, `/api/workspaces?workspace=${workspace}`);
  assert.equal(requests[3].subject, 'original');
  assert.equal(board.inert, true);
  assert.equal(context.readyMatrixThumbnails, undefined, 'an expired session releases reusable pixels');
  reply(3, 403, wrongAccount);
  await new Promise(setImmediate);
  assert.equal(headers.get('X-Atolye-Subject'), 'original');
  assert.deepEqual(renders, []);
  assert.equal(controls.get('board-editor').inert, true);

  const resumed = context.resumeBoardSession();
  assert.equal(context.resumeBoardSession(), resumed);
  reply(4, 200, { workspaces: [{ id: workspace }], youTrack: { subject: 'renewed', previousSubject: 'original' } });
  await resumed;
  assert.equal(headers.get('X-Atolye-Subject'), 'renewed');
  assert.equal(board.inert, false);
  assert.equal(context.components.size, 0);
  assert.deepEqual(renders, [true]);
  reply(2, 401, expired);
  await late;
  assert.equal(requests.length, 5, 'a late reply from before the verified recovery must not pause or retry the board');
  assert.equal(board.inert, false);
});

test('board queue releases obsolete cards while their fetches are pending and rejects their late paint', async () => {
  const source = await readStudio('fairy-board');
  const obsolete = [Promise.withResolvers(), Promise.withResolvers()];
  const cancelled = [], painted = [], captions = [];
  const scheduled = new Set(), targets = new WeakMap(), rendering = new Map();
  const context = {
    AbortController, scheduled, targets, rendering, visibleMounts: new Set(), matrixAssetsFrom: undefined, sessionProblem: undefined, catalog: {}, colorSpace: undefined, matrix: null, revision: 1,
    observer: { disconnect() {}, unobserve() {} },
    cancelPreviewRender: mount => cancelled.push(mount.name),
    loadComponent: path => path.startsWith('old') ? obsolete[Number(path.at(-1))].promise : Promise.resolve({ path }),
    renderPreview: async ({ mount }) => { painted.push(mount.name); return { committed: true, sourceSize: [100, 50] }; },
    apiPath: () => '', dimensions: { format: String }, t: (_tr, en) => en,
    el: () => assert.fail('obsolete work must not report an error'),
  };
  runInNewContext(source.slice(source.indexOf('function copyCardThumbnail('), source.indexOf('function groups(')), context);
  const enqueue = name => {
    const small = {};
    const mount = { name, isConnected: true, parentElement: { querySelector: () => small }, firstElementChild: {} };
    captions.push(small);
    targets.set(mount, { resource: { path: name }, variant: '', finished: () => {} });
    scheduled.add(mount);
    return mount;
  };
  enqueue('old0'); enqueue('old1');
  context.drain();
  assert.equal(rendering.size, 2);
  const oldJobs = [...rendering.values()];
  context.resetCardQueue();
  assert.deepEqual(cancelled, ['old0', 'old1']);
  assert.ok(oldJobs.every((job) => job.signal.aborted));
  assert.equal(rendering.size, 0);
  context.observer = { disconnect() {}, unobserve() {} };
  enqueue('current0'); enqueue('current1');
  context.drain();
  await new Promise(setImmediate);
  assert.deepEqual(painted, ['current0', 'current1'], 'current cards must paint before obsolete fetches finish');
  obsolete.forEach((pending) => pending.resolve({}));
  await new Promise(setImmediate);
  assert.deepEqual(painted, ['current0', 'current1'], 'connected obsolete mounts still cannot enter the renderer');
  assert.deepEqual(captions.map(({ textContent }) => textContent), [undefined, undefined, '100 × 50', '100 × 50']);
});

test('board queue ignores old render results and errors after a new comparison starts', async () => {
  const source = await readStudio('fairy-board');
  const old = [Promise.withResolvers(), Promise.withResolvers()];
  const scheduled = new Set(), targets = new WeakMap(), rendering = new Map(), finished = [], cancelled = [];
  const context = {
    AbortController, scheduled, targets, rendering, visibleMounts: new Set(), matrixAssetsFrom: undefined, sessionProblem: undefined, catalog: {}, colorSpace: undefined, matrix: null, revision: 1,
    observer: { disconnect() {}, unobserve() {} }, loadComponent: async () => ({}),
    cancelPreviewRender: mount => cancelled.push(mount.name),
    renderPreview: ({ mount }) => mount.name.startsWith('old') ? old[Number(mount.name.at(-1))].promise : Promise.resolve({ committed: true, sourceSize: [20, 10] }),
    apiPath: () => '', dimensions: { format: String }, t: (_tr, en) => en,
    el: () => assert.fail('obsolete work must not report an error'),
  };
  runInNewContext(source.slice(source.indexOf('function copyCardThumbnail('), source.indexOf('function groups(')), context);
  const enqueue = name => {
    const mount = { name, isConnected: true, parentElement: { querySelector: () => ({}) }, firstElementChild: {},
      replaceChildren() { assert.fail('obsolete render cannot replace artwork'); } };
    targets.set(mount, { resource: { path: name }, variant: '', finished: () => finished.push(name) });
    scheduled.add(mount);
  };
  enqueue('old0'); enqueue('old1');
  context.drain();
  await new Promise(setImmediate);
  context.resetCardQueue();
  context.observer = { disconnect() {}, unobserve() {} };
  enqueue('current0');
  context.drain();
  await new Promise(setImmediate);
  assert.deepEqual(finished, ['current0']);
  old[0].resolve({ committed: true, sourceSize: [100, 100] });
  old[1].reject(new Error('Old renderer failure'));
  await new Promise(setImmediate);
  assert.deepEqual(cancelled, ['old0', 'old1']);
  assert.deepEqual(finished, ['current0']);
  assert.equal(rendering.size, 0);
});

test('matrix cards share decoded assets only within the current comparison queue', async () => {
  const source = await readStudio('fairy-board');
  const scheduled = new Set(), targets = new WeakMap(), rendering = new Map(), shared = [];
  const context = {
    AbortController, scheduled, targets, rendering, visibleMounts: new Set(), matrixAssetsFrom: undefined, sessionProblem: undefined, catalog: {}, colorSpace: undefined, matrix: {}, revision: 1,
    observer: { disconnect() {}, unobserve() {} }, loadComponent: async () => ({}), cancelPreviewRender() {},
    renderPreview: async ({ mount, assetsFrom }) => { shared.push([mount.name, assetsFrom?.name]); return { committed: true, size: [20, 10] }; },
    apiPath: () => '', dimensions: { format: String }, t: (_tr, en) => en,
    el: () => assert.fail('valid preview must not report an error'),
  };
  runInNewContext(source.slice(source.indexOf('function copyCardThumbnail('), source.indexOf('function groups(')), context);
  const enqueue = name => {
    const mount = { name, isConnected: true, parentElement: { querySelector: () => ({}) }, firstElementChild: {} };
    targets.set(mount, { resource: { path: 'Owner.xml' }, variant: '', finished() {} });
    scheduled.add(mount);
    return mount;
  };
  const first = enqueue('first');
  enqueue('second');
  context.drain();
  await new Promise(setImmediate);
  assert.deepEqual(shared, [['first', undefined], ['second', 'first']]);
  scheduled.add(first);
  context.drain();
  await new Promise(setImmediate);
  assert.equal(shared.length, 2, 'a late observer notification must not paint an already drawn card');
  context.resetCardQueue();
  context.observer = { disconnect() {}, unobserve() {} };
  enqueue('next-comparison');
  context.drain();
  await new Promise(setImmediate);
  assert.deepEqual(shared.at(-1), ['next-comparison', undefined]);
});

test('board clip tracking keeps drawn cards observed and refreshes only when they return to view', async () => {
  const source = await readStudio('fairy-board');
  const refreshed = [], paints = [], observers = [];
  class IntersectionObserver {
    constructor(callback, options) { this.callback = callback; this.options = options; this.mounts = new Set(); observers.push(this); }
    observe(mount) { this.mounts.add(mount); }
    unobserve(mount) { this.mounts.delete(mount); }
    disconnect() { this.mounts.clear(); }
    publish(mount, isIntersecting) { this.callback([{ target: mount, isIntersecting }]); }
  }
  const mount = { isConnected: true, parentElement: { querySelector: () => ({}) }, firstElementChild: undefined };
  const context = {
    AbortController, scheduled: new Set(), targets: new WeakMap(), rendering: new Map(), visibleMounts: new Set(),
    observer: undefined, IntersectionObserver, scroll: {}, matrixAssetsFrom: undefined, detachedArtwork: new WeakMap(), sessionProblem: undefined,
    catalog: {}, colorSpace: undefined, matrix: null, revision: 1,
    cancelPreviewRender() {}, loadComponent: async () => ({}),
    renderPreview: async ({ mount }) => {
      paints.push(mount);
      mount.firstElementChild = { tag: 'svg' };
      return { committed: true, sourceSize: [20, 10] };
    },
    refreshPreviewClips: svg => refreshed.push(svg),
    apiPath: () => '', dimensions: { format: String }, t: (_tr, en) => en,
    el: () => assert.fail('valid preview must not report an error'),
  };
  runInNewContext(source.slice(source.indexOf('function copyCardThumbnail('), source.indexOf('function groups(')), context);
  const observer = context.observeCards();
  assert.equal(observer.options.root, context.scroll);
  context.targets.set(mount, { resource: { path: 'Main.xml' }, variant: '' });
  observer.observe(mount);
  observer.publish(mount, true);
  assert.equal(context.visibleMounts.has(mount), true);
  await new Promise(setImmediate);
  assert.equal(paints.length, 1);
  assert.equal(observer.mounts.has(mount), true, 'a completed card stays observed for clip updates');
  observer.publish(mount, true);
  assert.deepEqual(refreshed, []);
  observer.publish(mount, false);
  assert.equal(context.visibleMounts.has(mount), false);
  assert.equal(context.scheduled.has(mount), false);
  observer.publish(mount, true);
  assert.deepEqual(refreshed, [mount.firstElementChild]);
  assert.equal(paints.length, 1, 'returning drawn cards update their clip without rendering again');
  context.resetCardQueue();
  assert.equal(context.visibleMounts.size, 0);
  context.observeCards();
  observer.publish(mount, true);
  assert.equal(context.visibleMounts.size, 0, 'an obsolete observer cannot restore mounts to the current view');
  assert.equal(refreshed.length, 1);
  observers[1].observe(mount);
  mount.isConnected = false;
  observers[1].publish(mount, true);
  assert.equal(context.visibleMounts.size, 0);
});

test('matrix cards reuse detached pixels after remount and distinguish scene, variant and safe area', async () => {
  const source = await readStudio('fairy-board');
  const rendered = [], rasterized = [], rasterWidths = [], copied = [], completed = [];
  let pausedRasterization, pausedScene, sizes;
  const component = { root: parseXml('<component size="1920,1080"/>') };
  const catalog = { deviceProfiles: ['Test A', 'Test B', 'Test cutout'].map((name, index) => ({
    name, resolutionX: 1920, resolutionY: 1080, safeArea: index === 2 ? [100, 0, 1820, 1080] : [0, 0, 1920, 1080],
  })) };
  const context = {
    matrix: {}, rendering: new Map(), visibleMounts: new Set(), detachedArtwork: new WeakMap(), catalog, revision: 1,
    scheduled: new Set(), targets: new WeakMap(), AbortController,
    observer: undefined, scroll: {}, refreshPreviewClips() {},
    IntersectionObserver: class { constructor(publish) { this.publish = publish; } },
    ResizeObserver: class {
      constructor(publish) { sizes = this; this.publish = publish; }
      observe() {}
      unobserve() {}
      disconnect() {}
    },
    matrixAssetsFrom: undefined, colorSpace: undefined, sessionProblem: undefined,
    previewDeviceKey, matrixArtworkSignature, dimensions: { format: String }, apiPath: () => '',
    async renderPreview({ mount, options }) {
      rendered.push(options.device);
      if (pausedScene) {
        const pause = pausedScene;
        pausedScene = undefined;
        await pause.promise;
      }
      mount.replaceChildren({ localName: 'svg', outerHTML: '<svg><image href="data:image/png;base64,YQ=="/></svg>' });
      return { committed: true, size: [1920, 1080] };
    },
    async createPreviewThumbnail(art, _assets, _current, _signal, width) {
      rasterized.push(art);
      rasterWidths.push(width);
      if (pausedRasterization) {
        const pause = pausedRasterization;
        pausedRasterization = undefined;
        await pause.promise;
      }
      const guide = { cloneNode: (deep) => ({ deep }) };
      const height = Math.ceil(width * 5 / 8);
      return { localName: 'canvas', width, height, nextElementSibling: guide, cloneNode: () => ({
        localName: 'canvas', width, height, getContext: () => ({ drawImage: (...args) => copied.push(args) }),
      }) };
    },
    cancelPreviewRender() {},
    el: (_tag, _class, error) => assert.fail(error),
  };
  runInNewContext(source.slice(source.indexOf('function copyCardThumbnail('), source.indexOf('function groups(')), context);
  const thumbnails = new Map(), pendingThumbnails = new Map();
  const imageIndex = createMatrixArtworkImageIndex();
  function openCard(device, sceneKey, variant, compare, clientWidth, devicePixelRatio = 1) {
    const caption = {};
    const mount = {
      isConnected: true, clientWidth, ownerDocument: { defaultView: { devicePixelRatio } }, parentElement: { querySelector: () => caption },
      replaceChildren(...nodes) { this.children = nodes; },
      get firstElementChild() { return this.children?.[0]; },
    };
    context.visibleMounts.add(mount);
    context.targets.set(mount, { resource: { path: 'Main.xml' }, options: { device, component },
      thumbnails, pendingThumbnails, imageIndex, sceneKey, variant, finished: compare ? (signature) => completed.push(signature) : undefined });
    context.scheduled.add(mount);
    context.drain();
    return { mount, caption };
  }
  async function finishCard({ mount }) {
    await new Promise(setImmediate);
    assert.equal(context.rendering.has(mount), false, 'the card completed');
    const target = context.targets.get(mount);
    assert.equal(target.rasterized, true);
    assert.equal(target.artwork, undefined, 'completed cards retain no SVG');
  }
  async function card(device, sceneKey = 'main', variant = '', compare = true, width, ratio) {
    const entry = openCard(device, sceneKey, variant, compare, width, ratio);
    await finishCard(entry);
    assert.equal(entry.caption.textContent, '1920 × 1080');
    return entry.mount;
  }
  const [first, parallel] = await Promise.all([card('Test A'), card('Test B')]);
  first.isConnected = false;
  context.visibleMounts.delete(first);
  const second = await card('Test B');
  await card('Test cutout');
  await card('Test A', 'other-state');
  await card('Test A', 'main', 'alternate');
  assert.deepEqual(rendered, ['Test A', 'Test cutout', 'Test A', 'Test A']);
  assert.equal(rasterized.length, 4);
  assert.equal(copied[0][0], copied[1][0], 'the same detached canvas supplies both cards');
  assert.equal(copied[0][0], copied[2][0], 'later cards also reuse the completed canvas');
  assert.notEqual(copied[0][0], first.firstElementChild);
  assert.notEqual(parallel.firstElementChild, first.firstElementChild);
  assert.notEqual(second.firstElementChild, first.firstElementChild);
  assert.equal(second.children[1].deep, true, 'the Safe Area outline is copied with the pixels');
  assert.equal(completed.length, 6);
  assert.equal(completed[1], matrixArtworkSignature(rasterized[0], imageIndex));
  for (let index = 0; index < 28; index++) await card('Test A', 'state-' + index);
  await card('Test A');
  await card('Test A', 'last-state');
  assert.equal(thumbnails.size, 32);
  const before = rendered.length;
  await card('Test A');
  assert.equal(rendered.length, before, 'the recently reused bitmap survives');
  await card('Test cutout');
  assert.equal(rendered.length, before + 1, 'the oldest unused bitmap is evicted');

  await card('Test A', 'single-row', '', false);
  await card('Test B', 'single-row');
  assert.equal(completed.at(-1), matrixArtworkSignature(rasterized.at(-1), imageIndex), 'a comparison can recover a missing signature');

  const slow = pausedRasterization = Promise.withResolvers();
  const firstDevice = openCard('Test A', 'concurrent', '', true);
  const equivalentDevice = openCard('Test B', 'concurrent', '', true);
  const independentDevice = openCard('Test cutout', 'concurrent', '', true);
  const hiddenDevice = openCard('Test B', 'concurrent', '', true);
  try {
    await finishCard(independentDevice);
    assert.equal(firstDevice.mount.firstElementChild.localName, 'svg');
    assert.equal(equivalentDevice.mount.firstElementChild, undefined);
    assert.equal(independentDevice.mount.firstElementChild.localName, 'canvas', 'an independent card finishes while equivalent pixels are pending');
    assert.equal(context.rendering.size, 1, 'waiting cards hold no render slots');
    context.visibleMounts.delete(hiddenDevice.mount);
  } finally {
    slow.resolve();
  }
  await Promise.all([finishCard(firstDevice), finishCard(equivalentDevice)]);
  assert.equal(hiddenDevice.mount.firstElementChild, undefined, 'a hidden card stays dormant when the pixels become ready');
  context.visibleMounts.add(hiddenDevice.mount);
  context.scheduled.add(hiddenDevice.mount);
  context.drain();
  await finishCard(hiddenDevice);
  assert.equal(hiddenDevice.mount.firstElementChild.localName, 'canvas');
  assert.deepEqual(rendered.slice(-2), ['Test A', 'Test cutout']);

  const observer = context.observeCards();
  const cachedCanvas = hiddenDevice.mount.firstElementChild;
  const sourceCanvas = copied.at(-1)[0];
  const renderedBeforeReturn = rendered.length;
  const completedBeforeReturn = completed.length;
  observer.publish([{ target: hiddenDevice.mount, isIntersecting: false }]);
  assert.equal(hiddenDevice.mount.children.length, 0);
  assert.deepEqual([cachedCanvas.width, cachedCanvas.height], [0, 0], 'only the display copy releases its backing store');
  assert.deepEqual([sourceCanvas.width, sourceCanvas.height], [768, 480]);
  observer.publish([{ target: hiddenDevice.mount, isIntersecting: true }]);
  assert.equal(hiddenDevice.mount.firstElementChild.localName, 'canvas');
  assert.equal(hiddenDevice.mount.children[1].deep, true);
  assert.equal(rendered.length, renderedBeforeReturn, 'returning cards use ready pixels without another scene render');
  assert.equal(completed.length, completedBeforeReturn, 'a restored card reports its state only once');

  observer.publish([{ target: hiddenDevice.mount, isIntersecting: false }]);
  thumbnails.delete(context.targets.get(hiddenDevice.mount).viewportKey);
  observer.publish([{ target: hiddenDevice.mount, isIntersecting: true }]);
  await finishCard(hiddenDevice);
  assert.equal(rendered.length, renderedBeforeReturn + 1, 'an evicted card still rebuilds when visible');
  assert.equal(completed.length, completedBeforeReturn);

  const pause = pausedRasterization = Promise.withResolvers();
  const owner = openCard('Test A', 'scroll-away', '', true);
  const waiting = openCard('Test B', 'scroll-away', '', true);
  await new Promise(setImmediate);
  assert.equal(owner.mount.firstElementChild.localName, 'svg');
  assert.equal(waiting.mount.firstElementChild, undefined);
  owner.mount.isConnected = false;
  context.cancelCardRender(owner.mount);
  await finishCard(waiting);
  assert.equal(waiting.mount.firstElementChild.localName, 'canvas', 'the visible card takes over before the cancelled decode finishes');
  pause.resolve();
  await new Promise(setImmediate);
  assert.equal(owner.mount.firstElementChild.localName, 'svg', 'a late result cannot replace the cancelled card');
  assert.equal(pendingThumbnails.size, 0);

  const grid = await Promise.all(Array.from({ length: 48 }, () => card('Test A', 'all-devices', '', false, 253)));
  const displayBytes = () => grid.reduce((bytes, mount) => {
    const canvas = mount.firstElementChild;
    return bytes + (canvas ? canvas.width * canvas.height * 4 : 0);
  }, 0);
  assert.equal(displayBytes(), 48 * 256 * 160 * 4);
  observer.publish(grid.map((target, index) => ({ target, isIntersecting: index < 8 })));
  assert.equal(displayBytes(), 8 * 256 * 160 * 4);

  const mount = await card('Test A', 'zoom', '', false, 100, 2);
  const resize = (width) => {
    mount.clientWidth = width;
    sizes.publish([{ target: mount, contentRect: { width } }]);
  };
  const beforeZoom = rendered.length;
  assert.deepEqual([mount.firstElementChild.width, mount.firstElementChild.height], [256, 160]);
  resize(125);
  assert.equal(rendered.length, beforeZoom, 'the same device-pixel tier needs no redraw');
  const upgrade = pausedRasterization = Promise.withResolvers();
  const scene = pausedScene = Promise.withResolvers();
  const beforeRaster = rasterized.length;
  resize(190);
  assert.equal(mount.firstElementChild.width, 256, 'the previous image stays until the new scene is ready');
  resize(220);
  scene.resolve();
  await new Promise(setImmediate);
  assert.deepEqual(rasterWidths.slice(beforeRaster), [448], 'rasterization starts with the latest requested tier');
  resize(420);
  upgrade.resolve();
  await finishCard({ mount });
  assert.deepEqual([mount.firstElementChild.width, mount.firstElementChild.height], [768, 480], 'a second zoom during decoding gets the latest tier');
  assert.deepEqual(rasterWidths.slice(beforeRaster), [448, 768]);
  assert.equal(rasterized.at(-1), rasterized.at(-2), 'a sharper raster uses the already rendered SVG');
  assert.equal(rendered.length, beforeZoom + 1);
  resize(70);
  assert.equal(rendered.length, beforeZoom + 1, 'zooming out reuses existing pixels');
  observer.publish([{ target: mount, isIntersecting: false }]);
  observer.publish([{ target: mount, isIntersecting: true }]);
  assert.equal(mount.firstElementChild.width, 768, 'the finer cached image also serves a smaller card');
});

test('matrix grid changes share encoded assets only within the same catalog, session and color space', async () => {
  const source = await readStudio('fairy-board');
  const component = { root: parseXml('<component size="1920,1080"/>') };
  const search = { value: '' };
  const planning = [], sizes = [], addressCaches = [];
  const resource = { id: 'main', packageId: 'game', path: 'assets/GamePackage/Main.xml' };
  const variant = { ...resource, path: 'assets_alternate/GamePackage/Main.xml', branch: 'alternate' };
  let preferredPath;
  let reads = 0, encodes = 0, renders = 0, resourceReads = 0, failNextRead = false, href = '/atlas.png';
  const canvas = () => ({ localName: 'canvas', setAttribute() {}, getContext() {
    return { canvas: this, drawImage: () => sizes.push([this.width, this.height]) };
  }, cloneNode: canvas });
  const document = {
    baseURI: 'https://board.test/', location: { origin: 'https://board.test' },
    createElement: tag => tag === 'canvas' ? canvas() : { async decode() {}, removeAttribute() {} },
    defaultView: { Blob, URL: { createObjectURL: () => 'blob:thumbnail', revokeObjectURL() {} },
      XMLSerializer: class { serializeToString() { return '<svg/>'; } },
      FileReader: class { readAsDataURL() { encodes++; this.result = 'data:image/png;base64,YQ=='; this.onload(); } },
      async fetch() {
        reads++;
        if (failNextRead) { failNextRead = false; return { ok: false }; }
        return { ok: true, async blob() { return new Blob(['a'], { type: 'image/png' }); } };
      },
    },
  };
  const artwork = (url) => ({ localName: 'svg', isConnected: false, ownerDocument: document, setAttribute() {}, getAttribute() { return ''; },
    querySelector() { return null; }, cloneNode: () => artwork(url),
    querySelectorAll(selector) { return selector.includes('image[href]') ? [{ getAttribute: () => url, setAttribute() {} }] : []; },
  });
  const context = {
    AbortController, Map, catalog: { get resources() { resourceReads++; return []; } }, revision: 1, sessionGeneration: 1, colorSpace: 'gamma', sessionProblem: undefined,
    project: { id: workspace }, branch: '', packageName: 'GamePackage', params: new URLSearchParams(), locale: 'en',
    visibleMounts: new Set(), scheduled: new Set(), targets: new WeakMap(), rendering: new Map(), observer: undefined,
    readyMatrixThumbnails: undefined, matrixAssetsFrom: undefined, detachedArtwork: new WeakMap(), scroll: {},
    $: () => search, createMatrixArtworkImageIndex, createMatrixScenes(catalog, name, branch) {
      planning.push([catalog, name, branch]);
      return { resources: [branch === 'alternate' ? variant : resource] };
    },
    dimensions: { format: String }, previewDeviceKey,
    createPreviewThumbnail, apiPath: () => '',
    IntersectionObserver: class {
      constructor(publish) { this.publish = publish; }
      observe(target) { this.publish([{ target, isIntersecting: true }]); }
      disconnect() {}
    },
    matrix: { render({ query, schedule, preferredComponent }) {
      preferredPath = preferredComponent;
      const mount = { isConnected: true, clientWidth: 252, parentElement: { querySelector: () => ({}) },
        replaceChildren(child) { this.firstElementChild = child; } };
      schedule(mount, { path: 'Main.xml' }, { component }, undefined, query);
    } },
    async renderPreview({ mount, assetUrls }) {
      renders++;
      addressCaches.push(assetUrls);
      mount.replaceChildren(artwork(href));
      return { committed: true, size: [1920, 1080] };
    },
    el: (_tag, _class, error) => assert.fail(error),
  };
  runInNewContext(source.slice(source.indexOf('function copyCardThumbnail('), source.indexOf('function openPackage(')), context);
  let grid = 0;
  async function drawGrid() {
    search.value = 'grid-' + ++grid;
    context.renderGroups();
    await new Promise(setImmediate);
  }

  await drawGrid();
  await drawGrid();
  assert.equal(planning.length, 1, 'filter changes reuse the revision and branch planner');
  assert.equal(resourceReads, 0, 'a curated package does not rescan the raw resource catalog');
  assert.ok(addressCaches[0] instanceof Map);
  assert.equal(addressCaches[0], addressCaches[1]);
  assert.ok(sizes.some(([width, height]) => width === 256 && height === 160), 'the rasterizer draws at the requested backing size');
  context.branch = 'alternate';
  await drawGrid();
  assert.deepEqual(planning.map(([, , branch]) => branch), ['', 'alternate']);
  assert.deepEqual([renders, reads, encodes], [3, 1, 1]);
  assert.equal(addressCaches[2], addressCaches[0], 'branches in the same revision share file URLs by exact path');
  context.catalog = { resources: [resource, variant] };
  context.revision++;
  await drawGrid();
  context.sessionGeneration++;
  await drawGrid();
  context.colorSpace = 'linear';
  await drawGrid();
  assert.equal(planning.length, 5);
  assert.deepEqual([renders, reads, encodes], [6, 4, 4]);
  assert.equal(new Set(addressCaches.slice(2)).size, 4, 'catalog, session and color space changes each rebuild the cache');
  href = '/retry.png';
  failNextRead = true;
  await drawGrid();
  await drawGrid();
  await drawGrid();
  assert.deepEqual([renders, reads, encodes], [9, 6, 5], 'the failed fetch retries and the successful encoding is reused');
  assert.equal(planning.length, 5);
  context.revision++;
  context.params.set('component', resource.path);
  await drawGrid();
  assert.notEqual(addressCaches.at(-1), addressCaches.at(-2), 'a new revision cannot use the old URLs even with the same catalog object');
  assert.equal(preferredPath, variant.path, 'the original link selects the curated component in the current branch');
});

test('matrix asset encoding coalesces pending reads and bounds retained data', async () => {
  const source = await readStudio('fairy-preview');
  const readAsset = runInNewContext(source.slice(source.indexOf('function thumbnailAsset('), source.indexOf('async function paintThumbnailSvg(')) + '\nthumbnailAsset');
  const pending = Promise.withResolvers();
  const assets = new Map();
  const first = readAsset(assets, 'shared', () => pending.promise);
  assert.equal(readAsset(assets, 'shared', () => assert.fail('an in-flight asset read is shared')), first);
  pending.resolve('asset');
  assert.equal(await first, 'asset');
  for (let index = 0; index < 127; index++) await readAsset(assets, `image-${index}`, () => 'image');
  await readAsset(assets, 'shared', () => assert.fail('the recent asset is still cached'));
  await readAsset(assets, 'new', () => 'image');
  assert.equal(assets.size, 128);
  assert.equal(assets.has('image-0'), false);
  assert.equal(assets.has('shared'), true);

  assets.clear();
  const large = { length: 13 * 1024 * 1024 };
  await readAsset(assets, 'older', () => large);
  await readAsset(assets, 'newer', () => large);
  assert.deepEqual([...assets.keys()], ['newer']);
  const oversized = { length: 25 * 1024 * 1024 };
  assert.equal(await readAsset(assets, 'oversized', () => oversized), oversized);
  assert.deepEqual([...assets.keys()], ['newer']);
});

test('matrix scrolling preempts overscan, draws visible cards during motion, and reuses ready artwork', async () => {
  const source = await readStudio('fairy-board');
  const refreshed = [], rendered = [], ready = Promise.withResolvers();
  const thumbnail = { localName: 'canvas' }, active = new WeakMap(), decoding = Promise.withResolvers();
  const conversions = [], cancelled = [], observers = [];
  let settle;
  const context = {
    AbortController, matrix: {}, scheduled: new Set(), targets: new WeakMap(), rendering: new Map(), visibleMounts: new Set(),
    detachedArtwork: new WeakMap(), matrixAssetsFrom: undefined,
    observer: undefined, scroll: {}, revision: 1,
    sessionProblem: undefined, catalog: {}, colorSpace: undefined,
    clearTimeout() {}, setTimeout(callback) { settle = callback; return 1; },
    IntersectionObserver: class {
      constructor(publish, options) { this.publish = publish; this.options = options; observers.push(this); }
      disconnect() {}
    },
    cancelPreviewRender(mount) { active.get(mount).cancelled = true; cancelled.push(mount); },
    refreshPreviewClips: svg => refreshed.push(svg),
    async createPreviewThumbnail(art, _assets, _current, signal) {
      if (!art.convert) return;
      conversions.push(art);
      if (art.convert === 'pending') await decoding.promise;
      if (!signal.aborted) return thumbnail;
    },
    dimensions: { format: String }, t: (_tr, en) => en, apiPath: () => '',
    async renderPreview({ mount }) {
      rendered.push(mount);
      const run = {};
      active.set(mount, run);
      if (mount.pending) await ready.promise;
      if (run.cancelled) return { committed: false };
      mount.append(mount.artwork);
      return { committed: true, size: [1920, 1080] };
    },
    el: () => assert.fail('the valid preview must not report an error'),
  };
  runInNewContext(source.slice(source.indexOf('function copyCardThumbnail('), source.indexOf('function groups(')), context);
  const observer = context.observeCards();
  const viewport = observers.find(({ options }) => options.rootMargin === undefined);
  const makeCard = () => {
    const mount = { isConnected: true, parentElement: { querySelector: () => ({}) },
      append(node) { this.firstElementChild = node; },
      replaceChildren(node) { this.firstElementChild = node; } };
    mount.artwork = { localName: 'svg', remove() { mount.firstElementChild = undefined; } };
    return mount;
  };
  const cards = Array.from({ length: 85 }, makeCard);
  for (const card of cards) card.append(card.artwork);
  observer.publish(cards.map((target, index) => ({ target, isIntersecting: index < 6 })));
  assert.equal(cards.filter(card => card.firstElementChild).length, 6);
  observer.publish([{ target: cards[6], isIntersecting: true }]);
  assert.equal(cards[6].firstElementChild, cards[6].artwork);
  assert.equal(refreshed.at(-1), cards[6].artwork);
  assert.deepEqual(rendered, []);

  const late = [makeCard(), makeCard()];
  const schedule = (mount) => context.targets.set(mount, { resource: { path: 'Main.xml' }, variant: '', options: { component: {} } });
  const publish = (mounts, isIntersecting) => observer.publish(mounts.map(target => ({ target, isIntersecting })));
  for (const mount of late) { mount.pending = true; schedule(mount); }
  publish(late, true);
  assert.equal(context.rendering.size, 2);
  const cached = makeCard();
  const nextVisible = makeCard();
  cached.artwork.convert = true;
  context.settleMatrixScroll();
  assert.deepEqual(cancelled, late, 'scrolling cancels overscan work even with an empty draw queue');
  assert.equal(context.rendering.size, 0);
  schedule(cached);
  schedule(nextVisible);
  publish([cached, nextVisible], true);
  assert.deepEqual(rendered, late, 'scrolling defers cards that are only in overscan');
  viewport.publish([cached, nextVisible].map(target => ({ target, isIntersecting: true })));
  assert.deepEqual(cancelled, late, 'newly visible work takes both old overscan slots');
  assert.equal(context.rendering.size, 1, 'at most one visible job starts during motion');
  publish(late, false);
  await new Promise(setImmediate);
  assert.equal(cached.firstElementChild, thumbnail, 'the new card paints before scrolling settles');
  assert.equal(nextVisible.firstElementChild, nextVisible.artwork);
  settle();
  publish([cached], false);
  publish([cached], true);
  assert.equal(cached.firstElementChild, thumbnail, 'finished thumbnails stay available for immediate scrollback');
  publish(late, true);
  publish(late, true);
  assert.equal(context.rendering.size, 2);
  ready.resolve();
  await new Promise(setImmediate);
  assert.deepEqual(rendered, [...late, cached, nextVisible, ...late]);
  for (const mount of late) assert.equal(mount.firstElementChild, mount.artwork);

  const partial = makeCard();
  partial.artwork.convert = 'pending';
  schedule(partial);
  publish([partial], true);
  await new Promise(setImmediate);
  publish([partial], false);
  assert.equal(context.rendering.size, 0);
  assert.equal(partial.firstElementChild, undefined);
  partial.artwork.convert = true;
  publish([partial], true);
  await new Promise(setImmediate);
  assert.equal(partial.firstElementChild, thumbnail);
  decoding.resolve();
  await new Promise(setImmediate);
  assert.equal(partial.firstElementChild, thumbnail);
  assert.equal(rendered.filter(mount => mount === partial).length, 1);
  assert.equal(conversions.filter(art => art === partial.artwork).length, 2);
});

test('cancelling a matrix card during texture loading skips font work and keeps the shared texture', async () => {
  const source = await readStudio('fairy-preview');
  const started = Promise.withResolvers(), texture = Promise.withResolvers();
  const raster = 'data:image/png;base64,YQ==';
  let fontReads = 0;
  const art = {
    ownerDocument: { defaultView: { async fetch() { fontReads++; return { ok: false }; } } },
    querySelectorAll(selector) {
      return [{ getAttribute() { return selector === '[font-family]' ? 'PreviewFont' : '/atlas.png'; } }];
    },
  };
  const paint = runInNewContext(source.slice(source.indexOf('function thumbnailAsset('),
    source.indexOf('export async function createPreviewThumbnail(')) + '\npaintThumbnailSvg', {
    normalizeAssetUrl: path => path,
    async readRasterDataUrl() { started.resolve(); return texture.promise; },
  });
  const controller = new AbortController(), assets = new Map();
  const pending = paint(art, [['PreviewFont', { href: '/font.ttf' }]], assets, {},
    () => !controller.signal.aborted, controller.signal);
  await started.promise;
  controller.abort();
  texture.resolve(raster);
  assert.equal(await pending, false);
  assert.equal(fontReads, 0);
  assert.equal(await assets.get('/atlas.png').promise, raster);
});

test('cancelling a thumbnail discards the image decode and revokes its generated SVG URL', async () => {
  const controller = new AbortController(), decoding = Promise.withResolvers(), started = Promise.withResolvers();
  const removed = [], revoked = [];
  const image = {
    decode() { started.resolve(); return decoding.promise; },
    removeAttribute(name) { removed.push(name); decoding.reject(new Error('image source removed')); },
  };
  const canvas = { getContext: () => ({ canvas, drawImage: () => assert.fail('cancelled art must not paint') }) };
  const doc = {
    defaultView: {
      Blob, XMLSerializer: class { serializeToString() { return '<svg/>'; } },
      URL: { createObjectURL: () => 'blob:thumbnail', revokeObjectURL: url => revoked.push(url) },
    },
    createElement: tag => tag === 'canvas' ? canvas : image,
  };
  const art = { ownerDocument: doc, querySelector: () => null, querySelectorAll: () => [], setAttribute() {} };
  art.cloneNode = () => ({ ...art });
  const pending = createPreviewThumbnail(art, new Map(), () => !controller.signal.aborted, controller.signal);
  await started.promise;
  controller.abort();
  assert.equal(await pending, undefined);
  assert.deepEqual(removed, ['src']);
  assert.deepEqual(revoked, ['blob:thumbnail']);
});

test('board wheel zoom applies the latest clamped scale with one layout update per frame', async () => {
  const source = await readStudio('fairy-board');
  const frames = [], writes = [], positions = [];
  const scroll = { scrollLeft: 100, scrollTop: 200, style: { setProperty: (...args) => writes.push(args) },
    scrollTo(x, y) { positions.push([x, y]); this.scrollLeft = x; this.scrollTop = y; } };
  const select = { options: [{ value: 'current' }] };
  const context = { scroll, zoom: 1, wheelZoom: undefined, wheelZoomFrame: undefined,
    window: { requestAnimationFrame: callback => frames.push(callback) }, refreshPreviewClips() {},
    $: () => select, percent: { format: String } };
  runInNewContext(source.slice(source.indexOf('function setZoom('), source.indexOf('$("board-group").addEventListener')), context);
  const wheel = deltaY => context.zoomFromWheel({ ctrlKey: true, deltaY, preventDefault() {} });
  for (let index = 0; index < 100; index++) wheel(-1);
  assert.equal(frames.length, 1);
  assert.equal(writes.length, 0);
  frames.shift()();
  assert.deepEqual(writes, [['--board-zoom', 3]]);
  assert.deepEqual(positions, [[300, 600]]);
  wheel(-1);
  assert.equal(frames.length, 0, 'clamped wheel overshoot has no layout work');
  wheel(1);
  context.setZoom(1);
  frames.shift()();
  assert.equal(context.zoom, 1, 'the manual zoom invalidates a queued wheel sample');
  assert.deepEqual(positions.at(-1), [100, 200]);
});

test('a hosted editor reuses Screen Board navigation only for its current verified account', async () => {
  const source = await readStudio('fairy-editor');
  const start = source.indexOf('window.addEventListener("atolye:open-component"');
  const end = source.indexOf('window.addEventListener("beforeunload"', start);
  const context = {
    window: new EventTarget(), workspace: { id: workspace }, historicalRevision: null, busy: false, opening: false,
    youTrackProblem: undefined, youTrackSession: true, youTrackSubject: 'active', current: {},
    catalog: { resources: [{ kind: 'component', path: 'assets/Page.xml' }] }, openComponent: () => calls++,
  };
  let calls = 0;
  runInNewContext(source.slice(start, end), context);
  const open = subject => context.window.dispatchEvent(new CustomEvent('atolye:open-component', {
    cancelable: true, detail: { workspace, revision: null, subject, path: 'assets/Page.xml' },
  }));
  assert.equal(open('previous'), true);
  assert.equal(open(undefined), true);
  assert.equal(open('active'), false);
  context.youTrackProblem = new Error('Paused');
  assert.equal(open('active'), true);
  assert.equal(calls, 1);
});

async function refreshFixture({ pinned = false } = {}) {
  const source = await readStudio('fairy-board');
  const requests = [], opened = [], navigation = [];
  const button = { disabled: false }, status = {};
  const context = {
    AbortSignal, Number, Error,
    $: id => id === 'board-refresh' ? button : status,
    project: { id: workspace, revision: 4, role: 'viewer' },
    catalog: { workspaceId: workspace, revision: 4 }, revision: 4,
    sessionProblem: undefined, sessionGeneration: 1,
    params: new URLSearchParams(pinned ? { rev: '4' } : {}),
    components: new Map([['4:old', Promise.resolve({})]]),
    t: (_tr, en) => en,
    apiPath: (action, _path, revision = context.revision) => `${action}?rev=${revision}`,
    json(url, signal) {
      const response = Promise.withResolvers();
      requests.push({ url, signal, ...response });
      return response.promise;
    },
    renderBoardNavigation: () => navigation.push(context.catalog),
    openPackage: async preserve => opened.push(preserve),
  };
  runInNewContext(source.slice(source.indexOf('async function refreshBoard('), source.indexOf('async function loadBoard(')), context);
  return { context, button, status, requests, opened, navigation };
}

test('matrix refresh coalesces repeated clicks and only adopts a verified new revision', async () => {
  const { context, button, status, requests, opened, navigation } = await refreshFixture();
  const pending = context.refreshBoard();
  assert.equal(button.disabled, true);
  await context.refreshBoard();
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, 'view?rev=4');
  assert.ok(requests[0].signal instanceof AbortSignal);
  requests[0].resolve({ revision: 5 });
  await new Promise(setImmediate);
  assert.equal(requests[1].url, 'catalog?rev=5');
  assert.equal(context.revision, 4, 'the existing revision stays usable while its replacement loads');
  assert.equal(context.components.size, 1);
  const catalog = { workspaceId: workspace, revision: 5, packages: [] };
  requests[1].resolve(catalog);
  await pending;
  assert.equal(context.revision, 5);
  assert.equal(context.catalog, catalog);
  assert.equal(context.project.revision, 5);
  assert.equal(context.project.role, 'viewer', 'read-only callers can refresh without changing their role');
  assert.equal(context.components.size, 0);
  assert.deepEqual(navigation, [catalog]);
  assert.deepEqual(opened, [true], 'the existing filters and view are preserved by the refresh route');
  assert.equal(status.textContent, 'Loaded R5.');
  assert.equal(button.disabled, false);
});

test('matrix refresh retains a pinned or already current revision without reloading previews', async () => {
  const pinned = await refreshFixture({ pinned: true });
  await pinned.context.refreshBoard();
  assert.equal(pinned.requests.length, 0);
  assert.equal(pinned.status.textContent, 'Historical revision R4 is open.');
  assert.equal(pinned.context.components.size, 1);
  const current = await refreshFixture();
  const pending = current.context.refreshBoard();
  current.requests[0].resolve({ revision: 4 });
  await pending;
  assert.equal(current.requests.length, 1);
  assert.equal(current.context.components.size, 1);
  assert.deepEqual(current.opened, []);
  assert.equal(current.status.textContent, 'R4 is up to date.');
});

test('failed or mismatched refresh results retain the committed catalog and decoded previews', async () => {
  for (const response of [new Error('Offline'), { revision: 3 }, { revision: 4.5 }, { revision: 5, mismatch: true }]) {
    const f = await refreshFixture();
    const original = f.context.catalog;
    const pending = f.context.refreshBoard();
    if (response instanceof Error) f.requests[0].reject(response);
    else f.requests[0].resolve(response);
    if (response.mismatch) {
      await new Promise(setImmediate);
      f.requests[1].resolve({ workspaceId: 'another-workspace', revision: 5 });
    }
    await pending;
    assert.equal(f.context.catalog, original);
    assert.equal(f.context.revision, 4);
    assert.equal(f.context.components.size, 1);
    assert.deepEqual(f.opened, []);
    assert.equal(f.button.disabled, false);
    assert.ok(f.status.textContent);
  }
});

test('refresh results cannot cross a recovered account or changed workspace', async () => {
  for (const stage of ['view', 'catalog']) {
    const f = await refreshFixture();
    const original = f.context.catalog;
    const pending = f.context.refreshBoard();
    if (stage === 'catalog') {
      f.requests[0].resolve({ revision: 5 });
      await new Promise(setImmediate);
      f.context.project = { id: 'another-workspace', revision: 1 };
      f.requests[1].resolve({ workspaceId: workspace, revision: 5 });
    } else {
      f.context.sessionGeneration++;
      f.requests[0].resolve({ revision: 5 });
    }
    await pending;
    assert.equal(f.context.catalog, original);
    assert.equal(f.context.revision, 4);
    assert.equal(f.context.components.size, 1);
    assert.deepEqual(f.opened, []);
    assert.equal(f.status.textContent, '');
    assert.equal(f.button.disabled, false);
  }
});

test('an in-flight card keeps asset and nested component reads on its original revision', async () => {
  const source = await readStudio('fairy-board');
  const resources = [], loads = [], painting = Promise.withResolvers();
  const mount = { isConnected: true, parentElement: { querySelector: () => ({}) }, firstElementChild: {} };
  const context = {
    rendering: new Map([[mount, new AbortController()]]), matrixAssetsFrom: undefined, sessionProblem: undefined,
    catalog: {}, colorSpace: undefined, matrix: null, revision: 4,
    loadComponent: async (path, revision) => { loads.push([path, revision]); return {}; },
    renderPreview(options) { resources.push(options); return painting.promise; },
    apiPath: (action, path, revision) => `${action}?rev=${revision}&path=${path}`,
    dimensions: { format: String }, t: (_tr, en) => en,
    el: () => assert.fail('valid preview must not report an error'),
  };
  runInNewContext(source.slice(source.indexOf('async function renderCard('), source.indexOf('function resetCardQueue(')), context);
  const pending = context.renderCard(mount, { resource: { path: 'Main.xml' }, variant: '' });
  await new Promise(setImmediate);
  context.revision = 5;
  assert.equal(resources[0].assetUrl('icon.png'), 'file?rev=4&path=icon.png');
  await resources[0].loadComponent('Nested.xml');
  assert.deepEqual(loads, [['Main.xml', 4], ['Nested.xml', 4]]);
  context.rendering.delete(mount);
  assert.equal(resources[0].loadComponent('Later.xml'), undefined, 'cancelled old cards cannot fill the cache again');
  painting.resolve({ committed: true, sourceSize: [1, 1] });
  await pending;
});

test('matrix handoff validates the drafted Controller and adopts its device without altering XML drafts', async () => {
  const source = await readStudio('fairy-editor');
  const root = parseXml('<component><controller name="drafted" pages="0,Map,1,Party"/></component>');
  const draft = new Map([['text', { text: 'Unsaved' }]]), inserts = new Map([['insert', { tag: 'graph' }]]);
  const calls = [], controls = new Map([
    ['device', { value: 'Tablet', options: [{ value: '' }, { value: 'Phone' }, { value: 'Tablet' }] }],
    ['branch', { value: '', options: [{ value: '' }, { value: 'variant' }] }],
    ['canvas-mode', { value: 'preview' }], ['preview-strip', { hidden: false }],
  ]);
  const context = {
    $: id => controls.get(id), readController, effectiveRoot: () => root,
    draft, inserts, current: { root: parseXml('<component/>') }, pages: new Map(), controllerChanges: [], controllerView: {},
    objectViews: new Map([["hidden", { visible: false, locked: true }], ["shown", { visible: true }]]),
    visibilityByScope: undefined, matrixInstance: undefined, matrixCardView: undefined,
    previewInteractions: new Map([['button', true]]), safeArea: { mode: 'manual', orientation: '4', show: false, insets: [1, 2, 3, 4] },
    canvasLiveView: { followedCanvas: () => ({}), showOwn: () => calls.push('own') },
    finishDrag: () => calls.push('drag'),
    stopPlay() { calls.push('stop'); context.pages = new Map([['previous', { type: 'page', value: 'old' }]]); },
    pauseTimeline: () => calls.push('timeline'), editable: () => true,
    selectControllerPage(name, id) { calls.push('select'); context.pages.set(name, { type: 'page', value: id }); },
    canvasPan: { reset: () => calls.push('pan') }, stripMode: 'transition', groupScope: 'group', previewFit: false,
  };
  runInNewContext(source.slice(source.indexOf('async function applyMatrixView('), source.indexOf('async function openCurrentMatrixView(')), context);
  const xml = JSON.stringify(root), originalDraft = [...draft], originalInserts = [...inserts];
  const valid = { controller: 'drafted', page: '1', device: 'Phone', branch: 'variant' };
  for (const invalid of ['broken JSON', JSON.stringify(null), JSON.stringify({ ...valid, controller: 'missing' }),
    JSON.stringify({ ...valid, page: 'missing' }), JSON.stringify({ ...valid, device: 'Unknown' }), JSON.stringify({ ...valid, branch: 'Unknown' })]) {
    assert.equal(await context.applyMatrixView(invalid), false);
  }
  assert.deepEqual(calls, [], 'invalid handoffs must not stop Play or leave a followed canvas');
  assert.equal(context.matrixCardView, undefined);
  assert.equal(await context.applyMatrixView(JSON.stringify({ ...valid, ignored: 'discard from link' })), true);
  assert.deepEqual(JSON.parse(context.matrixCardView), valid);
  assert.ok(calls.indexOf('stop') < calls.indexOf('select'), 'restoring old Play pages must happen before the requested page is selected');
  assert.equal(controls.get('device').value, 'Phone');
  assert.equal(controls.get('branch').value, 'variant');
  assert.equal(controls.get('canvas-mode').value, 'edit');
  assert.deepEqual([context.safeArea.mode, context.safeArea.orientation, context.safeArea.show], ['device', '', true]);
  assert.deepEqual([...context.pages].map(([name, value]) => [name, value.type, value.value]), [['drafted', 'page', '1']]);
  assert.equal(context.previewInteractions.size, 0);
  assert.deepEqual([...context.objectViews.keys()], ["hidden"]);
  assert.equal(context.objectViews.get("hidden").visible, undefined);
  assert.equal(context.objectViews.get("hidden").locked, true);
  assert.equal(context.visibilityByScope.size, 0);
  assert.equal(context.groupScope, undefined);
  assert.equal(context.previewFit, true);
  assert.equal(JSON.stringify(root), xml);
  assert.equal(context.draft, draft);
  assert.equal(context.inserts, inserts);
  assert.deepEqual([...draft], originalDraft);
  assert.deepEqual([...inserts], originalInserts);
  context.editable = () => false;
  assert.equal(await context.applyMatrixView(JSON.stringify({ ...valid, device: '', branch: '' })), true);
  assert.equal(controls.get('canvas-mode').value, 'preview', 'viewer and historical contexts keep their read-only mode');
  assert.equal(controls.get('device').value, '');
  const selectedCount = calls.filter(call => call === 'select').length;
  context.effectiveRoot = () => parseXml('<component/>');
  assert.equal(await context.applyMatrixView(JSON.stringify({ ...valid, controller: null, page: '1' })), false);
  assert.equal(await context.applyMatrixView(JSON.stringify({ ...valid, controller: null, page: null })), true);
  assert.equal(context.pages.size, 0, 'a Default card opens native initial pages without a Controller override');
  assert.equal(calls.filter(call => call === 'select').length, selectedCount);
  assert.equal(context.draft, draft);
  assert.equal(context.inserts, inserts);
});

test('an accepted matrix opener forwards state for a new tab and applies state for the already open component', async () => {
  const source = await readStudio('fairy-editor');
  const start = source.indexOf('window.addEventListener("atolye:open-component"');
  const end = source.indexOf('window.addEventListener("beforeunload"', start);
  const calls = [], matrixView = JSON.stringify({ controller: 'mode', page: '1', device: 'Phone', branch: '' });
  const context = {
    window: new EventTarget(), workspace: { id: workspace }, historicalRevision: null, busy: false, opening: false,
    youTrackProblem: undefined, youTrackSession: true, youTrackSubject: 'active', current: { path: 'assets/Open.xml' },
    catalog: { resources: ['assets/Open.xml', 'assets/Other.xml'].map(path => ({ kind: 'component', path })) },
    openComponent: (path, options) => calls.push([path, options.matrixView]),
    openCurrentMatrixView: value => calls.push(['current', value]),
  };
  runInNewContext(source.slice(start, end), context);
  const open = detail => context.window.dispatchEvent(new CustomEvent('atolye:open-component', {
    cancelable: true, detail: { workspace, revision: null, subject: 'active', matrixView, ...detail },
  }));
  assert.equal(open({ path: 'assets/Other.xml' }), false);
  assert.equal(open({ path: 'assets/Open.xml' }), false);
  assert.deepEqual(calls, [['assets/Other.xml', matrixView], ['current', matrixView]]);
  for (const detail of [{ subject: 'other' }, { workspace: 'other' }, { revision: 1 }, { path: 'assets/Unknown.xml' }]) {
    assert.equal(open({ path: 'assets/Open.xml', ...detail }), true);
  }
  assert.equal(calls.length, 2);
});

test('a refreshed matrix card opens a new editor when the linked component still has an older revision', async () => {
  const [boardSource, editorSource] = await Promise.all([readStudio('fairy-board'), readStudio('fairy-editor')]);
  const origin = 'https://atolye.example';
  const editorWindow = Object.assign(new EventTarget(), { location: { origin }, focus() { focused++; } });
  const matrixView = JSON.stringify({ scenario: 'New Controller page', target: 'assets/New.xml', device: '', branch: '' });
  const draft = new Map([['unsaved', { value: 'Keep draft' }]]), calls = [], opened = [], requests = [];
  let focused = 0, prevented = 0;
  editorWindow.addEventListener('atolye:open-component', event => requests.push(event.detail));
  const editor = {
    window: editorWindow, workspace: { id: workspace, revision: 5 }, historicalRevision: null, busy: false, opening: false,
    youTrackProblem: undefined, youTrackSession: true, youTrackSubject: 'active', draft,
    current: { path: 'assets/Open.xml', revision: 4 },
    catalog: { resources: [{ kind: 'component', path: 'assets/Open.xml' }] },
    openComponent: (path, options) => calls.push([path, options.matrixView]),
    openCurrentMatrixView: value => calls.push(['current', value]),
  };
  const start = editorSource.indexOf('window.addEventListener("atolye:open-component"');
  runInNewContext(editorSource.slice(start, editorSource.indexOf('window.addEventListener("beforeunload"', start)), editor);
  const board = {
    URL, CustomEvent, project: { id: workspace, revision: 5 }, revision: 5, sessionProblem: undefined,
    params: new URLSearchParams(), headers: new Headers({ 'X-Atolye-Subject': 'active' }),
    location: { origin }, editorWindow,
    window: { open(url, target) { opened.push([url, target]); return { closed: false }; } },
  };
  runInNewContext(boardSource.slice(boardSource.indexOf('function openInEditor('), boardSource.indexOf('function loadComponent(')), board);
  function open(view = matrixView) {
    board.editorWindow = editorWindow;
    const url = new URL('/fairy.html?workspace=' + workspace + '&path=assets%2FOpen.xml', origin);
    if (view) url.searchParams.set('matrixView', view);
    board.openInEditor({ button: 0, target: { closest: () => ({ href: url.href }) }, preventDefault() { prevented++; } });
  }
  open();
  assert.equal(requests[0].sourceRevision, 5);
  assert.equal(opened.length, 1);
  assert.equal(opened[0][1], '_blank');
  assert.equal(new URL(opened[0][0]).searchParams.get('matrixView'), matrixView);
  assert.deepEqual(calls, []);
  assert.equal(editor.current.revision, 4);
  assert.equal(editor.draft, draft);
  assert.deepEqual([...draft], [['unsaved', { value: 'Keep draft' }]]);
  open(null);
  assert.equal(requests[1].sourceRevision, undefined, 'ordinary board navigation keeps its existing behavior');
  assert.deepEqual(calls, []);
  editor.current.revision = 5;
  open();
  assert.equal(opened.length, 1);
  assert.equal(focused, 2);
  assert.equal(prevented, 3);
  assert.deepEqual(calls, [['current', matrixView]]);
});

test('a rooted handoff selects the host instance and applies draft-aware nested Controllers and visibility', async () => {
  const source = await readStudio('fairy-editor');
  const [host, selection, deletion] = ['pageHome.xml', 'compCharacterSelect.xml', 'compCharacterDelete.xml'].map((name, i) => ({
    path: 'assets/LobbyPackage/' + name, kind: 'component', name, id: String(i), packageId: 'lb', packageName: 'LobbyPackage', branch: '',
  }));
  const root = parseXml('<component><controller name="controllerHomeFlow" pages="0,Login,8,CharacterSelect"/>' +
    '<displayList><component id="select" src="1" visible="false"><gearDisplay controller="controllerHomeFlow" pages="8"/></component></displayList></component>');
  const nested = parseXml('<component><controller name="controllerDelete" pages="0,off,1,on"/>' +
    '<displayList><component id="delete" src="2" visible="false"><gearDisplay controller="controllerDelete" pages="1"/></component></displayList></component>');
  const child = root.children[1].children[0], leaf = nested.children[1].children[0];
  const references = [[host, selection, child], [selection, deletion, leaf]].map(([owner, target, node]) =>
    ({ path: owner.path, target: target.path, key: node.key, attribute: 'src' }));
  const resources = [host, selection, deletion], steps = [], reports = [];
  const controls = new Map([
    ['device', { options: [{ value: 'Phone' }] }], ['branch', { options: [{ value: '' }] }],
    ['canvas-mode', {}], ['preview-strip', {}],
  ]);
  const blocked = Promise.withResolvers();
  const draft = new Map([['unsaved', { text: 'Draft' }]]), noop = () => {};
  const context = {
    $: id => controls.get(id), current: { ...host, revision: 4, root }, catalog: { revision: 4, resources, references },
    workspace: {}, openId: 1, busy: false, createMatrixScenes, effectiveRoot: () => root, draft,
    previewComponentLoader: () => path => path === selection.path ? blocked.promise : { root: parseXml('<component/>') },
    canvasLiveView: { followedCanvas: () => false }, finishDrag: noop, stopPlay: noop, editable: () => true,
    pauseTimeline: noop, canvasPan: { reset: noop }, selectControllerPage: (...args) => steps.push(args),
    status: (...args) => reports.push(args), t: (_tr, en) => en,
    objectViews: new Map([['select', { visible: false, locked: true }], ['stale', { visible: true }]]),
    visibilityByScope: undefined, matrixInstance: undefined, matrixCardView: undefined,
    safeArea: {}, pages: new Map(), controllerChanges: [], controllerView: {}, previewInteractions: new Map(),
    activeKey: '0', selectedKeys: new Set(['0']), stripMode: '', groupScope: undefined, previewFit: false, youTrackProblem: undefined,
  };
  runInNewContext(source.slice(source.indexOf('async function applyMatrixView('), source.indexOf('async function openCurrentMatrixView(')), context);
  const title = 'Karakter silme onayı', view = JSON.stringify({ scenario: title, target: deletion.path, device: 'Phone', branch: '' });
  const previous = context.applyMatrixView(view);
  context.openId++;
  blocked.resolve({ root: nested });
  assert.equal(await previous, false, 'a late template load cannot apply to a newer request');
  assert.equal(context.matrixCardView, undefined);
  assert.deepEqual(steps, []);
  context.busy = true;
  assert.equal(await context.applyMatrixView(view), false, 'an external handoff cannot change a busy editor');
  assert.equal(await context.applyMatrixView(view, { internal: true }), true, 'workspace startup applies the requested scene before leaving busy state');
  assert.deepEqual(JSON.parse(context.matrixCardView), JSON.parse(view));
  assert.deepEqual(steps, [['controllerHomeFlow', '8'], ['controllerDelete', '1', undefined, 'root/' + child.key]]);
  assert.equal(context.activeKey, child.key);
  assert.equal(context.objectViews.get('select').visible, true);
  assert.equal(context.objectViews.get('select').locked, true);
  assert.equal(context.objectViews.has('stale'), false);
  assert.equal(context.visibilityByScope.get('root/' + child.key).get('delete').visible, true);
  assert.equal(context.draft, draft);
  assert.deepEqual(reports, [[title]]);
});

test('the editor address retains its validated comparison card across URL refreshes', async () => {
  const source = await readStudio('fairy-editor');
  const matrixCardView = JSON.stringify({ scenario: 'Fraksiyon seçimi', target: 'assets/Faction.xml', device: 'Phone', branch: 'Review' });
  const controls = new Map([['branch', { value: 'Review' }], ['device', { value: 'Phone' }], ['screen-board', {}], ['controller-matrix', {}]]);
  const location = { href: 'https://atolye.example/fairy.html?lang=tr&matrixView=invalid' };
  const context = {
    URL, URLSearchParams, matrixCardView, location, workspace: { id: workspace }, current: { path: 'assets/Page.xml' }, historicalRevision: 3,
    history: { replaceState(_state, _title, address) { location.href = address.href; } },
    $: id => controls.get(id), actors: new URLSearchParams('lang=tr'), locale: 'tr', youTrackSession: true,
    currentResource: () => ({ packageName: 'LobbyPackage' }),
  };
  runInNewContext(source.slice(source.indexOf('function updateWorkspaceLinks('), source.indexOf('async function openWorkspace(')), context);
  const params = () => new URL(location.href).searchParams;
  context.updateWorkspaceLinks();
  assert.equal(params().get('matrixView'), matrixCardView);
  assert.equal(params().get('rev'), '3');
  assert.equal(params().get('lang'), 'tr');
  controls.get('device').value = 'Other phone';
  context.updateWorkspaceLinks();
  assert.equal(params().get('matrixView'), matrixCardView, 'the link still represents the selected comparison card');
  context.current = { path: 'assets/Other.xml' };
  context.matrixCardView = undefined;
  context.updateWorkspaceLinks();
  assert.equal(params().get('path'), 'assets/Other.xml');
  assert.equal(params().has('matrixView'), false);
});

test('a same-component handoff waits for number edits and cannot apply to a subsequently opened component', async () => {
  const source = await readStudio('fairy-editor');
  const finishing = Promise.withResolvers(), applied = [];
  const noop = () => {};
  const context = {
    current: { path: 'assets/Open.xml' }, busy: false, opening: false, youTrackProblem: undefined, openId: 0,
    finishNumberEdit: () => finishing.promise, applyMatrixView: value => { applied.push(value); return true; },
    updateBackLink: noop, updateDeviceArrows: noop, updateWorkspaceLinks: noop, renderLibrary: noop,
    renderTree: noop, renderInspector: noop, updateActions: noop, drawPreview: noop,
  };
  runInNewContext(source.slice(source.indexOf('async function openCurrentMatrixView('), source.indexOf('async function openComponent(')), context);
  const pending = context.openCurrentMatrixView('old view');
  assert.deepEqual(applied, []);
  context.current = { path: 'assets/Other.xml' };
  finishing.resolve();
  await pending;
  assert.deepEqual(applied, [], 'an earlier numeric commit cannot apply the old card state to another component');
  context.finishNumberEdit = noop;
  await context.openCurrentMatrixView('current view');
  assert.deepEqual(applied, ['current view']);
  const earlierNumberCommit = Promise.withResolvers();
  context.finishNumberEdit = () => earlierNumberCommit.promise;
  const earlier = context.openCurrentMatrixView('earlier card');
  context.finishNumberEdit = noop;
  await context.openCurrentMatrixView('latest card');
  earlierNumberCommit.resolve();
  await earlier;
  assert.deepEqual(applied, ['current view', 'latest card'], 'a later card wins while the same component remains open');
});

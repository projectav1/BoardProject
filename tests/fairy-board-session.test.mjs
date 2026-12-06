import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { matchesYouTrackSubject, youTrackSessionError } from '../widgets/studio/fairy-youtrack-session.mjs';
import { parseXml } from '../lib/fairy-project.mjs';
import { readController } from '../widgets/studio/fairy-controller-data.mjs';
import { createMatrixScenes } from '../widgets/studio/fairy-matrix-scenarios.mjs';
import { createPreviewThumbnail } from '../widgets/studio/fairy-preview.mjs';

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
  runInNewContext(source.slice(source.indexOf('async function renderCard('), source.indexOf('function groups(')), context);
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
  runInNewContext(source.slice(source.indexOf('async function renderCard('), source.indexOf('function groups(')), context);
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
  runInNewContext(source.slice(source.indexOf('async function renderCard('), source.indexOf('function groups(')), context);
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
  runInNewContext(source.slice(source.indexOf('async function renderCard('), source.indexOf('function groups(')), context);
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

test('matrix scrolling releases both obsolete slots, retries unfinished cards, and reuses ready artwork', async () => {
  const source = await readStudio('fairy-board');
  const refreshed = [], rendered = [], ready = Promise.withResolvers();
  const thumbnail = { localName: 'canvas' }, active = new WeakMap(), decoding = Promise.withResolvers();
  const conversions = [], cancelled = [];
  let settle;
  const context = {
    AbortController, matrix: {}, scheduled: new Set(), targets: new WeakMap(), rendering: new Map(), visibleMounts: new Set(),
    detachedArtwork: new WeakMap(), matrixAssetsFrom: undefined, matrixThumbnailAssets: new Map(),
    observer: undefined, scroll: {}, revision: 1,
    sessionProblem: undefined, catalog: {}, colorSpace: undefined,
    clearTimeout() {}, setTimeout(callback) { settle = callback; return 1; },
    IntersectionObserver: class { constructor(publish) { this.publish = publish; } disconnect() {} },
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
  runInNewContext(source.slice(source.indexOf('async function renderCard('), source.indexOf('function groups(')), context);
  const observer = context.observeCards();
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
  cached.artwork.convert = true;
  context.settleMatrixScroll();
  publish(late, false);
  assert.deepEqual(cancelled, late);
  assert.equal(context.rendering.size, 0);
  schedule(cached);
  publish([cached], true);
  assert.deepEqual(rendered, late, 'scrolling defers new preview work');
  settle();
  await new Promise(setImmediate);
  assert.equal(cached.firstElementChild, thumbnail, 'the new card paints before either old job resolves');
  publish([cached], false);
  publish([cached], true);
  assert.equal(cached.firstElementChild, thumbnail, 'finished thumbnails stay available for immediate scrollback');
  publish(late, true);
  publish(late, true);
  assert.equal(context.rendering.size, 2);
  ready.resolve();
  await new Promise(setImmediate);
  assert.deepEqual(rendered, [...late, cached, ...late]);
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
    visibilityByScope: undefined, matrixInstance: undefined,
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
  assert.equal(await context.applyMatrixView(JSON.stringify(valid)), true);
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
    visibilityByScope: undefined, matrixInstance: undefined, safeArea: {}, pages: new Map(), controllerChanges: [], controllerView: {}, previewInteractions: new Map(),
    activeKey: '0', selectedKeys: new Set(['0']), stripMode: '', groupScope: undefined, previewFit: false, youTrackProblem: undefined,
  };
  runInNewContext(source.slice(source.indexOf('async function applyMatrixView('), source.indexOf('async function openCurrentMatrixView(')), context);
  const title = 'Karakter silme onayı', view = JSON.stringify({ scenario: title, target: deletion.path, device: 'Phone', branch: '' });
  const previous = context.applyMatrixView(view);
  context.openId++;
  blocked.resolve({ root: nested });
  assert.equal(await previous, false, 'a late template load cannot apply to a newer request');
  assert.deepEqual(steps, []);
  context.busy = true;
  assert.equal(await context.applyMatrixView(view), false, 'an external handoff cannot change a busy editor');
  assert.equal(await context.applyMatrixView(view, { internal: true }), true, 'workspace startup applies the requested scene before leaving busy state');
  assert.deepEqual(steps, [['controllerHomeFlow', '8'], ['controllerDelete', '1', undefined, 'root/' + child.key]]);
  assert.equal(context.activeKey, child.key);
  assert.equal(context.objectViews.get('select').visible, true);
  assert.equal(context.objectViews.get('select').locked, true);
  assert.equal(context.objectViews.has('stale'), false);
  assert.equal(context.visibilityByScope.get('root/' + child.key).get('delete').visible, true);
  assert.equal(context.draft, draft);
  assert.deepEqual(reports, [[title]]);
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

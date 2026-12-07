import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import * as crypto from 'node:crypto';
import test from 'node:test';
import { RequestError } from '../lib/fairy-store.mjs';

const source = (await readFile(new URL('../lib/fairy-youtrack.mjs', import.meta.url), 'utf8'))
  .replace(/^import .*;\r?\n/gm, '').replaceAll('export function ', 'function ');
const origin = 'https://atolye.example.test';
const workspaceId = '11111111-1111-4111-8111-111111111111';
const person = { projectId: 'PROJECT', id: 'user', name: 'User', role: 'editor' };

function fixture() {
  let now = 1_000_000, visits = 0;
  class CountedMap extends Map {
    *[Symbol.iterator]() { for (const entry of super[Symbol.iterator]()) { visits++; yield entry; } }
  }
  const context = { ...crypto, RequestError, URL, Map: CountedMap, Date: { now: () => now } };
  runInNewContext(source, context);
  const bridge = context.createYouTrackBridge({ origin, secret: 's'.repeat(43), workspaces: { PROJECT: workspaceId } }, () => ({}));
  const launch = (actor = person) => new URL(bridge.launch(actor).url).hash.slice(1);
  const exchange = ticket => bridge.exchange({ headers: { origin } }, ticket);
  return { bridge, launch, exchange, now: value => { now = value; }, visits: () => visits };
}

test('live tickets and sessions do not trigger a whole-map expiry scan per launch', () => {
  const f = fixture();
  for (let i = 0; i < 100; i++) f.exchange(f.launch());
  const viewer = { ...person, id: 'another-user', role: 'viewer' };
  for (let i = 0; i < 100; i++) f.exchange(f.launch(viewer));
  assert.equal(f.visits(), 0);
});

test('ticket cleanup reclaims capacity exactly at expiry and keeps newer tickets', () => {
  const f = fixture();
  const expired = f.launch();
  for (let i = 1; i < 4095; i++) f.launch();
  f.now(1_000_001);
  const newer = f.launch();
  assert.throws(f.launch, { status: 429 });
  f.now(1_060_000);
  const fresh = f.launch();
  assert.equal(f.visits(), 4096);
  assert.throws(() => f.exchange(expired), { status: 403 });
  assert.equal(f.exchange(newer).workspaceId, workspaceId);
  assert.equal(f.exchange(fresh).workspaceId, workspaceId);
});

test('session expiry still denies access immediately and reclaims full session capacity', () => {
  const f = fixture();
  const first = f.exchange(f.launch());
  for (let i = 1; i < 4096; i++) f.exchange(f.launch());
  assert.throws(() => f.exchange(f.launch()), { status: 429 });
  const request = { headers: { cookie: first.cookie.split(';')[0] } };
  assert.equal(f.bridge.authorize(request, { workspaceId }).id, person.id);
  f.now(1_000_000 + 4 * 60 * 60_000);
  assert.equal(f.bridge.authorize(request, { workspaceId }), null);
  assert.equal(f.exchange(f.launch()).workspaceId, workspaceId);
  assert.equal(f.visits(), 4096);
});

test('a clock rollback cannot hide an earlier expiration inserted after a later one', () => {
  const f = fixture();
  const later = f.launch();
  f.now(900_000);
  const earlier = f.launch();
  f.now(960_000);
  f.launch();
  assert.equal(f.visits(), 2);
  assert.throws(() => f.exchange(earlier), { status: 403 });
  assert.equal(f.exchange(later).workspaceId, workspaceId);
});

import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { RequestError } from './fairy-store.mjs';

const workspacePattern = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const projectPattern = /^[a-zA-Z0-9_-]{1,120}$/;
const tokenPattern = /^[a-zA-Z0-9_-]{43}$/;
const cookiePrefix = '__Host-atolye-';
const ticketLifetime = 60_000;
const sessionLifetime = 4 * 60 * 60_000;
const capacity = 4096;

const forbidden = () => new RequestError(403, 'forbidden', 'Bu çalışma alanı için gerekli izin yok.');
const digest = value => createHash('sha256').update(value).digest();
const token = () => randomBytes(32).toString('base64url');
const validText = (value, length) => typeof value === 'string' && value.trim() &&
  value.length <= length && !/[\x00-\x1f\x7f]/.test(value);

export function createYouTrackBridge(config, workspace) {
  if (!config) return null;
  const { origin, secret, previousSecret, workspaces } = config;
  const validSecret = value => typeof value === 'string' && /^\S{32,256}$/.test(value);
  const address = typeof origin === 'string' && URL.parse(origin);
  const assignments = workspaces && typeof workspaces === 'object' && !Array.isArray(workspaces)
    ? Object.entries(workspaces) : [];
  if (!address || address.protocol !== 'https:' || address.username || address.password ||
      address.pathname !== '/' || address.search || address.hash ||
      !validSecret(secret) || previousSecret !== undefined && !validSecret(previousSecret) || !assignments.length ||
      assignments.some(([projectId, workspaceId]) => !projectPattern.test(projectId) ||
        typeof workspaceId !== 'string' || !workspacePattern.test(workspaceId))) {
    throw new Error('YouTrack bağlantısı HTTPS origin, geçerli paylaşılan anahtar ve proje eşlemesi gerektirir.');
  }
  const trusted = digest('Bearer ' + secret);
  const projects = new Map(assignments);
  const mappedWorkspaces = new Set(projects.values());
  const tickets = new Map();
  const sessions = new Map();
  const editorGrants = new Map();
  const nextExpiry = new WeakMap();
  const accountSubject = (key, accountId) => createHmac('sha256', key).update('atolye-youtrack-subject\0')
    .update(accountId).digest('hex').slice(0, 24);

  function* granted(request) {
    const header = request.headers.cookie;
    if (typeof header !== 'string') return;
    for (const pair of header.split(';')) {
      const [name, key] = pair.trim().split('=', 2);
      if (!name.startsWith(cookiePrefix) || !tokenPattern.test(key ?? '')) continue;
      const stored = sessions.get(key);
      if (stored?.expires > Date.now() && name === cookiePrefix + stored.actor.workspaceId) yield { key, actor: stored.actor };
    }
  }

  function forget(map, key) {
    const entry = map.get(key);
    map.delete(key);
    if (entry?.editorGrant) {
      const issued = editorGrants.get(entry.editorGrant);
      issued.delete(key);
      if (!issued.size) editorGrants.delete(entry.editorGrant);
    }
    return entry;
  }

  function remember(map, actor, lifetime, editorGrant) {
    const now = Date.now();
    if (now >= (nextExpiry.get(map) ?? Infinity)) {
      let next = Infinity;
      for (const [key, entry] of map) {
        if (entry.expires <= now) forget(map, key);
        else next = Math.min(next, entry.expires);
      }
      nextExpiry.set(map, next);
    }
    if (map.size >= capacity) throw new RequestError(429, 'fairy_session_limit', 'Atölye oturum sınırına ulaşıldı.');
    const key = token();
    map.set(key, { actor, expires: now + lifetime, editorGrant });
    if (editorGrant) {
      if (!editorGrants.has(editorGrant)) editorGrants.set(editorGrant, new Map());
      editorGrants.get(editorGrant).set(key, map);
    }
    nextExpiry.set(map, Math.min(nextExpiry.get(map) ?? Infinity, now + lifetime));
    return key;
  }

  return {
    origin: address.origin,
    requireService(request) {
      const authorization = request.headers.authorization;
      if (typeof authorization !== 'string' || !timingSafeEqual(digest(authorization), trusted)) throw forbidden();
    },
    launch({ projectId, id, name, avatarUrl, role }) {
      const workspaceId = projects.get(projectId);
      if (!workspaceId) throw new RequestError(404, 'fairy_not_mapped', 'YouTrack projesi bir Atölye çalışma alanına bağlı değil.');
      try { workspace(workspaceId); } catch (error) {
        if (error.status !== 404) throw error;
        throw new RequestError(404, 'fairy_not_mapped', 'Bağlı Atölye çalışma alanı bulunamadı.');
      }
      if (!validText(id, 256) || !validText(name, 120) || !['viewer', 'editor'].includes(role)) throw forbidden();
      const avatar = typeof avatarUrl === 'string' && avatarUrl.length <= 2048 && URL.parse(avatarUrl);
      const accountId = id.trim();
      const subject = accountSubject(secret, accountId);
      const actor = { workspaceId, id: accountId, subject, name: name.trim(), role,
        avatarUrl: avatar?.protocol === 'https:' && !avatar.username && !avatar.password ? avatar.href : null };
      const grant = projectId + '\0' + accountId;
      if (role === 'viewer') for (const [key, map] of editorGrants.get(grant) ?? []) forget(map, key);
      return { url: address.origin + '/fairy/connect#' + remember(tickets, actor, ticketLifetime, role === 'editor' ? grant : undefined),
        expiresInMs: ticketLifetime };
    },
    exchange(request, ticket) {
      if (request.headers.origin !== address.origin || typeof ticket !== 'string' || !tokenPattern.test(ticket)) throw forbidden();
      const pending = forget(tickets, ticket);
      if (!pending || pending.expires <= Date.now()) throw forbidden();
      const { actor } = pending;
      for (const session of granted(request)) {
        if (session.actor.workspaceId === actor.workspaceId || session.actor.id !== actor.id) forget(sessions, session.key);
      }
      const key = remember(sessions, actor, sessionLifetime, pending.editorGrant);
      return { workspaceId: actor.workspaceId, cookie: cookiePrefix + actor.workspaceId + '=' + key +
        '; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=' + sessionLifetime / 1000 };
    },
    authorize(request, { workspaceId, write }) {
      if (write && workspaceId === undefined) return null;
      for (const { actor } of granted(request)) {
        if (workspaceId === undefined || workspaceId === actor.workspaceId) return actor;
      }
      return null;
    },
    workspaceGrants(request) {
      const grants = new Map();
      for (const { actor } of granted(request)) {
        if (!grants.has(actor.workspaceId)) grants.set(actor.workspaceId, actor);
      }
      return grants;
    },
    previousSubject(actor, workspaceId, expected) {
      if (!previousSecret || !mappedWorkspaces.has(workspaceId) || actor?.workspaceId !== workspaceId ||
          typeof expected !== 'string' || !/^[a-f0-9]{24}$/.test(expected)) return;
      const subject = accountSubject(previousSecret, actor.id);
      if (subject !== actor.subject && subject === expected) return subject;
    },
    canRequestSession(workspaceId, write) {
      return workspaceId === undefined ? !write : mappedWorkspaces.has(workspaceId);
    }
  };
}

export function youTrackConnectPage(response, language) {
  const tr = language === 'tr';
  const nonce = randomBytes(16).toString('base64');
  response.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Security-Policy': "default-src 'none'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; script-src 'nonce-" + nonce + "'"
  });
  response.end(`<!doctype html><html lang="${tr ? 'tr' : 'en'}"><meta charset="utf-8"><title>Atölye · YouTrack</title>
    <h1>Atölye</h1><p id="status" role="status">${tr ? 'YouTrack oturumu açılıyor…' : 'Opening your YouTrack session…'}</p>
    <script type="module" nonce="${nonce}">
      const ticket = location.hash.slice(1);
      history.replaceState(null, '', location.pathname + location.search);
      try {
        if (!/^[a-zA-Z0-9_-]{43}$/.test(ticket)) throw new Error();
        const response = await fetch('/api/youtrack/session', {method:'POST', headers:{'Content-Type':'application/json'},
          body:JSON.stringify({ticket}), signal:AbortSignal.timeout(10000)});
        if (!response.ok) throw new Error();
        const { workspaceId } = await response.json();
        location.replace('/fairy.html?' + new URLSearchParams({workspace:workspaceId,lang:document.documentElement.lang}));
      } catch {
        document.getElementById('status').textContent = ${JSON.stringify(tr ? 'Oturum açılmadı. Atölye’yi YouTrack proje sekmesinden tekrar açın.' : 'Session unavailable. Open Atölye again from the YouTrack project tab.')};
      }
    </script></html>`);
}

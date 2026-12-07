import { createHash, randomUUID } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { crc32 } from 'node:zlib';

export class RequestError extends Error {
  constructor(status, code, message, details = {}) {
    super(message);
    this.status = status;
    this.body = { error: code, message, ...details };
  }
}

export function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

export function pathKey(path) {
  return path.normalize('NFC').toLowerCase();
}

function ownedDirectory(path) {
  mkdirSync(path, { recursive: true });
  const info = lstatSync(path);
  if (!info.isDirectory() || info.isSymbolicLink()) {
    throw new Error('Atölye veri dizini normal bir klasör olmalı.');
  }
}

function summary(row) {
  if (!row) return null;
  return { id: row.id, name: row.name, entry: row.entry, revision: row.revision,
    creatorName: row.creator_name ?? null, sourceWorkspaceId: row.source_workspace_id ?? null,
    sourceRevision: row.source_revision ?? null, teamVisible: row.team_visible !== 0 };
}

export function openFairyStore(directory, { inMemory = false } = {}) {
  ownedDirectory(directory);
  const blobDirectory = join(directory, 'blobs');
  ownedDirectory(blobDirectory);
  const databasePath = inMemory ? ':memory:' : join(directory, 'revisions.sqlite');
  if (!inMemory) {
    for (const file of ['', '-shm', '-wal']) {
      const path = databasePath + file;
      if (existsSync(path) && !lstatSync(path).isFile()) {
        throw new Error('Atölye veritabanı dosyaları normal dosya olmalı.');
      }
    }
  }
  const db = new DatabaseSync(databasePath);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  db.exec(
    'CREATE TABLE IF NOT EXISTS workspaces (' +
      'id TEXT PRIMARY KEY, name TEXT NOT NULL, entry TEXT NOT NULL, revision INTEGER NOT NULL, source_key TEXT UNIQUE);' +
    'CREATE TABLE IF NOT EXISTS revisions (' +
      'workspace TEXT NOT NULL, revision INTEGER NOT NULL, message TEXT NOT NULL, created TEXT NOT NULL, author TEXT NOT NULL, ' +
      'source_revision INTEGER, PRIMARY KEY (workspace, revision), FOREIGN KEY (workspace) REFERENCES workspaces(id));' +
    'CREATE TABLE IF NOT EXISTS files (' +
      'workspace TEXT NOT NULL, path TEXT NOT NULL, revision INTEGER NOT NULL, hash TEXT NOT NULL, size INTEGER NOT NULL, crc INTEGER NOT NULL, ' +
      'PRIMARY KEY (workspace, path, revision), FOREIGN KEY (workspace, revision) REFERENCES revisions(workspace, revision));' +
    'CREATE TABLE IF NOT EXISTS mutations (' +
      'workspace TEXT NOT NULL, id TEXT NOT NULL, signature TEXT NOT NULL, result TEXT NOT NULL, ' +
      'PRIMARY KEY (workspace, id), FOREIGN KEY (workspace) REFERENCES workspaces(id));' +
    'CREATE TABLE IF NOT EXISTS canvas_notes (' +
      'workspace TEXT NOT NULL, path TEXT NOT NULL, id TEXT NOT NULL, x REAL NOT NULL, y REAL NOT NULL, ' +
      'text TEXT NOT NULL, author TEXT NOT NULL, updated TEXT NOT NULL, avatar_url TEXT, anchor TEXT, ' +
      'PRIMARY KEY (workspace, path, id), FOREIGN KEY (workspace) REFERENCES workspaces(id));'
  );
  const noteColumns = db.prepare('PRAGMA table_info(canvas_notes)');
  const missingNoteColumns = () => ['avatar_url', 'anchor'].filter(column => !noteColumns.all().some(({ name }) => name === column));
  if (missingNoteColumns().length) transaction(() => {
    for (const column of missingNoteColumns()) db.exec('ALTER TABLE canvas_notes ADD COLUMN ' + column + ' TEXT');
  });

  const workspaceColumns = db.prepare('PRAGMA table_info(workspaces)').all().map(item => item.name);
  for (const [column, type] of Object.entries({ creator_name: 'TEXT', creator_identity: 'TEXT', source_workspace_id: 'TEXT', source_revision: 'INTEGER', grant_workspace_id: 'TEXT', grant_origin: 'TEXT', team_visible: 'INTEGER NOT NULL DEFAULT 1', deleted: 'INTEGER NOT NULL DEFAULT 0' })) {
    if (!workspaceColumns.includes(column)) db.exec('ALTER TABLE workspaces ADD COLUMN ' + column + ' ' + type);
  }
  const workspaceById = db.prepare('SELECT * FROM workspaces WHERE id = ?');
  const workspaceBySource = db.prepare('SELECT * FROM workspaces WHERE source_key = ?');
  const createWorkspace = db.prepare('INSERT INTO workspaces (id, name, entry, revision, source_key) VALUES (?, ?, ?, 1, ?)');
  const addRevision = db.prepare('INSERT INTO revisions VALUES (?, ?, ?, ?, ?, ?)');
  const setHead = db.prepare('UPDATE workspaces SET revision = ? WHERE id = ?');
  const version = db.prepare('SELECT path, hash, size, crc FROM files WHERE workspace = ? AND path = ? AND revision <= ? ORDER BY revision DESC LIMIT 1');
  const addVersion = db.prepare('INSERT INTO files VALUES (?, ?, ?, ?, ?, ?)');
  const findMutation = db.prepare('SELECT signature, result FROM mutations WHERE workspace = ? AND id = ?');
  const addMutation = db.prepare('INSERT INTO mutations VALUES (?, ?, ?, ?)');
  const listNotes = db.prepare('SELECT id, x, y, text, author, avatar_url AS avatarUrl, anchor FROM canvas_notes WHERE workspace = ? AND path = ? ORDER BY updated, id');
  const saveNote = db.prepare(
    'INSERT INTO canvas_notes (workspace, path, id, x, y, text, author, updated, avatar_url, anchor) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ' +
    'ON CONFLICT (workspace, path, id) DO UPDATE SET x = excluded.x, y = excluded.y, ' +
    'text = excluded.text, updated = excluded.updated, anchor = COALESCE(excluded.anchor, canvas_notes.anchor)'
  );
  const deleteNote = db.prepare('DELETE FROM canvas_notes WHERE workspace = ? AND path = ? AND id = ?');
  const allWorkspaces = db.prepare('SELECT * FROM workspaces WHERE deleted = 0 ORDER BY name, id');
  db.exec('CREATE INDEX IF NOT EXISTS live_workspace_grants ON workspaces (grant_origin, grant_workspace_id) WHERE deleted = 0;');
  const grantedWorkspaces = db.prepare(`
    SELECT * FROM workspaces WHERE deleted = 0 AND id IN (SELECT value FROM json_each(?))
    UNION
    SELECT * FROM workspaces WHERE deleted = 0 AND grant_origin = ? AND grant_workspace_id IN (SELECT value FROM json_each(?))
    ORDER BY name, id
  `);
  const allRevisions = db.prepare(
    'SELECT r.revision, r.message, r.created, r.author, r.source_revision AS sourceRevision, ' +
    '(SELECT COUNT(*) FROM files f WHERE f.workspace = r.workspace AND f.revision = r.revision) AS files ' +
    'FROM revisions r WHERE r.workspace = ? ORDER BY revision DESC'
  );
  db.exec('CREATE INDEX IF NOT EXISTS files_by_revision ON files (workspace, revision);');
  const allFiles = db.prepare(
    'SELECT f.path, f.hash, f.size, f.crc FROM files f JOIN (' +
    'SELECT path, MAX(revision) AS revision FROM files WHERE workspace = ? AND revision <= ? GROUP BY path' +
    ") latest ON latest.path = f.path AND latest.revision = f.revision WHERE f.workspace = ? AND f.hash <> '' ORDER BY f.path"
  );

  function transaction(task) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = task();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function workspaceRow(id) {
    const row = workspaceById.get(id);
    if (!row || row.deleted) throw new RequestError(404, 'workspace_not_found', 'Çalışma alanı bulunamadı.');
    return row;
  }

  function workspace(id) {
    return workspaceSummary(workspaceRow(id));
  }

  function workspaceSummary(row) {
    if (!row || row.deleted) return null;
    const source = row.source_workspace_id && workspaceById.get(row.source_workspace_id);
    let root = row;
    const seen = new Set([root.id]);
    while (root.source_workspace_id) {
      const parent = workspaceById.get(root.source_workspace_id);
      if (!parent || seen.has(parent.id)) break;
      seen.add(parent.id);
      root = parent;
    }
    return { ...summary(row), sourceWorkspaceName: source?.name ?? null, branchRootId: root.id };
  }

  function blobPath(hash, size) {
    if (!/^[a-f0-9]{64}$/.test(hash)) throw new Error('Geçersiz Atölye dosya özeti.');
    const path = join(blobDirectory, hash);
    const info = lstatSync(path);
    if (!info.isFile() || info.size !== size) {
      throw new Error('Atölye dosya deposunda beklenen içerik bulunamadı.');
    }
    return path;
  }

  function put(bytes) {
    const hash = sha256(bytes);
    const destination = join(blobDirectory, hash);
    if (!existsSync(destination)) {
      const temporary = join(blobDirectory, randomUUID() + '.tmp');
      try {
        writeFileSync(temporary, bytes, { flag: 'wx', flush: true });
        try {
          renameSync(temporary, destination);
        } catch (error) {
          if (!existsSync(destination)) throw error;
        }
      } finally {
        if (existsSync(temporary)) unlinkSync(temporary);
      }
    }
    blobPath(hash, bytes.length);
    return { hash, size: bytes.length, crc: crc32(bytes) };
  }

  function create({ entry, name, sourceKey, author, creatorIdentity, files }) {
    return transaction(() => {
      const previous = sourceKey ? workspaceBySource.get(sourceKey) : null;
      if (previous && !previous.deleted) return workspaceSummary(previous);
      const id = randomUUID();
      createWorkspace.run(id, name, entry, sourceKey ?? null);
      db.prepare('UPDATE workspaces SET creator_name = ?, creator_identity = ? WHERE id = ?').run(author, creatorIdentity ?? null, id);
      addRevision.run(id, 1, 'FairyGUI projesi içe aktarıldı', new Date().toISOString(), author, null);
      for (const item of files) {
        addVersion.run(id, item.path, 1, item.hash, item.size, item.crc);
      }
      return workspace(id);
    });
  }

  function validateRevision(state, revision) {
    if (!Number.isSafeInteger(revision) || revision < 1 || revision > state.revision) {
      throw new RequestError(404, 'revision_not_found', 'Bu revizyon bulunamadı.', { revision: state.revision });
    }
  }

  function snapshot(id, revision) {
    const state = workspace(id);
    const selected = revision ?? state.revision;
    validateRevision(state, selected);
    return { ...state, revision: selected, files: allFiles.all(id, selected, id) };
  }

  function file(id, path, revision) {
    const state = workspace(id);
    const selected = revision ?? state.revision;
    validateRevision(state, selected);
    const item = presentVersion(id, path, selected);
    if (!item) throw new RequestError(404, 'file_not_found', 'Dosya bu revizyonda bulunamadı.');
    return { ...item, revision: selected };
  }

  function presentVersion(id, path, revision) {
    const item = version.get(id, path, revision);
    return item?.hash ? item : null;
  }

  function readBlob(file) {
    return file ? readFileSync(blobPath(file.hash, file.size)) : null;
  }

  function commit(id, input, author, signature, transform, validate) {
    return transaction(() => {
      const state = workspace(id);
      const seen = findMutation.get(id, input.mutationId);
      if (seen) {
        if (seen.signature !== signature) {
          throw new RequestError(409, 'mutation_reused', 'Aynı işlem kimliği farklı bir değişiklikle kullanılmış.', { revision: state.revision });
        }
        return JSON.parse(seen.result);
      }
      validateRevision(state, input.baseRevision);
      if (input.requireCurrentBase && input.baseRevision !== state.revision) {
        throw new RequestError(409, 'revision_precondition', 'Bağlantılar incelenirken proje revizyonu değişti.', { revision: state.revision });
      }
      const restore = input.sourceRevision !== undefined;
      if (restore) validateRevision(state, input.sourceRevision);
      const names = input.files.some(change => change.hash === null)
        ? new Map(allFiles.all(id, state.revision, id).map(item => [pathKey(item.path), item]))
        : new Map();
      const conflicts = [];
      const candidates = [];
      for (const change of input.files) {
        const before = presentVersion(id, change.path, input.baseRevision);
        const head = presentVersion(id, change.path, state.revision);
        const collision = change.hash === null ? names.get(pathKey(change.path)) : null;
        if ((before?.hash ?? null) !== change.hash || (head?.hash ?? null) !== change.hash || collision) {
          conflicts.push({ path: change.path, expected: change.hash, actual: head?.hash ?? collision?.hash ?? null });
        } else {
          candidates.push({ change, head });
        }
      }
      if (conflicts.length) {
        throw new RequestError(409, 'conflict', 'Dosya başka bir revizyonda değişti. Değişiklikler kaydedilmedi.', {
          revision: state.revision, conflicts
        });
      }
      const drafts = candidates.map(({ change, head }) => {
        if (restore) {
          const source = presentVersion(id, change.path, input.sourceRevision);
          if (source) blobPath(source.hash, source.size);
          return { path: change.path, head, source };
        }
        return { path: change.path, head, bytes: transform(readBlob(head), change) };
      });
      validate?.(drafts, readBlob, restore);
      const results = drafts.map(draft => {
        if (!restore) return { path: draft.path, ...put(draft.bytes) };
        // A version without a blob hides the file only from this revision forward.
        return draft.source ?? { path: draft.path, hash: '', size: 0, crc: 0 };
      });
      const changes = results.filter((item, index) => item.hash !== (drafts[index].head?.hash ?? ''));
      if (changes.length) {
        state.revision += 1;
        addRevision.run(id, state.revision, input.message, new Date().toISOString(), author, input.sourceRevision ?? null);
        for (const item of changes) addVersion.run(id, item.path, state.revision, item.hash, item.size, item.crc);
        setHead.run(state.revision, id);
      }
      const result = {
        ...state,
        applied: changes.length > 0,
        files: results.map(({ path, hash }) => ({ path, hash: hash || null }))
      };
      addMutation.run(id, input.mutationId, signature, JSON.stringify(result));
      return result;
    });
  }

  return {
    list(scope) {
      if (!scope) return allWorkspaces.all().map(workspaceSummary);
      const ids = JSON.stringify(scope.workspaceIds);
      return grantedWorkspaces.all(ids, scope.grantOrigin, ids).map(workspaceSummary);
    },
    history(id) {
      workspace(id);
      return allRevisions.all(id);
    },
    bySource: (key) => workspaceSummary(workspaceBySource.get(key)),
    workspace, requireWorkspace: (id) => { workspaceRow(id); }, create, snapshot, file, commit, put, blobPath,
    access(id) {
      const row = workspaceById.get(id);
      if (!row || row.deleted) return null;
      return { creatorIdentity: row.creator_identity, grantWorkspaceId: row.grant_workspace_id, grantOrigin: row.grant_origin };
    },
    copy(id, { name, revision, author, creatorIdentity, grantWorkspaceId, grantOrigin }) {
      return transaction(() => {
        const source = snapshot(id, revision);
        const target = randomUUID();
        createWorkspace.run(target, name, source.entry, null);
        db.prepare('UPDATE workspaces SET creator_name = ?, creator_identity = ?, source_workspace_id = ?, source_revision = ?, grant_workspace_id = ?, grant_origin = ? WHERE id = ?')
          .run(author, creatorIdentity, id, source.revision, grantWorkspaceId ?? null, grantOrigin ?? null, target);
        addRevision.run(target, 1, 'FairyGUI projesi kopyalandı', new Date().toISOString(), author, null);
        for (const item of source.files) addVersion.run(target, item.path, 1, item.hash, item.size, item.crc);
        return workspace(target);
      });
    },
    setTeamVisible(id, visible) {
      workspace(id);
      db.prepare('UPDATE workspaces SET team_visible = ? WHERE id = ?').run(visible ? 1 : 0, id);
      return workspace(id);
    },
    deleteBranch(id) {
      return transaction(() => {
        const branch = workspace(id);
        if (!branch.sourceWorkspaceId) throw new RequestError(409, 'branch_required', 'Ana proje silinemez.');
        db.prepare('UPDATE workspaces SET deleted = 1, team_visible = 0 WHERE id = ?').run(id);
        return { id, deleted: true };
      });
    },
    notes: (id, path) => listNotes.all(id, path).map(({ anchor, ...note }) => anchor ? { ...note, anchor: JSON.parse(anchor) } : note),
    saveNote(id, path, note, author) {
      saveNote.run(id, path, note.id, note.x, note.y, note.text, author, new Date().toISOString(),
        note.avatarUrl ?? null, note.anchor ? JSON.stringify(note.anchor) : null);
    },
    deleteNote: (id, path, noteId) => deleteNote.run(id, path, noteId),
    close: () => db.close()
  };
}

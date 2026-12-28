const path = require('path');
const crypto = require('crypto');
const fs = require('fs');

let app = null;
try {
  const electron = require('electron');
  app = electron.app;
} catch {
  app = {
    getPath: () => path.resolve(process.env.APPDATA || process.cwd(), 'SchoolPro'),
  };
}

function getUserDataDir() {
  const dir = app.getPath('userData');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

const dbPath = path.join(getUserDataDir(), 'offline_sync.db');
const jsonFallbackPath = path.join(getUserDataDir(), 'offline_store.json');

let db = null;
let useNodeSqlite = false;
let useLegacySqlite3 = false;

try {
  const { DatabaseSync } = require('node:sqlite');
  db = new DatabaseSync(dbPath);
  useNodeSqlite = true;
} catch {
  try {
    const sqlite3 = require('sqlite3').verbose();
    db = new sqlite3.Database(dbPath);
    useLegacySqlite3 = true;
  } catch {
    // Pure JSON-backed fallback inside userData (guaranteed zero native crash inside packaged .exe)
    db = null;
  }
}

function readJsonStore() {
  if (!fs.existsSync(jsonFallbackPath)) {
    return { sync_queue: [], cached_entities: [], cached_data: [] };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(jsonFallbackPath, 'utf8'));
    return {
      sync_queue: Array.isArray(parsed.sync_queue) ? parsed.sync_queue : [],
      cached_entities: Array.isArray(parsed.cached_entities) ? parsed.cached_entities : [],
      cached_data: Array.isArray(parsed.cached_data) ? parsed.cached_data : [],
    };
  } catch {
    return { sync_queue: [], cached_entities: [], cached_data: [] };
  }
}

function writeJsonStore(store) {
  const tmp = `${jsonFallbackPath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(store), 'utf8');
  fs.renameSync(tmp, jsonFallbackPath);
}

// Initialize Tables
if (useNodeSqlite && db) {
  db.exec(`PRAGMA journal_mode = WAL;`);
  db.exec(`PRAGMA synchronous = NORMAL;`);
  db.exec(`
    CREATE TABLE IF NOT EXISTS sync_queue (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      action TEXT NOT NULL,
      payload TEXT NOT NULL,
      version INTEGER DEFAULT 1,
      client_timestamp_utc TEXT NOT NULL,
      idempotency_key TEXT UNIQUE NOT NULL,
      attempts INTEGER DEFAULT 0,
      status TEXT DEFAULT 'PENDING',
      last_error TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_sync_queue_status ON sync_queue (status, created_at);
    CREATE TABLE IF NOT EXISTS cached_entities (
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      data TEXT NOT NULL,
      version INTEGER DEFAULT 1,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (entity_type, entity_id)
    );
    CREATE TABLE IF NOT EXISTS cached_data (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);
} else if (useLegacySqlite3 && db) {
  db.serialize(() => {
    db.run(`PRAGMA journal_mode = WAL;`);
    db.run(`
      CREATE TABLE IF NOT EXISTS sync_queue (
        id TEXT PRIMARY KEY,
        school_id TEXT NOT NULL,
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        action TEXT NOT NULL,
        payload TEXT NOT NULL,
        version INTEGER DEFAULT 1,
        client_timestamp_utc TEXT NOT NULL,
        idempotency_key TEXT UNIQUE NOT NULL,
        attempts INTEGER DEFAULT 0,
        status TEXT DEFAULT 'PENDING',
        last_error TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);
    db.run(`
      CREATE TABLE IF NOT EXISTS cached_entities (
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        data TEXT NOT NULL,
        version INTEGER DEFAULT 1,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (entity_type, entity_id)
      )
    `);
    db.run(`
      CREATE TABLE IF NOT EXISTS cached_data (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);
  });
}

function getDbPath() {
  return dbPath;
}

function exportSnapshotSync() {
  if (useNodeSqlite && db) {
    try {
      db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
      return {
        sync_queue: db.prepare('SELECT * FROM sync_queue').all() || [],
        cached_entities: db.prepare('SELECT * FROM cached_entities').all() || [],
        cached_data: db.prepare('SELECT * FROM cached_data').all() || [],
      };
    } catch {
      return { sync_queue: [], cached_entities: [], cached_data: [] };
    }
  }
  return readJsonStore();
}

function restoreSnapshotSync(sqliteData) {
  if (!sqliteData || typeof sqliteData !== 'object') return false;
  if (useNodeSqlite && db) {
    db.exec('BEGIN TRANSACTION;');
    try {
      for (const row of sqliteData.sync_queue || []) {
        db.prepare(`
          INSERT OR REPLACE INTO sync_queue
          (id, school_id, entity_type, entity_id, action, payload, version, client_timestamp_utc, idempotency_key, attempts, status, last_error, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          row.id, row.school_id, row.entity_type, row.entity_id, row.action,
          row.payload, row.version, row.client_timestamp_utc, row.idempotency_key,
          row.attempts, row.status, row.last_error, row.created_at,
        );
      }
      for (const row of sqliteData.cached_entities || []) {
        db.prepare(`
          INSERT OR REPLACE INTO cached_entities (entity_type, entity_id, data, version, updated_at)
          VALUES (?, ?, ?, ?, ?)
        `).run(row.entity_type, row.entity_id, row.data, row.version, row.updated_at);
      }
      for (const row of sqliteData.cached_data || []) {
        db.prepare(`
          INSERT OR REPLACE INTO cached_data (key, value, updated_at)
          VALUES (?, ?, ?)
        `).run(row.key, row.value, row.updated_at);
      }
      db.exec('COMMIT;');
      return true;
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }
  writeJsonStore({
    sync_queue: Array.isArray(sqliteData.sync_queue) ? sqliteData.sync_queue : [],
    cached_entities: Array.isArray(sqliteData.cached_entities) ? sqliteData.cached_entities : [],
    cached_data: Array.isArray(sqliteData.cached_data) ? sqliteData.cached_data : [],
  });
  return true;
}

async function enqueueSyncMutation({
  id = crypto.randomUUID(),
  schoolId,
  entityType,
  entityId,
  action,
  payload,
  version = 1,
  clientTimestampUtc = new Date().toISOString(),
  idempotencyKey = null,
}) {
  const rawKey = idempotencyKey || crypto
    .createHash('sha256')
    .update(`${schoolId}|${entityType}|${entityId}|${action}|${version}|${clientTimestampUtc}`)
    .digest('hex');

  const stringPayload = typeof payload === 'string' ? payload : JSON.stringify(payload);

  if (useNodeSqlite && db) {
    db.prepare(`
      INSERT OR REPLACE INTO sync_queue (
        id, school_id, entity_type, entity_id, action, payload, version, client_timestamp_utc, idempotency_key, attempts, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'PENDING')
    `).run(id, schoolId, entityType, entityId, action, stringPayload, version, clientTimestampUtc, rawKey);
  } else {
    const store = readJsonStore();
    store.sync_queue = store.sync_queue.filter((r) => r.id !== id && r.idempotency_key !== rawKey);
    store.sync_queue.push({
      id,
      school_id: schoolId,
      entity_type: entityType,
      entity_id: entityId,
      action,
      payload: stringPayload,
      version,
      client_timestamp_utc: clientTimestampUtc,
      idempotency_key: rawKey,
      attempts: 0,
      status: 'PENDING',
      last_error: null,
      created_at: new Date().toISOString(),
    });
    writeJsonStore(store);
  }

  return {
    id,
    schoolId,
    entityType,
    entityId,
    action,
    payload,
    version,
    clientTimestampUtc,
    idempotencyKey: rawKey,
    status: 'PENDING',
  };
}

async function getPendingSyncBatch(limit = 50) {
  if (useNodeSqlite && db) {
    const rows = db.prepare(`SELECT * FROM sync_queue WHERE status = 'PENDING' ORDER BY created_at ASC LIMIT ?`).all(limit);
    return rows.map((r) => ({
      id: r.id,
      schoolId: r.school_id,
      entityType: r.entity_type,
      entityId: r.entity_id,
      action: r.action,
      payload: JSON.parse(r.payload),
      version: r.version,
      clientTimestampUtc: r.client_timestamp_utc,
      idempotencyKey: r.idempotency_key,
      attempts: r.attempts,
      status: r.status,
      lastError: r.last_error,
    }));
  }
  const store = readJsonStore();
  return store.sync_queue
    .filter((r) => r.status === 'PENDING')
    .slice(0, limit)
    .map((r) => ({
      id: r.id,
      schoolId: r.school_id,
      entityType: r.entity_type,
      entityId: r.entity_id,
      action: r.action,
      payload: JSON.parse(r.payload),
      version: r.version,
      clientTimestampUtc: r.client_timestamp_utc,
      idempotencyKey: r.idempotency_key,
      attempts: r.attempts,
      status: r.status,
      lastError: r.last_error,
    }));
}

async function updateSyncItemStatus(id, status, error = null, serverVersion = null) {
  if (useNodeSqlite && db) {
    if (serverVersion !== null) {
      db.prepare(`UPDATE sync_queue SET status = ?, last_error = ?, attempts = attempts + 1, version = ? WHERE id = ?`).run(status, error, serverVersion, id);
    } else {
      db.prepare(`UPDATE sync_queue SET status = ?, last_error = ?, attempts = attempts + 1 WHERE id = ?`).run(status, error, id);
    }
    return true;
  }
  const store = readJsonStore();
  store.sync_queue = store.sync_queue.map((r) =>
    r.id === id
      ? {
          ...r,
          status,
          last_error: error,
          attempts: (r.attempts || 0) + 1,
          version: serverVersion !== null ? serverVersion : r.version,
        }
      : r,
  );
  writeJsonStore(store);
  return true;
}

async function upsertCachedEntity(entityType, entityId, data, version, updatedAt) {
  const jsonStr = typeof data === 'string' ? data : JSON.stringify(data);
  const ts = updatedAt || new Date().toISOString();
  if (useNodeSqlite && db) {
    db.prepare(`
      INSERT OR REPLACE INTO cached_entities (entity_type, entity_id, data, version, updated_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(entityType, entityId, jsonStr, version, ts);
    return true;
  }
  const store = readJsonStore();
  store.cached_entities = store.cached_entities.filter(
    (r) => !(r.entity_type === entityType && r.entity_id === entityId),
  );
  store.cached_entities.push({ entity_type: entityType, entity_id: entityId, data: jsonStr, version, updated_at: ts });
  writeJsonStore(store);
  return true;
}

async function cacheData(key, value) {
  const jsonStr = JSON.stringify(value);
  if (useNodeSqlite && db) {
    db.prepare(`INSERT OR REPLACE INTO cached_data (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)`).run(key, jsonStr);
    return true;
  }
  const store = readJsonStore();
  store.cached_data = store.cached_data.filter((r) => r.key !== key);
  store.cached_data.push({ key, value: jsonStr, updated_at: new Date().toISOString() });
  writeJsonStore(store);
  return true;
}

async function getCachedData(key) {
  if (useNodeSqlite && db) {
    const row = db.prepare(`SELECT value FROM cached_data WHERE key = ?`).get(key);
    if (!row) return null;
    return JSON.parse(row.value);
  }
  const store = readJsonStore();
  const row = store.cached_data.find((r) => r.key === key);
  return row ? JSON.parse(row.value) : null;
}

module.exports = {
  getDbPath,
  exportSnapshotSync,
  restoreSnapshotSync,
  enqueueSyncMutation,
  getPendingSyncBatch,
  updateSyncItemStatus,
  upsertCachedEntity,
  cacheData,
  getCachedData,
};

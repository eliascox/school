const {
  getPendingSyncBatch,
  updateSyncItemStatus,
  upsertCachedEntity,
} = require('./sync-db');
const axios = require('axios');
const crypto = require('crypto');

const API_BASE_URL = (process.env.API_URL || 'https://baraitalihs.vercel.app').replace(/\/+$/, '');
const ENABLE_LEGACY_V1_SYNC = process.env.SCHOOLPRO_ENABLE_LEGACY_V1_SYNC === 'true';

let isSyncRunning = false;
let retryBackoffMs = 5000;
const MAX_BACKOFF_MS = 60000;

/**
 * 1. Push Pending Local Mutations
 * Note: Live production sync in SchoolPro runs through the renderer's `supabaseSyncService`
 * using `/api/workspace/*` (proxied cleanly by `local-server.js`).
 * Legacy `/api/v1/sync/push` is disabled unless explicitly enabled via `SCHOOLPRO_ENABLE_LEGACY_V1_SYNC=true`
 * so the desktop app never spams non-existent endpoints every 15 seconds.
 */
async function pushPendingMutations(schoolId, deviceFingerprint, token) {
  if (!ENABLE_LEGACY_V1_SYNC) return 0;

  const pendingItems = await getPendingSyncBatch(50);
  if (pendingItems.length === 0) return 0;

  const batchId = crypto.randomUUID();
  const payload = { schoolId, deviceFingerprint, batchId, items: pendingItems };

  try {
    const response = await axios.post(`${API_BASE_URL}/api/v1/sync/push`, payload, {
      timeout: 15000,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });

    const { results } = response.data;
    for (const res of results) {
      if (res.success) {
        await updateSyncItemStatus(res.queueId, 'COMPLETED', null, res.serverVersion);
      } else {
        await updateSyncItemStatus(res.queueId, 'FAILED', res.error || 'Server rejected');
      }
    }

    retryBackoffMs = 5000;
    return results.length;
  } catch (err) {
    for (const item of pendingItems) {
      await updateSyncItemStatus(item.id, 'PENDING', err.message);
    }
    retryBackoffMs = Math.min(MAX_BACKOFF_MS, retryBackoffMs * 2);
    throw err;
  }
}

/**
 * 2. Pull Remote Changes (legacy opt-in only)
 */
async function pullServerChanges(schoolId, deviceFingerprint, token, sinceTimestamp) {
  if (!ENABLE_LEGACY_V1_SYNC) return sinceTimestamp;

  try {
    const payload = {
      schoolId,
      deviceFingerprint,
      sinceServerTimestampUtc: sinceTimestamp,
    };
    const response = await axios.post(`${API_BASE_URL}/api/v1/sync/pull`, payload, {
      timeout: 15000,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });
    const { changes, serverTimeUtc } = response.data;
    if (changes && changes.length > 0) {
      for (const change of changes) {
        await upsertCachedEntity(
          change.entityType,
          change.entityId,
          change.data,
          change.version,
          change.updatedAt,
        );
      }
    }
    return serverTimeUtc;
  } catch {
    return sinceTimestamp;
  }
}

/**
 * 3. Start Two-Way Auto-Sync Loop (safe no-op when renderer handles `/api/workspace/*` sync)
 */
let lastSyncServerTime = null;

function startAutoSync({ schoolId, deviceFingerprint, token = '' }, intervalMs = 15000) {
  if (!ENABLE_LEGACY_V1_SYNC) {
    return () => {};
  }

  const runSyncCycle = async () => {
    if (isSyncRunning) return;
    isSyncRunning = true;
    try {
      await pushPendingMutations(schoolId, deviceFingerprint, token);
      lastSyncServerTime = await pullServerChanges(
        schoolId,
        deviceFingerprint,
        token,
        lastSyncServerTime,
      );
    } catch {
      // Handled per-request
    } finally {
      isSyncRunning = false;
    }
  };

  runSyncCycle();
  const timer = setInterval(runSyncCycle, Math.max(intervalMs, retryBackoffMs));
  if (timer.unref) timer.unref();
  return () => clearInterval(timer);
}

module.exports = {
  pushPendingMutations,
  pullServerChanges,
  startAutoSync,
};

/**
 * Cloud Sync Freshness Policy & Bounded-Parallel Execution Utilities
 *
 * Prevents repeated full-database cloud pulls across logins, page reloads, and new tabs
 * once a browser has already hydrated its workspace and real-time Firestore `onSnapshot`
 * listeners + IndexedDB persistentLocalCache are keeping live deltas synchronized.
 */

export const CLOUD_SYNC_META_KEY = 'sms_cloud_sync_meta_v1';
export const CLOUD_SYNC_SCHEMA_VERSION = 1;
export const FULL_PULL_COOLDOWN_MS = 6 * 60 * 60 * 1000; // 6 hours

export interface CloudSyncMeta {
  lastFullPullAt: number;
  uid: string;
  version: number;
}

export type CloudPullDecisionReason =
  | 'manual-force'
  | 'empty-device'
  | 'missing-meta'
  | 'uid-changed'
  | 'schema-changed'
  | 'cooldown-expired'
  | 'fresh-local-cache';

export interface CloudPullDecision {
  shouldRun: boolean;
  reason: CloudPullDecisionReason;
}

export interface ShouldRunFullPullInput {
  nowMs: number;
  meta: CloudSyncMeta | null;
  currentUid: string | null | undefined;
  hasLocalWorkspace: boolean;
  force?: boolean;
  cooldownMs?: number;
}

type StorageReader = Pick<Storage, 'getItem'>;
type StorageWriter = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function getDefaultStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

function hasNonEmptyArrayKey(storage: StorageReader, key: string): boolean {
  try {
    const raw = storage.getItem(key);
    if (!raw || raw.length <= 2 || raw === '[]') return false;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0;
  } catch {
    return false;
  }
}

/**
 * Checks whether this browser already holds a hydrated local school workspace.
 * Returns `false` on a brand-new or cleared browser so initial full hydration runs once.
 */
export function hasHydratedLocalWorkspace(storage?: StorageReader | null): boolean {
  const target = storage === undefined ? getDefaultStorage() : storage;
  if (!target) return false;

  if (hasNonEmptyArrayKey(target, 'sms_students')) {
    return true;
  }

  let hasSchoolSettings = false;
  try {
    const rawSettings = target.getItem('sms_school_settings');
    if (rawSettings) {
      const parsed = JSON.parse(rawSettings);
      hasSchoolSettings = Boolean(
        parsed && typeof parsed.schoolName === 'string' && parsed.schoolName.trim().length > 0
      );
    }
  } catch {
    hasSchoolSettings = false;
  }

  if (!hasSchoolSettings) return false;

  return (
    hasNonEmptyArrayKey(target, 'sms_academic_classes') ||
    hasNonEmptyArrayKey(target, 'sms_rbac_teachers') ||
    hasNonEmptyArrayKey(target, 'sms_notices')
  );
}

export function readCloudSyncMeta(storage?: StorageReader | null): CloudSyncMeta | null {
  const target = storage === undefined ? getDefaultStorage() : storage;
  if (!target) return null;
  try {
    const raw = target.getItem(CLOUD_SYNC_META_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      !parsed ||
      typeof parsed.lastFullPullAt !== 'number' ||
      !Number.isFinite(parsed.lastFullPullAt) ||
      typeof parsed.uid !== 'string' ||
      typeof parsed.version !== 'number'
    ) {
      return null;
    }
    return {
      lastFullPullAt: parsed.lastFullPullAt,
      uid: parsed.uid,
      version: parsed.version,
    };
  } catch {
    return null;
  }
}

export function writeCloudSyncMeta(
  storage: StorageWriter | null | undefined,
  meta: CloudSyncMeta
): void {
  const target = storage === undefined ? getDefaultStorage() : storage;
  if (!target) return;
  try {
    target.setItem(CLOUD_SYNC_META_KEY, JSON.stringify(meta));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function clearCloudSyncMeta(storage?: Pick<Storage, 'removeItem'> | null): void {
  const target = storage === undefined ? getDefaultStorage() : storage;
  if (!target) return;
  try {
    target.removeItem(CLOUD_SYNC_META_KEY);
  } catch {
    // Ignore storage errors
  }
}

/**
 * Pure policy gate deciding whether a background full-database cloud pull is warranted.
 */
export function shouldRunBackgroundFullPull(
  input: ShouldRunFullPullInput
): CloudPullDecision {
  if (input.force) {
    return { shouldRun: true, reason: 'manual-force' };
  }
  if (!input.hasLocalWorkspace) {
    return { shouldRun: true, reason: 'empty-device' };
  }
  if (!input.meta) {
    return { shouldRun: true, reason: 'missing-meta' };
  }
  if (input.meta.version !== CLOUD_SYNC_SCHEMA_VERSION) {
    return { shouldRun: true, reason: 'schema-changed' };
  }
  const normalizedUid = (input.currentUid || '').trim();
  if (normalizedUid && input.meta.uid && input.meta.uid !== normalizedUid) {
    return { shouldRun: true, reason: 'uid-changed' };
  }
  const cooldownMs =
    typeof input.cooldownMs === 'number' && input.cooldownMs > 0
      ? input.cooldownMs
      : FULL_PULL_COOLDOWN_MS;
  if (input.nowMs - input.meta.lastFullPullAt >= cooldownMs) {
    return { shouldRun: true, reason: 'cooldown-expired' };
  }
  return { shouldRun: false, reason: 'fresh-local-cache' };
}

/**
 * Executes async tasks with bounded concurrency (isolating failures per item like Promise.allSettled).
 * Prevents browser HTTP/long-polling socket starvation while still running 5x-10x faster than sequential loops.
 */
export async function runBoundedParallel<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<Array<PromiseSettledResult<R>>> {
  const results = new Array<PromiseSettledResult<R>>(items.length);
  if (items.length === 0) return results;

  const limit = Math.max(1, Math.min(Math.trunc(concurrency) || 1, items.length));
  let cursor = 0;

  const runner = async () => {
    while (true) {
      const idx = cursor++;
      if (idx >= items.length) break;
      try {
        const value = await worker(items[idx], idx);
        results[idx] = { status: 'fulfilled', value };
      } catch (reason) {
        results[idx] = { status: 'rejected', reason };
      }
    }
  };

  await Promise.all(Array.from({ length: limit }, () => runner()));
  return results;
}

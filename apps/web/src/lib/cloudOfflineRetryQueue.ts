/**
 * Persistent Offline Cloud Retry Queue for Firestore Domain Mutations
 *
 * When a write fails due to offline status or transient network interruption,
 * the domain tag is recorded in localStorage and automatically flushed as soon
 * as connectivity or Firebase Cloud Auth is restored.
 */

export const PENDING_CLOUD_DOMAINS_KEY = 'sms_firebase_pending_domains_v1';

export type CloudSyncDomain =
  | 'settings'
  | 'landing_page'
  | 'students'
  | 'notices'
  | 'teachers'
  | 'classes'
  | 'finance'
  | 'routine'
  | 'curriculum'
  | 'sessions'
  | 'exams'
  | 'marks'
  | 'attendance'
  | 'omr'
  | 'leaves'
  | 'certificates'
  | 'seat_plans'
  | 'homework'
  | 'library'
  | 'alumni'
  | 'applications'
  | 'workspace_config';

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function getStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function getPendingCloudDomains(storage?: StorageLike | null): CloudSyncDomain[] {
  const target = getStorage(storage);
  if (!target) return [];
  try {
    const raw = target.getItem(PENDING_CLOUD_DOMAINS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return Array.from(new Set(parsed.filter((d): d is CloudSyncDomain => typeof d === 'string' && d.length > 0)));
  } catch {
    return [];
  }
}

export function enqueuePendingCloudDomain(
  domain: CloudSyncDomain,
  storage?: StorageLike | null
): CloudSyncDomain[] {
  const target = getStorage(storage);
  const current = getPendingCloudDomains(target);
  if (!current.includes(domain)) {
    current.push(domain);
    try {
      target?.setItem(PENDING_CLOUD_DOMAINS_KEY, JSON.stringify(current));
    } catch {}
  }
  return current;
}

export function clearPendingCloudDomain(
  domain: CloudSyncDomain,
  storage?: StorageLike | null
): CloudSyncDomain[] {
  const target = getStorage(storage);
  const next = getPendingCloudDomains(target).filter((d) => d !== domain);
  try {
    if (next.length === 0) {
      target?.removeItem(PENDING_CLOUD_DOMAINS_KEY);
    } else {
      target?.setItem(PENDING_CLOUD_DOMAINS_KEY, JSON.stringify(next));
    }
  } catch {}
  return next;
}

export function clearAllPendingCloudDomains(storage?: StorageLike | null): void {
  const target = getStorage(storage);
  try {
    target?.removeItem(PENDING_CLOUD_DOMAINS_KEY);
  } catch {}
}

export async function flushPendingCloudDomains(
  handlers: Partial<Record<CloudSyncDomain, () => Promise<void>>>,
  storage?: StorageLike | null
): Promise<{ flushed: CloudSyncDomain[]; failed: CloudSyncDomain[] }> {
  const pending = getPendingCloudDomains(storage);
  const flushed: CloudSyncDomain[] = [];
  const failed: CloudSyncDomain[] = [];

  for (const domain of pending) {
    const fn = handlers[domain];
    if (!fn) {
      // No handler registered: keep it pending, never silently discard.
      failed.push(domain);
      continue;
    }
    // Clear BEFORE running: if the handler re-enqueues on partial failure,
    // that fresh tag must survive instead of being deleted here.
    clearPendingCloudDomain(domain, storage);
    try {
      await fn();
      flushed.push(domain);
    } catch {
      enqueuePendingCloudDomain(domain, storage);
      failed.push(domain);
    }
  }

  return { flushed, failed };
}

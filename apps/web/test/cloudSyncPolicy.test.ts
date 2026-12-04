import { describe, it, expect } from 'vitest';
import {
  CLOUD_SYNC_META_KEY,
  CLOUD_SYNC_SCHEMA_VERSION,
  FULL_PULL_COOLDOWN_MS,
  hasHydratedLocalWorkspace,
  readCloudSyncMeta,
  writeCloudSyncMeta,
  clearCloudSyncMeta,
  shouldRunBackgroundFullPull,
  runBoundedParallel,
} from '../src/lib/cloudSyncPolicy';

function createMemoryStorage(initial: Record<string, string> = {}) {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
  };
}

describe('cloudSyncPolicy — preventing redundant full-database downloads', () => {
  const NOW = 1_700_000_000_000;
  const UID_ADMIN = 'uid-super-admin-1';

  it('skips background full pull when local workspace is hydrated, same UID, and within 6-hour cooldown', () => {
    const decision = shouldRunBackgroundFullPull({
      nowMs: NOW,
      meta: {
        lastFullPullAt: NOW - 30 * 60 * 1000, // 30 minutes ago
        uid: UID_ADMIN,
        version: CLOUD_SYNC_SCHEMA_VERSION,
      },
      currentUid: UID_ADMIN,
      hasLocalWorkspace: true,
    });

    expect(decision).toEqual({
      shouldRun: false,
      reason: 'fresh-local-cache',
    });
  });

  it('runs background full pull when explicitly forced (manual Sync button)', () => {
    const decision = shouldRunBackgroundFullPull({
      nowMs: NOW,
      meta: {
        lastFullPullAt: NOW - 1000,
        uid: UID_ADMIN,
        version: CLOUD_SYNC_SCHEMA_VERSION,
      },
      currentUid: UID_ADMIN,
      hasLocalWorkspace: true,
      force: true,
    });

    expect(decision).toEqual({
      shouldRun: true,
      reason: 'manual-force',
    });
  });

  it('runs background full pull on a brand-new or cleared browser (empty local workspace)', () => {
    const decision = shouldRunBackgroundFullPull({
      nowMs: NOW,
      meta: {
        lastFullPullAt: NOW - 5000,
        uid: UID_ADMIN,
        version: CLOUD_SYNC_SCHEMA_VERSION,
      },
      currentUid: UID_ADMIN,
      hasLocalWorkspace: false,
    });

    expect(decision).toEqual({
      shouldRun: true,
      reason: 'empty-device',
    });
  });

  it('runs background full pull when sync metadata is missing', () => {
    const decision = shouldRunBackgroundFullPull({
      nowMs: NOW,
      meta: null,
      currentUid: UID_ADMIN,
      hasLocalWorkspace: true,
    });

    expect(decision).toEqual({
      shouldRun: true,
      reason: 'missing-meta',
    });
  });

  it('runs background full pull when a different Firebase user signs in on the same browser', () => {
    const decision = shouldRunBackgroundFullPull({
      nowMs: NOW,
      meta: {
        lastFullPullAt: NOW - 5 * 60 * 1000,
        uid: 'uid-other-staff',
        version: CLOUD_SYNC_SCHEMA_VERSION,
      },
      currentUid: UID_ADMIN,
      hasLocalWorkspace: true,
    });

    expect(decision).toEqual({
      shouldRun: true,
      reason: 'uid-changed',
    });
  });

  it('runs background full pull when cooldown (6 hours) has expired', () => {
    const decision = shouldRunBackgroundFullPull({
      nowMs: NOW,
      meta: {
        lastFullPullAt: NOW - FULL_PULL_COOLDOWN_MS - 1,
        uid: UID_ADMIN,
        version: CLOUD_SYNC_SCHEMA_VERSION,
      },
      currentUid: UID_ADMIN,
      hasLocalWorkspace: true,
    });

    expect(decision).toEqual({
      shouldRun: true,
      reason: 'cooldown-expired',
    });
  });

  it('runs background full pull when sync schema version changed', () => {
    const decision = shouldRunBackgroundFullPull({
      nowMs: NOW,
      meta: {
        lastFullPullAt: NOW - 60_000,
        uid: UID_ADMIN,
        version: CLOUD_SYNC_SCHEMA_VERSION - 1,
      },
      currentUid: UID_ADMIN,
      hasLocalWorkspace: true,
    });

    expect(decision).toEqual({
      shouldRun: true,
      reason: 'schema-changed',
    });
  });

  it('accurately detects hydrated vs empty local workspace storage', () => {
    expect(hasHydratedLocalWorkspace(createMemoryStorage())).toBe(false);
    expect(
      hasHydratedLocalWorkspace(
        createMemoryStorage({
          sms_students: '[]',
          sms_school_settings: JSON.stringify({ schoolName: '' }),
        })
      )
    ).toBe(false);

    expect(
      hasHydratedLocalWorkspace(
        createMemoryStorage({
          sms_students: JSON.stringify([{ id: 'st-1', name: 'Rahim' }]),
        })
      )
    ).toBe(true);

    expect(
      hasHydratedLocalWorkspace(
        createMemoryStorage({
          sms_school_settings: JSON.stringify({ schoolName: 'বরইতলী উচ্চ বিদ্যালয়' }),
          sms_academic_classes: JSON.stringify([{ id: 'cls-6', name: 'Class 6' }]),
        })
      )
    ).toBe(true);
  });

  it('persists, reads, and clears sync metadata cleanly across browser sessions', () => {
    const storage = createMemoryStorage();
    expect(readCloudSyncMeta(storage)).toBeNull();

    writeCloudSyncMeta(storage, {
      lastFullPullAt: NOW,
      uid: UID_ADMIN,
      version: CLOUD_SYNC_SCHEMA_VERSION,
    });

    expect(storage.getItem(CLOUD_SYNC_META_KEY)).toBeTruthy();
    expect(readCloudSyncMeta(storage)).toEqual({
      lastFullPullAt: NOW,
      uid: UID_ADMIN,
      version: CLOUD_SYNC_SCHEMA_VERSION,
    });

    clearCloudSyncMeta(storage);
    expect(readCloudSyncMeta(storage)).toBeNull();
  });

  it('executes bounded-parallel batches with max concurrency and isolates rejected items', async () => {
    let active = 0;
    let peak = 0;
    const items = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

    const settled = await runBoundedParallel(items, 3, async (item) => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 10));
      active--;
      if (item === 4) {
        throw new Error('simulated timeout');
      }
      return item * 2;
    });

    expect(peak).toBeLessThanOrEqual(3);
    expect(settled).toHaveLength(10);
    expect(settled[0]).toEqual({ status: 'fulfilled', value: 2 });
    expect(settled[3].status).toBe('rejected');
    expect(settled[9]).toEqual({ status: 'fulfilled', value: 20 });
  });
});

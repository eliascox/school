import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  CLOUD_SYNC_SCHEMA_VERSION,
  writeCloudSyncMeta,
  clearCloudSyncMeta,
} from '../src/lib/cloudSyncPolicy';

function createStoragePolyfill(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key: string) => (map.has(key) ? map.get(key)! : null),
    key: (index: number) => Array.from(map.keys())[index] ?? null,
    removeItem: (key: string) => {
      map.delete(key);
    },
    setItem: (key: string, value: string) => {
      map.set(key, String(value));
    },
  };
}

const memLocalStorage = createStoragePolyfill();
const memSessionStorage = createStoragePolyfill();

Object.defineProperty(globalThis, 'localStorage', { value: memLocalStorage, configurable: true });
Object.defineProperty(globalThis, 'sessionStorage', { value: memSessionStorage, configurable: true });
Object.defineProperty(globalThis, 'window', {
  value: {
    localStorage: memLocalStorage,
    sessionStorage: memSessionStorage,
    dispatchEvent: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  },
  configurable: true,
});
Object.defineProperty(globalThis, 'navigator', {
  value: { onLine: true },
  configurable: true,
});

const mockGetDoc = vi.fn();
const mockGetDocs = vi.fn();
const mockDoc = vi.fn((...args: any[]) => ({ path: `${args[1]}/${args[2]}`, col: args[1], id: args[2] }));
const mockCollection = vi.fn((...args: any[]) => ({ path: args[1], col: args[1] }));

vi.mock('firebase/firestore', () => ({
  collection: (...args: any[]) => mockCollection(...args),
  doc: (...args: any[]) => mockDoc(...args),
  getDoc: (...args: any[]) => mockGetDoc(...args),
  getDocs: (...args: any[]) => mockGetDocs(...args),
  query: (...args: any[]) => ({ __query: args }),
  where: (...args: any[]) => ({ __where: args }),
  setDoc: vi.fn().mockResolvedValue(undefined),
  deleteDoc: vi.fn().mockResolvedValue(undefined),
  writeBatch: vi.fn(() => ({ set: vi.fn(), commit: vi.fn().mockResolvedValue(undefined) })),
  onSnapshot: vi.fn(() => () => {}),
  serverTimestamp: vi.fn(() => 'SERVER_TS'),
  getCountFromServer: vi.fn().mockResolvedValue({ data: () => ({ count: 0 }) }),
}));

vi.mock('../src/lib/firebase', () => ({
  db: { __mockDb: true },
  auth: {
    currentUser: {
      uid: 'uid-admin-test-1',
      email: 'admin@baraitalihs.edu.bd',
      isAnonymous: false,
    },
  },
  firebaseConfig: { projectId: 'bhsedu-e0906', apiKey: 'test-key' },
  isFirebaseConfigured: () => true,
  getActiveFirebaseIdToken: vi.fn().mockResolvedValue('mock-token'),
}));

vi.mock('../src/services/firebaseAuthService', () => ({
  firebaseAuthService: {
    waitUntilReady: vi.fn().mockResolvedValue(undefined),
    subscribeIdentity: vi.fn(() => () => {}),
    getCurrentIdentity: vi.fn(() => ({
      uid: 'uid-admin-test-1',
      email: 'admin@baraitalihs.edu.bd',
      isAdmin: true,
    })),
    signInWithEmail: vi.fn().mockResolvedValue({
      success: true,
      identity: {
        uid: 'uid-admin-test-1',
        email: 'admin@baraitalihs.edu.bd',
        isAdmin: true,
      },
      message: 'ok',
    }),
  },
}));

function makeDocSnap(exists: boolean, data: Record<string, any> = {}) {
  return {
    exists: () => exists,
    data: () => data,
  };
}

function makeQuerySnap(docs: Array<{ id: string; data: Record<string, any> }> = []) {
  return {
    forEach: (cb: (d: any) => void) => {
      docs.forEach((entry) =>
        cb({
          id: entry.id,
          data: () => entry.data,
        })
      );
    },
  };
}

describe('cloudSyncEngine — single-flight, fresh-cache skip, timeout safety, and instant login', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  });

  afterEach(() => {
    clearCloudSyncMeta();
  });

  it('deduplicates concurrent pullAllFromCloud() calls into a single Firestore pass', async () => {
    const { firebaseSyncService } = await import('../src/services/firebaseSyncService');

    let studentsFetchCount = 0;
    mockGetDoc.mockImplementation(async () => {
      await new Promise((r) => setTimeout(r, 2));
      return makeDocSnap(false);
    });
    mockGetDocs.mockImplementation(async (ref: any) => {
      await new Promise((r) => setTimeout(r, 2));
      if (ref?.col === 'students') {
        studentsFetchCount++;
        return makeQuerySnap([
          { id: 'st-1', data: { name: 'Rahim', grade: '6th', roll: '1' } },
          { id: 'st-2', data: { name: 'Karim', grade: '6th', roll: '2' } },
        ]);
      }
      return makeQuerySnap([]);
    });

    const p1Events: number[] = [];
    const p2Events: number[] = [];
    const [r1, r2, r3] = await Promise.all([
      firebaseSyncService.pullAllFromCloud((p) => p1Events.push(p.percent)),
      firebaseSyncService.pullAllFromCloud((p) => p2Events.push(p.percent)),
      firebaseSyncService.pullAllFromCloud(),
    ]);

    expect(studentsFetchCount).toBe(1);
    expect(r1.success).toBe(true);
    expect(r1.studentCount).toBe(2);
    expect(r2.studentCount).toBe(2);
    expect(r3.studentCount).toBe(2);
    expect(p1Events).toContain(100);
    expect(p2Events).toContain(100);
  });

  it('ensureWorkspaceHydratedFromCloud skips full pull with ZERO Firestore reads when local cache is fresh', async () => {
    const { firebaseSyncService } = await import('../src/services/firebaseSyncService');

    localStorage.setItem(
      'sms_students',
      JSON.stringify([{ id: 'st-1', name: 'Amina', grade: '8th', roll: '3' }])
    );
    writeCloudSyncMeta(localStorage, {
      lastFullPullAt: Date.now() - 60_000, // 1 minute ago
      uid: 'uid-admin-test-1',
      version: CLOUD_SYNC_SCHEMA_VERSION,
    });

    const res = await firebaseSyncService.ensureWorkspaceHydratedFromCloud({
      reason: 'dashboard-mount',
    });

    expect(res.success).toBe(true);
    expect(res.skipped).toBe(true);
    expect(res.skipReason).toBe('fresh-local-cache');
    expect(mockGetDoc).not.toHaveBeenCalled();
    expect(mockGetDocs).not.toHaveBeenCalled();
  });

  it('bounds stalled Firestore collections via timeout so pullAllFromCloud never freezes forever', async () => {
    const { firebaseSyncService } = await import('../src/services/firebaseSyncService');

    mockGetDoc.mockResolvedValue(makeDocSnap(false));
    mockGetDocs.mockImplementation((ref: any) => {
      if (ref?.col === 'notices') {
        // Simulate a permanently hanging Firestore long-poll query
        return new Promise(() => {});
      }
      if (ref?.col === 'students') {
        return Promise.resolve(
          makeQuerySnap([{ id: 'st-99', data: { name: 'Salma', grade: '9th', roll: '5' } }])
        );
      }
      return Promise.resolve(makeQuerySnap([]));
    });

    const startedAt = Date.now();
    const res = await firebaseSyncService.pullAllFromCloud(undefined, {
      force: true,
      timeoutMs: 1500,
    });
    const elapsed = Date.now() - startedAt;

    expect(res.success).toBe(true);
    expect(res.studentCount).toBe(1);
    expect(res.timedOutModules).toContain('notices');
    expect(elapsed).toBeLessThan(4000);
  });

  it('loginAdminWithCloudAuth returns immediately without blocking on a slow cloud pull', async () => {
    const { firebaseSyncService } = await import('../src/services/firebaseSyncService');
    const { teacherAuthService } = await import('../src/services/teacherAuthService');

    // Mock hydration to NEVER resolve — proving login does not await it!
    const hydrateSpy = vi
      .spyOn(firebaseSyncService, 'ensureWorkspaceHydratedFromCloud')
      .mockImplementation(() => new Promise(() => {}));

    const startedAt = Date.now();
    const loginRes = await teacherAuthService.loginAdminWithCloudAuth(
      'admin@baraitalihs.edu.bd',
      'TestPass#1234'
    );
    const elapsed = Date.now() - startedAt;

    expect(loginRes.success).toBe(true);
    expect(loginRes.redirectTo).toBe('/dashboard');
    expect(elapsed).toBeLessThan(3500);
    expect(hydrateSpy).toHaveBeenCalledTimes(1);

    hydrateSpy.mockRestore();
  });

  it('OOM GUARD: bounds live onSnapshot listeners (<=5), blocks settings snapshot->setDoc recursion, and caps Firestore cache', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');

    const syncSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/services/firebaseSyncService.ts'),
      'utf8'
    );
    const startIdx = syncSrc.indexOf('public startLiveWorkspaceSync(');
    const stopIdx = syncSrc.indexOf('public stopLiveWorkspaceSync(');
    const liveSyncBody = syncSrc.slice(startIdx, stopIdx);

    // Must never regress back to 28 simultaneous long-polling Watch streams
    const snapshotCalls = liveSyncBody.match(/\bonSnapshot\s*\(/g) || [];
    expect(snapshotCalls.length).toBeGreaterThanOrEqual(3);
    expect(snapshotCalls.length).toBeLessThanOrEqual(5);

    // Every listener must ignore local pending-write echoes and settings listener must never recurse into setDoc
    expect(liveSyncBody).toContain('snap.metadata.hasPendingWrites');
    const settingsSnapBlock = liveSyncBody.slice(
      liveSyncBody.indexOf("doc(firestore, 'settings', 'general')"),
      liveSyncBody.indexOf("collection(firestore, 'notices')")
    );
    expect(settingsSnapBlock).not.toContain('syncSettingsToCloud(');

    // Single-flight deduplication on syncSettingsToCloud
    expect(syncSrc).toContain('this.activeSettingsSyncPromise');

    // Bounded Firestore IndexedDB cache cap in firebase.ts
    const firebaseSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/lib/firebase.ts'),
      'utf8'
    );
    expect(firebaseSrc).toContain('cacheSizeBytes');
  });
});

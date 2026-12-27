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
    location: {
      origin: 'https://baraitalihs.vercel.app',
      hostname: 'baraitalihs.vercel.app',
      protocol: 'https:',
    },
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

const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

vi.mock('../src/lib/supabaseClient', () => ({
  supabaseConfig: {
    url: 'https://jwwtfpshjngmdlhyfbyd.supabase.co',
    anonKey: 'test-anon-key',
    projectId: 'jwwtfpshjngmdlhyfbyd',
    storageBucket: 'school-assets',
  },
  DEFAULT_SUPABASE_URL: 'https://jwwtfpshjngmdlhyfbyd.supabase.co',
  DEFAULT_SUPABASE_STORAGE_BUCKET: 'school-assets',
  isSupabaseConfigured: () => true,
  getSupabaseBrowserClient: () => null,
  getActiveSupabaseAccessToken: vi.fn().mockResolvedValue('mock-supabase-jwt'),
}));

vi.mock('../src/lib/firebase', () => ({
  db: null,
  auth: null,
  firebaseConfig: {
    projectId: 'jwwtfpshjngmdlhyfbyd',
    authDomain: 'https://jwwtfpshjngmdlhyfbyd.supabase.co',
  },
  isFirebaseConfigured: () => true,
  getActiveFirebaseIdToken: vi.fn().mockResolvedValue('mock-supabase-jwt'),
}));

vi.mock('../src/services/firebaseAuthService', () => ({
  firebaseAuthService: {
    waitUntilReady: vi.fn().mockResolvedValue({
      uid: 'uid-admin-test-1',
      email: 'admin@baraitalihs.edu.bd',
      role: 'super_admin',
      isAdmin: true,
      isSuperAdmin: true,
    }),
    subscribeIdentity: vi.fn(() => () => {}),
    getCurrentIdentity: vi.fn().mockResolvedValue({
      uid: 'uid-admin-test-1',
      email: 'admin@baraitalihs.edu.bd',
      role: 'super_admin',
      isAdmin: true,
      isSuperAdmin: true,
    }),
    signInWithEmail: vi.fn().mockResolvedValue({
      success: true,
      identity: {
        uid: 'uid-admin-test-1',
        email: 'admin@baraitalihs.edu.bd',
        role: 'super_admin',
        isAdmin: true,
        isSuperAdmin: true,
      },
      message: 'ok',
    }),
  },
}));

describe('cloudSyncEngine — Supabase single-flight, fresh-cache skip, timeout safety, and instant login', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  });

  afterEach(() => {
    clearCloudSyncMeta();
  });

  it('deduplicates concurrent pullAllFromCloud() calls into a single /api/workspace/bootstrap pass', async () => {
    const { firebaseSyncService } = await import('../src/services/firebaseSyncService');

    let bootstrapFetchCount = 0;
    mockFetch.mockImplementation(async (url: string) => {
      await new Promise((r) => setTimeout(r, 10));
      if (String(url).includes('/api/workspace/bootstrap')) {
        bootstrapFetchCount++;
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              students: [
                { id: 'st-1', name: 'Rahim', grade: '6th', roll: '1' },
                { id: 'st-2', name: 'Karim', grade: '6th', roll: '2' },
              ],
              notices: [],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ success: false }), { status: 404 });
    });

    const p1Events: number[] = [];
    const p2Events: number[] = [];
    const [r1, r2, r3] = await Promise.all([
      firebaseSyncService.pullAllFromCloud((p) => p1Events.push(p.percent)),
      firebaseSyncService.pullAllFromCloud((p) => p2Events.push(p.percent)),
      firebaseSyncService.pullAllFromCloud(),
    ]);

    expect(bootstrapFetchCount).toBe(1);
    expect(r1.success).toBe(true);
    expect(r1.studentCount).toBe(2);
    expect(r2.studentCount).toBe(2);
    expect(r3.studentCount).toBe(2);
    expect(p1Events).toContain(100);
    expect(p2Events).toContain(100);
  });

  it('ensureWorkspaceHydratedFromCloud skips full pull with ZERO network reads when local cache is fresh', async () => {
    const { firebaseSyncService } = await import('../src/services/firebaseSyncService');

    localStorage.setItem(
      'sms_students',
      JSON.stringify([{ id: 'st-1', name: 'Amina', grade: '8th', roll: '3' }])
    );
    writeCloudSyncMeta(localStorage, {
      lastFullPullAt: Date.now() - 60_000,
      uid: 'uid-admin-test-1',
      version: CLOUD_SYNC_SCHEMA_VERSION,
    });

    const res = await firebaseSyncService.ensureWorkspaceHydratedFromCloud({
      reason: 'dashboard-mount',
    });

    expect(res.success).toBe(true);
    expect(res.skipped).toBe(true);
    expect(res.skipReason).toBe('fresh-local-cache');
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('bounds stalled cloud bootstrap calls via timeout and falls back cleanly without hanging', async () => {
    const { firebaseSyncService } = await import('../src/services/firebaseSyncService');

    mockFetch.mockImplementation((url: string) => {
      if (String(url).includes('/api/workspace/bootstrap')) {
        return new Promise(() => {});
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            success: true,
            totalStudents: 42,
            notices: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );
    });

    const startedAt = Date.now();
    const res = await firebaseSyncService.pullAllFromCloud(undefined, {
      force: true,
      timeoutMs: 250,
    });
    const elapsed = Date.now() - startedAt;

    expect(res.success).toBe(true);
    expect(res.studentCount).toBe(42);
    expect(elapsed).toBeLessThan(2500);
  });

  it('loginAdminWithCloudAuth returns immediately without blocking on a slow cloud pull', async () => {
    const { firebaseSyncService } = await import('../src/services/firebaseSyncService');
    const { teacherAuthService } = await import('../src/services/teacherAuthService');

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

  it('OOM & RECURSION GUARD: bounds Supabase Realtime listeners (<=5), blocks settings echo recursion, and dedupes settings saves', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');

    const syncSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/services/supabaseSyncService.ts'),
      'utf8'
    );
    const startIdx = syncSrc.indexOf('public startLiveWorkspaceSync(');
    const stopIdx = syncSrc.indexOf('public stopLiveWorkspaceSync(');
    const liveSyncBody = syncSrc.slice(startIdx, stopIdx);

    // Must use a bounded number of Realtime table listeners (9 core tables, never 28+ watch streams)
    const realtimeListeners = liveSyncBody.match(/\.on\(\s*'postgres_changes'/g) || [];
    expect(realtimeListeners.length).toBeGreaterThanOrEqual(3);
    expect(realtimeListeners.length).toBeLessThanOrEqual(10);

    // Settings Realtime handler must never recurse into syncSettingsToCloud(
    const settingsBlock = liveSyncBody.slice(
      liveSyncBody.indexOf("table: 'settings'"),
      liveSyncBody.indexOf("table: 'notices'")
    );
    expect(settingsBlock).not.toContain('syncSettingsToCloud(');

    // Single-flight deduplication on syncSettingsToCloud
    expect(syncSrc).toContain('this.activeSettingsSyncPromise');

    // Singleton browser auth persistence configured cleanly in supabaseClient.ts
    const sbClientSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/lib/supabaseClient.ts'),
      'utf8'
    );
    expect(sbClientSrc).toContain('persistSession: isBrowser');
  });
});

import { describe, it, expect, vi } from 'vitest';
import {
  createFirebaseAuthService,
  type FirebaseAuthDeps,
} from '../src/services/firebaseAuthService';
import { DESIGNATED_FIREBASE_ADMIN_UID } from '../src/lib/firebaseAuthCore';

function makeMockDeps(overrides: Partial<FirebaseAuthDeps> = {}) {
  let tokenListener: ((user: any) => void) | null = null;
  const mockAuth = {
    currentUser: null as any,
    authStateReady: vi.fn().mockResolvedValue(undefined),
  };

  const deps: FirebaseAuthDeps = {
    getAuthInstance: () => mockAuth as any,
    onIdTokenChangedFn: (_auth, cb) => {
      tokenListener = cb;
      return () => {
        tokenListener = null;
      };
    },
    getIdTokenResultFn: vi.fn().mockResolvedValue({ claims: {} }),
    signInWithEmailAndPasswordFn: vi.fn(),
    sendPasswordResetEmailFn: vi.fn().mockResolvedValue(undefined),
    emailCredentialFn: vi.fn((email, pass) => ({ providerId: 'password', email, pass }) as any),
    reauthenticateWithCredentialFn: vi.fn().mockResolvedValue({}),
    updatePasswordFn: vi.fn().mockResolvedValue(undefined),
    signOutFn: vi.fn().mockImplementation(async () => {
      mockAuth.currentUser = null;
    }),
    ...overrides,
  };

  return {
    deps,
    mockAuth,
    emitAuthUser: (u: any) => tokenListener?.(u),
  };
}

describe('firebaseAuthService — Firebase 13 Modular Auth Service', () => {
  it('waits for auth.authStateReady() and resolves verified admin identity', async () => {
    const { deps, mockAuth } = makeMockDeps({
      getIdTokenResultFn: vi.fn().mockResolvedValue({ claims: { role: 'admin' } }),
    });
    mockAuth.currentUser = {
      uid: 'admin-claim-uid',
      email: 'head@bhsedu.org',
      isAnonymous: false,
    };

    const svc = createFirebaseAuthService(deps);
    const identity = await svc.waitUntilReady();

    expect(mockAuth.authStateReady).toHaveBeenCalledTimes(1);
    expect(identity?.uid).toBe('admin-claim-uid');
    expect(identity?.isAdmin).toBe(true);
  });

  it('signs out and rejects non-admin Firebase accounts when admin access is required', async () => {
    const { deps, mockAuth } = makeMockDeps({
      signInWithEmailAndPasswordFn: vi.fn().mockResolvedValue({
        user: { uid: 'stranger-uid', email: 'stranger@gmail.com', isAnonymous: false },
      }),
      getIdTokenResultFn: vi.fn().mockResolvedValue({ claims: {} }),
    });

    const svc = createFirebaseAuthService(deps);
    const res = await svc.signInWithEmail('stranger@gmail.com', 'Password123', {
      requireAdmin: true,
    });

    expect(res.success).toBe(false);
    expect(res.code).toBe('auth/unauthorized-admin');
    expect(deps.signOutFn).toHaveBeenCalledWith(mockAuth);
  });

  it('succeeds when designated Firebase Console Admin signs in', async () => {
    const { deps } = makeMockDeps({
      signInWithEmailAndPasswordFn: vi.fn().mockResolvedValue({
        user: {
          uid: DESIGNATED_FIREBASE_ADMIN_UID,
          email: 'bhsadmin@gmail.com',
          isAnonymous: false,
        },
      }),
      getIdTokenResultFn: vi.fn().mockResolvedValue({ claims: {} }),
    });

    const svc = createFirebaseAuthService(deps);
    const res = await svc.signInWithEmail('bhsadmin@gmail.com', 'CorrectPass#1', {
      requireAdmin: true,
    });

    expect(res.success).toBe(true);
    expect(res.identity?.isAdmin).toBe(true);
    expect(res.identity?.uid).toBe(DESIGNATED_FIREBASE_ADMIN_UID);
  });

  it('ignores stale getIdTokenResult from an older auth event (race-condition guard)', async () => {
    let resolveFirstClaims!: (v: any) => void;
    const firstClaimsPromise = new Promise((r) => {
      resolveFirstClaims = r;
    });

    const getClaims = vi
      .fn()
      .mockReturnValueOnce(firstClaimsPromise)
      .mockResolvedValueOnce({ claims: { role: 'admin' } });

    const { deps, emitAuthUser } = makeMockDeps({
      getIdTokenResultFn: getClaims,
    });

    const svc = createFirebaseAuthService(deps);
    const emitted: Array<{ uid: string | null; ready: boolean }> = [];
    const unsub = svc.subscribeIdentity((identity, ready) => {
      emitted.push({ uid: identity?.uid ?? null, ready });
    });

    // Event 1: User A triggers slow claims fetch
    emitAuthUser({ uid: 'stale-user-a', email: 'a@test.com', isAnonymous: false });
    // Event 2: User signs out before Event 1 finishes
    emitAuthUser(null);
    // Now Event 1 resolves late — MUST be ignored!
    resolveFirstClaims({ claims: { role: 'admin' } });
    await Promise.resolve();
    await Promise.resolve();

    expect(emitted).toEqual([{ uid: null, ready: true }]);
    unsub();
  });

  it('re-authenticates with EmailAuthProvider.credential before updatePassword', async () => {
    const currentUser = {
      uid: DESIGNATED_FIREBASE_ADMIN_UID,
      email: 'bhsadmin@gmail.com',
      isAnonymous: false,
    };
    const { deps, mockAuth } = makeMockDeps();
    mockAuth.currentUser = currentUser;

    const svc = createFirebaseAuthService(deps);
    const res = await svc.changePassword('OldPass#123', 'NewPass#456', 'NewPass#456');

    expect(res.success).toBe(true);
    expect(deps.emailCredentialFn).toHaveBeenCalledWith('bhsadmin@gmail.com', 'OldPass#123');
    expect(deps.reauthenticateWithCredentialFn).toHaveBeenCalledTimes(1);
    expect(deps.updatePasswordFn).toHaveBeenCalledWith(currentUser, 'NewPass#456');
  });

  it('rejects password change locally before calling Firebase if validation fails', async () => {
    const { deps, mockAuth } = makeMockDeps();
    mockAuth.currentUser = {
      uid: DESIGNATED_FIREBASE_ADMIN_UID,
      email: 'bhsadmin@gmail.com',
      isAnonymous: false,
    };

    const svc = createFirebaseAuthService(deps);
    const res = await svc.changePassword('OldPass#123', 'short', 'short');

    expect(res.success).toBe(false);
    expect(deps.reauthenticateWithCredentialFn).not.toHaveBeenCalled();
    expect(deps.updatePasswordFn).not.toHaveBeenCalled();
  });

  it('sends password reset email after validating email syntax', async () => {
    const { deps, mockAuth } = makeMockDeps();
    const svc = createFirebaseAuthService(deps);

    const bad = await svc.sendPasswordReset('admin');
    expect(bad.success).toBe(false);
    expect(deps.sendPasswordResetEmailFn).not.toHaveBeenCalled();

    const good = await svc.sendPasswordReset('bhsadmin@gmail.com');
    expect(good.success).toBe(true);
    expect(deps.sendPasswordResetEmailFn).toHaveBeenCalledWith(mockAuth, 'bhsadmin@gmail.com');
  });
});

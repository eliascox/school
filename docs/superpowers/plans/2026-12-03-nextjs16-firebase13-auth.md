# Next.js 16 & Firebase 13 Modular Authentication Architecture Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a production-grade, TDD-verified Firebase 13 (`^13.2.0`) authentication layer tailored for Next.js 16 (`16.2.12`) App Router with static export (`output: 'export'`), eliminating auth-persistence startup races, centralizing reactive ID-token auth state in a Next.js 16 Client Context Provider, supporting real Firebase password changes (`reauthenticateWithCredential` + `updatePassword`), and keeping all existing cross-PC live sync, Firestore RBAC rules, and Android APK (`bhs-app.apk`) flows 100% green.

**Architecture:** Decompose Firebase Auth cleanly into four single-responsibility layers grounded in Context7 official Next.js 16 (`16.2.x`) and Firebase JS SDK 13 (`13.x`) documentation:
1. **SDK Initialization & Pure Auth Core (`src/lib/firebase.ts`, `src/lib/firebaseAuthCore.ts`)**: Replace the racy `getAuth(app)` + fire-and-forget `setPersistence()` call with atomic Firebase 13 `initializeAuth(app, { popupRedirectResolver: browserPopupRedirectResolver, persistence: [indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence] })` (HMR-safe fallback to `getAuth(app)`), paired with pure, zero-side-effect identity resolution (`resolveFirebaseIdentity`), email validation (`validateFirebaseEmailInput`), password policy validation (`validateNewFirebasePassword`), and Firebase 13 error translation (`mapFirebase13AuthError`, including Email Enumeration Protection `auth/invalid-credential` and `auth/requires-recent-login`).
2. **Dependency-Injectable Auth Service (`src/services/firebaseAuthService.ts`)**: A clean modular facade (`createFirebaseAuthService(deps)` + default singleton `firebaseAuthService`) built on `auth.authStateReady()`, `onIdTokenChanged()`, `getIdTokenResult()`, `signInWithEmailAndPassword()`, `sendPasswordResetEmail()`, `reauthenticateWithCredential()` + `updatePassword()`, and `signOut()`, with stale-async sequence guards so rapid sign-in/sign-out switches never clobber live state.
3. **Next.js 16 Client Auth Context (`src/components/auth/firebaseAuthState.ts`, `src/components/auth/FirebaseAuthProvider.tsx`, `src/app/layout.tsx`)**: Follow Next.js 16's Server/Client interleaving pattern by mounting `'use client'` `<FirebaseAuthProvider>` inside the Server Component `RootLayout`, exposing `useFirebaseAuth()` with deterministic `'loading' | 'authenticated' | 'unauthenticated'` settlement via `authStateReady()` + `onIdTokenChanged()` without breaking `output: 'export'` or Android WebView bundling.
4. **Consumer Integration & Zero-Duplication Delegation (`src/services/firebaseSyncService.ts`, `src/services/teacherAuthService.ts`, `src/app/login/page.tsx`, `src/app/dashboard/layout.tsx`, `src/components/dashboard/FirebaseCloudSyncPanel.tsx`, `src/components/mobile-app/MobileAppLoginView.tsx`, `src/components/settings/SecurityAndAppearanceTabs.tsx`)**: Delegate auth calls from `firebaseSyncService` to `firebaseAuthService`, wire `useFirebaseAuth()` into login, dashboard guard, mobile app, and Cloud Sync Panel, and add a real Firebase Auth Password Update card in Settings so Admin password updates persist across every PC and device.

**Tech Stack:** Next.js `16.2.12` (App Router, `output: 'export'`, `trailingSlash: true`), React `19.2.4`, TypeScript `^5`, Firebase Modular Web SDK `^13.2.0` (`firebase/auth`), Vitest `^5.0.3` (Node test runner), PowerShell 5.1 on Windows.

**Spec:** Context7 official documentation for `/firebase/firebase-js-sdk` (v13 Modular Auth: `initializeAuth`, ordered persistence array, `auth.authStateReady()`, `onIdTokenChanged`, `getIdTokenResult`, `EmailAuthProvider.credential`, `reauthenticateWithCredential`, `updatePassword`, `sendPasswordResetEmail`) and `/vercel/next.js` (v16.2 App Router Authentication, Client Context Providers interleaved in Server Component `RootLayout`, Static Export compatibility), plus the live Firebase project `bhsedu-e0906` and existing `firestore.rules` RBAC contract (`DESIGNATED_FIREBASE_ADMIN_UID = 'sXHTp7LN7We9PxBaeCPPhcTpoXo1'`, `role === 'admin'`, `role === 'teacher'`).

**Global Constraints:**
- **TDD Iron Law:** Every production behavior MUST begin with a failing Vitest test (`RED` → verify `FAIL` → minimal `GREEN` implementation → verify `PASS` → commit).
- **Next.js 16 Static Export Compatibility:** Never add server-only Next.js `middleware.ts`, `cookies()`, or `headers()` auth dependencies that break `output: 'export'` or the bundled Android APK (`bhs-app.apk`).
- **Firestore Security Rules Protection:** Do NOT modify `firestore.rules`; the auth claims and `DESIGNATED_FIREBASE_ADMIN_UID` checks must remain 100% aligned with deployed `firestore.rules`.
- **Security Hardening:** Zero hardcoded passwords; never re-enable public unauthenticated Admin self-setup; immediately sign out any authenticated Firebase user whose UID/claims fail admin verification when admin login is requested.
- **Windows / Git Hygiene:** Use PowerShell 5.1 command chaining (`; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }`, never `&&`); never stage or commit `apps/desktop/offline_sync.db*`; never create or mutate live accounts in production Firebase (`bhsedu-e0906`) during automated tests; run Next.js builds with `$env:BUILD_STALL_TIMEOUT_MS="420000"; $env:BUILD_MAX_TIMEOUT_MS="600000"`.

**Review Focus:**
1. **Persistence Race Elimination:** `apps/web/src/lib/firebase.ts` must initialize Auth atomically via `initializeAuth` with `[indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence]` and fall back to `getAuth(app)` on HMR — pinned by `test/firebaseAuthCore.test.ts` (`initializeModularAuth` tests).
2. **Stale Async Token Resolution Race:** Rapid `onIdTokenChanged` events (e.g., User A signs out while `getIdTokenResult` for User A is still pending, or User B signs in immediately) must never emit stale User A identity — pinned by `test/firebaseAuthService.test.ts` (`ignores stale getIdTokenResult from an older auth event`).
3. **Unauthorized Account Rejection:** Signing into the Admin portal with a valid Firebase account that lacks `DESIGNATED_FIREBASE_ADMIN_UID` and lacks `role: 'admin'` custom claim MUST immediately invoke `signOut` and return `{ success: false }` — pinned by `test/firebaseAuthService.test.ts` (`signs out and rejects non-admin Firebase accounts when admin access is required`).
4. **Firebase 13 Email Enumeration Protection & Password Reauth:** `auth/invalid-credential` must map to a clear Bengali error message, and `changePassword` must re-authenticate with `EmailAuthProvider.credential` before `updatePassword` and reject weak/mismatched passwords before touching Firebase — pinned by `test/firebaseAuthCore.test.ts` and `test/firebaseAuthService.test.ts`.
5. **Deterministic Auth Settlement (No Premature Redirect Flicker):** `FirebaseAuthProvider` state transitions must remain `status: 'loading'` until `ready === true` arrives from `authStateReady()` / `onIdTokenChanged`, preventing `DashboardLayout` from redirecting a legitimately signed-in Admin to `/login` on hard reload — pinned by `test/firebaseAuthState.test.ts`.

---

### Task 1: Firebase 13 Modular Auth Init & Pure Auth Core (`firebaseAuthCore.ts` + `firebase.ts`)

**Files:**
- Create: `apps/web/src/lib/firebaseAuthCore.ts`
- Modify: `apps/web/src/lib/firebase.ts`
- Test: `apps/web/test/firebaseAuthCore.test.ts`

**Interfaces:**
- Consumes: `firebase/auth` (`Auth`, `FirebaseApp`, `initializeAuth`, `getAuth`, `browserPopupRedirectResolver`, `indexedDBLocalPersistence`, `browserLocalPersistence`, `browserSessionPersistence`).
- Produces:
  - `DESIGNATED_FIREBASE_ADMIN_UID: string`
  - `FirebaseAuthRole = 'admin' | 'teacher' | 'unauthorized'` (anonymous/signed-out users resolve to `null`)
  - `FirebaseAuthIdentity` (`uid`, `email`, `displayName`, `emailVerified`, `role`, `teacherId`, `isAdmin`, `isTeacher`, `claims`)
  - `resolveFirebaseIdentity(user, claims): FirebaseAuthIdentity | null`
  - `validateFirebaseEmailInput(rawEmail): { valid: boolean; normalizedEmail: string; error?: string }`
  - `validateNewFirebasePassword(currentPassword, newPassword, confirmPassword): { valid: boolean; error?: string }`
  - `mapFirebase13AuthError(error): string`
  - `initializeModularAuth(app, deps): Auth` (used by `src/lib/firebase.ts` so browser init + HMR fallback + Node/SSR fallback are 100% unit-testable)

- [ ] **Step 1: Write the failing unit tests for `firebaseAuthCore.ts`**

Create `apps/web/test/firebaseAuthCore.test.ts`:

```ts
import { describe, it, expect, vi } from 'vitest';
import {
  DESIGNATED_FIREBASE_ADMIN_UID,
  resolveFirebaseIdentity,
  validateFirebaseEmailInput,
  validateNewFirebasePassword,
  mapFirebase13AuthError,
  initializeModularAuth,
} from '../src/lib/firebaseAuthCore';

describe('firebaseAuthCore — Firebase 13 Modular Auth Pure Logic', () => {
  describe('resolveFirebaseIdentity', () => {
    it('returns null for null or anonymous users', () => {
      expect(resolveFirebaseIdentity(null, null)).toBeNull();
      expect(
        resolveFirebaseIdentity(
          { uid: 'anon-1', email: null, isAnonymous: true },
          {}
        )
      ).toBeNull();
    });

    it('recognizes DESIGNATED_FIREBASE_ADMIN_UID as verified admin even without custom claims', () => {
      const identity = resolveFirebaseIdentity(
        {
          uid: DESIGNATED_FIREBASE_ADMIN_UID,
          email: 'headmaster@bhsedu.org',
          displayName: 'Headmaster',
          emailVerified: true,
          isAnonymous: false,
        },
        {}
      );
      expect(identity).not.toBeNull();
      expect(identity?.role).toBe('admin');
      expect(identity?.isAdmin).toBe(true);
      expect(identity?.isTeacher).toBe(false);
    });

    it('recognizes custom claim role=admin and role=teacher', () => {
      const adminId = resolveFirebaseIdentity(
        { uid: 'custom-admin-uid', email: 'admin2@bhsedu.org', isAnonymous: false },
        { role: 'admin' }
      );
      expect(adminId?.role).toBe('admin');
      expect(adminId?.isAdmin).toBe(true);

      const teacherId = resolveFirebaseIdentity(
        { uid: 'teacher-uid-1', email: 'teacher@bhsedu.org', isAnonymous: false },
        { role: 'teacher', teacherId: 'T-104' }
      );
      expect(teacherId?.role).toBe('teacher');
      expect(teacherId?.isTeacher).toBe(true);
      expect(teacherId?.isAdmin).toBe(false);
      expect(teacherId?.teacherId).toBe('T-104');
    });

    it('marks non-admin, non-teacher authenticated users as unauthorized', () => {
      const identity = resolveFirebaseIdentity(
        { uid: 'random-user-uid', email: 'stranger@gmail.com', isAnonymous: false },
        {}
      );
      expect(identity?.role).toBe('unauthorized');
      expect(identity?.isAdmin).toBe(false);
      expect(identity?.isTeacher).toBe(false);
    });
  });

  describe('validateFirebaseEmailInput', () => {
    it('rejects empty string and autofilled local "admin" identifier', () => {
      expect(validateFirebaseEmailInput('').valid).toBe(false);
      expect(validateFirebaseEmailInput('admin').valid).toBe(false);
      expect(validateFirebaseEmailInput('admin@localhost').valid).toBe(false);
    });

    it('normalizes and accepts valid Firebase admin email addresses', () => {
      const res = validateFirebaseEmailInput('  Admin@BhsEdu.org  ');
      expect(res.valid).toBe(true);
      expect(res.normalizedEmail).toBe('admin@bhsedu.org');
    });
  });

  describe('validateNewFirebasePassword', () => {
    it('rejects empty current password, short new password, mismatch, or identical password', () => {
      expect(validateNewFirebasePassword('', 'StrongPass123', 'StrongPass123').valid).toBe(false);
      expect(validateNewFirebasePassword('OldPass123', '12345', '12345').valid).toBe(false);
      expect(validateNewFirebasePassword('OldPass123', 'StrongPass123', 'Mismatch123').valid).toBe(false);
      expect(validateNewFirebasePassword('SamePass123', 'SamePass123', 'SamePass123').valid).toBe(false);
    });

    it('accepts strong matching new password different from current password', () => {
      const res = validateNewFirebasePassword('OldPass123', 'NewStrong#2026', 'NewStrong#2026');
      expect(res.valid).toBe(true);
      expect(res.error).toBeUndefined();
    });
  });

  describe('mapFirebase13AuthError', () => {
    it('maps Firebase 13 auth/invalid-credential (Email Enumeration Protection) and auth/requires-recent-login cleanly', () => {
      const invalidMsg = mapFirebase13AuthError({ code: 'auth/invalid-credential' });
      expect(invalidMsg).toContain('ইমেইল');
      expect(invalidMsg).toContain('পাসওয়ার্ড');

      const reauthMsg = mapFirebase13AuthError({ code: 'auth/requires-recent-login' });
      expect(reauthMsg).toContain('পুনরায় লগইন');

      const networkMsg = mapFirebase13AuthError({ code: 'auth/network-request-failed' });
      expect(networkMsg).toContain('ইন্টারনেট');

      const throttledMsg = mapFirebase13AuthError({ code: 'auth/too-many-requests' });
      expect(throttledMsg).toContain('অপেক্ষা');
    });
  });

  describe('initializeModularAuth', () => {
    it('uses initializeAuth with ordered persistence array in browser environments', () => {
      const fakeApp = { name: '[DEFAULT]' } as any;
      const fakeAuth = { name: 'initialized-auth' } as any;
      const p1 = { type: 'INDEXEDDB' } as any;
      const p2 = { type: 'LOCAL' } as any;
      const p3 = { type: 'SESSION' } as any;
      const resolver = { type: 'POPUP' } as any;

      const initFn = vi.fn().mockReturnValue(fakeAuth);
      const getFn = vi.fn();

      const result = initializeModularAuth(fakeApp, {
        isBrowser: true,
        initializeAuthFn: initFn,
        getAuthFn: getFn,
        popupRedirectResolver: resolver,
        persistenceOrder: [p1, p2, p3],
      });

      expect(result).toBe(fakeAuth);
      expect(initFn).toHaveBeenCalledTimes(1);
      expect(initFn).toHaveBeenCalledWith(fakeApp, {
        popupRedirectResolver: resolver,
        persistence: [p1, p2, p3],
      });
      expect(getFn).not.toHaveBeenCalled();
    });

    it('falls back to getAuth(app) when initializeAuth throws auth/already-initialized (HMR)', () => {
      const fakeApp = { name: '[DEFAULT]' } as any;
      const existingAuth = { name: 'existing-auth' } as any;
      const initFn = vi.fn().mockImplementation(() => {
        throw { code: 'auth/already-initialized' };
      });
      const getFn = vi.fn().mockReturnValue(existingAuth);

      const result = initializeModularAuth(fakeApp, {
        isBrowser: true,
        initializeAuthFn: initFn,
        getAuthFn: getFn,
        popupRedirectResolver: {} as any,
        persistenceOrder: [],
      });

      expect(result).toBe(existingAuth);
      expect(getFn).toHaveBeenCalledWith(fakeApp);
    });

    it('uses getAuth(app) directly on SSR/Node without browser persistence', () => {
      const fakeApp = { name: '[DEFAULT]' } as any;
      const ssrAuth = { name: 'ssr-auth' } as any;
      const initFn = vi.fn();
      const getFn = vi.fn().mockReturnValue(ssrAuth);

      const result = initializeModularAuth(fakeApp, {
        isBrowser: false,
        initializeAuthFn: initFn,
        getAuthFn: getFn,
        popupRedirectResolver: {} as any,
        persistenceOrder: [],
      });

      expect(result).toBe(ssrAuth);
      expect(initFn).not.toHaveBeenCalled();
      expect(getFn).toHaveBeenCalledWith(fakeApp);
    });
  });
});
```

- [ ] **Step 2: Run test to verify it fails (`RED`)**

Run:
```powershell
Set-Location "C:\Users\QC\.gemini\antigravity\scratch\school-management-system\apps\web"; npx vitest run test/firebaseAuthCore.test.ts
```
Expected: FAIL with module-not-found error (`Cannot find module '../src/lib/firebaseAuthCore'`).

- [ ] **Step 3: Implement `apps/web/src/lib/firebaseAuthCore.ts` and update `apps/web/src/lib/firebase.ts`**

Create `apps/web/src/lib/firebaseAuthCore.ts`:

```ts
import type { FirebaseApp } from 'firebase/app';
import type { Auth, Persistence, PopupRedirectResolver } from 'firebase/auth';

/**
 * Primary Firebase Console Admin UID synchronized with deployed `firestore.rules` `isAdmin()`.
 */
export const DESIGNATED_FIREBASE_ADMIN_UID = 'sXHTp7LN7We9PxBaeCPPhcTpoXo1';

export type FirebaseAuthRole = 'admin' | 'teacher' | 'unauthorized';

export interface MinimalFirebaseUser {
  uid: string;
  email: string | null;
  displayName?: string | null;
  emailVerified?: boolean;
  isAnonymous?: boolean;
}

export interface FirebaseAuthIdentity {
  uid: string;
  email: string | null;
  displayName: string | null;
  emailVerified: boolean;
  role: FirebaseAuthRole;
  teacherId: string | null;
  isAdmin: boolean;
  isTeacher: boolean;
  claims: Record<string, unknown>;
}

export interface EmailValidationResult {
  valid: boolean;
  normalizedEmail: string;
  error?: string;
}

export interface PasswordChangeValidationResult {
  valid: boolean;
  error?: string;
}

export interface InitializeModularAuthDeps {
  isBrowser: boolean;
  initializeAuthFn: (
    app: FirebaseApp,
    deps: {
      popupRedirectResolver?: PopupRedirectResolver;
      persistence?: Persistence | Persistence[];
    }
  ) => Auth;
  getAuthFn: (app: FirebaseApp) => Auth;
  popupRedirectResolver?: PopupRedirectResolver;
  persistenceOrder: Persistence[];
}

export function initializeModularAuth(
  app: FirebaseApp,
  deps: InitializeModularAuthDeps
): Auth {
  if (!deps.isBrowser) {
    return deps.getAuthFn(app);
  }
  try {
    return deps.initializeAuthFn(app, {
      popupRedirectResolver: deps.popupRedirectResolver,
      persistence: deps.persistenceOrder,
    });
  } catch {
    return deps.getAuthFn(app);
  }
}

export function resolveFirebaseIdentity(
  user: MinimalFirebaseUser | null | undefined,
  claims: Record<string, unknown> | null | undefined
): FirebaseAuthIdentity | null {
  if (!user || user.isAnonymous || !user.uid) {
    return null;
  }

  const safeClaims: Record<string, unknown> = claims && typeof claims === 'object' ? { ...claims } : {};
  const claimRole = typeof safeClaims.role === 'string' ? safeClaims.role : '';
  const teacherId =
    typeof safeClaims.teacherId === 'string' && safeClaims.teacherId.trim()
      ? safeClaims.teacherId.trim()
      : null;

  const isAdmin =
    user.uid === DESIGNATED_FIREBASE_ADMIN_UID || claimRole === 'admin';
  const isTeacher = !isAdmin && claimRole === 'teacher';
  const role: FirebaseAuthRole = isAdmin
    ? 'admin'
    : isTeacher
      ? 'teacher'
      : 'unauthorized';

  return {
    uid: user.uid,
    email: user.email ? user.email.trim().toLowerCase() : null,
    displayName: user.displayName || null,
    emailVerified: Boolean(user.emailVerified),
    role,
    teacherId,
    isAdmin,
    isTeacher,
    claims: safeClaims,
  };
}

export function validateFirebaseEmailInput(rawEmail: string): EmailValidationResult {
  const normalizedEmail = (rawEmail || '').trim().toLowerCase();
  if (!normalizedEmail) {
    return {
      valid: false,
      normalizedEmail: '',
      error: 'অনুগ্রহ করে আপনার নিবন্ধিত Firebase ইমেইল লিখুন।',
    };
  }
  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  if (!emailPattern.test(normalizedEmail)) {
    return {
      valid: false,
      normalizedEmail,
      error:
        'সঠিক Firebase ইমেইল দিন (যেমন: yourname@gmail.com)। লোকাল "admin" আইডি এখানে ব্যবহারযোগ্য নয়।',
    };
  }
  return { valid: true, normalizedEmail };
}

export function validateNewFirebasePassword(
  currentPassword: string,
  newPassword: string,
  confirmPassword: string
): PasswordChangeValidationResult {
  if (!currentPassword || !currentPassword.trim()) {
    return { valid: false, error: 'বর্তমান Firebase পাসওয়ার্ড লিখুন।' };
  }
  if (!newPassword || newPassword.length < 8) {
    return {
      valid: false,
      error: 'নতুন পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে।',
    };
  }
  if (newPassword !== confirmPassword) {
    return {
      valid: false,
      error: 'নতুন পাসওয়ার্ড ও নিশ্চিতকরণ পাসওয়ার্ড মিলছে না।',
    };
  }
  if (newPassword === currentPassword) {
    return {
      valid: false,
      error: 'নতুন পাসওয়ার্ডটি বর্তমান পাসওয়ার্ডের চেয়ে ভিন্ন হতে হবে।',
    };
  }
  return { valid: true };
}

export function mapFirebase13AuthError(error: unknown): string {
  const errObj = error as { code?: string; message?: string } | null | undefined;
  const code = typeof errObj?.code === 'string' ? errObj.code : '';
  const msg = typeof errObj?.message === 'string' ? errObj.message : '';

  if (
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found'
  ) {
    return 'ভুল Firebase ইমেইল অথবা পাসওয়ার্ড। অনুগ্রহ করে সঠিক তথ্য দিয়ে আবার চেষ্টা করুন।';
  }
  if (code === 'auth/invalid-email') {
    return 'সঠিক Firebase ইমেইল ঠিকানা লিখুন।';
  }
  if (code === 'auth/user-disabled') {
    return 'এই Firebase অ্যাকাউন্টটি নিষ্ক্রিয় করা আছে। Firebase Console থেকে সক্রিয় করুন।';
  }
  if (code === 'auth/too-many-requests') {
    return 'অতিরিক্ত ভুল চেষ্টার কারণে সাময়িকভাবে ব্লক করা হয়েছে। কিছুক্ষণ অপেক্ষা করে আবার চেষ্টা করুন।';
  }
  if (code === 'auth/network-request-failed') {
    return 'ইন্টারনেট সংযোগ পাওয়া যায়নি। নেটওয়ার্ক চালু করে আবার চেষ্টা করুন।';
  }
  if (code === 'auth/requires-recent-login') {
    return 'নিরাপত্তার কারণে পাসওয়ার্ড পরিবর্তনের আগে অনুগ্রহ করে পুনরায় লগইন করুন।';
  }
  if (code === 'auth/weak-password') {
    return 'পাসওয়ার্ডটি যথেষ্ট শক্তিশালী নয়। কমপক্ষে ৮ অক্ষরের শক্তিশালী পাসওয়ার্ড দিন।';
  }
  if (code === 'auth/operation-not-allowed') {
    return 'Firebase Console-এ Email/Password Sign-In চালু নেই। Authentication → Sign-in method থেকে চালু করুন।';
  }
  return msg || 'Firebase Authentication সম্পন্ন করা যায়নি।';
}
```

Modify `apps/web/src/lib/firebase.ts` lines 14–20 and lines 100–104 to use Firebase 13 atomic `initializeAuth` via `initializeModularAuth`:
- Import `initializeAuth`, `getAuth`, `Auth`, `browserPopupRedirectResolver`, `indexedDBLocalPersistence`, `browserLocalPersistence`, `browserSessionPersistence` from `'firebase/auth'`.
- Import `initializeModularAuth` from `'./firebaseAuthCore'`.
- Replace lines 100–103 (`auth = getAuth(app); if (typeof window !== 'undefined' && auth) { setPersistence... }`) with:
```ts
    auth = initializeModularAuth(app, {
      isBrowser: typeof window !== 'undefined',
      initializeAuthFn: initializeAuth,
      getAuthFn: getAuth,
      popupRedirectResolver: browserPopupRedirectResolver,
      persistenceOrder: [
        indexedDBLocalPersistence,
        browserLocalPersistence,
        browserSessionPersistence,
      ],
    });
```

- [ ] **Step 4: Run test to verify it passes (`GREEN`)**

Run:
```powershell
Set-Location "C:\Users\QC\.gemini\antigravity\scratch\school-management-system\apps\web"; npx vitest run test/firebaseAuthCore.test.ts test/firebaseSyncService.test.ts
```
Expected: All tests in both files PASS.

- [ ] **Step 5: Commit Task 1**

Run:
```powershell
Set-Location "C:\Users\QC\.gemini\antigravity\scratch\school-management-system"; git add apps/web/src/lib/firebaseAuthCore.ts apps/web/src/lib/firebase.ts apps/web/test/firebaseAuthCore.test.ts; git commit -m "feat(auth): add Firebase 13 modular auth initialization and pure auth core"
```

---

### Task 2: Dependency-Injectable Firebase 13 Auth Service (`firebaseAuthService.ts`)

**Files:**
- Create: `apps/web/src/services/firebaseAuthService.ts`
- Test: `apps/web/test/firebaseAuthService.test.ts`

**Interfaces:**
- Consumes: `src/lib/firebase.ts` (`auth`), `src/lib/firebaseAuthCore.ts` (`FirebaseAuthIdentity`, `resolveFirebaseIdentity`, `validateFirebaseEmailInput`, `validateNewFirebasePassword`, `mapFirebase13AuthError`), and `firebase/auth` (`onIdTokenChanged`, `getIdTokenResult`, `signInWithEmailAndPassword`, `sendPasswordResetEmail`, `EmailAuthProvider`, `reauthenticateWithCredential`, `updatePassword`, `signOut`).
- Produces:
  - `FirebaseAuthOperationResult` (`{ success: boolean; message: string; identity?: FirebaseAuthIdentity | null; code?: string }`)
  - `FirebaseAuthService` interface + `createFirebaseAuthService(deps)` factory + default singleton `firebaseAuthService`:
    - `waitUntilReady(timeoutMs?: number): Promise<FirebaseAuthIdentity | null>`
    - `getCurrentIdentity(forceRefresh?: boolean): Promise<FirebaseAuthIdentity | null>`
    - `subscribeIdentity(listener: (identity: FirebaseAuthIdentity | null, ready: boolean) => void): () => void`
    - `signInWithEmail(email: string, password: string, options?: { requireAdmin?: boolean }): Promise<FirebaseAuthOperationResult>`
    - `sendPasswordReset(email: string): Promise<FirebaseAuthOperationResult>`
    - `changePassword(currentPassword: string, newPassword: string, confirmPassword: string): Promise<FirebaseAuthOperationResult>`
    - `refreshClaims(): Promise<FirebaseAuthIdentity | null>`
    - `signOutUser(): Promise<void>`

- [ ] **Step 1: Write the failing unit tests for `firebaseAuthService.ts`**

Create `apps/web/test/firebaseAuthService.test.ts`:

```ts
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
```

- [ ] **Step 2: Run test to verify it fails (`RED`)**

Run:
```powershell
Set-Location "C:\Users\QC\.gemini\antigravity\scratch\school-management-system\apps\web"; npx vitest run test/firebaseAuthService.test.ts
```
Expected: FAIL (`Cannot find module '../src/services/firebaseAuthService'`).

- [ ] **Step 3: Implement `apps/web/src/services/firebaseAuthService.ts`**

Create `apps/web/src/services/firebaseAuthService.ts`:

```ts
import {
  EmailAuthProvider,
  getIdTokenResult,
  onIdTokenChanged,
  reauthenticateWithCredential,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updatePassword,
  type Auth,
  type AuthCredential,
  type User,
} from 'firebase/auth';
import { auth as defaultAuth } from '@/lib/firebase';
import {
  mapFirebase13AuthError,
  resolveFirebaseIdentity,
  validateFirebaseEmailInput,
  validateNewFirebasePassword,
  type FirebaseAuthIdentity,
} from '@/lib/firebaseAuthCore';

export interface FirebaseAuthOperationResult {
  success: boolean;
  message: string;
  identity?: FirebaseAuthIdentity | null;
  code?: string;
}

export interface FirebaseAuthDeps {
  getAuthInstance: () => Auth | null;
  onIdTokenChangedFn: (
    auth: Auth,
    cb: (user: User | null) => void
  ) => () => void;
  getIdTokenResultFn: (
    user: User,
    forceRefresh?: boolean
  ) => Promise<{ claims: Record<string, unknown> }>;
  signInWithEmailAndPasswordFn: (
    auth: Auth,
    email: string,
    password: string
  ) => Promise<{ user: User }>;
  sendPasswordResetEmailFn: (auth: Auth, email: string) => Promise<void>;
  emailCredentialFn: (email: string, password: string) => AuthCredential;
  reauthenticateWithCredentialFn: (
    user: User,
    credential: AuthCredential
  ) => Promise<unknown>;
  updatePasswordFn: (user: User, newPassword: string) => Promise<void>;
  signOutFn: (auth: Auth) => Promise<void>;
}

export interface FirebaseAuthService {
  waitUntilReady(timeoutMs?: number): Promise<FirebaseAuthIdentity | null>;
  getCurrentIdentity(forceRefresh?: boolean): Promise<FirebaseAuthIdentity | null>;
  subscribeIdentity(
    listener: (identity: FirebaseAuthIdentity | null, ready: boolean) => void
  ): () => void;
  signInWithEmail(
    email: string,
    password: string,
    options?: { requireAdmin?: boolean }
  ): Promise<FirebaseAuthOperationResult>;
  sendPasswordReset(email: string): Promise<FirebaseAuthOperationResult>;
  changePassword(
    currentPassword: string,
    newPassword: string,
    confirmPassword: string
  ): Promise<FirebaseAuthOperationResult>;
  refreshClaims(): Promise<FirebaseAuthIdentity | null>;
  signOutUser(): Promise<void>;
}

async function resolveUserIdentity(
  user: User | null,
  deps: FirebaseAuthDeps,
  forceRefresh = false
): Promise<FirebaseAuthIdentity | null> {
  if (!user || user.isAnonymous) return null;
  try {
    const tokenRes = await deps.getIdTokenResultFn(user, forceRefresh);
    return resolveFirebaseIdentity(user, tokenRes?.claims ?? {});
  } catch {
    return resolveFirebaseIdentity(user, {});
  }
}

export function createFirebaseAuthService(
  deps: FirebaseAuthDeps
): FirebaseAuthService {
  const waitUntilReady = async (
    timeoutMs = 5000
  ): Promise<FirebaseAuthIdentity | null> => {
    const authInstance = deps.getAuthInstance();
    if (!authInstance) return null;

    if (typeof authInstance.authStateReady === 'function') {
      await Promise.race([
        authInstance.authStateReady().catch(() => undefined),
        new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
      ]);
    }
    return resolveUserIdentity(authInstance.currentUser, deps, false);
  };

  const getCurrentIdentity = async (
    forceRefresh = false
  ): Promise<FirebaseAuthIdentity | null> => {
    const authInstance = deps.getAuthInstance();
    if (!authInstance || !authInstance.currentUser) return null;
    return resolveUserIdentity(authInstance.currentUser, deps, forceRefresh);
  };

  const subscribeIdentity = (
    listener: (identity: FirebaseAuthIdentity | null, ready: boolean) => void
  ): (() => void) => {
    const authInstance = deps.getAuthInstance();
    if (!authInstance) {
      listener(null, true);
      return () => {};
    }

    let sequence = 0;
    let active = true;

    const unsubscribe = deps.onIdTokenChangedFn(authInstance, (user) => {
      const eventSeq = ++sequence;
      if (!user || user.isAnonymous) {
        if (active) listener(null, true);
        return;
      }

      resolveUserIdentity(user, deps, false)
        .then((identity) => {
          if (!active || eventSeq !== sequence) return;
          listener(identity, true);
        })
        .catch(() => {
          if (!active || eventSeq !== sequence) return;
          listener(null, true);
        });
    });

    return () => {
      active = false;
      unsubscribe();
    };
  };

  const signInWithEmail = async (
    email: string,
    password: string,
    options?: { requireAdmin?: boolean }
  ): Promise<FirebaseAuthOperationResult> => {
    const authInstance = deps.getAuthInstance();
    if (!authInstance) {
      return {
        success: false,
        code: 'auth/not-initialized',
        message: 'Firebase Auth সক্রিয় নয়। কনফিগারেশন যাচাই করুন।',
      };
    }

    const emailCheck = validateFirebaseEmailInput(email);
    if (!emailCheck.valid) {
      return {
        success: false,
        code: 'auth/invalid-email',
        message: emailCheck.error || 'সঠিক Firebase ইমেইল লিখুন।',
      };
    }

    if (!password) {
      return {
        success: false,
        code: 'auth/missing-password',
        message: 'অনুগ্রহ করে Firebase পাসওয়ার্ড লিখুন।',
      };
    }

    try {
      const cred = await deps.signInWithEmailAndPasswordFn(
        authInstance,
        emailCheck.normalizedEmail,
        password
      );
      const identity = await resolveUserIdentity(cred.user, deps, true);
      if (options?.requireAdmin && !identity?.isAdmin) {
        await deps.signOutFn(authInstance).catch(() => {});
        return {
          success: false,
          code: 'auth/unauthorized-admin',
          identity: null,
          message:
            'এই Firebase অ্যাকাউন্টটিতে অ্যাডমিন অনুমতি নেই। অনুগ্রহ করে অনুমোদিত প্রধান শিক্ষক / অ্যাডমিন ইমেইল দিয়ে লগইন করুন।',
        };
      }
      return {
        success: true,
        identity,
        message: `Firebase ক্লাউডে সফলভাবে সাইন-ইন সম্পন্ন হয়েছে (${identity?.email || emailCheck.normalizedEmail})।`,
      };
    } catch (error: unknown) {
      const code =
        typeof (error as { code?: unknown })?.code === 'string'
          ? (error as { code: string }).code
          : 'auth/unknown';
      return {
        success: false,
        code,
        identity: null,
        message: mapFirebase13AuthError(error),
      };
    }
  };

  const sendPasswordReset = async (
    email: string
  ): Promise<FirebaseAuthOperationResult> => {
    const authInstance = deps.getAuthInstance();
    if (!authInstance) {
      return {
        success: false,
        code: 'auth/not-initialized',
        message: 'Firebase Auth সক্রিয় নয়।',
      };
    }

    const emailCheck = validateFirebaseEmailInput(email);
    if (!emailCheck.valid) {
      return {
        success: false,
        code: 'auth/invalid-email',
        message: emailCheck.error || 'সঠিক Firebase ইমেইল লিখুন।',
      };
    }

    try {
      await deps.sendPasswordResetEmailFn(authInstance, emailCheck.normalizedEmail);
      return {
        success: true,
        message: `${emailCheck.normalizedEmail} ঠিকানায় পাসওয়ার্ড রিসেট লিংক পাঠানো হয়েছে। ইনবক্স বা স্প্যাম ফোল্ডার চেক করুন।`,
      };
    } catch (error: unknown) {
      const code =
        typeof (error as { code?: unknown })?.code === 'string'
          ? (error as { code: string }).code
          : 'auth/unknown';
      return {
        success: false,
        code,
        message: mapFirebase13AuthError(error),
      };
    }
  };

  const changePassword = async (
    currentPassword: string,
    newPassword: string,
    confirmPassword: string
  ): Promise<FirebaseAuthOperationResult> => {
    const validation = validateNewFirebasePassword(
      currentPassword,
      newPassword,
      confirmPassword
    );
    if (!validation.valid) {
      return {
        success: false,
        code: 'auth/validation-failed',
        message: validation.error || 'পাসওয়ার্ড তথ্য সঠিক নয়।',
      };
    }

    const authInstance = deps.getAuthInstance();
    const user = authInstance?.currentUser;
    if (!authInstance || !user || !user.email) {
      return {
        success: false,
        code: 'auth/no-current-user',
        message: 'পাসওয়ার্ড পরিবর্তন করতে আগে আপনার Firebase অ্যাডমিন ইমেইল দিয়ে লগইন করুন।',
      };
    }

    try {
      const credential = deps.emailCredentialFn(user.email, currentPassword);
      await deps.reauthenticateWithCredentialFn(user, credential);
      await deps.updatePasswordFn(user, newPassword);
      return {
        success: true,
        message:
          'Firebase ক্লাউড পাসওয়ার্ড সফলভাবে আপডেট হয়েছে! এখন থেকে সব ডিভাইসে এই নতুন পাসওয়ার্ড দিয়ে লগইন করতে পারবেন।',
      };
    } catch (error: unknown) {
      const code =
        typeof (error as { code?: unknown })?.code === 'string'
          ? (error as { code: string }).code
          : 'auth/unknown';
      return {
        success: false,
        code,
        message: mapFirebase13AuthError(error),
      };
    }
  };

  const refreshClaims = async (): Promise<FirebaseAuthIdentity | null> => {
    return getCurrentIdentity(true);
  };

  const signOutUser = async (): Promise<void> => {
    const authInstance = deps.getAuthInstance();
    if (!authInstance) return;
    await deps.signOutFn(authInstance);
  };

  return {
    waitUntilReady,
    getCurrentIdentity,
    subscribeIdentity,
    signInWithEmail,
    sendPasswordReset,
    changePassword,
    refreshClaims,
    signOutUser,
  };
}

export const firebaseAuthService: FirebaseAuthService = createFirebaseAuthService({
  getAuthInstance: () => defaultAuth,
  onIdTokenChangedFn: (authInstance, cb) => onIdTokenChanged(authInstance, cb),
  getIdTokenResultFn: (user, forceRefresh) => getIdTokenResult(user, forceRefresh),
  signInWithEmailAndPasswordFn: (authInstance, email, password) =>
    signInWithEmailAndPassword(authInstance, email, password),
  sendPasswordResetEmailFn: (authInstance, email) =>
    sendPasswordResetEmail(authInstance, email),
  emailCredentialFn: (email, password) =>
    EmailAuthProvider.credential(email, password),
  reauthenticateWithCredentialFn: (user, credential) =>
    reauthenticateWithCredential(user, credential),
  updatePasswordFn: (user, newPassword) => updatePassword(user, newPassword),
  signOutFn: (authInstance) => signOut(authInstance),
});
```

- [ ] **Step 4: Run test to verify it passes (`GREEN`)**

Run:
```powershell
Set-Location "C:\Users\QC\.gemini\antigravity\scratch\school-management-system\apps\web"; npx vitest run test/firebaseAuthService.test.ts
```
Expected: All 7 tests PASS.

- [ ] **Step 5: Commit Task 2**

Run:
```powershell
Set-Location "C:\Users\QC\.gemini\antigravity\scratch\school-management-system"; git add apps/web/src/services/firebaseAuthService.ts apps/web/test/firebaseAuthService.test.ts; git commit -m "feat(auth): implement dependency-injectable Firebase 13 auth service with TDD"
```

---

### Task 3: Next.js 16 Client Auth Context Provider (`firebaseAuthState.ts` + `FirebaseAuthProvider.tsx` + `layout.tsx`)

**Files:**
- Create: `apps/web/src/components/auth/firebaseAuthState.ts`
- Create: `apps/web/src/components/auth/FirebaseAuthProvider.tsx`
- Modify: `apps/web/src/app/layout.tsx`
- Test: `apps/web/test/firebaseAuthState.test.ts`

**Interfaces:**
- Consumes: `src/services/firebaseAuthService.ts` (`firebaseAuthService`, `FirebaseAuthOperationResult`), `src/lib/firebaseAuthCore.ts` (`FirebaseAuthIdentity`).
- Produces:
  - `FirebaseAuthStatus = 'loading' | 'authenticated' | 'unauthenticated'`
  - `FirebaseAuthStateSnapshot` (`status`, `ready`, `identity`, `isAdmin`, `isTeacher`)
  - `deriveFirebaseAuthState(identity, ready): FirebaseAuthStateSnapshot`
  - `FirebaseAuthProvider` (`'use client'` React 19 Context Provider mounted in Next.js 16 Server Component `RootLayout`)
  - `useFirebaseAuth()` hook returning `{ ...snapshot, signIn, signOut, sendPasswordReset, changePassword, refreshClaims }`

- [ ] **Step 1: Write the failing unit tests for Next.js 16 Auth Provider state machine**

Create `apps/web/test/firebaseAuthState.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import {
  INITIAL_FIREBASE_AUTH_STATE,
  deriveFirebaseAuthState,
} from '../src/components/auth/firebaseAuthState';
import { DESIGNATED_FIREBASE_ADMIN_UID } from '../src/lib/firebaseAuthCore';

describe('firebaseAuthState — Deterministic Next.js 16 Provider State', () => {
  it('starts in loading state so guards never prematurely redirect before authStateReady', () => {
    expect(INITIAL_FIREBASE_AUTH_STATE.status).toBe('loading');
    expect(INITIAL_FIREBASE_AUTH_STATE.ready).toBe(false);
    expect(INITIAL_FIREBASE_AUTH_STATE.identity).toBeNull();
    expect(INITIAL_FIREBASE_AUTH_STATE.isAdmin).toBe(false);
  });

  it('stays loading when ready is false even if identity is null', () => {
    const state = deriveFirebaseAuthState(null, false);
    expect(state.status).toBe('loading');
    expect(state.ready).toBe(false);
  });

  it('transitions to unauthenticated when ready is true and identity is null', () => {
    const state = deriveFirebaseAuthState(null, true);
    expect(state.status).toBe('unauthenticated');
    expect(state.ready).toBe(true);
    expect(state.isAdmin).toBe(false);
    expect(state.isTeacher).toBe(false);
  });

  it('transitions to authenticated with isAdmin=true for verified admin identity', () => {
    const state = deriveFirebaseAuthState(
      {
        uid: DESIGNATED_FIREBASE_ADMIN_UID,
        email: 'head@bhsedu.org',
        displayName: 'Admin',
        emailVerified: true,
        role: 'admin',
        teacherId: null,
        isAdmin: true,
        isTeacher: false,
        claims: {},
      },
      true
    );

    expect(state.status).toBe('authenticated');
    expect(state.ready).toBe(true);
    expect(state.isAdmin).toBe(true);
    expect(state.isTeacher).toBe(false);
    expect(state.identity?.email).toBe('head@bhsedu.org');
  });
});
```

- [ ] **Step 2: Run test to verify it fails (`RED`)**

Run:
```powershell
Set-Location "C:\Users\QC\.gemini\antigravity\scratch\school-management-system\apps\web"; npx vitest run test/firebaseAuthState.test.ts
```
Expected: FAIL (`Cannot find module '../src/components/auth/firebaseAuthState'`).

- [ ] **Step 3: Implement `firebaseAuthState.ts`, `FirebaseAuthProvider.tsx`, and wire into `apps/web/src/app/layout.tsx`**

Create `apps/web/src/components/auth/firebaseAuthState.ts`:

```ts
import type { FirebaseAuthIdentity } from '@/lib/firebaseAuthCore';

export type FirebaseAuthStatus = 'loading' | 'authenticated' | 'unauthenticated';

export interface FirebaseAuthStateSnapshot {
  status: FirebaseAuthStatus;
  ready: boolean;
  identity: FirebaseAuthIdentity | null;
  isAdmin: boolean;
  isTeacher: boolean;
}

export const INITIAL_FIREBASE_AUTH_STATE: FirebaseAuthStateSnapshot = {
  status: 'loading',
  ready: false,
  identity: null,
  isAdmin: false,
  isTeacher: false,
};

export function deriveFirebaseAuthState(
  identity: FirebaseAuthIdentity | null,
  ready: boolean
): FirebaseAuthStateSnapshot {
  if (!ready) {
    return {
      status: 'loading',
      ready: false,
      identity,
      isAdmin: Boolean(identity?.isAdmin),
      isTeacher: Boolean(identity?.isTeacher),
    };
  }
  if (!identity) {
    return {
      status: 'unauthenticated',
      ready: true,
      identity: null,
      isAdmin: false,
      isTeacher: false,
    };
  }
  return {
    status: 'authenticated',
    ready: true,
    identity,
    isAdmin: identity.isAdmin,
    isTeacher: identity.isTeacher,
  };
}
```

Create `apps/web/src/components/auth/FirebaseAuthProvider.tsx`:

```tsx
'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  firebaseAuthService,
  type FirebaseAuthOperationResult,
} from '@/services/firebaseAuthService';
import type { FirebaseAuthIdentity } from '@/lib/firebaseAuthCore';
import {
  deriveFirebaseAuthState,
  INITIAL_FIREBASE_AUTH_STATE,
  type FirebaseAuthStateSnapshot,
} from './firebaseAuthState';

export interface FirebaseAuthContextValue extends FirebaseAuthStateSnapshot {
  signIn: (
    email: string,
    password: string,
    options?: { requireAdmin?: boolean }
  ) => Promise<FirebaseAuthOperationResult>;
  signOut: () => Promise<void>;
  sendPasswordReset: (email: string) => Promise<FirebaseAuthOperationResult>;
  changePassword: (
    currentPassword: string,
    newPassword: string,
    confirmPassword: string
  ) => Promise<FirebaseAuthOperationResult>;
  refreshClaims: () => Promise<FirebaseAuthIdentity | null>;
}

const FirebaseAuthContext = createContext<FirebaseAuthContextValue | null>(null);

export function FirebaseAuthProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [snapshot, setSnapshot] = useState<FirebaseAuthStateSnapshot>(
    INITIAL_FIREBASE_AUTH_STATE
  );

  useEffect(() => {
    let active = true;

    const unsubscribe = firebaseAuthService.subscribeIdentity((identity, ready) => {
      if (!active) return;
      setSnapshot(deriveFirebaseAuthState(identity, ready));
    });

    firebaseAuthService
      .waitUntilReady()
      .then((identity) => {
        if (!active) return;
        setSnapshot((prev) =>
          prev.ready ? prev : deriveFirebaseAuthState(identity, true)
        );
      })
      .catch(() => {
        if (!active) return;
        setSnapshot((prev) =>
          prev.ready ? prev : deriveFirebaseAuthState(null, true)
        );
      });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const signIn = useCallback(
    async (
      email: string,
      password: string,
      options?: { requireAdmin?: boolean }
    ) => {
      const res = await firebaseAuthService.signInWithEmail(email, password, options);
      if (res.success && res.identity) {
        setSnapshot(deriveFirebaseAuthState(res.identity, true));
      }
      return res;
    },
    []
  );

  const signOut = useCallback(async () => {
    await firebaseAuthService.signOutUser();
    setSnapshot(deriveFirebaseAuthState(null, true));
  }, []);

  const sendPasswordReset = useCallback((email: string) => {
    return firebaseAuthService.sendPasswordReset(email);
  }, []);

  const changePassword = useCallback(
    (currentPassword: string, newPassword: string, confirmPassword: string) => {
      return firebaseAuthService.changePassword(
        currentPassword,
        newPassword,
        confirmPassword
      );
    },
    []
  );

  const refreshClaims = useCallback(async () => {
    const updated = await firebaseAuthService.refreshClaims();
    setSnapshot(deriveFirebaseAuthState(updated, true));
    return updated;
  }, []);

  const value = useMemo<FirebaseAuthContextValue>(
    () => ({
      ...snapshot,
      signIn,
      signOut,
      sendPasswordReset,
      changePassword,
      refreshClaims,
    }),
    [snapshot, signIn, signOut, sendPasswordReset, changePassword, refreshClaims]
  );

  return (
    <FirebaseAuthContext.Provider value={value}>
      {children}
    </FirebaseAuthContext.Provider>
  );
}

export function useFirebaseAuth(): FirebaseAuthContextValue {
  const ctx = useContext(FirebaseAuthContext);
  if (!ctx) {
    return {
      ...INITIAL_FIREBASE_AUTH_STATE,
      signIn: firebaseAuthService.signInWithEmail,
      signOut: firebaseAuthService.signOutUser,
      sendPasswordReset: firebaseAuthService.sendPasswordReset,
      changePassword: firebaseAuthService.changePassword,
      refreshClaims: firebaseAuthService.refreshClaims,
    };
  }
  return ctx;
}
```

Modify `apps/web/src/app/layout.tsx` to wrap `<ToastProvider>` inside `<FirebaseAuthProvider>` (keeping `RootLayout` a Next.js 16 Server Component with `metadata` export intact):
```tsx
import { FirebaseAuthProvider } from "@/components/auth/FirebaseAuthProvider";
// ...
        <FirebaseAuthProvider>
          <ToastProvider>
            <PrintCoordinator />
            <ClientLicenseGuard>
              {children}
            </ClientLicenseGuard>
          </ToastProvider>
        </FirebaseAuthProvider>
```

- [ ] **Step 4: Run test to verify it passes (`GREEN`)**

Run:
```powershell
Set-Location "C:\Users\QC\.gemini\antigravity\scratch\school-management-system\apps\web"; npx vitest run test/firebaseAuthState.test.ts
```
Expected: All 4 tests PASS.

- [ ] **Step 5: Commit Task 3**

Run:
```powershell
Set-Location "C:\Users\QC\.gemini\antigravity\scratch\school-management-system"; git add apps/web/src/components/auth/firebaseAuthState.ts apps/web/src/components/auth/FirebaseAuthProvider.tsx apps/web/src/app/layout.tsx apps/web/test/firebaseAuthState.test.ts; git commit -m "feat(auth): mount Next.js 16 FirebaseAuthProvider in RootLayout"
```

---

### Task 4: Delegate `firebaseSyncService` & `teacherAuthService` Auth Calls to `firebaseAuthService` (Zero Duplication)

**Files:**
- Modify: `apps/web/src/services/firebaseSyncService.ts`
- Modify: `apps/web/src/services/teacherAuthService.ts`
- Test: `apps/web/test/firebaseSyncService.test.ts` and `apps/web/test/authAndLicense.test.ts`

**Interfaces:**
- Consumes: `src/lib/firebaseAuthCore.ts` (`DESIGNATED_FIREBASE_ADMIN_UID`, `resolveFirebaseIdentity`), `src/services/firebaseAuthService.ts` (`firebaseAuthService`).
- Produces: 100% backwards-compatible exports from `firebaseSyncService.ts` (`DESIGNATED_FIREBASE_ADMIN_UID`, `isVerifiedCloudAdminIdentity`, `signInCloudAdmin`, `sendCloudAdminPasswordReset`, `signOutCloudAdmin`, `subscribeCloudAuth`, `waitForCloudAuthReady`) delegating directly to `firebaseAuthCore` & `firebaseAuthService`.

- [ ] **Step 1: Add regression assertions to `apps/web/test/firebaseSyncService.test.ts` verifying unified delegation**

Append to `apps/web/test/firebaseSyncService.test.ts`:
```ts
import { DESIGNATED_FIREBASE_ADMIN_UID as CORE_ADMIN_UID } from '../src/lib/firebaseAuthCore';

describe('firebaseSyncService — Unified Firebase 13 Auth Delegation', () => {
  it('re-exports the exact DESIGNATED_FIREBASE_ADMIN_UID from firebaseAuthCore', () => {
    expect(DESIGNATED_FIREBASE_ADMIN_UID).toBe(CORE_ADMIN_UID);
  });

  it('rejects non-email admin identifiers before contacting Firebase', async () => {
    const res = await firebaseSyncService.signInCloudAdmin('admin', 'secret123');
    expect(res.success).toBe(false);
    expect(res.message).toContain('ইমেইল');
  });

  it('rejects non-email password reset identifiers before contacting Firebase', async () => {
    const res = await firebaseSyncService.sendCloudAdminPasswordReset('admin');
    expect(res.success).toBe(false);
    expect(res.message).toContain('ইমেইল');
  });
});
```

- [ ] **Step 2: Run test to verify baseline / new assertions**

Run:
```powershell
Set-Location "C:\Users\QC\.gemini\antigravity\scratch\school-management-system\apps\web"; npx vitest run test/firebaseSyncService.test.ts test/authAndLicense.test.ts
```
Observe existing pass/fail status before refactoring.

- [ ] **Step 3: Refactor `firebaseSyncService.ts` auth methods to delegate to `firebaseAuthCore` + `firebaseAuthService`**

In `apps/web/src/services/firebaseSyncService.ts`:
1. Re-export `DESIGNATED_FIREBASE_ADMIN_UID` from `@/lib/firebaseAuthCore` instead of defining a duplicate constant.
2. Implement `isVerifiedCloudAdminIdentity(user, claims)` via `Boolean(resolveFirebaseIdentity(user, claims)?.isAdmin)`.
3. Delegate `signInCloudAdmin(email, password)` to `firebaseAuthService.signInWithEmail(email, password, { requireAdmin: true })` and, on success, preserve `saveRememberedCloudAuthMeta(...)` and `notifyAuthListeners(...)`.
4. Delegate `sendCloudAdminPasswordReset(email)` to `firebaseAuthService.sendPasswordReset(email)`.
5. Delegate `signOutCloudAdmin()` to `firebaseAuthService.signOutUser()` while keeping `stopLiveWorkspaceSync()`, `clearRememberedCloudAuthMeta()`, and `notifyAuthListeners(null, true)`.
6. Ensure `waitForCloudAuthReady` awaits `firebaseAuthService.waitUntilReady(timeoutMs)` before reading verified cloud user.

- [ ] **Step 4: Run test suites to verify zero regressions (`GREEN`)**

Run:
```powershell
Set-Location "C:\Users\QC\.gemini\antigravity\scratch\school-management-system\apps\web"; npx vitest run test/firebaseAuthCore.test.ts test/firebaseAuthService.test.ts test/firebaseAuthState.test.ts test/firebaseSyncService.test.ts test/authAndLicense.test.ts
```
Expected: All tests across all 5 files PASS.

- [ ] **Step 5: Commit Task 4**

Run:
```powershell
Set-Location "C:\Users\QC\.gemini\antigravity\scratch\school-management-system"; git add apps/web/src/services/firebaseSyncService.ts apps/web/src/services/teacherAuthService.ts apps/web/test/firebaseSyncService.test.ts; git commit -m "refactor(auth): delegate firebaseSyncService auth operations to modular firebaseAuthService"
```

---

### Task 5: Wire `useFirebaseAuth()` into UI & Add Real Firebase Password Change in Settings

**Files:**
- Modify: `apps/web/src/components/settings/SecurityAndAppearanceTabs.tsx`
- Modify: `apps/web/src/components/dashboard/FirebaseCloudSyncPanel.tsx`
- Modify: `apps/web/src/app/login/page.tsx`
- Modify: `apps/web/src/app/dashboard/layout.tsx`
- Modify: `apps/web/src/components/mobile-app/MobileAppLoginView.tsx`
- Test: `apps/web/test/firebaseAuthUiWiring.test.ts`

**Interfaces:**
- Consumes: `useFirebaseAuth()` from `src/components/auth/FirebaseAuthProvider.tsx`.
- Produces:
  - Real **Firebase ক্লাউড পাসওয়ার্ড পরিবর্তন** card inside `SecuritySettingsTab` (`SecurityAndAppearanceTabs.tsx`) that calls `useFirebaseAuth().changePassword(currentPassword, newPassword, confirmPassword)` (using `reauthenticateWithCredential` + `updatePassword`), with inline validation, show/hide toggles, and `autoComplete="new-password"` + `data-lpignore="true"` so password managers never hijack fields.
  - `FirebaseCloudSyncPanel.tsx`, `/login/page.tsx`, `DashboardLayout`, and `MobileAppLoginView.tsx` synced cleanly with `useFirebaseAuth()` (`status`, `identity`, `isAdmin`, `signOut`, `sendPasswordReset`).

- [ ] **Step 1: Write failing source-contract tests for UI wiring & Settings Firebase password change**

Create `apps/web/test/firebaseAuthUiWiring.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const readSrc = (rel: string) =>
  fs.readFileSync(path.join(process.cwd(), 'src', rel), 'utf8');

describe('Next.js 16 + Firebase 13 UI Wiring Contracts', () => {
  it('mounts FirebaseAuthProvider inside Server Component RootLayout', () => {
    const layout = readSrc('app/layout.tsx');
    expect(layout).not.toMatch(/^['"]use client['"]/m);
    expect(layout).toContain('FirebaseAuthProvider');
  });

  it('consumes useFirebaseAuth in FirebaseCloudSyncPanel and SecuritySettingsTab', () => {
    const cloudPanel = readSrc('components/dashboard/FirebaseCloudSyncPanel.tsx');
    expect(cloudPanel).toContain('useFirebaseAuth');

    const securityTab = readSrc('components/settings/SecurityAndAppearanceTabs.tsx');
    expect(securityTab).toContain('useFirebaseAuth');
    expect(securityTab).toContain('changePassword');
  });

  it('consumes useFirebaseAuth in LoginPage and DashboardLayout for settled auth state', () => {
    const loginPage = readSrc('app/login/page.tsx');
    expect(loginPage).toContain('useFirebaseAuth');

    const dashLayout = readSrc('app/dashboard/layout.tsx');
    expect(dashLayout).toContain('useFirebaseAuth');
  });
});
```

- [ ] **Step 2: Run test to verify it fails (`RED`)**

Run:
```powershell
Set-Location "C:\Users\QC\.gemini\antigravity\scratch\school-management-system\apps\web"; npx vitest run test/firebaseAuthUiWiring.test.ts
```
Expected: FAIL because `FirebaseCloudSyncPanel.tsx`, `SecurityAndAppearanceTabs.tsx`, `login/page.tsx`, and `dashboard/layout.tsx` do not yet consume `useFirebaseAuth`.

- [ ] **Step 3: Wire `useFirebaseAuth()` across the 5 client components**

1. **`apps/web/src/components/settings/SecurityAndAppearanceTabs.tsx`**:
   - Import `useFirebaseAuth` from `@/components/auth/FirebaseAuthProvider`.
   - Inside `SecuritySettingsTab`, read `{ identity, isAdmin, changePassword } = useFirebaseAuth()`.
   - Add a dedicated **Firebase ক্লাউড অ্যাডমিন পাসওয়ার্ড পরিবর্তন** card above/alongside local security controls showing the currently connected Firebase Admin email (`identity?.email`), three isolated inputs (`currentFirebasePass`, `newFirebasePass`, `confirmFirebasePass` with `autoComplete="new-password"` and `data-lpignore="true"`), and a submit handler calling `await changePassword(...)` with toast + inline status banner.
2. **`apps/web/src/components/dashboard/FirebaseCloudSyncPanel.tsx`**:
   - Consume `useFirebaseAuth()` to reflect live `status`, `identity`, `isAdmin`, and `ready` state seamlessly alongside `firebaseSyncService` connection & sync controls.
3. **`apps/web/src/app/login/page.tsx`**:
   - Consume `const firebaseAuth = useFirebaseAuth()` so when `firebaseAuth.ready && firebaseAuth.isAdmin` (and `role !== 'teacher'`), Admin auto-resume triggers immediately without redundant polling, and Forgot Password uses `firebaseAuth.sendPasswordReset(...)`.
4. **`apps/web/src/app/dashboard/layout.tsx`**:
   - Consume `const firebaseAuth = useFirebaseAuth()` so if `firebaseAuth.status === 'loading'` while restoring an Admin session, the layout waits cleanly instead of flashing `/login/`.
5. **`apps/web/src/components/mobile-app/MobileAppLoginView.tsx`**:
   - Consume `useFirebaseAuth()` so Android APK Admin auto-resume reacts immediately once `firebaseAuth.ready && firebaseAuth.isAdmin`.

- [ ] **Step 4: Run test to verify it passes (`GREEN`)**

Run:
```powershell
Set-Location "C:\Users\QC\.gemini\antigravity\scratch\school-management-system\apps\web"; npx vitest run test/firebaseAuthUiWiring.test.ts
```
Expected: All 3 contract tests PASS.

- [ ] **Step 5: Commit Task 5**

Run:
```powershell
Set-Location "C:\Users\QC\.gemini\antigravity\scratch\school-management-system"; git add apps/web/src/components/settings/SecurityAndAppearanceTabs.tsx apps/web/src/components/dashboard/FirebaseCloudSyncPanel.tsx apps/web/src/app/login/page.tsx apps/web/src/app/dashboard/layout.tsx apps/web/src/components/mobile-app/MobileAppLoginView.tsx apps/web/test/firebaseAuthUiWiring.test.ts; git commit -m "feat(auth): wire useFirebaseAuth across login, dashboard, mobile app, and Settings password change"
```

---

### Task 6: Full Verification, Static Export Build, Zero-404 APK Rebuild & Live Browser Verification

**Files:**
- Rebuild: `apps/web/out/` (54 static routes) and `apps/web/public/downloads/bhs-app.apk`
- Verify: Live UI at `http://127.0.0.1:3000/login/` and `http://127.0.0.1:3000/mobile-app/`
- Update: `walkthrough.md` artifact

- [ ] **Step 1: Run complete Vitest suite, TypeScript typecheck, and ESLint**

Run:
```powershell
Set-Location "C:\Users\QC\.gemini\antigravity\scratch\school-management-system\apps\web"; npm test; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npx tsc --noEmit; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run lint -- --quiet
```
Expected: 100% Vitest suites pass, 0 TypeScript errors, 0 ESLint errors.

- [ ] **Step 2: Run Next.js 16 Static Export production build**

Run:
```powershell
Set-Location "C:\Users\QC\.gemini\antigravity\scratch\school-management-system\apps\web"; $env:BUILD_STALL_TIMEOUT_MS="420000"; $env:BUILD_MAX_TIMEOUT_MS="600000"; npm run build
```
Expected: All 54/54 static routes compile cleanly into `apps/web/out/` with zero errors.

- [ ] **Step 3: Rebuild zero-404 Android APK (`bhs-app.apk`)**

Run:
```powershell
Set-Location "C:\Users\QC\.gemini\antigravity\scratch\school-management-system\android_apk_build"; powershell -ExecutionPolicy Bypass -File .\build_apk.ps1
```
Expected: Signed `bhs-app.apk` generated with 0 backslash ZIP paths and copied to `apps/web/public/downloads/bhs-app.apk` + `apps/web/out/downloads/bhs-app.apk`.

- [ ] **Step 4: Live Browser Verification & Walkthrough Update**

Verify `http://127.0.0.1:3000/login/` and `http://127.0.0.1:3000/mobile-app/` via browser subagent (confirming zero console errors, zero hydration mismatches, clean `FirebaseAuthProvider` settlement, and zero autofill regressions), then record verification evidence in `walkthrough.md`.

- [ ] **Step 5: Final Commit (excluding `apps/desktop/offline_sync.db*`)**

Run:
```powershell
Set-Location "C:\Users\QC\.gemini\antigravity\scratch\school-management-system"; git add apps/web/public/downloads/bhs-app.apk android_apk_build/AndroidManifest.xml; git commit -m "build(apk): bundle Next.js 16 + Firebase 13 modular auth build"
```

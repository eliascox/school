import { describe, it, expect, vi } from 'vitest';
import {
  DESIGNATED_FIREBASE_ADMIN_UID,
  resolveFirebaseIdentity,
  toAuthorizedCloudAdminMeta,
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

      const unverifiedAdmin = resolveFirebaseIdentity(
        { uid: 'unverified-admin-uid', email: 'head@bhsedu.org', isAnonymous: false },
        { role: 'admin', email: 'head@bhsedu.org', email_verified: false }
      );
      expect(unverifiedAdmin?.isAdmin).toBe(false);
      expect(unverifiedAdmin?.role).toBe('unauthorized');
    });

    it('marks non-admin, non-teacher authenticated users as unauthorized', () => {
      const identity = resolveFirebaseIdentity(
        { uid: 'random-user-uid', email: 'stranger@gmail.com', isAnonymous: false },
        {}
      );
      expect(identity?.role).toBe('unauthorized');
      expect(identity?.isAdmin).toBe(false);
      expect(identity?.isTeacher).toBe(false);
      expect(toAuthorizedCloudAdminMeta(identity)).toBeNull();
    });

    it('toAuthorizedCloudAdminMeta returns metadata ONLY for verified admins (never unauthorized or teacher)', () => {
      const admin = resolveFirebaseIdentity(
        { uid: DESIGNATED_FIREBASE_ADMIN_UID, email: 'head@bhsedu.org', isAnonymous: false },
        {}
      );
      const teacher = resolveFirebaseIdentity(
        { uid: 'teacher-1', email: 't@bhsedu.org', isAnonymous: false },
        { role: 'teacher' }
      );
      expect(toAuthorizedCloudAdminMeta(admin)).toEqual({
        uid: DESIGNATED_FIREBASE_ADMIN_UID,
        email: 'head@bhsedu.org',
      });
      expect(toAuthorizedCloudAdminMeta(teacher)).toBeNull();
      expect(toAuthorizedCloudAdminMeta(null)).toBeNull();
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
      expect(validateNewFirebasePassword('OldPass123', '        ', '        ').valid).toBe(false);
      expect(validateNewFirebasePassword('OldPass123', ' Strong#2026 ', ' Strong#2026 ').valid).toBe(false);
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

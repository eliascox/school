import { describe, it, expect } from 'vitest';
import { generateKeyPairSync, createVerify } from 'node:crypto';
import {
  canAccessDashboardRoute,
  getDashboardRedirect,
  getRoleHomeRoute,
  isAdminLikeRole,
  isSuperAdminRole,
  ACCOUNTS_HOME,
  TEACHER_HOME,
  ADMIN_HOME,
  LOGIN_ROUTE,
} from '@/lib/routeAccess';
import {
  ACCOUNTS_NAV_SECTIONS,
  ACCOUNTS_MOBILE_BOTTOM_TABS,
  getNavSectionsForRole,
  getMobileBottomTabsForRole,
} from '@/config/navigationConfig';
import { resolveFirebaseIdentity, DESIGNATED_FIREBASE_ADMIN_UID } from '@/lib/firebaseAuthCore';
import { createFirebaseCustomTokenAdmin } from '@/lib/firebaseServerAdmin';

describe('4-Role RBAC (Super Admin, Admin, Accounts, Teacher) & Custom Token Engine', () => {
  it('enforces strict route access matrix across all 4 roles', () => {
    expect(isSuperAdminRole('super_admin')).toBe(true);
    expect(isSuperAdminRole('admin')).toBe(false);
    expect(isAdminLikeRole('super_admin')).toBe(true);
    expect(isAdminLikeRole('admin')).toBe(true);
    expect(isAdminLikeRole('accounts')).toBe(false);
    expect(isAdminLikeRole('teacher')).toBe(false);

    expect(getRoleHomeRoute('super_admin')).toBe(ADMIN_HOME);
    expect(getRoleHomeRoute('admin')).toBe(ADMIN_HOME);
    expect(getRoleHomeRoute('accounts')).toBe(ACCOUNTS_HOME);
    expect(getRoleHomeRoute('teacher')).toBe(TEACHER_HOME);

    // Super Admin can access everything including /dashboard/users and /super-admin
    expect(canAccessDashboardRoute('super_admin', '/dashboard')).toBe(true);
    expect(canAccessDashboardRoute('super_admin', '/dashboard/users')).toBe(true);
    expect(canAccessDashboardRoute('super_admin', '/super-admin')).toBe(true);
    expect(getDashboardRedirect({ role: 'super_admin' }, '/dashboard/users')).toBeNull();

    // Standard Admin can access daily school routes but NOT /dashboard/users or /super-admin
    expect(canAccessDashboardRoute('admin', '/dashboard')).toBe(true);
    expect(canAccessDashboardRoute('admin', '/dashboard/finance')).toBe(true);
    expect(canAccessDashboardRoute('admin', '/dashboard/students')).toBe(true);
    expect(canAccessDashboardRoute('admin', '/dashboard/users')).toBe(false);
    expect(canAccessDashboardRoute('admin', '/super-admin')).toBe(false);
    expect(getDashboardRedirect({ role: 'admin' }, '/dashboard/users')).toBe(ADMIN_HOME);

    // Accounts can access Finance, Ledger, Stipend, Students (lookup), Notices ONLY
    expect(canAccessDashboardRoute('accounts', '/dashboard/finance')).toBe(true);
    expect(canAccessDashboardRoute('accounts', '/dashboard/finance?tab=expenses')).toBe(true);
    expect(canAccessDashboardRoute('accounts', '/dashboard/ledger')).toBe(true);
    expect(canAccessDashboardRoute('accounts', '/dashboard/stipend')).toBe(true);
    expect(canAccessDashboardRoute('accounts', '/dashboard/students')).toBe(true);
    expect(canAccessDashboardRoute('accounts', '/dashboard/notices')).toBe(true);

    // Accounts is blocked from Admission, Exam, OMR, Settings, Users, Dashboard Overview
    expect(canAccessDashboardRoute('accounts', '/dashboard')).toBe(false);
    expect(canAccessDashboardRoute('accounts', '/dashboard/admission')).toBe(false);
    expect(canAccessDashboardRoute('accounts', '/dashboard/exam/mark-entry')).toBe(false);
    expect(canAccessDashboardRoute('accounts', '/dashboard/exam/omr')).toBe(false);
    expect(canAccessDashboardRoute('accounts', '/dashboard/settings')).toBe(false);
    expect(canAccessDashboardRoute('accounts', '/dashboard/users')).toBe(false);
    expect(getDashboardRedirect({ role: 'accounts' }, '/dashboard/exam/mark-entry')).toBe(ACCOUNTS_HOME);
    expect(getDashboardRedirect({ role: 'accounts' }, '/dashboard')).toBe(ACCOUNTS_HOME);

    // Unauthenticated still goes to /login
    expect(getDashboardRedirect(null, '/dashboard/finance')).toBe(LOGIN_ROUTE);
  });

  it('provides scoped navigation sections and 5 mobile bottom tabs for Accounts and Super Admin', () => {
    expect(ACCOUNTS_NAV_SECTIONS.length).toBeGreaterThanOrEqual(2);
    expect(ACCOUNTS_MOBILE_BOTTOM_TABS).toHaveLength(5);
    expect(ACCOUNTS_MOBILE_BOTTOM_TABS.some((t) => t.action === 'openMenu')).toBe(true);

    // Every Accounts nav href must be permitted by routeAccess
    for (const sec of ACCOUNTS_NAV_SECTIONS) {
      for (const item of sec.items) {
        if (item.href) {
          expect(canAccessDashboardRoute('accounts', item.href)).toBe(true);
        }
        for (const sub of item.subItems ?? []) {
          expect(canAccessDashboardRoute('accounts', sub.href)).toBe(true);
        }
      }
    }

    // Super Admin nav includes /dashboard/users while standard Admin nav omits it
    const superHrefs = getNavSectionsForRole('super_admin').flatMap((s) =>
      s.items.flatMap((i) => [i.href, ...(i.subItems?.map((sub) => sub.href) ?? [])]).filter(Boolean),
    );
    const adminHrefs = getNavSectionsForRole('admin').flatMap((s) =>
      s.items.flatMap((i) => [i.href, ...(i.subItems?.map((sub) => sub.href) ?? [])]).filter(Boolean),
    );
    expect(superHrefs).toContain('/dashboard/users');
    expect(adminHrefs).not.toContain('/dashboard/users');

    expect(getMobileBottomTabsForRole('accounts')).toEqual(ACCOUNTS_MOBILE_BOTTOM_TABS);
  });

  it('resolveFirebaseIdentity recognizes super_admin and accounts claims alongside designated UID', () => {
    const rootIdentity = resolveFirebaseIdentity(
      { uid: DESIGNATED_FIREBASE_ADMIN_UID, email: 'root@bhsedu.org', emailVerified: true },
      {},
    );
    expect(rootIdentity?.isSuperAdmin).toBe(true);
    expect(rootIdentity?.isAdmin).toBe(true);

    const superClaim = resolveFirebaseIdentity(
      { uid: 'staff_sa_1', email: null },
      { role: 'super_admin', accountId: 'SA-1' },
    );
    expect(superClaim?.role).toBe('super_admin');
    expect(superClaim?.isSuperAdmin).toBe(true);
    expect(superClaim?.isAdmin).toBe(true);

    const accountsClaim = resolveFirebaseIdentity(
      { uid: 'staff_acc_1', email: null },
      { role: 'accounts', accountId: 'ACC-1' },
    );
    expect(accountsClaim?.role).toBe('accounts');
    expect(accountsClaim?.isAccounts).toBe(true);
    expect(accountsClaim?.isAdmin).toBe(false);
    expect(accountsClaim?.isSuperAdmin).toBe(false);
    expect(accountsClaim?.isTeacher).toBe(false);
  });

  it('createFirebaseCustomTokenAdmin mints a cryptographically valid RS256 Firebase Custom Token', () => {
    const { privateKey, publicKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
      publicKeyEncoding: { type: 'spki', format: 'pem' },
    });

    const token = createFirebaseCustomTokenAdmin(
      'staff_acc_101',
      { role: 'accounts', accountId: 'ACC-101', email_verified: true },
      {
        projectId: 'bhsedu-e0906',
        clientEmail: 'firebase-adminsdk@bhsedu-e0906.iam.gserviceaccount.com',
        privateKey,
      },
    );

    expect(token).toBeTruthy();
    const parts = token!.split('.');
    expect(parts).toHaveLength(3);

    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    expect(header).toEqual({ alg: 'RS256', typ: 'JWT' });
    expect(payload.iss).toBe('firebase-adminsdk@bhsedu-e0906.iam.gserviceaccount.com');
    expect(payload.sub).toBe('firebase-adminsdk@bhsedu-e0906.iam.gserviceaccount.com');
    expect(payload.aud).toBe(
      'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit',
    );
    expect(payload.uid).toBe('staff_acc_101');
    expect(payload.claims).toEqual({ role: 'accounts', accountId: 'ACC-101', email_verified: true });
    expect(payload.exp - payload.iat).toBe(3600);

    const verifier = createVerify('RSA-SHA256');
    verifier.update(`${parts[0]}.${parts[1]}`);
    verifier.end();
    expect(verifier.verify(publicKey, Buffer.from(parts[2], 'base64url'))).toBe(true);
  });
});

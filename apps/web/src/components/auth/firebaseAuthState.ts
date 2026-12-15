import type { FirebaseAuthIdentity } from '../../lib/firebaseAuthCore';

export type FirebaseAuthStatus = 'loading' | 'authenticated' | 'unauthenticated';

export interface FirebaseAuthStateSnapshot {
  status: FirebaseAuthStatus;
  ready: boolean;
  identity: FirebaseAuthIdentity | null;
  isSuperAdmin: boolean;
  isAdmin: boolean;
  isAccounts: boolean;
  isTeacher: boolean;
}

export const INITIAL_FIREBASE_AUTH_STATE: FirebaseAuthStateSnapshot = {
  status: 'loading',
  ready: false,
  identity: null,
  isSuperAdmin: false,
  isAdmin: false,
  isAccounts: false,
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
      isSuperAdmin: Boolean(identity?.isSuperAdmin),
      isAdmin: Boolean(identity?.isAdmin),
      isAccounts: Boolean(identity?.isAccounts),
      isTeacher: Boolean(identity?.isTeacher),
    };
  }
  if (!identity) {
    return {
      status: 'unauthenticated',
      ready: true,
      identity: null,
      isSuperAdmin: false,
      isAdmin: false,
      isAccounts: false,
      isTeacher: false,
    };
  }
  return {
    status: 'authenticated',
    ready: true,
    identity,
    isSuperAdmin: Boolean(identity.isSuperAdmin),
    isAdmin: identity.isAdmin,
    isAccounts: Boolean(identity.isAccounts),
    isTeacher: identity.isTeacher,
  };
}

export function shouldPauseDashboardGuardForCloudRestore(params: {
  hasSession: boolean;
  firebaseStatus: FirebaseAuthStatus;
  firebaseIsAdmin: boolean;
  cloudAdminRestoreAttempted: boolean;
}): boolean {
  if (params.hasSession) return false;
  if (params.firebaseStatus === 'loading') return true;
  if (
    params.firebaseStatus === 'authenticated' &&
    params.firebaseIsAdmin &&
    !params.cloudAdminRestoreAttempted
  ) {
    return true;
  }
  return false;
}

export function shouldAutoResumeLoginPage(params: {
  roleParam: string | null;
  loggedOutParam?: string | null;
  explicitLogoutActive?: boolean;
  activeRole: 'super_admin' | 'admin' | 'accounts' | 'teacher' | 'unified';
  isLoading: boolean;
  firebaseReady: boolean;
  firebaseIsAdmin: boolean;
  firebaseAuthenticated?: boolean;
}): boolean {
  if (params.isLoading) return false;
  if (params.explicitLogoutActive || params.loggedOutParam === '1') return false;
  if (params.roleParam === 'teacher' || params.activeRole === 'teacher') return false;
  return params.firebaseReady && Boolean(params.firebaseIsAdmin || params.firebaseAuthenticated);
}

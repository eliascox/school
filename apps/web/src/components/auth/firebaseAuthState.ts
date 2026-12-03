import type { FirebaseAuthIdentity } from '../../lib/firebaseAuthCore';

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
  activeRole: 'admin' | 'teacher';
  isLoading: boolean;
  firebaseReady: boolean;
  firebaseIsAdmin: boolean;
}): boolean {
  if (params.isLoading) return false;
  if (params.roleParam === 'teacher' || params.activeRole === 'teacher') return false;
  return params.firebaseReady && params.firebaseIsAdmin;
}

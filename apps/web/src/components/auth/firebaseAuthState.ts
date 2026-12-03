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

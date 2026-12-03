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

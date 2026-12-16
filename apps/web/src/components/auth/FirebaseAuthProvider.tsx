'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { usePathname } from 'next/navigation';
import type { FirebaseAuthOperationResult } from '@/services/firebaseAuthService';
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

const PUBLIC_AUTH_FREE_PATHS = new Set<string>([
  '/',
  '/index.html',
  '/result',
  '/admission',
  '/notices',
  '/verify-certificate',
  '/verify',
]);

function isPublicAuthFreePathname(pathname: string | null | undefined): boolean {
  const clean = (pathname || '/').replace(/\/+$/, '') || '/';
  return PUBLIC_AUTH_FREE_PATHS.has(clean);
}

async function loadFirebaseAuthService() {
  const mod = await import('@/services/firebaseAuthService');
  return mod.firebaseAuthService;
}

export function FirebaseAuthProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const skipEagerBoot = isPublicAuthFreePathname(pathname);
  const [snapshot, setSnapshot] = useState<FirebaseAuthStateSnapshot>(
    INITIAL_FIREBASE_AUTH_STATE
  );

  useEffect(() => {
    if (skipEagerBoot) return;

    let active = true;
    let unsubscribe: (() => void) | null = null;

    loadFirebaseAuthService()
      .then((firebaseAuthService) => {
        if (!active) return;
        unsubscribe = firebaseAuthService.subscribeIdentity((identity, ready) => {
          if (!active) return;
          setSnapshot(deriveFirebaseAuthState(identity, ready));
        });

        return firebaseAuthService.waitUntilReady().then((identity) => {
          if (!active) return;
          setSnapshot((prev) =>
            prev.ready ? prev : deriveFirebaseAuthState(identity, true)
          );
        });
      })
      .catch(() => {
        if (!active) return;
        setSnapshot((prev) =>
          prev.ready ? prev : deriveFirebaseAuthState(null, true)
        );
      });

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [skipEagerBoot]);

  const signIn = useCallback(
    async (
      email: string,
      password: string,
      options?: { requireAdmin?: boolean }
    ) => {
      const svc = await loadFirebaseAuthService();
      const res = await svc.signInWithEmail(email, password, options);
      if (res.success && res.identity) {
        setSnapshot(deriveFirebaseAuthState(res.identity, true));
      }
      return res;
    },
    []
  );

  const signOut = useCallback(async () => {
    const svc = await loadFirebaseAuthService();
    await svc.signOutUser();
    setSnapshot(deriveFirebaseAuthState(null, true));
  }, []);

  const sendPasswordReset = useCallback(async (email: string) => {
    const svc = await loadFirebaseAuthService();
    return svc.sendPasswordReset(email);
  }, []);

  const changePassword = useCallback(
    async (
      currentPassword: string,
      newPassword: string,
      confirmPassword: string
    ) => {
      const svc = await loadFirebaseAuthService();
      return svc.changePassword(currentPassword, newPassword, confirmPassword);
    },
    []
  );

  const refreshClaims = useCallback(async () => {
    const svc = await loadFirebaseAuthService();
    const updated = await svc.refreshClaims();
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
      signIn: async (...args) => (await loadFirebaseAuthService()).signInWithEmail(...args),
      signOut: async () => (await loadFirebaseAuthService()).signOutUser(),
      sendPasswordReset: async (email) =>
        (await loadFirebaseAuthService()).sendPasswordReset(email),
      changePassword: async (...args) =>
        (await loadFirebaseAuthService()).changePassword(...args),
      refreshClaims: async () => (await loadFirebaseAuthService()).refreshClaims(),
    };
  }
  return ctx;
}

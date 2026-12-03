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

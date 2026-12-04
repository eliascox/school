import {
  EmailAuthProvider,
  getIdTokenResult,
  onIdTokenChanged,
  reauthenticateWithCredential,
  sendPasswordResetEmail,
  signInWithCustomToken,
  signInWithEmailAndPassword,
  signOut,
  updatePassword,
  type Auth,
  type AuthCredential,
  type User,
} from 'firebase/auth';
import { auth as defaultAuth } from '../lib/firebase';
import {
  mapFirebase13AuthError,
  resolveFirebaseIdentity,
  validateFirebaseEmailInput,
  validateNewFirebasePassword,
  type FirebaseAuthIdentity,
} from '../lib/firebaseAuthCore';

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
  signInWithCustomTokenFn?: (
    auth: Auth,
    customToken: string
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
  signInWithStaffCustomToken(
    customToken: string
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

    const authInstance = deps.getAuthInstance();
    if (!authInstance) {
      return {
        success: false,
        code: 'auth/not-initialized',
        message: 'Firebase Auth সক্রিয় নয়। কনফিগারেশন যাচাই করুন।',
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

  const signInWithStaffCustomToken = async (
    customToken: string
  ): Promise<FirebaseAuthOperationResult> => {
    const token = (customToken || '').trim();
    if (!token) {
      return {
        success: false,
        code: 'auth/invalid-custom-token',
        message: 'সার্ভার থেকে সঠিক ক্লাউড টোকেন পাওয়া যায়নি।',
      };
    }

    const authInstance = deps.getAuthInstance();
    if (!authInstance) {
      return {
        success: false,
        code: 'auth/not-initialized',
        message: 'Firebase Auth সক্রিয় নয়।',
      };
    }

    const signInCustomFn = deps.signInWithCustomTokenFn ?? signInWithCustomToken;
    try {
      const cred = await signInCustomFn(authInstance, token);
      const identity = await resolveUserIdentity(cred.user, deps, true);
      if (!identity || identity.role === 'unauthorized') {
        await deps.signOutFn(authInstance).catch(() => {});
        return {
          success: false,
          code: 'auth/unauthorized-role',
          identity: null,
          message: 'এই অ্যাকাউন্টের জন্য অনুমোদিত ক্লাউড রোল পাওয়া যায়নি।',
        };
      }
      return {
        success: true,
        identity,
        message: 'ক্লাউড সেশন সফলভাবে সক্রিয় হয়েছে।',
      };
    } catch (error: unknown) {
      const code =
        typeof (error as { code?: unknown })?.code === 'string'
          ? (error as { code: string }).code
          : 'auth/custom-token-failed';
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
    const emailCheck = validateFirebaseEmailInput(email);
    if (!emailCheck.valid) {
      return {
        success: false,
        code: 'auth/invalid-email',
        message: emailCheck.error || 'সঠিক Firebase ইমেইল লিখুন।',
      };
    }

    const authInstance = deps.getAuthInstance();
    if (!authInstance) {
      return {
        success: false,
        code: 'auth/not-initialized',
        message: 'Firebase Auth সক্রিয় নয়।',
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
    signInWithStaffCustomToken,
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
  signInWithCustomTokenFn: (authInstance, token) =>
    signInWithCustomToken(authInstance, token),
  sendPasswordResetEmailFn: (authInstance, email) =>
    sendPasswordResetEmail(authInstance, email),
  emailCredentialFn: (email, password) =>
    EmailAuthProvider.credential(email, password),
  reauthenticateWithCredentialFn: (user, credential) =>
    reauthenticateWithCredential(user, credential),
  updatePasswordFn: (user, newPassword) => updatePassword(user, newPassword),
  signOutFn: (authInstance) => signOut(authInstance),
});

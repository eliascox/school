import type { User as SupabaseUser } from '@supabase/supabase-js';
import {
  getSupabaseBrowserClient,
  isSupabaseConfigured,
  setSupabaseSessionTokens,
  signOutSupabaseSession,
} from '../lib/supabaseClient';
import { decodeSupabaseSessionCustomToken } from '../lib/supabaseAuthBridge';
import {
  mapFirebase13AuthError,
  resolveFirebaseIdentity,
  validateFirebaseEmailInput,
  validateNewFirebasePassword,
  type FirebaseAuthIdentity,
  type MinimalFirebaseUser,
} from '../lib/firebaseAuthCore';

export interface FirebaseAuthOperationResult {
  success: boolean;
  message: string;
  identity?: FirebaseAuthIdentity | null;
  code?: string;
}

export interface LegacyAuthInstanceLike {
  currentUser: MinimalFirebaseUser | null;
  authStateReady?: () => Promise<void>;
}

export interface LegacyAuthCredentialLike {
  providerId: string;
  [key: string]: unknown;
}

export interface FirebaseAuthDeps {
  getAuthInstance: () => LegacyAuthInstanceLike | null;
  onIdTokenChangedFn: (
    auth: LegacyAuthInstanceLike,
    cb: (user: MinimalFirebaseUser | null) => void
  ) => () => void;
  getIdTokenResultFn: (
    user: MinimalFirebaseUser,
    forceRefresh?: boolean
  ) => Promise<{ claims: Record<string, unknown> }>;
  signInWithEmailAndPasswordFn: (
    auth: LegacyAuthInstanceLike,
    email: string,
    password: string
  ) => Promise<{ user: MinimalFirebaseUser }>;
  signInWithCustomTokenFn?: (
    auth: LegacyAuthInstanceLike,
    customToken: string
  ) => Promise<{ user: MinimalFirebaseUser }>;
  sendPasswordResetEmailFn: (auth: LegacyAuthInstanceLike, email: string) => Promise<void>;
  emailCredentialFn: (email: string, password: string) => LegacyAuthCredentialLike;
  reauthenticateWithCredentialFn: (
    user: MinimalFirebaseUser,
    credential: LegacyAuthCredentialLike
  ) => Promise<unknown>;
  updatePasswordFn: (user: MinimalFirebaseUser, newPassword: string) => Promise<void>;
  signOutFn: (auth: LegacyAuthInstanceLike) => Promise<void>;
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

function supabaseUserToIdentity(user: SupabaseUser | null | undefined): FirebaseAuthIdentity | null {
  if (!user || !user.id) return null;
  const appMeta =
    user.app_metadata && typeof user.app_metadata === 'object'
      ? (user.app_metadata as Record<string, unknown>)
      : {};
  const designatedEmail = (process.env.NEXT_PUBLIC_SUPER_ADMIN_EMAIL || '').trim().toLowerCase();
  const userEmail = user.email ? user.email.trim().toLowerCase() : null;
  const claims: Record<string, unknown> = { ...appMeta };
  if (designatedEmail && userEmail === designatedEmail && user.email_confirmed_at) {
    claims.role = 'super_admin';
  }
  return resolveFirebaseIdentity(
    {
      uid: user.id,
      email: userEmail,
      displayName:
        typeof user.user_metadata?.name === 'string' ? user.user_metadata.name : null,
      emailVerified: Boolean(user.email_confirmed_at || user.confirmed_at || claims.role),
      isAnonymous: Boolean(user.is_anonymous),
    },
    claims
  );
}

function mapSupabaseAuthErrorBn(err: unknown): string {
  const msg = String((err as { message?: unknown })?.message || '').toLowerCase();
  if (msg.includes('invalid login credentials') || msg.includes('invalid credentials')) {
    return 'ভুল ইমেইল অথবা পাসওয়ার্ড! অনুগ্রহ করে সঠিক তথ্য দিয়ে আবার চেষ্টা করুন।';
  }
  if (msg.includes('email not confirmed')) {
    return 'এই ইমেইলটি এখনো ভেরিফাই করা হয়নি।';
  }
  if (msg.includes('rate limit') || msg.includes('too many')) {
    return 'অতিরিক্ত চেষ্টার কারণে সাময়িকভাবে ব্লক করা হয়েছে। কিছুক্ষণ পর চেষ্টা করুন।';
  }
  if (msg.includes('network') || msg.includes('fetch')) {
    return 'ইন্টারনেট সংযোগ পাওয়া যায়নি। নেটওয়ার্ক চালু করে আবার চেষ্টা করুন।';
  }
  if (msg.includes('weak') || msg.includes('at least')) {
    return 'পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের শক্তিশালী পাসওয়ার্ড হতে হবে।';
  }
  return (err as { message?: string })?.message || 'Supabase Authentication সম্পন্ন করা যায়নি।';
}

function createSupabaseAuthBackedService(): FirebaseAuthService {
  const waitUntilReady = async (
    timeoutMs = 5000
  ): Promise<FirebaseAuthIdentity | null> => {
    const client = getSupabaseBrowserClient();
    if (!client) return null;
    try {
      const res = await Promise.race([
        client.auth.getSession(),
        new Promise<{ data: { session: null } }>((resolve) =>
          setTimeout(() => resolve({ data: { session: null } }), timeoutMs)
        ),
      ]);
      return supabaseUserToIdentity(res.data?.session?.user);
    } catch {
      return null;
    }
  };

  const getCurrentIdentity = async (
    forceRefresh = false
  ): Promise<FirebaseAuthIdentity | null> => {
    const client = getSupabaseBrowserClient();
    if (!client) return null;
    try {
      if (forceRefresh) {
        const refreshed = await client.auth.refreshSession();
        if (refreshed.data?.session?.user) {
          return supabaseUserToIdentity(refreshed.data.session.user);
        }
      }
      const { data } = await client.auth.getSession();
      return supabaseUserToIdentity(data?.session?.user);
    } catch {
      return null;
    }
  };

  const subscribeIdentity = (
    listener: (identity: FirebaseAuthIdentity | null, ready: boolean) => void
  ): (() => void) => {
    const client = getSupabaseBrowserClient();
    if (!client) {
      listener(null, true);
      return () => {};
    }

    let active = true;
    client.auth
      .getSession()
      .then(({ data }) => {
        if (!active) return;
        listener(supabaseUserToIdentity(data?.session?.user), true);
      })
      .catch(() => {
        if (active) listener(null, true);
      });

    const { data: sub } = client.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      listener(supabaseUserToIdentity(session?.user), true);
    });

    return () => {
      active = false;
      sub?.subscription?.unsubscribe();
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
        message: emailCheck.error || 'সঠিক অ্যাডমিন ইমেইল লিখুন।',
      };
    }
    if (!password) {
      return {
        success: false,
        code: 'auth/missing-password',
        message: 'অনুগ্রহ করে পাসওয়ার্ড লিখুন।',
      };
    }
    const client = getSupabaseBrowserClient();
    if (!client || !isSupabaseConfigured()) {
      return {
        success: false,
        code: 'auth/not-initialized',
        message: 'Supabase Auth কনফিগার করা নেই।',
      };
    }

    try {
      const { data, error } = await client.auth.signInWithPassword({
        email: emailCheck.normalizedEmail,
        password,
      });
      if (error || !data?.user) {
        return {
          success: false,
          code: 'auth/invalid-credential',
          identity: null,
          message: mapSupabaseAuthErrorBn(error),
        };
      }
      const identity = supabaseUserToIdentity(data.user);
      if (options?.requireAdmin && !identity?.isAdmin) {
        await signOutSupabaseSession();
        return {
          success: false,
          code: 'auth/unauthorized-admin',
          identity: null,
          message:
            'এই অ্যাকাউন্টটিতে অ্যাডমিন অনুমতি নেই। অনুগ্রহ করে অনুমোদিত প্রধান শিক্ষক / সুপার অ্যাডমিন অ্যাকাউন্ট দিয়ে লগইন করুন।',
        };
      }
      return {
        success: true,
        identity,
        message: `Supabase ক্লাউডে সফলভাবে সাইন-ইন সম্পন্ন হয়েছে (${identity?.email || emailCheck.normalizedEmail})।`,
      };
    } catch (err) {
      return {
        success: false,
        code: 'auth/unknown',
        identity: null,
        message: mapSupabaseAuthErrorBn(err),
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

    const pair = decodeSupabaseSessionCustomToken(token);
    if (!pair) {
      return {
        success: false,
        code: 'auth/invalid-custom-token',
        message: 'ক্লাউড সেশন টোকেন ফরম্যাট সঠিক নয়। অনুগ্রহ করে পুনরায় লগইন করুন।',
      };
    }

    const session = await setSupabaseSessionTokens(pair);
    const identity = supabaseUserToIdentity(session?.user);
    if (!identity || identity.role === 'unauthorized') {
      await signOutSupabaseSession();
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
      message: 'Supabase ক্লাউড সেশন সফলভাবে সক্রিয় হয়েছে।',
    };
  };

  const sendPasswordReset = async (
    email: string
  ): Promise<FirebaseAuthOperationResult> => {
    const emailCheck = validateFirebaseEmailInput(email);
    if (!emailCheck.valid) {
      return {
        success: false,
        code: 'auth/invalid-email',
        message: emailCheck.error || 'সঠিক ইমেইল লিখুন।',
      };
    }
    const client = getSupabaseBrowserClient();
    if (!client) {
      return {
        success: false,
        code: 'auth/not-initialized',
        message: 'Supabase Auth সক্রিয় নয়।',
      };
    }
    try {
      const redirectTo =
        typeof window !== 'undefined' ? `${window.location.origin}/login/?recovery=1` : undefined;
      const { error } = await client.auth.resetPasswordForEmail(
        emailCheck.normalizedEmail,
        redirectTo ? { redirectTo } : undefined
      );
      if (error) {
        return {
          success: false,
          code: 'auth/reset-failed',
          message: mapSupabaseAuthErrorBn(error),
        };
      }
      return {
        success: true,
        message: `${emailCheck.normalizedEmail} ঠিকানায় পাসওয়ার্ড রিসেট লিংক পাঠানো হয়েছে। ইনবক্স বা স্প্যাম ফোল্ডার চেক করুন।`,
      };
    } catch (err) {
      return {
        success: false,
        code: 'auth/unknown',
        message: mapSupabaseAuthErrorBn(err),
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
    const client = getSupabaseBrowserClient();
    if (!client) {
      return {
        success: false,
        code: 'auth/not-initialized',
        message: 'Supabase Auth সক্রিয় নয়।',
      };
    }
    try {
      const { data: sessData } = await client.auth.getSession();
      const email = sessData?.session?.user?.email;
      if (!email) {
        return {
          success: false,
          code: 'auth/no-current-user',
          message: 'পাসওয়ার্ড পরিবর্তন করতে আগে আপনার ক্লাউড অ্যাকাউন্ট দিয়ে লগইন করুন।',
        };
      }
      const reauth = await client.auth.signInWithPassword({
        email,
        password: currentPassword,
      });
      if (reauth.error) {
        return {
          success: false,
          code: 'auth/wrong-password',
          message: 'বর্তমান পাসওয়ার্ডটি সঠিক নয়।',
        };
      }
      const { error } = await client.auth.updateUser({ password: newPassword });
      if (error) {
        return {
          success: false,
          code: 'auth/update-failed',
          message: mapSupabaseAuthErrorBn(error),
        };
      }
      return {
        success: true,
        message:
          'ক্লাউড পাসওয়ার্ড সফলভাবে আপডেট হয়েছে! এখন থেকে সব ডিভাইসে এই নতুন পাসওয়ার্ড দিয়ে লগইন করতে পারবেন।',
      };
    } catch (err) {
      return {
        success: false,
        code: 'auth/unknown',
        message: mapSupabaseAuthErrorBn(err),
      };
    }
  };

  const refreshClaims = async (): Promise<FirebaseAuthIdentity | null> => {
    return getCurrentIdentity(true);
  };

  const signOutUser = async (): Promise<void> => {
    await signOutSupabaseSession();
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

async function resolveCompatUserIdentity(
  user: MinimalFirebaseUser | null,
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
    return resolveCompatUserIdentity(authInstance.currentUser, deps, false);
  };

  const getCurrentIdentity = async (
    forceRefresh = false
  ): Promise<FirebaseAuthIdentity | null> => {
    const authInstance = deps.getAuthInstance();
    if (!authInstance || !authInstance.currentUser) return null;
    return resolveCompatUserIdentity(authInstance.currentUser, deps, forceRefresh);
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

      resolveCompatUserIdentity(user, deps, false)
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
        message: emailCheck.error || 'সঠিক ইমেইল লিখুন।',
      };
    }

    if (!password) {
      return {
        success: false,
        code: 'auth/missing-password',
        message: 'অনুগ্রহ করে পাসওয়ার্ড লিখুন।',
      };
    }

    const authInstance = deps.getAuthInstance();
    if (!authInstance) {
      return {
        success: false,
        code: 'auth/not-initialized',
        message: 'ক্লাউড Auth সক্রিয় নয়।',
      };
    }

    try {
      const cred = await deps.signInWithEmailAndPasswordFn(
        authInstance,
        emailCheck.normalizedEmail,
        password
      );
      const identity = await resolveCompatUserIdentity(cred.user, deps, true);
      if (options?.requireAdmin && !identity?.isAdmin) {
        await deps.signOutFn(authInstance).catch(() => {});
        return {
          success: false,
          code: 'auth/unauthorized-admin',
          identity: null,
          message:
            'এই অ্যাকাউন্টটিতে অ্যাডমিন অনুমতি নেই। অনুগ্রহ করে অনুমোদিত অ্যাডমিন ইমেইল দিয়ে লগইন করুন।',
        };
      }
      return {
        success: true,
        identity,
        message: `ক্লাউডে সফলভাবে সাইন-ইন সম্পন্ন হয়েছে (${identity?.email || emailCheck.normalizedEmail})।`,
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
    if (!authInstance || !deps.signInWithCustomTokenFn) {
      return {
        success: false,
        code: 'auth/not-initialized',
        message: 'ক্লাউড Auth সক্রিয় নয়।',
      };
    }

    try {
      const cred = await deps.signInWithCustomTokenFn(authInstance, token);
      const identity = await resolveCompatUserIdentity(cred.user, deps, true);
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
        message: emailCheck.error || 'সঠিক ইমেইল লিখুন।',
      };
    }

    const authInstance = deps.getAuthInstance();
    if (!authInstance) {
      return {
        success: false,
        code: 'auth/not-initialized',
        message: 'ক্লাউড Auth সক্রিয় নয়।',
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
        message: 'পাসওয়ার্ড পরিবর্তন করতে আগে লগইন করুন।',
      };
    }

    try {
      const cred = deps.emailCredentialFn(user.email, currentPassword);
      await deps.reauthenticateWithCredentialFn(user, cred);
      await deps.updatePasswordFn(user, newPassword);
      return {
        success: true,
        message: 'পাসওয়ার্ড সফলভাবে আপডেট হয়েছে।',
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
    if (authInstance) {
      await deps.signOutFn(authInstance);
    }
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

export const firebaseAuthService: FirebaseAuthService = createSupabaseAuthBackedService();

export type FirebaseAppLike = unknown;
export type AuthLike = unknown;
export type PersistenceLike = unknown;
export type PopupRedirectResolverLike = unknown;

/**
 * Primary Cloud Admin UID synchronized with backend RBAC rules.
 */
export const DESIGNATED_FIREBASE_ADMIN_UID = 'sXHTp7LN7We9PxBaeCPPhcTpoXo1';

export type FirebaseAuthRole = 'super_admin' | 'admin' | 'accounts' | 'teacher' | 'unauthorized';

export interface MinimalFirebaseUser {
  uid: string;
  email: string | null;
  displayName?: string | null;
  emailVerified?: boolean;
  isAnonymous?: boolean;
}

export interface FirebaseAuthIdentity {
  uid: string;
  email: string | null;
  displayName: string | null;
  emailVerified: boolean;
  role: FirebaseAuthRole;
  teacherId: string | null;
  accountId?: string | null;
  isSuperAdmin?: boolean;
  isAdmin: boolean;
  isAccounts?: boolean;
  isTeacher: boolean;
  claims: Record<string, unknown>;
}

export interface EmailValidationResult {
  valid: boolean;
  normalizedEmail: string;
  error?: string;
}

export interface PasswordChangeValidationResult {
  valid: boolean;
  error?: string;
}

export interface InitializeModularAuthDeps {
  isBrowser: boolean;
  initializeAuthFn: (
    app: FirebaseAppLike,
    deps: {
      popupRedirectResolver?: PopupRedirectResolverLike;
      persistence?: PersistenceLike | PersistenceLike[];
    }
  ) => AuthLike;
  getAuthFn: (app: FirebaseAppLike) => AuthLike;
  popupRedirectResolver?: PopupRedirectResolverLike;
  persistenceOrder: PersistenceLike[];
}

export function initializeModularAuth(
  app: FirebaseAppLike,
  deps: InitializeModularAuthDeps
): AuthLike {
  if (!deps.isBrowser) {
    return deps.getAuthFn(app);
  }
  try {
    return deps.initializeAuthFn(app, {
      popupRedirectResolver: deps.popupRedirectResolver,
      persistence: deps.persistenceOrder,
    });
  } catch {
    return deps.getAuthFn(app);
  }
}

export function resolveFirebaseIdentity(
  user: MinimalFirebaseUser | null | undefined,
  claims: Record<string, unknown> | null | undefined
): FirebaseAuthIdentity | null {
  if (!user || user.isAnonymous || !user.uid) {
    return null;
  }

  const safeClaims: Record<string, unknown> =
    claims && typeof claims === 'object' ? { ...claims } : {};
  const claimRole = typeof safeClaims.role === 'string' ? safeClaims.role : '';
  const teacherId =
    typeof safeClaims.teacherId === 'string' && safeClaims.teacherId.trim()
      ? safeClaims.teacherId.trim()
      : null;
  const accountId =
    typeof safeClaims.accountId === 'string' && safeClaims.accountId.trim()
      ? safeClaims.accountId.trim()
      : null;

  const hasUnverifiedClaimEmail =
    'email' in safeClaims &&
    safeClaims.email != null &&
    safeClaims.email_verified === false;
  const isDesignatedRoot = user.uid === DESIGNATED_FIREBASE_ADMIN_UID;
  const isSuperAdmin =
    isDesignatedRoot || (claimRole === 'super_admin' && !hasUnverifiedClaimEmail);
  const isAdmin =
    isSuperAdmin || (claimRole === 'admin' && !hasUnverifiedClaimEmail);
  const isAccounts =
    !isAdmin && claimRole === 'accounts' && !hasUnverifiedClaimEmail;
  const isTeacher = !isAdmin && !isAccounts && claimRole === 'teacher';
  const role: FirebaseAuthRole =
    claimRole === 'super_admin' && !hasUnverifiedClaimEmail
      ? 'super_admin'
      : isAdmin
        ? 'admin'
        : isAccounts
          ? 'accounts'
          : isTeacher
            ? 'teacher'
            : 'unauthorized';

  return {
    uid: user.uid,
    email: user.email ? user.email.trim().toLowerCase() : null,
    displayName: user.displayName || null,
    emailVerified: Boolean(user.emailVerified),
    role,
    teacherId,
    accountId,
    isSuperAdmin,
    isAdmin,
    isAccounts,
    isTeacher,
    claims: safeClaims,
  };
}

export function toAuthorizedCloudAdminMeta(
  identity: FirebaseAuthIdentity | null | undefined
): { uid: string; email: string | null } | null {
  if (!identity || !identity.isAdmin) return null;
  return {
    uid: identity.uid,
    email: identity.email,
  };
}

export interface AuthenticatedCloudSessionMeta {
  uid: string;
  email: string | null;
  role: FirebaseAuthRole;
  isSuperAdmin: boolean;
  isAdmin: boolean;
  isAccounts: boolean;
  isTeacher: boolean;
  teacherId: string | null;
  accountId: string | null;
}

export function toAuthenticatedCloudSessionMeta(
  identity: FirebaseAuthIdentity | null | undefined
): AuthenticatedCloudSessionMeta | null {
  if (!identity || identity.role === 'unauthorized') return null;
  return {
    uid: identity.uid,
    email: identity.email,
    role: identity.role,
    isSuperAdmin: Boolean(identity.isSuperAdmin),
    isAdmin: Boolean(identity.isAdmin),
    isAccounts: Boolean(identity.isAccounts),
    isTeacher: Boolean(identity.isTeacher),
    teacherId: identity.teacherId ?? null,
    accountId: identity.accountId ?? null,
  };
}

export function validateFirebaseEmailInput(rawEmail: string): EmailValidationResult {
  const normalizedEmail = (rawEmail || '').trim().toLowerCase();
  if (!normalizedEmail) {
    return {
      valid: false,
      normalizedEmail: '',
      error: 'অনুগ্রহ করে আপনার নিবন্ধিত Firebase ইমেইল লিখুন।',
    };
  }
  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  if (!emailPattern.test(normalizedEmail)) {
    return {
      valid: false,
      normalizedEmail,
      error:
        'সঠিক Firebase ইমেইল দিন (যেমন: yourname@gmail.com)। লোকাল "admin" আইডি এখানে ব্যবহারযোগ্য নয়।',
    };
  }
  return { valid: true, normalizedEmail };
}

export function validateNewFirebasePassword(
  currentPassword: string,
  newPassword: string,
  confirmPassword: string
): PasswordChangeValidationResult {
  if (!currentPassword || !currentPassword.trim()) {
    return { valid: false, error: 'বর্তমান Firebase পাসওয়ার্ড লিখুন।' };
  }
  if (!newPassword || !newPassword.trim() || newPassword.trim() !== newPassword || newPassword.length < 8) {
    return {
      valid: false,
      error: 'নতুন পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে (শুরু বা শেষে ফাঁকা স্পেস ছাড়া)।',
    };
  }
  if (newPassword !== confirmPassword) {
    return {
      valid: false,
      error: 'নতুন পাসওয়ার্ড ও নিশ্চিতকরণ পাসওয়ার্ড মিলছে না।',
    };
  }
  if (newPassword === currentPassword) {
    return {
      valid: false,
      error: 'নতুন পাসওয়ার্ডটি বর্তমান পাসওয়ার্ডের চেয়ে ভিন্ন হতে হবে।',
    };
  }
  return { valid: true };
}

export function mapFirebase13AuthError(error: unknown): string {
  const errObj = error as { code?: string; message?: string } | null | undefined;
  const code = typeof errObj?.code === 'string' ? errObj.code : '';
  const msg = typeof errObj?.message === 'string' ? errObj.message : '';

  if (
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found'
  ) {
    return 'ভুল Firebase ইমেইল অথবা পাসওয়ার্ড। অনুগ্রহ করে সঠিক তথ্য দিয়ে আবার চেষ্টা করুন।';
  }
  if (code === 'auth/invalid-email') {
    return 'সঠিক Firebase ইমেইল ঠিকানা লিখুন।';
  }
  if (code === 'auth/user-disabled') {
    return 'এই Firebase অ্যাকাউন্টটি নিষ্ক্রিয় করা আছে। Firebase Console থেকে সক্রিয় করুন।';
  }
  if (code === 'auth/too-many-requests') {
    return 'অতিরিক্ত ভুল চেষ্টার কারণে সাময়িকভাবে ব্লক করা হয়েছে। কিছুক্ষণ অপেক্ষা করে আবার চেষ্টা করুন।';
  }
  if (code === 'auth/network-request-failed') {
    return 'ইন্টারনেট সংযোগ পাওয়া যায়নি। নেটওয়ার্ক চালু করে আবার চেষ্টা করুন।';
  }
  if (code === 'auth/requires-recent-login') {
    return 'নিরাপত্তার কারণে পাসওয়ার্ড পরিবর্তনের আগে অনুগ্রহ করে পুনরায় লগইন করুন।';
  }
  if (code === 'auth/weak-password') {
    return 'পাসওয়ার্ডটি যথেষ্ট শক্তিশালী নয়। কমপক্ষে ৮ অক্ষরের শক্তিশালী পাসওয়ার্ড দিন।';
  }
  if (code === 'auth/operation-not-allowed') {
    return 'Firebase Console-এ Email/Password Sign-In চালু নেই। Authentication → Sign-in method থেকে চালু করুন।';
  }
  return msg || 'Firebase Authentication সম্পন্ন করা যায়নি।';
}

'use client';

import { smsService } from './smsService';
import { settingsService } from './settingsService';
import { auditTrailService } from './auditTrailService';
import { hashPassword, verifyPassword } from '@/lib/passwordUtils';
import { isFirebaseConfigured } from '@/lib/firebase';
import { buildApiUrl, canSendAuthTokenToUrl } from '@/lib/apiOrigin';
import { DESIGNATED_FIREBASE_ADMIN_UID } from '@/lib/firebaseAuthCore';
import { firebaseAuthService } from './firebaseAuthService';
import {
  getRoleHomeRoute,
  ROLE_LABELS_BN,
  type SessionRole,
} from '@/lib/routeAccess';

export interface TeacherAccount {
  id: string; // TCH-101
  name: string;
  designation: string;
  subject: string;
  qualification: string;
  mobile: string;
  phone?: string;
  email: string;
  password?: string; // Legacy plaintext field (automatically migrated to passwordHash)
  passwordHash?: string;
  isClassTeacherOf?: string; // e.g. "8th - A"
  photo?: string;
  photoUrl?: string;
  signatureUrl?: string;
  indexNo?: string;
  bloodGroup?: string;
  dob?: string;
  mustChangePassword?: boolean;
  createdAt?: string;
  subjectSpecialty?: string;
  joiningDate?: string;
  status?: 'active' | 'inactive' | string;
  staffCategory?: 'teacher' | 'staff';
}

export function isCloudIdentityCompatibleWithSession(
  session: Pick<UserSession, 'role' | 'teacherId'> | null | undefined,
  identity:
    | {
        role?: string | null;
        uid?: string | null;
        teacherId?: string | null;
        isAdmin?: boolean;
        isSuperAdmin?: boolean;
      }
    | null
    | undefined
): boolean {
  if (!session || !identity) return false;
  const idRole = String(identity.role || '').trim().toLowerCase();
  if (!idRole || idRole === 'unauthorized') return false;

  if (session.role === 'super_admin' || session.role === 'admin') {
    return Boolean(
      identity.isAdmin ||
        identity.isSuperAdmin ||
        idRole === 'admin' ||
        idRole === 'super_admin'
    );
  }

  if (session.role === 'accounts') {
    return Boolean(
      idRole === 'accounts' ||
        identity.isAdmin ||
        identity.isSuperAdmin ||
        idRole === 'admin' ||
        idRole === 'super_admin'
    );
  }

  if (session.role === 'teacher') {
    if (idRole !== 'teacher') return false;
    const sessTid = String(session.teacherId || '').trim().toLowerCase();
    const rawUid = String(identity.uid || '').trim();
    const uidTid = rawUid.toLowerCase().startsWith('teacher_')
      ? rawUid.slice('teacher_'.length).trim().toLowerCase()
      : '';
    const idTid = String(identity.teacherId || '').trim().toLowerCase() || uidTid;
    if (sessTid && idTid && sessTid !== idTid) return false;
    return true;
  }

  return false;
}

export interface UserSession {
  role: SessionRole;
  accountId?: string;
  username?: string;
  teacherId?: string;
  teacherName?: string;
  cloudUid?: string;
  cloudEmail?: string;
  authSource?: 'firebase-cloud' | 'local-offline';
  loginAt?: number;
  lastActiveAt?: number;
  expiresAt?: number;
  mustChangePassword?: boolean;
  sig?: string;
}

/**
 * Security policy: unauthenticated client-side admin self-setup is STRICTLY forbidden
 * whenever Firebase Cloud Authentication is configured. Prevents any stranger on a new
 * PC or phone from choosing their own admin password and bypassing authentication.
 */
export function canAllowPublicAdminSelfSetup(opts?: {
  firebaseConfigured?: boolean;
  adminInitialized?: boolean;
}): boolean {
  const firebaseConfigured = opts?.firebaseConfigured ?? isFirebaseConfigured();
  if (firebaseConfigured) return false;
  const adminInitialized = opts?.adminInitialized ?? teacherAuthService.isAdminInitialized();
  return !adminInitialized;
}

const SESSION_PEPPER_STORAGE_KEY = 'sms_runtime_session_pepper';
let ephemeralSessionPepper: string | null = null;

function getSessionSigningSecret(): string {
  if (ephemeralSessionPepper) return ephemeralSessionPepper;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const existing = window.localStorage.getItem(SESSION_PEPPER_STORAGE_KEY);
      if (existing && existing.length >= 16) {
        ephemeralSessionPepper = existing;
        return existing;
      }
    }
    const bytes = new Uint8Array(16);
    if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
      globalThis.crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < bytes.length; i++) {
        bytes[i] = Math.floor(Math.random() * 256);
      }
    }
    const generated = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    ephemeralSessionPepper = generated;
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(SESSION_PEPPER_STORAGE_KEY, generated);
    }
    return generated;
  } catch {
    ephemeralSessionPepper = 'ephemeral_session_key_' + Date.now().toString(36);
    return ephemeralSessionPepper;
  }
}

function computeSessionSignature(s: UserSession): string {
  const actorId = s.teacherId || s.accountId || 'ROOT';
  const payload = `${getSessionSigningSecret()}|${s.role}|${actorId}|${s.loginAt || 0}|${s.expiresAt || 0}`;
  let h1 = 0xdeadbeef ^ payload.length;
  let h2 = 0x41c6ce57 ^ payload.length;
  for (let i = 0; i < payload.length; i++) {
    const ch = payload.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 'v2_' + (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}

export interface LockoutStatus {
  isLocked: boolean;
  remainingSeconds: number;
  attempts: number;
}

const MAX_FAILED_ATTEMPTS = 5;
const BASE_LOCKOUT_MS = 60 * 1000; // 1 minute
const REPEAT_LOCKOUT_MS = 5 * 60 * 1000; // 5 minutes on repeated locks

// Helper: Normalize phone numbers (convert Bengali digits, remove dashes/spaces/country code)
export function normalizePhoneNumber(raw?: string): string {
  if (!raw) return '';
  // Convert Bengali numerals to ASCII digits
  const toAscii = raw.replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)));
  // Extract digits only
  let digits = toAscii.replace(/\D/g, '');
  // Strip Bangladesh country code if present (+880 or 880) and restore dropped leading zero (10-digit Excel numbers)
  if (digits.startsWith('8801') && digits.length === 13) {
    digits = digits.slice(2);
  } else if (digits.length === 10 && digits.startsWith('1')) {
    digits = `0${digits}`;
  }
  return digits;
}

// Helper: Convert English numbers to Bengali numerals
export function toBnDigits(num: number | string): string {
  return String(num).replace(/[0-9]/g, (d) => '০১২৩৪৫৬৭৮৯'[parseInt(d, 10)]);
}

export const teacherAuthService = {
  // Get Current Active Session (SEC-104: with session timeout & integrity signature validation)
  getSession: (): UserSession | null => {
    if (typeof window !== 'undefined') {
      const stored = localStorage.getItem('sms_current_session');
      if (stored) {
        try {
          const session: UserSession = JSON.parse(stored);
          // 1. Check session expiry (default 24h lifetime)
          if (!session.expiresAt || Date.now() > session.expiresAt) {
            localStorage.removeItem('sms_current_session');
            return null;
          }
          // 2. Verify cryptographic session signature to block DevTools role spoofing
          const expectedSig = computeSessionSignature(session);
          if (!session.sig || session.sig !== expectedSig) {
            localStorage.removeItem('sms_current_session');
            return null;
          }
          return session;
        } catch (e) {
          console.error(e);
        }
      }
    }
    return null;
  },

  // Set Session with lifetime metadata & cryptographic integrity signature
  // Cloud-verified Firebase Admin sessions persist 30 days (sliding) so users never re-enter
  // credentials repeatedly on their own devices until they explicitly click Logout.
  setSession: (session: UserSession) => {
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem('sms_explicit_logout_at');
        sessionStorage.removeItem('sms_explicit_logout');
      } catch {}
      const now = Date.now();
      const defaultTtlMs =
        session.authSource === 'firebase-cloud'
          ? 30 * 24 * 60 * 60 * 1000 // 30 days persistent cloud session
          : 24 * 60 * 60 * 1000; // 24 hours local/teacher session
      const sessionWithTiming: UserSession = {
        ...session,
        loginAt: session.loginAt || now,
        lastActiveAt: now,
        expiresAt: session.expiresAt || (now + defaultTtlMs),
      };
      sessionWithTiming.sig = computeSessionSignature(sessionWithTiming);
      localStorage.setItem('sms_current_session', JSON.stringify(sessionWithTiming));
      window.dispatchEvent(new Event('storage'));
    }
  },

  isExplicitLogoutActive: (windowMs: number = 15_000): boolean => {
    if (typeof window === 'undefined') return false;
    try {
      if (sessionStorage.getItem('sms_explicit_logout') === '1') {
        const ts = Number(localStorage.getItem('sms_explicit_logout_at') || '0');
        if (!ts || Date.now() - ts <= windowMs) return true;
      }
      const ts = Number(localStorage.getItem('sms_explicit_logout_at') || '0');
      return ts > 0 && Date.now() - ts <= windowMs;
    } catch {
      return false;
    }
  },

  // Refresh active session activity timestamp & slide expiry window forward
  touchSession: () => {
    if (typeof window !== 'undefined') {
      const session = teacherAuthService.getSession();
      if (session) {
        const now = Date.now();
        const ttlMs =
          session.authSource === 'firebase-cloud'
            ? 30 * 24 * 60 * 60 * 1000
            : 24 * 60 * 60 * 1000;
        session.lastActiveAt = now;
        session.expiresAt = now + ttlMs;
        session.sig = computeSessionSignature(session);
        localStorage.setItem('sms_current_session', JSON.stringify(session));
      }
    }
  },

  /**
   * Seamless Cloud Auto-Resume:
   * If local session expired/cleared on a device where Firebase Auth (browserLocalPersistence)
   * still holds a verified Admin user (user did NOT explicitly log out), automatically restore
   * the Admin session without asking for their Firebase Email/Password again.
   */
  tryRestoreVerifiedCloudAdminSession: async (): Promise<UserSession | null> => {
    if (typeof window === 'undefined') return null;
    if (teacherAuthService.isExplicitLogoutActive()) return null;
    const existing = teacherAuthService.getSession();
    if (existing) return existing;
    if (process.env.NODE_ENV === 'test' || !isFirebaseConfigured()) return null;

    try {
      const { firebaseSyncService } = await import('./firebaseSyncService');
      const identity = await firebaseSyncService.getVerifiedCloudIdentity();
      if (!identity || identity.role === 'unauthorized') return null;

      const resolvedRole: SessionRole = identity.isSuperAdmin
        ? 'super_admin'
        : identity.role === 'accounts'
          ? 'accounts'
          : identity.role === 'teacher'
            ? 'teacher'
            : 'admin';

      const restored: UserSession = {
        role: resolvedRole,
        accountId: identity.accountId || undefined,
        teacherId: identity.teacherId || undefined,
        teacherName: identity.displayName || ROLE_LABELS_BN[resolvedRole],
        cloudUid: identity.uid,
        cloudEmail: identity.email || undefined,
        authSource: 'firebase-cloud',
      };
      teacherAuthService.setSession(restored);
      return teacherAuthService.getSession();
    } catch {
      return null;
    }
  },

  // Get all registered teachers (union of sms_rbac_teachers and sms_teachers_list, preserving signatures & metadata)
  getAllTeachers: (): TeacherAccount[] => {
    if (typeof window === 'undefined') return [];
    const byId = new Map<string, any>();
    const order: string[] = [];

    const ingest = (rawStr: string | null, preferExisting: boolean) => {
      if (!rawStr) return;
      try {
        const list = JSON.parse(rawStr);
        if (!Array.isArray(list)) return;
        for (const item of list) {
          if (!item || !item.id) continue;
          const id = String(item.id);
          const prev = byId.get(id);
          if (!prev) {
            order.push(id);
            byId.set(id, { ...item });
          } else if (preferExisting) {
            byId.set(id, {
              ...item,
              ...prev,
              phone: prev.phone || item.phone || item.mobile || '',
              mobile: prev.mobile || prev.phone || item.mobile || item.phone || '',
              passwordHash: prev.passwordHash || prev.password || item.passwordHash || item.password || '',
              photoUrl: prev.photoUrl || prev.photo || item.photoUrl || item.photo || undefined,
              signatureUrl: prev.signatureUrl || prev.signature || item.signatureUrl || item.signature || undefined,
              qualification: prev.qualification || item.qualification || undefined,
              indexNo: prev.indexNo || item.indexNo || undefined,
              bloodGroup: prev.bloodGroup || item.bloodGroup || undefined,
              dob: prev.dob || item.dob || undefined,
            });
          } else {
            byId.set(id, { ...prev, ...item });
          }
        }
      } catch {}
    };

    ingest(localStorage.getItem('sms_rbac_teachers'), false);
    ingest(localStorage.getItem('sms_teachers_list'), true);

    return order.map((id) => {
      const t = byId.get(id);
      const rawStatus = String(t.status ?? 'active').trim().toLowerCase();
      const isInactive = ['inactive', 'disabled', 'suspended', 'terminated', 'resigned', 'archived'].includes(
        rawStatus
      );
      const pwdHash = t.passwordHash || t.password || '';
      return {
        id: String(t.id),
        name: String(t.name || ''),
        designation: t.designation || 'সহকারী শিক্ষক',
        subject:
          t.subjectSpecialty ||
          (t.subject && t.subject !== 'সাধারণ' ? t.subject : '') ||
          t.subject ||
          'সাধারণ',
        qualification: t.qualification || 'B.A / B.Sc',
        mobile: t.phone || t.mobile || '',
        phone: t.phone || t.mobile || '',
        email: t.email || `${String(t.id || 'teacher').toLowerCase()}@school.edu.bd`,
        passwordHash: pwdHash,
        photo: t.photo || t.photoUrl || undefined,
        photoUrl: t.photoUrl || t.photo || undefined,
        signatureUrl: t.signatureUrl || t.signature || undefined,
        indexNo: t.indexNo || undefined,
        bloodGroup: t.bloodGroup || undefined,
        dob: t.dob || undefined,
        mustChangePassword:
          t.mustChangePassword !== undefined ? Boolean(t.mustChangePassword) : Boolean(pwdHash),
        createdAt: t.createdAt || undefined,
        subjectSpecialty: t.subjectSpecialty || undefined,
        joiningDate: t.joiningDate || undefined,
        status: isInactive ? 'inactive' : 'active',
        staffCategory:
          t.staffCategory === 'staff'
            ? 'staff'
            : t.staffCategory === 'teacher'
              ? 'teacher'
              : undefined,
      };
    });
  },

  // Find a teacher by their Phone Number or ID
  findTeacherByPhone: (phoneOrId: string): TeacherAccount | undefined => {
    if (!phoneOrId) return undefined;
    const cleanDigits = normalizePhoneNumber(phoneOrId);
    const cleanLower = phoneOrId.trim().toLowerCase();
    const teachers = teacherAuthService.getAllTeachers();

    return teachers.find((t: any) => {
      const tDigits = normalizePhoneNumber(t.phone || t.mobile);
      return (
        (cleanDigits.length >= 10 && tDigits === cleanDigits) ||
        (t.id && t.id.toLowerCase() === cleanLower) ||
        (t.phone && t.phone.trim() === phoneOrId.trim()) ||
        (t.mobile && t.mobile.trim() === phoneOrId.trim())
      );
    });
  },

  // SEC-105: Check Brute-Force lockout status for an identifier
  getLockoutStatus: (identifier: string): LockoutStatus => {
    if (typeof window === 'undefined') return { isLocked: false, remainingSeconds: 0, attempts: 0 };
    const clean = identifier.trim().toLowerCase();
    const digits = normalizePhoneNumber(clean);
    const key = 'sms_auth_lock_' + (digits.length >= 10 ? digits : clean);
    const raw = localStorage.getItem(key);
    if (!raw) return { isLocked: false, remainingSeconds: 0, attempts: 0 };
    try {
      const data = JSON.parse(raw);
      const now = Date.now();
      if (data.lockedUntil && data.lockedUntil > now) {
        const remainingSeconds = Math.ceil((data.lockedUntil - now) / 1000);
        return { isLocked: true, remainingSeconds, attempts: data.attempts || MAX_FAILED_ATTEMPTS };
      }
      if (data.lockedUntil && data.lockedUntil <= now) {
        localStorage.removeItem(key);
        return { isLocked: false, remainingSeconds: 0, attempts: 0 };
      }
      return { isLocked: false, remainingSeconds: 0, attempts: data.attempts || 0 };
    } catch (e) {
      localStorage.removeItem(key);
      return { isLocked: false, remainingSeconds: 0, attempts: 0 };
    }
  },

  // SEC-105: Record failed attempt and trigger progressive lockout
  recordFailedAttempt: (identifier: string): { isNewlyLocked: boolean; remainingSeconds: number; attempts: number } => {
    if (typeof window === 'undefined') return { isNewlyLocked: false, remainingSeconds: 0, attempts: 1 };
    const clean = identifier.trim().toLowerCase();
    const digits = normalizePhoneNumber(clean);
    const key = 'sms_auth_lock_' + (digits.length >= 10 ? digits : clean);
    const raw = localStorage.getItem(key);
    let data = { attempts: 0, lockedUntil: 0, lockCount: 0 };
    if (raw) {
      try { data = JSON.parse(raw); } catch (e) {}
    }

    data.attempts = (data.attempts || 0) + 1;
    let isNewlyLocked = false;
    let remainingSeconds = 0;

    if (data.attempts >= MAX_FAILED_ATTEMPTS) {
      isNewlyLocked = true;
      data.lockCount = (data.lockCount || 0) + 1;
      const duration = data.lockCount > 1 ? REPEAT_LOCKOUT_MS : BASE_LOCKOUT_MS;
      data.lockedUntil = Date.now() + duration;
      remainingSeconds = Math.ceil(duration / 1000);
    }

    localStorage.setItem(key, JSON.stringify(data));
    return { isNewlyLocked, remainingSeconds, attempts: data.attempts };
  },

  // SEC-105: Clear failed attempts on successful authentication
  clearFailedAttempts: (identifier: string) => {
    if (typeof window === 'undefined') return;
    const clean = identifier.trim().toLowerCase();
    const digits = normalizePhoneNumber(clean);
    const key = 'sms_auth_lock_' + (digits.length >= 10 ? digits : clean);
    localStorage.removeItem(key);
  },

  // Check if initial admin password has been configured (no hardcoded password fallback)
  isAdminInitialized: (): boolean => {
    if (typeof window === 'undefined') return false;
    return Boolean(localStorage.getItem('sms_admin_password'));
  },

  // First-time Admin Password Setup (rejects weak/default passwords & hashes via PBKDF2)
  initializeAdminPassword: async (
    newPassword: string,
    adminIdentifier = 'admin'
  ): Promise<{ success: boolean; message: string }> => {
    if (typeof window === 'undefined') {
      return { success: false, message: 'ব্রাউজার এনভায়রনমেন্ট পাওয়া যায়নি।' };
    }
    if (localStorage.getItem('sms_admin_password')) {
      return { success: false, message: 'অ্যাডমিন পাসওয়ার্ড ইতিমধ্যেই সেট করা আছে। লগইন করে পরিবর্তন করুন।' };
    }
    const cleanPass = newPassword.trim();
    const lowerPass = cleanPass.toLowerCase();
    if (cleanPass.length < 6) {
      return { success: false, message: 'নিরাপত্তার জন্য পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।' };
    }
    if (
      /^(.)\1+$/.test(cleanPass) ||
      '0123456789'.includes(cleanPass) ||
      '9876543210'.includes(cleanPass) ||
      lowerPass === 'password' ||
      lowerPass === 'qwerty' ||
      (lowerPass.startsWith('admin') && cleanPass.length <= 8)
    ) {
      return { success: false, message: 'অনুগ্রহ করে আরও শক্তিশালী পাসওয়ার্ড দিন (সহজ বা ধারাবাহিক সংখ্যা নয়)।' };
    }

    const cleanId = adminIdentifier.trim() || 'admin';
    const secureHash = await hashPassword(cleanPass);
    localStorage.setItem('sms_admin_password', secureHash);
    localStorage.setItem('sms_admin_phone', cleanId);
    auditTrailService.addLog({
      action: 'ADMIN_INITIAL_SETUP',
      category: 'Security',
      details: `প্রথমবার অ্যাডমিন পাসওয়ার্ড সেটআপ সম্পন্ন হয়েছে (আইডি: ${cleanId})।`,
      performedBy: cleanId,
      severity: 'info',
      status: 'Success'
    });
    return { success: true, message: 'অ্যাডমিন পাসওয়ার্ড সফলভাবে সেট করা হয়েছে!' };
  },

  // Unified Login (Teacher User ID is Phone Number, Admin is 'admin' or admin phone)
  // SEC-102: Uses PBKDF2 WebCrypto verification with transparent legacy migration
  // SEC-105: Enforces brute-force lockout & enterprise security audit logging
  unifiedLogin: async (
    identifier: string,
    passwordInput: string
  ): Promise<{ success: boolean; message: string; role?: 'admin' | 'teacher'; teacher?: TeacherAccount; mustChangePassword?: boolean; requiresSetup?: boolean }> => {
    if (typeof window === 'undefined') return { success: false, message: 'ক্লিপবোর্ড বা ব্রাউজার অনুপস্থিত' };

    const cleanInput = identifier.trim();
    const cleanPass = passwordInput.trim();
    const inputDigits = normalizePhoneNumber(cleanInput);

    if (!cleanInput) {
      return { success: false, message: 'অনুগ্রহ করে ইউজার আইডি (ফোন নম্বর) লিখুন।' };
    }
    if (!cleanPass) {
      return { success: false, message: 'অনুগ্রহ করে পাসওয়ার্ড লিখুন।' };
    }

    // 0. SEC-105: Check Brute-Force Lockout Status
    const lockout = teacherAuthService.getLockoutStatus(cleanInput);
    if (lockout.isLocked) {
      auditTrailService.addLog({
        action: 'LOGIN_BLOCKED_LOCKOUT',
        category: 'Security',
        details: `লকড অ্যাকাউন্টে লগইন চেষ্টা প্রতিহত করা হয়েছে (আইডি: ${cleanInput}, বাকি: ${lockout.remainingSeconds} সেকেন্ড)`,
        performedBy: cleanInput,
        severity: 'danger',
        status: 'Blocked'
      });
      return {
        success: false,
        message: `নিরাপত্তা সতর্কতা: অতিরিক্ত ভুল চেষ্টার কারণে অ্যাকাউন্টটি সাময়িকভাবে লক করা আছে। অনুগ্রহ করে আর ${toBnDigits(lockout.remainingSeconds)} সেকেন্ড পর চেষ্টা করুন।`
      };
    }

    // 1. Check Admin Credentials
    const storedAdminPass = localStorage.getItem('sms_admin_password');
    const storedAdminPhone = (localStorage.getItem('sms_admin_phone') || 'admin').toLowerCase();
    const adminDigits = normalizePhoneNumber(storedAdminPhone);

    const isAdminIdentifier = 
      cleanInput.toLowerCase() === 'admin' || 
      cleanInput.toLowerCase() === 'headmaster' || 
      cleanInput.toLowerCase() === storedAdminPhone ||
      (inputDigits.length >= 10 && inputDigits === adminDigits) ||
      cleanInput === '01700000000';
    
    if (isAdminIdentifier) {
      if (!storedAdminPass) {
        return {
          success: false,
          requiresSetup: true,
          message: 'সিস্টেমে এখনো কোনো অ্যাডমিন পাসওয়ার্ড সেট করা হয়নি। প্রথমে অ্যাডমিন পাসওয়ার্ড সেটআপ করুন।'
        };
      }
      const verification = await verifyPassword(cleanPass, storedAdminPass);
      if (verification.valid) {
        // SEC-105: Clear failed attempts on valid login
        teacherAuthService.clearFailedAttempts(cleanInput);

        // SEC-102: Transparent Migration from legacy plaintext to PBKDF2 hash
        if (verification.needsRehash) {
          try {
            const secureHash = await hashPassword(cleanPass);
            localStorage.setItem('sms_admin_password', secureHash);
          } catch (e) {
            console.error('Failed to migrate admin password to secure hash', e);
          }
        }
        const isWeakLegacyPass = verification.needsRehash || cleanPass.length < 6;
        const session: UserSession = { role: 'admin', mustChangePassword: isWeakLegacyPass };
        teacherAuthService.setSession(session);
        auditTrailService.addLog({
          action: 'LOGIN_SUCCESS',
          category: 'Security',
          details: 'প্রধান শিক্ষক / অ্যাডমিন সফলভাবে লগইন করেছেন।',
          performedBy: 'অ্যাডমিন',
          severity: isWeakLegacyPass ? 'warning' : 'info',
          status: 'Success'
        });
        return {
          success: true,
          message: isWeakLegacyPass
            ? 'অ্যাডমিন হিসেবে লগইন সফল হয়েছে (নিরাপত্তার জন্য শক্তিশালী পাসওয়ার্ড সেট করুন)।'
            : 'প্রধান শিক্ষক / অ্যাডমিন হিসেবে লগইন সফল হয়েছে!',
          role: 'admin',
          mustChangePassword: isWeakLegacyPass
        };
      } else {
        // Failed admin password attempt
        const fail = teacherAuthService.recordFailedAttempt(cleanInput);
        if (fail.isNewlyLocked) {
          auditTrailService.addLog({
            action: 'LOGIN_BRUTE_FORCE_LOCKOUT',
            category: 'Security',
            details: `পরপর ৫ বার ভুল পাসওয়ার্ড দেওয়ার কারণে অ্যাডমিন একাউন্টটি লক করা হয়েছে (ইউজার: ${cleanInput})`,
            performedBy: cleanInput,
            severity: 'danger',
            status: 'Locked'
          });
          return {
            success: false,
            message: `নিরাপত্তা সতর্কতা: পরপর ৫ বার ভুল পাসওয়ার্ড দেওয়ার কারণে অ্যাডমিন একাউন্টটি ${toBnDigits(fail.remainingSeconds)} সেকেন্ডের জন্য লক করা হয়েছে।`
          };
        }
        const remaining = Math.max(0, MAX_FAILED_ATTEMPTS - fail.attempts);
        auditTrailService.addLog({
          action: 'LOGIN_FAILED',
          category: 'Security',
          details: `অ্যাডমিন লগইন ব্যর্থ (ভুল পাসওয়ার্ড, অবশিষ্ট সুযোগ: ${remaining})`,
          performedBy: cleanInput,
          severity: 'warning',
          status: 'Failed'
        });
        return {
          success: false,
          message: `অ্যাডমিন পাসওয়ার্ডটি ভুল হয়েছে! আর ${toBnDigits(remaining)} বার ভুল করলে একাউন্ট সাময়িকভাবে লক হয়ে যাবে।`
        };
      }
    }

    // 2. Check Teacher Accounts (Primary User ID = Teacher Phone Number)
    const teachers = teacherAuthService.getAllTeachers();

    const found = teachers.find((t: any) => {
      const tDigits = normalizePhoneNumber(t.phone || t.mobile);
      return (
        (inputDigits.length >= 10 && tDigits === inputDigits) ||
        (t.id && t.id.toLowerCase() === cleanInput.toLowerCase()) ||
        (t.phone && t.phone.trim().toLowerCase() === cleanInput.toLowerCase()) ||
        (t.mobile && t.mobile.trim().toLowerCase() === cleanInput.toLowerCase())
      );
    });

    if (found) {
      const storedTeacherPass = found.passwordHash || found.password || '';
      if (!storedTeacherPass) {
        return {
          success: false,
          message:
            found.staffCategory === 'staff'
              ? 'এই কর্মচারীর অ্যাকাউন্টে পোর্টাল লগইন অ্যাক্সেস চালু নেই।'
              : 'এই শিক্ষকের একাউন্টে এখনো পাসওয়ার্ড সেট করা হয়নি। প্রধান শিক্ষকের মাধ্যমে পাসওয়ার্ড সেট করুন অথবা ওটিপি রিসেট ব্যবহার করুন।'
        };
      }
      const verification = await verifyPassword(cleanPass, storedTeacherPass);
      if (verification.valid) {
        // SEC-105: Clear failed attempts on valid login
        teacherAuthService.clearFailedAttempts(cleanInput);

        // SEC-102: Transparent Migration from legacy plaintext to PBKDF2 hash
        if (verification.needsRehash) {
          try {
            const secureHash = await hashPassword(cleanPass);
            // Migrate in sms_rbac_teachers
            const storedRBAC = localStorage.getItem('sms_rbac_teachers');
            if (storedRBAC) {
              const list = JSON.parse(storedRBAC);
              const next = list.map((t: any) => t.id === found.id ? { ...t, passwordHash: secureHash } : t);
              localStorage.setItem('sms_rbac_teachers', JSON.stringify(next));
            }
            // Migrate in sms_teachers_list
            const storedTch = localStorage.getItem('sms_teachers_list');
            if (storedTch) {
              const list = JSON.parse(storedTch);
              const next = list.map((t: any) => t.id === found.id ? { ...t, passwordHash: secureHash } : t);
              localStorage.setItem('sms_teachers_list', JSON.stringify(next));
            }
          } catch (e) {
            console.error('Failed to migrate teacher password to secure hash', e);
          }
        }
        const session: UserSession = {
          role: 'teacher',
          teacherId: found.id,
          teacherName: found.name
        };
        teacherAuthService.setSession(session);
        auditTrailService.addLog({
          action: 'LOGIN_SUCCESS',
          category: 'Security',
          details: `শিক্ষক (${found.name}) সফলভাবে লগইন করেছেন।`,
          performedBy: found.name,
          severity: 'info',
          status: 'Success'
        });
        return { success: true, message: `স্বাগতম ${found.name}! সফলভাবে লগইন হয়েছে।`, role: 'teacher', teacher: found };
      } else {
        const fail = teacherAuthService.recordFailedAttempt(cleanInput);
        if (fail.isNewlyLocked) {
          auditTrailService.addLog({
            action: 'LOGIN_BRUTE_FORCE_LOCKOUT',
            category: 'Security',
            details: `পরপর ৫ বার ভুল পাসওয়ার্ড দেওয়ার কারণে শিক্ষক অ্যাকাউন্টটি লক করা হয়েছে (শিক্ষক: ${found.name})`,
            performedBy: cleanInput,
            severity: 'danger',
            status: 'Locked'
          });
          return {
            success: false,
            message: `নিরাপত্তা সতর্কতা: পরপর ৫ বার ভুল পাসওয়ার্ড দেওয়ার কারণে আপনার শিক্ষক অ্যাকাউন্টটি ${toBnDigits(fail.remainingSeconds)} সেকেন্ডের জন্য লক করা হয়েছে।`
          };
        }
        const remaining = Math.max(0, MAX_FAILED_ATTEMPTS - fail.attempts);
        auditTrailService.addLog({
          action: 'LOGIN_FAILED',
          category: 'Security',
          details: `শিক্ষক লগইন ব্যর্থ (শিক্ষক: ${found.name}, অবশিষ্ট সুযোগ: ${remaining})`,
          performedBy: cleanInput,
          severity: 'warning',
          status: 'Failed'
        });
        return {
          success: false,
          message: `পাসওয়ার্ডটি ভুল হয়েছে! আর ${toBnDigits(remaining)} বার ভুল করলে একাউন্ট সাময়িকভাবে লক হয়ে যাবে।`
        };
      }
    }

    // 2b. Cross-Device Teacher Login via Vercel Backend + Cloud Firestore (when not cached locally)
    if (typeof window !== 'undefined' && typeof fetch === 'function') {
      try {
        const apiBackendUrl = settingsService.getSettings().apiBackendUrl;
        const loginUrl = buildApiUrl('/api/auth/teacher-login/', { settingsBackendUrl: apiBackendUrl });
        const remoteRes = await fetch(loginUrl, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ identifier: cleanInput, phone: cleanInput, password: cleanPass }),
        });
        const remoteData = (await remoteRes.json().catch(() => null)) as {
          success?: boolean;
          error?: string;
          customToken?: string;
          teacher?: Record<string, any>;
        } | null;

        if (remoteRes.ok && remoteData?.success && remoteData.teacher) {
          const safeTeacher = { ...remoteData.teacher };
          delete safeTeacher.passwordHash;
          delete safeTeacher.password;

          teacherAuthService.clearFailedAttempts(cleanInput);
          try {
            const mergeIntoKey = (storageKey: string) => {
              const existingRaw = localStorage.getItem(storageKey);
              const existingList = existingRaw ? JSON.parse(existingRaw) : [];
              const prevMatch = Array.isArray(existingList)
                ? existingList.find((t: any) => t?.id === safeTeacher.id)
                : null;
              const mergedTeacher = prevMatch ? { ...prevMatch, ...safeTeacher } : safeTeacher;
              const nextList = Array.isArray(existingList)
                ? [
                    ...existingList.filter((t: any) => t?.id !== safeTeacher.id),
                    mergedTeacher,
                  ]
                : [mergedTeacher];
              localStorage.setItem(storageKey, JSON.stringify(nextList));
            };
            mergeIntoKey('sms_rbac_teachers');
            mergeIntoKey('sms_teachers_list');
          } catch {}

          let cloudUid: string | undefined;
          let cloudSignedIn = false;
          if (remoteData.customToken && isFirebaseConfigured()) {
            try {
              const { firebaseSyncService } = await import('./firebaseSyncService');
              const tokenRes = await firebaseSyncService.signInWithStaffCustomToken(
                remoteData.customToken
              );
              if (tokenRes.success && tokenRes.user) {
                cloudUid = tokenRes.user.uid;
                cloudSignedIn = true;
              }
            } catch {}
          }

          const session: UserSession = {
            role: 'teacher',
            teacherId: String(safeTeacher.id),
            teacherName: String(safeTeacher.name || 'শিক্ষক'),
            cloudUid,
            authSource: cloudSignedIn ? 'firebase-cloud' : 'local-offline',
            loginAt: Date.now(),
          };
          teacherAuthService.setSession(session);
          auditTrailService.addLog({
            action: 'LOGIN_SUCCESS',
            category: 'Security',
            details: `শিক্ষক (${safeTeacher.name}) ক্লাউড যাচাইয়ের মাধ্যমে লগইন করেছেন।`,
            performedBy: String(safeTeacher.name || cleanInput),
            severity: 'info',
            status: 'Success',
          });
          return {
            success: true,
            message: `স্বাগতম ${safeTeacher.name}! সফলভাবে লগইন হয়েছে।`,
            role: 'teacher',
            teacher: safeTeacher as TeacherAccount,
          };
        }

        if (remoteRes.status === 401 || remoteRes.status === 403) {
          teacherAuthService.recordFailedAttempt(cleanInput);
          return {
            success: false,
            message: remoteData?.error || 'মোবাইল নম্বর বা পাসওয়ার্ড/পিন ভুল হয়েছে।',
          };
        }
      } catch {
        // Offline or unreachable backend — fall through to local not-found response
      }
    }

    // 3. User Not Found - Record attempt against malicious probe
    const fail = teacherAuthService.recordFailedAttempt(cleanInput);
    if (fail.isNewlyLocked) {
      auditTrailService.addLog({
        action: 'LOGIN_BRUTE_FORCE_LOCKOUT',
        category: 'Security',
        details: `অস্তিত্বহীন আইডিতে পরপর ৫ বার ব্যর্থ লগইন চেষ্টা (আইডি: ${cleanInput})`,
        performedBy: cleanInput,
        severity: 'danger',
        status: 'Locked'
      });
      return {
        success: false,
        message: `নিরাপত্তা সতর্কতা: বারবার ব্যর্থ লগইন চেষ্টার কারণে প্রক্রিয়াটি ${toBnDigits(fail.remainingSeconds)} সেকেন্ডের জন্য লক করা হয়েছে।`
      };
    }
    const remaining = Math.max(0, MAX_FAILED_ATTEMPTS - fail.attempts);
    auditTrailService.addLog({
      action: 'LOGIN_FAILED',
      category: 'Security',
      details: `অস্তিত্বহীন আইডিতে লগইন চেষ্টা (আইডি: ${cleanInput})`,
      performedBy: cleanInput,
      severity: 'warning',
      status: 'Failed'
    });
    return {
      success: false,
      message: `এই ফোন নম্বর/ইউজার আইডি দিয়ে কোনো শিক্ষক পাওয়া যায়নি! (সতর্কতা: আর ${toBnDigits(remaining)} বার ভুল করলে সাময়িক লক হবে)`
    };
  },

  loginTeacher: (identifier: string, passwordInput: string) => {
    return teacherAuthService.unifiedLogin(identifier, passwordInput);
  },

  /**
   * Keeps this verified device's offline PBKDF2 admin password cache synchronized
   * immediately after a successful Firebase Cloud Auth password change.
   */
  syncVerifiedAdminOfflinePasswordHash: async (
    newPassword: string,
    adminEmail?: string | null
  ): Promise<void> => {
    if (typeof window === 'undefined' || !newPassword.trim()) return;
    try {
      const secureHash = await hashPassword(newPassword.trim());
      localStorage.setItem('sms_admin_password', secureHash);
      if (adminEmail && adminEmail.trim()) {
        localStorage.setItem('sms_admin_phone', adminEmail.trim().toLowerCase());
      }
    } catch {
      // Non-fatal if storage is restricted
    }
  },

  /**
   * Enterprise Cloud-First Admin Login (Single Sign-On for SchoolPro + Firebase Firestore):
   * - Verifies real Firebase Authentication + Admin UID/claim before granting Admin access.
   * - Blocks anonymous self-setup on fresh PCs / phones.
   * - Automatically pulls all school data from Cloud Firestore immediately upon verified login.
   * - Supports secure offline PBKDF2 fallback ONLY on an already-verified trusted device.
   */
  loginAdminWithCloudAuth: async (
    identifier: string,
    passwordInput: string,
    onSyncProgress?: (progress: { step: string; percent: number }) => void
  ): Promise<{
    success: boolean;
    message: string;
    role?: SessionRole;
    redirectTo?: string;
    cloudSynced?: boolean;
    studentCount?: number;
    requiresCloudAuth?: boolean;
    mustChangePassword?: boolean;
  }> => {
    if (typeof window === 'undefined') {
      return { success: false, message: 'ব্রাউজার এনভায়রনমেন্ট পাওয়া যায়নি।' };
    }

    const cleanInput = identifier.trim();
    const cleanPass = passwordInput.trim();
    if (!cleanInput || !cleanPass) {
      return { success: false, message: 'অনুগ্রহ করে অ্যাডমিন ইমেইল এবং পাসওয়ার্ড লিখুন।' };
    }

    const lockout = teacherAuthService.getLockoutStatus(cleanInput);
    if (lockout.isLocked) {
      return {
        success: false,
        message: `নিরাপত্তা সতর্কতা: অতিরিক্ত ভুল চেষ্টার কারণে অ্যাকাউন্টটি সাময়িকভাবে লক আছে। আর ${toBnDigits(lockout.remainingSeconds)} সেকেন্ড পর চেষ্টা করুন।`,
      };
    }

    const looksLikeEmail = cleanInput.includes('@') && cleanInput.includes('.');
    const cloudEnforced = isFirebaseConfigured();

    // 1. Brand-new PC / phone with Firebase configured: NEVER allow anonymous local self-setup!
    if (!looksLikeEmail && cloudEnforced && !teacherAuthService.isAdminInitialized()) {
      return {
        success: false,
        requiresCloudAuth: true,
        message:
          'নিরাপত্তার স্বার্থে নতুন পিসি বা মোবাইল থেকে কেউ নিজ থেকে অ্যাডমিন পাসওয়ার্ড সেট করতে পারবেন না। অনুগ্রহ করে Firebase Authentication-এ নিবন্ধিত অ্যাডমিন Email ও Password দিয়ে লগইন করুন।',
      };
    }

    // 2. Email-based Firebase Verified Cloud Admin Login
    if (looksLikeEmail && cloudEnforced) {
      const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine !== false;

      if (isOnline) {
        onSyncProgress?.({ step: 'Firebase অ্যাডমিন অ্যাকাউন্ট যাচাই হচ্ছে...', percent: 15 });
        const { firebaseSyncService } = await import('./firebaseSyncService');
        const cloudRes = await firebaseSyncService.signInCloudAdmin(cleanInput, cleanPass);

        if (cloudRes.success && cloudRes.user) {
          teacherAuthService.clearFailedAttempts(cleanInput);

          // Securely cache PBKDF2 hash locally ONLY on this verified device for future offline resilience
          try {
            const secureHash = await hashPassword(cleanPass);
            localStorage.setItem('sms_admin_password', secureHash);
            localStorage.setItem('sms_admin_phone', cleanInput.toLowerCase());
          } catch {
            // Non-fatal if storage quota is tight
          }

          const isSuper =
            cloudRes.user.uid === DESIGNATED_FIREBASE_ADMIN_UID ||
            Boolean((cloudRes as { identity?: { isSuperAdmin?: boolean } }).identity?.isSuperAdmin);
          const resolvedRole: SessionRole = isSuper ? 'super_admin' : 'admin';

          const session: UserSession = {
            role: resolvedRole,
            teacherName: isSuper ? 'সুপার অ্যাডমিন (প্রধান শিক্ষক)' : 'অ্যাডমিন',
            cloudUid: cloudRes.user.uid,
            cloudEmail: cloudRes.user.email || cleanInput,
            authSource: 'firebase-cloud',
          };
          teacherAuthService.setSession(session);

          // Non-blocking background hydration: NEVER stall login redirect on full-DB download.
          // Real-time `onSnapshot` + IndexedDB persistentLocalCache keep this browser synced,
          // and `ensureWorkspaceHydratedFromCloud` skips full pulls when local cache is already fresh.
          onSyncProgress?.({ step: 'লগইন সফল! ড্যাশবোর্ডে প্রবেশ করা হচ্ছে...', percent: 100 });
          void firebaseSyncService
            .ensureWorkspaceHydratedFromCloud({ reason: 'post-cloud-admin-login' })
            .catch((pullErr) => {
              console.warn('[TeacherAuth] Background cloud hydration note:', pullErr);
            });

          const cachedStudents = (() => {
            try {
              const raw = localStorage.getItem('sms_students');
              const parsed = raw ? JSON.parse(raw) : [];
              return Array.isArray(parsed) ? parsed.length : 0;
            } catch {
              return 0;
            }
          })();

          auditTrailService.addLog({
            action: 'CLOUD_ADMIN_LOGIN_SUCCESS',
            category: 'Security',
            details: `Firebase Cloud ${isSuper ? 'Super Admin' : 'Admin'} (${cloudRes.user.email || cleanInput}) সফলভাবে লগইন করেছেন (লাইভ ব্যাকগ্রাউন্ড সিঙ্ক সচল)।`,
            performedBy: cloudRes.user.email || cleanInput,
            severity: 'info',
            status: 'Success',
          });

          return {
            success: true,
            role: resolvedRole,
            redirectTo: getRoleHomeRoute(resolvedRole),
            cloudSynced: true,
            studentCount: cachedStudents,
            message: `ক্লাউড ${isSuper ? 'সুপার অ্যাডমিন' : 'অ্যাডমিন'} লগইন সফল! ড্যাশবোর্ড লোড হচ্ছে...`,
          };
        }

        // Handle explicit non-admin Firebase account rejection immediately
        if (cloudRes.errorCode === 'auth/not-admin') {
          auditTrailService.addLog({
            action: 'UNAUTHORIZED_ADMIN_LOGIN_BLOCKED',
            category: 'Security',
            details: `অ্যাডমিন অনুমতিবিহীন Firebase অ্যাকাউন্ট (${cleanInput}) ব্লক করা হয়েছে।`,
            performedBy: cleanInput,
            severity: 'danger',
            status: 'Blocked',
          });
          return {
            success: false,
            message: cloudRes.message,
          };
        }

        // Network dropped mid-request -> try cached offline fallback if this device was previously verified
        if (cloudRes.errorCode === 'auth/network-request-failed' && teacherAuthService.isAdminInitialized()) {
          const offlineFallback = await teacherAuthService.unifiedLogin(cleanInput, cleanPass);
          if (offlineFallback.success) {
            return {
              ...offlineFallback,
              cloudSynced: false,
              message: 'অফলাইন মোডে অ্যাডমিন লগইন সফল (ইন্টারনেট যুক্ত হলে ক্লাউড সিঙ্ক হবে)।',
            };
          }
        }

        // Invalid email/password -> record brute-force lockout attempt
        const fail = teacherAuthService.recordFailedAttempt(cleanInput);
        if (fail.isNewlyLocked) {
          return {
            success: false,
            message: `নিরাপত্তা সতর্কতা: পরপর ৫ বার ভুল চেষ্টার কারণে অ্যাকাউন্টটি ${toBnDigits(fail.remainingSeconds)} সেকেন্ডের জন্য লক করা হয়েছে।`,
          };
        }
        return {
          success: false,
          message: cloudRes.message || 'অ্যাডমিন ইমেইল বা পাসওয়ার্ড সঠিক নয়।',
        };
      }

      // Offline on a device: ONLY allow if this device was ALREADY verified before
      if (teacherAuthService.isAdminInitialized()) {
        const offlineRes = await teacherAuthService.unifiedLogin(cleanInput, cleanPass);
        if (offlineRes.success) {
          return {
            ...offlineRes,
            cloudSynced: false,
            message: 'অফলাইন মোডে লগইন সফল (ইন্টারনেট সংযোগ পেলে ক্লাউড সিঙ্ক হবে)।',
          };
        }
        return offlineRes;
      }

      return {
        success: false,
        requiresCloudAuth: true,
        message: 'নতুন ডিভাইসে প্রথমবার অ্যাডমিন লগইনের জন্য ইন্টারনেট সংযোগ প্রয়োজন।',
      };
    }

    // 3. Existing already-initialized trusted local PC fallback (e.g. legacy local 'admin')
    return teacherAuthService.unifiedLogin(cleanInput, cleanPass);
  },

  /**
   * Unified 4-Role Smart Login (Super Admin, Admin, Accounts, Teacher):
   * - Accepts Username (e.g. headmaster, accounts1) or 11-digit BD Mobile + Password/PIN.
   * - Calls `/api/auth/staff-login`, verifies PBKDF2 hash on server, mints a real RS256 Firebase
   *   Custom Token with verified role claims, and exchanges it via `signInWithCustomToken`
   *   so users get full Cloud Firestore sync WITHOUT ever typing a Firebase Console Email.
   * - Cleanly falls back to local PBKDF2 staff cache / teacher login when offline or in local dev.
   */
  loginWithRoleAccount: async (
    identifier: string,
    passwordInput: string,
    onSyncProgress?: (progress: { step: string; percent: number }) => void
  ): Promise<{
    success: boolean;
    message: string;
    role?: SessionRole;
    redirectTo?: string;
    cloudSynced?: boolean;
    studentCount?: number;
    mustChangePassword?: boolean;
    requiresSetup?: boolean;
    requiresCloudAuth?: boolean;
  }> => {
    if (typeof window === 'undefined') {
      return { success: false, message: 'ব্রাউজার এনভায়রনমেন্ট পাওয়া যায়নি।' };
    }

    const cleanInput = identifier.trim();
    const cleanPass = passwordInput.trim();
    if (!cleanInput) {
      return { success: false, message: 'অনুগ্রহ করে ইউজারনেম বা ১১ ডিজিটের মোবাইল নম্বর লিখুন।' };
    }
    if (!cleanPass) {
      return { success: false, message: 'অনুগ্রহ করে পাসওয়ার্ড বা পিন লিখুন।' };
    }

    const lockout = teacherAuthService.getLockoutStatus(cleanInput);
    if (lockout.isLocked) {
      return {
        success: false,
        message: `নিরাপত্তা সতর্কতা: অতিরিক্ত ভুল চেষ্টার কারণে অ্যাকাউন্টটি সাময়িকভাবে লক আছে। আর ${toBnDigits(lockout.remainingSeconds)} সেকেন্ড পর চেষ্টা করুন।`,
      };
    }

    const isEmailInput = cleanInput.includes('@') && cleanInput.includes('.');
    const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine !== false;

    // 1. Primary Cloud Path: Unified 4-Role Server Auth (`/api/auth/staff-login`)
    // Works for username, 11-digit mobile, AND staff/accounts/teacher email addresses.
    // If an email is not found in staff/teachers, seamlessly falls through to Firebase Email Auth.
    if (isOnline && typeof fetch === 'function') {
      try {
        onSyncProgress?.({ step: 'ইউজার ও রোল যাচাই হচ্ছে...', percent: 20 });
        const apiBackendUrl = settingsService.getSettings().apiBackendUrl;
        const staffLoginUrl = buildApiUrl('/api/auth/staff-login/', {
          settingsBackendUrl: apiBackendUrl,
        });

        const res = await fetch(staffLoginUrl, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ identifier: cleanInput, password: cleanPass }),
        });

        const data = (await res.json().catch(() => null)) as {
          success?: boolean;
          error?: string;
          customToken?: string;
          user?: {
            id: string;
            name: string;
            designation?: string;
            subject?: string;
            username?: string;
            mobile?: string;
            email?: string;
            isClassTeacherOf?: string;
            role: SessionRole;
            mustChangePassword?: boolean;
          };
        } | null;

        if (res.ok && data?.success && data.user) {
          const user = data.user;
          teacherAuthService.clearFailedAttempts(cleanInput);

          let cloudUid: string | undefined;
          let cloudSignedIn = false;
          let cloudWarning = '';

          if (data.customToken && isFirebaseConfigured()) {
            onSyncProgress?.({ step: 'ক্লাউড সেশন সক্রিয় হচ্ছে...', percent: 40 });
            try {
              const { firebaseSyncService } = await import('./firebaseSyncService');
              const tokenRes = await firebaseSyncService.signInWithStaffCustomToken(
                data.customToken
              );
              if (tokenRes.success && tokenRes.user) {
                cloudUid = tokenRes.user.uid;
                cloudSignedIn = true;
              } else {
                cloudWarning = tokenRes.message || 'Firebase ক্লাউড সেশন যুক্ত করা যায়নি।';
              }
            } catch {
              cloudWarning = 'Firebase ক্লাউড সেশন যুক্ত করা যায়নি।';
            }
          }

          // Cache authenticated teacher profile immediately for Mobile APK & fresh devices
          if (user.role === 'teacher') {
            try {
              const teacherProfile = {
                id: user.id,
                name: user.name || 'শিক্ষক',
                designation: user.designation || 'সহকারী শিক্ষক',
                subject: user.subject || 'সাধারণ',
                subjectSpecialty: user.subject || '',
                phone: user.mobile || '',
                mobile: user.mobile || '',
                email: user.email || '',
                isClassTeacherOf: user.isClassTeacherOf,
                status: 'active',
                staffCategory: 'teacher',
                mustChangePassword: Boolean(user.mustChangePassword),
              };
              const mergeIntoKey = (storageKey: string) => {
                const raw = localStorage.getItem(storageKey);
                const parsed = raw ? JSON.parse(raw) : [];
                const existing = Array.isArray(parsed)
                  ? parsed.find((t: any) => t?.id === teacherProfile.id)
                  : null;
                const mergedRec = existing ? { ...existing, ...teacherProfile } : teacherProfile;
                const nextList = Array.isArray(parsed)
                  ? [...parsed.filter((t: any) => t?.id !== teacherProfile.id), mergedRec]
                  : [mergedRec];
                localStorage.setItem(storageKey, JSON.stringify(nextList));
              };
              mergeIntoKey('sms_rbac_teachers');
              mergeIntoKey('sms_teachers_list');
            } catch {}
          }

          // Cache PBKDF2 verifier locally for future offline resilience on this PC/phone
          if (user.role === 'super_admin' || user.role === 'admin' || user.role === 'accounts') {
            try {
              const { staffAccountService } = await import('./staffAccountService');
              await staffAccountService.cacheLocalStaffCredential(
                {
                  id: user.id,
                  name: user.name,
                  designation: user.designation || ROLE_LABELS_BN[user.role],
                  username: user.username || cleanInput.toLowerCase(),
                  mobile: user.mobile || '',
                  role: user.role,
                  active: true,
                },
                cleanPass
              );
            } catch {}
          }

          const session: UserSession = {
            role: user.role,
            accountId: user.role !== 'teacher' ? user.id : undefined,
            teacherId: user.role === 'teacher' ? user.id : undefined,
            username: user.username,
            teacherName: user.name || ROLE_LABELS_BN[user.role],
            cloudUid,
            authSource: cloudSignedIn ? 'firebase-cloud' : 'local-offline',
            mustChangePassword: Boolean(user.mustChangePassword),
          };
          teacherAuthService.setSession(session);

          // Non-blocking background hydration for ALL 4 roles (including Accounts & Teacher)
          onSyncProgress?.({
            step: 'লগইন সফল! ড্যাশবোর্ডে প্রবেশ করা হচ্ছে...',
            percent: 100,
          });
          if (cloudSignedIn) {
            void import('./firebaseSyncService')
              .then(({ firebaseSyncService }) =>
                firebaseSyncService.ensureWorkspaceHydratedFromCloud({
                  reason: `post-${user.role}-login`,
                })
              )
              .then(() => {
                try {
                  window.dispatchEvent(new Event('storage'));
                  window.dispatchEvent(new CustomEvent('sms_workspace_synced'));
                } catch {}
              })
              .catch(() => {});
          }

          const cachedStudents = (() => {
            try {
              const raw = localStorage.getItem('sms_students');
              const parsed = raw ? JSON.parse(raw) : [];
              return Array.isArray(parsed) ? parsed.length : 0;
            } catch {
              return 0;
            }
          })();

          auditTrailService.addLog({
            action: 'ROLE_LOGIN_SUCCESS',
            category: 'Security',
            details: `${user.name} (${ROLE_LABELS_BN[user.role]}) ${cloudSignedIn ? 'ক্লাউড ভেরিফাইড' : 'লোকাল-ফলব্যাক'} লগইন সম্পন্ন করেছেন।`,
            performedBy: user.name || cleanInput,
            severity: cloudSignedIn ? 'info' : 'warning',
            status: 'Success',
          });

          const redirectTo = getRoleHomeRoute(user.role);
          return {
            success: true,
            role: user.role,
            redirectTo,
            cloudSynced: cloudSignedIn,
            studentCount: cachedStudents,
            mustChangePassword: Boolean(user.mustChangePassword),
            message: cloudWarning
              ? `স্বাগতম ${user.name}! লগইন হয়েছে তবে ক্লাউড সেশন সতর্কতা: ${cloudWarning}`
              : `স্বাগতম ${user.name}! (${ROLE_LABELS_BN[user.role]}) সফলভাবে লগইন হয়েছে।`,
          };
        }

        // If user entered an email not matched by staff/teachers, seamlessly try Firebase Console Email Auth
        if (isEmailInput) {
          return teacherAuthService.loginAdminWithCloudAuth(cleanInput, cleanPass, onSyncProgress);
        }

        // Definite rejection (wrong password, suspended account, or rate-limited) -> do not fall through!
        if (res.status === 401 || res.status === 403 || res.status === 429) {
          if (res.status === 401) {
            teacherAuthService.recordFailedAttempt(cleanInput);
          }
          return {
            success: false,
            message: data?.error || 'ইউজারনেম/মোবাইল অথবা পাসওয়ার্ড সঠিক নয়।',
          };
        }
      } catch {
        if (isEmailInput) {
          return teacherAuthService.loginAdminWithCloudAuth(cleanInput, cleanPass, onSyncProgress);
        }
        // Network error or static-only server -> cleanly fall through to local offline cache
      }
    } else if (isEmailInput) {
      return teacherAuthService.loginAdminWithCloudAuth(cleanInput, cleanPass, onSyncProgress);
    }

    // 2. Local Offline PBKDF2 Staff Account Fallback (super_admin / admin / accounts)
    try {
      const { staffAccountService } = await import('./staffAccountService');
      const localStaff = await staffAccountService.verifyLocalStaffCredentials(
        cleanInput,
        cleanPass
      );
      if (localStaff.found) {
        if (!localStaff.valid || !localStaff.account) {
          teacherAuthService.recordFailedAttempt(cleanInput);
          return {
            success: false,
            message: localStaff.error || 'পাসওয়ার্ডটি সঠিক নয়।',
          };
        }

        teacherAuthService.clearFailedAttempts(cleanInput);
        const acc = localStaff.account;
        const session: UserSession = {
          role: acc.role,
          accountId: acc.id,
          username: acc.username,
          teacherName: acc.name || ROLE_LABELS_BN[acc.role],
          authSource: 'local-offline',
        };
        teacherAuthService.setSession(session);
        auditTrailService.addLog({
          action: 'ROLE_LOGIN_LOCAL_SUCCESS',
          category: 'Security',
          details: `${acc.name} (${ROLE_LABELS_BN[acc.role]}) লোকাল ভেরিফাইড লগইন সম্পন্ন করেছেন।`,
          performedBy: acc.name,
          severity: 'info',
          status: 'Success',
        });
        return {
          success: true,
          role: acc.role,
          redirectTo: getRoleHomeRoute(acc.role),
          cloudSynced: false,
          message: `স্বাগতম ${acc.name}! (${ROLE_LABELS_BN[acc.role]}) সফলভাবে লগইন হয়েছে।`,
        };
      }
    } catch {
      // Fall through to legacy unifiedLogin
    }

    // 3. Fallback to Teacher / Existing Local Admin Login
    const legacy = await teacherAuthService.unifiedLogin(cleanInput, cleanPass);
    if (legacy.success && legacy.role) {
      return {
        ...legacy,
        redirectTo: getRoleHomeRoute(legacy.role),
        cloudSynced: false,
      };
    }

    // If cloud is enforced and admin isn't initialized locally, never offer anonymous self-setup
    if (legacy.requiresSetup && isFirebaseConfigured()) {
      return {
        success: false,
        requiresCloudAuth: true,
        message:
          'ইউজারনেম বা মোবাইল নম্বরটি পাওয়া যায়নি। সুপার অ্যাডমিন হিসেবে প্রথমবার লগইন করতে নিচের "Firebase ইমেইল রিকভারি" ব্যবহার করুন অথবা সুপার অ্যাডমিনের কাছ থেকে আপনার আইডি তৈরি করিয়ে নিন।',
      };
    }

    return legacy;
  },

  // Set Admin Password (Admin functionality - SEC-102: hashes before storing)
  setAdminPassword: async (newPassword: string, newPhone?: string) => {
    if (typeof window !== 'undefined') {
      const secureHash = await hashPassword(newPassword);
      localStorage.setItem('sms_admin_password', secureHash);
      if (newPhone) {
        localStorage.setItem('sms_admin_phone', newPhone);
      }
    }
  },

  // Set/Update Teacher Password (Admin or self-service Teacher — persists directly to Cloud API first)
  setTeacherPassword: async (
    teacherId: string,
    newPassword: string,
    options?: { currentPassword?: string }
  ): Promise<{ success: boolean; message: string; cloudSynced?: boolean }> => {
    if (typeof window === 'undefined') {
      return { success: false, message: 'ব্রাউজার এনভায়রনমেন্ট পাওয়া যায়নি' };
    }
    const cleanNew = String(newPassword || '').trim();
    if (cleanNew.length < 6) {
      return { success: false, message: 'নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে!' };
    }

    // Try dedicated server endpoint first so teachers never hit 403 on /api/workspace/mutate
    const isOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
    if (isOnline && isFirebaseConfigured()) {
      try {
        const { firebaseSyncService } = await import('./firebaseSyncService');
        const token = await firebaseSyncService.ensureAuthToken().catch(() => null);
        if (token) {
          const apiUrl = buildApiUrl('/api/auth/teacher-password/', {
            settingsBackendUrl: settingsService.getSettings().apiBackendUrl,
          });
          if (canSendAuthTokenToUrl(apiUrl)) {
            const res = await fetch(apiUrl, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({
                targetTeacherId: teacherId,
                currentPassword: options?.currentPassword || undefined,
                newPassword: cleanNew,
              }),
            });
            const data = (await res.json().catch(() => null)) as {
              success?: boolean;
              mustChangePassword?: boolean;
              message?: string;
              error?: string;
            } | null;

            if (!res.ok || !data?.success) {
              return {
                success: false,
                cloudSynced: false,
                message: data?.error || 'ক্লাউডে পাসওয়ার্ড পরিবর্তন করা যায়নি। পুনরায় চেষ্টা করুন।',
              };
            }

            const secureHash = await hashPassword(cleanNew);
            const nextMustChange = Boolean(data.mustChangePassword);
            const updateStored = (key: string) => {
              const raw = localStorage.getItem(key);
              if (!raw) return;
              try {
                const list = JSON.parse(raw);
                if (!Array.isArray(list)) return;
                const next = list.map((t: any) =>
                  t.id === teacherId
                    ? { ...t, passwordHash: secureHash, mustChangePassword: nextMustChange }
                    : t
                );
                localStorage.setItem(key, JSON.stringify(next));
              } catch {}
            };
            updateStored('sms_rbac_teachers');
            updateStored('sms_teachers_list');
            window.dispatchEvent(new Event('storage'));

            return {
              success: true,
              cloudSynced: true,
              message: data.message || 'আপনার পাসওয়ার্ড ক্লাউডে সফলভাবে পরিবর্তিত হয়েছে!',
            };
          }
        }
      } catch (e) {
        console.warn('[TeacherAuth] Server password change failed:', e);
        return {
          success: false,
          cloudSynced: false,
          message: 'সার্ভারে সংযোগ করা যায়নি। ইন্টারনেট চেক করে আবার চেষ্টা করুন।',
        };
      }
    }

    // Strict fail-closed for teacher role offline or missing cloud session
    const session = teacherAuthService.getSession();
    if (session?.role === 'teacher' && isFirebaseConfigured()) {
      return {
        success: false,
        cloudSynced: false,
        message: 'ক্লাউড সেশন বা ইন্টারনেট পাওয়া যায়নি। পাসওয়ার্ড পরিবর্তন করতে পুনরায় লগইন করে চেষ্টা করুন।',
      };
    }

    const secureHash = await hashPassword(cleanNew);
    // Update in sms_rbac_teachers
    const storedRBAC = localStorage.getItem('sms_rbac_teachers');
    if (storedRBAC) {
      try {
        const list = JSON.parse(storedRBAC);
        const next = list.map((t: any) => {
          if (t.id === teacherId) {
            return { ...t, passwordHash: secureHash, mustChangePassword: false };
          }
          return t;
        });
        localStorage.setItem('sms_rbac_teachers', JSON.stringify(next));
      } catch {}
    }

    // Update in sms_teachers_list
    const storedTch = localStorage.getItem('sms_teachers_list');
    if (storedTch) {
      try {
        const list = JSON.parse(storedTch);
        const next = list.map((t: any) => {
          if (t.id === teacherId) {
            return { ...t, passwordHash: secureHash, mustChangePassword: false };
          }
          return t;
        });
        localStorage.setItem('sms_teachers_list', JSON.stringify(next));
      } catch {}
    }

    window.dispatchEvent(new Event('storage'));

    // Persist the new hash via admin sync when available
    let cloudSynced = false;
    try {
      const { firebaseSyncService } = await import('./firebaseSyncService');
      const stored = localStorage.getItem('sms_rbac_teachers');
      const list = stored ? JSON.parse(stored) : [];
      const teacher = Array.isArray(list) ? list.find((t: any) => t.id === teacherId) : null;
      if (teacher) {
        const syncRes = await firebaseSyncService.syncTeacherToCloudDetailed({
          ...teacher,
          passwordHash: secureHash,
          mustChangePassword: false,
        });
        cloudSynced = syncRes.ok;
      }
    } catch (e) {
      console.warn('[TeacherAuth] Password cloud sync deferred:', e);
    }

    if (!cloudSynced) {
      return {
        success: true,
        cloudSynced: false,
        message: 'লোকালি পাসওয়ার্ড আপডেট হয়েছে, কিন্তু ক্লাউডে সিঙ্ক হয়নি। ইন্টারনেট চালু করে সিঙ্ক করুন।',
      };
    }
    return {
      success: true,
      cloudSynced: true,
      message: 'শিক্ষকের পাসওয়ার্ড সফলভাবে আপডেট করা হয়েছে!',
    };
  },

  // ─── ADMIN RECOVERY PHONE & OTP PASSWORD RESET ENGINE ─────────────────────

  getAdminRecoveryPhone: (): string => {
    if (typeof window === 'undefined') return '';
    const dedicated = normalizePhoneNumber(localStorage.getItem('sms_admin_recovery_phone') || '');
    if (dedicated.length === 11) return dedicated;

    const adminPhone = normalizePhoneNumber(localStorage.getItem('sms_admin_phone') || '');
    if (adminPhone.length === 11) return adminPhone;

    const settingsPhone = normalizePhoneNumber(settingsService.getSettings()?.phone || '');
    if (settingsPhone.length === 11) return settingsPhone;

    return '';
  },

  setAdminRecoveryPhone: (rawPhone: string): string => {
    const cleanDigits = normalizePhoneNumber(rawPhone);
    if (typeof window !== 'undefined') {
      if (cleanDigits.length >= 11) {
        localStorage.setItem('sms_admin_recovery_phone', cleanDigits.slice(-11));
      } else if (!rawPhone.trim()) {
        localStorage.removeItem('sms_admin_recovery_phone');
      }
    }
    return cleanDigits.length >= 11 ? cleanDigits.slice(-11) : '';
  },

  getMaskedAdminRecoveryPhone: (): string => {
    const phone = teacherAuthService.getAdminRecoveryPhone();
    if (!phone || phone.length < 7) return '';
    return `${phone.slice(0, 3)}****${phone.slice(-4)}`;
  },

  // Admin Step 1: Send 6-digit OTP strictly to Admin's own registered recovery phone via real SMS Gateway (Zero Auto-PIN)
  sendAdminResetOTP: async (
    rawPhone: string
  ): Promise<{
    success: boolean;
    message: string;
    maskedPhone?: string;
    recipientName?: string;
    challengeToken?: string;
  }> => {
    const cleanDigits = normalizePhoneNumber(rawPhone);
    if (!cleanDigits || cleanDigits.length < 11) {
      return { success: false, message: 'অনুগ্রহ করে অ্যাডমিনের ১১ ডিজিটের মোবাইল নম্বর দিন (যেমন: 018XXXXXXXX)।' };
    }

    const lockout = teacherAuthService.getLockoutStatus('admin_otp_recovery');
    if (lockout.isLocked) {
      return {
        success: false,
        message: `নিরাপত্তা সতর্কতা: অতিরিক্ত ভুল OTP চেষ্টার কারণে অ্যাডমিন রিকভারি ${toBnDigits(lockout.remainingSeconds)} সেকেন্ডের জন্য লক আছে।`
      };
    }

    // Primary path: Vercel / Server-Side OTP Engine (reads Firestore + permanent SMS gateway + zero auto-PIN)
    if (typeof window !== 'undefined' && typeof fetch === 'function') {
      try {
        const apiBackendUrl = settingsService.getSettings().apiBackendUrl;
        const otpUrl = buildApiUrl('/api/auth/otp-reset/', { settingsBackendUrl: apiBackendUrl });
        const serverRes = await fetch(otpUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'request',
            role: 'admin',
            phone: cleanDigits,
          }),
        });
        const serverData = (await serverRes.json().catch(() => null)) as {
          success?: boolean;
          message?: string;
          error?: string;
          maskedPhone?: string;
          recipientName?: string;
          challengeToken?: string;
        } | null;

        if (serverRes.ok && serverData?.success && serverData.challengeToken) {
          auditTrailService.addLog({
            action: 'ADMIN_OTP_SENT',
            category: 'Security',
            details: `অ্যাডমিন পাসওয়ার্ড রিকভারির জন্য ${serverData.maskedPhone || cleanDigits} নম্বরে সার্ভার SMS OTP পাঠানো হয়েছে।`,
            performedBy: 'অ্যাডমিন',
            severity: 'info',
            status: 'Success'
          });
          return {
            success: true,
            message: serverData.message || `অ্যাডমিনের নিবন্ধিত মোবাইল নম্বরে (${serverData.maskedPhone || cleanDigits}) SMS-এর মাধ্যমে ৬ ডিজিটের OTP পাঠানো হয়েছে।`,
            maskedPhone: serverData.maskedPhone,
            recipientName: serverData.recipientName,
            challengeToken: serverData.challengeToken,
          };
        }

        // Surface real server 4xx & 5xx errors (e.g. BulkSMSBD 1032 IP block / 1007 low balance)
        // instead of swallowing them and showing a misleading local "not registered" message!
        if (serverRes.status !== 404 && serverData?.error) {
          return { success: false, message: serverData.error };
        }
      } catch {
        // Server unreachable -> fall back cleanly ONLY if live local SMS gateway is configured
      }
    }

    const registeredAdminPhone = teacherAuthService.getAdminRecoveryPhone();
    if (!registeredAdminPhone) {
      return {
        success: false,
        message: 'সিস্টেমে এখনো অ্যাডমিন রিকভারি মোবাইল নম্বর যুক্ত করা হয়নি। সেটিংস → SMS গেটওয়ে অথবা প্রতিষ্ঠানের তথ্যে ১১ ডিজিটের মোবাইল নম্বর সংরক্ষণ করুন।'
      };
    }

    if (cleanDigits !== registeredAdminPhone) {
      teacherAuthService.recordFailedAttempt('admin_otp_recovery');
      auditTrailService.addLog({
        action: 'ADMIN_OTP_PHONE_MISMATCH',
        category: 'Security',
        details: `অ্যাডমিন OTP রিকভারিতে অনিবন্ধিত নম্বর (${cleanDigits}) ব্যবহারের চেষ্টা প্রতিহত করা হয়েছে।`,
        performedBy: 'System',
        severity: 'warning',
        status: 'Blocked'
      });
      return {
        success: false,
        message: 'এই মোবাইল নম্বরটি নিবন্ধিত অ্যাডমিন নম্বরের সাথে মেলেনি! অনুগ্রহ করে শুধুমাত্র অ্যাডমিনের নিজস্ব নিবন্ধিত নম্বর দিন।'
      };
    }

    const schoolSettings = settingsService.getSettings();
    const schoolName = schoolSettings?.schoolNameEn || schoolSettings?.schoolName || 'Smart School';

    try {
      const otpRes = await smsService.sendOTP(registeredAdminPhone, 'প্রধান শিক্ষক / অ্যাডমিন', schoolName, 6);
      if (!otpRes.success || otpRes.isDemoMode || !otpRes.otp) {
        return {
          success: false,
          message: otpRes.message || 'লাইভ SMS গেটওয়ে থেকে অ্যাডমিন OTP পাঠাতে ব্যর্থ হয়েছে। সিস্টেম কোনো অটো-পিন দেয় না।'
        };
      }

      const maskedPhone = `${registeredAdminPhone.slice(0, 3)}****${registeredAdminPhone.slice(-4)}`;
      if (typeof window !== 'undefined') {
        const otpRecord = {
          phone: registeredAdminPhone,
          otp: otpRes.otp,
          expiresAt: Date.now() + 5 * 60 * 1000, // 5 minutes TTL
          attempts: 0
        };
        localStorage.setItem('sms_admin_otp_record', JSON.stringify(otpRecord));
      }

      auditTrailService.addLog({
        action: 'ADMIN_OTP_SENT',
        category: 'Security',
        details: `অ্যাডমিন পাসওয়ার্ড রিকভারির জন্য ${maskedPhone} নম্বরে ৬ ডিজিটের SMS OTP পাঠানো হয়েছে।`,
        performedBy: 'অ্যাডমিন',
        severity: 'info',
        status: 'Success'
      });

      return {
        success: true,
        message: `অ্যাডমিনের নিবন্ধিত মোবাইল নম্বরে (${maskedPhone}) SMS গেটওয়ের মাধ্যমে ৬ ডিজিটের OTP পাঠানো হয়েছে।`,
        maskedPhone,
      };
    } catch (err: any) {
      return {
        success: false,
        message: err?.message || 'অ্যাডমিন OTP পাঠাতে সমস্যা হয়েছে।'
      };
    }
  },

  // Admin Step 2: Verify 6-digit Admin OTP
  verifyAdminResetOTP: (rawPhone: string, enteredOtp: string): { success: boolean; message: string } => {
    const cleanDigits = normalizePhoneNumber(rawPhone);
    const cleanOtp = normalizePhoneNumber(enteredOtp);

    if (!cleanOtp || cleanOtp.length !== 6) {
      return { success: false, message: 'অনুগ্রহ করে ৬ ডিজিটের সঠিক অ্যাডমিন OTP কোড লিখুন।' };
    }

    if (typeof window === 'undefined') return { success: false, message: 'সেশন পাওয়া যায়নি।' };

    const storedRaw = localStorage.getItem('sms_admin_otp_record');
    if (!storedRaw) {
      return { success: false, message: 'কোনো সক্রিয় অ্যাডমিন OTP পাওয়া যায়নি বা সময় উত্তীর্ণ হয়েছে। আবার OTP পাঠান।' };
    }

    try {
      const record = JSON.parse(storedRaw);
      if (record.phone !== cleanDigits) {
        return { success: false, message: 'মোবাইল নম্বরটি প্রেরিত OTP-এর সাথে মিলছে না।' };
      }
      if (Date.now() > record.expiresAt) {
        localStorage.removeItem('sms_admin_otp_record');
        return { success: false, message: 'OTP কোডের মেয়াদ শেষ হয়ে গেছে (৫ মিনিট অতিক্রান্ত)। অনুগ্রহ করে পুনরায় OTP পাঠান।' };
      }

      if (record.otp !== cleanOtp) {
        const nextAttempts = (record.attempts || 0) + 1;
        if (nextAttempts >= MAX_FAILED_ATTEMPTS) {
          localStorage.removeItem('sms_admin_otp_record');
          teacherAuthService.recordFailedAttempt('admin_otp_recovery');
          auditTrailService.addLog({
            action: 'ADMIN_OTP_INVALIDATED',
            category: 'Security',
            details: 'পরপর ৫ বার ভুল অ্যাডমিন OTP দেওয়ার কারণে OTP বাতিল করা হয়েছে।',
            performedBy: 'অ্যাডমিন',
            severity: 'danger',
            status: 'Blocked'
          });
          return {
            success: false,
            message: 'অতিরিক্ত ভুল চেষ্টার কারণে এই OTP বাতিল হয়েছে। অনুগ্রহ করে নতুন OTP পাঠান।'
          };
        }
        localStorage.setItem('sms_admin_otp_record', JSON.stringify({ ...record, attempts: nextAttempts }));
        return {
          success: false,
          message: `ভুল OTP কোড! আপনার মোবাইলের SMS-এ প্রেরিত ৬ ডিজিটের কোড দিন (বাকি সুযোগ: ${toBnDigits(MAX_FAILED_ATTEMPTS - nextAttempts)} বার)।`
        };
      }

      return { success: true, message: 'অ্যাডমিন OTP সফলভাবে যাচাই হয়েছে! এবার নতুন শক্তিশালী পাসওয়ার্ড সেট করুন।' };
    } catch {
      return { success: false, message: 'অ্যাডমিন OTP যাচাইকরণে ত্রুটি হয়েছে।' };
    }
  },

  // Admin Step 3: Complete Admin Password Reset with Verified 6-digit OTP
  resetAdminPasswordWithOTP: async (
    rawPhone: string,
    otp: string,
    newPassword: string
  ): Promise<{ success: boolean; message: string; loginId?: string }> => {
    const verifyRes = teacherAuthService.verifyAdminResetOTP(rawPhone, otp);
    if (!verifyRes.success) {
      return verifyRes;
    }

    const cleanPass = newPassword.trim();
    const lowerPass = cleanPass.toLowerCase();
    if (cleanPass.length < 6) {
      return { success: false, message: 'অ্যাডমিন পাসওয়ার্ড নিরাপত্তার জন্য কমপক্ষে ৬ অক্ষরের হতে হবে।' };
    }
    if (
      /^(.)\1+$/.test(cleanPass) ||
      '0123456789'.includes(cleanPass) ||
      '9876543210'.includes(cleanPass) ||
      lowerPass === 'password' ||
      lowerPass === 'qwerty' ||
      (lowerPass.startsWith('admin') && cleanPass.length <= 8)
    ) {
      return { success: false, message: 'অনুগ্রহ করে আরও শক্তিশালী পাসওয়ার্ড দিন (সহজ বা ধারাবাহিক সংখ্যা নয়)।' };
    }

    await teacherAuthService.setAdminPassword(cleanPass);

    if (typeof window !== 'undefined') {
      localStorage.removeItem('sms_admin_otp_record');
      const storedAdminId = localStorage.getItem('sms_admin_phone') || 'admin';
      teacherAuthService.clearFailedAttempts('admin');
      teacherAuthService.clearFailedAttempts('headmaster');
      teacherAuthService.clearFailedAttempts(storedAdminId);
      teacherAuthService.clearFailedAttempts(normalizePhoneNumber(rawPhone));
      teacherAuthService.clearFailedAttempts('admin_otp_recovery');

      auditTrailService.addLog({
        action: 'ADMIN_PASSWORD_RESET_OTP',
        category: 'Security',
        details: `SMS OTP যাচাইয়ের মাধ্যমে অ্যাডমিন পাসওয়ার্ড সফলভাবে রিসেট করা হয়েছে (আইডি: ${storedAdminId})।`,
        performedBy: 'অ্যাডমিন',
        severity: 'warning',
        status: 'Success'
      });

      return {
        success: true,
        message: 'অভিনন্দন! অ্যাডমিন পাসওয়ার্ড সফলভাবে রিসেট হয়েছে। এখন নতুন পাসওয়ার্ড দিয়ে লগইন করুন।',
        loginId: storedAdminId
      };
    }

    return {
      success: true,
      message: 'অভিনন্দন! অ্যাডমিন পাসওয়ার্ড সফলভাবে রিসেট হয়েছে।'
    };
  },

  // ─── TEACHER OTP PASSWORD RESET ENGINE (6-Digit Real SMS Only, Pre-Entered Active Teachers Only) ───

  // Step 1: Send 6-digit OTP strictly to Teacher's own pre-entered registered phone via real SMS Gateway
  sendTeacherResetOTP: async (
    rawPhone: string
  ): Promise<{
    success: boolean;
    message: string;
    maskedPhone?: string;
    teacherName?: string;
    recipientName?: string;
    challengeToken?: string;
  }> => {
    const cleanDigits = normalizePhoneNumber(rawPhone);
    if (!cleanDigits || cleanDigits.length < 11) {
      return { success: false, message: 'অনুগ্রহ করে সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন (যেমন: 018XXXXXXXX)' };
    }

    // Primary path: Server-side Vercel OTP Engine (verifies pre-entered Active teacher in Firestore + sends real SMS)
    if (typeof window !== 'undefined' && typeof fetch === 'function') {
      try {
        const apiBackendUrl = settingsService.getSettings().apiBackendUrl;
        const otpUrl = buildApiUrl('/api/auth/otp-reset/', { settingsBackendUrl: apiBackendUrl });
        const serverRes = await fetch(otpUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'request',
            role: 'teacher',
            phone: cleanDigits,
          }),
        });
        const serverData = (await serverRes.json().catch(() => null)) as {
          success?: boolean;
          message?: string;
          error?: string;
          maskedPhone?: string;
          recipientName?: string;
          challengeToken?: string;
        } | null;

        if (serverRes.ok && serverData?.success && serverData.challengeToken) {
          return {
            success: true,
            message: serverData.message || `আপনার নিবন্ধিত মোবাইল নম্বরে (${serverData.maskedPhone || cleanDigits}) ৬ ডিজিটের SMS OTP পাঠানো হয়েছে।`,
            maskedPhone: serverData.maskedPhone,
            teacherName: serverData.recipientName,
            recipientName: serverData.recipientName,
            challengeToken: serverData.challengeToken,
          };
        }

        // Surface real server 4xx & 5xx errors (e.g. BulkSMSBD 1032 IP block / 1007 low balance)
        // instead of falling through to empty phone localStorage and claiming teacher is unregistered!
        if (serverRes.status !== 404 && serverData?.error) {
          return { success: false, message: serverData.error };
        }
      } catch {
        // Server unreachable -> fall back cleanly ONLY if pre-entered teacher exists locally & live gateway is configured
      }
    }

    const teacher = teacherAuthService.findTeacherByPhone(rawPhone) as (TeacherAccount & { status?: string; isActive?: boolean }) | undefined;
    if (!teacher) {
      return {
        success: false,
        message: `এই মোবাইল নম্বর (${cleanDigits}) দিয়ে কোনো শিক্ষক নিবন্ধিত নেই। শুধুমাত্র অ্যাডমিন কর্তৃক পূর্বে এন্ট্রি করা শিক্ষকগণ SMS OTP নিতে পারবেন।`
      };
    }

    const teacherStatus = String(teacher.status || 'Active').trim().toLowerCase();
    if (
      teacher.isActive === false ||
      ['inactive', 'disabled', 'suspended', 'terminated', 'resigned', 'archived'].includes(teacherStatus)
    ) {
      return {
        success: false,
        message: 'এই শিক্ষকের একাউন্টটি বর্তমানে নিষ্ক্রিয় (Inactive) রয়েছে। অনুগ্রহ করে অ্যাডমিনের সাথে যোগাযোগ করুন।'
      };
    }

    const schoolSettings = settingsService.getSettings();
    const schoolName = schoolSettings?.schoolNameEn || schoolSettings?.schoolName || 'Smart School';

    try {
      const otpRes = await smsService.sendOTP(cleanDigits, teacher.name, schoolName, 6);
      if (!otpRes.success || otpRes.isDemoMode || !otpRes.otp) {
        return {
          success: false,
          message: otpRes.message || 'লাইভ SMS গেটওয়ে থেকে শিক্ষকের মোবাইলে OTP পাঠাতে ব্যর্থ হয়েছে। সিস্টেম কোনো অটো-পিন দেয় না।'
        };
      }
      const generatedOtp = otpRes.otp;
      const maskedPhone = `${cleanDigits.slice(0, 3)}****${cleanDigits.slice(-4)}`;

      // Store OTP in localStorage with 5 minutes TTL & attempt cap
      if (typeof window !== 'undefined') {
        const otpRecord = {
          phone: cleanDigits,
          teacherId: teacher.id,
          otp: generatedOtp,
          expiresAt: Date.now() + 5 * 60 * 1000, // 5 minutes validity
          attempts: 0
        };
        localStorage.setItem(`sms_teacher_otp_${cleanDigits}`, JSON.stringify(otpRecord));
      }

      return {
        success: true,
        message: `শিক্ষক ${teacher.name}-এর মোবাইল নম্বরে (${maskedPhone}) SMS গেটওয়ের মাধ্যমে ৬ ডিজিটের OTP পাঠানো হয়েছে।`,
        maskedPhone,
        teacherName: teacher.name,
        recipientName: teacher.name,
      };
    } catch (err: any) {
      return {
        success: false,
        message: err.message || 'OTP পাঠাতে সমস্যা হয়েছে।'
      };
    }
  },

  // Step 2: Verify 6-digit Teacher OTP (local fallback mode)
  verifyTeacherResetOTP: (rawPhone: string, enteredOtp: string): { success: boolean; message: string } => {
    const cleanDigits = normalizePhoneNumber(rawPhone);
    const cleanOtp = normalizePhoneNumber(enteredOtp);

    if (!cleanOtp || cleanOtp.length !== 6) {
      return { success: false, message: 'অনুগ্রহ করে ৬ ডিজিটের সঠিক OTP কোড লিখুন।' };
    }

    if (typeof window === 'undefined') return { success: false, message: 'সেশন পাওয়া যায়নি।' };

    const storedRaw = localStorage.getItem(`sms_teacher_otp_${cleanDigits}`);
    if (!storedRaw) {
      return { success: false, message: 'কোনো সক্রিয় OTP পাওয়া যায়নি বা সময় উত্তীর্ণ হয়েছে। আবার OTP পাঠান।' };
    }

    try {
      const record = JSON.parse(storedRaw);
      if (Date.now() > record.expiresAt) {
        localStorage.removeItem(`sms_teacher_otp_${cleanDigits}`);
        return { success: false, message: 'OTP কোডের মেয়াদ শেষ হয়ে গেছে (৫ মিনিট অতিক্রান্ত)। অনুগ্রহ করে পুনরায় OTP পাঠান।' };
      }

      if (record.otp !== cleanOtp) {
        const nextAttempts = (record.attempts || 0) + 1;
        if (nextAttempts >= MAX_FAILED_ATTEMPTS) {
          localStorage.removeItem(`sms_teacher_otp_${cleanDigits}`);
          return { success: false, message: 'অতিরিক্ত ভুল চেষ্টার কারণে OTP বাতিল হয়েছে। অনুগ্রহ করে পুনরায় OTP পাঠান।' };
        }
        localStorage.setItem(`sms_teacher_otp_${cleanDigits}`, JSON.stringify({ ...record, attempts: nextAttempts }));
        return {
          success: false,
          message: `ভুল OTP কোড! আপনার মোবাইলে প্রেরিত সঠিক ৬ ডিজিটের কোডটি দিন (বাকি সুযোগ: ${toBnDigits(MAX_FAILED_ATTEMPTS - nextAttempts)} বার)।`
        };
      }

      return { success: true, message: 'OTP সফলভাবে যাচাই হয়েছে! এবার নতুন পাসওয়ার্ড/পিন সেট করুন।' };
    } catch {
      return { success: false, message: 'OTP যাচাইকরণে ত্রুটি হয়েছে।' };
    }
  },

  // Atomic Server-Side OTP Verification + Password/PIN Reset (Admin & Teacher)
  resetPasswordWithServerOtp: async (params: {
    role: 'admin' | 'teacher';
    phone: string;
    otp: string;
    newPassword: string;
    challengeToken: string;
  }): Promise<{ success: boolean; message: string; loginId?: string; status?: number }> => {
    const cleanDigits = normalizePhoneNumber(params.phone);
    const cleanOtp = normalizePhoneNumber(params.otp);
    const cleanPass = (params.newPassword || '').trim();

    if (!cleanOtp || cleanOtp.length !== 6) {
      return { success: false, message: 'অনুগ্রহ করে SMS-এ পাওয়া ৬ ডিজিটের সঠিক OTP কোড দিন।' };
    }

    try {
      const apiBackendUrl = settingsService.getSettings().apiBackendUrl;
      const otpUrl = buildApiUrl('/api/auth/otp-reset/', { settingsBackendUrl: apiBackendUrl });
      const res = await fetch(otpUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'verify_reset',
          role: params.role,
          phone: cleanDigits,
          otp: cleanOtp,
          newPassword: cleanPass,
          challengeToken: params.challengeToken,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        success?: boolean;
        message?: string;
        error?: string;
        loginId?: string;
        teacherId?: string;
      } | null;

      if (!res.ok || !data?.success) {
        return {
          success: false,
          status: res.status,
          message: data?.error || data?.message || 'OTP যাচাই বা পাসওয়ার্ড রিসেট ব্যর্থ হয়েছে।',
        };
      }

      // Keep local device cache synchronized immediately after server reset succeeds
      // (updates local PBKDF2 hash directly — works while logged out and for 4+ char teacher PINs!)
      if (params.role === 'admin') {
        await teacherAuthService.setAdminPassword(cleanPass);
        teacherAuthService.clearFailedAttempts('admin');
        teacherAuthService.clearFailedAttempts('headmaster');
        teacherAuthService.clearFailedAttempts(cleanDigits);
        teacherAuthService.clearFailedAttempts('admin_otp_recovery');
      } else {
        try {
          const localTeacher = teacherAuthService.findTeacherByPhone(cleanDigits);
          const targetTid = data.teacherId || localTeacher?.id;
          if (targetTid && typeof window !== 'undefined') {
            const secureHash = await hashPassword(cleanPass);
            const patchLocalCache = (key: string) => {
              const raw = localStorage.getItem(key);
              if (!raw) return;
              const list = JSON.parse(raw);
              if (!Array.isArray(list)) return;
              const next = list.map((t: any) =>
                t?.id === targetTid
                  ? { ...t, passwordHash: secureHash, password: '', mustChangePassword: false }
                  : t,
              );
              localStorage.setItem(key, JSON.stringify(next));
            };
            patchLocalCache('sms_rbac_teachers');
            patchLocalCache('sms_teachers_list');
            window.dispatchEvent(new Event('storage'));
          }
        } catch {
          // Non-fatal: server Supabase hash is already authoritative
        }
        teacherAuthService.clearFailedAttempts(cleanDigits);
      }

      return {
        success: true,
        message: data.message || 'অভিনন্দন! আপনার নতুন পাসওয়ার্ড/পিন সফলভাবে সেট হয়েছে।',
        loginId: data.loginId || cleanDigits,
      };
    } catch (err: any) {
      return {
        success: false,
        message: err?.message || 'সার্ভারের সাথে সংযোগ ব্যর্থ হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।',
      };
    }
  },

  // Step 3: Complete Password Reset with Verified OTP (SEC-102: hashes before storing)
  resetTeacherPasswordWithOTP: async (rawPhone: string, otp: string, newPassword: string): Promise<{ success: boolean; message: string }> => {
    const verifyRes = teacherAuthService.verifyTeacherResetOTP(rawPhone, otp);
    if (!verifyRes.success) {
      return verifyRes;
    }

    const cleanPass = newPassword.trim();
    if (!cleanPass || cleanPass.length < 4) {
      return { success: false, message: 'পাসওয়ার্ড কমপক্ষে ৪ অক্ষরের হতে হবে।' };
    }

    const cleanDigits = normalizePhoneNumber(rawPhone);
    const storedRaw = localStorage.getItem(`sms_teacher_otp_${cleanDigits}`);
    if (!storedRaw) {
      return { success: false, message: 'সেশন পাওয়া যায়নি।' };
    }

    const record = JSON.parse(storedRaw);
    const teacherId = record.teacherId;

    // Update password hash directly in local cache (works while logged out and for 4+ char teacher PINs)
    const secureHash = await hashPassword(cleanPass);
    const patchLocalTeacher = (key: string) => {
      const raw = localStorage.getItem(key);
      if (!raw) return;
      try {
        const list = JSON.parse(raw);
        if (!Array.isArray(list)) return;
        const next = list.map((t: any) =>
          t?.id === teacherId
            ? { ...t, passwordHash: secureHash, password: '', mustChangePassword: false }
            : t,
        );
        localStorage.setItem(key, JSON.stringify(next));
      } catch {}
    };
    patchLocalTeacher('sms_rbac_teachers');
    patchLocalTeacher('sms_teachers_list');
    try {
      window.dispatchEvent?.(new Event('storage'));
    } catch {}

    // Clear OTP & any brute-force lockout from storage
    localStorage.removeItem(`sms_teacher_otp_${cleanDigits}`);
    teacherAuthService.clearFailedAttempts(cleanDigits);

    return {
      success: true,
      message: 'অভিনন্দন! আপনার পাসওয়ার্ড সফলভাবে রিসেট হয়েছে। এখন নতুন পাসওয়ার্ড দিয়ে লগইন করুন।'
    };
  },


  /**
   * Silent cloud auto-reconnect: if the dashboard session exists but the
   * Firebase Auth user has dropped, exchange the httpOnly refresh cookie
   * (issued at password-verified login) for a fresh custom token and sign
   * back in — no password prompt. Pending sync flushes automatically via
   * subscribeCloudSession once identity returns.
   */
  ensureCloudSession: async (): Promise<boolean> => {
    if (typeof window === 'undefined') return false;
    const localSession = teacherAuthService.getSession();
    if (!localSession) return false;
    if (process.env.NODE_ENV === 'test' || !isFirebaseConfigured()) return false;
    const w = window as unknown as { __smsCloudReconnect?: Promise<boolean> };
    if (w.__smsCloudReconnect) return w.__smsCloudReconnect;
    w.__smsCloudReconnect = (async () => {
      try {
        const { firebaseSyncService } = await import('./firebaseSyncService');
        const existing = await firebaseSyncService.getVerifiedCloudIdentity();
        if (existing) {
          if (isCloudIdentityCompatibleWithSession(localSession, existing)) {
            return true;
          }
          // Role mismatch (e.g. leftover Teacher cloud token while Admin is active): clear immediately!
          await firebaseAuthService.signOutUser().catch(() => {});
        }
        if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
        const apiBackendUrl = settingsService.getSettings().apiBackendUrl;
        const refreshUrl = buildApiUrl('/api/auth/cloud-refresh/', {
          settingsBackendUrl: apiBackendUrl,
        });
        const res = await fetch(refreshUrl, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: '{}',
        });
        const data = (await res.json().catch(() => null)) as {
          success?: boolean;
          customToken?: string;
          user?: { id?: string; role?: SessionRole };
        } | null;
        if (!res.ok || !data?.success || !data.customToken) return false;
        if (data.user?.role) {
          const cookieIdentity = {
            role: data.user.role,
            teacherId: data.user.role === 'teacher' ? data.user.id : undefined,
            isAdmin: data.user.role === 'admin' || data.user.role === 'super_admin',
            isSuperAdmin: data.user.role === 'super_admin',
          };
          if (!isCloudIdentityCompatibleWithSession(localSession, cookieIdentity)) {
            void fetch(refreshUrl, { method: 'DELETE', credentials: 'include' }).catch(() => {});
            return false;
          }
        }
        const tokenRes = await firebaseSyncService.signInWithStaffCustomToken(
          data.customToken
        );
        if (!tokenRes.success) return false;
        void firebaseSyncService.flushPendingCloudMutations().catch(() => {});
        return true;
      } catch {
        return false;
      } finally {
        setTimeout(() => {
          w.__smsCloudReconnect = undefined;
        }, 5000);
      }
    })();
    return w.__smsCloudReconnect;
  },

  // Logout (synchronously blocks cloud auto-resume and awaits Firebase/cookie teardown)
  logout: async (): Promise<void> => {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem('sms_explicit_logout_at', String(Date.now()));
    } catch {}
    try {
      sessionStorage.setItem('sms_explicit_logout', '1');
      sessionStorage.removeItem('sms_cloud_restore_checked');
    } catch {}
    localStorage.removeItem('sms_current_session');
    window.dispatchEvent(new Event('storage'));

    if (process.env.NODE_ENV !== 'test') {
      const clearRefreshCookie = (() => {
        try {
          const apiBackendUrl = settingsService.getSettings().apiBackendUrl;
          return fetch(
            buildApiUrl('/api/auth/cloud-refresh/', { settingsBackendUrl: apiBackendUrl }),
            { method: 'DELETE', credentials: 'include' }
          ).catch(() => {});
        } catch {
          return Promise.resolve();
        }
      })();

      const clearFirebase = firebaseAuthService.signOutUser().catch(() => {});

      await Promise.race([
        Promise.allSettled([clearRefreshCookie, clearFirebase]),
        new Promise<void>((resolve) => setTimeout(resolve, 2000)),
      ]);
    }
  },

  // Get Allocations for a specific Teacher
  getTeacherAllocations: (teacherId: string) => {
    if (typeof window === 'undefined') return { classTeacherOf: [], assignedSubjects: [] };

    const classTeacherOf: { grade: string; branch: string }[] = [];
    const assignedSubjects: { grade: string; branch: string; subjectName: string }[] = [];

    // Scan all keys starting with sms_teacher_allocation_
    Object.keys(localStorage).forEach(key => {
      if (key.startsWith('sms_teacher_allocation_')) {
        const parts = key.split('_');
        const grade = parts[3];
        const branch = parts[4];
        const raw = localStorage.getItem(key);
        if (raw) {
          try {
            const parsed = JSON.parse(raw);
            if (parsed.classTeacherId === teacherId) {
              classTeacherOf.push({ grade, branch });
            }
            if (parsed.subjects) {
              Object.entries(parsed.subjects).forEach(([subName, tchId]) => {
                if (tchId === teacherId) {
                  assignedSubjects.push({ grade, branch, subjectName: subName });
                }
              });
            }
          } catch (e) {}
        }
      }
    });

    return { classTeacherOf, assignedSubjects };
  }
};

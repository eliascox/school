'use client';

import { getActiveSupabaseAccessToken } from '@/lib/supabaseClient';
import { buildApiUrl } from '@/lib/apiOrigin';
import { hashPassword, verifyPassword } from '@/lib/passwordUtils';
import { settingsService } from './settingsService';
import { normalizePhoneNumber } from './teacherAuthService';

export type ManagedStaffRole = 'super_admin' | 'admin' | 'accounts';

export interface StaffAccountPublic {
  id: string;
  name: string;
  designation: string;
  username: string;
  mobile: string;
  role: ManagedStaffRole;
  active: boolean;
  mustChangePassword?: boolean;
  permissions?: string[];
  createdAt?: string;
  updatedAt?: string;
  createdBy?: string;
}

export interface LocalStaffAccountRecord extends StaffAccountPublic {
  passwordHash?: string;
}

export interface CreateStaffAccountInput {
  name: string;
  designation?: string;
  username: string;
  mobile: string;
  role: ManagedStaffRole;
  password: string;
  permissions?: string[];
}

export interface UpdateStaffAccountInput {
  id: string;
  name?: string;
  designation?: string;
  username?: string;
  mobile?: string;
  role?: ManagedStaffRole;
  active?: boolean;
  password?: string;
  permissions?: string[];
}

const STORAGE_KEY_STAFF_ACCOUNTS = 'sms_staff_accounts';
const USERNAME_RE = /^[a-z0-9._-]{3,32}$/;

function normalizeUsername(raw?: string): string {
  return String(raw || '').trim().toLowerCase();
}

function isStrongPassword(password: string): boolean {
  const clean = password.trim();
  const lower = clean.toLowerCase();
  if (clean.length < 6) return false;
  if (
    /^(.)\1+$/.test(clean) ||
    '0123456789'.includes(clean) ||
    '9876543210'.includes(clean) ||
    lower === 'password' ||
    lower === 'qwerty' ||
    (lower.startsWith('admin') && clean.length <= 8)
  ) {
    return false;
  }
  return true;
}

function toPublicAccount(record: LocalStaffAccountRecord): StaffAccountPublic {
  const { passwordHash: _stripped, ...rest } = record;
  void _stripped;
  return rest;
}

function readLocalRecords(): LocalStaffAccountRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY_STAFF_ACCOUNTS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalRecords(records: LocalStaffAccountRecord[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY_STAFF_ACCOUNTS, JSON.stringify(records));
    window.dispatchEvent(new Event('storage'));
  } catch {
    // Ignore quota errors
  }
}

async function getFirebaseBearerToken(): Promise<string | null> {
  return getActiveSupabaseAccessToken();
}

function getApiEndpoint(): string {
  const apiBackendUrl = settingsService.getSettings().apiBackendUrl;
  return buildApiUrl('/api/auth/staff-accounts', { settingsBackendUrl: apiBackendUrl });
}

export const staffAccountService = {
  getLocalAccountsPublic: (): StaffAccountPublic[] => {
    return readLocalRecords().map(toPublicAccount);
  },

  cacheLocalStaffCredential: async (
    account: StaffAccountPublic,
    plainPassword?: string
  ): Promise<void> => {
    if (typeof window === 'undefined') return;
    const records = readLocalRecords();
    const existing = records.find((r) => r.id === account.id);
    const passwordHash =
      plainPassword && plainPassword.trim()
        ? await hashPassword(plainPassword.trim())
        : existing?.passwordHash;

    const merged: LocalStaffAccountRecord = {
      ...existing,
      ...account,
      username: normalizeUsername(account.username),
      mobile: normalizePhoneNumber(account.mobile),
      passwordHash,
    };

    const next = [...records.filter((r) => r.id !== account.id), merged];
    writeLocalRecords(next);
  },

  verifyLocalStaffCredentials: async (
    identifier: string,
    passwordInput: string
  ): Promise<{
    found: boolean;
    valid: boolean;
    account?: StaffAccountPublic;
    error?: string;
  }> => {
    const cleanId = identifier.trim();
    const cleanLower = cleanId.toLowerCase();
    const cleanDigits = normalizePhoneNumber(cleanId);
    const cleanPass = passwordInput.trim();
    const records = readLocalRecords();

    const matched = records.find((r) => {
      const rUser = normalizeUsername(r.username);
      const rMobile = normalizePhoneNumber(r.mobile);
      return (
        (rUser && rUser === cleanLower) ||
        (cleanDigits.length >= 10 && rMobile && rMobile === cleanDigits)
      );
    });

    if (!matched) {
      return { found: false, valid: false };
    }

    if (matched.active === false) {
      return {
        found: true,
        valid: false,
        error: 'এই অ্যাকাউন্টটি স্থগিত করা হয়েছে। অনুগ্রহ করে সুপার অ্যাডমিনের সাথে যোগাযোগ করুন।',
      };
    }

    if (!matched.passwordHash) {
      return {
        found: true,
        valid: false,
        error: 'অফলাইন পাসওয়ার্ড ক্যাশ নেই। অনুগ্রহ করে ইন্টারনেট সংযোগ দিয়ে লগইন করুন।',
      };
    }

    const verified = await verifyPassword(cleanPass, matched.passwordHash);
    if (!verified.valid) {
      return {
        found: true,
        valid: false,
        error: 'পাসওয়ার্ডটি সঠিক নয়। অনুগ্রহ করে পুনরায় চেষ্টা করুন।',
      };
    }

    return {
      found: true,
      valid: true,
      account: toPublicAccount(matched),
    };
  },

  listAccounts: async (): Promise<{
    success: boolean;
    accounts: StaffAccountPublic[];
    source: 'cloud' | 'local';
    error?: string;
  }> => {
    const token = await getFirebaseBearerToken();
    const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine !== false;

    if (token && isOnline && typeof fetch === 'function') {
      try {
        const res = await fetch(getApiEndpoint(), {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });
        const data = (await res.json().catch(() => null)) as {
          success?: boolean;
          accounts?: StaffAccountPublic[];
          error?: string;
        } | null;

        if (res.ok && data?.success && Array.isArray(data.accounts)) {
          // Merge cloud metadata into local cache while preserving any local offline PBKDF2 hashes
          const localMap = new Map(readLocalRecords().map((r) => [r.id, r]));
          const merged: LocalStaffAccountRecord[] = data.accounts.map((acc) => ({
            ...acc,
            passwordHash: localMap.get(acc.id)?.passwordHash,
          }));
          writeLocalRecords(merged);
          return {
            success: true,
            accounts: data.accounts,
            source: 'cloud',
          };
        }

        if (res.status === 401 || res.status === 403) {
          return {
            success: false,
            accounts: [],
            source: 'cloud',
            error: data?.error || 'শুধুমাত্র সুপার অ্যাডমিন ইউজার তালিকা দেখতে পারবেন।',
          };
        }
      } catch {
        // Fall through cleanly to local cache when offline/unreachable
      }
    }

    return {
      success: true,
      accounts: readLocalRecords().map(toPublicAccount),
      source: 'local',
    };
  },

  createAccount: async (
    input: CreateStaffAccountInput
  ): Promise<{
    success: boolean;
    account?: StaffAccountPublic;
    source?: 'cloud' | 'local';
    message: string;
  }> => {
    const name = input.name.trim();
    const designation = (input.designation || '').trim();
    const username = normalizeUsername(input.username);
    const mobile = normalizePhoneNumber(input.mobile);
    const password = input.password.trim();

    if (!name || name.length < 2) {
      return { success: false, message: 'অনুগ্রহ করে ইউজারের সম্পূর্ণ নাম লিখুন।' };
    }
    if (!USERNAME_RE.test(username)) {
      return {
        success: false,
        message: 'ইউজারনেম ৩ থেকে ৩২ অক্ষরের ইংরেজি অক্ষর/সংখ্যা হতে হবে (যেমন: headmaster, accounts1)।',
      };
    }
    if (!mobile || mobile.length !== 11 || !mobile.startsWith('01')) {
      return { success: false, message: 'অনুগ্রহ করে সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন (যেমন: 018XXXXXXXX)।' };
    }
    if (!isStrongPassword(password)) {
      return {
        success: false,
        message: 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের এবং শক্তিশালী হতে হবে (সহজ বা ধারাবাহিক সংখ্যা নয়)।',
      };
    }

    const token = await getFirebaseBearerToken();
    const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine !== false;

    if (token && isOnline && typeof fetch === 'function') {
      try {
        const res = await fetch(getApiEndpoint(), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            name,
            designation,
            username,
            mobile,
            role: input.role,
            password,
            ...(Array.isArray(input.permissions) ? { permissions: input.permissions } : {}),
          }),
        });
        const data = (await res.json().catch(() => null)) as {
          success?: boolean;
          account?: StaffAccountPublic;
          error?: string;
          message?: string;
        } | null;

        if (res.ok && data?.success && data.account) {
          await staffAccountService.cacheLocalStaffCredential(data.account, password);
          return {
            success: true,
            account: data.account,
            source: 'cloud',
            message: data.message || `${data.account.name}-এর অ্যাকাউন্ট সফলভাবে তৈরি হয়েছে।`,
          };
        }

        // Propagate definitive validation / conflict / auth errors immediately
        if (res.status !== 503 && res.status !== 404) {
          return {
            success: false,
            message: data?.error || 'ক্লাউডে ইউজার অ্যাকাউন্ট তৈরি করতে ব্যর্থ হয়েছে।',
          };
        }
      } catch {
        // Local dev server or offline — fall through to local PBKDF2 persistence
      }
    }

    // Local fallback (offline or local dev without Service Account)
    const records = readLocalRecords();
    const duplicate = records.find(
      (r) =>
        normalizeUsername(r.username) === username ||
        normalizePhoneNumber(r.mobile) === mobile
    );
    if (duplicate) {
      return {
        success: false,
        message: 'এই ইউজারনেম বা মোবাইল নম্বরটি ইতিমধ্যেই অন্য অ্যাকাউন্টে ব্যবহৃত হয়েছে।',
      };
    }

    const nowIso = new Date().toISOString();
    const passwordHash = await hashPassword(password);
    const created: LocalStaffAccountRecord = {
      id: `STF-${Date.now().toString(36).toUpperCase()}`,
      name,
      designation,
      username,
      mobile,
      role: input.role,
      active: true,
      mustChangePassword: false,
      ...(Array.isArray(input.permissions) ? { permissions: input.permissions } : {}),
      passwordHash,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    writeLocalRecords([...records, created]);
    return {
      success: true,
      account: toPublicAccount(created),
      source: 'local',
      message: `${created.name}-এর অ্যাকাউন্ট লোকাল স্টোরেজে তৈরি হয়েছে (অনলাইন ক্লাউড সার্ভিস কনফিগার করলে সব ডিভাইসে সিঙ্ক হবে)।`,
    };
  },

  updateAccount: async (
    input: UpdateStaffAccountInput
  ): Promise<{
    success: boolean;
    account?: StaffAccountPublic;
    source?: 'cloud' | 'local';
    message: string;
  }> => {
    if (!input.id) {
      return { success: false, message: 'অ্যাকাউন্ট আইডি পাওয়া যায়নি।' };
    }
    if (input.password !== undefined && input.password.trim() !== '' && !isStrongPassword(input.password)) {
      return {
        success: false,
        message: 'নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের এবং শক্তিশালী হতে হবে।',
      };
    }

    const token = await getFirebaseBearerToken();
    const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine !== false;

    if (token && isOnline && typeof fetch === 'function') {
      try {
        const res = await fetch(getApiEndpoint(), {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(input),
        });
        const data = (await res.json().catch(() => null)) as {
          success?: boolean;
          account?: StaffAccountPublic;
          error?: string;
          message?: string;
        } | null;

        if (res.ok && data?.success && data.account) {
          await staffAccountService.cacheLocalStaffCredential(data.account, input.password);
          return {
            success: true,
            account: data.account,
            source: 'cloud',
            message: data.message || 'অ্যাকাউন্ট তথ্য সফলভাবে আপডেট হয়েছে।',
          };
        }

        if (res.status !== 503 && res.status !== 404) {
          return {
            success: false,
            message: data?.error || 'অ্যাকাউন্ট আপডেট করতে ব্যর্থ হয়েছে।',
          };
        }
      } catch {
        // Fall through to local update
      }
    }

    const records = readLocalRecords();
    const idx = records.findIndex((r) => r.id === input.id);
    if (idx === -1) {
      return { success: false, message: 'সংশ্লিষ্ট ইউজার অ্যাকাউন্টটি পাওয়া যায়নি।' };
    }

    const current = records[idx];
    const nextRole = input.role ?? current.role;
    const nextActive = input.active !== undefined ? input.active : current.active;

    if (current.role === 'super_admin' && (nextRole !== 'super_admin' || !nextActive)) {
      const otherActiveSuperAdmins = records.filter(
        (r) => r.id !== current.id && r.role === 'super_admin' && r.active !== false
      );
      if (otherActiveSuperAdmins.length === 0) {
        return {
          success: false,
          message: 'সর্বশেষ সক্রিয় সুপার অ্যাডমিন অ্যাকাউন্টটি স্থগিত বা পরিবর্তন করা যাবে না।',
        };
      }
    }

    const updated: LocalStaffAccountRecord = {
      ...current,
      name: input.name !== undefined ? input.name.trim() : current.name,
      designation: input.designation !== undefined ? input.designation.trim() : current.designation,
      username: input.username !== undefined ? normalizeUsername(input.username) : current.username,
      mobile: input.mobile !== undefined ? normalizePhoneNumber(input.mobile) : current.mobile,
      role: nextRole,
      active: nextActive,
      ...(Array.isArray(input.permissions) ? { permissions: input.permissions } : {}),
      passwordHash:
        input.password && input.password.trim()
          ? await hashPassword(input.password.trim())
          : current.passwordHash,
      updatedAt: new Date().toISOString(),
    };

    const nextList = [...records];
    nextList[idx] = updated;
    writeLocalRecords(nextList);

    return {
      success: true,
      account: toPublicAccount(updated),
      source: 'local',
      message: 'অ্যাকাউন্ট তথ্য সফলভাবে আপডেট হয়েছে।',
    };
  },

  deleteAccount: async (
    id: string
  ): Promise<{ success: boolean; message: string }> => {
    if (!id) {
      return { success: false, message: 'অ্যাকাউন্ট আইডি পাওয়া যায়নি।' };
    }

    const token = await getFirebaseBearerToken();
    const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine !== false;

    if (token && isOnline && typeof fetch === 'function') {
      try {
        const res = await fetch(`${getApiEndpoint()}?id=${encodeURIComponent(id)}`, {
          method: 'DELETE',
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });
        const data = (await res.json().catch(() => null)) as {
          success?: boolean;
          error?: string;
          message?: string;
        } | null;

        if (res.ok && data?.success) {
          writeLocalRecords(readLocalRecords().filter((r) => r.id !== id));
          return {
            success: true,
            message: data.message || 'ইউজার অ্যাকাউন্টটি মুছে ফেলা হয়েছে।',
          };
        }

        if (res.status !== 503 && res.status !== 404) {
          return {
            success: false,
            message: data?.error || 'অ্যাকাউন্ট মুছে ফেলতে ব্যর্থ হয়েছে।',
          };
        }
      } catch {
        // Fall through to local deletion
      }
    }

    const records = readLocalRecords();
    const target = records.find((r) => r.id === id);
    if (!target) {
      return { success: false, message: 'সংশ্লিষ্ট ইউজার অ্যাকাউন্টটি পাওয়া যায়নি।' };
    }

    if (target.role === 'super_admin' && target.active !== false) {
      const otherActiveSuperAdmins = records.filter(
        (r) => r.id !== id && r.role === 'super_admin' && r.active !== false
      );
      if (otherActiveSuperAdmins.length === 0) {
        return {
          success: false,
          message: 'সর্বশেষ সক্রিয় সুপার অ্যাডমিন অ্যাকাউন্টটি মুছে ফেলা যাবে না।',
        };
      }
    }

    writeLocalRecords(records.filter((r) => r.id !== id));
    return {
      success: true,
      message: 'ইউজার অ্যাকাউন্টটি সফলভাবে মুছে ফেলা হয়েছে।',
    };
  },
};

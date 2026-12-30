'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  CheckCircle2,
  Cloud,
  Edit3,
  Eye,
  EyeOff,
  GraduationCap,
  HardDrive,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
  UserCog,
  UserX,
  Wallet,
  X,
} from 'lucide-react';
import { teacherAuthService, UserSession } from '@/services/teacherAuthService';
import {
  staffAccountService,
  type ManagedStaffRole,
  type StaffAccountPublic,
} from '@/services/staffAccountService';
import {
  getRoleHomeRoute,
  isSuperAdminRole,
  ROLE_LABELS_BN,
} from '@/lib/routeAccess';
import { useAccessibleModal } from '@/lib/useAccessibleModal';
import { confirmDialog, showToast } from '@/components/ui/ToastProvider';
import { GranularPermissionsMatrix } from '@/components/users/GranularPermissionsMatrix';
import {
  DEFAULT_ROLE_PERMISSIONS,
  getEffectivePermissions,
  TOTAL_PERMISSION_COUNT,
} from '@/lib/granularRbac';

const ROLE_META: Record<
  ManagedStaffRole,
  {
    labelBn: string;
    labelEn: string;
    badgeClass: string;
    description: string;
  }
> = {
  super_admin: {
    labelBn: 'সুপার অ্যাডমিন',
    labelEn: 'Super Admin',
    badgeClass:
      'bg-emerald-50 text-[#0B5D3B] border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
    description:
      'সম্পূর্ণ সিস্টেম নিয়ন্ত্রণ, ইউজার ও রোল তৈরি, SMS গেটওয়ে কনফিগারেশন এবং সুপার অ্যাডমিন কনসোল।',
  },
  admin: {
    labelBn: 'অ্যাডমিন',
    labelEn: 'Admin',
    badgeClass:
      'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800',
    description:
      'দৈনন্দিন বিদ্যালয় পরিচালনা (ভর্তি, শিক্ষার্থী, হাজিরা, পরীক্ষা, OMR, শিক্ষক, নোটিশ, লাইব্রেরি, সেটিংস)। ইউজার ম্যানেজমেন্ট লকড।',
  },
  accounts: {
    labelBn: 'একাউন্স / হিসাবরক্ষক',
    labelEn: 'Accounts',
    badgeClass:
      'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
    description:
      'শুধুমাত্র ফি কালেকশন, আয়-ব্যয় খতিয়ান (Ledger), উপবৃত্তি (Stipend), শিক্ষার্থী তালিকা (শুধু দেখা) ও নোটিশ।',
  },
};

const PERMISSION_MATRIX = [
  {
    module: 'ইউজার ও রোল তৈরি / সুপার অ্যাডমিন কনসোল / SMS গেটওয়ে',
    super_admin: true,
    admin: false,
    accounts: false,
    teacher: false,
  },
  {
    module: 'ভর্তি, শিক্ষার্থী, ক্লাস-শাখা, লাইব্রেরি, ওয়েবসাইট CMS ও সেটিংস',
    super_admin: true,
    admin: true,
    accounts: false,
    teacher: false,
  },
  {
    module: 'ফি কালেকশন, বেতন-ভাতা, আয়-ব্যয় খতিয়ান ও উপবৃত্তি',
    super_admin: true,
    admin: true,
    accounts: true,
    teacher: false,
  },
  {
    module: 'দৈনিক হাজিরা, নম্বর এন্ট্রি, OMR স্ক্যান ও ক্লাস রুটিন',
    super_admin: true,
    admin: true,
    accounts: false,
    teacher: true,
  },
  {
    module: 'নোটিশ বোর্ড ও শিক্ষার্থী তথ্য দেখা (Read-Only Lookup)',
    super_admin: true,
    admin: true,
    accounts: true,
    teacher: true,
  },
];

type ModalMode = 'create' | 'edit' | 'password' | null;

export default function UsersRoleManagementPage() {
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  const [session, setSession] = useState<UserSession | null>(null);

  const [accounts, setAccounts] = useState<StaffAccountPublic[]>([]);
  const [teacherCount, setTeacherCount] = useState(0);
  const [dataSource, setDataSource] = useState<'cloud' | 'local'>('cloud');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | ManagedStaffRole>('all');

  // Modal state
  const [modalMode, setModalMode] = useState<ModalMode>(null);
  const [editingAccount, setEditingAccount] = useState<StaffAccountPublic | null>(null);
  const [formName, setFormName] = useState('');
  const [formDesignation, setFormDesignation] = useState('');
  const [formUsername, setFormUsername] = useState('');
  const [formMobile, setFormMobile] = useState('');
  const [formRole, setFormRole] = useState<ManagedStaffRole>('admin');
  const [formPermissions, setFormPermissions] = useState<string[]>([
    ...DEFAULT_ROLE_PERMISSIONS.admin,
  ]);
  const [formPassword, setFormPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const closeModal = useCallback(() => {
    setModalMode(null);
    setEditingAccount(null);
    setFormError(null);
    setFormPassword('');
    setShowPassword(false);
  }, []);

  const modalRef = useAccessibleModal<HTMLDivElement>(modalMode !== null, closeModal);

  const loadDirectory = useCallback(async (showSpinner = false) => {
    if (showSpinner) setRefreshing(true);
    try {
      const teachers = teacherAuthService.getAllTeachers();
      setTeacherCount(teachers.length);

      const res = await staffAccountService.listAccounts();
      if (res.success) {
        setAccounts(res.accounts);
        setDataSource(res.source);
      } else if (res.error) {
        showToast(res.error, 'error');
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    setMounted(true);
    const curr = teacherAuthService.getSession();
    setSession(curr);
    if (!curr || !isSuperAdminRole(curr.role)) {
      router.replace(curr ? getRoleHomeRoute(curr.role) : '/login');
      return;
    }
    loadDirectory(false);
  }, [router, loadDirectory]);

  const counts = useMemo(() => {
    let superAdmin = 0;
    let admin = 0;
    let accountsRole = 0;
    for (const acc of accounts) {
      if (!acc.active) continue;
      if (acc.role === 'super_admin') superAdmin += 1;
      else if (acc.role === 'admin') admin += 1;
      else if (acc.role === 'accounts') accountsRole += 1;
    }
    return { superAdmin, admin, accountsRole };
  }, [accounts]);

  const filteredAccounts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return accounts.filter((acc) => {
      if (roleFilter !== 'all' && acc.role !== roleFilter) return false;
      if (!q) return true;
      return (
        acc.name.toLowerCase().includes(q) ||
        acc.username.toLowerCase().includes(q) ||
        acc.mobile.includes(q) ||
        (acc.designation || '').toLowerCase().includes(q)
      );
    });
  }, [accounts, roleFilter, searchQuery]);

  const openCreateModal = (presetRole: ManagedStaffRole = 'admin') => {
    setEditingAccount(null);
    setFormName('');
    setFormDesignation(
      presetRole === 'super_admin'
        ? 'প্রধান শিক্ষক / সুপার অ্যাডমিন'
        : presetRole === 'accounts'
          ? 'হিসাবরক্ষক (একাউন্স)'
          : 'অফিস অ্যাডমিন'
    );
    setFormUsername(presetRole === 'super_admin' ? 'headmaster' : '');
    setFormMobile('');
    setFormRole(presetRole);
    setFormPermissions([...(DEFAULT_ROLE_PERMISSIONS[presetRole] || [])]);
    setFormPassword('');
    setFormError(null);
    setModalMode('create');
  };

  const openEditModal = (acc: StaffAccountPublic) => {
    setEditingAccount(acc);
    setFormName(acc.name);
    setFormDesignation(acc.designation || '');
    setFormUsername(acc.username);
    setFormMobile(acc.mobile);
    setFormRole(acc.role);
    setFormPermissions(getEffectivePermissions(acc.role, acc.permissions));
    setFormPassword('');
    setFormError(null);
    setModalMode('edit');
  };

  const openPasswordModal = (acc: StaffAccountPublic) => {
    setEditingAccount(acc);
    setFormPassword('');
    setFormError(null);
    setModalMode('password');
  };

  const handleSubmitModal = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSaving(true);

    try {
      if (modalMode === 'create') {
        const res = await staffAccountService.createAccount({
          name: formName,
          designation: formDesignation,
          username: formUsername,
          mobile: formMobile,
          role: formRole,
          password: formPassword,
          permissions: formPermissions,
        });
        if (!res.success) {
          setFormError(res.message);
          return;
        }
        showToast(res.message, 'success');
        closeModal();
        await loadDirectory(false);
        return;
      }

      if (modalMode === 'edit' && editingAccount) {
        const res = await staffAccountService.updateAccount({
          id: editingAccount.id,
          name: formName,
          designation: formDesignation,
          username: formUsername,
          mobile: formMobile,
          role: formRole,
          permissions: formPermissions,
        });
        if (!res.success) {
          setFormError(res.message);
          return;
        }
        showToast(res.message, 'success');
        closeModal();
        await loadDirectory(false);
        return;
      }

      if (modalMode === 'password' && editingAccount) {
        const res = await staffAccountService.updateAccount({
          id: editingAccount.id,
          password: formPassword,
        });
        if (!res.success) {
          setFormError(res.message);
          return;
        }
        showToast(`${editingAccount.name}-এর পাসওয়ার্ড সফলভাবে রিসেট হয়েছে।`, 'success');
        closeModal();
      }
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (acc: StaffAccountPublic) => {
    const nextActive = !acc.active;
    const confirmed = await confirmDialog({
      title: nextActive ? 'অ্যাকাউন্ট সক্রিয় করবেন?' : 'অ্যাকাউন্ট স্থগিত করবেন?',
      message: nextActive
        ? `${acc.name} (${acc.username}) পুনরায় সিস্টেমে লগইন করতে পারবেন।`
        : `${acc.name} (${acc.username}) স্থগিত করলে তিনি আর লগইন করতে পারবেন না।`,
      confirmLabel: nextActive ? 'সক্রিয় করুন' : 'স্থগিত করুন',
      cancelLabel: 'বাতিল',
      danger: !nextActive,
    });
    if (!confirmed) return;

    const res = await staffAccountService.updateAccount({
      id: acc.id,
      active: nextActive,
    });
    if (!res.success) {
      showToast(res.message, 'error');
      return;
    }
    showToast(res.message, 'success');
    await loadDirectory(false);
  };

  const handleDeleteAccount = async (acc: StaffAccountPublic) => {
    const confirmed = await confirmDialog({
      title: 'ইউজার অ্যাকাউন্ট মুছে ফেলবেন?',
      message: `${acc.name} (@${acc.username} · ${ROLE_LABELS_BN[acc.role]}) অ্যাকাউন্টটি স্থায়ীভাবে মুছে ফেলা হবে।`,
      confirmLabel: 'হ্যাঁ, মুছে ফেলুন',
      cancelLabel: 'বাতিল',
      danger: true,
    });
    if (!confirmed) return;

    const res = await staffAccountService.deleteAccount(acc.id);
    if (!res.success) {
      showToast(res.message, 'error');
      return;
    }
    showToast(res.message, 'success');
    await loadDirectory(false);
  };

  if (!mounted || !session || !isSuperAdminRole(session.role)) {
    return (
      <div className="max-w-xl mx-auto my-12 px-4">
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-8 border border-slate-200 dark:border-slate-800 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center mx-auto">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <h1 className="text-lg font-extrabold text-slate-900 dark:text-white">
            শুধুমাত্র সুপার অ্যাডমিন অনুমোদিত
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            ইউজার ও রোল ম্যানেজমেন্ট কনসোলে প্রবেশ করতে সুপার অ্যাডমিন অনুমতি প্রয়োজন।
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-[1440px] mx-auto space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-xs">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#0B5D3B]/10 text-[#0B5D3B] dark:bg-emerald-950 dark:text-emerald-300 text-xs font-extrabold border border-[#0B5D3B]/20">
              <ShieldCheck className="w-3.5 h-3.5" />
              সুপার অ্যাডমিন কনসোল
            </span>
            <span
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold border ${
                dataSource === 'cloud'
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                  : 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800'
              }`}
            >
              {dataSource === 'cloud' ? (
                <>
                  <Cloud className="w-3.5 h-3.5" /> ক্লাউড সিঙ্ক সচল
                </>
              ) : (
                <>
                  <HardDrive className="w-3.5 h-3.5" /> লোকাল মোড
                </>
              )}
            </span>
          </div>
          <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight">
            ইউজার ও রোল ম্যানেজমেন্ট (RBAC)
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            বারবার Firebase ইমেইল না দিয়েই সুপার অ্যাডমিন, অ্যাডমিন এবং একাউন্স ইউজারদের জন্য সহজ ইউজারনেম / মোবাইল ও পাসওয়ার্ড তৈরি করুন।
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => loadDirectory(true)}
            disabled={refreshing}
            className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
            রিফ্রেশ
          </button>
          <button
            type="button"
            onClick={() => openCreateModal('admin')}
            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#0B5D3B] hover:bg-[#08472d] text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-2 shadow-sm transition cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            নতুন ইউজার যুক্ত করুন
          </button>
        </div>
      </div>

      {/* First-Time Quick Setup Banner if no Super Admin easy-login exists yet */}
      {!loading && counts.superAdmin === 0 && (
        <div className="bg-gradient-to-r from-[#0B5D3B] to-emerald-800 text-white rounded-2xl p-5 sm:p-6 shadow-md border border-emerald-700/60 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5 text-[#F4B400]" />
            </div>
            <div className="space-y-1">
              <h2 className="text-base font-black">
                নিজের সহজ সুপার অ্যাডমিন লগইন তৈরি করুন (Firebase ইমেইল ছাড়াই!)
              </h2>
              <p className="text-xs sm:text-sm text-emerald-100 leading-relaxed max-w-2xl">
                এখনই আপনার জন্য একটি সহজ ইউজারনেম (যেমন: <code className="px-1.5 py-0.5 rounded bg-black/25 text-amber-200 font-bold">headmaster</code>) ও ১১-ডিজিট মোবাইল নম্বর দিয়ে সুপার অ্যাডমিন অ্যাকাউন্ট তৈরি করে নিন। এরপর থেকে যেকোনো পিসি বা মোবাইলে শুধু ইউজারনেম/মোবাইল + পাসওয়ার্ড দিলেই স্বয়ংক্রিয়ভাবে ক্লাউড সিঙ্কসহ লগইন হবে।
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => openCreateModal('super_admin')}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#F4B400] hover:bg-amber-400 text-slate-950 font-black text-xs sm:text-sm shrink-0 transition shadow-sm cursor-pointer"
          >
            সুপার অ্যাডমিন আইডি তৈরি করুন
          </button>
        </div>
      )}

      {/* 4 KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl p-4 sm:p-5 flex items-center justify-between">
          <div>
            <p className="text-xs font-bold text-slate-500 dark:text-slate-400">সুপার অ্যাডমিন</p>
            <p className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white mt-1 tabular-nums">
              {counts.superAdmin}
            </p>
            <p className="text-[11px] text-emerald-700 dark:text-emerald-400 font-semibold mt-0.5">
              সর্বোচ্চ নিয়ন্ত্রণ
            </p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-[#0B5D3B] dark:text-emerald-300 flex items-center justify-center">
            <ShieldCheck className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl p-4 sm:p-5 flex items-center justify-between">
          <div>
            <p className="text-xs font-bold text-slate-500 dark:text-slate-400">অ্যাডমিন ইউজার</p>
            <p className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white mt-1 tabular-nums">
              {counts.admin}
            </p>
            <p className="text-[11px] text-indigo-600 dark:text-indigo-400 font-semibold mt-0.5">
              দৈনন্দিন পরিচালনা
            </p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-300 flex items-center justify-center">
            <UserCog className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl p-4 sm:p-5 flex items-center justify-between">
          <div>
            <p className="text-xs font-bold text-slate-500 dark:text-slate-400">একাউন্স / হিসাব</p>
            <p className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white mt-1 tabular-nums">
              {counts.accountsRole}
            </p>
            <p className="text-[11px] text-amber-700 dark:text-amber-400 font-semibold mt-0.5">
              ফি ও খতিয়ান সীমাবদ্ধ
            </p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 flex items-center justify-center">
            <Wallet className="w-5 h-5" />
          </div>
        </div>

        <Link
          href="/dashboard/teacher/"
          className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 hover:border-emerald-300 dark:hover:border-emerald-700 rounded-2xl p-4 sm:p-5 flex items-center justify-between transition group"
        >
          <div>
            <p className="text-xs font-bold text-slate-500 dark:text-slate-400">নিবন্ধিত শিক্ষক</p>
            <p className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white mt-1 tabular-nums">
              {teacherCount}
            </p>
            <p className="text-[11px] text-[#0B5D3B] dark:text-emerald-400 font-semibold mt-0.5 group-hover:underline">
              শিক্ষক তালিকা দেখুন →
            </p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 flex items-center justify-center">
            <GraduationCap className="w-5 h-5" />
          </div>
        </Link>
      </div>

      {/* Staff Accounts Directory Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl overflow-hidden shadow-xs">
        <div className="p-4 sm:p-5 border-b border-slate-200/80 dark:border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 flex-wrap">
            {(
              [
                { id: 'all', label: 'সকল রোল' },
                { id: 'super_admin', label: 'সুপার অ্যাডমিন' },
                { id: 'admin', label: 'অ্যাডমিন' },
                { id: 'accounts', label: 'একাউন্স' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setRoleFilter(tab.id)}
                className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                  roleFilter === tab.id
                    ? 'bg-[#0B5D3B] text-white shadow-xs'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full md:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="নাম, ইউজারনেম বা মোবাইল খুঁজুন..."
              className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]/30 focus:border-[#0B5D3B]"
            />
          </div>
        </div>

        {loading ? (
          <div className="p-10 text-center text-sm text-slate-400 font-semibold">
            ইউজার তালিকা লোড হচ্ছে...
          </div>
        ) : filteredAccounts.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-400 flex items-center justify-center mx-auto">
              <UserCog className="w-6 h-6" />
            </div>
            <p className="text-sm font-bold text-slate-700 dark:text-slate-300">
              কোনো স্টাফ অ্যাকাউন্ট পাওয়া যায়নি
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              উপরের &ldquo;নতুন ইউজার যুক্ত করুন&rdquo; বাটনে ক্লিক করে সুপার অ্যাডমিন, অ্যাডমিন অথবা একাউন্স ইউজার তৈরি করুন।
            </p>
            <div className="flex items-center justify-center gap-2 pt-1 flex-wrap">
              <button
                type="button"
                onClick={() => openCreateModal('super_admin')}
                className="px-3.5 py-2 rounded-xl bg-[#0B5D3B] text-white text-xs font-bold cursor-pointer"
              >
                + সুপার অ্যাডমিন
              </button>
              <button
                type="button"
                onClick={() => openCreateModal('admin')}
                className="px-3.5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold cursor-pointer"
              >
                + অ্যাডমিন
              </button>
              <button
                type="button"
                onClick={() => openCreateModal('accounts')}
                className="px-3.5 py-2 rounded-xl bg-amber-600 text-white text-xs font-bold cursor-pointer"
              >
                + একাউন্স
              </button>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50/90 dark:bg-slate-800/70 border-b border-slate-200/80 dark:border-slate-800 text-[11px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4">নাম ও পদবি</th>
                  <th className="py-3 px-4">ইউজারনেম ও মোবাইল</th>
                  <th className="py-3 px-4">রোল (Role)</th>
                  <th className="py-3 px-4">অবস্থা</th>
                  <th className="py-3 px-4 text-right">অ্যাকশন</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-sm">
                {filteredAccounts.map((acc) => {
                  const meta = ROLE_META[acc.role];
                  return (
                    <tr
                      key={acc.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-slate-900 dark:text-white">{acc.name}</div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          {acc.designation || meta.labelBn}
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-mono text-xs font-bold text-slate-800 dark:text-slate-200">
                          @{acc.username}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                          {acc.mobile}
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <span
                          className={`inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-extrabold border ${meta.badgeClass}`}
                        >
                          {meta.labelBn}
                        </span>
                        {Array.isArray(acc.permissions) && (
                          <span className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 mt-1">
                            কাস্টম: {acc.permissions.length}/{TOTAL_PERMISSION_COUNT}
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        {acc.active ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 text-xs font-bold">
                            <CheckCircle2 className="w-3.5 h-3.5" /> সক্রিয়
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 text-xs font-bold">
                            <Lock className="w-3.5 h-3.5" /> স্থগিত
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(acc)}
                            className="p-2 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 transition cursor-pointer"
                            title="তথ্য সম্পাদনা"
                            aria-label={`${acc.name} সম্পাদনা`}
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openPasswordModal(acc)}
                            className="p-2 rounded-lg text-slate-500 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/40 transition cursor-pointer"
                            title="পাসওয়ার্ড রিসেট"
                            aria-label={`${acc.name} পাসওয়ার্ড রিসেট`}
                          >
                            <KeyRound className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleActive(acc)}
                            className="p-2 rounded-lg text-slate-500 hover:text-emerald-700 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition cursor-pointer"
                            title={acc.active ? 'স্থগিত করুন' : 'সক্রিয় করুন'}
                            aria-label={acc.active ? 'স্থগিত করুন' : 'সক্রিয় করুন'}
                          >
                            {acc.active ? (
                              <UserX className="w-4 h-4" />
                            ) : (
                              <UserCheck className="w-4 h-4" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteAccount(acc)}
                            className="p-2 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition cursor-pointer"
                            title="মুছে ফেলুন"
                            aria-label={`${acc.name} মুছে ফেলুন`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Role Permission Reference Matrix */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-xs space-y-4">
        <div>
          <h2 className="text-base font-black text-slate-900 dark:text-white">
            ৪-রোল অ্যাক্সেস পারমিশন ম্যাট্রিক্স (RBAC)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            প্রতিটি রোলের অনুমতি ক্লায়েন্ট রাউটার, সার্ভার API এবং Cloud Firestore Rules — তিন স্তরেই সুরক্ষিত।
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2.5 pr-4 text-left font-bold">মডিউল / কার্যপরিধি</th>
                <th className="py-2.5 px-3 text-center font-extrabold text-[#0B5D3B] dark:text-emerald-400">
                  সুপার অ্যাডমিন
                </th>
                <th className="py-2.5 px-3 text-center font-extrabold text-indigo-700 dark:text-indigo-400">
                  অ্যাডমিন
                </th>
                <th className="py-2.5 px-3 text-center font-extrabold text-amber-700 dark:text-amber-400">
                  একাউন্স
                </th>
                <th className="py-2.5 px-3 text-center font-extrabold text-slate-700 dark:text-slate-300">
                  শিক্ষক
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {PERMISSION_MATRIX.map((row) => (
                <tr key={row.module}>
                  <td className="py-2.5 pr-4 font-semibold text-slate-700 dark:text-slate-300">
                    {row.module}
                  </td>
                  {(['super_admin', 'admin', 'accounts', 'teacher'] as const).map((r) => (
                    <td key={r} className="py-2.5 px-3 text-center">
                      {row[r] ? (
                        <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-black">
                          ✓
                        </span>
                      ) : (
                        <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-400 font-bold">
                          —
                        </span>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Accessible Create / Edit / Reset Password Modal */}
      {modalMode !== null && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeModal();
          }}
        >
          <div
            ref={modalRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="staff-modal-title"
            className="w-full max-w-lg bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h2
                  id="staff-modal-title"
                  className="text-base font-black text-slate-900 dark:text-white"
                >
                  {modalMode === 'create'
                    ? 'নতুন স্টাফ ইউজার তৈরি করুন'
                    : modalMode === 'edit'
                      ? 'ইউজার তথ্য ও রোল সম্পাদনা'
                      : `পাসওয়ার্ড রিসেট (${editingAccount?.name})`}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {modalMode === 'password'
                    ? 'নতুন পাসওয়ার্ড PBKDF2 হ্যাশ হয়ে নিরাপদে সংরক্ষিত হবে।'
                    : 'লগইন পেজে ইউজারনেম বা ১১-ডিজিট মোবাইল দিয়ে প্রবেশ করা যাবে।'}
                </p>
              </div>
              <button
                type="button"
                onClick={closeModal}
                aria-label="বন্ধ করুন"
                className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitModal} className="p-5 space-y-4">
              {formError && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs font-bold text-rose-700 dark:text-rose-300"
                >
                  {formError}
                </div>
              )}

              {modalMode !== 'password' && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label htmlFor="df-860397-1" className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                        সম্পূর্ণ নাম <span className="text-rose-500">*</span>
                      </label>
                      <input id="df-860397-1"
                        type="text"
                        required
                        value={formName}
                        onChange={(e) => setFormName(e.target.value)}
                        placeholder="যেমন: মোঃ কামাল উদ্দিন"
                        className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]/30 focus:border-[#0B5D3B]"
                      />
                    </div>
                    <div>
                      <label htmlFor="df-860397-2" className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                        পদবি (Designation)
                      </label>
                      <input id="df-860397-2"
                        type="text"
                        value={formDesignation}
                        onChange={(e) => setFormDesignation(e.target.value)}
                        placeholder="যেমন: হিসাবরক্ষক / অফিস সহকারী"
                        className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]/30 focus:border-[#0B5D3B]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label htmlFor="df-860397-3" className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                        ইউজারনেম (ইংরেজি) <span className="text-rose-500">*</span>
                      </label>
                      <input id="df-860397-3"
                        type="text"
                        required
                        value={formUsername}
                        onChange={(e) => setFormUsername(e.target.value.toLowerCase())}
                        placeholder="headmaster / accounts1"
                        className="w-full px-3.5 py-2.5 text-sm font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]/30 focus:border-[#0B5D3B]"
                      />
                    </div>
                    <div>
                      <label htmlFor="df-860397-4" className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                        ১১-ডিজিট মোবাইল নম্বর <span className="text-rose-500">*</span>
                      </label>
                      <input inputMode="tel" id="df-860397-4"
                        type="tel"
                        required
                        value={formMobile}
                        onChange={(e) => setFormMobile(e.target.value)}
                        placeholder="018XXXXXXXX"
                        className="w-full px-3.5 py-2.5 text-sm font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]/30 focus:border-[#0B5D3B]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                      রোল নির্বাচন করুন <span className="text-rose-500">*</span>
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      {(['super_admin', 'admin', 'accounts'] as ManagedStaffRole[]).map((r) => (
                        <button
                          key={r}
                          type="button"
                          onClick={() => {
                            setFormRole(r);
                            setFormPermissions([...(DEFAULT_ROLE_PERMISSIONS[r] || [])]);
                          }}
                          className={`py-2.5 px-2 rounded-xl border text-xs font-extrabold transition cursor-pointer ${
                            formRole === r
                              ? 'bg-[#0B5D3B] text-white border-[#0B5D3B] shadow-xs'
                              : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-300'
                          }`}
                        >
                          {ROLE_META[r].labelBn}
                        </button>
                      ))}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
                      {ROLE_META[formRole].description}
                    </p>
                  </div>

                  <GranularPermissionsMatrix
                    role={formRole}
                    selectedPermissions={formPermissions}
                    onChange={setFormPermissions}
                  />
                </>
              )}

              {(modalMode === 'create' || modalMode === 'password') && (
                <div>
                  <label htmlFor="df-860397-5" className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    {modalMode === 'create' ? 'পাসওয়ার্ড (কমপক্ষে ৬ অক্ষর)' : 'নতুন পাসওয়ার্ড (কমপক্ষে ৬ অক্ষর)'}{' '}
                    <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <input id="df-860397-5"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={formPassword}
                      onChange={(e) => setFormPassword(e.target.value)}
                      placeholder="শক্তিশালী পাসওয়ার্ড লিখুন (যেমন: Bhs#2026)"
                      className="w-full px-3.5 py-2.5 pr-11 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]/30 focus:border-[#0B5D3B]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'পাসওয়ার্ড লুকান' : 'পাসওয়ার্ড দেখুন'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={closeModal}
                  className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[42px] px-5 py-2 rounded-xl bg-[#0B5D3B] hover:bg-[#08472d] disabled:opacity-60 text-white text-xs sm:text-sm font-extrabold transition cursor-pointer"
                >
                  {saving
                    ? 'সংরক্ষণ হচ্ছে...'
                    : modalMode === 'create'
                      ? 'ইউজার তৈরি করুন'
                      : modalMode === 'edit'
                        ? 'পরিবর্তন সংরক্ষণ করুন'
                        : 'পাসওয়ার্ড আপডেট করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

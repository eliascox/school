'use client';

import React, { useState, useEffect, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Eye,
  EyeOff,
  Lock,
  User,
  School,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Phone,
  Mail,
  KeyRound,
  ArrowRight,
  ArrowLeft,
  HelpCircle,
  Smartphone,
  X,
  BarChart3,
  CreditCard,
  Bell,
  ShieldCheck,
  Cloud,
  ChevronDown,
  ChevronUp,
  UserCog,
  Wallet,
  GraduationCap,
} from 'lucide-react';
import {
  teacherAuthService,
  canAllowPublicAdminSelfSetup,
} from '@/services/teacherAuthService';
import { firebaseSyncService } from '@/services/firebaseSyncService';
import {
  settingsService,
  SchoolSettings,
  getEnglishSchoolName,
} from '@/services/settingsService';
import { toBanglaDigits } from '@/lib/resultPortalUtils';
import { getRoleHomeRoute } from '@/lib/routeAccess';
import TeacherOtpResetModal from '@/components/TeacherOtpResetModal';
import { useAccessibleModal } from '@/lib/useAccessibleModal';
import { useFirebaseAuth } from '@/components/auth/FirebaseAuthProvider';
import { shouldAutoResumeLoginPage } from '@/components/auth/firebaseAuthState';
import { getSupabaseBrowserClient } from '@/lib/supabaseClient';

const SPLIT_INPUT_CLASS =
  'w-full pl-11 pr-4 py-3 rounded-xl bg-[#F8FAFC] border border-slate-200/90 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-[#0B5D3B] focus:outline-none focus:ring-4 focus:ring-emerald-600/10 transition-all';

const SPLIT_INPUT_PR11_CLASS =
  'w-full pl-11 pr-11 py-3 rounded-xl bg-[#F8FAFC] border border-slate-200/90 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-[#0B5D3B] focus:outline-none focus:ring-4 focus:ring-emerald-600/10 transition-all';

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const firebaseAuth = useFirebaseAuth();
  const [mounted, setMounted] = useState(false);

  const [schoolSettings, setSchoolSettings] = useState<SchoolSettings | null>(null);
  const [logoFailed, setLogoFailed] = useState(false);

  // Unified 4-role login fields
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [isCapsLockOn, setIsCapsLockOn] = useState(false);

  // Collapsible emergency Firebase Email Recovery (for Super Admin root bootstrap)
  const [showFirebaseRecovery, setShowFirebaseRecovery] = useState(false);
  const [recoveryEmail, setRecoveryEmail] = useState('');
  const [recoveryPassword, setRecoveryPassword] = useState('');
  const [showRecoveryPassword, setShowRecoveryPassword] = useState(false);

  const [showOtpModal, setShowOtpModal] = useState(false);
  const [showHelpModal, setShowHelpModal] = useState(false);
  const helpModalRef = useAccessibleModal<HTMLDivElement>(showHelpModal, () =>
    setShowHelpModal(false),
  );

  const [isLoading, setIsLoading] = useState(false);
  const [syncProgressLabel, setSyncProgressLabel] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [adminNeedsSetup, setAdminNeedsSetup] = useState(false);
  const [setupConfirmPassword, setSetupConfirmPassword] = useState('');
  const [sendingResetEmail, setSendingResetEmail] = useState(false);

  // Supabase Email Password Recovery Mode (when user returns from email reset link)
  const [isEmailRecoveryMode, setIsEmailRecoveryMode] = useState(false);
  const [recoveryNewPassword, setRecoveryNewPassword] = useState('');
  const [recoveryConfirmPassword, setRecoveryConfirmPassword] = useState('');
  const [recoverySaving, setRecoverySaving] = useState(false);

  useEffect(() => {
    setMounted(true);
    const settings = settingsService.getSettings();
    setSchoolSettings(settings);
    const allowSelfSetup = canAllowPublicAdminSelfSetup();
    setAdminNeedsSetup(allowSelfSetup);

    const unsubscribe = settingsService.subscribe((updated) => {
      setSchoolSettings(updated);
    });

    const handleStorage = (e: StorageEvent) => {
      if (e.key === 'sms_school_settings') {
        setSchoolSettings(settingsService.getSettings());
      }
      if (e.key === 'sms_admin_password') {
        setAdminNeedsSetup(canAllowPublicAdminSelfSetup());
      }
    };
    window.addEventListener('storage', handleStorage);

    const roleParam = searchParams.get('role');
    if (roleParam === 'recovery') {
      setShowFirebaseRecovery(true);
    }

    // Detect Supabase Email Password Recovery link (`?recovery=1` or `#type=recovery` or `PASSWORD_RECOVERY` event)
    const hashStr = typeof window !== 'undefined' ? window.location.hash || '' : '';
    const isRecoveryReturn =
      searchParams.get('recovery') === '1' || hashStr.includes('type=recovery');
    if (isRecoveryReturn) {
      setIsEmailRecoveryMode(true);
    }

    const sbClient = getSupabaseBrowserClient();
    const authSub = sbClient?.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') {
        setIsEmailRecoveryMode(true);
      }
    });

    if (typeof window !== 'undefined') {
      const rememberedCloud = firebaseSyncService.getRememberedCloudAuthMeta();
      const savedUser = localStorage.getItem('sms_remember_identifier');
      if (rememberedCloud?.email) {
        setRecoveryEmail(rememberedCloud.email);
      }
      if (savedUser && !savedUser.includes('@')) {
        setIdentifier(savedUser);
      } else if (allowSelfSetup) {
        setIdentifier('admin');
      }

      // Auto-resume already-signed-in verified Firebase Cloud session (any of the 4 roles!)
      if (
        !isRecoveryReturn &&
        roleParam !== 'teacher' &&
        roleParam !== 'switch' &&
        searchParams.get('loggedOut') !== '1' &&
        !teacherAuthService.isExplicitLogoutActive()
      ) {
        teacherAuthService
          .tryRestoreVerifiedCloudAdminSession()
          .then((restored) => {
            if (restored) {
              router.replace(getRoleHomeRoute(restored.role));
            }
          })
          .catch(() => {});
      }
    }

    return () => {
      unsubscribe();
      window.removeEventListener('storage', handleStorage);
      authSub?.data?.subscription?.unsubscribe();
    };
  }, [searchParams, router]);

  // React immediately once root FirebaseAuthProvider settles a verified session
  useEffect(() => {
    if (isEmailRecoveryMode) return;
    if (
      !shouldAutoResumeLoginPage({
        roleParam: searchParams.get('role'),
        loggedOutParam: searchParams.get('loggedOut'),
        explicitLogoutActive: teacherAuthService.isExplicitLogoutActive(),
        activeRole: 'unified',
        isLoading,
        firebaseReady: firebaseAuth.ready,
        firebaseIsAdmin: firebaseAuth.isAdmin,
        firebaseAuthenticated: firebaseAuth.status === 'authenticated',
      })
    ) {
      return;
    }
    if (searchParams.get('role') === 'switch') return;
    teacherAuthService
      .tryRestoreVerifiedCloudAdminSession()
      .then((restored) => {
        if (restored) {
          router.replace(getRoleHomeRoute(restored.role));
        }
      })
      .catch(() => {});
  }, [
    firebaseAuth.ready,
    firebaseAuth.status,
    firebaseAuth.isAdmin,
    isLoading,
    isEmailRecoveryMode,
    searchParams,
    router,
  ]);

  const handleCompleteEmailRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');
    setSuccessMessage('');
    const cleanNew = recoveryNewPassword.trim();
    if (cleanNew.length < 6) {
      setErrorMessage('নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।');
      return;
    }
    if (cleanNew !== recoveryConfirmPassword.trim()) {
      setErrorMessage('দুটি পাসওয়ার্ড মেলেনি! পুনরায় যাচাই করুন।');
      return;
    }
    const sbClient = getSupabaseBrowserClient();
    if (!sbClient) {
      setErrorMessage('ক্লাউড রিকভারি সেশন পাওয়া যায়নি।');
      return;
    }
    setRecoverySaving(true);
    try {
      const { data, error } = await sbClient.auth.updateUser({ password: cleanNew });
      if (error) {
        setErrorMessage(error.message || 'পাসওয়ার্ড আপডেট করা যায়নি। পুনরায় রিসেট লিংক নিন।');
        return;
      }
      await teacherAuthService.syncVerifiedAdminOfflinePasswordHash(cleanNew, data?.user?.email);
      setIsEmailRecoveryMode(false);
      setRecoveryNewPassword('');
      setRecoveryConfirmPassword('');
      setSuccessMessage('অভিনন্দন! আপনার নতুন অ্যাডমিন পাসওয়ার্ড সফলভাবে সেট হয়েছে। এখন লগইন করুন।');
    } catch {
      setErrorMessage('পাসওয়ার্ড রিসেট সম্পন্ন করতে সমস্যা হয়েছে।');
    } finally {
      setRecoverySaving(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    setIsCapsLockOn(e.getModifierState('CapsLock'));
  };

  const handleAdminPasswordResetEmail = async () => {
    setErrorMessage('');
    setSuccessMessage('');
    const targetEmail = (recoveryEmail || identifier).trim();
    if (!targetEmail || !targetEmail.includes('@')) {
      setShowFirebaseRecovery(true);
      setErrorMessage(
        isEn
          ? 'Enter your registered Firebase Super Admin email below to receive a password reset link.'
          : 'পাসওয়ার্ড রিসেট লিংক পেতে নিচের Firebase রিকভারি ঘরে আপনার নিবন্ধিত ইমেইল লিখুন।'
      );
      return;
    }
    setSendingResetEmail(true);
    try {
      const res = await firebaseAuth.sendPasswordReset(targetEmail);
      if (res.success) {
        setSuccessMessage(res.message);
      } else {
        setErrorMessage(res.message);
      }
    } finally {
      setSendingResetEmail(false);
    }
  };

  // Unified 4-Role Sign-In Handler (Super Admin, Admin, Accounts, Teacher)
  const handleUnifiedSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');
    setSuccessMessage('');
    setSyncProgressLabel('');
    setIsLoading(true);

    const cleanId = identifier.trim();

    if (rememberMe && cleanId && !cleanId.includes('@')) {
      localStorage.setItem('sms_remember_identifier', cleanId);
    } else if (!rememberMe) {
      localStorage.removeItem('sms_remember_identifier');
    }

    setTimeout(async () => {
      try {
        if (adminNeedsSetup && canAllowPublicAdminSelfSetup()) {
          if (password !== setupConfirmPassword) {
            setErrorMessage('দুটি পাসওয়ার্ড মেলেনি! অনুগ্রহ করে একই পাসওয়ার্ড লিখুন।');
            setIsLoading(false);
            return;
          }
          const setupRes = await teacherAuthService.initializeAdminPassword(
            password,
            cleanId || 'admin'
          );
          if (!setupRes.success) {
            setErrorMessage(setupRes.message);
            setIsLoading(false);
            return;
          }
          setAdminNeedsSetup(false);
          const loginRes = await teacherAuthService.unifiedLogin(cleanId || 'admin', password);
          if (loginRes.success) {
            setSuccessMessage('অ্যাডমিন পাসওয়ার্ড সেটআপ ও লগইন সফল হয়েছে!');
            setTimeout(() => router.push('/dashboard'), 500);
          } else {
            setSuccessMessage(setupRes.message);
            setIsLoading(false);
          }
          return;
        }

        const res = await teacherAuthService.loginWithRoleAccount(cleanId, password, (p) => {
          setSyncProgressLabel(`${p.step} (${p.percent}%)`);
        });

        if (res.success) {
          setSuccessMessage(res.message);
          setSyncProgressLabel('');
          const dest = res.redirectTo || getRoleHomeRoute(res.role);
          setTimeout(() => {
            router.push(dest);
          }, 500);
        } else {
          setErrorMessage(res.message || 'ভুল ইউজারনেম/মোবাইল অথবা পাসওয়ার্ড!');
          if (res.requiresCloudAuth) {
            setShowFirebaseRecovery(true);
          }
          setSyncProgressLabel('');
          setIsLoading(false);
        }
      } catch {
        setErrorMessage('লগইন প্রক্রিয়ায় ত্রুটি হয়েছে। পুনরায় চেষ্টা করুন।');
        setSyncProgressLabel('');
        setIsLoading(false);
      }
    }, 150);
  };

  // Emergency Firebase Console Email Recovery Sign-In Handler (Super Admin root bootstrap)
  const handleFirebaseRecoverySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');
    setSuccessMessage('');
    setSyncProgressLabel('');
    setIsLoading(true);

    try {
      const res = await teacherAuthService.loginAdminWithCloudAuth(
        recoveryEmail.trim(),
        recoveryPassword,
        (p) => setSyncProgressLabel(`${p.step} (${p.percent}%)`)
      );
      if (res.success) {
        setSuccessMessage(res.message);
        setSyncProgressLabel('');
        const dest = res.redirectTo || getRoleHomeRoute(res.role);
        setTimeout(() => router.push(dest), 500);
      } else {
        setErrorMessage(res.message || 'Firebase ইমেইল বা পাসওয়ার্ড সঠিক নয়।');
        setSyncProgressLabel('');
        setIsLoading(false);
      }
    } catch {
      setErrorMessage('ক্লাউড রিকভারি লগইনে ত্রুটি হয়েছে।');
      setSyncProgressLabel('');
      setIsLoading(false);
    }
  };

  const isEn = schoolSettings?.language === 'en';
  const schoolName = isEn
    ? getEnglishSchoolName(schoolSettings, 'Baraitali High School')
    : schoolSettings?.schoolName?.trim() || 'বরইতলী উচ্চ বিদ্যালয়';
  const eiin = schoolSettings?.eiin?.trim() || '106184';
  const phone = schoolSettings?.phone?.trim() || '০১৭১১-XXXXXX';
  const email = schoolSettings?.email?.trim() || 'info@school.edu.bd';
  const schoolLogo = schoolSettings?.schoolLogo?.trim() || '/logo.png';

  useEffect(() => {
    setLogoFailed(false);
  }, [schoolLogo]);

  if (!mounted) {
    return (
      <div className="min-h-screen bg-[#F3F6F5] flex items-center justify-center">
        <Loader2 className="w-8 h-8 text-[#0B5D3B] animate-spin" />
      </div>
    );
  }

  const portalHighlights = isEn
    ? [
        { icon: BarChart3, label: 'Results & digital attendance' },
        { icon: CreditCard, label: 'Dedicated Accounts & fees' },
        { icon: Bell, label: '4-role cloud-synced portal' },
      ]
    : [
        { icon: BarChart3, label: 'ফলাফল ও ডিজিটাল হাজিরা' },
        { icon: CreditCard, label: 'আলাদা একাউন্স ও ফি আদায়' },
        { icon: Bell, label: '৪-রোল ক্লাউড সিঙ্ক পোর্টাল' },
      ];

  const supportedRoles = [
    { icon: ShieldCheck, label: isEn ? 'Super Admin' : 'সুপার অ্যাডমিন', color: 'text-[#0B5D3B] bg-emerald-50 border-emerald-200/80' },
    { icon: UserCog, label: isEn ? 'Admin' : 'অ্যাডমিন', color: 'text-indigo-700 bg-indigo-50 border-indigo-200/80' },
    { icon: Wallet, label: isEn ? 'Accounts' : 'একাউন্স', color: 'text-amber-800 bg-amber-50 border-amber-200/80' },
    { icon: GraduationCap, label: isEn ? 'Teacher' : 'শিক্ষক', color: 'text-slate-700 bg-slate-100 border-slate-200/80' },
  ];

  return (
    <div className="min-h-screen w-full bg-[#F3F6F5] text-slate-900 relative overflow-x-clip flex flex-col justify-center items-center p-4 sm:p-6">
      {/* Subtle Ambient Emerald Pearl Glows */}
      <div
        className="pointer-events-none fixed -top-32 -left-24 w-96 h-96 rounded-full bg-emerald-600/8 blur-[120px]"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none fixed -bottom-32 -right-24 w-[28rem] h-[28rem] rounded-full bg-amber-400/10 blur-[130px]"
        aria-hidden="true"
      />

      {/* Main Executive Split-Panel Login Card */}
      <main className="relative z-10 w-full max-w-[920px] my-auto">
        <div className="rounded-[24px] overflow-hidden bg-white shadow-[0_24px_70px_-18px_rgba(15,23,42,0.18),0_4px_18px_-4px_rgba(11,93,59,0.08)] border border-slate-200/85 grid grid-cols-1 md:grid-cols-12">
          {/* ─── LEFT PANEL: INSTITUTIONAL EMERALD BRAND SHOWCASE ─── */}
          <aside className="md:col-span-5 relative overflow-hidden bg-gradient-to-br from-[#064e3b] via-[#0B5D3B] to-[#043927] text-white px-7 py-8 sm:px-8 sm:py-10 flex flex-col items-center justify-between text-center">
            <div
              className="pointer-events-none absolute -top-20 -left-20 w-56 h-56 rounded-full border border-white/10 bg-white/[0.03]"
              aria-hidden="true"
            />
            <div
              className="pointer-events-none absolute -bottom-24 -right-20 w-64 h-64 rounded-full border border-white/10 bg-white/[0.04]"
              aria-hidden="true"
            />

            <div className="relative z-10 w-full flex flex-col items-center">
              {/* Circular White School Crest with Gold Ring */}
              <div className="w-[92px] h-[92px] sm:w-[100px] sm:h-[100px] rounded-full bg-white p-2 shadow-xl ring-[3px] ring-[#F4B400]/80 flex items-center justify-center overflow-hidden mb-5">
                {schoolLogo && !logoFailed ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={schoolLogo}
                    alt={schoolName}
                    onError={() => setLogoFailed(true)}
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <School className="w-10 h-10 text-[#0B5D3B]" />
                )}
              </div>

              <h1 className="text-xl sm:text-[22px] font-black tracking-tight leading-snug text-white">
                {schoolName}
              </h1>

              <div className="w-11 h-[3px] rounded-full bg-[#F4B400] my-3.5 shadow-xs" />

              <p className="text-xs sm:text-[13px] text-emerald-100/90 font-medium leading-relaxed max-w-[235px]">
                {isEn
                  ? 'Role-based portal for Super Admin, Admin, Accounts & Teachers'
                  : 'সুপার অ্যাডমিন, অ্যাডমিন, একাউন্স ও শিক্ষকদের একক নিরাপদ পোর্টাল'}
              </p>
              <span className="mt-1.5 text-[11px] font-bold text-amber-200/90 tracking-wide">
                EIIN: {isEn ? eiin : toBanglaDigits(eiin)}
              </span>

              <div className="hidden md:block w-full mt-7 pt-2 text-left">
                {portalHighlights.map((item, idx) => {
                  const Icon = item.icon;
                  return (
                    <div
                      key={item.label}
                      className={`flex items-center gap-3.5 py-3 ${
                        idx < portalHighlights.length - 1
                          ? 'border-b border-dashed border-white/15'
                          : ''
                      }`}
                    >
                      <span className="w-8 h-8 rounded-lg bg-white/12 border border-white/15 flex items-center justify-center shrink-0 text-[#F4B400]">
                        <Icon className="w-4 h-4" />
                      </span>
                      <span className="text-[13px] font-semibold text-white/95">
                        {item.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="relative z-10 mt-6 md:mt-8">
              <Link
                href="/"
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full border border-white/30 bg-white/10 hover:bg-white/20 text-xs font-bold text-white transition-all active:scale-[0.98]"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>{isEn ? 'Back to Home' : 'হোমে ফিরুন'}</span>
              </Link>
            </div>
          </aside>

          {/* ─── RIGHT PANEL: UNIFIED 4-ROLE SMART SIGN-IN ─── */}
          <section className="md:col-span-7 bg-white px-6 py-8 sm:px-10 sm:py-10 flex flex-col justify-center">
            <div className="w-full max-w-[420px] mx-auto">
              {/* Heading */}
              <div className="mb-5">
                <h2 className="text-2xl sm:text-[26px] font-black text-slate-900 tracking-tight leading-tight">
                  {adminNeedsSetup
                    ? isEn
                      ? 'Admin Account Setup'
                      : 'অ্যাডমিন অ্যাকাউন্ট সেটআপ'
                    : isEn
                      ? 'Sign in to SchoolPro'
                      : 'আপনার অ্যাকাউন্টে লগইন করুন'}
                </h2>
                <p className="text-xs sm:text-[13px] text-slate-500 mt-1 font-medium">
                  {adminNeedsSetup
                    ? isEn
                      ? 'Set your secure administrator password for first-time access'
                      : 'প্রথমবার নিরাপত্তার জন্য আপনার নিজস্ব অ্যাডমিন পাসওয়ার্ড সেট করুন'
                    : isEn
                      ? 'Enter your username or 11-digit mobile & password — your role dashboard opens automatically.'
                      : 'আপনার ইউজারনেম বা ১১ ডিজিটের মোবাইল ও পাসওয়ার্ড দিন — রোল অনুযায়ী ড্যাশবোর্ড স্বয়ংক্রিয়ভাবে খুলবে।'}
                </p>
              </div>

              {/* 4-Role Supported Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 mb-5">
                {supportedRoles.map((r) => {
                  const Icon = r.icon;
                  return (
                    <div
                      key={r.label}
                      className={`px-2 py-1.5 rounded-lg border text-[11px] font-extrabold flex items-center justify-center gap-1 ${r.color}`}
                    >
                      <Icon className="w-3 h-3 shrink-0" />
                      <span className="truncate">{r.label}</span>
                    </div>
                  );
                })}
              </div>

              {/* Feedback Messages */}
              {errorMessage && (
                <div
                  role="alert"
                  className="mb-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2.5"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                  <span className="font-semibold leading-relaxed">{errorMessage}</span>
                </div>
              )}

              {successMessage && (
                <div
                  role="status"
                  className="mb-4 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-2.5"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                  <span className="font-semibold leading-relaxed">{successMessage}</span>
                </div>
              )}

              {/* Supabase Email Recovery Password Reset Card */}
              {isEmailRecoveryMode && (
                <form
                  onSubmit={handleCompleteEmailRecovery}
                  className="mb-5 p-4 rounded-2xl bg-emerald-50 border-2 border-[#0B5D3B]/30 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-black text-[#064E3B] flex items-center gap-1.5">
                      <KeyRound className="w-4 h-4 text-[#0B5D3B]" />
                      <span>নতুন অ্যাডমিন পাসওয়ার্ড সেট করুন</span>
                    </h3>
                    <button
                      type="button"
                      onClick={() => setIsEmailRecoveryMode(false)}
                      className="text-[11px] font-bold text-slate-500 hover:text-slate-800 cursor-pointer"
                    >
                      বাতিল
                    </button>
                  </div>
                  <p className="text-[11.5px] font-medium text-emerald-900">
                    আপনার ইমেইল রিকভারি লিংক যাচাই হয়েছে। নিচে নতুন শক্তিশালী পাসওয়ার্ড (কমপক্ষে ৬ অক্ষর) সেট করুন:
                  </p>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={recoveryNewPassword}
                    onChange={(e) => setRecoveryNewPassword(e.target.value)}
                    placeholder="নতুন পাসওয়ার্ড লিখুন (কমপক্ষে ৬ অক্ষর)"
                    className={SPLIT_INPUT_CLASS.replace('pl-11', 'pl-3.5')}
                  />
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={recoveryConfirmPassword}
                    onChange={(e) => setRecoveryConfirmPassword(e.target.value)}
                    placeholder="পুনরায় নতুন পাসওয়ার্ড লিখুন"
                    className={SPLIT_INPUT_CLASS.replace('pl-11', 'pl-3.5')}
                  />
                  <button
                    type="submit"
                    disabled={recoverySaving}
                    className="w-full py-2.5 px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#064E3B] text-white font-extrabold text-xs cursor-pointer disabled:opacity-60"
                  >
                    {recoverySaving ? 'সংরক্ষণ হচ্ছে...' : 'নতুন পাসওয়ার্ড সংরক্ষণ করুন'}
                  </button>
                </form>
              )}

              {/* Unified Smart Form */}
              <form onSubmit={handleUnifiedSubmit} className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    {isEn ? 'Username or 11-digit Mobile Number' : 'ইউজারনেম বা ১১-ডিজিট মোবাইল নম্বর'}
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                      <User className="w-4 h-4" />
                    </div>
                    <input
                      type="text"
                      name="staff_or_teacher_login"
                      autoComplete="username"
                      required
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder={
                        isEn
                          ? 'e.g. headmaster, accounts1 or 018XXXXXXXX'
                          : 'যেমন: headmaster, accounts1 বা 018XXXXXXXX'
                      }
                      className={SPLIT_INPUT_CLASS}
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    {isEn ? 'Password / PIN' : 'পাসওয়ার্ড / পিন'}
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                      <Lock className="w-4 h-4" />
                    </div>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      onKeyDown={handleKeyDown}
                      onKeyUp={handleKeyDown}
                      placeholder={isEn ? 'Enter your password or PIN' : 'আপনার পাসওয়ার্ড বা পিন লিখুন'}
                      className={SPLIT_INPUT_PR11_CLASS}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-slate-400 hover:text-slate-700 transition cursor-pointer"
                      tabIndex={-1}
                      aria-label={showPassword ? 'পাসওয়ার্ড লুকান' : 'পাসওয়ার্ড দেখুন'}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>

                  {isCapsLockOn && (
                    <p className="mt-1.5 text-[11px] text-amber-700 font-semibold flex items-center gap-1">
                      <span>⚠️</span> আপনার কিবোর্ডে <strong>Caps Lock</strong> অন রয়েছে!
                    </p>
                  )}
                  {/[০-৯]/.test(password) && (
                    <p className="mt-1.5 text-[11px] text-amber-700 font-semibold flex items-center gap-1">
                      <span>⚠️</span>{' '}
                      {isEn
                        ? 'Bengali digits detected in password — use English digits (0-9) unless your password uses Bengali.'
                        : 'পাসওয়ার্ডে বাংলা সংখ্যা টাইপ হয়েছে — সাধারণত ইংরেজি সংখ্যা (0-9) ব্যবহার করুন।'}
                    </p>
                  )}
                </div>

                {adminNeedsSetup && (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      {isEn
                        ? 'Confirm Password (min 6 characters)'
                        : 'পাসওয়ার্ড নিশ্চিত করুন (কমপক্ষে ৬ অক্ষর)'}
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                        <KeyRound className="w-4 h-4" />
                      </div>
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        value={setupConfirmPassword}
                        onChange={(e) => setSetupConfirmPassword(e.target.value)}
                        placeholder={isEn ? 'Re-enter new password' : 'পুনরায় নতুন পাসওয়ার্ড লিখুন'}
                        className={SPLIT_INPUT_CLASS}
                      />
                    </div>
                  </div>
                )}

                {/* Remember Me & SMS OTP Reset */}
                <div className="flex items-center justify-between pt-0.5 pb-1 gap-2">
                  <label className="flex items-center gap-2 cursor-pointer select-none text-xs font-medium text-slate-600">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 bg-white accent-[#0B5D3B] cursor-pointer"
                    />
                    <span>{isEn ? 'Remember ID' : 'আইডি মনে রাখুন'}</span>
                  </label>

                  {!adminNeedsSetup && (
                    <button
                      type="button"
                      disabled={sendingResetEmail}
                      onClick={() => setShowOtpModal(true)}
                      className="text-xs font-bold text-[#0B5D3B] hover:text-[#064e3b] hover:underline transition cursor-pointer disabled:opacity-50"
                    >
                      {isEn
                        ? 'Set PIN / Forgot password?'
                        : 'নতুন পিন সেট / পাসওয়ার্ড ভুলে গেছেন?'}
                    </button>
                  )}
                </div>

                {/* Primary Submit CTA */}
                <button
                  type="submit"
                  disabled={isLoading}
                  className="w-full py-3.5 px-4 rounded-xl bg-gradient-to-r from-[#0B5D3B] to-[#08492e] hover:from-[#08492e] hover:to-[#064e3b] active:scale-[0.99] text-white font-extrabold text-sm shadow-[0_12px_26px_-8px_rgba(11,93,59,0.45)] transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-65 disabled:cursor-not-allowed"
                >
                  {isLoading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>
                        {syncProgressLabel ||
                          (isEn ? 'Verifying & syncing...' : 'যাচাই ও ক্লাউড সিঙ্ক হচ্ছে...')}
                      </span>
                    </>
                  ) : (
                    <>
                      <span>
                        {adminNeedsSetup
                          ? isEn
                            ? 'Setup & Sign In'
                            : 'পাসওয়ার্ড সেটআপ ও প্রবেশ'
                          : isEn
                            ? 'Sign In'
                            : 'লগইন করুন'}
                      </span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </form>

              {/* Collapsible Super Admin Emergency Firebase Email Recovery */}
              <div className="mt-4 pt-3.5 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowFirebaseRecovery((prev) => !prev)}
                  className="w-full py-2 px-3 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200/80 text-slate-600 text-[11.5px] font-bold flex items-center justify-between transition cursor-pointer"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <Cloud className="w-3.5 h-3.5 text-[#0B5D3B]" />
                    <span>
                      {isEn
                        ? 'Super Admin Firebase Email Recovery (First-time / Emergency)'
                        : 'সুপার অ্যাডমিন Firebase ইমেইল রিকভারি (প্রথমবার / জরুরি)'}
                    </span>
                  </span>
                  {showFirebaseRecovery ? (
                    <ChevronUp className="w-4 h-4 text-slate-400" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-400" />
                  )}
                </button>

                {showFirebaseRecovery && (
                  <form
                    onSubmit={handleFirebaseRecoverySubmit}
                    className="mt-3 p-3.5 rounded-xl bg-emerald-50/50 border border-emerald-200/80 space-y-3"
                  >
                    <p className="text-[11px] text-emerald-950 font-medium leading-relaxed">
                      প্রথমবার সেটআপ বা জরুরি রিকভারির জন্য আপনার Firebase কনসোল অ্যাডমিন ইমেইল দিয়ে প্রবেশ করে{' '}
                      <strong>ইউজার ও রোল ম্যানেজমেন্ট</strong> থেকে নিজের সহজ ইউজারনেম বানিয়ে নিন।
                    </p>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                        <Mail className="w-3.5 h-3.5" />
                      </div>
                      <input
                        type="email"
                        required
                        value={recoveryEmail}
                        onChange={(e) => setRecoveryEmail(e.target.value)}
                        placeholder="admin@bhsedu.org (Firebase Email)"
                        className="w-full pl-9 pr-3 py-2 rounded-lg bg-white border border-slate-200 text-xs font-medium text-slate-900 focus:outline-none focus:border-[#0B5D3B]"
                      />
                    </div>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                        <Lock className="w-3.5 h-3.5" />
                      </div>
                      <input
                        type={showRecoveryPassword ? 'text' : 'password'}
                        required
                        value={recoveryPassword}
                        onChange={(e) => setRecoveryPassword(e.target.value)}
                        placeholder="Firebase অ্যাডমিন পাসওয়ার্ড"
                        className="w-full pl-9 pr-9 py-2 rounded-lg bg-white border border-slate-200 text-xs font-medium text-slate-900 focus:outline-none focus:border-[#0B5D3B]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowRecoveryPassword((prev) => !prev)}
                        className="absolute inset-y-0 right-0 pr-2.5 flex items-center text-slate-400 hover:text-slate-700 cursor-pointer"
                        aria-label="পাসওয়ার্ড দেখুন"
                      >
                        {showRecoveryPassword ? (
                          <EyeOff className="w-3.5 h-3.5" />
                        ) : (
                          <Eye className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        disabled={sendingResetEmail}
                        onClick={handleAdminPasswordResetEmail}
                        className="text-[11px] font-bold text-[#0B5D3B] hover:underline cursor-pointer"
                      >
                        {sendingResetEmail ? 'পাঠানো হচ্ছে...' : 'ইমেইলে রিসেট লিংক পাঠান'}
                      </button>
                      <button
                        type="submit"
                        disabled={isLoading}
                        className="px-3.5 py-2 rounded-lg bg-[#0B5D3B] hover:bg-[#08472d] text-white text-xs font-extrabold transition cursor-pointer disabled:opacity-60"
                      >
                        Firebase দিয়ে প্রবেশ
                      </button>
                    </div>
                  </form>
                )}
              </div>

              {/* Trust Notice & Minimal Utility Links */}
              <div className="mt-4 pt-3.5 border-t border-slate-100 flex flex-col items-center gap-2 text-center">
                <p className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-slate-500">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#0B5D3B]" />
                  <span>
                    {isEn ? 'Your information is kept secure' : 'আপনার তথ্য নিরাপদে সংরক্ষিত আছে'}
                  </span>
                </p>

                <div className="flex flex-wrap items-center justify-center gap-3 text-[11.5px] font-bold text-slate-500">
                  <Link
                    href="/mobile-app/"
                    className="inline-flex items-center gap-1 hover:text-[#0B5D3B] transition"
                  >
                    <Smartphone className="w-3.5 h-3.5 text-[#0B5D3B]" />
                    <span>{isEn ? 'Mobile App' : 'মোবাইল অ্যাপ'}</span>
                  </Link>
                  <span className="text-slate-300">•</span>
                  <button
                    type="button"
                    onClick={() => setShowHelpModal(true)}
                    className="inline-flex items-center gap-1 hover:text-[#0B5D3B] transition cursor-pointer"
                  >
                    <HelpCircle className="w-3.5 h-3.5 text-[#0B5D3B]" />
                    <span>{isEn ? 'Helpline' : 'হেল্পলাইন'}</span>
                  </button>
                </div>
              </div>
            </div>
          </section>
        </div>

        {/* Subtle Copyright Footer */}
        <p className="mt-5 text-center text-[11.5px] text-slate-500 font-medium">
          {isEn
            ? `© 2026 ${schoolName} • Digital School Management System`
            : `© ২০২৬ ${schoolName} • ডিজিটাল স্কুল ম্যানেজমেন্ট সিস্টেম`}
        </p>
      </main>

      {/* Pearl-Emerald Helpline Modal */}
      {showHelpModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowHelpModal(false)}
        >
          <div
            ref={helpModalRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="login-help-modal-title"
            tabIndex={-1}
            className="bg-white rounded-2xl shadow-2xl max-w-sm w-full p-6 border border-slate-200 relative text-slate-900 outline-none"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setShowHelpModal(false)}
              className="absolute top-3 right-3 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
              aria-label="বন্ধ করুন"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-3 mb-4 pr-8">
              <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200 text-[#0B5D3B] flex items-center justify-center">
                <HelpCircle className="w-5 h-5" />
              </div>
              <div>
                <h3 id="login-help-modal-title" className="text-sm font-extrabold text-slate-900">
                  সহায়তা ও যোগাযোগ
                </h3>
                <p className="text-xs text-slate-500">কারিগরি ও লগইন তথ্য</p>
              </div>
            </div>

            <div className="space-y-3 text-xs text-slate-600 mb-5">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center gap-2.5">
                <Phone className="w-4 h-4 text-[#0B5D3B] shrink-0" />
                <div>
                  <div className="text-[10px] text-slate-500 font-semibold">হেল্পলাইন নম্বর</div>
                  <div className="font-bold text-slate-900">{phone}</div>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center gap-2.5">
                <Mail className="w-4 h-4 text-[#0B5D3B] shrink-0" />
                <div>
                  <div className="text-[10px] text-slate-500 font-semibold">ইমেইল ঠিকানা</div>
                  <div className="font-bold text-slate-900">{email}</div>
                </div>
              </div>

              <div className="p-2.5 rounded-xl bg-emerald-50/80 text-emerald-950 text-[11px] leading-relaxed border border-emerald-200/80">
                💡 সুপার অ্যাডমিন, অ্যাডমিন, একাউন্স ও শিক্ষক সকলেই নিজ নিজ ইউজারনেম বা ১১-ডিজিট মোবাইল নম্বর দিয়ে একই ফর্ম থেকে লগইন করতে পারবেন।
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowHelpModal(false)}
              className="w-full py-2.5 px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#08492e] text-white font-bold text-xs transition cursor-pointer"
            >
              বন্ধ করুন
            </button>
          </div>
        </div>
      )}

      {/* Unified SMS OTP Password Reset Modal */}
      <TeacherOtpResetModal
        isOpen={showOtpModal}
        onClose={() => setShowOtpModal(false)}
        initialPhone={identifier}
        roleMode="teacher"
        allowRoleSwitch={true}
        onAdminEmailFallback={handleAdminPasswordResetEmail}
        onSuccess={(loginId, newPass, role) => {
          setIdentifier(loginId);
          setPassword(newPass);
          setSuccessMessage(
            role === 'admin'
              ? 'অ্যাডমিন পাসওয়ার্ড সফলভাবে রিসেট হয়েছে! এখন প্রবেশ করুন।'
              : 'পাসওয়ার্ড সফলভাবে রিসেট হয়েছে! এখন প্রবেশ করুন।',
          );
        }}
      />
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F3F6F5] flex flex-col items-center justify-center text-slate-500 gap-3">
          <Loader2 className="w-8 h-8 text-[#0B5D3B] animate-spin" />
          <span className="text-xs font-medium">লোড হচ্ছে...</span>
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}

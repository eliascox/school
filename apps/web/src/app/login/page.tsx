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
import TeacherOtpResetModal from '@/components/TeacherOtpResetModal';
import { useAccessibleModal } from '@/lib/useAccessibleModal';
import { useFirebaseAuth } from '@/components/auth/FirebaseAuthProvider';
import { shouldAutoResumeLoginPage } from '@/components/auth/firebaseAuthState';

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

  const [activeRole, setActiveRole] = useState<'admin' | 'teacher'>('admin');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [isCapsLockOn, setIsCapsLockOn] = useState(false);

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
    if (roleParam === 'teacher') {
      setActiveRole('teacher');
    } else {
      setActiveRole('admin');
    }

    if (typeof window !== 'undefined') {
      const rememberedCloud = firebaseSyncService.getRememberedCloudAuthMeta();
      const savedUser = localStorage.getItem('sms_remember_identifier');
      if (roleParam !== 'teacher' && rememberedCloud?.email) {
        setIdentifier(rememberedCloud.email);
      } else if (savedUser && (roleParam === 'teacher' || savedUser.includes('@') || teacherAuthService.isAdminInitialized())) {
        setIdentifier(savedUser);
      } else if (allowSelfSetup) {
        setIdentifier('admin');
      }

      // Auto-resume already-signed-in verified Firebase Cloud Admin session (no repeated login!)
      if (roleParam !== 'teacher') {
        teacherAuthService
          .tryRestoreVerifiedCloudAdminSession()
          .then((restored) => {
            if (restored && restored.role === 'admin') {
              router.replace('/dashboard');
            }
          })
          .catch(() => {});
      }
    }

    return () => {
      unsubscribe();
      window.removeEventListener('storage', handleStorage);
    };
  }, [searchParams, router]);

  // React immediately once root FirebaseAuthProvider settles a verified Admin session
  useEffect(() => {
    if (
      !shouldAutoResumeLoginPage({
        roleParam: searchParams.get('role'),
        activeRole,
        isLoading,
        firebaseReady: firebaseAuth.ready,
        firebaseIsAdmin: firebaseAuth.isAdmin,
      })
    ) {
      return;
    }
    teacherAuthService
      .tryRestoreVerifiedCloudAdminSession()
      .then((restored) => {
        if (restored && restored.role === 'admin') {
          router.replace('/dashboard');
        }
      })
      .catch(() => {});
  }, [firebaseAuth.ready, firebaseAuth.isAdmin, activeRole, isLoading, searchParams, router]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    setIsCapsLockOn(e.getModifierState('CapsLock'));
  };

  const handleRoleChange = (role: 'admin' | 'teacher') => {
    setActiveRole(role);
    setErrorMessage('');
    setSuccessMessage('');
    setPassword('');
    setSetupConfirmPassword('');
  };

  const handleAdminPasswordResetEmail = async () => {
    setErrorMessage('');
    setSuccessMessage('');
    const targetEmail = identifier.trim();
    if (!targetEmail || !targetEmail.includes('@')) {
      setErrorMessage(
        isEn
          ? 'Enter your registered Firebase Admin email above first to receive a password reset link.'
          : 'পাসওয়ার্ড রিসেট লিংক পেতে আগে উপরের ঘরে আপনার নিবন্ধিত Firebase অ্যাডমিন ইমেইল লিখুন।'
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

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');
    setSuccessMessage('');
    setSyncProgressLabel('');
    setIsLoading(true);

    const cleanId = identifier.trim();

    if (rememberMe && cleanId) {
      localStorage.setItem('sms_remember_identifier', cleanId);
    } else if (!rememberMe) {
      localStorage.removeItem('sms_remember_identifier');
    }

    setTimeout(async () => {
      try {
        if (activeRole === 'admin') {
          if (adminNeedsSetup && canAllowPublicAdminSelfSetup()) {
            if (password !== setupConfirmPassword) {
              setErrorMessage('দুটি পাসওয়ার্ড মেলেনি! অনুগ্রহ করে একই পাসওয়ার্ড লিখুন।');
              setIsLoading(false);
              return;
            }
            const setupRes = await teacherAuthService.initializeAdminPassword(password, cleanId || 'admin');
            if (!setupRes.success) {
              setErrorMessage(setupRes.message);
              setIsLoading(false);
              return;
            }
            setAdminNeedsSetup(false);
            const loginRes = await teacherAuthService.unifiedLogin(cleanId || 'admin', password);
            if (loginRes.success) {
              setSuccessMessage('অ্যাডমিন পাসওয়ার্ড সেটআপ ও লগইন সফল হয়েছে!');
              setTimeout(() => router.push('/dashboard'), 600);
            } else {
              setSuccessMessage(setupRes.message);
              setIsLoading(false);
            }
            return;
          }

          // Enterprise Cloud-First Verified Admin Login (authenticates Firebase Auth + pulls all cloud data)
          const res = await teacherAuthService.loginAdminWithCloudAuth(cleanId, password, (p) => {
            setSyncProgressLabel(`${p.step} (${p.percent}%)`);
          });
          if (res.success) {
            setSuccessMessage(res.message);
            setSyncProgressLabel('');
            setTimeout(() => {
              if (res.role === 'teacher') {
                router.push('/dashboard/teacher-portal');
              } else {
                router.push('/dashboard');
              }
            }, 600);
          } else {
            setErrorMessage(res.message || 'ভুল অ্যাডমিন ইমেইল অথবা পাসওয়ার্ড!');
            setSyncProgressLabel('');
            setIsLoading(false);
          }
          return;
        }

        const res = await teacherAuthService.unifiedLogin(cleanId, password);
        if (res.success) {
          setSuccessMessage(res.message);
          setTimeout(() => {
            if (res.role === 'teacher') {
              router.push('/dashboard/teacher-portal');
            } else {
              router.push('/dashboard');
            }
          }, 600);
        } else {
          setErrorMessage(res.message || 'ভুল ইউজারনেম অথবা পাসওয়ার্ড!');
          setIsLoading(false);
        }
      } catch {
        setErrorMessage('লগইন প্রক্রিয়ায় ত্রুটি হয়েছে। পুনরায় চেষ্টা করুন।');
        setSyncProgressLabel('');
        setIsLoading(false);
      }
    }, 200);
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
        { icon: BarChart3, label: 'Results & attendance' },
        { icon: CreditCard, label: 'Fees & payments' },
        { icon: Bell, label: 'Notices & updates' },
      ]
    : [
        { icon: BarChart3, label: 'ফলাফল ও ডিজিটাল হাজিরা' },
        { icon: CreditCard, label: 'ফি আদায় ও পেমেন্ট' },
        { icon: Bell, label: 'নোটিশ ও আপডেট' },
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
      <main className="relative z-10 w-full max-w-[900px] my-auto">
        <div className="rounded-[24px] overflow-hidden bg-white shadow-[0_24px_70px_-18px_rgba(15,23,42,0.18),0_4px_18px_-4px_rgba(11,93,59,0.08)] border border-slate-200/85 grid grid-cols-1 md:grid-cols-12">
          {/* ─── LEFT PANEL: INSTITUTIONAL EMERALD BRAND SHOWCASE ─── */}
          <aside className="md:col-span-5 relative overflow-hidden bg-gradient-to-br from-[#064e3b] via-[#0B5D3B] to-[#043927] text-white px-7 py-8 sm:px-8 sm:py-10 flex flex-col items-center justify-between text-center">
            {/* Subtle Architectural Ring Accents (Matches Reference Aesthetic) */}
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

              {/* School Name */}
              <h1 className="text-xl sm:text-[22px] font-black tracking-tight leading-snug text-white">
                {schoolName}
              </h1>

              {/* Signature Gold Hairline Divider */}
              <div className="w-11 h-[3px] rounded-full bg-[#F4B400] my-3.5 shadow-xs" />

              {/* Tagline */}
              <p className="text-xs sm:text-[13px] text-emerald-100/90 font-medium leading-relaxed max-w-[230px]">
                {isEn
                  ? 'Secure portal for administration, teachers and staff'
                  : 'শিক্ষার্থী, শিক্ষক ও কর্মকর্তাদের নিরাপদ পোর্টাল'}
              </p>
              <span className="mt-1.5 text-[11px] font-bold text-amber-200/90 tracking-wide">
                EIIN: {isEn ? eiin : toBanglaDigits(eiin)}
              </span>

              {/* 3 Clean Feature Rows (Hidden on very small mobile to keep form immediately visible) */}
              <div className="hidden md:block w-full mt-7 pt-2 text-left">
                {portalHighlights.map((item, idx) => {
                  const Icon = item.icon;
                  return (
                    <div
                      key={item.label}
                      className={`flex items-center gap-3.5 py-3 ${
                        idx < portalHighlights.length - 1 ? 'border-b border-dashed border-white/15' : ''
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

            {/* Bottom Back to Home Pill Button */}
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

          {/* ─── RIGHT PANEL: CLEAN WHITE SIGN-IN FORM ─── */}
          <section className="md:col-span-7 bg-white px-6 py-8 sm:px-10 sm:py-11 flex flex-col justify-center">
            <div className="w-full max-w-[400px] mx-auto">
              {/* Heading */}
              <div className="mb-6">
                <h2 className="text-2xl sm:text-[26px] font-black text-slate-900 tracking-tight leading-tight">
                  {activeRole === 'admin' && adminNeedsSetup
                    ? isEn
                      ? 'Admin Account Setup'
                      : 'অ্যাডমিন অ্যাকাউন্ট সেটআপ'
                    : isEn
                      ? 'Sign in to your account'
                      : 'আপনার অ্যাকাউন্টে লগইন করুন'}
                </h2>
                <p className="text-xs sm:text-[13px] text-slate-500 mt-1.5 font-medium">
                  {activeRole === 'admin' && adminNeedsSetup
                    ? isEn
                      ? 'Set your secure administrator password for first-time access'
                      : 'প্রথমবার নিরাপত্তার জন্য আপনার নিজস্ব অ্যাডমিন পাসওয়ার্ড সেট করুন'
                    : isEn
                      ? 'Use your username and password to continue'
                      : 'চালিয়ে যেতে আপনার ইউজারনেম বা আইডি এবং পাসওয়ার্ড দিন'}
                </p>
              </div>

              {/* Compact Pearl-Emerald Segmented Role Switcher */}
              <div className="bg-slate-100/90 p-1 rounded-xl flex items-center gap-1 mb-5 border border-slate-200/80">
                <button
                  type="button"
                  onClick={() => handleRoleChange('admin')}
                  className={`flex-1 py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    activeRole === 'admin'
                      ? 'bg-[#0B5D3B] text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>{isEn ? 'Admin' : 'অ্যাডমিন'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleRoleChange('teacher')}
                  className={`flex-1 py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    activeRole === 'teacher'
                      ? 'bg-[#0B5D3B] text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <User className="w-3.5 h-3.5" />
                  <span>{isEn ? 'Teacher' : 'সহকারী শিক্ষক'}</span>
                </button>
              </div>

              {/* Cloud-Verified Admin Security Notice */}
              {activeRole === 'admin' && !adminNeedsSetup && (
                <div className="mb-4 px-3 py-2.5 rounded-xl bg-emerald-50/80 border border-emerald-200/80 text-emerald-900 text-[11px] font-semibold flex items-start gap-2 leading-relaxed">
                  <Cloud className="w-4 h-4 text-[#0B5D3B] shrink-0 mt-0.5" />
                  <span>
                    {isEn
                      ? 'Cloud-verified Admin Login: sign in with your Firebase Admin email to unlock the dashboard and automatically sync all school records on any PC.'
                      : 'ক্লাউড ভেরিফায়েড অ্যাডমিন লগইন: আপনার নিবন্ধিত Firebase অ্যাডমিন Email ও Password দিয়ে লগইন করলেই যেকোনো পিসিতে বিদ্যালয়ের সকল তথ্য স্বয়ংক্রিয়ভাবে সিঙ্ক হবে।'}
                  </span>
                </div>
              )}

              {/* Feedback Messages */}
              {errorMessage && (
                <div className="mb-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2.5">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                  <span className="font-semibold leading-relaxed">{errorMessage}</span>
                </div>
              )}

              {successMessage && (
                <div className="mb-4 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-2.5">
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                  <span className="font-semibold leading-relaxed">{successMessage}</span>
                </div>
              )}

              {/* Form */}
              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    {activeRole === 'admin'
                      ? isEn
                        ? 'Admin Email (Firebase Auth)'
                        : 'অ্যাডমিন ইমেইল (Firebase Auth)'
                      : isEn
                        ? 'Mobile Number or Teacher ID'
                        : 'মোবাইল নম্বর বা শিক্ষক আইডি'}
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                      {activeRole === 'admin' ? (
                        <Mail className="w-4 h-4" />
                      ) : (
                        <Phone className="w-4 h-4" />
                      )}
                    </div>
                    <input
                      type={activeRole === 'admin' ? 'text' : 'text'}
                      name={activeRole === 'admin' ? 'admin_cloud_email' : 'teacher_login_id'}
                      autoComplete="username"
                      required
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder={
                        activeRole === 'admin'
                          ? isEn
                            ? 'Enter Firebase Admin email (e.g. admin@school.com)'
                            : 'নিবন্ধিত Firebase অ্যাডমিন ইমেইল লিখুন'
                          : isEn
                            ? 'Enter mobile number or ID'
                            : 'মোবাইল নম্বর বা আইডি লিখুন'
                      }
                      className={SPLIT_INPUT_CLASS}
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    {isEn ? 'Password' : 'পাসওয়ার্ড'}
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
                      placeholder={isEn ? 'Enter your password' : 'আপনার পাসওয়ার্ড লিখুন'}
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
                </div>

                {activeRole === 'admin' && adminNeedsSetup && (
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

                {/* Remember Me & Forgot Password */}
                <div className="flex items-center justify-between pt-0.5 pb-1">
                  <label className="flex items-center gap-2 cursor-pointer select-none text-xs font-medium text-slate-600">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 bg-white accent-[#0B5D3B] cursor-pointer"
                    />
                    <span>{isEn ? 'Remember Me' : 'লগইন মনে রাখুন'}</span>
                  </label>

                  {!(activeRole === 'admin' && adminNeedsSetup) && (
                    <button
                      type="button"
                      disabled={sendingResetEmail}
                      onClick={() => setShowOtpModal(true)}
                      className="text-xs font-bold text-[#0B5D3B] hover:text-[#064e3b] hover:underline transition cursor-pointer disabled:opacity-50"
                    >
                      {sendingResetEmail
                        ? isEn
                          ? 'Sending reset email...'
                          : 'রিসেট লিংক পাঠানো হচ্ছে...'
                        : isEn
                          ? 'Set PIN / Forgot password?'
                          : 'নতুন পিন সেট / পাসওয়ার্ড ভুলে গেছেন?'}
                    </button>
                  )}
                </div>

                {/* Commanding Full-Width Emerald Login CTA */}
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
                        {activeRole === 'admin'
                          ? adminNeedsSetup
                            ? isEn
                              ? 'Setup & Sign In'
                              : 'পাসওয়ার্ড সেটআপ ও প্রবেশ'
                            : isEn
                              ? 'Login'
                              : 'লগইন করুন'
                          : isEn
                            ? 'Teacher Login'
                            : 'শিক্ষক লগইন'}
                      </span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </form>

              {/* Trust Notice & Minimal Utility Links */}
              <div className="mt-5 pt-4 border-t border-slate-100 flex flex-col items-center gap-2.5 text-center">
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
                <h3 id="login-help-modal-title" className="text-sm font-extrabold text-slate-900">সহায়তা ও যোগাযোগ</h3>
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
                💡 অ্যাডমিন ও শিক্ষক উভয়েই পাসওয়ার্ড ভুলে গেলে <strong>&quot;পাসওয়ার্ড ভুলে গেছেন?&quot;</strong> অপশন থেকে নিজ নিজ নিবন্ধিত মোবাইল নম্বরে SMS OTP দিয়ে পাসওয়ার্ড রিসেট করতে পারবেন।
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
        roleMode={activeRole}
        onAdminEmailFallback={handleAdminPasswordResetEmail}
        onSuccess={(loginId, newPass, role) => {
          setIdentifier(loginId);
          setPassword(newPass);
          if (role) setActiveRole(role);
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

'use client';

import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Award,
  BellRing,
  CalendarCheck2,
  CalendarClock,
  CheckCircle2,
  ClipboardEdit,
  Cloud,
  Crown,
  Eye,
  EyeOff,
  GraduationCap,
  LayoutGrid,
  Loader2,
  Lock,
  Mail,
  Phone,
  PhoneCall,
  School,
  ShieldCheck,
  User,
} from 'lucide-react';
import {
  teacherAuthService,
  UserSession,
} from '@/services/teacherAuthService';
import { firebaseSyncService } from '@/services/firebaseSyncService';
import { studentService, Student } from '@/services/studentService';
import { buildApiUrl } from '@/lib/apiOrigin';
import { toAsciiClean, verifyStudentPortalPasscode } from '@/lib/studentPortalUtils';
import { normalizeStudentUid } from '@/lib/studentUidUtils';
import TeacherOtpResetModal from '@/components/TeacherOtpResetModal';
import PwaInstallBanner from '@/components/mobile-app/PwaInstallBanner';
import { hasBengaliDigits } from '@/components/teacher/teacherUtils';
import { useFirebaseAuth } from '@/components/auth/FirebaseAuthProvider';

type LoginRoleTab = 'teacher' | 'admin' | 'guardian';

interface MobileAppLoginViewProps {
  schoolName: string;
  schoolLogo?: string;
  schoolEiin?: string;
  onStaffLoginSuccess: (session: UserSession) => void;
  onGuardianVerifySuccess: (student: Student) => void;
}

export default function MobileAppLoginView({
  schoolName,
  schoolLogo,
  schoolEiin,
  onStaffLoginSuccess,
  onGuardianVerifySuccess,
}: MobileAppLoginViewProps) {
  const firebaseAuth = useFirebaseAuth();
  const [roleTab, setRoleTab] = useState<LoginRoleTab>('teacher');
  const [logoError, setLogoError] = useState(false);

  // Teacher Login State
  const [teacherIdentifier, setTeacherIdentifier] = useState('');
  const [teacherPassword, setTeacherPassword] = useState('');
  const [showTeacherPassword, setShowTeacherPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);

  // Verified Cloud Admin Login State (zero public self-setup vulnerability!)
  const [adminIdentifier, setAdminIdentifier] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [sendingResetEmail, setSendingResetEmail] = useState(false);

  // Shared Staff Submit / Sync / OTP State
  const [loginBusy, setLoginBusy] = useState(false);
  const [syncProgressText, setSyncProgressText] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loginNotice, setLoginNotice] = useState('');
  const [showOtpModal, setShowOtpModal] = useState(false);

  // Guardian Verify State
  const [selectedGrade, setSelectedGrade] = useState('6th');
  const [verifyRoll, setVerifyRoll] = useState('');
  const [verifyPhone, setVerifyPhone] = useState('');
  const [verifyError, setVerifyError] = useState('');
  const [guardianBusy, setGuardianBusy] = useState(false);

  useEffect(() => {
    try {
      const savedTeacher =
        localStorage.getItem('sms_mobile_remember_teacher_id') ||
        localStorage.getItem('sms_mobile_remember_id') ||
        '';
      if (savedTeacher && savedTeacher.toLowerCase() !== 'admin' && !savedTeacher.includes('@')) {
        setTeacherIdentifier(savedTeacher);
      }

      const rememberedCloud = firebaseSyncService.getRememberedCloudAuthMeta();
      const savedAdmin = localStorage.getItem('sms_mobile_remember_admin_id') || '';
      if (rememberedCloud?.email) {
        setAdminIdentifier(rememberedCloud.email);
      } else if (savedAdmin && savedAdmin.includes('@')) {
        setAdminIdentifier(savedAdmin);
      }
    } catch {
      // Ignore storage restrictions
    }
  }, []);

  useEffect(() => {
    if (firebaseAuth.ready && firebaseAuth.isAdmin && firebaseAuth.identity?.email) {
      setAdminIdentifier((prev) => prev || firebaseAuth.identity?.email || '');
    }
  }, [firebaseAuth.ready, firebaseAuth.isAdmin, firebaseAuth.identity]);

  const switchRoleTab = (next: LoginRoleTab) => {
    setRoleTab(next);
    setLoginError('');
    setLoginNotice('');
    setVerifyError('');
    setSyncProgressText('');
  };

  const handleTeacherSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');
    setLoginNotice('');
    const cleanId = teacherIdentifier.trim();
    const cleanPass = teacherPassword.trim();

    if (!cleanId || !cleanPass) {
      setLoginError('অনুগ্রহ করে মোবাইল নম্বর/শিক্ষক আইডি এবং পাসওয়ার্ড লিখুন।');
      return;
    }

    setLoginBusy(true);
    try {
      const res = await teacherAuthService.loginWithRoleAccount(cleanId, cleanPass);
      if (!res.success) {
        if (res.requiresSetup) {
          setRoleTab('admin');
          setLoginError(
            'নিরাপত্তার স্বার্থে নতুন ডিভাইস থেকে কেউ নিজ থেকে অ্যাডমিন পাসওয়ার্ড সেট করতে পারবেন না। অনুগ্রহ করে অ্যাডমিন ট্যাবে ইমেইল ও পাসওয়ার্ড দিয়ে লগইন করুন।'
          );
          return;
        }
        setLoginError(res.message || 'লগইন ব্যর্থ হয়েছে। তথ্য যাচাই করে আবার চেষ্টা করুন।');
        return;
      }

      try {
        if (rememberMe) {
          localStorage.setItem('sms_mobile_remember_teacher_id', cleanId);
          localStorage.setItem('sms_mobile_remember_id', cleanId);
        } else {
          localStorage.removeItem('sms_mobile_remember_teacher_id');
          localStorage.removeItem('sms_mobile_remember_id');
        }
      } catch {
        // Ignore storage quota issues
      }

      const nextSession = teacherAuthService.getSession();
      if (nextSession) {
        setTeacherPassword('');
        onStaffLoginSuccess(nextSession);
      } else {
        setLoginError('সেশন তৈরি করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।');
      }
    } catch {
      setLoginError('লগইন করার সময় অপ্রত্যাশিত ত্রুটি হয়েছে। আবার চেষ্টা করুন।');
    } finally {
      setLoginBusy(false);
    }
  };

  const handleAdminLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');
    setLoginNotice('');
    setSyncProgressText('');

    const cleanId = adminIdentifier.trim();
    const cleanPass = adminPassword.trim();

    if (!cleanId || !cleanPass) {
      setLoginError('অনুগ্রহ করে আপনার নিবন্ধিত Firebase অ্যাডমিন ইমেইল ও পাসওয়ার্ড লিখুন।');
      return;
    }

    setLoginBusy(true);
    try {
      const res = await teacherAuthService.loginAdminWithCloudAuth(cleanId, cleanPass, (p) => {
        setSyncProgressText(`${p.step} (${p.percent}%)`);
      });

      if (!res.success) {
        setLoginError(res.message || 'অ্যাডমিন লগইন ব্যর্থ হয়েছে। ইমেইল ও পাসওয়ার্ড যাচাই করুন।');
        return;
      }

      try {
        if (rememberMe && cleanId.includes('@')) {
          localStorage.setItem('sms_mobile_remember_admin_id', cleanId);
        } else if (!rememberMe) {
          localStorage.removeItem('sms_mobile_remember_admin_id');
        }
      } catch {
        // Ignore storage quota issues
      }

      const nextSession = teacherAuthService.getSession();
      if (nextSession) {
        setAdminPassword('');
        setSyncProgressText('');
        onStaffLoginSuccess(nextSession);
      } else {
        setLoginError('অ্যাডমিন সেশন তৈরি করা যায়নি। আবার চেষ্টা করুন।');
      }
    } catch {
      setLoginError('লগইন করার সময় অপ্রত্যাশিত ত্রুটি হয়েছে। আবার চেষ্টা করুন।');
    } finally {
      setLoginBusy(false);
      setSyncProgressText('');
    }
  };

  const handleAdminResetEmail = async () => {
    setLoginError('');
    setLoginNotice('');
    const targetEmail = adminIdentifier.trim();
    if (!targetEmail || !targetEmail.includes('@')) {
      setLoginError('পাসওয়ার্ড রিসেট লিংক পেতে আগে উপরের ঘরে আপনার নিবন্ধিত Firebase অ্যাডমিন ইমেইল লিখুন।');
      return;
    }
    setSendingResetEmail(true);
    try {
      const res = await firebaseSyncService.sendCloudAdminPasswordReset(targetEmail);
      if (res.success) {
        setLoginNotice(res.message);
      } else {
        setLoginError(res.message);
      }
    } finally {
      setSendingResetEmail(false);
    }
  };

  const handleGuardianSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setVerifyError('');

    const rawRoll = toAsciiClean(verifyRoll);
    const cleanPass = toAsciiClean(verifyPhone);
    const passDigits = cleanPass.replace(/\D/g, '');
    if (!rawRoll || (passDigits.length < 4 && cleanPass.length < 4)) {
      setVerifyError('অনুগ্রহ করে শিক্ষার্থীর রোল/আইডি এবং অভিভাবকের মোবাইলের শেষ ৪ সংখ্যা দিন।');
      return;
    }

    const looksLikeUid = /^\d{7,9}$/.test(normalizeStudentUid(rawRoll));
    setGuardianBusy(true);
    try {
      // 1. Live cloud verification via /api/public/student-portal (works even with empty phone localStorage!)
      try {
        const res = await fetch(buildApiUrl('/api/public/student-portal/'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(
            looksLikeUid
              ? {
                  studentUid: normalizeStudentUid(rawRoll),
                  passcode: cleanPass,
                }
              : {
                  grade: selectedGrade,
                  roll: rawRoll,
                  passcode: cleanPass,
                },
          ),
        });

        if (res.status !== 503) {
          const data = (await res.json().catch(() => null)) as {
            success?: boolean;
            error?: string;
            student?: Record<string, unknown>;
          } | null;
          if (!res.ok || !data?.success || !data.student?.id) {
            setVerifyError(
              data?.error ||
                'তথ্য মেলেনি! অনুগ্রহ করে সঠিক শ্রেণি, রোল/আইডি ও নিবন্ধিত অভিভাবকের মোবাইলের শেষ ৪ সংখ্যা দিন।'
            );
            return;
          }

          const s = data.student;
          const verifiedStudent: Student = {
            id: String(s.id),
            studentUid: s.studentUid ? String(s.studentUid) : undefined,
            name: String(s.name || ''),
            nameEn: String(s.nameEn || ''),
            roll: String(s.roll || rawRoll),
            grade: String(s.grade || selectedGrade),
            section: String(s.section || 'A'),
            group: String(s.group || 'সাধারণ'),
            session: String(s.session || '২০২৬'),
            fatherName: String(s.fatherName || ''),
            motherName: String(s.motherName || ''),
            mobile: String(s.maskedMobile || ''),
            religion: String(s.religion || ''),
            bloodGroup: String(s.bloodGroup || ''),
            optionalSubject: String(s.optionalSubject || ''),
            isStipend: Boolean(s.isStipend),
            stipendCategory: String(s.stipendCategory || ''),
            attendance: typeof s.attendancePct === 'number' ? s.attendancePct : undefined,
          };

          try {
            sessionStorage.setItem('mobile_app_verified_student_id', verifiedStudent.id);
            sessionStorage.setItem('mobile_app_verified_student_data', JSON.stringify(verifiedStudent));
            sessionStorage.setItem('sms_student_portal_session_v1', JSON.stringify(data));
          } catch {
            // Ignore restriction
          }
          onGuardianVerifySuccess(verifiedStudent);
          return;
        }
      } catch {
        // Offline / network error — cleanly fall through to local offline cache
      }

      // 2. Offline / local cache fallback (supports Bengali digits, leading zeros, multi-section shared rolls)
      const rollNorm = rawRoll.replace(/\D/g, '').replace(/^0+/, '') || '0';
      const students = studentService.getAllStudents();
      const candidates = students.filter((st) => {
        if (looksLikeUid) {
          return normalizeStudentUid(st.studentUid) === normalizeStudentUid(rawRoll);
        }
        const gradeMatch = !selectedGrade || st.grade === selectedGrade;
        const stRoll = toAsciiClean(st.roll).replace(/\D/g, '').replace(/^0+/, '') || '0';
        const stPrevRoll = toAsciiClean(st.prevRoll).replace(/\D/g, '').replace(/^0+/, '');
        return (
          gradeMatch &&
          (stRoll === rollNorm ||
            (stPrevRoll && stPrevRoll === rollNorm) ||
            st.id.toLowerCase() === rawRoll.toLowerCase())
        );
      });

      const matched = candidates.find(
        (st) => verifyStudentPortalPasscode(st as unknown as Record<string, unknown>, cleanPass).verified
      );

      if (!matched) {
        setVerifyError(
          'তথ্য মেলেনি! অনুগ্রহ করে সঠিক শ্রেণি, রোল/আইডি ও নিবন্ধিত অভিভাবকের মোবাইল নম্বর দিন।'
        );
        return;
      }

      try {
        sessionStorage.setItem('mobile_app_verified_student_id', matched.id);
        sessionStorage.setItem('mobile_app_verified_student_data', JSON.stringify(matched));
      } catch {
        // Ignore restriction
      }
      onGuardianVerifySuccess(matched);
    } finally {
      setGuardianBusy(false);
    }
  };

  const inputBaseClass =
    'w-full pl-10 pr-4 py-3 rounded-2xl bg-[#F4F7F6] border border-slate-200/90 text-xs sm:text-[13px] font-bold text-slate-900 placeholder:text-slate-400 outline-none focus:bg-white focus:border-[#0B5D3B] focus:ring-4 focus:ring-emerald-500/10 transition';

  const activeBadgeTitle =
    roleTab === 'admin'
      ? 'অ্যাডমিন / প্রধান শিক্ষক পোর্টাল'
      : roleTab === 'teacher'
      ? 'শিক্ষক পোর্টাল'
      : 'অভিভাবক ও শিক্ষার্থী পোর্টাল';

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#F4F7F6] overflow-y-auto overscroll-y-contain">
      {/* Top Deep-Emerald Figma Brand Header */}
      <div className="relative overflow-hidden bg-gradient-to-br from-[#043927] via-[#0B5D3B] to-[#0D6E52] text-white px-5 pt-5 pb-11 shrink-0">
        {/* Decorative Translucent Figma Rings */}
        <div className="pointer-events-none absolute -top-16 -right-12 w-44 h-44 rounded-full border border-white/10 bg-white/[0.04]" />
        <div className="pointer-events-none absolute -bottom-16 -left-14 w-40 h-40 rounded-full border border-[#F4B400]/20 bg-[#F4B400]/[0.05]" />

        {/* Top Mini Action Row (Standalone App Header — zero landing-page redirect) */}
        <div className="relative z-10 flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/12 backdrop-blur-md border border-white/20 text-white text-[10.5px] font-extrabold">
            <ShieldCheck className="w-3.5 h-3.5 text-[#F4B400]" />
            <span>অফিশিয়াল স্কুল অ্যাপ</span>
          </span>

          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-black/20 border border-white/15 text-emerald-100 text-[10.5px] font-extrabold">
            <span className="w-1.5 h-1.5 rounded-full bg-[#F4B400] animate-pulse" />
            <span>BHS APP</span>
          </span>
        </div>

        {/* Circular Crest + Institution Identity */}
        <div className="relative z-10 mt-5 flex flex-col items-center text-center">
          <div className="relative">
            <div className="w-[74px] h-[74px] rounded-full bg-white p-1.5 shadow-xl ring-[3px] ring-[#F4B400]/90 flex items-center justify-center overflow-hidden">
              {schoolLogo && !logoError ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={schoolLogo}
                  alt={schoolName}
                  className="w-full h-full object-contain rounded-full"
                  onError={() => setLogoError(true)}
                />
              ) : (
                <School className="w-8 h-8 text-[#0B5D3B]" />
              )}
            </div>
            <span
              className="w-6 h-6 rounded-full bg-[#F4B400] text-slate-950 border-2 border-[#0B5D3B] flex items-center justify-center absolute -bottom-0.5 -right-0.5 shadow-md"
              title={activeBadgeTitle}
            >
              {roleTab === 'admin' ? (
                <Crown className="w-3.5 h-3.5" />
              ) : roleTab === 'teacher' ? (
                <ShieldCheck className="w-3.5 h-3.5" />
              ) : (
                <GraduationCap className="w-3.5 h-3.5" />
              )}
            </span>
          </div>

          <h1 className="mt-3.5 text-lg font-black tracking-tight text-white leading-snug">
            {schoolName}
          </h1>
          <div className="w-10 h-0.5 rounded-full bg-[#F4B400] my-1.5" />
          <p className="text-[11px] font-semibold text-emerald-100/90 flex items-center gap-1.5 flex-wrap justify-center">
            <span>অফিশিয়াল শিক্ষক, অ্যাডমিন ও বিদ্যালয় অ্যাপ</span>
            {schoolEiin && (
              <>
                <span className="opacity-50">•</span>
                <span className="text-[#F4B400] font-extrabold">EIIN: {schoolEiin}</span>
              </>
            )}
          </p>
        </div>
      </div>

      {/* Elevated Crisp White Figma Auth Sheet */}
      <div className="relative z-20 -mt-5 flex-1 rounded-t-[28px] bg-white px-5 pt-5 pb-[max(1.75rem,env(safe-area-inset-bottom))] shadow-[0_-12px_32px_-12px_rgba(4,57,39,0.2)] flex flex-col justify-between gap-5">
        <div className="space-y-4">
          {/* 3-Role Segmented Switcher */}
          <div
            role="tablist"
            aria-label="লগইন ভূমিকা নির্বাচন"
            className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-[#EEF4F1] border border-emerald-900/10"
          >
            <button
              type="button"
              role="tab"
              aria-selected={roleTab === 'teacher'}
              onClick={() => switchRoleTab('teacher')}
              className={`py-2.5 px-1.5 rounded-xl text-[11.5px] font-black flex items-center justify-center gap-1 transition cursor-pointer ${
                roleTab === 'teacher'
                  ? 'bg-[#0B5D3B] text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              <span>শিক্ষক</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={roleTab === 'admin'}
              onClick={() => switchRoleTab('admin')}
              className={`py-2.5 px-1.5 rounded-xl text-[11.5px] font-black flex items-center justify-center gap-1 transition cursor-pointer ${
                roleTab === 'admin'
                  ? 'bg-gradient-to-r from-[#043927] to-[#0B5D3B] text-[#F4B400] shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Crown className="w-3.5 h-3.5 shrink-0" />
              <span>অ্যাডমিন</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={roleTab === 'guardian'}
              onClick={() => switchRoleTab('guardian')}
              className={`py-2.5 px-1.5 rounded-xl text-[11.5px] font-black flex items-center justify-center gap-1 transition cursor-pointer ${
                roleTab === 'guardian'
                  ? 'bg-slate-900 text-[#F4B400] shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <GraduationCap className="w-3.5 h-3.5 shrink-0" />
              <span>অভিভাবক</span>
            </button>
          </div>

          {/* ROLE 1: TEACHER LOGIN */}
          {roleTab === 'teacher' && (
            <form onSubmit={handleTeacherSubmit} className="space-y-3.5">
              <div>
                <h2 className="text-base font-black text-slate-900 tracking-tight">
                  শিক্ষক অ্যাকাউন্টে প্রবেশ করুন
                </h2>
                <p className="text-[11px] font-medium text-slate-500 mt-0.5">
                  বরাদ্দকৃত বিষয়ের নম্বর এন্ট্রি, শ্রেণি হাজিরা, অনুপস্থিত কল ও ছুটির আবেদন
                </p>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-extrabold text-slate-700 block">
                  মোবাইল নম্বর বা শিক্ষক আইডি
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-[#0B5D3B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    name="mobile_teacher_id"
                    required
                    value={teacherIdentifier}
                    onChange={(e) => setTeacherIdentifier(e.target.value)}
                    placeholder="যেমন: 017XXXXXXXX বা TCH-XXXX"
                    autoComplete="username"
                    aria-label="মোবাইল নম্বর বা শিক্ষক আইডি"
                    className={inputBaseClass}
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-extrabold text-slate-700 block">পাসওয়ার্ড</label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#0B5D3B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type={showTeacherPassword ? 'text' : 'password'}
                    name="mobile_teacher_password"
                    required
                    value={teacherPassword}
                    onChange={(e) => setTeacherPassword(e.target.value)}
                    placeholder="আপনার পাসওয়ার্ড লিখুন"
                    autoComplete="current-password"
                    aria-label="শিক্ষক পাসওয়ার্ড"
                    className={`${inputBaseClass} pr-11`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowTeacherPassword((v) => !v)}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-[#0B5D3B] cursor-pointer"
                    aria-label={showTeacherPassword ? 'পাসওয়ার্ড লুকান' : 'পাসওয়ার্ড দেখুন'}
                  >
                    {showTeacherPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {hasBengaliDigits(teacherPassword) && (
                  <p className="text-[10.5px] font-bold text-amber-700">
                    ⚠️ বাংলা সংখ্যা টাইপ হয়েছে — সাধারণত ইংরেজি সংখ্যা (0-9) ব্যবহার করুন।
                  </p>
                )}
              </div>

              <div className="flex items-center justify-between text-xs pt-0.5">
                <label className="inline-flex items-center gap-2 font-semibold text-slate-600 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 accent-[#0B5D3B]"
                  />
                  <span>লগইন মনে রাখুন</span>
                </label>
                <button
                  type="button"
                  onClick={() => setShowOtpModal(true)}
                  className="font-extrabold text-[#0B5D3B] hover:text-[#064E3B] transition cursor-pointer"
                >
                  নতুন পিন সেট / পাসওয়ার্ড ভুলে গেছেন?
                </button>
              </div>

              {loginError && (
                <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold space-y-2">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                    <span>{loginError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowOtpModal(true)}
                    className="w-full py-2 px-3 rounded-xl bg-white border border-rose-200 hover:bg-rose-100/70 text-[#0B5D3B] font-extrabold text-[11px] flex items-center justify-center gap-1.5 transition cursor-pointer"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    <span>SMS OTP দিয়ে নতুন পিন সেট / পাসওয়ার্ড রিকভার করুন</span>
                  </button>
                </div>
              )}

              <button
                type="submit"
                disabled={loginBusy}
                className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-[#064E3B] via-[#0B5D3B] to-[#0D6E52] hover:from-[#043927] hover:to-[#0B5D3B] text-white font-black text-xs sm:text-sm shadow-lg shadow-emerald-950/20 flex items-center justify-center gap-2 transition active:scale-[0.99] disabled:opacity-60 cursor-pointer"
              >
                {loginBusy ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>যাচাই করা হচ্ছে...</span>
                  </>
                ) : (
                  <>
                    <span>শিক্ষক ড্যাশবোর্ডে প্রবেশ করুন</span>
                    <ArrowRight className="w-4 h-4 text-[#F4B400]" />
                  </>
                )}
              </button>
            </form>
          )}

          {/* ROLE 2: CLOUD-VERIFIED ADMIN LOGIN (NO ANONYMOUS SELF-SETUP ALLOWED!) */}
          {roleTab === 'admin' && (
            <form onSubmit={handleAdminLoginSubmit} className="space-y-3.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-base font-black text-slate-900 tracking-tight">
                    অ্যাডমিন / প্রধান শিক্ষক লগইন
                  </h2>
                  <p className="text-[11px] font-medium text-slate-500 mt-0.5">
                    ক্লাউড ভেরিফায়েড অ্যাডমিন অ্যাকাউন্ট — লগইনেই ফায়ারবেস তথ্য অটো-সিঙ্ক হবে
                  </p>
                </div>
                <span className="inline-flex items-center gap-1 px-2 py-1 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-black shrink-0">
                  <Crown className="w-3 h-3 text-[#D97706]" />
                  <span>ADMIN</span>
                </span>
              </div>

              <div className="p-2.5 rounded-2xl bg-emerald-50/85 border border-emerald-200/80 text-[#064E3B] text-[10.5px] font-bold flex items-start gap-2 leading-relaxed">
                <Cloud className="w-4 h-4 text-[#0B5D3B] shrink-0 mt-0.5" />
                <span>
                  নিরাপত্তার স্বার্থে কেবল Firebase Console-এ নিবন্ধিত অ্যাডমিন Email ও Password দিয়ে প্রবেশ করা যাবে। কেউ নিজ থেকে পাসওয়ার্ড সেট করতে পারবেন না।
                </span>
              </div>

              {loginNotice && (
                <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-200 text-[#0B5D3B] text-xs font-bold flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{loginNotice}</span>
                </div>
              )}

              <div className="space-y-1">
                <label className="text-[11px] font-extrabold text-slate-700 block">
                  অ্যাডমিন ইমেইল (Firebase Auth)
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-[#0B5D3B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="email"
                    name="mobile_admin_cloud_email"
                    required
                    value={adminIdentifier}
                    onChange={(e) => setAdminIdentifier(e.target.value)}
                    placeholder="নিবন্ধিত Firebase অ্যাডমিন ইমেইল লিখুন"
                    autoComplete="email"
                    aria-label="অ্যাডমিন ইমেইল"
                    className={inputBaseClass}
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-extrabold text-slate-700 block">
                  অ্যাডমিন পাসওয়ার্ড
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#0B5D3B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type={showAdminPassword ? 'text' : 'password'}
                    name="mobile_admin_cloud_password"
                    required
                    value={adminPassword}
                    onChange={(e) => setAdminPassword(e.target.value)}
                    placeholder="Firebase অ্যাডমিন পাসওয়ার্ড লিখুন"
                    autoComplete="current-password"
                    aria-label="অ্যাডমিন পাসওয়ার্ড"
                    className={`${inputBaseClass} pr-11`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowAdminPassword((v) => !v)}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-[#0B5D3B] cursor-pointer"
                    aria-label={showAdminPassword ? 'পাসওয়ার্ড লুকান' : 'পাসওয়ার্ড দেখুন'}
                  >
                    {showAdminPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between text-xs pt-0.5">
                <label className="inline-flex items-center gap-2 font-semibold text-slate-600 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 accent-[#0B5D3B]"
                  />
                  <span>ইমেইল মনে রাখুন</span>
                </label>
                <button
                  type="button"
                  disabled={sendingResetEmail}
                  onClick={() => setShowOtpModal(true)}
                  className="font-extrabold text-[#0B5D3B] hover:text-[#064E3B] transition cursor-pointer disabled:opacity-50"
                >
                  {sendingResetEmail ? 'লিংক পাঠানো হচ্ছে...' : 'পাসওয়ার্ড ভুলে গেছেন? (SMS OTP)'}
                </button>
              </div>

              {loginError && (
                <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold space-y-2">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                    <span>{loginError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowOtpModal(true)}
                    className="w-full py-2 px-3 rounded-xl bg-white border border-rose-200 hover:bg-rose-100/70 text-[#0B5D3B] font-extrabold text-[11px] flex items-center justify-center gap-1.5 transition cursor-pointer"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    <span>SMS OTP দিয়ে নতুন পিন সেট / পাসওয়ার্ড রিকভার করুন</span>
                  </button>
                </div>
              )}

              <button
                type="submit"
                disabled={loginBusy}
                className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-[#043927] via-[#0B5D3B] to-[#064E3B] hover:from-[#032c1e] hover:to-[#043927] text-white font-black text-xs sm:text-sm shadow-lg shadow-emerald-950/25 flex items-center justify-center gap-2 transition active:scale-[0.99] disabled:opacity-60 cursor-pointer"
              >
                {loginBusy ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span className="truncate">{syncProgressText || 'যাচাই ও ক্লাউড সিঙ্ক হচ্ছে...'}</span>
                  </>
                ) : (
                  <>
                    <Crown className="w-4 h-4 text-[#F4B400]" />
                    <span>অ্যাডমিন প্যানেলে প্রবেশ করুন</span>
                    <ArrowRight className="w-4 h-4 text-[#F4B400]" />
                  </>
                )}
              </button>
            </form>
          )}

          {/* ROLE 3: GUARDIAN VERIFICATION */}
          {roleTab === 'guardian' && (
            <form onSubmit={handleGuardianSubmit} className="space-y-3.5">
              <div>
                <h2 className="text-base font-black text-slate-900 tracking-tight">
                  শিক্ষার্থী ও অভিভাবক যাচাইকরণ
                </h2>
                <p className="text-[11px] font-medium text-slate-500 mt-0.5">
                  নিজ সন্তানের হাজিরা, ফলাফল, পাঠ ও ফি খতিয়ান দেখুন
                </p>
              </div>

              <div className="grid grid-cols-12 gap-2">
                <div className="col-span-5">
                  <label className="text-[11px] font-extrabold text-slate-700 block mb-1">শ্রেণি</label>
                  <select
                    value={selectedGrade}
                    onChange={(e) => setSelectedGrade(e.target.value)}
                    aria-label="শ্রেণি নির্বাচন"
                    className="w-full px-3 py-3 rounded-2xl bg-[#F4F7F6] border border-slate-200/90 text-xs font-bold text-slate-900 outline-none focus:bg-white focus:border-[#0B5D3B]"
                  >
                    <option value="6th">৬ষ্ঠ শ্রেণি</option>
                    <option value="7th">৭ম শ্রেণি</option>
                    <option value="8th">৮ম শ্রেণি</option>
                    <option value="9th">৯ম শ্রেণি</option>
                    <option value="10th">১০ম শ্রেণি</option>
                  </select>
                </div>
                <div className="col-span-7">
                  <label className="text-[11px] font-extrabold text-slate-700 block mb-1">রোল বা আইডি</label>
                  <input
                    type="text"
                    required
                    value={verifyRoll}
                    onChange={(e) => setVerifyRoll(e.target.value)}
                    placeholder="যেমন: 01"
                    aria-label="রোল বা শিক্ষার্থী আইডি"
                    className="w-full px-3.5 py-3 rounded-2xl bg-[#F4F7F6] border border-slate-200/90 text-xs font-bold text-slate-900 placeholder:text-slate-400 outline-none focus:bg-white focus:border-[#0B5D3B]"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-extrabold text-slate-700 block">
                  অভিভাবকের মোবাইল নম্বর
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-[#0B5D3B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="tel"
                    required
                    value={verifyPhone}
                    onChange={(e) => setVerifyPhone(e.target.value)}
                    placeholder="সম্পূর্ণ নম্বর অথবা শেষ ৪ সংখ্যা"
                    aria-label="অভিভাবকের মোবাইল নম্বর"
                    className={inputBaseClass}
                  />
                </div>
              </div>

              {verifyError && (
                <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                  <span>{verifyError}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={guardianBusy}
                className="w-full py-3.5 px-4 rounded-2xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white font-black text-xs sm:text-sm shadow-lg flex items-center justify-center gap-2 transition active:scale-[0.99] cursor-pointer"
              >
                {guardianBusy ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin text-[#F4B400]" />
                    <span>যাচাই করা হচ্ছে...</span>
                  </>
                ) : (
                  <>
                    <span>যাচাই করে প্রবেশ করুন</span>
                    <ArrowRight className="w-4 h-4 text-[#F4B400]" />
                  </>
                )}
              </button>
            </form>
          )}
        </div>

        {/* Role-Contextual Figma Executive Feature Strip */}
        <div className="space-y-2.5 pt-2 border-t border-slate-100">
          {roleTab === 'admin' ? (
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="p-2.5 rounded-2xl bg-[#F4F7F6] border border-emerald-900/8 space-y-1">
                <div className="w-7 h-7 mx-auto rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center">
                  <CalendarClock className="w-3.5 h-3.5" />
                </div>
                <span className="text-[10px] font-extrabold text-slate-700 block leading-tight">
                  ছুটি অনুমোদন
                </span>
              </div>
              <div className="p-2.5 rounded-2xl bg-[#F4F7F6] border border-emerald-900/8 space-y-1">
                <div className="w-7 h-7 mx-auto rounded-xl bg-emerald-100 text-[#0B5D3B] flex items-center justify-center">
                  <BellRing className="w-3.5 h-3.5" />
                </div>
                <span className="text-[10px] font-extrabold text-slate-700 block leading-tight">
                  নোটিশ ও হাজিরা
                </span>
              </div>
              <div className="p-2.5 rounded-2xl bg-[#F4F7F6] border border-emerald-900/8 space-y-1">
                <div className="w-7 h-7 mx-auto rounded-xl bg-slate-200 text-slate-800 flex items-center justify-center">
                  <LayoutGrid className="w-3.5 h-3.5" />
                </div>
                <span className="text-[10px] font-extrabold text-slate-700 block leading-tight">
                  পূর্ণ ERP মেনু
                </span>
              </div>
            </div>
          ) : roleTab === 'guardian' ? (
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="p-2.5 rounded-2xl bg-[#F4F7F6] border border-emerald-900/8 space-y-1">
                <div className="w-7 h-7 mx-auto rounded-xl bg-emerald-100 text-[#0B5D3B] flex items-center justify-center">
                  <CalendarCheck2 className="w-3.5 h-3.5" />
                </div>
                <span className="text-[10px] font-extrabold text-slate-700 block leading-tight">
                  দৈনিক হাজিরা
                </span>
              </div>
              <div className="p-2.5 rounded-2xl bg-[#F4F7F6] border border-emerald-900/8 space-y-1">
                <div className="w-7 h-7 mx-auto rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center">
                  <Award className="w-3.5 h-3.5" />
                </div>
                <span className="text-[10px] font-extrabold text-slate-700 block leading-tight">
                  ফলাফল ও মার্কশিট
                </span>
              </div>
              <div className="p-2.5 rounded-2xl bg-[#F4F7F6] border border-emerald-900/8 space-y-1">
                <div className="w-7 h-7 mx-auto rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center">
                  <BellRing className="w-3.5 h-3.5" />
                </div>
                <span className="text-[10px] font-extrabold text-slate-700 block leading-tight">
                  নোটিশ ও বেতন
                </span>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="p-2.5 rounded-2xl bg-[#F4F7F6] border border-emerald-900/8 space-y-1">
                <div className="w-7 h-7 mx-auto rounded-xl bg-emerald-100 text-[#0B5D3B] flex items-center justify-center">
                  <ClipboardEdit className="w-3.5 h-3.5" />
                </div>
                <span className="text-[10px] font-extrabold text-slate-700 block leading-tight">
                  বরাদ্দ নম্বর এন্ট্রি
                </span>
              </div>
              <div className="p-2.5 rounded-2xl bg-[#F4F7F6] border border-emerald-900/8 space-y-1">
                <div className="w-7 h-7 mx-auto rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center">
                  <PhoneCall className="w-3.5 h-3.5" />
                </div>
                <span className="text-[10px] font-extrabold text-slate-700 block leading-tight">
                  হাজিরা ও কল
                </span>
              </div>
              <div className="p-2.5 rounded-2xl bg-[#F4F7F6] border border-emerald-900/8 space-y-1">
                <div className="w-7 h-7 mx-auto rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center">
                  <CalendarClock className="w-3.5 h-3.5" />
                </div>
                <span className="text-[10px] font-extrabold text-slate-700 block leading-tight">
                  ছুটির আবেদন
                </span>
              </div>
            </div>
          )}

          <p className="text-center text-[10.5px] font-semibold text-slate-500 flex items-center justify-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-[#0B5D3B]" />
            <span>কঠোর ক্লাউড-ভেরিফায়েড ও রোল-ভিত্তিক (RBAC) বিদ্যালয় পোর্টাল</span>
          </p>

          <PwaInstallBanner compact />
        </div>
      </div>

      {/* SMS OTP Password Reset Modal (for Teachers & Admin) */}
      {showOtpModal && (
        <TeacherOtpResetModal
          isOpen={showOtpModal}
          onClose={() => setShowOtpModal(false)}
          initialPhone={roleTab === 'admin' ? '' : teacherIdentifier}
          roleMode={roleTab === 'admin' ? 'admin' : 'teacher'}
          allowRoleSwitch={false}
          onAdminEmailFallback={handleAdminResetEmail}
          onSuccess={(loginId, newPass, role) => {
            if (role === 'admin') {
              setRoleTab('admin');
              setAdminPassword(newPass);
              setLoginNotice('SMS OTP-র মাধ্যমে অ্যাডমিন পাসওয়ার্ড সফলভাবে রিসেট হয়েছে! এখন লগইন করুন।');
            } else {
              setRoleTab('teacher');
              setTeacherIdentifier(loginId);
              setTeacherPassword(newPass);
              setLoginNotice('নতুন পিন/পাসওয়ার্ড সফলভাবে সেট হয়েছে! এখন লগইন করুন।');
            }
            setShowOtpModal(false);
          }}
        />
      )}
    </div>
  );
}

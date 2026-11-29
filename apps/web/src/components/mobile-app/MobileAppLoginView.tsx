'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CalendarClock,
  ClipboardEdit,
  Eye,
  EyeOff,
  GraduationCap,
  Loader2,
  Lock,
  Phone,
  PhoneCall,
  School,
  ShieldCheck,
  User,
} from 'lucide-react';
import { teacherAuthService, UserSession } from '@/services/teacherAuthService';
import { studentService, Student } from '@/services/studentService';
import TeacherOtpResetModal from '@/components/TeacherOtpResetModal';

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
  const [roleTab, setRoleTab] = useState<'teacher' | 'guardian'>('teacher');
  const [logoError, setLogoError] = useState(false);

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState('');
  const [showOtpModal, setShowOtpModal] = useState(false);

  const [selectedGrade, setSelectedGrade] = useState('10th');
  const [verifyRoll, setVerifyRoll] = useState('');
  const [verifyPhone, setVerifyPhone] = useState('');
  const [verifyError, setVerifyError] = useState('');

  useEffect(() => {
    try {
      const saved =
        localStorage.getItem('sms_mobile_remember_id') ||
        localStorage.getItem('sms_remember_identifier') ||
        '';
      if (saved) setIdentifier(saved);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const handleStaffSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');
    const cleanId = identifier.trim();
    const cleanPass = password.trim();

    if (!cleanId || !cleanPass) {
      setLoginError('অনুগ্রহ করে মোবাইল নম্বর/আইডি এবং পাসওয়ার্ড লিখুন।');
      return;
    }

    setLoginBusy(true);
    try {
      const res = await teacherAuthService.unifiedLogin(cleanId, cleanPass);
      if (!res.success) {
        setLoginError(res.message || 'লগইন ব্যর্থ হয়েছে। তথ্য যাচাই করে আবার চেষ্টা করুন।');
        return;
      }

      try {
        if (rememberMe) {
          localStorage.setItem('sms_mobile_remember_id', cleanId);
        } else {
          localStorage.removeItem('sms_mobile_remember_id');
        }
      } catch {
        // Ignore storage quota issues
      }

      const nextSession = teacherAuthService.getSession();
      if (nextSession) {
        setPassword('');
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

  const handleGuardianSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setVerifyError('');

    const cleanRoll = verifyRoll.trim().toLowerCase();
    const phoneDigits = verifyPhone.replace(/\D/g, '');
    if (!cleanRoll || phoneDigits.length < 4) {
      setVerifyError('অনুগ্রহ করে শিক্ষার্থীর রোল/আইডি এবং অভিভাবকের মোবাইলের শেষ ৪ সংখ্যা দিন।');
      return;
    }

    const students = studentService.getAllStudents();
    const matched = students.find((st) => {
      const gradeMatch = !selectedGrade || st.grade === selectedGrade;
      const rollMatch =
        String(st.roll || '').trim().toLowerCase() === cleanRoll ||
        st.id.toLowerCase() === cleanRoll;
      const legacy = st as { phone?: string; guardianPhone?: string };
      const studentPhone = String(
        st.mobile || legacy.phone || legacy.guardianPhone || '',
      ).replace(/\D/g, '');
      const phoneMatch =
        studentPhone.length >= 4 &&
        (studentPhone === phoneDigits || studentPhone.endsWith(phoneDigits.slice(-4)));
      return gradeMatch && rollMatch && phoneMatch;
    });

    if (!matched) {
      setVerifyError(
        'তথ্য মেলেনি! অনুগ্রহ করে সঠিক শ্রেণি, রোল/আইডি ও নিবন্ধিত অভিভাবকের মোবাইল নম্বর দিন।',
      );
      return;
    }

    try {
      sessionStorage.setItem('mobile_app_verified_student_id', matched.id);
    } catch {
      // Ignore restriction
    }
    onGuardianVerifySuccess(matched);
  };

  const inputBaseClass =
    'w-full pl-10 pr-4 py-3 rounded-2xl bg-[#F4F7F6] border border-slate-200/90 text-xs sm:text-[13px] font-bold text-slate-900 placeholder:text-slate-400 outline-none focus:bg-white focus:border-[#0B5D3B] focus:ring-4 focus:ring-emerald-500/10 transition';

  return (
    <div className="flex-1 flex flex-col bg-[#F4F7F6] overflow-y-auto">
      {/* Top Deep-Emerald Figma Brand Header */}
      <div className="relative overflow-hidden bg-gradient-to-br from-[#043927] via-[#0B5D3B] to-[#0D6E52] text-white px-5 pt-5 pb-11 shrink-0">
        {/* Decorative Translucent Figma Rings */}
        <div className="pointer-events-none absolute -top-16 -right-12 w-44 h-44 rounded-full border border-white/10 bg-white/[0.04]" />
        <div className="pointer-events-none absolute -bottom-16 -left-14 w-40 h-40 rounded-full border border-[#F4B400]/20 bg-[#F4B400]/[0.05]" />

        {/* Top Mini Action Row */}
        <div className="relative z-10 flex items-center justify-between">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/12 hover:bg-white/20 backdrop-blur-md border border-white/20 text-white text-[11px] font-bold transition"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-[#F4B400]" />
            <span>হোমপেজ</span>
          </Link>

          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-black/20 border border-white/15 text-emerald-100 text-[10.5px] font-extrabold">
            <span className="w-1.5 h-1.5 rounded-full bg-[#F4B400] animate-pulse" />
            <span>শিক্ষক অ্যাপ</span>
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
              title={roleTab === 'teacher' ? 'শিক্ষক পোর্টাল' : 'অভিভাবক পোর্টাল'}
            >
              {roleTab === 'teacher' ? (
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
          <p className="text-[11px] font-semibold text-emerald-100/90 flex items-center gap-1.5">
            <span>অফিশিয়াল শিক্ষক ও বিদ্যালয় মোবাইল অ্যাপ</span>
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
      <div className="relative z-20 -mt-5 flex-1 rounded-t-[28px] bg-white px-5 pt-5 pb-7 shadow-[0_-12px_32px_-12px_rgba(4,57,39,0.2)] flex flex-col justify-between gap-5">
        <div className="space-y-4">
          {/* Segmented Executive Role Switcher */}
          <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-[#EEF4F1] border border-emerald-900/10">
            <button
              type="button"
              onClick={() => {
                setRoleTab('teacher');
                setVerifyError('');
              }}
              className={`py-2.5 px-2.5 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition cursor-pointer ${
                roleTab === 'teacher'
                  ? 'bg-[#0B5D3B] text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              <span>শিক্ষক লগইন</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setRoleTab('guardian');
                setLoginError('');
              }}
              className={`py-2.5 px-2.5 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition cursor-pointer ${
                roleTab === 'guardian'
                  ? 'bg-slate-900 text-[#F4B400] shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <GraduationCap className="w-3.5 h-3.5 shrink-0" />
              <span>অভিভাবক যাচাই</span>
            </button>
          </div>

          {roleTab === 'teacher' ? (
            <form onSubmit={handleStaffSubmit} className="space-y-3.5">
              <div>
                <h2 className="text-base font-black text-slate-900 tracking-tight">
                  শিক্ষক অ্যাকাউন্টে প্রবেশ করুন
                </h2>
                <p className="text-[11px] font-medium text-slate-500 mt-0.5">
                  বরাদ্দকৃত বিষয়ের নম্বর এন্ট্রি, শ্রেণি হাজিরা ও ছুটির আবেদন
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
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="যেমন: 017XXXXXXXX বা TCH-XXXX"
                    autoComplete="username"
                    aria-label="মোবাইল নম্বর অথবা আইডি"
                    className={inputBaseClass}
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-extrabold text-slate-700 block">পাসওয়ার্ড</label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#0B5D3B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="আপনার পাসওয়ার্ড লিখুন"
                    autoComplete="current-password"
                    aria-label="পাসওয়ার্ড"
                    className={`${inputBaseClass} pr-11`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-[#0B5D3B] cursor-pointer"
                    aria-label={showPassword ? 'পাসওয়ার্ড লুকান' : 'পাসওয়ার্ড দেখুন'}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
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
                  <span>লগইন মনে রাখুন</span>
                </label>
                <button
                  type="button"
                  onClick={() => setShowOtpModal(true)}
                  className="font-extrabold text-[#0B5D3B] hover:text-[#064E3B] transition cursor-pointer"
                >
                  পাসওয়ার্ড ভুলে গেছেন?
                </button>
              </div>

              {loginError && (
                <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                  <span>{loginError}</span>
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
                    <span>ড্যাশবোর্ডে প্রবেশ করুন</span>
                    <ArrowRight className="w-4 h-4 text-[#F4B400]" />
                  </>
                )}
              </button>
            </form>
          ) : (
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
                className="w-full py-3.5 px-4 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white font-black text-xs sm:text-sm shadow-lg flex items-center justify-center gap-2 transition active:scale-[0.99] cursor-pointer"
              >
                <span>যাচাই করে প্রবেশ করুন</span>
                <ArrowRight className="w-4 h-4 text-[#F4B400]" />
              </button>
            </form>
          )}
        </div>

        {/* Figma Executive Feature Strip */}
        <div className="space-y-2.5 pt-2 border-t border-slate-100">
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

          <p className="text-center text-[10.5px] font-semibold text-slate-500 flex items-center justify-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-[#0B5D3B]" />
            <span>কঠোর রোল-ভিত্তিক (RBAC) সুরক্ষিত শিক্ষক ও বিদ্যালয় পোর্টাল</span>
          </p>
        </div>
      </div>

      {/* SMS OTP Password Reset Modal */}
      {showOtpModal && (
        <TeacherOtpResetModal
          isOpen={showOtpModal}
          onClose={() => setShowOtpModal(false)}
          initialPhone={identifier}
          roleMode="teacher"
          allowRoleSwitch={true}
          onSuccess={(loginId, newPass) => {
            setIdentifier(loginId);
            setPassword(newPass);
            setShowOtpModal(false);
          }}
        />
      )}
    </div>
  );
}

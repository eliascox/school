'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  Award,
  Bell,
  Eye,
  EyeOff,
  GraduationCap,
  Home,
  Loader2,
  Lock,
  ShieldCheck,
} from 'lucide-react';
import type { AppLanguage } from '@/services/languageService';
import type { PortalSchoolInfo } from '@/lib/studentPortalUtils';

const GRADES = [
  { id: '6th', labelBn: '৬ষ্ঠ শ্রেণি', labelEn: 'Class 6' },
  { id: '7th', labelBn: '৭ম শ্রেণি', labelEn: 'Class 7' },
  { id: '8th', labelBn: '৮ম শ্রেণি', labelEn: 'Class 8' },
  { id: '9th', labelBn: '৯ম শ্রেণি', labelEn: 'Class 9' },
  { id: '10th', labelBn: '১০ম শ্রেণি', labelEn: 'Class 10' },
];

const GROUPS = [
  { id: 'বিজ্ঞান', labelBn: 'বিজ্ঞান', labelEn: 'Science' },
  { id: 'মানবিক', labelBn: 'মানবিক', labelEn: 'Humanities' },
  { id: 'ব্যবসায় শিক্ষা', labelBn: 'ব্যবসায় শিক্ষা', labelEn: 'Business Studies' },
];

interface StudentPortalLoginCardProps {
  school: PortalSchoolInfo;
  lang: AppLanguage;
  onToggleLang: (next: AppLanguage) => void;
  loginMode: 'roll' | 'uid';
  setLoginMode: (m: 'roll' | 'uid') => void;
  studentUid: string;
  setStudentUid: (v: string) => void;
  grade: string;
  setGrade: (v: string) => void;
  group: string;
  setGroup: (v: string) => void;
  roll: string;
  setRoll: (v: string) => void;
  passcode: string;
  setPasscode: (v: string) => void;
  loading: boolean;
  errorMsg: string;
  onSubmit: (e: React.FormEvent) => void;
}

export function StudentPortalLoginCard({
  school,
  lang,
  onToggleLang,
  loginMode,
  setLoginMode,
  studentUid,
  setStudentUid,
  grade,
  setGrade,
  group,
  setGroup,
  roll,
  setRoll,
  passcode,
  setPasscode,
  loading,
  errorMsg,
  onSubmit,
}: StudentPortalLoginCardProps) {
  const [showPass, setShowPass] = useState(false);
  const isEn = lang === 'en';
  const isUpper = grade === '9th' || grade === '10th';
  const displaySchool = isEn ? school.schoolNameEn || school.schoolName : school.schoolName;

  return (
    <div className="min-h-screen bg-gradient-to-br from-emerald-50/80 via-slate-50 to-amber-50/50 dark:from-slate-950 dark:via-slate-900 dark:to-emerald-950/30 flex flex-col">
      {/* Top Minimal Institutional Bar */}
      <header className="h-14 sm:h-16 px-4 sm:px-6 flex items-center justify-between border-b border-slate-200/80 dark:border-slate-800/80 bg-white/80 dark:bg-slate-950/80 backdrop-blur-md">
        <Link href="/" className="flex items-center gap-2.5 min-w-0 group">
          <div className="w-9 h-9 rounded-xl bg-[#0B5D3B] text-white flex items-center justify-center shrink-0 overflow-hidden shadow-sm">
            {school.logoUrl ? (
              <img src={school.logoUrl} alt={displaySchool} className="w-full h-full object-contain bg-white p-0.5" />
            ) : (
              <GraduationCap className="w-5 h-5" />
            )}
          </div>
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-black text-slate-900 dark:text-slate-100 truncate">
              {displaySchool}
            </p>
            <p className="text-[10.5px] font-semibold text-slate-500 dark:text-slate-400 truncate">
              EIIN: {school.eiin || '106184'} · {isEn ? 'Student & Guardian Portal' : 'শিক্ষার্থী ও অভিভাবক পোর্টাল'}
            </p>
          </div>
        </Link>

        <div className="flex items-center gap-2 shrink-0">
          <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 text-[11px] font-black">
            <button
              type="button"
              onClick={() => onToggleLang('bn')}
              className={`px-2.5 h-8 rounded-lg cursor-pointer transition ${
                !isEn ? 'bg-[#0B5D3B] text-white shadow-sm' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              বাংলা
            </button>
            <button
              type="button"
              onClick={() => onToggleLang('en')}
              className={`px-2.5 h-8 rounded-lg cursor-pointer transition ${
                isEn ? 'bg-[#0B5D3B] text-white shadow-sm' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              EN
            </button>
          </div>
          <Link
            href="/"
            className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold inline-flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Home className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{isEn ? 'Home' : 'হোম'}</span>
          </Link>
        </div>
      </header>

      {/* Main Centered Secure Login Card */}
      <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-md space-y-4">
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/90 dark:border-slate-800 shadow-xl shadow-emerald-950/5 overflow-hidden">
            {/* Institutional Accent Banner */}
            <div className="bg-gradient-to-r from-[#0B5D3B] to-[#117A4E] px-6 py-5 text-white relative">
              <div className="absolute top-0 right-0 w-32 h-32 bg-[#F4B400]/15 rounded-full -translate-y-1/2 translate-x-1/3 blur-xl pointer-events-none" />
              <div className="flex items-center gap-3.5 relative z-10">
                <div className="w-12 h-12 rounded-2xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-6 h-6 text-[#F4B400]" />
                </div>
                <div>
                  <h1 className="text-lg font-black leading-tight">
                    {isEn ? 'Secure Student Login' : 'নিরাপদ শিক্ষার্থী লগইন'}
                  </h1>
                  <p className="text-xs text-emerald-100 mt-0.5 leading-snug">
                    {isEn
                      ? 'View attendance, results, fees, routine & notices'
                      : 'উপস্থিতি, ফলাফল, ফি, রুটিন ও নোটিশ এক জায়গায় দেখুন'}
                  </p>
                </div>
              </div>
            </div>

            <div className="p-5 sm:p-6 space-y-4">
              {errorMsg && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs font-bold text-rose-800 dark:text-rose-200"
                >
                  {errorMsg}
                </div>
              )}

              <form onSubmit={onSubmit} className="space-y-4">
                {/* Dual Login Method Switch: Class+Roll OR Permanent Unique Student ID */}
                <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-black">
                  <button
                    type="button"
                    onClick={() => setLoginMode('roll')}
                    className={`h-9 rounded-lg cursor-pointer transition ${
                      loginMode === 'roll'
                        ? 'bg-white dark:bg-slate-900 text-[#0B5D3B] dark:text-emerald-300 shadow-xs'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {isEn ? 'Class & Roll' : 'শ্রেণি ও রোল'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setLoginMode('uid')}
                    className={`h-9 rounded-lg cursor-pointer transition ${
                      loginMode === 'uid'
                        ? 'bg-white dark:bg-slate-900 text-[#0B5D3B] dark:text-emerald-300 shadow-xs'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {isEn ? 'Unique ID' : 'ইউনিক আইডি'}
                  </button>
                </div>

                {loginMode === 'uid' ? (
                  <label className="space-y-1.5 block">
                    <span className="text-xs font-extrabold text-slate-700 dark:text-slate-300">
                      {isEn ? 'Permanent Unique Student ID' : 'স্থায়ী ইউনিক স্টুডেন্ট আইডি'}
                    </span>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={studentUid}
                      onChange={(e) => setStudentUid(e.target.value)}
                      placeholder={isEn ? 'e.g. 2606001' : 'যেমন: 2606001'}
                      required
                      className="w-full h-11 px-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-sm font-mono font-bold focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]/40 focus:border-[#0B5D3B]"
                    />
                  </label>
                ) : (
                  <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <label className="space-y-1.5 block">
                    <span className="text-xs font-extrabold text-slate-700 dark:text-slate-300">
                      {isEn ? 'Class' : 'শ্রেণি'}
                    </span>
                    <select
                      value={grade}
                      onChange={(e) => setGrade(e.target.value)}
                      className="w-full h-11 px-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]/40 focus:border-[#0B5D3B]"
                    >
                      {GRADES.map((g) => (
                        <option key={g.id} value={g.id}>
                          {isEn ? g.labelEn : g.labelBn}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="space-y-1.5 block">
                    <span className="text-xs font-extrabold text-slate-700 dark:text-slate-300">
                      {isEn ? 'Roll Number' : 'রোল নম্বর'}
                    </span>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={roll}
                      onChange={(e) => setRoll(e.target.value)}
                      placeholder={isEn ? 'e.g. 01' : 'যেমন: 01'}
                      required
                      className="w-full h-11 px-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]/40 focus:border-[#0B5D3B]"
                    />
                  </label>
                </div>

                {isUpper && (
                  <label className="space-y-1.5 block">
                    <span className="text-xs font-extrabold text-slate-700 dark:text-slate-300">
                      {isEn ? 'Department / Group' : 'বিভাগ'}
                    </span>
                    <select
                      value={group}
                      onChange={(e) => setGroup(e.target.value)}
                      className="w-full h-11 px-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]/40 focus:border-[#0B5D3B]"
                    >
                      {GROUPS.map((grp) => (
                        <option key={grp.id} value={grp.id}>
                          {isEn ? grp.labelEn : grp.labelBn}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                  </>
                )}

                <label className="space-y-1.5 block">
                  <span className="text-xs font-extrabold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-emerald-400" />
                    {isEn
                      ? "Last 4 digits of Guardian's Mobile (or DOB / PIN)"
                      : 'অভিভাবকের মোবাইলের শেষ ৪ ডিজিট (বা জন্মতারিখ / পিন)'}
                  </span>
                  <div className="relative">
                    <input
                      type={showPass ? 'text' : 'password'}
                      value={passcode}
                      onChange={(e) => setPasscode(e.target.value)}
                      placeholder={isEn ? 'e.g. 4821 or 2012-05-14' : 'যেমন: 4821 অথবা 2012-05-14'}
                      required
                      autoComplete="off"
                      className="w-full h-11 pl-3.5 pr-11 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-sm font-mono font-bold focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]/40 focus:border-[#0B5D3B]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPass((p) => !p)}
                      aria-label={showPass ? 'Hide passcode' : 'Show passcode'}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 w-9 h-9 rounded-lg inline-flex items-center justify-center text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                    >
                      {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    {isEn
                      ? 'You can also use the last 4 digits of Birth Registration / Board Reg. No., full Date of Birth (YYYY-MM-DD), or custom Portal PIN.'
                      : 'নিবন্ধিত মোবাইলের শেষ ৪ ডিজিট ছাড়াও জন্ম নিবন্ধন/বোর্ড রেজিঃ-এর শেষ ৪ ডিজিট, জন্মতারিখ (YYYY-MM-DD) অথবা কাস্টম পিন দিয়ে লগইন করা যাবে।'}
                  </p>
                </label>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full h-12 rounded-xl bg-[#0B5D3B] hover:bg-[#094a2f] disabled:opacity-60 text-white text-sm font-black shadow-md shadow-emerald-950/15 inline-flex items-center justify-center gap-2 transition cursor-pointer"
                >
                  {loading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{isEn ? 'Verifying...' : 'যাচাই করা হচ্ছে...'}</span>
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="w-4 h-4" />
                      <span>{isEn ? 'Enter Student Dashboard' : 'শিক্ষার্থী ড্যাশবোর্ডে প্রবেশ করুন'}</span>
                    </>
                  )}
                </button>
              </form>

              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                <Lock className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>
                  {isEn
                    ? 'Protected by rate-limiting & strict student-only data privacy.'
                    : 'আপনার তথ্য সম্পূর্ণ নিরাপদ — শুধুমাত্র নিজস্ব উপস্থিতি ও ফলাফল প্রদর্শিত হয়।'}
                </span>
              </div>
            </div>
          </div>

          {/* Subtle Quick Links */}
          <div className="grid grid-cols-3 gap-2 text-[11px] font-bold">
            <Link
              href="/result"
              className="h-10 rounded-xl bg-white/90 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 flex items-center justify-center gap-1.5 text-slate-700 dark:text-slate-200 hover:border-[#0B5D3B]/40 hover:text-[#0B5D3B] transition"
            >
              <Award className="w-3.5 h-3.5" />
              <span>{isEn ? 'Result' : 'ফলাফল'}</span>
            </Link>
            <Link
              href="/notices"
              className="h-10 rounded-xl bg-white/90 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 flex items-center justify-center gap-1.5 text-slate-700 dark:text-slate-200 hover:border-[#0B5D3B]/40 hover:text-[#0B5D3B] transition"
            >
              <Bell className="w-3.5 h-3.5" />
              <span>{isEn ? 'Notices' : 'নোটিশ'}</span>
            </Link>
            <Link
              href="/verify-certificate"
              className="h-10 rounded-xl bg-white/90 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 flex items-center justify-center gap-1.5 text-slate-700 dark:text-slate-200 hover:border-[#0B5D3B]/40 hover:text-[#0B5D3B] transition"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>{isEn ? 'Verify Cert' : 'সনদ যাচাই'}</span>
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}

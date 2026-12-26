'use client';

import React from 'react';
import Link from 'next/link';
import {
  Award,
  Bell,
  CalendarCheck2,
  CalendarDays,
  GraduationCap,
  Home,
  LayoutDashboard,
  LogOut,
  RefreshCw,
  ShieldCheck,
  User,
  Wallet,
} from 'lucide-react';
import type { AppLanguage } from '@/services/languageService';
import type { PortalSchoolInfo, PortalStudentProfile } from '@/lib/studentPortalUtils';
import { toBanglaDigits } from '@/lib/omr/omrTemplates';

export type StudentPortalTabKey =
  | 'overview'
  | 'attendance'
  | 'results'
  | 'fees'
  | 'routine'
  | 'notices'
  | 'profile';

interface StudentPortalHeaderProps {
  school: PortalSchoolInfo;
  student: PortalStudentProfile;
  lang: AppLanguage;
  onToggleLang: (next: AppLanguage) => void;
  activeTab: StudentPortalTabKey;
  onSelectTab: (tab: StudentPortalTabKey) => void;
  onRefresh: () => void;
  refreshing: boolean;
  onLogout: () => void;
}

const GRADE_LABELS: Record<string, { bn: string; en: string }> = {
  '6th': { bn: '৬ষ্ঠ শ্রেণি', en: 'Class 6' },
  '7th': { bn: '৭ম শ্রেণি', en: 'Class 7' },
  '8th': { bn: '৮ম শ্রেণি', en: 'Class 8' },
  '9th': { bn: '৯ম শ্রেণি', en: 'Class 9' },
  '10th': { bn: '১০ম শ্রেণি', en: 'Class 10' },
};

export function StudentPortalHeader({
  school,
  student,
  lang,
  onToggleLang,
  activeTab,
  onSelectTab,
  onRefresh,
  refreshing,
  onLogout,
}: StudentPortalHeaderProps) {
  const isEn = lang === 'en';
  const displaySchool = isEn ? school.schoolNameEn || school.schoolName : school.schoolName;
  const displayStudent = isEn ? student.nameEn || student.name : student.name;
  const gradeLabel = GRADE_LABELS[student.grade]
    ? isEn
      ? GRADE_LABELS[student.grade].en
      : GRADE_LABELS[student.grade].bn
    : student.grade;

  const tabs: Array<{ key: StudentPortalTabKey; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { key: 'overview', label: isEn ? 'Overview' : 'ওভারভিউ', icon: LayoutDashboard },
    { key: 'attendance', label: isEn ? 'Attendance' : 'উপস্থিতি', icon: CalendarCheck2 },
    { key: 'results', label: isEn ? 'Results' : 'ফলাফল', icon: Award },
    { key: 'fees', label: isEn ? 'Fees & Stipend' : 'ফি ও উপবৃত্তি', icon: Wallet },
    { key: 'routine', label: isEn ? 'Routine' : 'রুটিন', icon: CalendarDays },
    { key: 'notices', label: isEn ? 'Notices' : 'নোটিশ', icon: Bell },
    { key: 'profile', label: isEn ? 'Profile & Certs' : 'প্রোফাইল ও সনদ', icon: User },
  ];

  return (
    <div className="print:hidden">
      {/* Sticky Top Header */}
      <header className="sticky top-0 z-30 h-14 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-3 sm:px-6 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-[#0B5D3B] text-white flex items-center justify-center shrink-0 overflow-hidden">
            {school.logoUrl ? (
              <img src={school.logoUrl} alt={displaySchool} className="w-full h-full object-contain bg-white p-0.5" />
            ) : (
              <GraduationCap className="w-4 h-4" />
            )}
          </div>
          <div className="min-w-0">
            <h1 className="text-xs sm:text-sm font-black truncate">{displaySchool}</h1>
            <p className="text-[10.5px] font-semibold text-slate-500 dark:text-slate-400 truncate">
              {isEn ? 'Student & Guardian Portal' : 'শিক্ষার্থী ও অভিভাবক পোর্টাল'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-0.5 text-[10.5px] font-black">
            <button
              type="button"
              onClick={() => onToggleLang('bn')}
              className={`px-2 h-7 rounded-lg cursor-pointer ${!isEn ? 'bg-[#0B5D3B] text-white' : 'text-slate-600 dark:text-slate-300'}`}
            >
              বাং
            </button>
            <button
              type="button"
              onClick={() => onToggleLang('en')}
              className={`px-2 h-7 rounded-lg cursor-pointer ${isEn ? 'bg-[#0B5D3B] text-white' : 'text-slate-600 dark:text-slate-300'}`}
            >
              EN
            </button>
          </div>

          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing}
            title={isEn ? 'Refresh data' : 'তথ্য রিফ্রেশ'}
            className="w-9 h-9 rounded-xl border border-slate-200 dark:border-slate-700 inline-flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          </button>

          <Link
            href="/"
            className="h-9 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold hidden sm:inline-flex items-center gap-1 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Home className="w-3.5 h-3.5" />
            <span>{isEn ? 'Home' : 'হোম'}</span>
          </Link>

          <button
            type="button"
            onClick={onLogout}
            className="h-9 px-2.5 sm:px-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 text-xs font-bold inline-flex items-center gap-1 cursor-pointer hover:bg-rose-100 dark:hover:bg-rose-950"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{isEn ? 'Logout' : 'লগআউট'}</span>
          </button>
        </div>
      </header>

      {/* Hero Student Banner + Tab Bar */}
      <div className="max-w-5xl mx-auto px-3 sm:px-6 pt-4 sm:pt-6 space-y-4">
        <div className="rounded-3xl bg-gradient-to-r from-[#0B5D3B] via-[#0E6A44] to-[#137C50] text-white p-5 sm:p-6 shadow-lg shadow-emerald-950/10 relative overflow-hidden">
          <div className="absolute -right-8 -top-10 w-44 h-44 rounded-full bg-[#F4B400]/20 blur-2xl pointer-events-none" />
          <div className="relative z-10 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0 text-xl font-black text-[#F4B400]">
                {displayStudent ? displayStudent.trim().charAt(0).toUpperCase() : 'S'}
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg sm:text-xl font-black truncate">{displayStudent}</h2>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/15 border border-white/25 text-[10.5px] font-bold text-emerald-50">
                    <ShieldCheck className="w-3 h-3 text-[#F4B400]" />
                    {isEn ? 'Verified' : 'যাচাইকৃত'}
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-emerald-100 mt-0.5">
                  {gradeLabel} · {isEn ? 'Section' : 'শাখা'}: {student.section}
                  {student.group && student.group !== 'সাধারণ' ? ` · ${student.group}` : ''} ·{' '}
                  {isEn ? 'Session' : 'শিক্ষাবর্ষ'}: {student.session}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 self-start sm:self-center">
              {student.isStipend && (
                <span className="px-3 py-1.5 rounded-xl bg-[#F4B400]/20 border border-[#F4B400]/45 text-amber-100 text-[11px] font-black">
                  {isEn ? 'Stipend Active' : 'উপবৃত্তি সক্রিয়'}
                </span>
              )}
              {student.studentUid && (
                <div className="px-3 py-1.5 rounded-2xl bg-white/15 border border-white/25 text-center">
                  <span className="block text-[9.5px] uppercase tracking-wide text-emerald-100 font-bold">
                    {isEn ? 'Unique ID' : 'ইউনিক আইডি'}
                  </span>
                  <span className="text-sm font-mono font-black leading-tight text-[#F4B400]">
                    {student.studentUid}
                  </span>
                </div>
              )}
              <div className="px-3.5 py-1.5 rounded-2xl bg-white/15 border border-white/25 text-center">
                <span className="block text-[10px] uppercase tracking-wide text-emerald-100 font-bold">
                  {isEn ? 'Roll' : 'রোল'}
                </span>
                <span className="text-lg font-black leading-tight">
                  {isEn ? student.roll : toBanglaDigits(student.roll)}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Mobile-First Scrollable Pill Navigation (44px+ Touch Targets) */}
        <nav
          aria-label="Student Portal Navigation"
          className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar"
        >
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => onSelectTab(t.key)}
                className={`min-h-[44px] px-3.5 rounded-2xl text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition cursor-pointer ${
                  active
                    ? 'bg-[#0B5D3B] text-white shadow-sm shadow-emerald-950/15'
                    : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
}

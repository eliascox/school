'use client';

import React from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  BellRing,
  CalendarClock,
  CheckCircle2,
  ClipboardEdit,
  Crown,
  GraduationCap,
  Megaphone,
  ShieldCheck,
  UserCheck,
  Users,
  Wallet,
  XCircle,
} from 'lucide-react';
import { LeaveApplication, LEAVE_TYPE_LABELS } from '@/services/leaveService';
import { FeeCollectionStats } from '@/services/financeService';
import { AdminMobileTab, SchoolWideAttendanceSummary } from '@/lib/teacherMobileUtils';

const toBnDigit = (num: number | string) => {
  const bn = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
  return String(num).replace(/[0-9]/g, (d) => bn[parseInt(d, 10)]);
};

const formatTkBn = (amount: number) => `৳${toBnDigit(Math.round(amount || 0).toLocaleString('en-US'))}`;

const gradeShortBn = (g: string) => {
  const map: Record<string, string> = {
    '6th': '৬ষ্ঠ',
    '7th': '৭ম',
    '8th': '৮ম',
    '9th': '৯ম',
    '10th': '১০ম',
  };
  return map[g] || g;
};

const branchShortBn = (b: string) => {
  const map: Record<string, string> = {
    A: 'ক',
    B: 'খ',
    C: 'গ',
    Science: 'বিজ্ঞান',
    Humanities: 'মানবিক',
    Commerce: 'ব্যবসায়',
  };
  return map[b] || b;
};

export type AdminManageSubTab = 'leaves' | 'notices' | 'teachers';

interface AdminMobileDashboardProps {
  schoolName: string;
  greeting: string;
  todayBn: string;
  totalStudents: number;
  totalTeachers: number;
  totalNotices: number;
  attendanceSummary: SchoolWideAttendanceSummary;
  financeStats: FeeCollectionStats;
  pendingLeaves: LeaveApplication[];
  onQuickReviewLeave: (leaveId: string, decision: 'approved' | 'rejected') => void;
  onOpenManage: (subTab: AdminManageSubTab) => void;
  onOpenTab: (tab: AdminMobileTab) => void;
  onOpenGuardianPreview: () => void;
}

export default function AdminMobileDashboard({
  schoolName,
  greeting,
  todayBn,
  totalStudents,
  totalTeachers,
  totalNotices,
  attendanceSummary,
  financeStats,
  pendingLeaves,
  onQuickReviewLeave,
  onOpenManage,
  onOpenTab,
  onOpenGuardianPreview,
}: AdminMobileDashboardProps) {
  return (
    <div className="space-y-3.5">
      {/* EXECUTIVE PRINCIPAL / ADMIN HERO CARD */}
      <section className="relative overflow-hidden rounded-[26px] bg-gradient-to-br from-[#043927] via-[#0B5D3B] to-[#0D6E52] text-white p-4 shadow-lg shadow-emerald-950/20">
        <div className="pointer-events-none absolute -top-12 -right-10 w-36 h-36 rounded-full border border-white/10 bg-white/[0.04]" />
        <div className="pointer-events-none absolute -bottom-14 -left-10 w-32 h-32 rounded-full border border-[#F4B400]/20 bg-[#F4B400]/[0.06]" />

        <div className="relative z-10 flex items-start justify-between gap-2">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#F4B400]/20 border border-[#F4B400]/40 text-[#F4B400] text-[10px] font-black">
              <Crown className="w-3 h-3" />
              <span>প্রধান শিক্ষক / অ্যাডমিন প্যানেল</span>
            </span>
            <h2 className="mt-2 text-base font-black tracking-tight leading-snug">
              {greeting}, প্রশাসক মহোদয়
            </h2>
            <p className="text-[11px] font-semibold text-emerald-100/85 mt-0.5 truncate">
              {schoolName} • {todayBn}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onOpenTab('menu')}
            className="px-2.5 py-1.5 rounded-xl bg-white/12 hover:bg-white/22 border border-white/15 text-[10.5px] font-black text-white shrink-0 transition cursor-pointer"
          >
            পূর্ণ মেনু
          </button>
        </div>

        {/* Hero Compact School Pulse Bar */}
        <div className="relative z-10 mt-3.5 grid grid-cols-3 gap-2 pt-3 border-t border-white/15">
          <div className="rounded-2xl bg-black/20 px-2.5 py-2 border border-white/10">
            <p className="text-[9.5px] font-bold text-emerald-100/80">আজকের হাজিরা</p>
            <p className="text-sm font-black text-[#F4B400] mt-0.5">
              {toBnDigit(attendanceSummary.rate)}%
            </p>
          </div>
          <div className="rounded-2xl bg-black/20 px-2.5 py-2 border border-white/10">
            <p className="text-[9.5px] font-bold text-emerald-100/80">অপেক্ষমাণ ছুটি</p>
            <p className="text-sm font-black text-white mt-0.5">
              {toBnDigit(pendingLeaves.length)} টি
            </p>
          </div>
          <div className="rounded-2xl bg-black/20 px-2.5 py-2 border border-white/10">
            <p className="text-[9.5px] font-bold text-emerald-100/80">সক্রিয় নোটিশ</p>
            <p className="text-sm font-black text-white mt-0.5">
              {toBnDigit(totalNotices)} টি
            </p>
          </div>
        </div>
      </section>

      {/* 2x2 LIVE SCHOOL KPI BENTO */}
      <section className="grid grid-cols-2 gap-2.5">
        <div className="bg-white dark:bg-slate-900 rounded-[22px] p-3.5 border border-slate-200/90 dark:border-slate-800 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-[#0B5D3B] dark:text-emerald-300 flex items-center justify-center">
              <GraduationCap className="w-4 h-4" />
            </span>
            <span className="text-[9.5px] font-extrabold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 px-2 py-0.5 rounded-full">
              সক্রিয়
            </span>
          </div>
          <p className="mt-2.5 text-lg font-black text-slate-900 dark:text-white leading-none">
            {toBnDigit(totalStudents)} <span className="text-xs font-bold text-slate-500">জন</span>
          </p>
          <p className="text-[10.5px] font-bold text-slate-500 mt-1">মোট শিক্ষার্থী</p>
        </div>

        <button
          type="button"
          onClick={() => onOpenManage('teachers')}
          className="text-left bg-white dark:bg-slate-900 rounded-[22px] p-3.5 border border-slate-200/90 dark:border-slate-800 shadow-2xs hover:border-[#0B5D3B]/40 transition cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="w-8 h-8 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 flex items-center justify-center">
              <Users className="w-4 h-4" />
            </span>
            <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
          </div>
          <p className="mt-2.5 text-lg font-black text-slate-900 dark:text-white leading-none">
            {toBnDigit(totalTeachers)} <span className="text-xs font-bold text-slate-500">জন</span>
          </p>
          <p className="text-[10.5px] font-bold text-slate-500 mt-1">নিবন্ধিত শিক্ষকবৃন্দ</p>
        </button>

        <button
          type="button"
          onClick={() => onOpenTab('attendance')}
          className="text-left bg-white dark:bg-slate-900 rounded-[22px] p-3.5 border border-slate-200/90 dark:border-slate-800 shadow-2xs hover:border-[#0B5D3B]/40 transition cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="w-8 h-8 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 flex items-center justify-center">
              <UserCheck className="w-4 h-4" />
            </span>
            {attendanceSummary.absent > 0 && (
              <span className="text-[9.5px] font-extrabold text-rose-700 bg-rose-50 px-2 py-0.5 rounded-full">
                অনুপস্থিত {toBnDigit(attendanceSummary.absent)}
              </span>
            )}
          </div>
          <p className="mt-2.5 text-lg font-black text-slate-900 dark:text-white leading-none">
            {toBnDigit(attendanceSummary.present)}
            <span className="text-xs font-bold text-slate-400">
              /{toBnDigit(attendanceSummary.total)}
            </span>
          </p>
          <p className="text-[10.5px] font-bold text-slate-500 mt-1">আজকের সামগ্রিক হাজিরা</p>
        </button>

        <button
          type="button"
          onClick={() => onOpenManage('leaves')}
          className="text-left bg-white dark:bg-slate-900 rounded-[22px] p-3.5 border border-slate-200/90 dark:border-slate-800 shadow-2xs hover:border-amber-400/60 transition cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="w-8 h-8 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 flex items-center justify-center">
              <CalendarClock className="w-4 h-4" />
            </span>
            <span
              className={`text-[9.5px] font-extrabold px-2 py-0.5 rounded-full ${
                pendingLeaves.length > 0
                  ? 'bg-amber-100 text-amber-900'
                  : 'bg-emerald-50 text-[#0B5D3B]'
              }`}
            >
              {pendingLeaves.length > 0 ? 'সিদ্ধান্ত বাকি' : 'হালনাগাদ'}
            </span>
          </div>
          <p className="mt-2.5 text-lg font-black text-slate-900 dark:text-white leading-none">
            {toBnDigit(pendingLeaves.length)}{' '}
            <span className="text-xs font-bold text-slate-500">টি</span>
          </p>
          <p className="text-[10.5px] font-bold text-slate-500 mt-1">অপেক্ষমাণ ছুটি অনুমোদন</p>
        </button>
      </section>

      {/* LIVE FINANCIAL SNAPSHOT STRIP */}
      <section className="bg-white dark:bg-slate-900 rounded-[24px] p-3.5 border border-slate-200/90 dark:border-slate-800 shadow-2xs space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-1.5">
            <Wallet className="w-4 h-4 text-[#0B5D3B]" />
            <span>আর্থিক সারসংক্ষেপ</span>
          </h3>
          <Link
            href="/dashboard/finance"
            className="text-[10.5px] font-extrabold text-[#0B5D3B] hover:underline flex items-center gap-0.5"
          >
            <span>পূর্ণ হিসাব</span>
            <ArrowRight className="w-3 h-3" />
          </Link>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div className="rounded-2xl bg-[#F4F7F6] dark:bg-slate-950 p-2.5 border border-slate-200/70 dark:border-slate-800">
            <p className="text-[9.5px] font-bold text-slate-500">আজকের আদায়</p>
            <p className="text-xs font-black text-[#0B5D3B] dark:text-emerald-400 mt-0.5 truncate">
              {formatTkBn(financeStats.todayCollected)}
            </p>
          </div>
          <div className="rounded-2xl bg-[#F4F7F6] dark:bg-slate-950 p-2.5 border border-slate-200/70 dark:border-slate-800">
            <p className="text-[9.5px] font-bold text-slate-500">মোট আদায়</p>
            <p className="text-xs font-black text-slate-900 dark:text-white mt-0.5 truncate">
              {formatTkBn(financeStats.totalCollectedAll)}
            </p>
          </div>
          <div className="rounded-2xl bg-rose-50/70 dark:bg-rose-950/20 p-2.5 border border-rose-200/70 dark:border-rose-900/50">
            <p className="text-[9.5px] font-bold text-rose-700 dark:text-rose-300">মোট বকেয়া</p>
            <p className="text-xs font-black text-rose-700 dark:text-rose-300 mt-0.5 truncate">
              {formatTkBn(financeStats.totalDueAll)}
            </p>
          </div>
        </div>
      </section>

      {/* PENDING LEAVE 1-TAP APPROVAL SPOTLIGHT */}
      <section className="bg-white dark:bg-slate-900 rounded-[24px] p-3.5 border border-slate-200/90 dark:border-slate-800 shadow-2xs space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-1.5">
            <CalendarClock className="w-4 h-4 text-amber-600" />
            <span>ছুটির আবেদন অনুমোদন</span>
          </h3>
          <button
            type="button"
            onClick={() => onOpenManage('leaves')}
            className="text-[10.5px] font-extrabold text-[#0B5D3B] hover:underline cursor-pointer"
          >
            সব দেখুন
          </button>
        </div>

        {pendingLeaves.length === 0 ? (
          <div className="rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200/80 dark:border-emerald-900/60 px-3 py-2.5 flex items-center gap-2 text-xs font-bold text-[#0B5D3B] dark:text-emerald-300">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>বর্তমানে কোনো অপেক্ষমাণ ছুটির আবেদন নেই।</span>
          </div>
        ) : (
          <div className="space-y-2">
            {pendingLeaves.slice(0, 3).map((leave) => (
              <div
                key={leave.id}
                className="rounded-2xl bg-[#F4F7F6] dark:bg-slate-950 p-3 border border-slate-200/80 dark:border-slate-800 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-black text-slate-900 dark:text-white truncate">
                      {leave.teacherName}
                    </p>
                    <p className="text-[10px] font-semibold text-slate-500 truncate">
                      {LEAVE_TYPE_LABELS[leave.leaveType]} • {toBnDigit(leave.totalDays)} দিন ({leave.startDate})
                    </p>
                  </div>
                  <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[9.5px] font-black shrink-0">
                    অপেক্ষমাণ
                  </span>
                </div>
                <p className="text-[11px] font-medium text-slate-600 dark:text-slate-300 line-clamp-2">
                  {leave.reason}
                </p>
                <div className="grid grid-cols-2 gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => onQuickReviewLeave(leave.id, 'approved')}
                    className="py-1.5 px-2.5 rounded-xl bg-[#0B5D3B] hover:bg-[#064E3B] text-white text-[11px] font-black flex items-center justify-center gap-1 transition cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>মঞ্জুর</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onQuickReviewLeave(leave.id, 'rejected')}
                    className="py-1.5 px-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[11px] font-black flex items-center justify-center gap-1 transition cursor-pointer"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    <span>বাতিল</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* CLASS-WISE ATTENDANCE BREAKDOWN CHIPS */}
      {attendanceSummary.classBreakdown.length > 0 && (
        <section className="bg-white dark:bg-slate-900 rounded-[24px] p-3.5 border border-slate-200/90 dark:border-slate-800 shadow-2xs space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-black text-slate-900 dark:text-white">
              শ্রেণিভিত্তিক আজকের উপস্থিতি
            </h3>
            <button
              type="button"
              onClick={() => onOpenTab('attendance')}
              className="text-[10.5px] font-extrabold text-[#0B5D3B] cursor-pointer"
            >
              বিস্তারিত
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {attendanceSummary.classBreakdown.map((item) => {
              const pct = item.total > 0 ? Math.round((item.present / item.total) * 100) : 0;
              return (
                <span
                  key={`${item.grade}-${item.branch}`}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-[#F4F7F6] dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-[10.5px] font-bold text-slate-700 dark:text-slate-200"
                >
                  <span>
                    {gradeShortBn(item.grade)} ({branchShortBn(item.branch)}):
                  </span>
                  <span className="font-black text-[#0B5D3B] dark:text-emerald-400">
                    {toBnDigit(pct)}%
                  </span>
                </span>
              );
            })}
          </div>
        </section>
      )}

      {/* 6 EXECUTIVE QUICK-MENU ACTION CARDS */}
      <section className="space-y-2">
        <div className="flex items-center justify-between px-0.5">
          <h3 className="text-xs font-black text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-[#0B5D3B]" />
            <span>অ্যাডমিন দ্রুত মেনু</span>
          </h3>
          <span className="text-[10px] font-bold text-slate-400">রোল-ভিত্তিক নিয়ন্ত্রণ</span>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => onOpenManage('leaves')}
            className="relative text-left p-3.5 rounded-[22px] bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 shadow-2xs hover:border-[#0B5D3B]/40 transition cursor-pointer"
          >
            {pendingLeaves.length > 0 && (
              <span className="absolute top-2.5 right-2.5 min-w-[20px] h-5 px-1.5 rounded-full bg-amber-500 text-slate-950 text-[10px] font-black flex items-center justify-center">
                {toBnDigit(pendingLeaves.length)}
              </span>
            )}
            <div className="w-9 h-9 rounded-2xl bg-amber-100 text-amber-800 flex items-center justify-center">
              <CalendarClock className="w-4 h-4" />
            </div>
            <p className="mt-2.5 text-xs font-black text-slate-900 dark:text-white">ছুটি অনুমোদন</p>
            <p className="text-[10px] font-semibold text-slate-500 mt-0.5">শিক্ষক ছুটির সিদ্ধান্ত</p>
          </button>

          <button
            type="button"
            onClick={() => onOpenManage('notices')}
            className="text-left p-3.5 rounded-[22px] bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 shadow-2xs hover:border-[#0B5D3B]/40 transition cursor-pointer"
          >
            <div className="w-9 h-9 rounded-2xl bg-emerald-100 text-[#0B5D3B] flex items-center justify-center">
              <Megaphone className="w-4 h-4" />
            </div>
            <p className="mt-2.5 text-xs font-black text-slate-900 dark:text-white">নোটিশ প্রকাশ</p>
            <p className="text-[10px] font-semibold text-slate-500 mt-0.5">জরুরি ও সাধারণ বিজ্ঞপ্তি</p>
          </button>

          <button
            type="button"
            onClick={() => onOpenManage('teachers')}
            className="text-left p-3.5 rounded-[22px] bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 shadow-2xs hover:border-[#0B5D3B]/40 transition cursor-pointer"
          >
            <div className="w-9 h-9 rounded-2xl bg-indigo-100 text-indigo-700 flex items-center justify-center">
              <Users className="w-4 h-4" />
            </div>
            <p className="mt-2.5 text-xs font-black text-slate-900 dark:text-white">শিক্ষক তালিকা ও কল</p>
            <p className="text-[10px] font-semibold text-slate-500 mt-0.5">এক ট্যাপে যোগাযোগ</p>
          </button>

          <button
            type="button"
            onClick={() => onOpenTab('attendance')}
            className="text-left p-3.5 rounded-[22px] bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 shadow-2xs hover:border-[#0B5D3B]/40 transition cursor-pointer"
          >
            <div className="w-9 h-9 rounded-2xl bg-teal-100 text-teal-800 flex items-center justify-center">
              <UserCheck className="w-4 h-4" />
            </div>
            <p className="mt-2.5 text-xs font-black text-slate-900 dark:text-white">সকল শ্রেণির হাজিরা</p>
            <p className="text-[10px] font-semibold text-slate-500 mt-0.5">৬ষ্ঠ–১০ম তদারকি ও কল</p>
          </button>

          <button
            type="button"
            onClick={() => onOpenTab('marks')}
            className="text-left p-3.5 rounded-[22px] bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 shadow-2xs hover:border-[#0B5D3B]/40 transition cursor-pointer"
          >
            <div className="w-9 h-9 rounded-2xl bg-blue-100 text-blue-700 flex items-center justify-center">
              <ClipboardEdit className="w-4 h-4" />
            </div>
            <p className="mt-2.5 text-xs font-black text-slate-900 dark:text-white">সকল বিষয়ের নম্বর</p>
            <p className="text-[10px] font-semibold text-slate-500 mt-0.5">পূর্ণ মার্ক এন্ট্রি অ্যাক্সেস</p>
          </button>

          <button
            type="button"
            onClick={onOpenGuardianPreview}
            className="text-left p-3.5 rounded-[22px] bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 shadow-2xs hover:border-[#0B5D3B]/40 transition cursor-pointer"
          >
            <div className="w-9 h-9 rounded-2xl bg-slate-100 text-slate-800 flex items-center justify-center">
              <BellRing className="w-4 h-4" />
            </div>
            <p className="mt-2.5 text-xs font-black text-slate-900 dark:text-white">শিক্ষার্থী প্রিভিউ</p>
            <p className="text-[10px] font-semibold text-slate-500 mt-0.5">অভিভাবক পোর্টাল যাচাই</p>
          </button>
        </div>
      </section>
    </div>
  );
}

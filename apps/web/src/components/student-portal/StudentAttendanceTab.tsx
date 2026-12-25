'use client';

import React, { useMemo, useState } from 'react';
import { CalendarCheck2, CheckCircle2, Clock, Printer, XCircle } from 'lucide-react';
import type { AppLanguage } from '@/services/languageService';
import type {
  PortalAttendanceReport,
  PortalSchoolInfo,
  PortalStudentProfile,
} from '@/lib/studentPortalUtils';
import { toBanglaDigits } from '@/lib/omr/omrTemplates';

interface StudentAttendanceTabProps {
  school: PortalSchoolInfo;
  student: PortalStudentProfile;
  attendance: PortalAttendanceReport;
  lang: AppLanguage;
}

const MONTH_NAMES_BN: Record<string, string> = {
  '01': 'জানুয়ারি',
  '02': 'ফেব্রুয়ারি',
  '03': 'মার্চ',
  '04': 'এপ্রিল',
  '05': 'মে',
  '06': 'জুন',
  '07': 'জুলাই',
  '08': 'আগস্ট',
  '09': 'সেপ্টেম্বর',
  '10': 'অক্টোবর',
  '11': 'নভেম্বর',
  '12': 'ডিসেম্বর',
};

const MONTH_NAMES_EN: Record<string, string> = {
  '01': 'Jan',
  '02': 'Feb',
  '03': 'Mar',
  '04': 'Apr',
  '05': 'May',
  '06': 'Jun',
  '07': 'Jul',
  '08': 'Aug',
  '09': 'Sep',
  '10': 'Oct',
  '11': 'Nov',
  '12': 'Dec',
};

function formatMonthLabel(monthKey: string, isEn: boolean): string {
  const [y, m] = monthKey.split('-');
  if (!y || !m) return monthKey;
  if (isEn) return `${MONTH_NAMES_EN[m] || m} ${y}`;
  return `${MONTH_NAMES_BN[m] || m} ${toBanglaDigits(y)}`;
}

export function StudentAttendanceTab({
  school,
  student,
  attendance,
  lang,
}: StudentAttendanceTabProps) {
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'Present' | 'Absent' | 'Leave'>('ALL');
  const isEn = lang === 'en';
  const fmtNum = (n: number | string) => (isEn ? String(n) : toBanglaDigits(n));

  const filteredLogs = useMemo(() => {
    if (statusFilter === 'ALL') return attendance.recentDays;
    return attendance.recentDays.filter((d) => d.status === statusFilter);
  }, [attendance.recentDays, statusFilter]);

  const pct = attendance.attendancePct ?? 0;

  return (
    <div className="space-y-4">
      {/* Print-Only Institutional Header */}
      <div className="hidden print:block text-center border-b-2 border-slate-900 pb-3 mb-4">
        <h2 className="text-lg font-black text-slate-900">
          {isEn ? school.schoolNameEn || school.schoolName : school.schoolName}
        </h2>
        <p className="text-xs text-slate-700">
          EIIN: {school.eiin} · {isEn ? 'Student Attendance Summary Report' : 'শিক্ষার্থীর উপস্থিতি সারাংশ রিপোর্ট'}
        </p>
        <p className="text-xs font-bold mt-1 text-slate-900">
          {isEn ? student.nameEn || student.name : student.name} · {isEn ? 'Class' : 'শ্রেণি'}: {student.grade} ·{' '}
          {isEn ? 'Roll' : 'রোল'}: {fmtNum(student.roll)} · {isEn ? 'Section' : 'শাখা'}: {student.section}
        </p>
      </div>

      {/* Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <h3 className="text-sm sm:text-base font-black flex items-center gap-2">
          <CalendarCheck2 className="w-4 h-4 text-[#0B5D3B] dark:text-emerald-400" />
          <span>{isEn ? 'Attendance Report' : 'পূর্ণাঙ্গ উপস্থিতি রিপোর্ট'}</span>
        </h3>
        <button
          type="button"
          onClick={() => window.print()}
          className="h-10 px-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-extrabold inline-flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
        >
          <Printer className="w-3.5 h-3.5" />
          <span>{isEn ? 'Print A4 Summary' : 'A4 প্রিন্ট করুন'}</span>
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
          <span className="text-[11px] font-bold text-slate-500 block">
            {isEn ? 'Total Days' : 'মোট ক্লাস দিন'}
          </span>
          <strong className="text-2xl font-black mt-1 block">{fmtNum(attendance.totalDays)}</strong>
        </div>
        <div className="rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/70 p-4">
          <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 block">
            {isEn ? 'Present' : 'উপস্থিত'}
          </span>
          <strong className="text-2xl font-black text-[#0B5D3B] dark:text-emerald-300 mt-1 block">
            {fmtNum(attendance.presentDays)}
          </strong>
        </div>
        <div className="rounded-2xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/70 p-4">
          <span className="text-[11px] font-bold text-rose-700 dark:text-rose-300 block">
            {isEn ? 'Absent' : 'অনুপস্থিত'}
          </span>
          <strong className="text-2xl font-black text-rose-700 dark:text-rose-300 mt-1 block">
            {fmtNum(attendance.absentDays)}
          </strong>
        </div>
        <div className="rounded-2xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 p-4">
          <span className="text-[11px] font-bold text-amber-700 dark:text-amber-300 block">
            {isEn ? 'Leave' : 'ছুটি'}
          </span>
          <strong className="text-2xl font-black text-amber-700 dark:text-amber-300 mt-1 block">
            {fmtNum(attendance.leaveDays)}
          </strong>
        </div>
        <div className="col-span-2 sm:col-span-1 rounded-2xl bg-[#0B5D3B] text-white p-4">
          <span className="text-[11px] font-bold text-emerald-100 block">
            {isEn ? 'Attendance Rate' : 'উপস্থিতির হার'}
          </span>
          <strong className="text-2xl font-black mt-1 block">
            {attendance.attendancePct !== null ? `${fmtNum(attendance.attendancePct)}%` : '—'}
          </strong>
        </div>
      </div>

      {/* Overall Progress Bar */}
      {attendance.attendancePct !== null && (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2">
          <div className="flex items-center justify-between text-xs font-bold">
            <span className="text-slate-600 dark:text-slate-300">
              {isEn ? 'Overall Attendance Progress' : 'সামগ্রিক উপস্থিতির অগ্রগতি'}
            </span>
            <span className={pct >= 75 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
              {pct >= 75
                ? isEn
                  ? 'Good Standing'
                  : 'সন্তোষজনক'
                : isEn
                  ? 'Needs Attention (<75%)'
                  : 'মনোযোগ প্রয়োজন (<৭৫%)'}
            </span>
          </div>
          <div className="h-3 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-500 ${
                pct >= 75 ? 'bg-[#0B5D3B]' : pct >= 60 ? 'bg-amber-500' : 'bg-rose-500'
              }`}
              style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
            />
          </div>
        </div>
      )}

      {/* Monthly Breakdown */}
      {attendance.monthlyBreakdown.length > 0 && (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-3">
          <h4 className="text-xs sm:text-sm font-black text-slate-800 dark:text-slate-100">
            {isEn ? 'Monthly Breakdown' : 'মাসভিত্তিক উপস্থিতির সারাংশ'}
          </h4>
          <div className="space-y-2.5">
            {attendance.monthlyBreakdown.map((m) => (
              <div key={m.monthKey} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-700 dark:text-slate-200">
                    {formatMonthLabel(m.monthKey, isEn)}
                  </span>
                  <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                    {isEn
                      ? `P: ${m.presentDays} · A: ${m.absentDays} · L: ${m.leaveDays} (${m.attendancePct}%)`
                      : `উ: ${fmtNum(m.presentDays)} · অ: ${fmtNum(m.absentDays)} · ছু: ${fmtNum(m.leaveDays)} (${fmtNum(m.attendancePct)}%)`}
                  </span>
                </div>
                <div className="h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      m.attendancePct >= 75 ? 'bg-emerald-600' : m.attendancePct >= 60 ? 'bg-amber-500' : 'bg-rose-500'
                    }`}
                    style={{ width: `${Math.min(100, Math.max(0, m.attendancePct))}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Daily Attendance Log */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs sm:text-sm font-black text-slate-800 dark:text-slate-100">
            {isEn ? 'Recent Daily Log' : 'সাম্প্রতিক দৈনিক হাজিরা লগ'}
          </h4>
          <div className="flex items-center gap-1 print:hidden">
            {(['ALL', 'Present', 'Absent', 'Leave'] as const).map((st) => {
              const label =
                st === 'ALL'
                  ? isEn
                    ? 'All'
                    : 'সব'
                  : st === 'Present'
                    ? isEn
                      ? 'Present'
                      : 'উপস্থিত'
                    : st === 'Absent'
                      ? isEn
                        ? 'Absent'
                        : 'অনুপস্থিত'
                      : isEn
                        ? 'Leave'
                        : 'ছুটি';
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`h-8 px-2.5 rounded-lg text-[11px] font-bold cursor-pointer transition ${
                    statusFilter === st
                      ? 'bg-[#0B5D3B] text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        {filteredLogs.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400 py-8 text-center">
            {attendance.totalDays === 0
              ? isEn
                ? 'No digital attendance entries recorded for this student yet.'
                : 'এই শিক্ষার্থীর জন্য এখনো কোনো ডিজিটাল হাজিরা এন্ট্রি পাওয়া যায়নি।'
              : isEn
                ? 'No records match the selected filter.'
                : 'নির্বাচিত ফিল্টারে কোনো হাজিরা তথ্য পাওয়া যায়নি।'}
          </p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {filteredLogs.map((day) => {
              const badgeCls =
                day.status === 'Present'
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800'
                  : day.status === 'Absent'
                    ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800'
                    : 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800';
              const statusLabel =
                day.status === 'Present'
                  ? isEn
                    ? 'Present'
                    : 'উপস্থিত'
                  : day.status === 'Absent'
                    ? isEn
                      ? 'Absent'
                      : 'অনুপস্থিত'
                    : isEn
                      ? 'Leave'
                      : 'ছুটি';
              return (
                <div
                  key={day.date}
                  className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {day.status === 'Present' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : day.status === 'Absent' ? (
                      <XCircle className="w-4 h-4 text-rose-600 shrink-0" />
                    ) : (
                      <Clock className="w-4 h-4 text-amber-600 shrink-0" />
                    )}
                    <div>
                      <span className="font-mono font-bold text-slate-800 dark:text-slate-100">
                        {day.date}
                      </span>
                      {(day.checkInTime || day.checkOutTime || day.reason) && (
                        <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                          {day.checkInTime ? `${isEn ? 'In' : 'প্রবেশ'}: ${day.checkInTime}` : ''}
                          {day.checkOutTime ? ` · ${isEn ? 'Out' : 'প্রস্থান'}: ${day.checkOutTime}` : ''}
                          {day.reason ? `${day.checkInTime || day.checkOutTime ? ' · ' : ''}${day.reason}` : ''}
                        </span>
                      )}
                    </div>
                  </div>
                  <span className={`px-2.5 py-1 rounded-full border text-[11px] font-black ${badgeCls}`}>
                    {statusLabel}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

'use client';

import React, { useState, useEffect, useCallback, useMemo, useRef, Suspense } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  Users,
  Calendar,
  GraduationCap,
  ArrowRight,
  ArrowUpRight,
  School,
  UserCheck,
  Clock,
  CheckCircle2,
  BarChart3,
  PieChart,
  Table as TableIcon,
  Send,
  Wallet,
  Bell,
  Pin,
  Search,
  MessageSquareText,
} from 'lucide-react';
import { openCommandPalette } from '@/components/CommandPalette';
import { studentService, Student } from '@/services/studentService';
import {
  settingsService,
  SchoolSettings,
  getEnglishSchoolName,
} from '@/services/settingsService';
import { leaveService, LeaveApplication, LEAVE_TYPE_LABELS } from '@/services/leaveService';
import { noticeService, Notice } from '@/services/noticeService';
import { financeService, FeeCollectionStats } from '@/services/financeService';
import { localDateKey } from '@/lib/dateUtils';
import { languageService, AppLanguage } from '@/services/languageService';
import { teacherAuthService } from '@/services/teacherAuthService';
import {
  buildClassDemographics,
  buildGroupStreams,
  buildMonthlyAttendanceItems,
  getDashboardClassOrder,
  getGenderBucket,
  getReligionBucket,
  matchesGrade,
} from '@/lib/dashboardAnalyticsUtils';

import AttendanceTrendChart from '@/components/dashboard/AttendanceTrendChart';
import MonthlyAttendanceChart from '@/components/dashboard/MonthlyAttendanceChart';
import DemographicsDonutChart from '@/components/dashboard/DemographicsDonutChart';
import ClassEnrollmentChart from '@/components/dashboard/ClassEnrollmentChart';
import QuickActionHub from '@/components/dashboard/QuickActionHub';
import GradeDistributionChart from '@/components/dashboard/GradeDistributionChart';
import type {
  ExamGradeDistributionSnapshot,
  GradeBucket,
} from '@/lib/askSchoolReportAdapter';

// Lazy-load the report chat drawer so its bundle only downloads on user click
const AskSchoolAiDrawer = dynamic(
  () => import('@/components/dashboard/AskSchoolAiDrawer'),
  { ssr: false },
);

const EMPTY_GRADE_SNAPSHOT: ExamGradeDistributionSnapshot = {
  examTitle: '',
  appeared: 0,
  passed: 0,
  failed: 0,
  gpa5: 0,
  avgGpa: 0,
  passRate: 0,
  pendingCount: 0,
  grades: { 'A+': 0, A: 0, 'A-': 0, B: 0, C: 0, D: 0, F: 0 },
  results: [],
};

function scheduleIdleWork(fn: () => void, delayMs = 150): () => void {
  if (typeof window === 'undefined') return () => {};
  const win = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    cancelIdleCallback?: (id: number) => void;
  };
  if (typeof win.requestIdleCallback === 'function') {
    const id = win.requestIdleCallback(fn, { timeout: Math.max(400, delayMs * 3) });
    return () => win.cancelIdleCallback?.(id);
  }
  const timer = window.setTimeout(fn, delayMs);
  return () => window.clearTimeout(timer);
}

interface ClassAttendanceSummary {
  gradeKey: string;
  gradeLabel: string;
  total: number;
  present: number;
  absent: number;
  leave: number;
  rate: number;
  isTaken: boolean;
}

const formatCurrency = (amount: number, lang: AppLanguage) => {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  try {
    return `৳${safe.toLocaleString(lang === 'en' ? 'en-US' : 'bn-BD')}`;
  } catch {
    return `৳${safe}`;
  }
};

function UnifiedDashboardContent() {
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  const [students, setStudents] = useState<Student[]>([]);
  const [schoolSettings, setSchoolSettings] = useState<SchoolSettings | null>(null);
  const [currentLang, setCurrentLang] = useState<AppLanguage>('bn');
  const [analyticsView, setAnalyticsView] = useState<'charts' | 'table'>('charts');
  const [attendanceView, setAttendanceView] = useState<'live' | 'monthly' | 'table'>('live');
  const [pendingLeaves, setPendingLeaves] = useState<LeaveApplication[]>([]);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [teacherCount, setTeacherCount] = useState<number>(0);
  const [feeStats, setFeeStats] = useState<FeeCollectionStats | null>(null);
  const [gradeSnapshot, setGradeSnapshot] = useState<ExamGradeDistributionSnapshot>(EMPTY_GRADE_SNAPSHOT);
  const [gradeSnapshotLoading, setGradeSnapshotLoading] = useState<boolean>(true);
  const [askAiOpen, setAskAiOpen] = useState(false);
  const [askAiPrompt, setAskAiPrompt] = useState<string | null>(null);
  const cancelHeavyIdleRef = useRef<(() => void) | null>(null);
  const refreshDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const scheduleHeavyStats = useCallback(() => {
    if (cancelHeavyIdleRef.current) {
      cancelHeavyIdleRef.current();
    }
    setGradeSnapshotLoading(true);
    cancelHeavyIdleRef.current = scheduleIdleWork(() => {
      try {
        const payments = financeService.getPaymentHistory();
        setFeeStats(financeService.getFeeCollectionStats(payments));
      } catch {}
      // Dynamic import so resultService / markStorageUtils don't block initial dashboard paint
      import('@/lib/askSchoolReportAdapter')
        .then(({ getExamGradeDistributionSnapshot }) => {
          setGradeSnapshot(getExamGradeDistributionSnapshot());
        })
        .catch(() => {})
        .finally(() => {
          setGradeSnapshotLoading(false);
        });
    }, 180);
  }, []);

  const loadDashboardData = useCallback(() => {
    setStudents(studentService.getActiveStudents());
    try {
      const allLeaves = leaveService.getLeaves();
      setPendingLeaves(allLeaves.filter((l) => l.status === 'pending'));
    } catch {}
    try {
      const teachers = teacherAuthService.getAllTeachers();
      setTeacherCount(teachers.length);
    } catch {}
    try {
      setNotices(noticeService.getNotices());
    } catch {}
    scheduleHeavyStats();
  }, [scheduleHeavyStats]);

  const scheduleDebouncedRefresh = useCallback(() => {
    if (refreshDebounceRef.current) clearTimeout(refreshDebounceRef.current);
    refreshDebounceRef.current = setTimeout(loadDashboardData, 250);
  }, [loadDashboardData]);

  useEffect(() => {
    setMounted(true);
    setSchoolSettings(settingsService.getSettings());
    setCurrentLang(languageService.getLanguage());

    if (typeof window !== 'undefined') {
      const stored = localStorage.getItem('sms_current_session');
      if (!stored) {
        router.replace('/login');
        return;
      }
      try {
        const sess = JSON.parse(stored);
        if (!sess || !sess.role) {
          router.replace('/login');
          return;
        }
        if (sess?.role === 'teacher') {
          router.replace('/dashboard/teacher-portal');
          return;
        }
      } catch {
        router.replace('/login');
        return;
      }
    }

    loadDashboardData();

    const unsubscribeStudents = studentService.subscribe(scheduleDebouncedRefresh);
    const unsubscribeLeaves = leaveService.subscribe(scheduleDebouncedRefresh);
    const unsubscribeNotices = noticeService.subscribe(scheduleDebouncedRefresh);
    const unsubscribeSettings = settingsService.subscribe((s) => setSchoolSettings(s));
    const unsubscribeLang = languageService.subscribe((l) => setCurrentLang(l));

    if (typeof window !== 'undefined') {
      window.addEventListener('storage', scheduleDebouncedRefresh);
      window.addEventListener('sms_workspace_synced', scheduleDebouncedRefresh);
    }

    return () => {
      if (cancelHeavyIdleRef.current) cancelHeavyIdleRef.current();
      if (refreshDebounceRef.current) clearTimeout(refreshDebounceRef.current);
      unsubscribeStudents();
      unsubscribeLeaves();
      unsubscribeNotices();
      unsubscribeSettings();
      unsubscribeLang();
      if (typeof window !== 'undefined') {
        window.removeEventListener('storage', scheduleDebouncedRefresh);
        window.removeEventListener('sms_workspace_synced', scheduleDebouncedRefresh);
      }
    };
  }, [router, loadDashboardData, scheduleDebouncedRefresh]);

  // 1. Class Order & Demographics (Class 6–10)
  const classOrder = useMemo(() => getDashboardClassOrder(currentLang), [currentLang]);
  const demographics = useMemo(
    () => buildClassDemographics(students, classOrder),
    [students, classOrder],
  );
  const groupStats = useMemo(
    () => buildGroupStreams(students, currentLang),
    [students, currentLang],
  );

  const grandTotalStudents = students.length;
  const grandTotalMale = useMemo(
    () => students.filter((s) => getGenderBucket(s) === 'male').length,
    [students],
  );
  const grandTotalFemale = useMemo(
    () => students.filter((s) => getGenderBucket(s) === 'female').length,
    [students],
  );
  const grandTotalMuslim = useMemo(
    () => students.filter((s) => getReligionBucket(s) === 'muslim').length,
    [students],
  );
  const grandTotalHindu = useMemo(
    () => students.filter((s) => getReligionBucket(s) === 'hindu').length,
    [students],
  );
  const maleRatioPct =
    grandTotalStudents > 0 ? Math.round((grandTotalMale / grandTotalStudents) * 100) : 0;

  const totalScienceAll = groupStats.reduce((acc, c) => acc + c.scienceTotal, 0);
  const totalHumanitiesAll = groupStats.reduce((acc, c) => acc + c.humanitiesTotal, 0);
  const totalCommerceAll = groupStats.reduce((acc, c) => acc + c.commerceTotal, 0);
  const totalDepartmentStudents = totalScienceAll + totalHumanitiesAll + totalCommerceAll;

  const handleOpenAskAi = useCallback((prompt?: string) => {
    if (prompt) setAskAiPrompt(prompt);
    setAskAiOpen(true);
  }, []);

  const handleSelectGradeBar = useCallback(
    (grade: GradeBucket) => {
      const prompt =
        currentLang === 'en'
          ? `Show grade ${grade} students`
          : `গ্রেড ${grade} শিক্ষার্থী তালিকা দেখাও`;
      handleOpenAskAi(prompt);
    },
    [currentLang, handleOpenAskAi],
  );

  // 2. Today's Live Class-wise Attendance
  const todayStr = localDateKey();

  const classAttendanceList: ClassAttendanceSummary[] = useMemo(() => {
    // Single-pass scan of today's attendance keys instead of scanning all localStorage 5 times
    const todayAttKeys: string[] = [];
    if (typeof window !== 'undefined') {
      const todayPrefix = `sms_attendance_${todayStr}_`;
      try {
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k && k.startsWith(todayPrefix)) {
            todayAttKeys.push(k);
          }
        }
      } catch {}
    }

    return classOrder.map((c) => {
      const classStudents = students.filter((s) => matchesGrade(s, c.key));
      const total = classStudents.length;
      let present = 0;
      let absent = 0;
      let leave = 0;
      let isTaken = false;

      if (typeof window !== 'undefined' && todayAttKeys.length > 0) {
        const prefix = `sms_attendance_${todayStr}_${c.key}`;
        for (const k of todayAttKeys) {
          if (k === prefix || k.startsWith(`${prefix}-`) || k.startsWith(`${prefix}_`)) {
            const val = localStorage.getItem(k);
            if (!val) continue;
            try {
              const parsed: unknown = JSON.parse(val);
              if (Array.isArray(parsed) && parsed.length > 0) {
                isTaken = true;
                for (const st of parsed) {
                  const rec = st as { status?: string };
                  if (rec.status === 'Present') present++;
                  else if (rec.status === 'Absent') absent++;
                  else if (rec.status === 'Leave') leave++;
                }
              }
            } catch {}
          }
        }
      }

      if (!isTaken) {
        present = 0;
        absent = 0;
        leave = 0;
      }

      const rate = isTaken && total > 0 ? parseFloat(((present / total) * 100).toFixed(1)) : 0;

      return {
        gradeKey: c.key,
        gradeLabel: c.label,
        total,
        present,
        absent,
        leave,
        rate,
        isTaken,
      };
    });
  }, [classOrder, students, todayStr]);

  const grandTotalAttStudents = classAttendanceList.reduce((acc, c) => acc + c.total, 0);
  const grandTotalPresent = classAttendanceList.reduce((acc, c) => acc + c.present, 0);
  const grandTotalAbsent = classAttendanceList.reduce((acc, c) => acc + c.absent, 0);
  const grandTotalLeave = classAttendanceList.reduce((acc, c) => acc + c.leave, 0);
  const takenClassesCount = classAttendanceList.filter((c) => c.isTaken).length;
  const overallAttRate =
    grandTotalAttStudents > 0
      ? parseFloat(((grandTotalPresent / grandTotalAttStudents) * 100).toFixed(1))
      : 0;

  // 3. Monthly Attendance Chart (lazy: only computed when monthly view is active)
  const monthlyClassAttendance = useMemo(() => {
    if (!mounted || attendanceView !== 'monthly') return [];
    const todayRatesByGrade: Record<string, number> = {};
    classAttendanceList.forEach((item) => {
      todayRatesByGrade[item.gradeKey] = item.rate;
    });
    return buildMonthlyAttendanceItems({
      todayStr,
      classOrder,
      demographics,
      todayRatesByGrade,
    });
  }, [mounted, attendanceView, classAttendanceList, todayStr, classOrder, demographics]);

  const sortedNotices = useMemo(() => {
    return [...notices].sort((a, b) => {
      if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
      return new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime();
    });
  }, [notices]);

  const schoolName =
    currentLang === 'en'
      ? getEnglishSchoolName(schoolSettings, 'Baraitali High School')
      : schoolSettings?.schoolName || 'বরইতলী উচ্চ বিদ্যালয়';
  const eiin = schoolSettings?.eiin || '';
  const todayFormatted = useMemo(() => {
    try {
      return new Date().toLocaleDateString(currentLang === 'en' ? 'en-US' : 'bn-BD', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      });
    } catch {
      return todayStr;
    }
  }, [currentLang, todayStr]);

  if (!mounted) {
    return (
      <div className="p-8 text-center text-slate-400 font-bold">
        {currentLang === 'en' ? 'Loading Dashboard...' : 'ড্যাশবোর্ড লোড হচ্ছে...'}
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-10 font-sans max-w-[1440px] mx-auto">
      {/* 0. Clean Institutional Header (no redundant buttons or tab clutter) */}
      <section
        aria-label={currentLang === 'en' ? 'Institutional Header' : 'প্রাতিষ্ঠানিক পরিচিতি'}
        className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-800 shadow-xs overflow-hidden"
      >
        <div className="h-1 w-full bg-gradient-to-r from-[#0B5D3B] via-emerald-600 to-[#F4B400]" />
        <div className="px-4 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/70 dark:border-emerald-800/60 text-[#0B5D3B] dark:text-emerald-400 flex items-center justify-center shrink-0">
              <School size={21} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-base sm:text-xl font-black text-slate-900 dark:text-white tracking-tight truncate">
                  {schoolName}
                </h1>
                {eiin && (
                  <span className="px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/70 dark:border-emerald-800/60 text-[#0B5D3B] dark:text-emerald-300 text-[11px] font-extrabold tabular-nums">
                    EIIN: {eiin}
                  </span>
                )}
              </div>
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5 mt-0.5">
                <Calendar size={12} className="text-[#0B5D3B] dark:text-emerald-400 shrink-0" />
                <span>{todayFormatted}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap self-start sm:self-auto shrink-0">
            <button
              type="button"
              onClick={openCommandPalette}
              aria-label={currentLang === 'en' ? 'Quick Search' : 'দ্রুত খুঁজুন'}
              className="min-h-[44px] sm:min-h-[38px] px-3.5 py-2 rounded-xl bg-slate-50 hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold inline-flex items-center gap-2 transition cursor-pointer"
            >
              <Search size={14} className="text-[#0B5D3B] dark:text-emerald-400 shrink-0" />
              <span>{currentLang === 'en' ? 'Search Student / Roll / Phone' : 'শিক্ষার্থী / রোল / ফোন'}</span>
              <kbd className="hidden md:inline-flex items-center px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                Ctrl+K
              </kbd>
            </button>
            <button
              type="button"
              onClick={() => handleOpenAskAi()}
              className="min-h-[44px] sm:min-h-[38px] px-3.5 py-2 rounded-xl bg-[#0B5D3B] hover:bg-[#08492e] text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs transition cursor-pointer shrink-0"
            >
              <MessageSquareText size={14} aria-hidden="true" />
              <span>{currentLang === 'en' ? 'Ask AI Report' : 'Ask AI রিপোর্ট'}</span>
            </button>
            <Link
              href="/dashboard/analytics"
              className="min-h-[44px] sm:min-h-[38px] px-3.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:hover:bg-emerald-900/60 border border-emerald-200/80 dark:border-emerald-800/70 text-[#0B5D3B] dark:text-emerald-300 text-xs font-black inline-flex items-center gap-1.5 transition shrink-0"
            >
              <BarChart3 size={14} />
              <span>{currentLang === 'en' ? 'Open Analytics' : 'অ্যানালিটিক্স দেখুন'}</span>
              <ArrowUpRight size={13} />
            </Link>
          </div>
        </div>
      </section>

      {/* Pending Teacher Leaves Action Bar (only when pending requests exist) */}
      {pendingLeaves.length > 0 && (
        <div className="rounded-2xl bg-amber-50/85 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 border-l-4 border-l-amber-500 p-4 flex flex-col md:flex-row md:items-center justify-between gap-3.5">
          <div className="flex items-start sm:items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-xs">
              <Send size={18} />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2 py-0.5 rounded-md bg-amber-500 text-white font-black text-[11px]">
                  {currentLang === 'en' ? 'Action Required' : 'অনুমোদন প্রয়োজন'}
                </span>
                <span className="text-xs font-extrabold text-amber-900 dark:text-amber-300">
                  {currentLang === 'en'
                    ? `${pendingLeaves.length} Pending Teacher Leave Applications`
                    : `${pendingLeaves.length}টি শিক্ষকের ছুটির আবেদন বিবেচনাধীন`}
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                {pendingLeaves
                  .slice(0, 2)
                  .map(
                    (l) =>
                      `${l.teacherName} (${l.totalDays} দিন - ${LEAVE_TYPE_LABELS[l.leaveType] || l.leaveType})`,
                  )
                  .join(' • ')}
                {pendingLeaves.length > 2 ? ` এবং আরও ${pendingLeaves.length - 2} জন` : ''}
              </p>
            </div>
          </div>

          <Link
            href="/dashboard/leaves"
            className="min-h-[44px] sm:min-h-[38px] px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-black inline-flex items-center gap-1.5 shrink-0 self-start md:self-auto transition shadow-xs"
          >
            <span>{currentLang === 'en' ? 'Review Now' : 'আবেদন দেখুন'}</span>
            <ArrowRight size={14} />
          </Link>
        </div>
      )}

      {/* 1. FOUR EXECUTIVE PRIMARY KPI CARDS */}
      <section
        aria-label={currentLang === 'en' ? 'Primary Key Performance Indicators' : 'প্রধান প্রাতিষ্ঠানিক সূচক'}
        className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4"
      >
        {/* KPI 1: Total Students & Gender Split */}
        <Link
          href="/dashboard/students"
          className="group bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-800 border-t-[3px] border-t-[#0B5D3B] hover:border-[#0B5D3B]/45 dark:hover:border-emerald-600/60 p-5 shadow-2xs hover:shadow-md transition-all flex flex-col justify-between gap-4"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
                {currentLang === 'en' ? 'Total Students' : 'মোট শিক্ষার্থী'}
              </span>
              <div className="mt-1.5 flex items-baseline gap-1.5">
                <span className="text-3xl font-black text-slate-900 dark:text-white tabular-nums tracking-tight">
                  {grandTotalStudents}
                </span>
                <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
                  {currentLang === 'en' ? 'enrolled' : 'জন'}
                </span>
              </div>
            </div>
            <div className="w-11 h-11 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-[#0B5D3B] dark:text-emerald-400 border border-emerald-200/70 dark:border-emerald-900/50 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
              <Users size={20} />
            </div>
          </div>

          <div className="space-y-2">
            <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex">
              <div className="h-full bg-[#0B5D3B]" style={{ width: `${maleRatioPct}%` }} />
              <div
                className="h-full bg-[#F4B400]"
                style={{ width: `${grandTotalStudents > 0 ? 100 - maleRatioPct : 0}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 dark:text-slate-400">
              <span>
                {currentLang === 'en' ? 'Boys' : 'ছাত্র'}:{' '}
                <strong className="text-slate-800 dark:text-slate-200 tabular-nums">
                  {grandTotalMale}
                </strong>
              </span>
              <span>
                {currentLang === 'en' ? 'Girls' : 'ছাত্রী'}:{' '}
                <strong className="text-slate-800 dark:text-slate-200 tabular-nums">
                  {grandTotalFemale}
                </strong>
              </span>
            </div>
          </div>
        </Link>

        {/* KPI 2: Today's Live Attendance */}
        <Link
          href="/dashboard/academic/attendance"
          className="group bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-800 border-t-[3px] border-t-teal-600 hover:border-teal-500/45 dark:hover:border-teal-600/60 p-5 shadow-2xs hover:shadow-md transition-all flex flex-col justify-between gap-4"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
                {currentLang === 'en' ? "Today's Attendance" : 'আজকের উপস্থিতি'}
              </span>
              <div className="mt-1.5 flex items-baseline gap-2">
                <span className="text-3xl font-black text-slate-900 dark:text-white tabular-nums tracking-tight">
                  {overallAttRate}%
                </span>
                <span
                  className={`px-2 py-0.5 rounded-md text-[11px] font-black ${
                    takenClassesCount === 0
                      ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                      : overallAttRate >= 80
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : 'bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300'
                  }`}
                >
                  {takenClassesCount === 0
                    ? currentLang === 'en'
                      ? 'Pending'
                      : 'বাকি'
                    : `${takenClassesCount}/${classAttendanceList.length} ${currentLang === 'en' ? 'Classes' : 'শ্রেণি'}`}
                </span>
              </div>
            </div>
            <div className="w-11 h-11 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-400 border border-teal-100 dark:border-teal-900/50 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
              <UserCheck size={20} />
            </div>
          </div>

          <div className="space-y-2">
            <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-teal-600 to-emerald-500 transition-all duration-500"
                style={{ width: `${Math.min(100, Math.max(0, overallAttRate))}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 dark:text-slate-400">
              <span>
                {currentLang === 'en' ? 'Present' : 'উপস্থিত'}:{' '}
                <strong className="text-emerald-700 dark:text-emerald-400 tabular-nums">
                  {grandTotalPresent}
                </strong>
              </span>
              <span>
                {currentLang === 'en' ? 'Absent' : 'অনুপস্থিত'}:{' '}
                <strong className="text-rose-600 dark:text-rose-400 tabular-nums">
                  {grandTotalAbsent}
                </strong>
              </span>
            </div>
          </div>
        </Link>

        {/* KPI 3: Fee Collection & Dues */}
        <Link
          href="/dashboard/finance"
          className="group bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-800 border-t-[3px] border-t-emerald-600 hover:border-emerald-500/45 dark:hover:border-emerald-600/60 p-5 shadow-2xs hover:shadow-md transition-all flex flex-col justify-between gap-4"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
                {currentLang === 'en' ? 'Total Fee Collected' : 'মোট ফি আদায়'}
              </span>
              <div className="mt-1.5 flex items-baseline gap-1.5 flex-wrap">
                <span className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white tabular-nums tracking-tight truncate">
                  {formatCurrency(feeStats?.totalCollectedAll || 0, currentLang)}
                </span>
              </div>
            </div>
            <div className="w-11 h-11 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border border-emerald-100 dark:border-emerald-900/50 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
              <Wallet size={20} />
            </div>
          </div>

          <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] font-bold">
            <span className="text-emerald-700 dark:text-emerald-400 tabular-nums">
              {currentLang === 'en' ? 'Today' : 'আজ'}:{' '}
              {formatCurrency(feeStats?.todayCollected || 0, currentLang)}
            </span>
            <span className="text-slate-500 dark:text-slate-400 tabular-nums">
              {currentLang === 'en' ? 'Due' : 'বকেয়া'}:{' '}
              <strong className="text-rose-600 dark:text-rose-400">
                {formatCurrency(feeStats?.totalDueAll || 0, currentLang)}
              </strong>
            </span>
          </div>
        </Link>

        {/* KPI 4: Faculty & Institutional Operations */}
        <Link
          href="/dashboard/teacher"
          className="group bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-800 border-t-[3px] border-t-[#F4B400] hover:border-amber-500/50 dark:hover:border-amber-600/60 p-5 shadow-2xs hover:shadow-md transition-all flex flex-col justify-between gap-4"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
                {currentLang === 'en' ? 'Teachers & Staff' : 'শিক্ষক ও কর্মকর্তা'}
              </span>
              <div className="mt-1.5 flex items-baseline gap-1.5">
                <span className="text-3xl font-black text-slate-900 dark:text-white tabular-nums tracking-tight">
                  {teacherCount}
                </span>
                <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
                  {currentLang === 'en' ? 'active' : 'জন'}
                </span>
              </div>
            </div>
            <div className="w-11 h-11 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200/70 dark:border-amber-900/50 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
              <School size={20} />
            </div>
          </div>

          <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] font-bold">
            <span
              className={`px-2 py-0.5 rounded-md ${
                pendingLeaves.length > 0
                  ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                  : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
              }`}
            >
              {pendingLeaves.length > 0
                ? `${pendingLeaves.length} ${currentLang === 'en' ? 'Leave Req.' : 'ছুটির আবেদন'}`
                : currentLang === 'en'
                  ? 'No Pending Leaves'
                  : 'ছুটি ক্লিয়ার'}
            </span>
            <span className="text-slate-500 dark:text-slate-400">
              {currentLang === 'en' ? 'Notices' : 'নোটিশ'}:{' '}
              <strong className="text-slate-800 dark:text-slate-200 tabular-nums">
                {notices.length}
              </strong>
            </span>
          </div>
        </Link>
      </section>

      {/* 2. COMPACT QUICK ACTIONS BAR */}
      <QuickActionHub lang={currentLang} pendingLeavesCount={pendingLeaves.length} />

      {/* 3. OPERATIONAL BENTO: ATTENDANCE MONITOR (8) + NOTICE BOARD (4) */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <div className="xl:col-span-8 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-2">
              <UserCheck size={16} className="text-teal-600 dark:text-teal-400" />
              <h2 className="font-black text-sm text-slate-900 dark:text-slate-100">
                {currentLang === 'en' ? 'Live Attendance Monitor' : 'আজকের হাজিরা মনিটর'}
              </h2>
            </div>

            <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200/80 dark:border-slate-700 text-xs font-bold">
              <button
                type="button"
                onClick={() => setAttendanceView('live')}
                className={`px-2.5 py-1 rounded-lg transition flex items-center gap-1.5 cursor-pointer ${
                  attendanceView === 'live'
                    ? 'bg-white dark:bg-slate-900 text-teal-700 dark:text-teal-400 shadow-2xs font-black'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <UserCheck size={13} />
                <span>{currentLang === 'en' ? 'Live' : 'লাইভ'}</span>
              </button>
              <button
                type="button"
                onClick={() => setAttendanceView('monthly')}
                className={`px-2.5 py-1 rounded-lg transition flex items-center gap-1.5 cursor-pointer ${
                  attendanceView === 'monthly'
                    ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-2xs font-black'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <BarChart3 size={13} />
                <span>{currentLang === 'en' ? 'Monthly' : 'মাসিক'}</span>
              </button>
              <button
                type="button"
                onClick={() => setAttendanceView('table')}
                className={`px-2.5 py-1 rounded-lg transition flex items-center gap-1.5 cursor-pointer ${
                  attendanceView === 'table'
                    ? 'bg-white dark:bg-slate-900 text-teal-700 dark:text-teal-400 shadow-2xs font-black'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <TableIcon size={13} />
                <span>{currentLang === 'en' ? 'Table' : 'টেবিল'}</span>
              </button>
            </div>
          </div>

          {attendanceView === 'live' ? (
            <AttendanceTrendChart
              data={classAttendanceList}
              overallRate={overallAttRate}
              grandTotal={grandTotalAttStudents}
              totalPresent={grandTotalPresent}
              totalAbsent={grandTotalAbsent}
              totalLeave={grandTotalLeave}
              lang={currentLang}
            />
          ) : attendanceView === 'monthly' ? (
            <MonthlyAttendanceChart data={monthlyClassAttendance} lang={currentLang} />
          ) : (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-800 shadow-2xs overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 font-extrabold uppercase text-[11px] tracking-wider">
                      <th className="py-3.5 px-4 text-slate-700 dark:text-slate-200">
                        {currentLang === 'en' ? 'Class' : 'শ্রেণি'}
                      </th>
                      <th className="py-3.5 px-3 text-center">
                        {currentLang === 'en' ? 'Total' : 'মোট'}
                      </th>
                      <th className="py-3.5 px-3 text-center text-emerald-700 dark:text-emerald-400">
                        {currentLang === 'en' ? 'Present' : 'উপস্থিত'}
                      </th>
                      <th className="py-3.5 px-3 text-center text-rose-700 dark:text-rose-400">
                        {currentLang === 'en' ? 'Absent' : 'অনুপস্থিত'}
                      </th>
                      <th className="py-3.5 px-3 text-center">
                        {currentLang === 'en' ? 'Rate' : 'হার'}
                      </th>
                      <th className="py-3.5 px-4 text-right">
                        {currentLang === 'en' ? 'Action' : 'কার্যক্রম'}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-semibold">
                    {classAttendanceList.map((row) => (
                      <tr
                        key={row.gradeKey}
                        className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                      >
                        <td className="py-3 px-4 font-extrabold text-slate-900 dark:text-white">
                          {row.gradeLabel}
                        </td>
                        <td className="py-3 px-3 text-center tabular-nums font-bold text-slate-700 dark:text-slate-300">
                          {row.total}
                        </td>
                        <td className="py-3 px-3 text-center tabular-nums font-black text-emerald-700 dark:text-emerald-400">
                          {row.isTaken ? row.present : '—'}
                        </td>
                        <td className="py-3 px-3 text-center tabular-nums font-black text-rose-600 dark:text-rose-400">
                          {row.isTaken ? row.absent : '—'}
                        </td>
                        <td className="py-3 px-3 text-center">
                          {row.isTaken ? (
                            <span className="px-2 py-0.5 rounded-md bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 tabular-nums font-black text-[11px]">
                              {row.rate}%
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 text-[11px] font-bold">
                              <Clock size={10} />
                              {currentLang === 'en' ? 'Pending' : 'বাকি'}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <Link
                            href={`/dashboard/academic/attendance?grade=${row.gradeKey}`}
                            className={`inline-flex items-center gap-1 px-3 py-1 rounded-lg text-[11px] font-black transition ${
                              row.isTaken
                                ? 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200'
                                : 'bg-teal-600 hover:bg-teal-700 text-white'
                            }`}
                          >
                            <span>
                              {row.isTaken
                                ? currentLang === 'en'
                                  ? 'View'
                                  : 'দেখুন'
                                : currentLang === 'en'
                                  ? 'Roll Call'
                                  : 'হাজিরা নিন'}
                            </span>
                            <ArrowUpRight size={12} />
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-slate-50 dark:bg-slate-800/80 border-t border-slate-200 dark:border-slate-700 font-black">
                    <tr>
                      <td className="py-3 px-4 text-slate-900 dark:text-white">
                        {currentLang === 'en' ? 'Grand Total' : 'সর্বমোট'}
                      </td>
                      <td className="py-3 px-3 text-center tabular-nums">{grandTotalAttStudents}</td>
                      <td className="py-3 px-3 text-center tabular-nums text-emerald-700 dark:text-emerald-400">
                        {grandTotalPresent}
                      </td>
                      <td className="py-3 px-3 text-center tabular-nums text-rose-600 dark:text-rose-400">
                        {grandTotalAbsent}
                      </td>
                      <td className="py-3 px-3 text-center">
                        <span className="px-2.5 py-0.5 rounded-full bg-teal-600 text-white tabular-nums text-[11px]">
                          {overallAttRate}%
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right text-[11px] text-emerald-700 dark:text-emerald-400">
                        <span className="inline-flex items-center gap-1">
                          <CheckCircle2 size={12} /> {takenClassesCount}/{classAttendanceList.length}
                        </span>
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Right 4 Cols: Live Notice Board */}
        <div className="xl:col-span-4 space-y-3">
          <div className="flex items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-2">
              <Bell size={16} className="text-amber-600 dark:text-amber-400" />
              <h2 className="font-black text-sm text-slate-900 dark:text-slate-100">
                {currentLang === 'en' ? 'Notice Board' : 'নোটিশ বোর্ড'}
              </h2>
            </div>
            <Link
              href="/dashboard/notices"
              className="text-xs font-extrabold text-[#0B5D3B] dark:text-emerald-400 hover:underline inline-flex items-center gap-0.5"
            >
              <span>{currentLang === 'en' ? 'All' : 'সব দেখুন'}</span>
              <ArrowUpRight size={13} />
            </Link>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-800 p-4 sm:p-5 shadow-2xs space-y-3">
            {sortedNotices.length === 0 ? (
              <div className="py-8 px-4 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-dashed border-slate-200 dark:border-slate-800 text-center space-y-2.5">
                <div className="w-10 h-10 mx-auto rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-400 flex items-center justify-center">
                  <Bell size={18} />
                </div>
                <div>
                  <p className="text-xs font-extrabold text-slate-700 dark:text-slate-300">
                    {currentLang === 'en' ? 'No Active Notices' : 'কোনো সক্রিয় নোটিশ নেই'}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {currentLang === 'en'
                      ? 'Publish announcements for teachers & guardians.'
                      : 'শিক্ষক ও অভিভাবকদের জন্য নতুন বিজ্ঞপ্তি প্রকাশ করুন।'}
                  </p>
                </div>
                <Link
                  href="/dashboard/notices"
                  className="inline-flex items-center gap-1 min-h-[40px] px-3.5 py-1.5 rounded-lg bg-[#0B5D3B] hover:bg-[#08492e] text-white text-[11px] font-bold transition"
                >
                  <span>{currentLang === 'en' ? 'Create Notice' : 'নতুন নোটিশ প্রকাশ'}</span>
                  <ArrowRight size={12} />
                </Link>
              </div>
            ) : (
              <div className="space-y-2.5">
                {sortedNotices.slice(0, 4).map((notice) => (
                  <Link
                    key={notice.id}
                    href="/dashboard/notices"
                    className="block p-3 rounded-xl bg-slate-50/70 dark:bg-slate-950/50 hover:bg-emerald-50/50 dark:hover:bg-slate-800/70 border border-slate-200/70 dark:border-slate-800 transition space-y-1"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                        {notice.isPinned && <Pin size={11} className="text-[#0B5D3B] dark:text-emerald-400 shrink-0" />}
                        <h3 className="text-xs font-extrabold text-slate-900 dark:text-white line-clamp-1">
                          {notice.title}
                        </h3>
                        {notice.priority === 'urgent' && (
                          <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[11px] font-black">
                            জরুরি
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 shrink-0 tabular-nums">
                        {new Date(notice.publishedAt).toLocaleDateString(
                          currentLang === 'en' ? 'en-US' : 'bn-BD',
                        )}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 leading-relaxed">
                      {notice.content}
                    </p>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 3b. INTERACTIVE GRADE DISTRIBUTION & SMART REPORT ENTRY */}
      <GradeDistributionChart
        snapshot={gradeSnapshot}
        lang={currentLang}
        isLoading={gradeSnapshotLoading}
        onSelectGrade={handleSelectGradeBar}
        onOpenAskAi={() => handleOpenAskAi()}
      />

      {/* 4. ENROLLMENT & DEMOGRAPHICS OVERVIEW (cv-auto keeps scrolling 60fps) */}
      <section className="space-y-3 cv-auto">
        <div className="flex items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-2">
            <PieChart size={16} className="text-[#0B5D3B] dark:text-emerald-400" />
            <h2 className="font-black text-sm text-slate-900 dark:text-slate-100">
              {currentLang === 'en'
                ? 'Enrollment & Demographics'
                : 'শিক্ষার্থী পরিসংখ্যান ও ডেমোগ্রাফিক্স'}
            </h2>
          </div>

          <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200/80 dark:border-slate-700 text-xs font-bold">
            <button
              type="button"
              onClick={() => setAnalyticsView('charts')}
              className={`px-3 py-1 rounded-lg transition flex items-center gap-1.5 cursor-pointer ${
                analyticsView === 'charts'
                  ? 'bg-white dark:bg-slate-900 text-[#0B5D3B] dark:text-emerald-400 shadow-2xs font-black'
                  : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <PieChart size={13} />
              <span>{currentLang === 'en' ? 'Charts' : 'চার্ট'}</span>
            </button>
            <button
              type="button"
              onClick={() => setAnalyticsView('table')}
              className={`px-3 py-1 rounded-lg transition flex items-center gap-1.5 cursor-pointer ${
                analyticsView === 'table'
                  ? 'bg-white dark:bg-slate-900 text-[#0B5D3B] dark:text-emerald-400 shadow-2xs font-black'
                  : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <TableIcon size={13} />
              <span>{currentLang === 'en' ? 'Tables' : 'টেবিল'}</span>
            </button>
          </div>
        </div>

        {analyticsView === 'charts' ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            <div className="lg:col-span-5">
              <DemographicsDonutChart
                maleCount={grandTotalMale}
                femaleCount={grandTotalFemale}
                muslimCount={grandTotalMuslim}
                hinduCount={grandTotalHindu}
                totalStudents={grandTotalStudents}
                lang={currentLang}
              />
            </div>
            <div className="lg:col-span-7">
              <ClassEnrollmentChart
                enrollments={demographics.map((d) => ({
                  gradeKey: d.gradeKey,
                  gradeLabel: d.gradeLabel,
                  male: d.male,
                  female: d.female,
                  total: d.total,
                }))}
                groupStats={groupStats.map((g) => ({
                  gradeLabel: g.gradeLabel,
                  scienceTotal: g.scienceTotal,
                  humanitiesTotal: g.humanitiesTotal,
                  commerceTotal: g.commerceTotal,
                  total: g.total,
                }))}
                lang={currentLang}
              />
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Table 1: Class 6-10 Demographics */}
            <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-800 p-5 shadow-2xs space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-[#0B5D3B] dark:text-emerald-400 flex items-center justify-center">
                    <Users size={16} />
                  </div>
                  <h3 className="font-black text-slate-900 dark:text-white text-sm">
                    {currentLang === 'en'
                      ? 'Class-wise Demographics (6–10)'
                      : 'শ্রেণিভিত্তিক শিক্ষার্থী সংখ্যা (৬ষ্ঠ–১০ম)'}
                  </h3>
                </div>
                <span className="px-2.5 py-1 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-black text-xs rounded-lg tabular-nums">
                  {currentLang === 'en' ? 'Total' : 'মোট'}: {grandTotalStudents}
                </span>
              </div>

              <div className="overflow-x-auto rounded-xl border border-slate-200/80 dark:border-slate-800">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800/80 text-slate-500 dark:text-slate-400 font-extrabold uppercase text-[11px] tracking-wider border-b border-slate-200 dark:border-slate-700">
                      <th className="py-3 px-4 text-slate-700 dark:text-slate-200">শ্রেণি</th>
                      <th className="py-3 px-3 text-center text-[#0B5D3B] dark:text-emerald-400">ছাত্র</th>
                      <th className="py-3 px-3 text-center text-rose-600 dark:text-rose-400">ছাত্রী</th>
                      <th className="py-3 px-3 text-center text-emerald-600 dark:text-emerald-400">মুসলিম</th>
                      <th className="py-3 px-3 text-center text-amber-600 dark:text-amber-400">হিন্দু</th>
                      <th className="py-3 px-4 text-right text-slate-700 dark:text-slate-200">মোট</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-semibold">
                    {demographics.map((row) => (
                      <tr key={row.gradeKey} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4 font-extrabold text-slate-900 dark:text-white">{row.gradeLabel}</td>
                        <td className="py-3 px-3 text-center tabular-nums text-[#0B5D3B] dark:text-emerald-300">{row.male}</td>
                        <td className="py-3 px-3 text-center tabular-nums text-rose-700 dark:text-rose-300">{row.female}</td>
                        <td className="py-3 px-3 text-center tabular-nums text-emerald-700 dark:text-emerald-300">{row.muslim}</td>
                        <td className="py-3 px-3 text-center tabular-nums text-amber-700 dark:text-amber-300">{row.hindu}</td>
                        <td className="py-3 px-4 text-right tabular-nums font-black text-slate-900 dark:text-white">{row.total}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-slate-50 dark:bg-slate-800/80 font-black border-t border-slate-200 dark:border-slate-700">
                    <tr>
                      <td className="py-3 px-4">সর্বমোট</td>
                      <td className="py-3 px-3 text-center tabular-nums text-[#0B5D3B] dark:text-emerald-300">{grandTotalMale}</td>
                      <td className="py-3 px-3 text-center tabular-nums text-rose-700 dark:text-rose-300">{grandTotalFemale}</td>
                      <td className="py-3 px-3 text-center tabular-nums text-emerald-700 dark:text-emerald-300">{grandTotalMuslim}</td>
                      <td className="py-3 px-3 text-center tabular-nums text-amber-700 dark:text-amber-300">{grandTotalHindu}</td>
                      <td className="py-3 px-4 text-right tabular-nums text-[#0B5D3B] dark:text-emerald-300">{grandTotalStudents}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>

            {/* Table 2: Class 9-10 Streams */}
            <div className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-800 p-5 shadow-2xs space-y-4 flex flex-col justify-between">
              <div className="space-y-4">
                <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                      <GraduationCap size={16} />
                    </div>
                    <h3 className="font-black text-slate-900 dark:text-white text-sm">
                      {currentLang === 'en' ? '9th & 10th Streams' : '৯ম ও ১০ম বিভাগ পরিসংখ্যান'}
                    </h3>
                  </div>
                  <span className="px-2.5 py-1 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-black text-xs rounded-lg tabular-nums">
                    {totalDepartmentStudents}
                  </span>
                </div>

                <div className="overflow-x-auto rounded-xl border border-slate-200/80 dark:border-slate-800">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 dark:bg-slate-800/80 text-slate-500 dark:text-slate-400 font-extrabold uppercase text-[11px] tracking-wider border-b border-slate-200 dark:border-slate-700">
                        <th className="py-3 px-4 text-slate-700 dark:text-slate-200">শ্রেণি</th>
                        <th className="py-3 px-3 text-center text-emerald-600 dark:text-emerald-400">বিজ্ঞান</th>
                        <th className="py-3 px-3 text-center text-[#0B5D3B] dark:text-emerald-400">মানবিক</th>
                        <th className="py-3 px-3 text-center text-amber-600 dark:text-amber-400">ব্যবসায়</th>
                        <th className="py-3 px-4 text-right text-slate-700 dark:text-slate-200">মোট</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-semibold">
                      {groupStats.map((row) => (
                        <tr key={row.gradeKey} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                          <td className="py-3 px-4 font-extrabold text-slate-900 dark:text-white">{row.gradeLabel}</td>
                          <td className="py-3 px-3 text-center tabular-nums text-emerald-700 dark:text-emerald-300">{row.scienceTotal}</td>
                          <td className="py-3 px-3 text-center tabular-nums text-[#0B5D3B] dark:text-emerald-300">{row.humanitiesTotal}</td>
                          <td className="py-3 px-3 text-center tabular-nums text-amber-700 dark:text-amber-300">{row.commerceTotal}</td>
                          <td className="py-3 px-4 text-right tabular-nums font-black text-slate-900 dark:text-white">{row.total}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="bg-slate-50 dark:bg-slate-800/80 font-black border-t border-slate-200 dark:border-slate-700">
                      <tr>
                        <td className="py-3 px-4">সর্বমোট</td>
                        <td className="py-3 px-3 text-center tabular-nums text-emerald-700 dark:text-emerald-300">{totalScienceAll}</td>
                        <td className="py-3 px-3 text-center tabular-nums text-[#0B5D3B] dark:text-emerald-300">{totalHumanitiesAll}</td>
                        <td className="py-3 px-3 text-center tabular-nums text-amber-700 dark:text-amber-300">{totalCommerceAll}</td>
                        <td className="py-3 px-4 text-right tabular-nums text-[#0B5D3B] dark:text-emerald-300">{totalDepartmentStudents}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] font-bold text-slate-500 dark:text-slate-400">
                <span>{currentLang === 'en' ? 'Active Session: 2026' : 'সক্রিয় শিক্ষাবর্ষ: ২০২৬'}</span>
                <Link
                  href="/dashboard/analytics"
                  className="text-[#0B5D3B] dark:text-emerald-400 hover:underline inline-flex items-center gap-0.5"
                >
                  <span>{currentLang === 'en' ? 'Deep Analytics' : 'বিস্তারিত অ্যানালিটিক্স'}</span>
                  <ArrowUpRight size={12} />
                </Link>
              </div>
            </div>
          </div>
        )}
      </section>

      {askAiOpen && (
        <AskSchoolAiDrawer
          open={askAiOpen}
          onClose={() => setAskAiOpen(false)}
          lang={currentLang}
          examTitle={gradeSnapshot.examTitle || undefined}
          initialPrompt={askAiPrompt}
          onInitialPromptHandled={() => setAskAiPrompt(null)}
        />
      )}
    </div>
  );
}

export default function DashboardPage() {
  return (
    <Suspense
      fallback={
        <div className="p-8 text-center text-slate-400 font-bold">
          ড্যাশবোর্ড লোড হচ্ছে...
        </div>
      }
    >
      <UnifiedDashboardContent />
    </Suspense>
  );
}

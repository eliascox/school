'use client';

import React, { useState, useEffect, useCallback, useMemo, useRef, Suspense } from 'react';
import dynamic from 'next/dynamic';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  Users,
  Calendar,
  ArrowRight,
  ArrowUpRight,
  School,
  UserCheck,
  Clock,
  CheckCircle2,
  BarChart3,
  Table as TableIcon,
  Send,
  Wallet,
  Bell,
  Pin,
  MessageSquareText,
} from 'lucide-react';
import { studentService, Student } from '@/services/studentService';
import {
  settingsService,
  SchoolSettings,
  getEnglishSchoolName,
} from '@/services/settingsService';
import { leaveService, LeaveApplication, LEAVE_TYPE_LABELS } from '@/services/leaveService';
import { noticeService, Notice } from '@/services/noticeService';
import { financeService, FeeCollectionStats } from '@/services/financeService';
import { examService, ExamItem } from '@/services/examService';
import { localDateKey } from '@/lib/dateUtils';
import { languageService, AppLanguage } from '@/services/languageService';
import { teacherAuthService } from '@/services/teacherAuthService';
import { toBanglaDigits } from '@/lib/academicSessionUtils';
import { syncUrlQueryParams, URL_QUERY_CHANGED_EVENT } from '@/lib/urlTabSync';
import {
  buildClassDemographics,
  buildMonthlyAttendanceItems,
  getDashboardClassOrder,
  getGenderBucket,
  matchesGrade,
} from '@/lib/dashboardAnalyticsUtils';
import {
  type AnalyticsHubTab,
  computeFeeCollectionMetrics,
  countStudentsWithDue,
  formatBdtCurrency,
  formatDhakaDate,
  parseAnalyticsHubTab,
} from '@/lib/analyticsHubUtils';
import type {
  ExamGradeDistributionSnapshot,
  GradeBucket,
} from '@/lib/askSchoolReportAdapter';

import { StatusPill, DashboardSkeleton } from '@/components/ui/DashboardPrimitives';
import AttendanceTrendChart from '@/components/dashboard/AttendanceTrendChart';
import MonthlyAttendanceChart from '@/components/dashboard/MonthlyAttendanceChart';
import QuickActionHub from '@/components/dashboard/QuickActionHub';

// Lazy-load heavy analytics hub and report chat drawer so initial /dashboard paint stays fast
const DashboardAnalyticsHub = dynamic(
  () => import('@/components/dashboard/DashboardAnalyticsHub'),
  {
    ssr: false,
    loading: () => (
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/85 dark:border-slate-800 p-5 flex flex-col gap-3">
        <DashboardSkeleton className="h-6 w-48" />
        <DashboardSkeleton className="h-11 w-full" />
        <DashboardSkeleton className="h-56 w-full" />
      </div>
    ),
  },
);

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

function UnifiedDashboardContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [mounted, setMounted] = useState(false);
  const [allStudents, setAllStudents] = useState<Student[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [exams, setExams] = useState<ExamItem[]>([]);
  const [schoolSettings, setSchoolSettings] = useState<SchoolSettings | null>(null);
  const [currentLang, setCurrentLang] = useState<AppLanguage>('bn');
  const [attendanceView, setAttendanceView] = useState<'live' | 'monthly' | 'table'>('live');
  const [analyticsTab, setAnalyticsTab] = useState<AnalyticsHubTab>(() =>
    parseAnalyticsHubTab(searchParams?.get('analytics') || searchParams?.get('tab')),
  );
  const [pendingLeaves, setPendingLeaves] = useState<LeaveApplication[]>([]);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [teacherCount, setTeacherCount] = useState<number>(0);
  const [feeStats, setFeeStats] = useState<FeeCollectionStats | null>(null);
  const [studentsWithDueCount, setStudentsWithDueCount] = useState<number>(0);
  const [gradeSnapshot, setGradeSnapshot] =
    useState<ExamGradeDistributionSnapshot>(EMPTY_GRADE_SNAPSHOT);
  const [heavyStatsLoading, setHeavyStatsLoading] = useState<boolean>(true);
  const [askAiOpen, setAskAiOpen] = useState(false);
  const [askAiPrompt, setAskAiPrompt] = useState<string | null>(null);
  const cancelHeavyIdleRef = useRef<(() => void) | null>(null);
  const refreshDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isBn = currentLang === 'bn';
  const fmt = useCallback((n: number | string) => (isBn ? toBanglaDigits(n) : String(n)), [isBn]);

  const scheduleHeavyStats = useCallback((activePool: Student[]) => {
    if (cancelHeavyIdleRef.current) {
      cancelHeavyIdleRef.current();
    }
    setHeavyStatsLoading(true);
    cancelHeavyIdleRef.current = scheduleIdleWork(() => {
      try {
        const payments = financeService.getPaymentHistory();
        setFeeStats(financeService.getFeeCollectionStats(payments));
        const allLedgers = financeService.getAllStudentLedgers();
        setStudentsWithDueCount(countStudentsWithDue(activePool, allLedgers));
      } catch {}
      import('@/lib/askSchoolReportAdapter')
        .then(({ getExamGradeDistributionSnapshot }) => {
          setGradeSnapshot(getExamGradeDistributionSnapshot());
        })
        .catch(() => {})
        .finally(() => {
          setHeavyStatsLoading(false);
        });
    }, 180);
  }, []);

  const loadDashboardData = useCallback(() => {
    const fullList = studentService.getAllStudents();
    const activeList = studentService.getActiveStudents();
    setAllStudents(fullList);
    setStudents(activeList);
    try {
      setExams(examService.getExams());
    } catch {}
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
    scheduleHeavyStats(activeList);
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

  // Sync Analytics Hub active tab with URL (?analytics=overview|subject|attendance|streams) & auto-scroll when hash present
  useEffect(() => {
    const syncFromUrl = () => {
      if (typeof window === 'undefined') return;
      const params = new URLSearchParams(window.location.search);
      const raw = params.get('analytics') || params.get('tab');
      if (raw) {
        setAnalyticsTab(parseAnalyticsHubTab(raw));
      }
      if (window.location.hash === '#analytics-hub') {
        setTimeout(() => {
          document
            .getElementById('analytics-hub')
            ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 120);
      }
    };

    syncFromUrl();
    window.addEventListener(URL_QUERY_CHANGED_EVENT, syncFromUrl);
    window.addEventListener('popstate', syncFromUrl);
    return () => {
      window.removeEventListener(URL_QUERY_CHANGED_EVENT, syncFromUrl);
      window.removeEventListener('popstate', syncFromUrl);
    };
  }, [searchParams]);

  const handleChangeAnalyticsTab = useCallback((nextTab: AnalyticsHubTab) => {
    setAnalyticsTab(nextTab);
    syncUrlQueryParams('/dashboard', { analytics: nextTab }, { push: false });
  }, []);

  const handleScrollToAnalytics = useCallback((targetTab: AnalyticsHubTab = 'overview') => {
    setAnalyticsTab(targetTab);
    syncUrlQueryParams('/dashboard', { analytics: targetTab }, { push: false });
    if (typeof window !== 'undefined') {
      document
        .getElementById('analytics-hub')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, []);

  // 1. Class Order & Demographics (Class 6–10)
  const classOrder = useMemo(() => getDashboardClassOrder(currentLang), [currentLang]);
  const demographics = useMemo(
    () => buildClassDemographics(students, classOrder),
    [students, classOrder],
  );

  const grandTotalStudents = students.length;
  const totalAllStudentRecords = allStudents.length;
  const archivedOrTcCount = Math.max(0, totalAllStudentRecords - grandTotalStudents);
  const grandTotalMale = useMemo(
    () => students.filter((s) => getGenderBucket(s) === 'male').length,
    [students],
  );
  const grandTotalFemale = useMemo(
    () => students.filter((s) => getGenderBucket(s) === 'female').length,
    [students],
  );
  const maleRatioPct =
    grandTotalStudents > 0 ? Math.round((grandTotalMale / grandTotalStudents) * 100) : 0;

  const feeMetrics = useMemo(
    () =>
      computeFeeCollectionMetrics(
        feeStats?.totalCollectedAll || 0,
        feeStats?.totalDueAll || 0,
      ),
    [feeStats],
  );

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

  // 2. Today's Live Class-wise Attendance (single-pass localStorage scan)
  const todayStr = localDateKey();

  const classAttendanceList: ClassAttendanceSummary[] = useMemo(() => {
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

  const todayRatesByGrade = useMemo(() => {
    const map: Record<string, number> = {};
    for (const item of classAttendanceList) {
      map[item.gradeKey] = item.rate;
    }
    return map;
  }, [classAttendanceList]);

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
    return buildMonthlyAttendanceItems({
      todayStr,
      classOrder,
      demographics,
      todayRatesByGrade,
    });
  }, [mounted, attendanceView, todayRatesByGrade, todayStr, classOrder, demographics]);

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
  const todayFormatted = useMemo(
    () => formatDhakaDate(new Date(), currentLang),
    [currentLang],
  );

  if (!mounted) {
    return (
      <div className="p-6 max-w-[1440px] mx-auto flex flex-col gap-4">
        <DashboardSkeleton className="h-20 w-full" />
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <DashboardSkeleton className="h-32 w-full" />
          <DashboardSkeleton className="h-32 w-full" />
          <DashboardSkeleton className="h-32 w-full" />
          <DashboardSkeleton className="h-32 w-full" />
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5 pb-10 font-sans max-w-[1440px] mx-auto">
      {/* 0. COMPACT SCHOOL COMMAND HEADER (single search lives in Topbar) */}
      <section
        aria-label={currentLang === 'en' ? 'Institutional Header' : 'প্রাতিষ্ঠানিক পরিচিতি'}
        className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/85 dark:border-slate-800 shadow-2xs overflow-hidden"
      >
        <div className="px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="size-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/70 dark:border-emerald-800/60 text-[#0B5D3B] dark:text-emerald-400 flex items-center justify-center shrink-0">
              <School size={20} aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-base sm:text-lg font-black text-slate-900 dark:text-white tracking-tight truncate leading-[1.4]">
                  {schoolName}
                </h1>
                {eiin && (
                  <StatusPill tone="success" className="tabular-nums">
                    EIIN: {eiin}
                  </StatusPill>
                )}
              </div>
              <p className="text-xs font-medium text-slate-600 dark:text-slate-400 inline-flex items-center gap-1.5 mt-0.5 leading-[1.5]">
                <Calendar
                  size={12}
                  className="text-[#0B5D3B] dark:text-emerald-400 shrink-0"
                  aria-hidden="true"
                />
                <span>{todayFormatted}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap self-start sm:self-auto shrink-0 print:hidden">
            <button
              type="button"
              onClick={() => handleOpenAskAi()}
              className="min-h-[44px] sm:min-h-[38px] px-3.5 py-2 rounded-xl bg-[#0B5D3B] hover:bg-[#08492e] text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-2xs transition cursor-pointer shrink-0"
            >
              <MessageSquareText size={14} aria-hidden="true" />
              <span>{currentLang === 'en' ? 'Ask AI Report' : 'Ask AI রিপোর্ট'}</span>
            </button>
            <button
              type="button"
              onClick={() => handleScrollToAnalytics('overview')}
              className="min-h-[44px] sm:min-h-[38px] px-3.5 py-2 rounded-xl bg-slate-50 hover:bg-emerald-50 dark:bg-slate-800 dark:hover:bg-emerald-950/60 border border-slate-200 dark:border-slate-700 hover:border-[#0B5D3B]/40 text-slate-800 dark:text-emerald-300 text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer shrink-0"
            >
              <BarChart3 size={14} className="text-[#0B5D3B] dark:text-emerald-400" aria-hidden="true" />
              <span>{currentLang === 'en' ? 'Open Analytics' : 'অ্যানালিটিক্স দেখুন'}</span>
              <ArrowUpRight size={13} aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>

      {/* Pending Teacher Leaves Action Bar (only when pending requests exist) */}
      {pendingLeaves.length > 0 && (
        <div className="rounded-2xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/90 dark:border-amber-800/60 p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-3">
            <div className="size-9 rounded-xl bg-amber-600 text-white flex items-center justify-center shrink-0">
              <Send size={16} aria-hidden="true" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <StatusPill tone="warning">
                  {currentLang === 'en' ? 'Action Required' : 'অনুমোদন প্রয়োজন'}
                </StatusPill>
                <span className="text-xs font-extrabold text-amber-900 dark:text-amber-300 leading-[1.5]">
                  {currentLang === 'en'
                    ? `${pendingLeaves.length} Pending Teacher Leave Applications`
                    : `${fmt(pendingLeaves.length)}টি শিক্ষকের ছুটির আবেদন বিবেচনাধীন`}
                </span>
              </div>
              <p className="text-xs text-slate-700 dark:text-slate-300 mt-0.5 leading-[1.55]">
                {pendingLeaves
                  .slice(0, 2)
                  .map(
                    (l) =>
                      `${l.teacherName} (${l.totalDays} দিন - ${LEAVE_TYPE_LABELS[l.leaveType] || l.leaveType})`,
                  )
                  .join(' • ')}
                {pendingLeaves.length > 2 ? ` এবং আরও ${fmt(pendingLeaves.length - 2)} জন` : ''}
              </p>
            </div>
          </div>

          <Link
            href="/dashboard/leaves"
            className="min-h-[44px] sm:min-h-[38px] px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 shrink-0 self-start md:self-auto transition"
          >
            <span>{currentLang === 'en' ? 'Review Now' : 'আবেদন দেখুন'}</span>
            <ArrowRight size={14} aria-hidden="true" />
          </Link>
        </div>
      )}

      {/* 1. FOUR GLANCE-TO-DECISION EXECUTIVE KPI CARDS (Soft Neutral Surfaces) */}
      <section
        aria-label={
          currentLang === 'en' ? 'Primary Key Performance Indicators' : 'প্রধান প্রাতিষ্ঠানিক সূচক'
        }
        className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4"
      >
        {/* KPI 1: Total Students (Reconciles Active vs Total/TC transparently) */}
        <Link
          href="/dashboard/students"
          className="group bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/85 dark:border-slate-800 hover:border-[#0B5D3B]/45 dark:hover:border-emerald-500/50 p-4 sm:p-5 shadow-2xs hover:shadow-sm transition-all flex flex-col justify-between gap-3.5"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <span className="text-xs font-bold text-slate-600 dark:text-slate-400">
                {currentLang === 'en' ? 'Total Students' : 'মোট শিক্ষার্থী'}
              </span>
              <div className="mt-1 flex items-baseline gap-1.5 flex-wrap">
                <span className="text-3xl font-black text-slate-900 dark:text-white tabular-nums tracking-tight">
                  {fmt(grandTotalStudents)}
                </span>
                <span className="text-xs font-bold text-slate-600 dark:text-slate-400">
                  {currentLang === 'en' ? 'active' : 'সক্রিয়'}
                </span>
              </div>
              {archivedOrTcCount > 0 && (
                <span className="mt-1 inline-block text-[11px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums leading-[1.4]">
                  {currentLang === 'en'
                    ? `+${archivedOrTcCount} TC / archived (${totalAllStudentRecords} total)`
                    : `+${fmt(archivedOrTcCount)} টিসি/আর্কাইভ (মোট ${fmt(totalAllStudentRecords)})`}
                </span>
              )}
            </div>
            <div className="size-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-[#0B5D3B] dark:text-emerald-400 border border-emerald-200/60 dark:border-emerald-900/50 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
              <Users size={19} aria-hidden="true" />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex">
              <div className="h-full bg-[#0B5D3B]" style={{ width: `${maleRatioPct}%` }} />
              <div
                className="h-full bg-[#F4B400]"
                style={{ width: `${grandTotalStudents > 0 ? 100 - maleRatioPct : 0}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] font-bold text-slate-600 dark:text-slate-400">
              <span>
                {currentLang === 'en' ? 'Boys' : 'ছাত্র'}:{' '}
                <strong className="text-slate-900 dark:text-slate-100 tabular-nums">
                  {fmt(grandTotalMale)}
                </strong>
              </span>
              <span>
                {currentLang === 'en' ? 'Girls' : 'ছাত্রী'}:{' '}
                <strong className="text-slate-900 dark:text-slate-100 tabular-nums">
                  {fmt(grandTotalFemale)}
                </strong>
              </span>
            </div>
          </div>
        </Link>

        {/* KPI 2: Today's Live Attendance */}
        <Link
          href="/dashboard/academic/attendance"
          className="group bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/85 dark:border-slate-800 hover:border-[#0B5D3B]/45 dark:hover:border-emerald-500/50 p-4 sm:p-5 shadow-2xs hover:shadow-sm transition-all flex flex-col justify-between gap-3.5"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="text-xs font-bold text-slate-600 dark:text-slate-400">
                {currentLang === 'en' ? "Today's Attendance" : 'আজকের উপস্থিতি'}
              </span>
              <div className="mt-1 flex items-center gap-2 flex-wrap">
                <span className="text-3xl font-black text-slate-900 dark:text-white tabular-nums tracking-tight">
                  {fmt(overallAttRate)}%
                </span>
                <StatusPill
                  tone={
                    takenClassesCount === 0
                      ? 'warning'
                      : overallAttRate >= 80
                        ? 'success'
                        : overallAttRate >= 60
                          ? 'warning'
                          : 'danger'
                  }
                >
                  {takenClassesCount === 0
                    ? currentLang === 'en'
                      ? 'Pending'
                      : 'বাকি'
                    : `${fmt(takenClassesCount)}/${fmt(classAttendanceList.length)} ${currentLang === 'en' ? 'Classes' : 'শ্রেণি'}`}
                </StatusPill>
              </div>
            </div>
            <div className="size-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-[#0B5D3B] dark:text-emerald-400 border border-emerald-200/60 dark:border-emerald-900/50 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
              <UserCheck size={19} aria-hidden="true" />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-[#0B5D3B] dark:bg-emerald-500 transition-all duration-500"
                style={{ width: `${Math.min(100, Math.max(0, overallAttRate))}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] font-bold text-slate-600 dark:text-slate-400">
              <span>
                {currentLang === 'en' ? 'Present' : 'উপস্থিত'}:{' '}
                <strong className="text-[#0B5D3B] dark:text-emerald-400 tabular-nums">
                  {fmt(grandTotalPresent)}
                </strong>
              </span>
              <span>
                {currentLang === 'en' ? 'Absent' : 'অনুপস্থিত'}:{' '}
                <strong className="text-rose-700 dark:text-rose-400 tabular-nums">
                  {fmt(grandTotalAbsent)}
                </strong>
              </span>
            </div>
          </div>
        </Link>

        {/* KPI 3: Total Fee Collected + Collection Rate % Progress Bar + Dues */}
        <Link
          href="/dashboard/finance"
          className="group bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/85 dark:border-slate-800 hover:border-[#0B5D3B]/45 dark:hover:border-emerald-500/50 p-4 sm:p-5 shadow-2xs hover:shadow-sm transition-all flex flex-col justify-between gap-3.5"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-xs font-bold text-slate-600 dark:text-slate-400">
                  {currentLang === 'en' ? 'Total Fee Collected' : 'মোট ফি আদায়'}
                </span>
                <StatusPill
                  tone={
                    feeMetrics.collectionRatePct >= 75
                      ? 'success'
                      : feeMetrics.collectionRatePct >= 30
                        ? 'warning'
                        : 'danger'
                  }
                  className="tabular-nums"
                >
                  {fmt(feeMetrics.collectionRatePct)}%
                </StatusPill>
              </div>
              <div className="mt-1 flex items-baseline gap-1.5 flex-wrap">
                <span className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white tabular-nums tracking-tight truncate">
                  {formatBdtCurrency(feeStats?.totalCollectedAll || 0, currentLang)}
                </span>
              </div>
            </div>
            <div className="size-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-[#0B5D3B] dark:text-emerald-400 border border-emerald-200/60 dark:border-emerald-900/50 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
              <Wallet size={19} aria-hidden="true" />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="w-full h-1.5 rounded-full bg-rose-100 dark:bg-rose-950/60 overflow-hidden">
              <div
                className="h-full bg-[#0B5D3B] dark:bg-emerald-500 transition-all duration-500"
                style={{ width: `${feeMetrics.collectionRatePct}%` }}
              />
            </div>
            <div className="flex items-center justify-between gap-2 text-[11px] font-bold">
              <span className="text-[#0B5D3B] dark:text-emerald-400 tabular-nums truncate">
                {currentLang === 'en' ? 'Today' : 'আজ'}:{' '}
                {formatBdtCurrency(feeStats?.todayCollected || 0, currentLang)}
              </span>
              <span className="text-slate-600 dark:text-slate-400 tabular-nums truncate">
                {currentLang === 'en' ? 'Due' : 'বকেয়া'}:{' '}
                <strong className="text-rose-700 dark:text-rose-400">
                  {formatBdtCurrency(feeStats?.totalDueAll || 0, currentLang)}
                </strong>
                {studentsWithDueCount > 0 && (
                  <span className="text-slate-500 dark:text-slate-400 font-semibold ml-1">
                    ({fmt(studentsWithDueCount)})
                  </span>
                )}
              </span>
            </div>
          </div>
        </Link>

        {/* KPI 4: Teachers & Staff */}
        <Link
          href="/dashboard/teacher"
          className="group bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/85 dark:border-slate-800 hover:border-[#0B5D3B]/45 dark:hover:border-emerald-500/50 p-4 sm:p-5 shadow-2xs hover:shadow-sm transition-all flex flex-col justify-between gap-3.5"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="text-xs font-bold text-slate-600 dark:text-slate-400">
                {currentLang === 'en' ? 'Teachers & Staff' : 'শিক্ষক ও কর্মকর্তা'}
              </span>
              <div className="mt-1 flex items-baseline gap-1.5">
                <span className="text-3xl font-black text-slate-900 dark:text-white tabular-nums tracking-tight">
                  {fmt(teacherCount)}
                </span>
                <span className="text-xs font-bold text-slate-600 dark:text-slate-400">
                  {currentLang === 'en' ? 'active' : 'জন'}
                </span>
              </div>
            </div>
            <div className="size-10 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200/60 dark:border-amber-900/50 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
              <School size={19} aria-hidden="true" />
            </div>
          </div>

          <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 text-[11px] font-bold">
            <StatusPill tone={pendingLeaves.length > 0 ? 'warning' : 'success'}>
              {pendingLeaves.length > 0
                ? `${fmt(pendingLeaves.length)} ${currentLang === 'en' ? 'Leave Req.' : 'ছুটির আবেদন'}`
                : currentLang === 'en'
                  ? 'No Pending Leaves'
                  : 'ছুটি ক্লিয়ার'}
            </StatusPill>
            <span className="text-slate-600 dark:text-slate-400">
              {currentLang === 'en' ? 'Notices' : 'নোটিশ'}:{' '}
              <strong className="text-slate-900 dark:text-slate-100 tabular-nums">
                {fmt(notices.length)}
              </strong>
            </span>
          </div>
        </Link>
      </section>

      {/* 2. COMPACT QUICK ACTIONS BAR (6 Cards) */}
      <QuickActionHub lang={currentLang} pendingLeavesCount={pendingLeaves.length} />

      {/* 3. OPERATIONAL BENTO: LIVE ATTENDANCE MONITOR (8) + NOTICE BOARD (4) */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <div className="xl:col-span-8 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-2">
              <UserCheck size={16} className="text-[#0B5D3B] dark:text-emerald-400" aria-hidden="true" />
              <h2 className="font-black text-sm text-slate-900 dark:text-slate-100 leading-[1.45]">
                {currentLang === 'en' ? 'Live Attendance Monitor' : 'আজকের হাজিরা মনিটর'}
              </h2>
            </div>

            <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200/80 dark:border-slate-700 text-xs font-bold">
              <button
                type="button"
                onClick={() => setAttendanceView('live')}
                className={`px-2.5 py-1 rounded-lg transition flex items-center gap-1.5 cursor-pointer ${
                  attendanceView === 'live'
                    ? 'bg-white dark:bg-slate-900 text-[#0B5D3B] dark:text-emerald-400 shadow-2xs font-black'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <UserCheck size={13} aria-hidden="true" />
                <span>{currentLang === 'en' ? 'Live' : 'লাইভ'}</span>
              </button>
              <button
                type="button"
                onClick={() => setAttendanceView('monthly')}
                className={`px-2.5 py-1 rounded-lg transition flex items-center gap-1.5 cursor-pointer ${
                  attendanceView === 'monthly'
                    ? 'bg-white dark:bg-slate-900 text-[#0B5D3B] dark:text-emerald-400 shadow-2xs font-black'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <BarChart3 size={13} aria-hidden="true" />
                <span>{currentLang === 'en' ? 'Monthly' : 'মাসিক'}</span>
              </button>
              <button
                type="button"
                onClick={() => setAttendanceView('table')}
                className={`px-2.5 py-1 rounded-lg transition flex items-center gap-1.5 cursor-pointer ${
                  attendanceView === 'table'
                    ? 'bg-white dark:bg-slate-900 text-[#0B5D3B] dark:text-emerald-400 shadow-2xs font-black'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <TableIcon size={13} aria-hidden="true" />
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
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/85 dark:border-slate-800 shadow-2xs overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-extrabold uppercase text-[11px] tracking-wider">
                      <th className="py-3 px-4 text-slate-700 dark:text-slate-200">
                        {currentLang === 'en' ? 'Class' : 'শ্রেণি'}
                      </th>
                      <th className="py-3 px-3 text-center">
                        {currentLang === 'en' ? 'Total' : 'মোট'}
                      </th>
                      <th className="py-3 px-3 text-center text-[#0B5D3B] dark:text-emerald-400">
                        {currentLang === 'en' ? 'Present' : 'উপস্থিত'}
                      </th>
                      <th className="py-3 px-3 text-center text-rose-700 dark:text-rose-400">
                        {currentLang === 'en' ? 'Absent' : 'অনুপস্থিত'}
                      </th>
                      <th className="py-3 px-3 text-center">
                        {currentLang === 'en' ? 'Rate' : 'হার'}
                      </th>
                      <th className="py-3 px-4 text-right">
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
                          {fmt(row.total)}
                        </td>
                        <td className="py-3 px-3 text-center tabular-nums font-black text-[#0B5D3B] dark:text-emerald-400">
                          {row.isTaken ? fmt(row.present) : '—'}
                        </td>
                        <td className="py-3 px-3 text-center tabular-nums font-black text-rose-700 dark:text-rose-400">
                          {row.isTaken ? fmt(row.absent) : '—'}
                        </td>
                        <td className="py-3 px-3 text-center">
                          {row.isTaken ? (
                            <StatusPill tone={row.rate >= 80 ? 'success' : 'warning'} className="tabular-nums">
                              {fmt(row.rate)}%
                            </StatusPill>
                          ) : (
                            <StatusPill tone="warning">
                              <Clock size={10} aria-hidden="true" />
                              {currentLang === 'en' ? 'Pending' : 'বাকি'}
                            </StatusPill>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <Link
                            href={`/dashboard/academic/attendance?grade=${row.gradeKey}`}
                            className={`inline-flex items-center gap-1 px-3 py-1 rounded-lg text-[11px] font-bold transition ${
                              row.isTaken
                                ? 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200'
                                : 'bg-[#0B5D3B] hover:bg-[#08492e] text-white'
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
                            <ArrowUpRight size={12} aria-hidden="true" />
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
                      <td className="py-3 px-3 text-center tabular-nums">{fmt(grandTotalAttStudents)}</td>
                      <td className="py-3 px-3 text-center tabular-nums text-[#0B5D3B] dark:text-emerald-400">
                        {fmt(grandTotalPresent)}
                      </td>
                      <td className="py-3 px-3 text-center tabular-nums text-rose-700 dark:text-rose-400">
                        {fmt(grandTotalAbsent)}
                      </td>
                      <td className="py-3 px-3 text-center">
                        <span className="px-2.5 py-0.5 rounded-full bg-[#0B5D3B] text-white tabular-nums text-[11px]">
                          {fmt(overallAttRate)}%
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right text-[11px] text-[#0B5D3B] dark:text-emerald-400">
                        <span className="inline-flex items-center gap-1">
                          <CheckCircle2 size={12} aria-hidden="true" /> {fmt(takenClassesCount)}/
                          {fmt(classAttendanceList.length)}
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
        <div className="xl:col-span-4 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-2">
              <Bell size={16} className="text-amber-600 dark:text-amber-400" aria-hidden="true" />
              <h2 className="font-black text-sm text-slate-900 dark:text-slate-100 leading-[1.45]">
                {currentLang === 'en' ? 'Notice Board' : 'নোটিশ বোর্ড'}
              </h2>
            </div>
            <Link
              href="/dashboard/notices"
              className="text-xs font-extrabold text-[#0B5D3B] dark:text-emerald-400 hover:underline inline-flex items-center gap-0.5"
            >
              <span>{currentLang === 'en' ? 'All' : 'সব দেখুন'}</span>
              <ArrowUpRight size={13} aria-hidden="true" />
            </Link>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/85 dark:border-slate-800 p-4 sm:p-5 shadow-2xs flex flex-col gap-3">
            {sortedNotices.length === 0 ? (
              <div className="py-8 px-4 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-dashed border-slate-200 dark:border-slate-800 text-center flex flex-col items-center gap-2.5">
                <div className="size-10 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 flex items-center justify-center">
                  <Bell size={18} aria-hidden="true" />
                </div>
                <div>
                  <p className="text-xs font-extrabold text-slate-700 dark:text-slate-300">
                    {currentLang === 'en' ? 'No Active Notices' : 'কোনো সক্রিয় নোটিশ নেই'}
                  </p>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 leading-[1.55]">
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
                  <ArrowRight size={12} aria-hidden="true" />
                </Link>
              </div>
            ) : (
              <div className="flex flex-col gap-2.5">
                {sortedNotices.slice(0, 4).map((notice) => (
                  <Link
                    key={notice.id}
                    href="/dashboard/notices"
                    className="block p-3 rounded-xl bg-slate-50/70 dark:bg-slate-950/50 hover:bg-emerald-50/50 dark:hover:bg-slate-800/70 border border-slate-200/70 dark:border-slate-800 transition flex flex-col gap-1"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                        {notice.isPinned && (
                          <Pin
                            size={11}
                            className="text-[#0B5D3B] dark:text-emerald-400 shrink-0"
                            aria-hidden="true"
                          />
                        )}
                        <h3 className="text-xs font-extrabold text-slate-900 dark:text-white line-clamp-1 leading-[1.5]">
                          {notice.title}
                        </h3>
                        {notice.priority === 'urgent' && (
                          <StatusPill tone="danger">
                            {currentLang === 'en' ? 'Urgent' : 'জরুরি'}
                          </StatusPill>
                        )}
                      </div>
                      <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 shrink-0 tabular-nums">
                        {new Date(notice.publishedAt).toLocaleDateString(
                          currentLang === 'en' ? 'en-GB' : 'bn-BD',
                          { timeZone: 'Asia/Dhaka' },
                        )}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 line-clamp-2 leading-[1.6]">
                      {notice.content}
                    </p>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 4. UNIFIED 4-TAB ANALYTICS HUB (#analytics-hub — replaces Sidebar Analytics & bottom duplicate) */}
      <div className="cv-auto">
        <DashboardAnalyticsHub
          allStudents={allStudents}
          exams={exams}
          lang={currentLang}
          activeTab={analyticsTab}
          onChangeTab={handleChangeAnalyticsTab}
          gradeSnapshot={gradeSnapshot}
          isLoadingHeavy={heavyStatsLoading}
          feeStats={feeStats}
          studentsWithDueCount={studentsWithDueCount}
          todayRatesByGrade={todayRatesByGrade}
          onSelectGradeBar={handleSelectGradeBar}
          onOpenAskAi={handleOpenAskAi}
        />
      </div>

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
        <div className="p-8 text-center text-slate-500 font-bold">
          ড্যাশবোর্ড লোড হচ্ছে...
        </div>
      }
    >
      <UnifiedDashboardContent />
    </Suspense>
  );
}

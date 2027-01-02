'use client';

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  CalendarCheck2,
  Download,
  Grid3X3,
  LayoutGrid,
  Phone,
  RotateCcw,
  SlidersHorizontal,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import type { Student } from '@/services/studentService';
import type { ExamItem } from '@/services/examService';
import type { AppLanguage } from '@/services/languageService';
import type { FeeCollectionStats } from '@/services/financeService';
import { getActiveCurriculumSubjects } from '@/lib/curriculumUtils';
import { getUniversalStudentMark } from '@/lib/markStorageUtils';
import { calculateGradeAndPoint } from '@/services/resultService';
import { localDateKey } from '@/lib/dateUtils';
import { toBanglaDigits } from '@/lib/academicSessionUtils';
import {
  buildClassDemographics,
  buildGroupStreams,
  buildMonthlyAttendanceItems,
  filterAnalyticsStudents,
  getDashboardClassOrder,
  getGenderBucket,
  getReligionBucket,
  matchesGrade,
  resolveActiveSessionYear,
  resolveAvailableAnalyticsSessions,
} from '@/lib/dashboardAnalyticsUtils';
import {
  type AnalyticsDateRange,
  type AnalyticsHubTab,
  type ExamGradeDistributionSnapshot,
  EMPTY_GRADE_SNAPSHOT,
  buildAnalyticsHubCsv,
  buildAttendanceHeatmapAndChronicFlags,
  buildEarlyWarningItems,
  buildSubjectCohortMatrix,
  computeExamGradeDistributionSnapshot,
  computeFeeCollectionMetrics,
  formatBdtCurrency,
  triggerCsvDownload,
} from '@/lib/analyticsHubUtils';
import {
  DashboardCard,
  DashboardSkeleton,
  DashboardTabs,
  StatusPill,
} from '@/components/ui/DashboardPrimitives';
import GradeDistributionChart from '@/components/dashboard/GradeDistributionChart';
import type { SubjectHeatmapCell } from '@/components/dashboard/SubjectPerformanceHeatmap';

const ChartChunkFallback = () => (
  <DashboardCard className="p-5 flex flex-col gap-3">
    <DashboardSkeleton className="h-5 w-44" />
    <DashboardSkeleton className="h-44 w-full" />
  </DashboardCard>
);

const SubjectPerformanceHeatmap = dynamic(
  () => import('@/components/dashboard/SubjectPerformanceHeatmap'),
  { ssr: false, loading: ChartChunkFallback },
);
const MonthlyAttendanceChart = dynamic(
  () => import('@/components/dashboard/MonthlyAttendanceChart'),
  { ssr: false, loading: ChartChunkFallback },
);
const DemographicsDonutChart = dynamic(
  () => import('@/components/dashboard/DemographicsDonutChart'),
  { ssr: false, loading: ChartChunkFallback },
);
const ClassEnrollmentChart = dynamic(
  () => import('@/components/dashboard/ClassEnrollmentChart'),
  { ssr: false, loading: ChartChunkFallback },
);

interface DashboardAnalyticsHubProps {
  allStudents: Student[];
  exams: ExamItem[];
  lang: AppLanguage;
  activeTab: AnalyticsHubTab;
  onChangeTab: (tab: AnalyticsHubTab) => void;
  isLoadingHeavy: boolean;
  feeStats: FeeCollectionStats | null;
  studentsWithDueCount: number;
  todayRatesByGrade: Record<string, number>;
}

const GRADE_OPTIONS = [
  { value: 'all', bn: 'সকল শ্রেণি', en: 'All Classes' },
  { value: '6th', bn: '৬ষ্ঠ শ্রেণি', en: 'Class 6' },
  { value: '7th', bn: '৭ম শ্রেণি', en: 'Class 7' },
  { value: '8th', bn: '৮ম শ্রেণি', en: 'Class 8' },
  { value: '9th', bn: '৯ম শ্রেণি', en: 'Class 9' },
  { value: '10th', bn: '১০ম শ্রেণি', en: 'Class 10' },
];

const DATE_RANGE_OPTIONS: { value: AnalyticsDateRange; bn: string; en: string }[] = [
  { value: '7d', bn: 'গত ৭ দিন', en: 'Last 7 Days' },
  { value: '30d', bn: 'গত ৩০ দিন', en: 'Last 30 Days' },
  { value: 'this_month', bn: 'চলতি মাস', en: 'This Month' },
  { value: 'all', bn: 'সকল তারিখ', en: 'All Dates' },
];

function getHeatmapCellTone(rate: number): string {
  if (rate >= 80) {
    return 'bg-emerald-100 text-[#0B5D3B] border-emerald-200 dark:bg-emerald-950/70 dark:text-emerald-300 dark:border-emerald-800/70';
  }
  if (rate >= 60) {
    return 'bg-amber-100 text-amber-900 border-amber-200 dark:bg-amber-950/70 dark:text-amber-300 dark:border-amber-800/70';
  }
  return 'bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-950/70 dark:text-rose-300 dark:border-rose-800/70';
}

export default function DashboardAnalyticsHub({
  allStudents,
  exams,
  lang,
  activeTab,
  onChangeTab,
  isLoadingHeavy,
  feeStats,
  studentsWithDueCount,
  todayRatesByGrade,
}: DashboardAnalyticsHubProps) {
  const isBn = lang === 'bn';
  const fmt = (n: number | string) => (isBn ? toBanglaDigits(n) : String(n));

  const activeSessionYear = useMemo(() => resolveActiveSessionYear(), []);
  const [selectedSession, setSelectedSession] = useState<string>(activeSessionYear);
  const [selectedGrade, setSelectedGrade] = useState<string>('all');
  const [selectedSection, setSelectedSection] = useState<string>('all');
  const [selectedExam, setSelectedExam] = useState<string>('');
  const [dateRange, setDateRange] = useState<AnalyticsDateRange>('30d');
  const [hubError, setHubError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState<number>(0);
  const [gradeSnapshot, setGradeSnapshot] =
    useState<ExamGradeDistributionSnapshot>(EMPTY_GRADE_SNAPSHOT);
  const [gradeComputed, setGradeComputed] = useState<boolean>(false);
  const [gradeComputing, setGradeComputing] = useState<boolean>(false);
  // Defer heavy localStorage attendance scans until Analytics Hub enters viewport or Attendance tab is opened
  const hubSectionRef = useRef<HTMLElement | null>(null);
  const [isHubVisible, setIsHubVisible] = useState<boolean>(false);

  useEffect(() => {
    if (activeTab === 'attendance' || isHubVisible) {
      if (!isHubVisible) setIsHubVisible(true);
      return;
    }
    if (typeof window === 'undefined' || typeof IntersectionObserver === 'undefined') {
      setIsHubVisible(true);
      return;
    }
    const el = hubSectionRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setIsHubVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '120px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [activeTab, isHubVisible]);

  const effectiveExam = selectedExam || exams[0]?.title || '';

  const classSelectId = useId();
  const sectionSelectId = useId();
  const sessionSelectId = useId();
  const examSelectId = useId();
  const dateRangeSelectId = useId();

  const availableSessions = useMemo(
    () => resolveAvailableAnalyticsSessions(allStudents, activeSessionYear),
    [allStudents, activeSessionYear],
  );

  const availableSections = useMemo(() => {
    const set = new Set<string>();
    for (const st of allStudents) {
      if (selectedGrade !== 'all' && !matchesGrade(st, selectedGrade)) continue;
      const sec = (st.section || st.branch || '').trim();
      if (sec) set.add(sec);
    }
    return Array.from(set).sort();
  }, [allStudents, selectedGrade]);

  const filteredStudents = useMemo(
    () =>
      filterAnalyticsStudents(allStudents, {
        session: selectedSession,
        activeSessionYear,
        grade: selectedGrade,
        section: selectedSection,
        includeTc: false,
      }),
    [allStudents, selectedSession, activeSessionYear, selectedGrade, selectedSection],
  );

  const classOrder = useMemo(() => getDashboardClassOrder(lang), [lang]);
  const visibleClassOrder = useMemo(
    () => (selectedGrade === 'all' ? classOrder : classOrder.filter((c) => c.key === selectedGrade)),
    [classOrder, selectedGrade],
  );

  const demographics = useMemo(
    () => buildClassDemographics(filteredStudents, visibleClassOrder),
    [filteredStudents, visibleClassOrder],
  );

  const groupStats = useMemo(
    () => buildGroupStreams(filteredStudents, lang),
    [filteredStudents, lang],
  );

  const genderAndReligion = useMemo(() => {
    let male = 0;
    let female = 0;
    let muslim = 0;
    let hindu = 0;
    let buddhist = 0;
    let christian = 0;
    let other = 0;
    let unspecifiedReligion = 0;
    for (const st of filteredStudents) {
      const g = getGenderBucket(st);
      if (g === 'male') male++;
      else if (g === 'female') female++;
      const r = getReligionBucket(st);
      if (r === 'muslim') muslim++;
      else if (r === 'hindu') hindu++;
      else if (r === 'buddhist') buddhist++;
      else if (r === 'christian') christian++;
      else if (r === 'other') other++;
      else unspecifiedReligion++;
    }
    return {
      male,
      female,
      unspecifiedGender: Math.max(0, filteredStudents.length - male - female),
      muslim,
      hindu,
      buddhist,
      christian,
      other,
      unspecifiedReligion,
    };
  }, [filteredStudents]);

  const todayStr = localDateKey();

  const monthlyAttendance = useMemo(() => {
    if (isLoadingHeavy || (!isHubVisible && activeTab !== 'attendance')) return [];
    try {
      return buildMonthlyAttendanceItems({
        todayStr,
        classOrder: visibleClassOrder,
        demographics,
        todayRatesByGrade,
      });
    } catch {
      return [];
    }
  }, [isLoadingHeavy, isHubVisible, activeTab, todayStr, visibleClassOrder, demographics, todayRatesByGrade]);

  const attendanceHeatmap = useMemo(() => {
    if (isLoadingHeavy || (!isHubVisible && activeTab !== 'attendance')) {
      return { dates: [], cellsByDateGrade: {}, chronicAbsentees: [], totalRecordsScanned: 0 };
    }
    try {
      const allowed = new Set(filteredStudents.map((s) => s.id));
      return buildAttendanceHeatmapAndChronicFlags({
        allowedStudentIds: allowed,
        dateRange,
        todayStr,
      });
    } catch {
      return { dates: [], cellsByDateGrade: {}, chronicAbsentees: [], totalRecordsScanned: 0 };
    }
  }, [isLoadingHeavy, isHubVisible, activeTab, filteredStudents, dateRange, todayStr]);

  // Compute Subject Performance rows ONLY when Subject tab is active (keeps initial load fast!)
  const subjectRows: SubjectHeatmapCell[] = useMemo(() => {
    if (isLoadingHeavy || activeTab !== 'subject' || !effectiveExam) return [];
    try {
      const rows: SubjectHeatmapCell[] = [];
      for (const gObj of visibleClassOrder) {
        const gKey = gObj.key;
        const gStudents = filteredStudents.filter((s) => matchesGrade(s, gKey));
        if (gStudents.length === 0) continue;

        const subjectMap = new Map<string, { name: string; code: string; fullMarks: number }>();
        const groupsToScan =
          gKey === '9th' || gKey === '10th'
            ? ['বিজ্ঞান', 'মানবিক', 'ব্যবসায় শিক্ষা']
            : ['সাধারণ'];

        for (const grp of groupsToScan) {
          for (const sub of getActiveCurriculumSubjects(gKey, grp)) {
            if (!subjectMap.has(sub.name)) {
              subjectMap.set(sub.name, {
                name: sub.name,
                code: sub.code,
                fullMarks: sub.fullMarks || 100,
              });
            }
          }
        }

        for (const sub of subjectMap.values()) {
          let assessed = 0;
          let passed = 0;
          let failed = 0;
          let sumTotal = 0;

          for (const st of gStudents) {
            const m = getUniversalStudentMark({
              exam: effectiveExam,
              grade: gKey,
              branch: st.section || st.branch || 'A',
              group: st.group,
              subjectCodeOrName: sub.name,
              studentRoll: st.roll,
              studentId: st.id,
              studentName: st.name,
            });
            if (!m.hasMarks) continue;
            assessed++;
            sumTotal += m.total;
            const res = calculateGradeAndPoint(m.total, sub.fullMarks || 100);
            if (res.letterGrade === 'F' || res.gradePoint <= 0) failed++;
            else passed++;
          }

          if (assessed > 0) {
            rows.push({
              gradeKey: gKey,
              gradeLabel: gObj.shortLabel,
              subjectName: sub.name,
              assessedCount: assessed,
              passCount: passed,
              failCount: failed,
              passRate: Math.round((passed / assessed) * 100),
              avgMarks: Math.round(sumTotal / assessed),
            });
          }
        }
      }
      return rows;
    } catch {
      return [];
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoadingHeavy, activeTab, effectiveExam, visibleClassOrder, filteredStudents, retryNonce]);

  const cohortMatrix = useMemo(
    () => buildSubjectCohortMatrix(subjectRows, visibleClassOrder),
    [subjectRows, visibleClassOrder],
  );

  const feeMetrics = useMemo(
    () =>
      computeFeeCollectionMetrics(
        feeStats?.totalCollectedAll || 0,
        feeStats?.totalDueAll || 0,
      ),
    [feeStats],
  );

  const earlyWarnings = useMemo(() => {
    const lowAttendanceClasses = monthlyAttendance
      .filter((a) => a.attendanceRate > 0 && a.attendanceRate < 80)
      .sort((a, b) => a.attendanceRate - b.attendanceRate)
      .map((a) => ({ gradeLabel: a.gradeLabel, rate: a.attendanceRate }));

    return buildEarlyWarningItems({
      lang,
      failedStudentsCount: gradeSnapshot.failed,
      appearedCount: gradeSnapshot.appeared,
      lowAttendanceClasses,
      chronicAbsentCount: attendanceHeatmap.chronicAbsentees.length,
      totalDue: feeStats?.totalDueAll || 0,
      studentsWithDueCount,
    });
  }, [
    lang,
    monthlyAttendance,
    gradeSnapshot.failed,
    gradeSnapshot.appeared,
    attendanceHeatmap.chronicAbsentees.length,
    feeStats?.totalDueAll,
    studentsWithDueCount,
  ]);

  const sectionBreakdown = useMemo(() => {
    const counts = new Map<string, { label: string; count: number }>();
    for (const st of filteredStudents) {
      const gLabel =
        classOrder.find((c) => matchesGrade(st, c.key))?.shortLabel || st.grade || '—';
      const sec = (st.section || st.branch || 'A').trim();
      const key = `${gLabel}::${sec}`;
      const cur = counts.get(key) || { label: `${gLabel} (${sec})`, count: 0 };
      cur.count++;
      counts.set(key, cur);
    }
    return Array.from(counts.values()).sort((a, b) => b.count - a.count);
  }, [filteredStudents, classOrder]);

  const activeFilterCount =
    (selectedGrade !== 'all' ? 1 : 0) +
    (selectedSection !== 'all' ? 1 : 0) +
    (selectedSession !== activeSessionYear ? 1 : 0) +
    (dateRange !== '30d' ? 1 : 0);

  const handleComputeGradeSnapshot = useCallback(() => {
    setGradeComputing(true);
    setHubError(null);
    setTimeout(() => {
      try {
        const next = computeExamGradeDistributionSnapshot(
          filteredStudents,
          effectiveExam,
        );
        setGradeSnapshot(next);
        setGradeComputed(true);
      } catch {
        setHubError(
          isBn
            ? 'গ্রেড বিভাজন হিসাব করতে সমস্যা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।'
            : 'Failed to compute grade distribution. Please try again.',
        );
      } finally {
        setGradeComputing(false);
      }
    }, 0);
  }, [filteredStudents, effectiveExam, isBn]);

  const handleResetFilters = () => {
    setSelectedGrade('all');
    setSelectedSection('all');
    setSelectedSession(activeSessionYear);
    setDateRange('30d');
    if (exams.length > 0) setSelectedExam(exams[0].title);
    setGradeComputed(false);
  };

  const handleExportCsv = () => {
    try {
      setHubError(null);
      const { filename, csv } = buildAnalyticsHubCsv({
        tab: activeTab,
        lang,
        subjectRows,
        attendanceItems: monthlyAttendance,
        demographics,
        groupStats,
      });
      triggerCsvDownload(filename, csv);
    } catch {
      setHubError(
        isBn
          ? 'CSV এক্সপোর্ট করতে সমস্যা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।'
          : 'Failed to export CSV. Please try again.',
      );
    }
  };

  const tabs: {
    id: AnalyticsHubTab;
    label: string;
    icon: React.ReactNode;
    badge?: string | number;
  }[] = [
    {
      id: 'overview',
      label: isBn ? 'অ্যানালিটিক্স ওভারভিউ' : 'Analytics Overview',
      icon: <LayoutGrid size={14} aria-hidden="true" />,
    },
    {
      id: 'subject',
      label: isBn ? 'বিষয়ভিত্তিক পারফরম্যান্স' : 'Subject Performance',
      icon: <TrendingUp size={14} aria-hidden="true" />,
    },
    {
      id: 'attendance',
      label: isBn ? 'উপস্থিতি বিশ্লেষণ' : 'Attendance Analysis',
      icon: <CalendarCheck2 size={14} aria-hidden="true" />,
      badge:
        attendanceHeatmap.chronicAbsentees.length > 0
          ? fmt(attendanceHeatmap.chronicAbsentees.length)
          : undefined,
    },
    {
      id: 'streams',
      label: isBn ? 'শিক্ষার্থী ও বিভাগ' : 'Students & Streams',
      icon: <Users size={14} aria-hidden="true" />,
      badge: fmt(filteredStudents.length),
    },
  ];

  return (
    <section
      ref={hubSectionRef}
      id="analytics-hub"
      aria-label={isBn ? 'অ্যানালিটিক্স হাব' : 'Analytics Hub'}
      className="scroll-mt-20 flex flex-col gap-4"
    >
      {/* Hub Header + 4-Tab Bar + Common Global Filter Bar */}
      <DashboardCard className="p-4 sm:p-5 flex flex-col gap-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="size-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/70 dark:border-emerald-800/60 text-[#0B5D3B] dark:text-emerald-400 flex items-center justify-center shrink-0">
              <BarChart3 size={19} aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base font-black text-slate-900 dark:text-white tracking-tight leading-[1.45]">
                  {isBn ? 'অ্যানালিটিক্স হাব' : 'Analytics Hub'}
                </h2>
                <StatusPill tone="success">
                  {isBn
                    ? `${fmt(filteredStudents.length)} সক্রিয় শিক্ষার্থী`
                    : `${filteredStudents.length} active students`}
                </StatusPill>
              </div>
              <p className="text-xs font-medium text-slate-600 dark:text-slate-400 leading-[1.6] mt-0.5">
                {isBn
                  ? 'ফলাফল, বিষয় হিটম্যাপ, উপস্থিতি বিশ্লেষণ ও বিভাগ বণ্টন — সব এক জায়গায়'
                  : 'Unified overview, subject cohort heatmap, attendance flags & student streams'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap shrink-0 print:hidden">
            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw size={13} aria-hidden="true" />
                <span>{isBn ? 'রিসেট' : 'Reset'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleExportCsv}
              className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-[#0B5D3B] hover:bg-[#08492e] text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-2xs transition cursor-pointer"
            >
              <Download size={14} aria-hidden="true" />
              <span>{isBn ? 'CSV এক্সপোর্ট' : 'CSV Export'}</span>
            </button>
          </div>
        </div>

        {/* 4 URL-Synced Tabs */}
        <DashboardTabs
          tabs={tabs}
          activeTab={activeTab}
          onChange={onChangeTab}
          ariaLabel={isBn ? 'অ্যানালিটিক্স হাব ট্যাব' : 'Analytics Hub tabs'}
        />

        {/* Common Global Filter Bar */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 pt-1 print:hidden">
          <div className="flex flex-col gap-1">
            <label
              htmlFor={classSelectId}
              className="text-[11px] font-bold text-slate-600 dark:text-slate-300 inline-flex items-center gap-1 leading-[1.5]"
            >
              <SlidersHorizontal size={11} aria-hidden="true" />
              <span>{isBn ? 'শ্রেণি' : 'Class'}</span>
            </label>
            <select
              id={classSelectId}
              value={selectedGrade}
              onChange={(e) => {
                setSelectedGrade(e.target.value);
                setSelectedSection('all');
                setGradeComputed(false);
              }}
              className="form-select form-select-compact"
            >
              {GRADE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {isBn ? opt.bn : opt.en}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label
              htmlFor={sectionSelectId}
              className="text-[11px] font-bold text-slate-600 dark:text-slate-300 leading-[1.5]"
            >
              {isBn ? 'শাখা / বিভাগ' : 'Section'}
            </label>
            <select
              id={sectionSelectId}
              value={selectedSection}
              onChange={(e) => {
                setSelectedSection(e.target.value);
                setGradeComputed(false);
              }}
              className="form-select form-select-compact"
            >
              <option value="all">{isBn ? 'সকল শাখা' : 'All Sections'}</option>
              {availableSections.map((sec) => (
                <option key={sec} value={sec}>
                  {sec}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label
              htmlFor={sessionSelectId}
              className="text-[11px] font-bold text-slate-600 dark:text-slate-300 leading-[1.5]"
            >
              {isBn ? 'শিক্ষাবর্ষ' : 'Session'}
            </label>
            <select
              id={sessionSelectId}
              value={selectedSession}
              onChange={(e) => {
                setSelectedSession(e.target.value);
                setGradeComputed(false);
              }}
              className="form-select form-select-compact"
            >
              <option value="all">{isBn ? 'সকল শিক্ষাবর্ষ' : 'All Sessions'}</option>
              {availableSessions.map((yr) => (
                <option key={yr} value={yr}>
                  {isBn ? toBanglaDigits(yr) : yr}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label
              htmlFor={examSelectId}
              className="text-[11px] font-bold text-slate-600 dark:text-slate-300 leading-[1.5]"
            >
              {isBn ? 'পরীক্ষা' : 'Exam'}
            </label>
            <select
              id={examSelectId}
              value={effectiveExam}
              onChange={(e) => {
                setSelectedExam(e.target.value);
                setGradeComputed(false);
              }}
              className="form-select form-select-compact"
            >
              {exams.length === 0 ? (
                <option value="">{isBn ? 'কোনো পরীক্ষা নেই' : 'No exam configured'}</option>
              ) : (
                exams.map((ex) => (
                  <option key={ex.id} value={ex.title}>
                    {ex.title}
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label
              htmlFor={dateRangeSelectId}
              className="text-[11px] font-bold text-slate-600 dark:text-slate-300 leading-[1.5]"
            >
              {isBn ? 'সময়সীমা' : 'Date Range'}
            </label>
            <select
              id={dateRangeSelectId}
              value={dateRange}
              onChange={(e) => setDateRange(e.target.value as AnalyticsDateRange)}
              className="form-select form-select-compact"
            >
              {DATE_RANGE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {isBn ? opt.bn : opt.en}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Error State */}
        {hubError && (
          <div
            role="alert"
            className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/60 text-xs font-bold text-rose-700 dark:text-rose-300 flex items-center justify-between gap-2"
          >
            <span className="inline-flex items-center gap-2">
              <AlertTriangle size={15} aria-hidden="true" />
              <span>{hubError}</span>
            </span>
            <button
              type="button"
              onClick={() => {
                setHubError(null);
                setRetryNonce((n) => n + 1);
              }}
              className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-bold cursor-pointer"
            >
              {isBn ? 'পুনরায় চেষ্টা' : 'Retry'}
            </button>
          </div>
        )}
      </DashboardCard>

      {/* Loading Skeleton State */}
      {isLoadingHeavy ? (
        <div
          role="status"
          aria-label={isBn ? 'অ্যানালিটিক্স লোড হচ্ছে' : 'Loading analytics'}
          className="grid grid-cols-1 lg:grid-cols-12 gap-4"
        >
          <DashboardCard className="p-5 lg:col-span-7 flex flex-col gap-3">
            <DashboardSkeleton className="h-5 w-48" />
            <DashboardSkeleton className="h-44 w-full" />
          </DashboardCard>
          <DashboardCard className="p-5 lg:col-span-5 flex flex-col gap-3">
            <DashboardSkeleton className="h-5 w-40" />
            <DashboardSkeleton className="h-20 w-full" />
            <DashboardSkeleton className="h-20 w-full" />
          </DashboardCard>
        </div>
      ) : (
        <div
          role="tabpanel"
          id={`analytics-panel-${activeTab}`}
          aria-labelledby={`analytics-tab-${activeTab}`}
          className="flex flex-col gap-5"
        >
          {/* TAB 1: ANALYTICS OVERVIEW */}
          {activeTab === 'overview' && (
            <>
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
                <div className="xl:col-span-7">
                  <GradeDistributionChart
                    snapshot={gradeSnapshot}
                    lang={lang}
                    isLoading={gradeComputing}
                    isComputed={gradeComputed}
                    onCompute={handleComputeGradeSnapshot}
                  />
                </div>

                <div className="xl:col-span-5 flex flex-col gap-4">
                  {/* Fee Collected vs Due Card */}
                  <DashboardCard className="p-5 flex flex-col gap-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <div className="size-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/70 dark:border-emerald-800/60 text-[#0B5D3B] dark:text-emerald-400 flex items-center justify-center shrink-0">
                          <Wallet size={17} aria-hidden="true" />
                        </div>
                        <div>
                          <h3 className="text-sm font-black text-slate-900 dark:text-white leading-[1.45]">
                            {isBn ? 'ফি সংগ্রহ বনাম বকেয়া' : 'Fee Collected vs Due'}
                          </h3>
                          <p className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                            {isBn
                              ? `${fmt(studentsWithDueCount)} জন শিক্ষার্থীর বকেয়া রয়েছে`
                              : `${studentsWithDueCount} students currently have dues`}
                          </p>
                        </div>
                      </div>
                      <StatusPill
                        tone={
                          feeMetrics.collectionRatePct >= 75
                            ? 'success'
                            : feeMetrics.collectionRatePct >= 40
                              ? 'warning'
                              : 'danger'
                        }
                      >
                        {fmt(feeMetrics.collectionRatePct)}% {isBn ? 'আদায়' : 'Collected'}
                      </StatusPill>
                    </div>

                    <div className="w-full h-2.5 rounded-full bg-rose-100 dark:bg-rose-950/60 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#0B5D3B] dark:bg-emerald-500 transition-all duration-500"
                        style={{ width: `${feeMetrics.collectionRatePct}%` }}
                      />
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-xs">
                      <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800">
                        <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block">
                          {isBn ? 'মোট আদায়' : 'Collected'}
                        </span>
                        <strong className="text-sm font-black text-[#0B5D3B] dark:text-emerald-400 tabular-nums">
                          {formatBdtCurrency(feeStats?.totalCollectedAll || 0, lang)}
                        </strong>
                      </div>
                      <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800">
                        <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block">
                          {isBn ? 'আজ আদায়' : 'Today'}
                        </span>
                        <strong className="text-sm font-black text-slate-900 dark:text-white tabular-nums">
                          {formatBdtCurrency(feeStats?.todayCollected || 0, lang)}
                        </strong>
                      </div>
                      <div className="p-2.5 rounded-xl bg-rose-50/60 dark:bg-rose-950/40 border border-rose-200/70 dark:border-rose-800/60">
                        <span className="text-[11px] font-semibold text-rose-700 dark:text-rose-300 block">
                          {isBn ? 'মোট বকেয়া' : 'Due'}
                        </span>
                        <strong className="text-sm font-black text-rose-700 dark:text-rose-300 tabular-nums">
                          {formatBdtCurrency(feeStats?.totalDueAll || 0, lang)}
                        </strong>
                      </div>
                    </div>
                  </DashboardCard>

                  {/* Early-Warning Decision Signals */}
                  <DashboardCard className="p-5 flex flex-col gap-3 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-black text-slate-900 dark:text-white inline-flex items-center gap-2 leading-[1.45]">
                        <AlertTriangle
                          size={16}
                          className="text-amber-600 dark:text-amber-400 shrink-0"
                          aria-hidden="true"
                        />
                        <span>{isBn ? 'আর্লি-ওয়ার্নিং ও নজরদারি' : 'Early-Warning Signals'}</span>
                      </h3>
                      <Link
                        href="/dashboard/exam/results"
                        className="text-[11px] font-bold text-[#0B5D3B] dark:text-emerald-400 hover:underline inline-flex items-center gap-0.5"
                      >
                        <span>{isBn ? 'পূর্ণ রিপোর্ট' : 'Full Report'}</span>
                        <ArrowUpRight size={12} aria-hidden="true" />
                      </Link>
                    </div>

                    <div className="flex flex-col gap-2">
                      {earlyWarnings.map((w) => (
                        <Link
                          key={w.id}
                          href={w.href}
                          className="p-3 rounded-xl bg-slate-50/80 dark:bg-slate-950/60 hover:bg-slate-100/80 dark:hover:bg-slate-800/70 border border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-3 transition"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-extrabold text-slate-900 dark:text-white leading-[1.5]">
                              {w.title}
                            </div>
                            <p className="text-[11px] font-medium text-slate-600 dark:text-slate-400 leading-[1.55]">
                              {w.detail}
                            </p>
                          </div>
                          <StatusPill tone={w.severity} className="shrink-0 tabular-nums">
                            {w.metric}
                          </StatusPill>
                        </Link>
                      ))}
                    </div>
                  </DashboardCard>
                </div>
              </div>
            </>
          )}

          {/* TAB 2: SUBJECT PERFORMANCE */}
          {activeTab === 'subject' && (
            <>
              <SubjectPerformanceHeatmap
                rows={subjectRows}
                exams={exams}
                selectedExam={effectiveExam}
                onChangeExam={setSelectedExam}
                selectedGrade={selectedGrade}
                onChangeGrade={setSelectedGrade}
                lang={lang}
                hideInlineFilters
              />

              {/* Class × Subject Cohort Heatmap Matrix */}
              <DashboardCard className="p-5 flex flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                  <div className="flex items-center gap-2.5">
                    <div className="size-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/70 dark:border-emerald-800/60 text-[#0B5D3B] dark:text-emerald-400 flex items-center justify-center shrink-0">
                      <Grid3X3 size={17} aria-hidden="true" />
                    </div>
                    <div>
                      <h3 className="text-sm font-black text-slate-900 dark:text-white leading-[1.45]">
                        {isBn
                          ? 'শ্রেণি × বিষয় কোহর্ট হিটম্যাপ ম্যাট্রিক্স'
                          : 'Class × Subject Cohort Heatmap Matrix'}
                      </h3>
                      <p className="text-[11px] font-medium text-slate-600 dark:text-slate-400 leading-[1.55]">
                        {isBn
                          ? 'প্রতিটি ঘরে পাসের হার (%) এবং গড় নম্বর দেখানো হয়েছে'
                          : 'Each cell shows Pass Rate (%) and mean score'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap text-[11px] font-bold">
                    <StatusPill tone="success">{isBn ? '≥৮০% ভালো' : '≥80% Strong'}</StatusPill>
                    <StatusPill tone="warning">{isBn ? '৬০–৭৯% মধ্যম' : '60–79% Watch'}</StatusPill>
                    <StatusPill tone="danger">{isBn ? '<৬০% ঝুঁকি' : '<60% Risk'}</StatusPill>
                  </div>
                </div>

                {cohortMatrix.subjects.length === 0 ? (
                  <div className="py-10 px-4 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-dashed border-slate-200 dark:border-slate-800 text-center flex flex-col items-center gap-2">
                    <p className="text-xs font-extrabold text-slate-700 dark:text-slate-200">
                      {isBn
                        ? 'নির্বাচিত পরীক্ষায় এখনো বিষয়ভিত্তিক নম্বর পাওয়া যায়নি'
                        : 'No graded subject marks found for the selected exam'}
                    </p>
                    <Link
                      href="/dashboard/exam/mark-entry"
                      className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#0B5D3B] text-white text-xs font-bold inline-flex items-center gap-1"
                    >
                      <span>{isBn ? 'নম্বর এন্ট্রি খুলুন' : 'Open Mark Entry'}</span>
                      <ArrowUpRight size={13} aria-hidden="true" />
                    </Link>
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-slate-200/80 dark:border-slate-800">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-extrabold">
                          <th className="py-2.5 px-3 sticky left-0 bg-slate-50 dark:bg-slate-800 z-10 min-w-[140px]">
                            {isBn ? 'বিষয়' : 'Subject'}
                          </th>
                          {cohortMatrix.grades.map((g) => (
                            <th key={g.key} className="py-2.5 px-2.5 text-center whitespace-nowrap">
                              {g.shortLabel}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {cohortMatrix.subjects.map((subName) => (
                          <tr key={subName} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                            <td className="py-2 px-3 font-bold text-slate-800 dark:text-slate-100 sticky left-0 bg-white dark:bg-slate-900 z-10 leading-[1.55]">
                              {subName}
                            </td>
                            {cohortMatrix.grades.map((g) => {
                              const cell = cohortMatrix.lookup[`${g.key}::${subName}`];
                              if (!cell) {
                                return (
                                  <td
                                    key={g.key}
                                    className="py-2 px-2 text-center text-slate-400 dark:text-slate-600 tabular-nums"
                                  >
                                    —
                                  </td>
                                );
                              }
                              return (
                                <td key={g.key} className="py-1.5 px-1.5 text-center">
                                  <div
                                    title={`${g.label} · ${subName}: ${cell.passRate}% pass (${cell.passCount}/${cell.assessedCount}), Avg ${cell.avgMarks}`}
                                    className={`px-2 py-1 rounded-lg border text-[11px] font-black tabular-nums leading-tight ${getHeatmapCellTone(cell.passRate)}`}
                                  >
                                    <div>{fmt(cell.passRate)}%</div>
                                    <div className="text-[11px] font-semibold opacity-80">
                                      {isBn ? `গড় ${fmt(cell.avgMarks)}` : `Avg ${cell.avgMarks}`}
                                    </div>
                                  </div>
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </DashboardCard>
            </>
          )}

          {/* TAB 3: ATTENDANCE ANALYSIS */}
          {activeTab === 'attendance' && (
            <>
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
                <div className="xl:col-span-6">
                  <MonthlyAttendanceChart data={monthlyAttendance} lang={lang} />
                </div>

                {/* Day × Class Attendance Heatmap */}
                <DashboardCard className="p-5 xl:col-span-6 flex flex-col gap-3.5">
                  <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                    <div>
                      <h3 className="text-sm font-black text-slate-900 dark:text-white leading-[1.45]">
                        {isBn
                          ? 'তারিখ × শ্রেণি উপস্থিতি হিটম্যাপ'
                          : 'Day × Class Attendance Heatmap'}
                      </h3>
                      <p className="text-[11px] font-medium text-slate-600 dark:text-slate-400 leading-[1.55]">
                        {isBn
                          ? 'নির্বাচিত সময়সীমার সর্বশেষ ১৪টি রোল-কল দিনের উপস্থিতি হার'
                          : 'Attendance percentage across the latest 14 recorded days in range'}
                      </p>
                    </div>
                    <StatusPill tone="neutral" className="tabular-nums">
                      {fmt(attendanceHeatmap.dates.length)} {isBn ? 'দিন' : 'days'}
                    </StatusPill>
                  </div>

                  {attendanceHeatmap.dates.length === 0 ? (
                    <div className="py-10 px-4 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-dashed border-slate-200 dark:border-slate-800 text-center flex flex-col items-center gap-2">
                      <p className="text-xs font-bold text-slate-700 dark:text-slate-300">
                        {isBn
                          ? 'এই সময়সীমায় কোনো সংরক্ষিত রোল-কল ডেটা পাওয়া যায়নি'
                          : 'No saved roll-call records in this date range'}
                      </p>
                      <Link
                        href="/dashboard/academic/attendance"
                        className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#0B5D3B] text-white text-xs font-bold inline-flex items-center gap-1"
                      >
                        <span>{isBn ? 'দৈনিক হাজিরা নিন' : 'Take Attendance'}</span>
                        <ArrowUpRight size={13} aria-hidden="true" />
                      </Link>
                    </div>
                  ) : (
                    <div className="overflow-x-auto rounded-xl border border-slate-200/80 dark:border-slate-800">
                      <table className="w-full text-left text-[11px] border-collapse">
                        <thead>
                          <tr className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-bold">
                            <th className="py-2 px-2.5 sticky left-0 bg-slate-50 dark:bg-slate-800 z-10">
                              {isBn ? 'শ্রেণি' : 'Class'}
                            </th>
                            {attendanceHeatmap.dates.map((d) => (
                              <th key={d} className="py-2 px-1.5 text-center font-mono whitespace-nowrap">
                                {d.slice(5)}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {visibleClassOrder.map((g) => (
                            <tr key={g.key}>
                              <td className="py-2 px-2.5 font-extrabold text-slate-800 dark:text-slate-100 sticky left-0 bg-white dark:bg-slate-900 z-10 whitespace-nowrap">
                                {g.shortLabel}
                              </td>
                              {attendanceHeatmap.dates.map((d) => {
                                const cell = attendanceHeatmap.cellsByDateGrade[`${d}::${g.key}`];
                                if (!cell) {
                                  return (
                                    <td
                                      key={d}
                                      className="py-1.5 px-1 text-center text-slate-400 dark:text-slate-600"
                                    >
                                      ·
                                    </td>
                                  );
                                }
                                return (
                                  <td key={d} className="py-1 px-1 text-center">
                                    <span
                                      title={`${g.label} (${d}): ${cell.present}/${cell.total} (${cell.rate}%)`}
                                      className={`inline-block min-w-[34px] px-1 py-0.5 rounded-md border font-black tabular-nums ${getHeatmapCellTone(cell.rate)}`}
                                    >
                                      {fmt(cell.rate)}%
                                    </span>
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </DashboardCard>
              </div>

              {/* Chronic Absenteeism Flag (>=10% or >=3 consecutive absences) */}
              <DashboardCard className="p-5 flex flex-col gap-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                  <div>
                    <h3 className="text-sm font-black text-slate-900 dark:text-white leading-[1.45]">
                      {isBn
                        ? 'নিয়মিত অনুপস্থিত শিক্ষার্থী ফ্ল্যাগ (টানা ৩+ দিন বা ১০%+ অনুপস্থিত)'
                        : 'Chronic Absenteeism Flag (≥3 Consecutive or ≥10% Absent)'}
                    </h3>
                    <p className="text-[11px] font-medium text-slate-600 dark:text-slate-400 leading-[1.55]">
                      {isBn
                        ? 'অভিভাবকের সাথে যোগাযোগের জন্য অগ্রাধিকার তালিকা'
                        : 'Priority outreach list for teachers & guardians'}
                    </p>
                  </div>
                  <StatusPill
                    tone={attendanceHeatmap.chronicAbsentees.length > 0 ? 'danger' : 'success'}
                  >
                    {attendanceHeatmap.chronicAbsentees.length > 0
                      ? isBn
                        ? `${fmt(attendanceHeatmap.chronicAbsentees.length)} জন ফ্ল্যাগড`
                        : `${attendanceHeatmap.chronicAbsentees.length} flagged`
                      : isBn
                        ? 'কোনো ঝুঁকি নেই'
                        : '0 flagged'}
                  </StatusPill>
                </div>

                {attendanceHeatmap.chronicAbsentees.length === 0 ? (
                  <p className="py-6 text-center text-xs font-semibold text-slate-600 dark:text-slate-400">
                    {isBn
                      ? 'নির্বাচিত সময়সীমায় কোনো শিক্ষার্থীর ক্রনিক অনুপস্থিতি (১০%+) পাওয়া যায়নি।'
                      : 'No chronic absenteeism (≥10% or ≥3 consecutive days) detected in this period.'}
                  </p>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-slate-200/80 dark:border-slate-800">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-bold">
                          <th className="py-2.5 px-3">{isBn ? 'রোল' : 'Roll'}</th>
                          <th className="py-2.5 px-3">{isBn ? 'শিক্ষার্থীর নাম' : 'Student'}</th>
                          <th className="py-2.5 px-3">{isBn ? 'শ্রেণি' : 'Class'}</th>
                          <th className="py-2.5 px-3 text-center">{isBn ? 'অনুপস্থিতি' : 'Absent'}</th>
                          <th className="py-2.5 px-3 text-center">{isBn ? 'টানা দিন' : 'Streak'}</th>
                          <th className="py-2.5 px-3 text-right">{isBn ? 'অভিভাবকের ফোন' : 'Phone'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {attendanceHeatmap.chronicAbsentees.slice(0, 15).map((row) => (
                          <tr key={row.studentId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                            <td className="py-2 px-3 font-mono font-bold text-slate-800 dark:text-slate-200">
                              {row.roll}
                            </td>
                            <td className="py-2 px-3 font-bold text-slate-900 dark:text-white leading-[1.55]">
                              {row.name}
                            </td>
                            <td className="py-2 px-3 text-slate-600 dark:text-slate-300">
                              {row.grade} ({row.branch})
                            </td>
                            <td className="py-2 px-3 text-center">
                              <StatusPill tone="danger" className="tabular-nums">
                                {fmt(row.absentDays)}/{fmt(row.daysRecorded)} ({fmt(row.absenceRatePct)}%)
                              </StatusPill>
                            </td>
                            <td className="py-2 px-3 text-center font-bold tabular-nums text-slate-800 dark:text-slate-200">
                              {fmt(row.maxConsecutiveAbsent)} {isBn ? 'দিন' : 'd'}
                            </td>
                            <td className="py-2 px-3 text-right">
                              {row.mobile && row.mobile !== '—' ? (
                                <a
                                  href={`tel:${row.mobile.replace(/[^0-9+]/g, '')}`}
                                  className="inline-flex items-center gap-1 font-mono font-bold text-[#0B5D3B] dark:text-emerald-400 hover:underline"
                                >
                                  <Phone size={12} aria-hidden="true" />
                                  <span>{row.mobile}</span>
                                </a>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </DashboardCard>
            </>
          )}

          {/* TAB 4: STUDENTS & STREAMS */}
          {activeTab === 'streams' && (
            <>
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
                <div className="lg:col-span-5">
                  <DemographicsDonutChart
                    maleCount={genderAndReligion.male}
                    femaleCount={genderAndReligion.female}
                    muslimCount={genderAndReligion.muslim}
                    hinduCount={genderAndReligion.hindu}
                    buddhistCount={genderAndReligion.buddhist}
                    christianCount={genderAndReligion.christian}
                    otherReligionCount={genderAndReligion.other}
                    unspecifiedReligionCount={genderAndReligion.unspecifiedReligion}
                    unspecifiedGenderCount={genderAndReligion.unspecifiedGender}
                    totalStudents={filteredStudents.length}
                    lang={lang}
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
                      generalTotal: g.generalTotal,
                      unassignedTotal: g.unassignedTotal,
                      total: g.total,
                    }))}
                    lang={lang}
                  />
                </div>
              </div>

              {/* Class & Section Distribution Strip */}
              {sectionBreakdown.length > 0 && (
                <DashboardCard className="p-4 sm:p-5 flex flex-col gap-3">
                  <h3 className="text-sm font-black text-slate-900 dark:text-white leading-[1.45]">
                    {isBn ? 'শ্রেণি ও শাখাভিত্তিক শিক্ষার্থী সংখ্যা' : 'Students by Class & Section'}
                  </h3>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2.5">
                    {sectionBreakdown.map((sec) => (
                      <div
                        key={sec.label}
                        className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2"
                      >
                        <span className="text-xs font-bold text-slate-700 dark:text-slate-200 truncate">
                          {sec.label}
                        </span>
                        <span className="px-2 py-0.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-[#0B5D3B] dark:text-emerald-300 text-xs font-black tabular-nums">
                          {fmt(sec.count)}
                        </span>
                      </div>
                    ))}
                  </div>
                </DashboardCard>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}

'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowLeft,
  BarChart3,
  Calendar,
  CalendarCheck2,
  ClipboardList,
  LayoutGrid,
  Printer,
  TrendingUp,
  Users,
} from 'lucide-react';
import { studentService, Student } from '@/services/studentService';
import { examService, ExamItem } from '@/services/examService';
import { languageService, AppLanguage } from '@/services/languageService';
import { getActiveCurriculumSubjects } from '@/lib/curriculumUtils';
import { getUniversalStudentMark } from '@/lib/markStorageUtils';
import { calculateGradeAndPoint } from '@/services/resultService';
import { localDateKey } from '@/lib/dateUtils';
import { toBanglaDigits } from '@/lib/academicSessionUtils';
import { syncUrlQueryParams, URL_QUERY_CHANGED_EVENT } from '@/lib/urlTabSync';
import {
  AnalyticsGroupFilter,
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
import AnalyticsFilterBar, {
  AnalyticsPassFilter,
} from '@/components/dashboard/AnalyticsFilterBar';
import MonthlyAttendanceChart from '@/components/dashboard/MonthlyAttendanceChart';
import DemographicsDonutChart from '@/components/dashboard/DemographicsDonutChart';
import ClassEnrollmentChart from '@/components/dashboard/ClassEnrollmentChart';
import SubjectPerformanceHeatmap, {
  SubjectHeatmapCell,
} from '@/components/dashboard/SubjectPerformanceHeatmap';

type AnalyticsTab = 'overview' | 'performance' | 'attendance' | 'demographics';

function parseAnalyticsTab(raw: string | null | undefined): AnalyticsTab {
  if (raw === 'performance' || raw === 'attendance' || raw === 'demographics') {
    return raw;
  }
  return 'overview';
}

function DashboardAnalyticsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [mounted, setMounted] = useState(false);
  const [allStudents, setAllStudents] = useState<Student[]>([]);
  const [exams, setExams] = useState<ExamItem[]>([]);
  const [activeSessionYear, setActiveSessionYear] = useState<string>('2026');
  const [selectedSession, setSelectedSession] = useState<string>('2026');
  const [selectedExam, setSelectedExam] = useState<string>('');
  const [selectedGrade, setSelectedGrade] = useState<string>('all');
  const [selectedSection, setSelectedSection] = useState<string>('all');
  const [selectedGroup, setSelectedGroup] = useState<AnalyticsGroupFilter>('all');
  const [passFilter, setPassFilter] = useState<AnalyticsPassFilter>('all');
  const [subjectQuery, setSubjectQuery] = useState<string>('');
  const [includeTc, setIncludeTc] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<AnalyticsTab>('overview');
  const [currentLang, setCurrentLang] = useState<AppLanguage>('bn');

  const isBn = currentLang === 'bn';
  const fmt = useCallback((n: number) => (isBn ? toBanglaDigits(n) : String(n)), [isBn]);

  const loadAnalyticsData = useCallback(() => {
    setAllStudents(studentService.getAllStudents());
    try {
      const ex = examService.getExams();
      setExams(ex);
      if (ex.length > 0) {
        setSelectedExam((prev) => (prev && ex.some((x) => x.title === prev) ? prev : ex[0].title));
      } else {
        setSelectedExam('');
      }
    } catch {}
  }, []);

  useEffect(() => {
    setMounted(true);
    setCurrentLang(languageService.getLanguage());
    const currentYear = resolveActiveSessionYear();
    setActiveSessionYear(currentYear);
    setSelectedSession(currentYear);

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
        if (sess.role === 'teacher') {
          router.replace('/dashboard/teacher-portal');
          return;
        }
      } catch {
        router.replace('/login');
        return;
      }
    }

    loadAnalyticsData();
    const unsubStudents = studentService.subscribe(loadAnalyticsData);
    const unsubLang = languageService.subscribe((l) => setCurrentLang(l));

    if (typeof window !== 'undefined') {
      window.addEventListener('storage', loadAnalyticsData);
      window.addEventListener('sms_workspace_synced', loadAnalyticsData);
    }

    return () => {
      unsubStudents();
      unsubLang();
      if (typeof window !== 'undefined') {
        window.removeEventListener('storage', loadAnalyticsData);
        window.removeEventListener('sms_workspace_synced', loadAnalyticsData);
      }
    };
  }, [router, loadAnalyticsData]);

  // Keep active tab synced with URL query (?tab=...)
  useEffect(() => {
    const syncFromUrl = () => {
      if (typeof window === 'undefined') return;
      const params = new URLSearchParams(window.location.search);
      setActiveTab(parseAnalyticsTab(params.get('tab')));
    };
    setActiveTab(parseAnalyticsTab(searchParams?.get('tab')));
    window.addEventListener(URL_QUERY_CHANGED_EVENT, syncFromUrl);
    window.addEventListener('popstate', syncFromUrl);
    return () => {
      window.removeEventListener(URL_QUERY_CHANGED_EVENT, syncFromUrl);
      window.removeEventListener('popstate', syncFromUrl);
    };
  }, [searchParams]);

  const handleSelectTab = (tab: AnalyticsTab) => {
    setActiveTab(tab);
    syncUrlQueryParams('/dashboard/analytics', { tab }, { push: true });
  };

  const availableSessions = useMemo(
    () => resolveAvailableAnalyticsSessions(allStudents, activeSessionYear),
    [allStudents, activeSessionYear],
  );

  const availableSections = useMemo(() => {
    const set = new Set<string>();
    for (const st of allStudents) {
      const sec = (st.section || st.branch || '').trim();
      if (sec) set.add(sec);
    }
    return Array.from(set).sort();
  }, [allStudents]);

  const students = useMemo(
    () =>
      filterAnalyticsStudents(allStudents, {
        session: selectedSession,
        activeSessionYear,
        grade: selectedGrade,
        section: selectedSection,
        group: selectedGroup,
        includeTc,
      }),
    [allStudents, selectedSession, activeSessionYear, selectedGrade, selectedSection, selectedGroup, includeTc],
  );

  const classOrder = useMemo(() => getDashboardClassOrder(currentLang), [currentLang]);
  const visibleClassOrder = useMemo(
    () => (selectedGrade === 'all' ? classOrder : classOrder.filter((c) => c.key === selectedGrade)),
    [classOrder, selectedGrade],
  );
  const demographics = useMemo(
    () => buildClassDemographics(students, visibleClassOrder),
    [students, visibleClassOrder],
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
  const grandTotalGenderUnspecified = Math.max(0, grandTotalStudents - grandTotalMale - grandTotalFemale);

  const religionTotals = useMemo(() => {
    let muslim = 0;
    let hindu = 0;
    let buddhist = 0;
    let christian = 0;
    let other = 0;
    let unspecified = 0;
    for (const st of students) {
      const b = getReligionBucket(st);
      if (b === 'muslim') muslim++;
      else if (b === 'hindu') hindu++;
      else if (b === 'buddhist') buddhist++;
      else if (b === 'christian') christian++;
      else if (b === 'other') other++;
      else unspecified++;
    }
    return { muslim, hindu, buddhist, christian, other, unspecified };
  }, [students]);

  const todayStr = localDateKey();
  const todayFormatted = useMemo(() => {
    try {
      return new Date().toLocaleDateString(isBn ? 'bn-BD' : 'en-US', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      });
    } catch {
      return todayStr;
    }
  }, [isBn, todayStr]);

  const monthlyClassAttendance = useMemo(() => {
    if (!mounted) return [];
    return buildMonthlyAttendanceItems({
      todayStr,
      classOrder: visibleClassOrder,
      demographics,
    });
  }, [mounted, todayStr, visibleClassOrder, demographics]);

  const avgAttendanceRate = useMemo(() => {
    if (monthlyClassAttendance.length === 0) return 0;
    return Math.round(
      monthlyClassAttendance.reduce((sum, x) => sum + x.attendanceRate, 0) /
        monthlyClassAttendance.length,
    );
  }, [monthlyClassAttendance]);

  const subjectHeatmap: SubjectHeatmapCell[] = useMemo(() => {
    if (!mounted || !selectedExam) return [];
    const targetGrades = visibleClassOrder.map((g) => g.key);
    const rows: SubjectHeatmapCell[] = [];
    const q = subjectQuery.trim().toLowerCase();

    for (const gKey of targetGrades) {
      const gStudents = students.filter((s) => matchesGrade(s, gKey));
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

      const gLabel = classOrder.find((x) => x.key === gKey)?.shortLabel || gKey;

      for (const sub of subjectMap.values()) {
        if (q && !sub.name.toLowerCase().includes(q) && !sub.code.toLowerCase().includes(q)) {
          continue;
        }
        let assessed = 0;
        let passed = 0;
        let failed = 0;
        let sumTotal = 0;

        for (const st of gStudents) {
          const m = getUniversalStudentMark({
            exam: selectedExam,
            grade: gKey,
            branch: st.section || st.branch || 'A',
            group: st.group,
            subjectCodeOrName: sub.name,
            studentRoll: st.roll,
            studentId: st.id,
            studentName: st.name,
          });
          if (!m.hasMarks) continue;
          assessed += 1;
          sumTotal += m.total;
          const res = calculateGradeAndPoint(m.total, sub.fullMarks || 100);
          if (res.letterGrade === 'F' || res.gradePoint <= 0) {
            failed += 1;
          } else {
            passed += 1;
          }
        }

        if (assessed > 0) {
          const passRate = Math.round((passed / assessed) * 100);
          if (passFilter === 'strong' && passRate < 80) continue;
          if (passFilter === 'moderate' && (passRate < 60 || passRate >= 80)) continue;
          if (passFilter === 'risk' && passRate >= 60) continue;

          rows.push({
            gradeKey: gKey,
            gradeLabel: gLabel,
            subjectName: sub.name,
            assessedCount: assessed,
            passCount: passed,
            failCount: failed,
            passRate,
            avgMarks: Math.round(sumTotal / assessed),
          });
        }
      }
    }

    return rows;
  }, [mounted, students, visibleClassOrder, selectedExam, classOrder, subjectQuery, passFilter]);

  const avgPassRate = useMemo(() => {
    if (subjectHeatmap.length === 0) return 0;
    return Math.round(
      subjectHeatmap.reduce((sum, r) => sum + r.passRate, 0) / subjectHeatmap.length,
    );
  }, [subjectHeatmap]);

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (selectedSession !== activeSessionYear) count++;
    if (selectedGrade !== 'all') count++;
    if (selectedSection !== 'all') count++;
    if (selectedGroup !== 'all') count++;
    if (passFilter !== 'all') count++;
    if (subjectQuery.trim()) count++;
    if (includeTc) count++;
    return count;
  }, [
    selectedSession,
    activeSessionYear,
    selectedGrade,
    selectedSection,
    selectedGroup,
    passFilter,
    subjectQuery,
    includeTc,
  ]);

  const handleResetFilters = () => {
    setSelectedSession(activeSessionYear);
    setSelectedGrade('all');
    setSelectedSection('all');
    setSelectedGroup('all');
    setPassFilter('all');
    setSubjectQuery('');
    setIncludeTc(false);
    if (exams.length > 0) setSelectedExam(exams[0].title);
  };

  if (!mounted) {
    return (
      <div className="p-8 text-center text-slate-400 font-bold">
        {isBn ? 'অ্যানালিটিক্স লোড হচ্ছে...' : 'Loading Analytics...'}
      </div>
    );
  }

  const tabs: Array<{ id: AnalyticsTab; label: string; icon: React.ReactNode }> = [
    {
      id: 'overview',
      label: isBn ? 'ওভারভিউ' : 'Overview',
      icon: <LayoutGrid size={14} aria-hidden="true" />,
    },
    {
      id: 'performance',
      label: isBn ? 'বিষয়ভিত্তিক ফলাফল' : 'Performance',
      icon: <TrendingUp size={14} aria-hidden="true" />,
    },
    {
      id: 'attendance',
      label: isBn ? 'উপস্থিতি বিশ্লেষণ' : 'Attendance',
      icon: <CalendarCheck2 size={14} aria-hidden="true" />,
    },
    {
      id: 'demographics',
      label: isBn ? 'শিক্ষার্থী ও বিভাগ' : 'Demographics',
      icon: <Users size={14} aria-hidden="true" />,
    },
  ];

  const showPerformance = activeTab === 'overview' || activeTab === 'performance';
  const showAttendance = activeTab === 'overview' || activeTab === 'attendance';
  const showDemographics = activeTab === 'overview' || activeTab === 'demographics';

  return (
    <div className="space-y-5 pb-10 font-sans max-w-[1440px] mx-auto">
      {/* Executive Header */}
      <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-800 shadow-xs overflow-hidden">
        <div className="h-1 w-full bg-gradient-to-r from-[#0B5D3B] via-emerald-600 to-[#F4B400]" />
        <div className="p-4 sm:px-6 sm:py-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3.5">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/70 dark:border-emerald-800/60 text-[#0B5D3B] dark:text-emerald-400 flex items-center justify-center shrink-0">
              <BarChart3 size={21} aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h1 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white tracking-tight truncate">
                {isBn
                  ? 'অ্যানালিটিক্স ও পারফরম্যান্স বিশ্লেষণ'
                  : 'Analytics & Performance Heatmap'}
              </h1>
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 inline-flex flex-wrap items-center gap-1.5 mt-0.5">
                <Calendar size={12} className="text-[#0B5D3B] dark:text-emerald-400 shrink-0" aria-hidden="true" />
                <span>{todayFormatted}</span>
                <span className="text-slate-300 dark:text-slate-700">•</span>
                <span className="tabular-nums">
                  {selectedSession === 'all'
                    ? isBn
                      ? 'সকল শিক্ষাবর্ষ'
                      : 'All Sessions'
                    : isBn
                      ? `শিক্ষাবর্ষ ${toBanglaDigits(selectedSession)}`
                      : `Session ${selectedSession}`}
                </span>
                <span className="text-slate-300 dark:text-slate-700">•</span>
                <span className="tabular-nums">
                  {isBn
                    ? `মোট ${fmt(grandTotalStudents)} জন শিক্ষার্থী`
                    : `${fmt(grandTotalStudents)} Students`}
                </span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <button
              type="button"
              onClick={() => window.print()}
              className="form-btn-secondary min-h-[40px] py-2 px-3.5 text-xs"
            >
              <Printer size={14} aria-hidden="true" />
              <span>{isBn ? 'প্রিন্ট' : 'Print'}</span>
            </button>
            <Link
              href="/dashboard/exam/results"
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100/80 dark:bg-emerald-950/50 dark:hover:bg-emerald-950 text-[#0B5D3B] dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/60 text-xs font-bold inline-flex items-center gap-1.5 transition"
            >
              <ClipboardList size={14} aria-hidden="true" />
              <span>{isBn ? 'ফলাফল রিপোর্ট' : 'Result Report'}</span>
            </Link>
            <Link
              href="/dashboard"
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200/80 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700 text-xs font-bold inline-flex items-center gap-1.5 transition"
            >
              <ArrowLeft size={14} aria-hidden="true" />
              <span>{isBn ? 'ড্যাশবোর্ডে ফিরুন' : 'Back'}</span>
            </Link>
          </div>
        </div>

        {/* URL-synced 4-Tab Submenu Navigation Bar */}
        <div className="px-4 sm:px-6 pb-3.5 border-t border-slate-100 dark:border-slate-800/80 pt-3 print:hidden">
          <div
            role="tablist"
            aria-label={isBn ? 'অ্যানালিটিক্স সাবম্যানু' : 'Analytics Submenus'}
            className="flex items-center gap-2 overflow-x-auto no-scrollbar"
          >
            {tabs.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => handleSelectTab(tab.id)}
                  className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 shrink-0 transition cursor-pointer ${
                    isActive
                      ? 'bg-[#0B5D3B] dark:bg-emerald-500 text-white dark:text-slate-950 shadow-xs'
                      : 'bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                  }`}
                >
                  {tab.icon}
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Unified Accessible Filter Form */}
      <AnalyticsFilterBar
        lang={currentLang}
        sessions={availableSessions}
        selectedSession={selectedSession}
        onChangeSession={setSelectedSession}
        exams={exams}
        selectedExam={selectedExam}
        onChangeExam={setSelectedExam}
        selectedGrade={selectedGrade}
        onChangeGrade={setSelectedGrade}
        sections={availableSections}
        selectedSection={selectedSection}
        onChangeSection={setSelectedSection}
        selectedGroup={selectedGroup}
        onChangeGroup={setSelectedGroup}
        passFilter={passFilter}
        onChangePassFilter={setPassFilter}
        subjectQuery={subjectQuery}
        onChangeSubjectQuery={setSubjectQuery}
        includeTc={includeTc}
        onChangeIncludeTc={setIncludeTc}
        matchedCount={grandTotalStudents}
        activeFilterCount={activeFilterCount}
        onReset={handleResetFilters}
        showPerformanceFilters={showPerformance}
      />

      {/* Executive KPI Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-800 p-4 shadow-2xs">
          <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 block">
            {isBn ? 'ফিল্টারকৃত শিক্ষার্থী' : 'Filtered Students'}
          </span>
          <span className="text-2xl font-black text-slate-900 dark:text-white tabular-nums mt-1 block">
            {fmt(grandTotalStudents)}
          </span>
          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
            {includeTc
              ? isBn
                ? 'TC সহ সকল রেকর্ড'
                : 'Including TC records'
              : isBn
                ? 'কেবল সক্রিয় শিক্ষার্থী'
                : 'Active students only'}
          </span>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-800 p-4 shadow-2xs">
          <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 block">
            {isBn ? 'গড় পাসের হার' : 'Average Pass Rate'}
          </span>
          <span className="text-2xl font-black text-[#0B5D3B] dark:text-emerald-400 tabular-nums mt-1 block">
            {subjectHeatmap.length > 0 ? `${fmt(avgPassRate)}%` : '—'}
          </span>
          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
            {isBn
              ? `${fmt(subjectHeatmap.length)}টি বিষয় মূল্যায়িত`
              : `${fmt(subjectHeatmap.length)} subjects assessed`}
          </span>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-800 p-4 shadow-2xs">
          <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 block">
            {isBn ? 'গড় উপস্থিতির হার' : 'Average Attendance'}
          </span>
          <span className="text-2xl font-black text-teal-700 dark:text-teal-400 tabular-nums mt-1 block">
            {monthlyClassAttendance.length > 0 ? `${fmt(avgAttendanceRate)}%` : '—'}
          </span>
          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            {isBn ? 'লক্ষ্যমাত্রা: ৮০%+' : 'Target: 80%+'}
          </span>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-800 p-4 shadow-2xs">
          <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 block">
            {isBn ? 'ছাত্র / ছাত্রী অনুপাত' : 'Boys / Girls Ratio'}
          </span>
          <span className="text-2xl font-black text-slate-900 dark:text-white tabular-nums mt-1 block">
            {fmt(grandTotalMale)} / {fmt(grandTotalFemale)}
          </span>
          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
            {grandTotalGenderUnspecified > 0
              ? isBn
                ? `অনির্ধারিত: ${fmt(grandTotalGenderUnspecified)} জন`
                : `Unspecified: ${fmt(grandTotalGenderUnspecified)}`
              : isBn
                ? 'সকল লিঙ্গ তথ্য সম্পূর্ণ'
                : 'Complete gender data'}
          </span>
        </div>
      </section>

      {/* Subject-wise Performance Heatmap / Bar Chart / Data Table */}
      {showPerformance && (
        <SubjectPerformanceHeatmap
          rows={subjectHeatmap}
          exams={exams}
          selectedExam={selectedExam}
          onChangeExam={setSelectedExam}
          selectedGrade={selectedGrade}
          onChangeGrade={setSelectedGrade}
          lang={currentLang}
          hideInlineFilters
        />
      )}

      {/* Attendance & Demographics */}
      {(showAttendance || showDemographics) && (
        <div
          className={`grid grid-cols-1 gap-5 items-stretch ${
            activeTab === 'overview' ? 'lg:grid-cols-12' : ''
          }`}
        >
          {showAttendance && (
            <div className={activeTab === 'overview' ? 'lg:col-span-6' : 'w-full'}>
              <MonthlyAttendanceChart data={monthlyClassAttendance} lang={currentLang} />
            </div>
          )}
          {showDemographics && (
            <div className={activeTab === 'overview' ? 'lg:col-span-6' : 'w-full'}>
              <DemographicsDonutChart
                maleCount={grandTotalMale}
                femaleCount={grandTotalFemale}
                muslimCount={religionTotals.muslim}
                hinduCount={religionTotals.hindu}
                buddhistCount={religionTotals.buddhist}
                christianCount={religionTotals.christian}
                otherReligionCount={religionTotals.other}
                unspecifiedReligionCount={religionTotals.unspecified}
                unspecifiedGenderCount={grandTotalGenderUnspecified}
                totalStudents={grandTotalStudents}
                lang={currentLang}
              />
            </div>
          )}
        </div>
      )}

      {/* Class Enrollment & 9-10 Streams */}
      {showDemographics && (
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
          lang={currentLang}
        />
      )}
    </div>
  );
}

export default function DashboardAnalyticsPage() {
  return (
    <Suspense
      fallback={
        <div className="p-8 text-center text-slate-400 font-bold">
          অ্যানালিটিক্স লোড হচ্ছে...
        </div>
      }
    >
      <DashboardAnalyticsContent />
    </Suspense>
  );
}

'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, BarChart3, Calendar } from 'lucide-react';
import { studentService, Student } from '@/services/studentService';
import { examService, ExamItem } from '@/services/examService';
import { languageService, AppLanguage } from '@/services/languageService';
import { getActiveCurriculumSubjects } from '@/lib/curriculumUtils';
import { getUniversalStudentMark } from '@/lib/markStorageUtils';
import { calculateGradeAndPoint } from '@/services/resultService';
import { localDateKey } from '@/lib/dateUtils';
import {
  buildClassDemographics,
  buildGroupStreams,
  buildMonthlyAttendanceItems,
  getDashboardClassOrder,
  getGenderBucket,
  getReligionBucket,
  matchesGrade,
} from '@/lib/dashboardAnalyticsUtils';
import MonthlyAttendanceChart from '@/components/dashboard/MonthlyAttendanceChart';
import DemographicsDonutChart from '@/components/dashboard/DemographicsDonutChart';
import ClassEnrollmentChart from '@/components/dashboard/ClassEnrollmentChart';
import SubjectPerformanceHeatmap, {
  SubjectHeatmapCell,
} from '@/components/dashboard/SubjectPerformanceHeatmap';

export default function DashboardAnalyticsPage() {
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  const [students, setStudents] = useState<Student[]>([]);
  const [exams, setExams] = useState<ExamItem[]>([]);
  const [selectedExam, setSelectedExam] = useState<string>('Annual Examination 2026');
  const [selectedGrade, setSelectedGrade] = useState<string>('all');
  const [currentLang, setCurrentLang] = useState<AppLanguage>('bn');

  const loadAnalyticsData = useCallback(() => {
    setStudents(studentService.getAllStudents());
    try {
      const ex = examService.getExams();
      setExams(ex);
      if (ex.length > 0) {
        setSelectedExam((prev) => (ex.some((x) => x.title === prev) ? prev : ex[0].title));
      }
    } catch {}
  }, []);

  useEffect(() => {
    setMounted(true);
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

  const todayStr = localDateKey();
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

  const monthlyClassAttendance = useMemo(() => {
    if (!mounted) return [];
    return buildMonthlyAttendanceItems({
      todayStr,
      classOrder,
      demographics,
    });
  }, [mounted, todayStr, classOrder, demographics]);

  const subjectHeatmap: SubjectHeatmapCell[] = useMemo(() => {
    if (!mounted) return [];
    const targetGrades =
      selectedGrade === 'all' ? classOrder.map((g) => g.key) : [selectedGrade];
    const rows: SubjectHeatmapCell[] = [];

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
          rows.push({
            gradeKey: gKey,
            gradeLabel: gLabel,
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
  }, [mounted, students, selectedGrade, selectedExam, classOrder]);

  if (!mounted) {
    return (
      <div className="p-8 text-center text-slate-400 font-bold">
        {currentLang === 'en' ? 'Loading Analytics...' : 'অ্যানালিটিক্স লোড হচ্ছে...'}
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-10 font-sans max-w-[1440px] mx-auto">
      {/* Clean Page Header */}
      <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-800 shadow-xs overflow-hidden">
        <div className="h-1 w-full bg-gradient-to-r from-[#0B5D3B] via-emerald-600 to-[#F4B400]" />
        <div className="p-4 sm:px-6 sm:py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/70 dark:border-emerald-800/60 text-[#0B5D3B] dark:text-emerald-400 flex items-center justify-center shrink-0">
              <BarChart3 size={21} />
            </div>
            <div className="min-w-0">
              <h1 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white tracking-tight truncate">
                {currentLang === 'en'
                  ? 'Analytics & Performance Heatmap'
                  : 'অ্যানালিটিক্স ও পারফরম্যান্স বিশ্লেষণ'}
              </h1>
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5 mt-0.5">
                <Calendar size={12} className="text-[#0B5D3B] dark:text-emerald-400 shrink-0" />
                <span>{todayFormatted}</span>
                <span className="text-slate-300 dark:text-slate-700">•</span>
                <span className="tabular-nums">
                  {currentLang === 'en'
                    ? `${grandTotalStudents} Students`
                    : `মোট ${grandTotalStudents} জন শিক্ষার্থী`}
                </span>
              </p>
            </div>
          </div>

          <Link
            href="/dashboard"
            className="min-h-[44px] sm:min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200/80 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700 text-xs font-bold inline-flex items-center gap-1.5 self-start sm:self-auto transition"
          >
            <ArrowLeft size={14} />
            <span>{currentLang === 'en' ? 'Back to Dashboard' : 'ড্যাশবোর্ডে ফিরুন'}</span>
          </Link>
        </div>
      </section>

      {/* Primary Hero: Subject-wise Pass/Fail Bar Chart & Heatmap */}
      <SubjectPerformanceHeatmap
        rows={subjectHeatmap}
        exams={exams}
        selectedExam={selectedExam}
        onChangeExam={setSelectedExam}
        selectedGrade={selectedGrade}
        onChangeGrade={setSelectedGrade}
        lang={currentLang}
      />

      {/* 2-Column Interactive Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <div className="lg:col-span-6">
          <MonthlyAttendanceChart data={monthlyClassAttendance} lang={currentLang} />
        </div>
        <div className="lg:col-span-6">
          <DemographicsDonutChart
            maleCount={grandTotalMale}
            femaleCount={grandTotalFemale}
            muslimCount={grandTotalMuslim}
            hinduCount={grandTotalHindu}
            totalStudents={grandTotalStudents}
            lang={currentLang}
          />
        </div>
      </div>

      {/* Full-Width Class Enrollment Grouped Columns + 9-10 Streams */}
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
  );
}

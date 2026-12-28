'use client';

import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Award,
  Bell,
  CalendarCheck2,
  CalendarDays,
  CheckCircle2,
  Wallet,
} from 'lucide-react';
import { buildApiUrl } from '@/lib/apiOrigin';
import { toBanglaDigits } from '@/lib/omr/omrTemplates';
import { useSyncedAppLanguage } from '@/lib/useSyncedAppLanguage';
import { type AppLanguage, languageService } from '@/services/languageService';
import { studentService } from '@/services/studentService';
import { examService } from '@/services/examService';
import { noticeService } from '@/services/noticeService';
import { settingsService } from '@/services/settingsService';
import { financeService } from '@/services/financeService';
import { routineService } from '@/services/routineService';
import { certificateService } from '@/services/certificateService';
import { resultService } from '@/services/resultService';
import { getStoredExamRoutine } from '@/lib/examRoutineUtils';
import { computeUnifiedMeritRanking } from '@/lib/meritRankingUtils';
import { getStudentReligion } from '@/lib/religionUtils';
import {
  normalizeStudentUid,
} from '@/lib/studentUidUtils';
import {
  type PortalCertificateItem,
  type PortalDashboardPayload,
  type PortalExamResultSummary,
  type PortalSchoolInfo,
  type RawAttendanceStorageEntry,
  buildStudentAttendanceReport,
  sanitizeCertificateForPortal,
  sanitizeClassRoutineForPortal,
  sanitizeFeeSummaryForPortal,
  sanitizeStudentForPortal,
  toAsciiClean,
  verifyStudentPortalPasscode,
} from '@/lib/studentPortalUtils';
import { StudentPortalLoginCard } from '@/components/student-portal/StudentPortalLoginCard';
import {
  StudentPortalHeader,
  type StudentPortalTabKey,
} from '@/components/student-portal/StudentPortalHeader';
import { StudentAttendanceTab } from '@/components/student-portal/StudentAttendanceTab';
import { StudentResultsTab } from '@/components/student-portal/StudentResultsTab';
import { StudentFeesTab } from '@/components/student-portal/StudentFeesTab';
import {
  StudentNoticesTab,
  StudentProfileCertsTab,
  StudentRoutineTab,
} from '@/components/student-portal/StudentInfoTabs';

const PORTAL_SESSION_KEY = 'sms_student_portal_session_v1';

function collectLocalAttendanceEntries(grade: string): RawAttendanceStorageEntry[] {
  if (typeof window === 'undefined') return [];
  const entries: RawAttendanceStorageEntry[] = [];
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith('sms_attendance_')) continue;
      if (!k.includes(`_${grade}-`) && !k.includes(`_${grade}_`)) continue;
      const raw = localStorage.getItem(k);
      if (!raw || !raw.trim().startsWith('[')) continue;
      entries.push({
        storageKey: k,
        value: raw,
      });
    }
  } catch {
    // Ignore storage read errors
  }
  return entries;
}

function buildOfflineDashboardPayload(
  localMatch: ReturnType<typeof studentService.getStudentsByFilter>[number],
): PortalDashboardPayload {
  const localSettings = settingsService.getSettings();
  const school: PortalSchoolInfo = {
    schoolName: localSettings.schoolName || 'বরইতলী উচ্চ বিদ্যালয়',
    schoolNameEn: localSettings.schoolNameEn || 'Baraitali High School',
    eiin: localSettings.eiin || '106184',
    address: localSettings.address || '',
    logoUrl: localSettings.schoolLogo || '',
  };

  const student = sanitizeStudentForPortal(localMatch as unknown as Record<string, unknown>);
  const grade = localMatch.grade || '6th';
  const section = String(localMatch.section || localMatch.branch || 'A').trim().toUpperCase();
  const isUpper = grade === '9th' || grade === '10th';
  const groupBn = isUpper ? String(localMatch.group || 'বিজ্ঞান') : 'সাধারণ';
  const canonicalBranch = isUpper
    ? groupBn.includes('মানবিক')
      ? 'Humanities'
      : groupBn.includes('ব্যবস')
        ? 'Commerce'
        : 'Science'
    : section;

  const attendance = buildStudentAttendanceReport(
    collectLocalAttendanceEntries(grade),
    {
      id: localMatch.id,
      roll: localMatch.roll,
      grade,
      section,
      group: groupBn,
    },
    { fallbackPct: student.attendancePct },
  );
  if (attendance.attendancePct !== null) {
    student.attendancePct = attendance.attendancePct;
  }

  const publishedExams = examService
    .getExams()
    .filter((ex) => examService.isExamResultPublished(ex.id));

  const cohort = studentService.getStudentsByFilter(
    grade,
    isUpper ? undefined : section,
    isUpper ? groupBn : undefined,
  );
  const scopeSelector = { grade, branchOrSection: canonicalBranch, group: groupBn };

  const examResults: PortalExamResultSummary[] = publishedExams.map((ex) => {
    const showOnlineMarksheet = Boolean(ex.showOnlineMarksheet);
    const maxFail = examService.getExamPublishMaxFailCount(ex.title || ex.id, scopeSelector);
    const specialIds = examService.getSpecialConsideredIds(
      ex.title || ex.id,
      grade,
      canonicalBranch,
      groupBn,
    );

    const evals = cohort.map((st) => {
      const res = resultService.calculateStudentResult({
        examId: ex.title || ex.id,
        student: {
          id: st.id,
          roll: st.roll,
          name: st.name,
          group: groupBn,
          optionalSubject: st.optionalSubject,
          religion: getStudentReligion(st),
        },
        grade,
        branch: canonicalBranch,
        group: groupBn,
      });
      return { st, res };
    });

    const hasMissing = evals.some((e) => Boolean(e.res?.hasMissingMarks));
    const targetEval = evals.find((e) => e.st.id === localMatch.id)?.res;
    if (hasMissing || !targetEval) {
      return {
        examId: ex.id,
        examTitle: ex.title,
        date: ex.date,
        isPublished: false,
        isWithheld: true,
        showMarksheet: false,
        isPassed: false,
        failedCount: 0,
        totalObtained: 0,
        totalFull: 0,
        percentage: 0,
        gpa: 0,
        gpaWithout4th: 0,
        letterGrade: '-',
        meritPosition: null,
        totalCohort: cohort.length,
        meritTier: 'withheld',
      };
    }

    const ranked = computeUnifiedMeritRanking(
      evals.map(({ st, res }) => ({
        id: st.id,
        roll: st.roll,
        hasFailed: res ? !res.isPassed : true,
        failedCount: res?.failedCount ?? 0,
        finalGPA: res?.gpa ?? 0,
        gpaWithout4th: res?.gpaWithout4th ?? 0,
        totalObtained: res?.totalObtainedMarks ?? 0,
        totalFull: res?.totalFullMarks ?? 0,
        obtainedPercentage: res?.obtainedPercentage ?? 0,
      })),
      { publishMaxFailCount: maxFail, specialConsideredIds: specialIds },
    );

    const tier = ranked.tierById.get(localMatch.id) ?? 'withheld';
    const isWithheld = tier === 'withheld';
    const meritPos = isWithheld ? null : ranked.meritById.get(localMatch.id) ?? null;

    const subjectRows = Object.values(targetEval.subjectMarks || {}).map((s) => ({
      code: String(s.subjectCode || ''),
      subjectName: String(s.subjectName || ''),
      fullMarks: Number(s.fullMarks) || 100,
      cq: s.cqStatus === 'A' ? 'A' : s.cq ?? '-',
      mcq: s.mcqStatus === 'A' ? 'A' : s.mcq ?? '-',
      practical: s.practicalStatus === 'A' ? 'A' : s.practical ?? '-',
      total: Number(s.totalMarks) || 0,
      grade: String(s.letterGrade || 'F'),
      point: Number(s.gradePoint) || 0,
      isOptional: Boolean(s.isOptional),
      isAbsent: Boolean(s.hasAbsent),
    }));

    return {
      examId: ex.id,
      examTitle: ex.title,
      date: ex.date,
      isPublished: true,
      isWithheld,
      showMarksheet: !isWithheld && showOnlineMarksheet,
      isPassed: isWithheld ? false : targetEval.isPassed,
      failedCount: isWithheld ? 0 : targetEval.failedCount,
      totalObtained: isWithheld ? 0 : targetEval.totalObtainedMarks,
      totalFull: isWithheld ? 0 : targetEval.totalFullMarks,
      percentage: isWithheld
        ? 0
        : Math.round(
            (targetEval.obtainedPercentage ??
              (targetEval.totalFullMarks > 0
                ? (targetEval.totalObtainedMarks / targetEval.totalFullMarks) * 100
                : 0)) * 10,
          ) / 10,
      gpa: isWithheld ? 0 : targetEval.gpa,
      gpaWithout4th: isWithheld ? 0 : targetEval.gpaWithout4th,
      letterGrade: isWithheld ? '-' : targetEval.letterGrade,
      meritPosition: meritPos,
      totalCohort: cohort.length,
      meritTier: tier,
      ...(!isWithheld && showOnlineMarksheet ? { subjects: subjectRows } : {}),
    };
  });

  const invoices = financeService.getInvoices({ studentId: localMatch.id }) as unknown as Array<Record<string, unknown>>;
  const payments = financeService
    .getPaymentHistory()
    .filter((p) => p.studentId === localMatch.id) as unknown as Array<Record<string, unknown>>;
  const fees = sanitizeFeeSummaryForPortal(invoices, [], payments, localMatch.id);

  const classRoutine = sanitizeClassRoutineForPortal(
    routineService.getRoutines() as unknown as Array<Record<string, unknown>>,
    grade,
    section,
    groupBn,
  );

  const examRoutine = getStoredExamRoutine(
    publishedExams[0]?.title || 'বার্ষিক পরীক্ষা ২০২৬',
    grade,
  ).map((r) => ({
    id: r.id,
    subjectName: r.subjectName,
    examDate: r.examDate,
    dayLabelBn: r.dayLabelBn,
    startTime: r.startTime,
    endTime: r.endTime,
  }));

  const notices = noticeService
    .getNotices()
    .slice(0, 12)
    .map((n) => ({
      id: n.id,
      title: n.title,
      date: n.publishedAt,
      category: n.category || 'সাধারণ',
      body: n.content || '',
    }));

  const certificates: PortalCertificateItem[] = certificateService
    .getCertificatesByStudentId(localMatch.id)
    .map((c) => sanitizeCertificateForPortal(c as unknown as Record<string, unknown>, localMatch.id))
    .filter((c): c is PortalCertificateItem => c !== null);

  return {
    school,
    student,
    attendance,
    examResults,
    fees,
    classRoutine,
    examRoutine,
    notices,
    certificates,
    fetchedAt: new Date().toISOString(),
  };
}

export default function StudentGuardianPortalPage() {
  const [lang, setLang] = useSyncedAppLanguage();
  const isEn = lang === 'en';
  const fmtNum = (val: number | string) => (isEn ? String(val) : toBanglaDigits(val));

  const [loginMode, setLoginMode] = useState<'roll' | 'uid'>('roll');
  const [studentUid, setStudentUid] = useState('');
  const [grade, setGrade] = useState('6th');
  const [group, setGroup] = useState('বিজ্ঞান');
  const [roll, setRoll] = useState('');
  const [passcode, setPasscode] = useState('');
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [activeTab, setActiveTab] = useState<StudentPortalTabKey>('overview');

  const [defaultSchool, setDefaultSchool] = useState<PortalSchoolInfo>({
    schoolName: 'বরইতলী উচ্চ বিদ্যালয়',
    schoolNameEn: 'Baraitali High School',
    eiin: '106184',
    address: '',
    logoUrl: '',
  });
  const [payload, setPayload] = useState<PortalDashboardPayload | null>(null);
  const [lastCredentials, setLastCredentials] = useState<{
    loginMode: 'roll' | 'uid';
    studentUid: string;
    grade: string;
    group: string;
    roll: string;
    passcode: string;
  } | null>(null);

  // Hydrate school branding & optional tab-scoped sessionStorage state
  useEffect(() => {
    try {
      const s = settingsService.getSettings();
      setDefaultSchool({
        schoolName: s.schoolName || 'বরইতলী উচ্চ বিদ্যালয়',
        schoolNameEn: s.schoolNameEn || 'Baraitali High School',
        eiin: s.eiin || '106184',
        address: s.address || '',
        logoUrl: s.schoolLogo || '',
      });
    } catch {
      // Keep default branding
    }
    try {
      const cached = sessionStorage.getItem(PORTAL_SESSION_KEY);
      if (cached) {
        const parsed = JSON.parse(cached) as PortalDashboardPayload;
        if (parsed && parsed.student && parsed.student.id) {
          setPayload(parsed);
        }
      }
    } catch {
      // Ignore corrupt sessionStorage
    }
  }, []);

  const handleToggleLang = (next: AppLanguage) => {
    setLang(next);
    languageService.setLanguage(next);
  };

  const performLoginFetch = async (
    creds: {
      loginMode: 'roll' | 'uid';
      studentUid: string;
      grade: string;
      group: string;
      roll: string;
      passcode: string;
    },
    isRefresh = false,
  ) => {
    const isUpper = creds.grade === '9th' || creds.grade === '10th';
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setErrorMsg('');

    try {
      const res = await fetch(buildApiUrl('/api/public/student-portal'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          creds.loginMode === 'uid'
            ? {
                studentUid: normalizeStudentUid(creds.studentUid),
                passcode: creds.passcode.trim(),
              }
            : {
                grade: creds.grade,
                roll: creds.roll.trim(),
                group: isUpper ? creds.group : 'সাধারণ',
                passcode: creds.passcode.trim(),
              },
        ),
      });

      if (res.status !== 503) {
        const data = (await res.json()) as Partial<PortalDashboardPayload> & {
          success?: boolean;
          error?: string;
        };
        if (!res.ok || !data.success || !data.student) {
          setErrorMsg(
            data.error ||
              (isEn
                ? 'Information did not match. Please verify your details.'
                : 'তথ্য মেলেনি। শ্রেণি, রোল ও নিবন্ধিত মোবাইলের শেষ ৪ ডিজিট যাচাই করুন।'),
          );
          return;
        }

        const localExamRoutine = getStoredExamRoutine(
          data.examResults?.[0]?.examTitle || 'বার্ষিক পরীক্ষা ২০২৬',
          data.student.grade,
        ).map((r) => ({
          id: r.id,
          subjectName: r.subjectName,
          examDate: r.examDate,
          dayLabelBn: r.dayLabelBn,
          startTime: r.startTime,
          endTime: r.endTime,
        }));

        const nextPayload: PortalDashboardPayload = {
          school: data.school || defaultSchool,
          student: data.student,
          attendance: data.attendance || {
            totalDays: 0,
            presentDays: 0,
            absentDays: 0,
            leaveDays: 0,
            attendancePct: data.student.attendancePct ?? null,
            monthlyBreakdown: [],
            recentDays: [],
          },
          examResults: data.examResults || [],
          fees: data.fees || {
            totalBilled: 0,
            totalPaid: 0,
            totalDue: 0,
            pendingCount: 0,
            invoices: [],
            recentPayments: [],
          },
          classRoutine: data.classRoutine || [],
          examRoutine:
            data.examRoutine && data.examRoutine.length > 0 ? data.examRoutine : localExamRoutine,
          notices: data.notices || [],
          certificates: data.certificates || [],
          fetchedAt: data.fetchedAt || new Date().toISOString(),
        };

        setPayload(nextPayload);
        setLastCredentials(creds);
        if (!isRefresh) setActiveTab('overview');
        try {
          sessionStorage.setItem(PORTAL_SESSION_KEY, JSON.stringify(nextPayload));
        } catch {
          // Ignore quota errors
        }
        return;
      }

      // Offline / local dev fallback when server service role key is absent
      const localCandidates =
        creds.loginMode === 'uid'
          ? (() => {
              const uidMatch = studentService.findStudentByUid(creds.studentUid);
              return uidMatch ? [uidMatch] : [];
            })()
          : (() => {
              const rollNorm = toAsciiClean(creds.roll).replace(/\D/g, '').replace(/^0+/, '') || '0';
              const allInGrade = studentService.getStudentsByFilter(creds.grade);
              return allInGrade.filter((s) => {
                const cur = toAsciiClean(s.roll).replace(/\D/g, '').replace(/^0+/, '') || '0';
                const prev = toAsciiClean(s.prevRoll).replace(/\D/g, '').replace(/^0+/, '');
                return cur === rollNorm || (prev && prev === rollNorm);
              });
            })();
      if (localCandidates.length === 0) {
        setErrorMsg(
          isEn
            ? 'Information did not match. Please verify class, roll & mobile.'
            : 'তথ্য মেলেনি। শ্রেণি, রোল ও নিবন্ধিত মোবাইলের শেষ ৪ ডিজিট যাচাই করুন।',
        );
        return;
      }

      let localMatch: (typeof localCandidates)[number] | null = null;
      let allMissingVerifier = true;
      for (const candidate of localCandidates) {
        const check = verifyStudentPortalPasscode(
          candidate as unknown as Record<string, unknown>,
          creds.passcode,
        );
        if (check.verified) {
          localMatch = candidate;
          break;
        }
        if (check.reason !== 'no_verifier_on_record') {
          allMissingVerifier = false;
        }
      }
      if (!localMatch) {
        setErrorMsg(
          allMissingVerifier
            ? isEn
              ? 'No guardian mobile or DOB is on record for this student.'
              : 'এই শিক্ষার্থীর প্রোফাইলে মোবাইল বা জন্মতারিখ যুক্ত নেই।'
            : isEn
              ? 'Information did not match. Verify last 4 digits of guardian mobile.'
              : 'তথ্য মেলেনি। নিবন্ধিত মোবাইলের শেষ ৪ ডিজিট যাচাই করুন।',
        );
        return;
      }

      const offlinePayload = buildOfflineDashboardPayload(localMatch);
      setPayload(offlinePayload);
      setLastCredentials(creds);
      if (!isRefresh) setActiveTab('overview');
      try {
        sessionStorage.setItem(PORTAL_SESSION_KEY, JSON.stringify(offlinePayload));
      } catch {
        // Ignore
      }
    } catch {
      setErrorMsg(
        isEn
          ? 'Could not connect. Please check your internet connection.'
          : 'সংযোগ স্থাপন করা যায়নি। ইন্টারনেট সংযোগ পরীক্ষা করুন।',
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const handleLoginSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (
      (loginMode === 'uid' ? !studentUid.trim() : !roll.trim()) ||
      passcode.trim().length < 4
    ) {
      setErrorMsg(
        isEn
          ? 'Please enter class & roll (or unique student ID) and last 4 digits of registered mobile.'
          : 'শ্রেণি ও রোল (অথবা ইউনিক স্টুডেন্ট আইডি) এবং নিবন্ধিত মোবাইলের শেষ ৪ ডিজিট দিন।',
      );
      return;
    }
    void performLoginFetch({ loginMode, studentUid, grade, group, roll, passcode });
  };

  const handleLogout = () => {
    setPayload(null);
    setPasscode('');
    setLastCredentials(null);
    setErrorMsg('');
    try {
      sessionStorage.removeItem(PORTAL_SESSION_KEY);
    } catch {
      // Ignore
    }
  };

  const handleRefresh = () => {
    if (lastCredentials) {
      void performLoginFetch(lastCredentials, true);
    } else {
      handleLogout();
    }
  };

  if (!payload) {
    return (
      <StudentPortalLoginCard
        school={defaultSchool}
        lang={lang}
        onToggleLang={handleToggleLang}
        loginMode={loginMode}
        setLoginMode={setLoginMode}
        studentUid={studentUid}
        setStudentUid={setStudentUid}
        grade={grade}
        setGrade={setGrade}
        group={group}
        setGroup={setGroup}
        roll={roll}
        setRoll={setRoll}
        passcode={passcode}
        setPasscode={setPasscode}
        loading={loading}
        errorMsg={errorMsg}
        onSubmit={handleLoginSubmit}
      />
    );
  }

  const latestExam =
    payload.examResults.find((e) => !e.isWithheld && e.meritTier !== 'pending') ||
    payload.examResults[0] ||
    null;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 pb-10">
      <StudentPortalHeader
        school={payload.school}
        student={payload.student}
        lang={lang}
        onToggleLang={handleToggleLang}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onRefresh={handleRefresh}
        refreshing={refreshing}
        onLogout={handleLogout}
      />

      <main className="max-w-5xl mx-auto px-3 sm:px-6 pt-4">
        {activeTab === 'overview' && (
          <div className="space-y-4">
            {/* Overview KPI Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <button
                type="button"
                onClick={() => setActiveTab('attendance')}
                className="text-left rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 hover:border-[#0B5D3B]/40 transition cursor-pointer"
              >
                <div className="flex items-center justify-between text-emerald-700 dark:text-emerald-400">
                  <span className="text-[11px] font-extrabold">
                    {isEn ? 'Attendance Rate' : 'উপস্থিতির হার'}
                  </span>
                  <CalendarCheck2 className="w-4 h-4" />
                </div>
                <strong className="text-2xl font-black block mt-1.5">
                  {payload.attendance.attendancePct !== null
                    ? `${fmtNum(payload.attendance.attendancePct)}%`
                    : '—'}
                </strong>
                <span className="text-[11px] text-slate-500 block mt-0.5">
                  {isEn
                    ? `${payload.attendance.presentDays}/${payload.attendance.totalDays} days`
                    : `${fmtNum(payload.attendance.presentDays)}/${fmtNum(payload.attendance.totalDays)} দিন উপস্থিত`}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('results')}
                className="text-left rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 hover:border-[#0B5D3B]/40 transition cursor-pointer"
              >
                <div className="flex items-center justify-between text-amber-700 dark:text-amber-400">
                  <span className="text-[11px] font-extrabold">
                    {isEn ? 'Latest GPA' : 'সর্বশেষ জিপিএ'}
                  </span>
                  <Award className="w-4 h-4" />
                </div>
                <strong className="text-2xl font-black block mt-1.5">
                  {latestExam && !latestExam.isWithheld && latestExam.meritTier !== 'pending'
                    ? fmtNum(latestExam.gpa.toFixed(2))
                    : '—'}
                </strong>
                <span className="text-[11px] text-slate-500 block mt-0.5 truncate">
                  {latestExam
                    ? latestExam.isWithheld
                      ? isEn
                        ? 'Withheld'
                        : 'স্থগিত'
                      : latestExam.examTitle
                    : isEn
                      ? 'No published exam'
                      : 'প্রকাশিত পরীক্ষা নেই'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('fees')}
                className="text-left rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 hover:border-[#0B5D3B]/40 transition cursor-pointer"
              >
                <div className="flex items-center justify-between text-rose-700 dark:text-rose-400">
                  <span className="text-[11px] font-extrabold">
                    {isEn ? 'Pending Due' : 'বকেয়া ফি'}
                  </span>
                  <Wallet className="w-4 h-4" />
                </div>
                <strong className="text-2xl font-black block mt-1.5">
                  {isEn
                    ? `৳${payload.fees.totalDue.toLocaleString('en-US')}`
                    : `৳${toBanglaDigits(payload.fees.totalDue.toLocaleString('en-US'))}`}
                </strong>
                <span className="text-[11px] text-slate-500 block mt-0.5">
                  {isEn
                    ? `${payload.fees.pendingCount} unpaid invoice(s)`
                    : `${fmtNum(payload.fees.pendingCount)} টি বকেয়া ইনভয়েস`}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('profile')}
                className="text-left rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 hover:border-[#0B5D3B]/40 transition cursor-pointer"
              >
                <div className="flex items-center justify-between text-[#0B5D3B] dark:text-emerald-400">
                  <span className="text-[11px] font-extrabold">
                    {isEn ? 'Stipend Status' : 'উপবৃত্তি স্থিতি'}
                  </span>
                  <CheckCircle2 className="w-4 h-4" />
                </div>
                <strong className="text-lg font-black block mt-2">
                  {payload.student.isStipend
                    ? isEn
                      ? 'Active'
                      : 'সক্রিয়'
                    : isEn
                      ? 'General'
                      : 'সাধারণ'}
                </strong>
                <span className="text-[11px] text-slate-500 block mt-0.5 truncate">
                  {payload.student.isStipend
                    ? payload.student.stipendCategory || (isEn ? 'Stipend Student' : 'উপবৃত্তিপ্রাপ্ত')
                    : isEn
                      ? 'No active stipend'
                      : 'কোনো উপবৃত্তি নেই'}
                </span>
              </button>
            </div>

            {/* Quick Summary Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Attendance Snapshot */}
              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-black flex items-center gap-1.5">
                    <CalendarCheck2 className="w-4 h-4 text-[#0B5D3B]" />
                    <span>{isEn ? 'Recent Attendance' : 'সাম্প্রতিক উপস্থিতি'}</span>
                  </h3>
                  <button
                    type="button"
                    onClick={() => setActiveTab('attendance')}
                    className="text-xs font-extrabold text-[#0B5D3B] dark:text-emerald-400 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <span>{isEn ? 'Full Report' : 'পূর্ণ রিপোর্ট'}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
                {payload.attendance.recentDays.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4">
                    {isEn
                      ? 'No attendance entries recorded yet.'
                      : 'এখনো কোনো ডিজিটাল হাজিরা রেকর্ড পাওয়া যায়নি।'}
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {payload.attendance.recentDays.slice(0, 14).map((d) => (
                      <span
                        key={d.date}
                        title={`${d.date}: ${d.status}`}
                        className={`px-2.5 py-1 rounded-lg text-[10.5px] font-mono font-black border ${
                          d.status === 'Present'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800'
                            : d.status === 'Absent'
                              ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800'
                              : 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800'
                        }`}
                      >
                        {d.date.slice(5)} · {d.status[0]}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Latest Notices Snapshot */}
              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-black flex items-center gap-1.5">
                    <Bell className="w-4 h-4 text-[#0B5D3B]" />
                    <span>{isEn ? 'Latest Notices' : 'সর্বশেষ নোটিশ'}</span>
                  </h3>
                  <button
                    type="button"
                    onClick={() => setActiveTab('notices')}
                    className="text-xs font-extrabold text-[#0B5D3B] dark:text-emerald-400 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <span>{isEn ? 'View All' : 'সব দেখুন'}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
                {payload.notices.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4">
                    {isEn ? 'No notices right now.' : 'বর্তমানে কোনো নতুন নোটিশ নেই।'}
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {payload.notices.slice(0, 3).map((n) => (
                      <div key={n.id} className="py-2">
                        <strong className="font-bold block truncate">{n.title}</strong>
                        <span className="text-[10.5px] text-slate-500">
                          {n.category} · {n.date}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Quick Action Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs font-extrabold">
              <button
                type="button"
                onClick={() => setActiveTab('attendance')}
                className="h-11 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 inline-flex items-center justify-center gap-1.5 hover:border-[#0B5D3B]/40 cursor-pointer"
              >
                <CalendarCheck2 className="w-4 h-4 text-[#0B5D3B]" />
                <span>{isEn ? 'Attendance' : 'উপস্থিতি রিপোর্ট'}</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('results')}
                className="h-11 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 inline-flex items-center justify-center gap-1.5 hover:border-[#0B5D3B]/40 cursor-pointer"
              >
                <Award className="w-4 h-4 text-amber-600" />
                <span>{isEn ? 'Results' : 'ফলাফল ও মার্কশিট'}</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('routine')}
                className="h-11 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 inline-flex items-center justify-center gap-1.5 hover:border-[#0B5D3B]/40 cursor-pointer"
              >
                <CalendarDays className="w-4 h-4 text-sky-600" />
                <span>{isEn ? 'Routine' : 'ক্লাস ও পরীক্ষার রুটিন'}</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('fees')}
                className="h-11 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 inline-flex items-center justify-center gap-1.5 hover:border-[#0B5D3B]/40 cursor-pointer"
              >
                <Wallet className="w-4 h-4 text-rose-600" />
                <span>{isEn ? 'Fees' : 'ফি ও রসিদ'}</span>
              </button>
            </div>
          </div>
        )}

        {activeTab === 'attendance' && (
          <StudentAttendanceTab
            school={payload.school}
            student={payload.student}
            attendance={payload.attendance}
            lang={lang}
          />
        )}

        {activeTab === 'results' && (
          <StudentResultsTab examResults={payload.examResults} lang={lang} />
        )}

        {activeTab === 'fees' && (
          <StudentFeesTab student={payload.student} fees={payload.fees} lang={lang} />
        )}

        {activeTab === 'routine' && (
          <StudentRoutineTab
            classRoutine={payload.classRoutine}
            examRoutine={payload.examRoutine}
            lang={lang}
          />
        )}

        {activeTab === 'notices' && <StudentNoticesTab notices={payload.notices} lang={lang} />}

        {activeTab === 'profile' && (
          <StudentProfileCertsTab
            student={payload.student}
            certificates={payload.certificates}
            lang={lang}
          />
        )}
      </main>
    </div>
  );
}

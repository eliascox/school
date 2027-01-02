/**
 * Live Local Report Adapter for "Ask SchoolPro AI"
 *
 * IMPORTANT (Transparency):
 * This repository currently does NOT include a live LLM / external AI API endpoint
 * (no OpenAI / Gemini / Anthropic server route, preserving the Vercel Hobby function limit).
 * Every response returned here is computed deterministically from live local/synced school
 * services (studentService, attendanceService, examService, resultService, financeService,
 * teacherRBACService, teacherAuthService).
 *
 * Future external AI plug-in hook:
 * Pass `{ externalEndpoint: 'https://your-llm-proxy/ask' }` to `runAskSchoolReport()` when
 * you decide to attach a real LLM backend later.
 */

import { studentService, type Student } from '@/services/studentService';
import { attendanceService } from '@/services/attendanceService';
import { examService, type ExamItem } from '@/services/examService';
import { resultService, type StudentExamResult } from '@/services/resultService';
import { financeService } from '@/services/financeService';
import { teacherRBACService } from '@/services/teacherRBACService';
import { teacherAuthService } from '@/services/teacherAuthService';
import { classSectionService } from '@/services/classSectionService';
import { localDateKey } from '@/lib/dateUtils';
import { getGenderBucket, matchesGrade } from '@/lib/dashboardAnalyticsUtils';
import {
  buildAttendanceHeatmapAndChronicFlags,
  formatBdtCurrency,
} from '@/lib/analyticsHubUtils';

export type AskReportLang = 'bn' | 'en';

export type AskReportSource = 'local_school_db' | 'external_ai_api';

export interface AskTraceStep {
  id: string;
  label: string;
  detail?: string;
  status: 'running' | 'done' | 'error';
}

export interface ReportBarDatum {
  key: string;
  label: string;
  value: number;
  pct?: number;
  tone?: 'emerald' | 'teal' | 'amber' | 'rose' | 'slate';
}

export interface ReportTableData {
  columns: string[];
  rows: string[][];
  csvFilename: string;
}

export interface AskReportResponse {
  id: string;
  source: AskReportSource;
  sourceLabel: string;
  title: string;
  summary: string;
  traceSteps: AskTraceStep[];
  metrics?: { label: string; value: string; tone?: 'emerald' | 'amber' | 'rose' | 'slate' }[];
  chart?: {
    title: string;
    items: ReportBarDatum[];
  };
  table?: ReportTableData;
  emptyHint?: string;
  followUpPrompts?: string[];
  generatedAt: string;
}

export interface AskReportAdapterOptions {
  lang?: AskReportLang;
  examTitle?: string;
  date?: string;
  /** Optional future hook to route prompts to a real external LLM backend */
  externalEndpoint?: string;
  signal?: AbortSignal;
}

export const GRADE_SCALE_ORDER = ['A+', 'A', 'A-', 'B', 'C', 'D', 'F'] as const;
export type GradeBucket = (typeof GRADE_SCALE_ORDER)[number];

export interface ExamGradeDistributionSnapshot {
  examTitle: string;
  appeared: number;
  passed: number;
  failed: number;
  gpa5: number;
  avgGpa: number;
  passRate: number;
  pendingCount: number;
  grades: Record<GradeBucket, number>;
  results: StudentExamResult[];
}

const GRADE_LABEL_MAP: Record<string, { gradeKey: string; bn: string; en: string }> = {
  '6th': { gradeKey: '6th', bn: '৬ষ্ঠ শ্রেণি', en: 'Class 6' },
  '7th': { gradeKey: '7th', bn: '৭ম শ্রেণি', en: 'Class 7' },
  '8th': { gradeKey: '8th', bn: '৮ম শ্রেণি', en: 'Class 8' },
  '9th': { gradeKey: '9th', bn: '৯ম শ্রেণি', en: 'Class 9' },
  '10th': { gradeKey: '10th', bn: '১০ম শ্রেণি', en: 'Class 10' },
};

function fmtNum(n: number | string, lang: AskReportLang): string {
  const s = String(n);
  if (lang === 'en') return s;
  return s.replace(/[0-9]/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)]);
}

function fmtMoney(n: number, lang: AskReportLang): string {
  return formatBdtCurrency(n, lang);
}

function normalizePromptText(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)));
}

function parseGradeFromPrompt(norm: string): string | null {
  if (/\b(10|10th|class\s*10)\b|১০ম|দশম/.test(norm)) return '10th';
  if (/\b(9|9th|class\s*9)\b|৯ম|নবম/.test(norm)) return '9th';
  if (/\b(8|8th|class\s*8)\b|৮ম|অষ্টম/.test(norm)) return '8th';
  if (/\b(7|7th|class\s*7)\b|৭ম|সপ্তম/.test(norm)) return '7th';
  if (/\b(6|6th|class\s*6)\b|৬ষ্ঠ|ষষ্ঠ/.test(norm)) return '6th';
  return null;
}

function parseGroupFromPrompt(norm: string): string | null {
  if (/science|বিজ্ঞান/.test(norm)) return 'Science';
  if (/humanities|arts|মানবিক/.test(norm)) return 'Humanities';
  if (/commerce|business|ব্যবসায়|ব্যবসায়/.test(norm)) return 'Commerce';
  return null;
}

function studentMatchesGroup(st: Student, group: string | null): boolean {
  if (!group) return true;
  const g = `${st.group || ''} ${st.branch || ''} ${st.section || ''}`.toLowerCase();
  if (group === 'Science') return /science|বিজ্ঞান/.test(g);
  if (group === 'Humanities') return /humanities|arts|মানবিক/.test(g);
  if (group === 'Commerce') return /commerce|business|ব্যবসায়|ব্যবসায়/.test(g);
  return true;
}

function parseSpecificGradeLetter(norm: string): GradeBucket | null {
  if (/grade\s*a\+|গ্রেড\s*a\+|গ্রেড\s*এ\+|gpa\s*5/.test(norm)) return 'A+';
  if (/grade\s*a-|গ্রেড\s*a-/.test(norm)) return 'A-';
  if (/grade\s*a\b|গ্রেড\s*a\b/.test(norm)) return 'A';
  if (/grade\s*b\b|গ্রেড\s*b\b/.test(norm)) return 'B';
  if (/grade\s*c\b|গ্রেড\s*c\b/.test(norm)) return 'C';
  if (/grade\s*d\b|গ্রেড\s*d\b/.test(norm)) return 'D';
  if (/grade\s*f\b|গ্রেড\s*f\b/.test(norm)) return 'F';
  return null;
}

export function getQuickPromptChips(lang: AskReportLang): string[] {
  if (lang === 'en') {
    return [
      'Show absent classes today',
      'Which subjects have the most fails?',
      'Fee due summary',
      'Class 9 attendance analysis',
      'Show Class 9 Science fail list',
      'Which teachers have pending marks?',
    ];
  }
  return [
    'আজকের অনুপস্থিত শ্রেণিগুলো দেখাও',
    'কোন বিষয়ে ফেল বেশি?',
    'বকেয়া ফি সারসংক্ষেপ',
    'Class 9-এর হাজিরা বিশ্লেষণ',
    'Class 9 Science-এর ফেল লিস্ট দেখাও',
    'কোন শিক্ষকের মার্ক এন্ট্রি বাকি?',
  ];
}

export function resolveActiveExamTitle(preferred?: string): string {
  if (preferred && preferred.trim()) return preferred.trim();
  try {
    const exams: ExamItem[] = examService.getActiveExams?.() || examService.getExams();
    const def = exams.find((e) => e.isDefault) || exams[0];
    return def?.title || '';
  } catch {
    return '';
  }
}

function getAllActiveStudentsSafe(): Student[] {
  try {
    return studentService.getActiveStudents();
  } catch {
    return [];
  }
}

function computeResultsSnapshot(
  examTitle: string,
  filterGrade?: string | null,
  filterGroup?: string | null,
): ExamGradeDistributionSnapshot {
  const grades: Record<GradeBucket, number> = {
    'A+': 0,
    A: 0,
    'A-': 0,
    B: 0,
    C: 0,
    D: 0,
    F: 0,
  };
  const students = getAllActiveStudentsSafe().filter((st) => {
    if (filterGrade && !matchesGrade(st, filterGrade)) return false;
    if (filterGroup && !studentMatchesGroup(st, filterGroup)) return false;
    return true;
  });

  const results: StudentExamResult[] = [];
  let appeared = 0;
  let passed = 0;
  let failed = 0;
  let gpa5 = 0;
  let gpaSum = 0;
  let pendingCount = 0;

  if (!examTitle) {
    return {
      examTitle: '',
      appeared: 0,
      passed: 0,
      failed: 0,
      gpa5: 0,
      avgGpa: 0,
      passRate: 0,
      pendingCount: students.length,
      grades,
      results,
    };
  }

  for (const st of students) {
    const gradeKey = String(st.grade || '6th');
    const branchKey = String(st.branch || st.section || (gradeKey === '9th' || gradeKey === '10th' ? st.group || 'Science' : 'A'));
    try {
      const res = resultService.calculateStudentResult({
        examId: examTitle,
        student: {
          id: st.id,
          roll: String(st.roll || ''),
          name: st.name,
          grade: st.grade,
          section: st.section,
          branch: st.branch,
          group: st.group,
          optionalSubject: st.optionalSubject,
          religion: st.religion,
        },
        grade: gradeKey,
        branch: branchKey,
        group: st.group,
      });
      if (!res || (res.enteredSubjectsCount ?? 0) <= 0) {
        pendingCount++;
        continue;
      }
      appeared++;
      results.push(res);
      const bucket = (GRADE_SCALE_ORDER as readonly string[]).includes(res.letterGrade)
        ? (res.letterGrade as GradeBucket)
        : res.isPassed
          ? 'D'
          : 'F';
      grades[bucket]++;
      if (res.isPassed) {
        passed++;
        gpaSum += res.gpa;
        if (res.gpa >= 5) gpa5++;
      } else {
        failed++;
      }
    } catch {
      pendingCount++;
    }
  }

  return {
    examTitle,
    appeared,
    passed,
    failed,
    gpa5,
    avgGpa: passed > 0 ? Math.round((gpaSum / passed) * 100) / 100 : 0,
    passRate: appeared > 0 ? Math.round((passed / appeared) * 1000) / 10 : 0,
    pendingCount,
    grades,
    results,
  };
}

export function getExamGradeDistributionSnapshot(examTitle?: string): ExamGradeDistributionSnapshot {
  return computeResultsSnapshot(resolveActiveExamTitle(examTitle));
}

function collectTodayAbsentRecords(dateStr: string) {
  const grades = ['6th', '7th', '8th', '9th', '10th'];
  const absentees: {
    id: string;
    name: string;
    roll: string;
    grade: string;
    branch: string;
    guardian: string;
    mobile: string;
    status: string;
  }[] = [];
  const seen = new Set<string>();
  let totalChecked = 0;

  for (const g of grades) {
    const branchCandidates = new Set<string>(['A', 'B', 'C', 'D']);
    try {
      const secs = classSectionService.getSectionsForGrade(g);
      secs.forEach((s) => {
        if (s.name) branchCandidates.add(s.name);
      });
    } catch {}
    if (g === '9th' || g === '10th') {
      branchCandidates.add('Science');
      branchCandidates.add('Humanities');
      branchCandidates.add('Commerce');
      branchCandidates.add('বিজ্ঞান');
      branchCandidates.add('মানবিক');
      branchCandidates.add('ব্যবসায়');
    }

    for (const b of branchCandidates) {
      let rows: ReturnType<typeof attendanceService.getAttendance> = [];
      try {
        rows = attendanceService.getAttendance(dateStr, g, b);
      } catch {
        rows = [];
      }
      if (!Array.isArray(rows) || rows.length === 0) continue;
      for (const rec of rows) {
        const key = `${rec.id}-${g}-${b}`;
        if (seen.has(key)) continue;
        seen.add(key);
        totalChecked++;
        if (rec.status === 'Absent' || rec.status === 'Leave') {
          absentees.push({
            id: rec.id,
            name: rec.name,
            roll: String(rec.roll || ''),
            grade: g,
            branch: b,
            guardian: rec.guardian || '—',
            mobile: rec.mobile || '—',
            status: rec.status,
          });
        }
      }
    }
  }
  return { absentees, totalChecked };
}

function makeSourceLabel(lang: AskReportLang, source: AskReportSource): string {
  if (source === 'external_ai_api') {
    return lang === 'en' ? 'External AI Endpoint' : 'এক্সটার্নাল AI API';
  }
  return lang === 'en'
    ? 'Live School DB · Local Report Engine'
    : 'লাইভ স্কুল ডাটাবেস · Local Report Engine';
}

function buildAbsentReport(lang: AskReportLang, dateStr: string, id: string): AskReportResponse {
  const { absentees, totalChecked } = collectTodayAbsentRecords(dateStr);
  const onlyAbsent = absentees.filter((a) => a.status === 'Absent');
  const onlyLeave = absentees.filter((a) => a.status === 'Leave');

  const classCounts: Record<string, number> = {};
  for (const a of absentees) {
    classCounts[a.grade] = (classCounts[a.grade] || 0) + 1;
  }

  return {
    id,
    source: 'local_school_db',
    sourceLabel: makeSourceLabel(lang, 'local_school_db'),
    title:
      lang === 'en'
        ? `Absent & Leave Report (${dateStr})`
        : `আজকের অনুপস্থিত ও ছুটি তালিকা (${dateStr})`,
    summary:
      totalChecked === 0
        ? lang === 'en'
          ? `No daily roll-call records have been saved yet for ${dateStr}.`
          : `${dateStr} তারিখের কোনো দৈনিক রোল কল এখনো সংরক্ষিত হয়নি।`
        : lang === 'en'
          ? `Found ${onlyAbsent.length} absent and ${onlyLeave.length} on leave out of ${totalChecked} recorded students today.`
          : `আজ মোট ${fmtNum(totalChecked, lang)} জন রেকর্ডকৃত শিক্ষার্থীর মধ্যে ${fmtNum(onlyAbsent.length, lang)} জন অনুপস্থিত এবং ${fmtNum(onlyLeave.length, lang)} জন ছুটিতে রয়েছে।`,
    traceSteps: [
      { id: 't1', label: lang === 'en' ? 'Read daily attendance storage' : 'দৈনিক হাজিরা স্টোরেজ পড়া হয়েছে', detail: dateStr, status: 'done' },
      { id: 't2', label: lang === 'en' ? 'Filter Absent / Leave rows' : 'অনুপস্থিত ও ছুটি আলাদা করা হয়েছে', detail: `${absentees.length} rows`, status: 'done' },
    ],
    metrics: [
      { label: lang === 'en' ? 'Checked' : 'রেকর্ডকৃত', value: fmtNum(totalChecked, lang), tone: 'slate' },
      { label: lang === 'en' ? 'Absent' : 'অনুপস্থিত', value: fmtNum(onlyAbsent.length, lang), tone: 'rose' },
      { label: lang === 'en' ? 'On Leave' : 'ছুটিতে', value: fmtNum(onlyLeave.length, lang), tone: 'amber' },
    ],
    chart:
      Object.keys(classCounts).length > 0
        ? {
            title: lang === 'en' ? 'Absences by Class' : 'শ্রেণিভিত্তিক অনুপস্থিতি',
            items: Object.entries(classCounts).map(([g, cnt]) => ({
              key: g,
              label: GRADE_LABEL_MAP[g]?.[lang] || g,
              value: cnt,
              tone: 'rose',
            })),
          }
        : undefined,
    table:
      absentees.length > 0
        ? {
            columns:
              lang === 'en'
                ? ['Roll', 'Name', 'Class', 'Status', 'Guardian Phone']
                : ['রোল', 'নাম', 'শ্রেণি', 'অবস্থা', 'অভিভাবকের ফোন'],
            rows: absentees.slice(0, 60).map((a) => [
              a.roll,
              a.name,
              `${GRADE_LABEL_MAP[a.grade]?.[lang] || a.grade} (${a.branch})`,
              a.status === 'Absent'
                ? lang === 'en'
                  ? 'Absent'
                  : 'অনুপস্থিত'
                : lang === 'en'
                  ? 'Leave'
                  : 'ছুটি',
              a.mobile,
            ]),
            csvFilename: `absent-report-${dateStr}.csv`,
          }
        : undefined,
    emptyHint:
      totalChecked === 0
        ? lang === 'en'
          ? 'Open Daily Attendance to submit roll-call for today.'
          : 'দৈনিক হাজিরা পেজে গিয়ে আজকের রোল কল সম্পন্ন করুন।'
        : absentees.length === 0
          ? lang === 'en'
            ? 'Great! Everyone recorded today is present.'
            : 'দারুণ! আজ রেকর্ডকৃত সকল শিক্ষার্থী উপস্থিত।'
          : undefined,
    followUpPrompts:
      lang === 'en'
        ? ['Show grade distribution', 'Fee due summary']
        : ['গ্রেড বিভাজন দেখাও', 'বকেয়া ফি সারসংক্ষেপ'],
    generatedAt: new Date().toISOString(),
  };
}

function buildFailOrGradeReport(
  lang: AskReportLang,
  examTitle: string,
  filterGrade: string | null,
  filterGroup: string | null,
  specificGrade: GradeBucket | null,
  id: string,
): AskReportResponse {
  const snap = computeResultsSnapshot(examTitle, filterGrade, filterGroup);
  const scopeLabel = [
    filterGrade ? GRADE_LABEL_MAP[filterGrade]?.[lang] || filterGrade : lang === 'en' ? 'All Classes' : 'সকল শ্রেণি',
    filterGroup ? filterGroup : '',
  ]
    .filter(Boolean)
    .join(' · ');

  const targetRows = specificGrade
    ? snap.results.filter((r) => r.letterGrade === specificGrade)
    : snap.results.filter((r) => !r.isPassed);

  const isFailMode = !specificGrade || specificGrade === 'F';
  const title = specificGrade && specificGrade !== 'F'
    ? lang === 'en'
      ? `Grade ${specificGrade} Students (${scopeLabel})`
      : `গ্রেড ${specificGrade} শিক্ষার্থী তালিকা (${scopeLabel})`
    : lang === 'en'
      ? `Fail List (${scopeLabel})`
      : `ফেল তালিকা (${scopeLabel})`;

  return {
    id,
    source: 'local_school_db',
    sourceLabel: makeSourceLabel(lang, 'local_school_db'),
    title,
    summary:
      snap.appeared === 0
        ? lang === 'en'
          ? `No graded exam results found for ${scopeLabel}${examTitle ? ` (${examTitle})` : ''}.`
          : `${scopeLabel}${examTitle ? ` (${examTitle})` : ''}-এ এখনো কোনো নম্বর এন্ট্রিকৃত ফলাফল পাওয়া যায়নি।`
        : lang === 'en'
          ? `${targetRows.length} student(s) matched out of ${snap.appeared} appeared students (${snap.passRate}% pass rate).`
          : `${fmtNum(snap.appeared, lang)} জন পরীক্ষার্থীর মধ্যে ${fmtNum(targetRows.length, lang)} জন পাওয়া গেছে (পাশের হার: ${fmtNum(snap.passRate, lang)}%)।`,
    traceSteps: [
      { id: 't1', label: lang === 'en' ? 'Load active exam configuration' : 'সক্রিয় পরীক্ষার তথ্য লোড হয়েছে', detail: examTitle || 'None', status: 'done' },
      { id: 't2', label: lang === 'en' ? 'Evaluate students via resultService' : 'resultService দিয়ে ফলাফল গণনা সম্পন্ন', detail: `${snap.appeared} evaluated`, status: 'done' },
    ],
    metrics: [
      { label: lang === 'en' ? 'Appeared' : 'পরীক্ষার্থী', value: fmtNum(snap.appeared, lang), tone: 'slate' },
      { label: lang === 'en' ? 'Pass Rate' : 'পাশের হার', value: `${fmtNum(snap.passRate, lang)}%`, tone: snap.passRate >= 70 ? 'emerald' : 'amber' },
      { label: lang === 'en' ? 'Matched' : 'তালিকাভুক্ত', value: fmtNum(targetRows.length, lang), tone: isFailMode ? 'rose' : 'emerald' },
    ],
    chart:
      snap.appeared > 0
        ? {
            title: lang === 'en' ? 'Grade Breakdown' : 'গ্রেড বিভাজন',
            items: GRADE_SCALE_ORDER.map((gr) => ({
              key: gr,
              label: gr,
              value: snap.grades[gr],
              pct: Math.round((snap.grades[gr] / snap.appeared) * 100),
              tone: gr === 'A+' || gr === 'A' ? 'emerald' : gr === 'F' ? 'rose' : gr === 'A-' || gr === 'B' ? 'teal' : 'amber',
            })),
          }
        : undefined,
    table:
      targetRows.length > 0
        ? {
            columns:
              lang === 'en'
                ? ['Roll', 'Name', 'Class', 'GPA / Grade', isFailMode ? 'Failed Subjects' : 'Total Marks']
                : ['রোল', 'নাম', 'শ্রেণি', 'GPA / গ্রেড', isFailMode ? 'ফেল বিষয়সমূহ' : 'মোট নম্বর'],
            rows: targetRows.slice(0, 60).map((r) => [
              r.studentRoll,
              r.studentName,
              `${GRADE_LABEL_MAP[r.grade]?.[lang] || r.grade}${r.group && r.group !== 'সাধারণ' ? ` (${r.group})` : ''}`,
              `${r.gpa.toFixed(2)} (${r.letterGrade})`,
              isFailMode
                ? (r.failedSubjects || []).join(', ') || '—'
                : `${r.totalObtainedMarks} / ${r.totalFullMarks}`,
            ]),
            csvFilename: `${isFailMode ? 'fail-list' : `grade-${specificGrade}`}.csv`,
          }
        : undefined,
    emptyHint:
      snap.appeared > 0 && targetRows.length === 0
        ? lang === 'en'
          ? 'No students fall in this category for the current exam.'
          : 'বর্তমান পরীক্ষায় এই ক্যাটাগরিতে কোনো শিক্ষার্থী নেই।'
        : undefined,
    followUpPrompts:
      lang === 'en'
        ? ['Weakest subjects analysis', 'Who is absent today?']
        : ['কোন বিষয়ে সবচেয়ে বেশি ফেল?', 'কোন শিক্ষকের মার্ক এন্ট্রি বাকি?'],
    generatedAt: new Date().toISOString(),
  };
}

function buildPendingMarksReport(lang: AskReportLang, examTitle: string, id: string): AskReportResponse {
  const teachers = (() => {
    try {
      const a = teacherRBACService.getTeachers() || [];
      return a.length > 0 ? a : teacherAuthService.getAllTeachers() || [];
    } catch {
      return [];
    }
  })();

  const assignments = (() => {
    try {
      return teacherRBACService.getSubjectAssignments() || [];
    } catch {
      return [];
    }
  })();

  const students = getAllActiveStudentsSafe();
  const pendingByTeacher = new Map<string, { name: string; subjects: number; pendingStudents: number; details: string[] }>();

  for (const asg of assignments) {
    const tName =
      teachers.find((t) => ('id' in t ? t.id : '') === asg.teacherId)?.name ||
      asg.teacherId ||
      '—';
    const classStudents = students.filter((st) => matchesGrade(st, asg.classId));
    if (classStudents.length === 0) continue;

    let entered = 0;
    for (const st of classStudents) {
      try {
        const res = resultService.calculateStudentResult({
          examId: examTitle,
          student: {
            id: st.id,
            roll: String(st.roll || ''),
            name: st.name,
            grade: st.grade,
            section: st.section,
            branch: st.branch,
            group: st.group,
            optionalSubject: st.optionalSubject,
            religion: st.religion,
          },
          grade: String(st.grade || '6th'),
          branch: String(st.branch || st.section || 'A'),
          group: st.group,
        });
        const subjEntry = res
          ? Object.values(res.subjectMarks || {}).find(
              (sm) => sm.subjectName === asg.subjectId || sm.subjectCode === asg.subjectId,
            )
          : undefined;
        if (subjEntry?.hasMarks) entered++;
      } catch {}
    }

    const left = Math.max(0, classStudents.length - entered);
    if (left > 0) {
      const cur = pendingByTeacher.get(tName) || { name: tName, subjects: 0, pendingStudents: 0, details: [] };
      cur.subjects++;
      cur.pendingStudents += left;
      cur.details.push(`${asg.classId} ${asg.subjectId} (${left})`);
      pendingByTeacher.set(tName, cur);
    }
  }

  const list = Array.from(pendingByTeacher.values()).sort((a, b) => b.pendingStudents - a.pendingStudents);

  return {
    id,
    source: 'local_school_db',
    sourceLabel: makeSourceLabel(lang, 'local_school_db'),
    title: lang === 'en' ? 'Teachers with Pending Marks' : 'যে শিক্ষকদের মার্ক এন্ট্রি বাকি',
    summary:
      assignments.length === 0
        ? lang === 'en'
          ? 'No teacher subject assignments found yet. Assign teachers in Teachers & Staff.'
          : 'এখনো কোনো শিক্ষকের বিষয় বণ্টন পাওয়া যায়নি। Teachers & Staff মেনু থেকে বিষয় বণ্টন করুন।'
        : list.length === 0
          ? lang === 'en'
            ? `All ${assignments.length} assigned subjects appear complete for ${examTitle || 'the active exam'}.`
            : `${examTitle || 'সক্রিয় পরীক্ষায়'} বণ্টনকৃত সব (${fmtNum(assignments.length, lang)}টি) বিষয়ের নম্বর এন্ট্রি সম্পন্ন!`
          : lang === 'en'
            ? `${list.length} teacher(s) still have pending mark entries for ${examTitle || 'the active exam'}.`
            : `${examTitle || 'সক্রিয় পরীক্ষায়'} ${fmtNum(list.length, lang)} জন শিক্ষকের নম্বর এন্ট্রি এখনো বাকি রয়েছে।`,
    traceSteps: [
      { id: 't1', label: lang === 'en' ? 'Read teacher subject assignments' : 'শিক্ষক বিষয় বণ্টন পড়া হয়েছে', detail: `${assignments.length} assigned`, status: 'done' },
      { id: 't2', label: lang === 'en' ? 'Cross-check active exam mark coverage' : 'পরীক্ষার নম্বর এন্ট্রি যাচাই সম্পন্ন', detail: `${list.length} pending`, status: 'done' },
    ],
    metrics: [
      { label: lang === 'en' ? 'Assignments' : 'মোট বণ্টন', value: fmtNum(assignments.length, lang), tone: 'slate' },
      { label: lang === 'en' ? 'Pending Teachers' : 'বাকি শিক্ষক', value: fmtNum(list.length, lang), tone: list.length > 0 ? 'amber' : 'emerald' },
    ],
    chart:
      list.length > 0
        ? {
            title: lang === 'en' ? 'Pending Marks by Teacher' : 'শিক্ষকভিত্তিক বাকি নম্বর',
            items: list.slice(0, 6).map((t, i) => ({
              key: `${i}-${t.name}`,
              label: t.name.split(' ').slice(0, 2).join(' '),
              value: t.pendingStudents,
              tone: 'amber',
            })),
          }
        : undefined,
    table:
      list.length > 0
        ? {
            columns:
              lang === 'en'
                ? ['Teacher', 'Pending Subjects', 'Pending Entries', 'Details']
                : ['শিক্ষক', 'বাকি বিষয়', 'বাকি এন্ট্রি', 'বিবরণ'],
            rows: list.map((t) => [
              t.name,
              fmtNum(t.subjects, lang),
              fmtNum(t.pendingStudents, lang),
              t.details.slice(0, 3).join(', '),
            ]),
            csvFilename: 'pending-marks-by-teacher.csv',
          }
        : undefined,
    followUpPrompts:
      lang === 'en'
        ? ['Show Class 9 Science fail list', 'Show grade distribution']
        : ['Class 9 Science-এর ফেল লিস্ট দেখাও', 'গ্রেড বিভাজন দেখাও'],
    generatedAt: new Date().toISOString(),
  };
}

function buildWeakSubjectsReport(lang: AskReportLang, examTitle: string, id: string): AskReportResponse {
  const snap = computeResultsSnapshot(examTitle);
  const agg = new Map<string, { name: string; pass: number; fail: number; total: number }>();

  for (const r of snap.results) {
    for (const sm of Object.values(r.subjectMarks || {})) {
      if (!sm.hasMarks) continue;
      const cur = agg.get(sm.subjectName) || { name: sm.subjectName, pass: 0, fail: 0, total: 0 };
      cur.total++;
      if (sm.isPassed !== false && sm.letterGrade !== 'F') cur.pass++;
      else cur.fail++;
      agg.set(sm.subjectName, cur);
    }
  }

  const ranked = Array.from(agg.values())
    .map((s) => ({ ...s, passRate: Math.round((s.pass / Math.max(1, s.total)) * 100) }))
    .sort((a, b) => b.fail - a.fail || a.passRate - b.passRate);

  return {
    id,
    source: 'local_school_db',
    sourceLabel: makeSourceLabel(lang, 'local_school_db'),
    title: lang === 'en' ? 'Subject Failure Hotspots' : 'বিষয়ভিত্তিক ফেল ও দুর্বলতা বিশ্লেষণ',
    summary:
      ranked.length === 0
        ? lang === 'en'
          ? 'No entered subject marks available yet for analysis.'
          : 'বিশ্লেষণের জন্য এখনো পর্যাপ্ত নম্বর এন্ট্রি পাওয়া যায়নি।'
        : lang === 'en'
          ? `Highest failures: ${ranked[0].name} (${ranked[0].fail} failed, ${ranked[0].passRate}% pass rate).`
          : `সবচেয়ে বেশি ফেল: ${ranked[0].name} (${fmtNum(ranked[0].fail, lang)} জন ফেল, পাশের হার ${fmtNum(ranked[0].passRate, lang)}%)।`,
    traceSteps: [
      { id: 't1', label: lang === 'en' ? 'Aggregate subject pass/fail counts' : 'বিষয়ভিত্তিক পাস/ফেল একত্রীকরণ', detail: `${ranked.length} subjects`, status: 'done' },
    ],
    chart:
      ranked.length > 0
        ? {
            title: lang === 'en' ? 'Failures by Subject (Top 6)' : 'শীর্ষ ফেল হওয়া ৬টি বিষয়',
            items: ranked.slice(0, 6).map((s) => ({
              key: s.name,
              label: s.name.slice(0, 14),
              value: s.fail,
              pct: s.passRate,
              tone: s.fail > 0 ? 'rose' : 'emerald',
            })),
          }
        : undefined,
    table:
      ranked.length > 0
        ? {
            columns: lang === 'en' ? ['Subject', 'Appeared', 'Passed', 'Failed', 'Pass %'] : ['বিষয়', 'পরীক্ষার্থী', 'পাস', 'ফেল', 'পাশের হার'],
            rows: ranked.slice(0, 15).map((s) => [
              s.name,
              fmtNum(s.total, lang),
              fmtNum(s.pass, lang),
              fmtNum(s.fail, lang),
              `${fmtNum(s.passRate, lang)}%`,
            ]),
            csvFilename: 'subject-failure-hotspots.csv',
          }
        : undefined,
    followUpPrompts:
      lang === 'en'
        ? ['Show grade distribution', 'Fee due summary']
        : ['গ্রেড বিভাজন দেখাও', 'বকেয়া ফি সারসংক্ষেপ'],
    generatedAt: new Date().toISOString(),
  };
}

function buildFeeDueReport(lang: AskReportLang, id: string): AskReportResponse {
  const students = getAllActiveStudentsSafe();
  let stats = { totalCollectedAll: 0, todayCollected: 0, totalDueAll: 0 };
  let classRows: { gradeName: string; totalStudents: number; studentsWithDue: number; totalDue: number }[] = [];
  try {
    const history = financeService.getPaymentHistory();
    stats = financeService.getFeeCollectionStats(history);
    const ledgers = financeService.getAllStudentLedgers();
    classRows = financeService.getClassWiseDueReport(
      ledgers,
      students.map((s) => ({ id: s.id, grade: s.grade || '6th', name: s.name, roll: s.roll, section: s.section })),
    );
  } catch {}

  return {
    id,
    source: 'local_school_db',
    sourceLabel: makeSourceLabel(lang, 'local_school_db'),
    title: lang === 'en' ? 'Fee Collection & Due Summary' : 'ফি আদায় ও বকেয়া সারসংক্ষেপ',
    summary:
      lang === 'en'
        ? `Collected ${fmtMoney(stats.totalCollectedAll, lang)} total (${fmtMoney(stats.todayCollected, lang)} today) · Total due: ${fmtMoney(stats.totalDueAll, lang)}.`
        : `মোট আদায় ${fmtMoney(stats.totalCollectedAll, lang)} (আজ ${fmtMoney(stats.todayCollected, lang)}) · সর্বমোট বকেয়া: ${fmtMoney(stats.totalDueAll, lang)}।`,
    traceSteps: [
      { id: 't1', label: lang === 'en' ? 'Read finance payment history & ledgers' : 'ফি লেজার ও আদায় ইতিহাস পড়া হয়েছে', detail: `${classRows.length} classes`, status: 'done' },
    ],
    metrics: [
      { label: lang === 'en' ? 'Collected' : 'মোট আদায়', value: fmtMoney(stats.totalCollectedAll, lang), tone: 'emerald' },
      { label: lang === 'en' ? 'Today' : 'আজ আদায়', value: fmtMoney(stats.todayCollected, lang), tone: 'slate' },
      { label: lang === 'en' ? 'Total Due' : 'মোট বকেয়া', value: fmtMoney(stats.totalDueAll, lang), tone: 'rose' },
    ],
    chart:
      classRows.length > 0
        ? {
            title: lang === 'en' ? 'Due Amount by Class' : 'শ্রেণিভিত্তিক বকেয়া',
            items: classRows.map((c) => ({
              key: c.gradeName,
              label: c.gradeName,
              value: Math.round(c.totalDue),
              tone: c.totalDue > 0 ? 'rose' : 'emerald',
            })),
          }
        : undefined,
    table:
      classRows.length > 0
        ? {
            columns: lang === 'en' ? ['Class', 'Students', 'With Due', 'Total Due'] : ['শ্রেণি', 'শিক্ষার্থী', 'বকেয়া সংখ্যা', 'বকেয়া (৳)'],
            rows: classRows.map((c) => [
              c.gradeName,
              fmtNum(c.totalStudents, lang),
              fmtNum(c.studentsWithDue, lang),
              fmtMoney(c.totalDue, lang),
            ]),
            csvFilename: 'fee-due-summary.csv',
          }
        : undefined,
    followUpPrompts:
      lang === 'en'
        ? ['Who is absent today?', 'Show grade distribution']
        : ['আজকের অনুপস্থিত শিক্ষার্থী কারা?', 'গ্রেড বিভাজন দেখাও'],
    generatedAt: new Date().toISOString(),
  };
}

function buildStudentOverviewReport(lang: AskReportLang, id: string): AskReportResponse {
  const students = getAllActiveStudentsSafe();
  const male = students.filter((s) => getGenderBucket(s) === 'male').length;
  const female = students.filter((s) => getGenderBucket(s) === 'female').length;
  const byGrade = Object.keys(GRADE_LABEL_MAP).map((gk) => {
    const list = students.filter((s) => matchesGrade(s, gk));
    return {
      key: gk,
      label: GRADE_LABEL_MAP[gk][lang],
      total: list.length,
      male: list.filter((s) => getGenderBucket(s) === 'male').length,
      female: list.filter((s) => getGenderBucket(s) === 'female').length,
    };
  });

  return {
    id,
    source: 'local_school_db',
    sourceLabel: makeSourceLabel(lang, 'local_school_db'),
    title: lang === 'en' ? 'Active Student Demographics' : 'সক্রিয় শিক্ষার্থী পরিসংখ্যান',
    summary:
      lang === 'en'
        ? `${students.length} active students (${male} boys, ${female} girls) across Classes 6–10.`
        : `৬ষ্ঠ থেকে ১০ম শ্রেণি পর্যন্ত মোট ${fmtNum(students.length, lang)} জন সক্রিয় শিক্ষার্থী (${fmtNum(male, lang)} জন ছাত্র, ${fmtNum(female, lang)} জন ছাত্রী)।`,
    traceSteps: [
      { id: 't1', label: lang === 'en' ? 'Query active student roster (TC excluded)' : 'সক্রিয় শিক্ষার্থী তালিকা গণনা (TC বাদে)', detail: `${students.length} active`, status: 'done' },
    ],
    metrics: [
      { label: lang === 'en' ? 'Active' : 'মোট সক্রিয়', value: fmtNum(students.length, lang), tone: 'emerald' },
      { label: lang === 'en' ? 'Boys' : 'ছাত্র', value: fmtNum(male, lang), tone: 'slate' },
      { label: lang === 'en' ? 'Girls' : 'ছাত্রী', value: fmtNum(female, lang), tone: 'slate' },
    ],
    chart: {
      title: lang === 'en' ? 'Enrollment by Class' : 'শ্রেণিভিত্তিক শিক্ষার্থী',
      items: byGrade.map((g) => ({ key: g.key, label: g.label, value: g.total, tone: 'emerald' })),
    },
    table: {
      columns: lang === 'en' ? ['Class', 'Boys', 'Girls', 'Total'] : ['শ্রেণি', 'ছাত্র', 'ছাত্রী', 'মোট'],
      rows: byGrade.map((g) => [g.label, fmtNum(g.male, lang), fmtNum(g.female, lang), fmtNum(g.total, lang)]),
      csvFilename: 'student-demographics.csv',
    },
    generatedAt: new Date().toISOString(),
  };
}

function buildClassAttendanceAnalysisReport(
  lang: AskReportLang,
  gradeKey: string,
  dateStr: string,
  id: string,
): AskReportResponse {
  const gradeLabel = GRADE_LABEL_MAP[gradeKey]?.[lang] || gradeKey;
  const students = getAllActiveStudentsSafe().filter((s) => matchesGrade(s, gradeKey));
  const allowedIds = new Set(students.map((s) => s.id));
  const heatmap = buildAttendanceHeatmapAndChronicFlags({
    allowedStudentIds: allowedIds,
    dateRange: '30d',
    todayStr: dateStr,
  });

  const dayCells = heatmap.dates
    .map((d) => heatmap.cellsByDateGrade[`${d}::${gradeKey}`])
    .filter((c): c is NonNullable<typeof c> => Boolean(c));

  const avgRate =
    dayCells.length > 0
      ? Math.round(dayCells.reduce((s, c) => s + c.rate, 0) / dayCells.length)
      : 0;

  return {
    id,
    source: 'local_school_db',
    sourceLabel: makeSourceLabel(lang, 'local_school_db'),
    title:
      lang === 'en'
        ? `${gradeLabel} Attendance Analysis (Last 30 Days)`
        : `${gradeLabel} হাজিরা বিশ্লেষণ (গত ৩০ দিন)`,
    summary:
      dayCells.length === 0
        ? lang === 'en'
          ? `No saved roll-call records found for ${gradeLabel} in the last 30 days.`
          : `গত ৩০ দিনে ${gradeLabel}-এর কোনো সংরক্ষিত রোল-কল রেকর্ড পাওয়া যায়নি।`
        : lang === 'en'
          ? `Average attendance is ${avgRate}% across ${dayCells.length} recorded days (${heatmap.chronicAbsentees.length} student(s) flagged with ≥10% absence).`
          : `মোট ${fmtNum(dayCells.length, lang)}টি রোল-কল দিনে গড় উপস্থিতি ${fmtNum(avgRate, lang)}% (নিয়মিত অনুপস্থিত ফ্ল্যাগ: ${fmtNum(heatmap.chronicAbsentees.length, lang)} জন)।`,
    traceSteps: [
      {
        id: 't1',
        label: lang === 'en' ? `Filter active students in ${gradeLabel}` : `${gradeLabel}-এর সক্রিয় শিক্ষার্থী ফিল্টার`,
        detail: `${students.length} students`,
        status: 'done',
      },
      {
        id: 't2',
        label: lang === 'en' ? 'Scan saved 30-day attendance & chronic flags' : 'গত ৩০ দিনের রোল কল ও ক্রনিক অনুপস্থিতি যাচাই',
        detail: `${dayCells.length} days`,
        status: 'done',
      },
    ],
    metrics: [
      { label: lang === 'en' ? 'Students' : 'শিক্ষার্থী', value: fmtNum(students.length, lang), tone: 'slate' },
      { label: lang === 'en' ? 'Avg Rate' : 'গড় হার', value: `${fmtNum(avgRate, lang)}%`, tone: avgRate >= 80 ? 'emerald' : 'amber' },
      { label: lang === 'en' ? 'Chronic Flag' : 'ক্রনিক ফ্ল্যাগ', value: fmtNum(heatmap.chronicAbsentees.length, lang), tone: heatmap.chronicAbsentees.length > 0 ? 'rose' : 'emerald' },
    ],
    chart:
      dayCells.length > 0
        ? {
            title: lang === 'en' ? 'Recent Roll-Call Attendance (%)' : 'সাম্প্রতিক রোল-কল উপস্থিতি (%)',
            items: dayCells.slice(-6).map((c) => ({
              key: c.date,
              label: c.shortDate,
              value: c.rate,
              tone: c.rate >= 80 ? 'emerald' : c.rate >= 60 ? 'amber' : 'rose',
            })),
          }
        : undefined,
    table:
      heatmap.chronicAbsentees.length > 0
        ? {
            columns:
              lang === 'en'
                ? ['Roll', 'Name', 'Absent/Days', 'Rate %', 'Phone']
                : ['রোল', 'নাম', 'অনুপস্থিত/দিন', 'হার %', 'ফোন'],
            rows: heatmap.chronicAbsentees.slice(0, 20).map((r) => [
              r.roll,
              r.name,
              `${fmtNum(r.absentDays, lang)}/${fmtNum(r.daysRecorded, lang)}`,
              `${fmtNum(r.absenceRatePct, lang)}%`,
              r.mobile,
            ]),
            csvFilename: `${gradeKey}-attendance-analysis.csv`,
          }
        : undefined,
    emptyHint:
      dayCells.length === 0
        ? lang === 'en'
          ? 'Submit daily roll-call in Attendance to populate 30-day trends.'
          : '৩০ দিনের ট্রেন্ড দেখতে দৈনিক হাজিরা পেজে রোল কল সংরক্ষণ করুন।'
        : undefined,
    followUpPrompts:
      lang === 'en'
        ? ['Show absent classes today', 'Fee due summary']
        : ['আজকের অনুপস্থিত শ্রেণিগুলো দেখাও', 'বকেয়া ফি সারসংক্ষেপ'],
    generatedAt: new Date().toISOString(),
  };
}

export async function runAskSchoolReport(
  prompt: string,
  options: AskReportAdapterOptions = {},
): Promise<AskReportResponse> {
  const lang: AskReportLang = options.lang || 'bn';
  const examTitle = resolveActiveExamTitle(options.examTitle);
  const dateStr = options.date || localDateKey();
  const id = `rep-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  // Optional future external LLM endpoint hook
  if (options.externalEndpoint) {
    const res = await fetch(options.externalEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt, lang, examTitle, date: dateStr }),
      signal: options.signal,
    });
    if (!res.ok) {
      throw new Error(`External AI endpoint returned HTTP ${res.status}`);
    }
    const json = (await res.json()) as Partial<AskReportResponse>;
    return {
      id: json.id || id,
      source: 'external_ai_api',
      sourceLabel: makeSourceLabel(lang, 'external_ai_api'),
      title: json.title || prompt,
      summary: json.summary || '',
      traceSteps: json.traceSteps || [],
      metrics: json.metrics,
      chart: json.chart,
      table: json.table,
      followUpPrompts: json.followUpPrompts,
      generatedAt: json.generatedAt || new Date().toISOString(),
    };
  }

  const norm = normalizePromptText(prompt);
  if (!norm) {
    return buildStudentOverviewReport(lang, id);
  }

  const parsedGrade = parseGradeFromPrompt(norm);

  if (parsedGrade && /attendance|হাজিরা|উপস্থিতি/.test(norm) && !/আজকের|today/.test(norm)) {
    return buildClassAttendanceAnalysisReport(lang, parsedGrade, dateStr, id);
  }

  if (/absent|leave|attendance|অনুপস্থিত|হাজিরা|ছুটি/.test(norm)) {
    return buildAbsentReport(lang, dateStr, id);
  }

  if (/pending|teacher|mark\s*entry|শিক্ষক|মার্ক\s*এন্ট্রি|নম্বর\s*এন্ট্রি|বাকি/.test(norm) && !/ফি|fee|due|বকেয়া|বকেয়া/.test(norm)) {
    return buildPendingMarksReport(lang, examTitle, id);
  }

  if (/fee|due|payment|collection|বকেয়া|বকেয়া|ফি|আদায়|আদায়/.test(norm)) {
    return buildFeeDueReport(lang, id);
  }

  if (/weak|hotspot|subject\s*fail|কোন\s*বিষয়|কোন\s*বিষয়|দুর্বল\s*বিষয়/.test(norm)) {
    return buildWeakSubjectsReport(lang, examTitle, id);
  }

  const specificGrade = parseSpecificGradeLetter(norm);
  if (specificGrade || /fail|ফেল|অকৃতকার্য/.test(norm)) {
    return buildFailOrGradeReport(
      lang,
      examTitle,
      parseGradeFromPrompt(norm),
      parseGroupFromPrompt(norm),
      specificGrade,
      id,
    );
  }

  if (/grade|distribution|gpa|গ্রেড|বিভাজন|ফলাফল|result/.test(norm)) {
    const snap = computeResultsSnapshot(examTitle, parseGradeFromPrompt(norm), parseGroupFromPrompt(norm));
    return {
      id,
      source: 'local_school_db',
      sourceLabel: makeSourceLabel(lang, 'local_school_db'),
      title: lang === 'en' ? `Grade Distribution (${examTitle || 'Exam'})` : `গ্রেড বিভাজন (${examTitle || 'পরীক্ষা'})`,
      summary:
        snap.appeared === 0
          ? lang === 'en'
            ? 'No graded marks entered yet for the active exam.'
            : 'সক্রিয় পরীক্ষায় এখনো কোনো নম্বর এন্ট্রি করা হয়নি।'
          : lang === 'en'
            ? `${snap.appeared} appeared · ${snap.passRate}% pass rate · Avg GPA ${snap.avgGpa.toFixed(2)} · GPA 5.00: ${snap.gpa5}.`
            : `${fmtNum(snap.appeared, lang)} জন পরীক্ষার্থী · পাশের হার ${fmtNum(snap.passRate, lang)}% · গড় GPA ${snap.avgGpa.toFixed(2)} · GPA 5.00: ${fmtNum(snap.gpa5, lang)} জন।`,
      traceSteps: [
        { id: 't1', label: lang === 'en' ? 'Compute active exam grade buckets (A+ to F)' : 'A+ থেকে F গ্রেড বিভাজন গণনা', detail: `${snap.appeared} students`, status: 'done' },
      ],
      metrics: [
        { label: lang === 'en' ? 'Pass Rate' : 'পাশের হার', value: `${fmtNum(snap.passRate, lang)}%`, tone: 'emerald' },
        { label: lang === 'en' ? 'Avg GPA' : 'গড় GPA', value: snap.avgGpa.toFixed(2), tone: 'slate' },
        { label: 'GPA 5.00', value: fmtNum(snap.gpa5, lang), tone: 'emerald' },
      ],
      chart:
        snap.appeared > 0
          ? {
              title: lang === 'en' ? 'Grade Distribution (A+ to F)' : 'গ্রেড বিভাজন (A+ থেকে F)',
              items: GRADE_SCALE_ORDER.map((gr) => ({
                key: gr,
                label: gr,
                value: snap.grades[gr],
                pct: Math.round((snap.grades[gr] / snap.appeared) * 100),
                tone: gr === 'A+' || gr === 'A' ? 'emerald' : gr === 'F' ? 'rose' : gr === 'A-' || gr === 'B' ? 'teal' : 'amber',
              })),
            }
          : undefined,
      table: {
        columns: lang === 'en' ? ['Grade', 'Students', 'Share %'] : ['গ্রেড', 'শিক্ষার্থী', 'শতকরা হার'],
        rows: GRADE_SCALE_ORDER.map((gr) => [
          gr,
          fmtNum(snap.grades[gr], lang),
          `${snap.appeared > 0 ? Math.round((snap.grades[gr] / snap.appeared) * 100) : 0}%`,
        ]),
        csvFilename: 'grade-distribution.csv',
      },
      followUpPrompts:
        lang === 'en'
          ? ['Show Class 9 Science fail list', 'Weakest subjects analysis']
          : ['Class 9 Science-এর ফেল লিস্ট দেখাও', 'কোন বিষয়ে সবচেয়ে বেশি ফেল?'],
      generatedAt: new Date().toISOString(),
    };
  }

  // Fallback / general student demographics summary
  return buildStudentOverviewReport(lang, id);
}

export function buildReportCsvContent(table: ReportTableData): string {
  const esc = (cell: string) => {
    const safe = String(cell ?? '').replace(/"/g, '""');
    return `"${safe}"`;
  };
  const lines = [
    table.columns.map(esc).join(','),
    ...table.rows.map((row) => row.map(esc).join(',')),
  ];
  // UTF-8 BOM ensures crisp Bengali rendering when opened in Microsoft Excel
  return `\uFEFF${lines.join('\r\n')}`;
}

export function downloadReportCsv(table: ReportTableData): void {
  if (typeof document === 'undefined') return;
  const csv = buildReportCsvContent(table);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = table.csvFilename || 'school-report.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

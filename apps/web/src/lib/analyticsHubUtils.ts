import type { AppLanguage } from '@/services/languageService';
import type { Student } from '@/services/studentService';
import type { SubjectHeatmapCell } from '@/components/dashboard/SubjectPerformanceHeatmap';
import type {
  ClassDemographicRow,
  ClassOrderItem,
  GroupStreamRow,
} from '@/lib/dashboardAnalyticsUtils';
import type { MonthlyClassAttendanceItem } from '@/components/dashboard/MonthlyAttendanceChart';
import { toBanglaDigits } from '@/lib/academicSessionUtils';
import { resultService } from '@/services/resultService';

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
}

export const EMPTY_GRADE_SNAPSHOT: ExamGradeDistributionSnapshot = {
  examTitle: '',
  appeared: 0,
  passed: 0,
  failed: 0,
  gpa5: 0,
  avgGpa: 0,
  passRate: 0,
  pendingCount: 0,
  grades: { 'A+': 0, A: 0, 'A-': 0, B: 0, C: 0, D: 0, F: 0 },
};

/**
 * On-demand exam grade distribution calculator (never called automatically on initial /dashboard mount).
 */
export function computeExamGradeDistributionSnapshot(
  students: Student[],
  examTitle: string,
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
  if (!examTitle || students.length === 0) {
    return { ...EMPTY_GRADE_SNAPSHOT, examTitle, grades, pendingCount: students.length };
  }

  let appeared = 0;
  let passed = 0;
  let failed = 0;
  let gpa5 = 0;
  let gpaSum = 0;
  let pendingCount = 0;

  for (const st of students) {
    const gradeKey = String(st.grade || '6th');
    const branchKey = String(
      st.branch || st.section || (gradeKey === '9th' || gradeKey === '10th' ? st.group || 'Science' : 'A'),
    );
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
  };
}

export type AnalyticsHubTab = 'overview' | 'subject' | 'attendance' | 'streams';
export type AnalyticsDateRange = '7d' | '30d' | 'this_month' | 'all';

export function parseAnalyticsHubTab(raw: string | null | undefined): AnalyticsHubTab {
  const val = (raw || '').trim().toLowerCase();
  if (val === 'subject' || val === 'performance') return 'subject';
  if (val === 'attendance') return 'attendance';
  if (val === 'streams' || val === 'demographics') return 'streams';
  return 'overview';
}

export function buildAnalyticsRedirectHref(legacyTab?: string | null): string {
  const mapped = parseAnalyticsHubTab(legacyTab);
  return `/dashboard?analytics=${mapped}#analytics-hub`;
}

/**
 * Formats Bangladeshi Taka (৳) using Indian/BD lakh-crore grouping (e.g. ৳27,31,500 / ৳২৭,৩১,৫০০).
 */
export function formatBdtCurrency(amount: number, lang: AppLanguage): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  try {
    const locale = lang === 'en' ? 'en-IN' : 'bn-BD';
    return `৳${new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(safe)}`;
  } catch {
    return `৳${safe}`;
  }
}

/**
 * Formats a date explicitly in Asia/Dhaka (UTC+6) timezone.
 */
export function formatDhakaDate(date: Date | string, lang: AppLanguage): string {
  const d = typeof date === 'string' ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) return typeof date === 'string' ? date : '';
  try {
    return new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'bn-BD', {
      timeZone: 'Asia/Dhaka',
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(d);
  } catch {
    return d.toDateString();
  }
}

export function computeFeeCollectionMetrics(
  totalCollected: number,
  totalDue: number,
): {
  totalBilled: number;
  collectionRatePct: number;
} {
  const collected = Math.max(0, Number(totalCollected) || 0);
  const due = Math.max(0, Number(totalDue) || 0);
  const totalBilled = collected + due;
  const collectionRatePct =
    totalBilled > 0 ? Math.min(100, Math.round((collected / totalBilled) * 1000) / 10) : 0;
  return { totalBilled, collectionRatePct };
}

export interface DayClassAttendanceCell {
  date: string;
  shortDate: string;
  gradeKey: string;
  present: number;
  absent: number;
  leave: number;
  total: number;
  rate: number;
}

export interface ChronicAbsenteeRow {
  studentId: string;
  name: string;
  roll: string;
  grade: string;
  branch: string;
  mobile: string;
  daysRecorded: number;
  absentDays: number;
  absenceRatePct: number;
  maxConsecutiveAbsent: number;
}

export interface AttendanceHeatmapSnapshot {
  dates: string[];
  cellsByDateGrade: Record<string, DayClassAttendanceCell>;
  chronicAbsentees: ChronicAbsenteeRow[];
  totalRecordsScanned: number;
}

function isDateWithinRange(dateStr: string, todayStr: string, range: AnalyticsDateRange): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  if (range === 'all') return true;
  if (range === 'this_month') {
    return dateStr.slice(0, 7) === todayStr.slice(0, 7);
  }
  const [ty, tm, td] = todayStr.split('-').map(Number);
  const [dy, dm, dd] = dateStr.split('-').map(Number);
  const todayMs = Date.UTC(ty, (tm || 1) - 1, td || 1);
  const dateMs = Date.UTC(dy, (dm || 1) - 1, dd || 1);
  const diffDays = Math.floor((todayMs - dateMs) / 86_400_000);
  const maxDays = range === '7d' ? 7 : 30;
  return diffDays >= 0 && diffDays < maxDays;
}

/**
 * Single-pass scan over saved `sms_attendance_YYYY-MM-DD_*` keys in localStorage
 * to compute Class × Day heatmap cells and Chronic Absenteeism (>=10% or >=3 consecutive absences).
 */
export function buildAttendanceHeatmapAndChronicFlags(params: {
  allowedStudentIds: Set<string>;
  dateRange: AnalyticsDateRange;
  todayStr: string;
  storage?: Pick<Storage, 'length' | 'key' | 'getItem'> | null;
}): AttendanceHeatmapSnapshot {
  const { allowedStudentIds, dateRange, todayStr } = params;
  const store =
    params.storage !== undefined
      ? params.storage
      : typeof window !== 'undefined'
        ? window.localStorage
        : null;

  if (!store) {
    return { dates: [], cellsByDateGrade: {}, chronicAbsentees: [], totalRecordsScanned: 0 };
  }

  const cellsByDateGrade: Record<string, DayClassAttendanceCell> = {};
  const datesSet = new Set<string>();
  const studentTimeline = new Map<
    string,
    {
      name: string;
      roll: string;
      grade: string;
      branch: string;
      mobile: string;
      byDate: Map<string, 'Present' | 'Absent' | 'Leave'>;
    }
  >();

  let totalRecordsScanned = 0;
  const keyRegex = /^sms_attendance_(\d{4}-\d{2}-\d{2})_(\d+(?:st|nd|rd|th))(?:[-_](.*))?$/i;

  try {
    for (let i = 0; i < store.length; i++) {
      const k = store.key(i);
      if (!k || !k.startsWith('sms_attendance_')) continue;
      const m = k.match(keyRegex);
      if (!m) continue;
      const dateStr = m[1];
      const gradeKey = m[2].toLowerCase();
      const branchFromKey = m[3] || '';
      if (!isDateWithinRange(dateStr, todayStr, dateRange)) continue;

      const raw = store.getItem(k);
      if (!raw) continue;
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        continue;
      }
      if (!Array.isArray(parsed) || parsed.length === 0) continue;

      datesSet.add(dateStr);
      const cellKey = `${dateStr}::${gradeKey}`;
      const cell = cellsByDateGrade[cellKey] || {
        date: dateStr,
        shortDate: dateStr.slice(5),
        gradeKey,
        present: 0,
        absent: 0,
        leave: 0,
        total: 0,
        rate: 0,
      };

      for (const item of parsed) {
        const rec = item as {
          id?: string;
          name?: string;
          roll?: string;
          grade?: string;
          branch?: string;
          mobile?: string;
          status?: string;
        };
        if (!rec.id) continue;
        if (allowedStudentIds.size > 0 && !allowedStudentIds.has(rec.id)) continue;

        totalRecordsScanned++;
        const status: 'Present' | 'Absent' | 'Leave' =
          rec.status === 'Absent' ? 'Absent' : rec.status === 'Leave' ? 'Leave' : 'Present';

        cell.total++;
        if (status === 'Present') cell.present++;
        else if (status === 'Absent') cell.absent++;
        else cell.leave++;

        const cur = studentTimeline.get(rec.id) || {
          name: rec.name || '—',
          roll: String(rec.roll || ''),
          grade: rec.grade || gradeKey,
          branch: rec.branch || branchFromKey || 'A',
          mobile: rec.mobile || '—',
          byDate: new Map<string, 'Present' | 'Absent' | 'Leave'>(),
        };
        cur.byDate.set(dateStr, status);
        studentTimeline.set(rec.id, cur);
      }

      if (cell.total > 0) {
        cell.rate = Math.round((cell.present / cell.total) * 100);
        cellsByDateGrade[cellKey] = cell;
      }
    }
  } catch {}

  const dates = Array.from(datesSet).sort().slice(-14);

  const chronicAbsentees: ChronicAbsenteeRow[] = [];
  for (const [studentId, info] of studentTimeline.entries()) {
    const orderedDates = Array.from(info.byDate.keys()).sort();
    const daysRecorded = orderedDates.length;
    if (daysRecorded === 0) continue;

    let absentDays = 0;
    let streak = 0;
    let maxConsecutiveAbsent = 0;
    for (const d of orderedDates) {
      if (info.byDate.get(d) === 'Absent') {
        absentDays++;
        streak++;
        if (streak > maxConsecutiveAbsent) maxConsecutiveAbsent = streak;
      } else {
        streak = 0;
      }
    }

    const absenceRatePct = Math.round((absentDays / daysRecorded) * 100);
    const isChronic =
      maxConsecutiveAbsent >= 3 || (daysRecorded >= 2 && absenceRatePct >= 10 && absentDays > 0);
    if (isChronic) {
      chronicAbsentees.push({
        studentId,
        name: info.name,
        roll: info.roll,
        grade: info.grade,
        branch: info.branch,
        mobile: info.mobile,
        daysRecorded,
        absentDays,
        absenceRatePct,
        maxConsecutiveAbsent,
      });
    }
  }

  chronicAbsentees.sort(
    (a, b) =>
      b.maxConsecutiveAbsent - a.maxConsecutiveAbsent ||
      b.absenceRatePct - a.absenceRatePct ||
      b.absentDays - a.absentDays,
  );

  return {
    dates,
    cellsByDateGrade,
    chronicAbsentees,
    totalRecordsScanned,
  };
}

export interface SubjectCohortMatrix {
  subjects: string[];
  grades: ClassOrderItem[];
  lookup: Record<string, SubjectHeatmapCell>;
}

export function buildSubjectCohortMatrix(
  rows: SubjectHeatmapCell[],
  grades: ClassOrderItem[],
): SubjectCohortMatrix {
  const subjectSet = new Set<string>();
  const lookup: Record<string, SubjectHeatmapCell> = {};
  for (const r of rows) {
    subjectSet.add(r.subjectName);
    lookup[`${r.gradeKey}::${r.subjectName}`] = r;
  }
  return {
    subjects: Array.from(subjectSet).sort((a, b) => a.localeCompare(b, 'bn')),
    grades,
    lookup,
  };
}

export interface EarlyWarningItem {
  id: string;
  severity: 'danger' | 'warning' | 'success';
  title: string;
  detail: string;
  metric: string;
  href: string;
}

export function buildEarlyWarningItems(params: {
  lang: AppLanguage;
  failedStudentsCount: number;
  appearedCount: number;
  lowAttendanceClasses: { gradeLabel: string; rate: number }[];
  chronicAbsentCount: number;
  totalDue: number;
  studentsWithDueCount: number;
}): EarlyWarningItem[] {
  const isBn = params.lang === 'bn';
  const fmt = (n: number) => (isBn ? toBanglaDigits(n) : String(n));
  const warnings: EarlyWarningItem[] = [];

  if (params.failedStudentsCount > 0) {
    warnings.push({
      id: 'warn-fails',
      severity: 'danger',
      title: isBn ? 'ফলাফলে ঝুঁকিপূর্ণ শিক্ষার্থী' : 'Students At Academic Risk',
      detail: isBn
        ? `${fmt(params.appearedCount)} পরীক্ষার্থীর মধ্যে ${fmt(params.failedStudentsCount)} জন এক বা একাধিক বিষয়ে অকৃতকার্য`
        : `${params.failedStudentsCount} of ${params.appearedCount} appeared students failed ≥1 subject`,
      metric: `${fmt(params.failedStudentsCount)}`,
      href: '/dashboard/exam/results',
    });
  }

  if (params.chronicAbsentCount > 0) {
    warnings.push({
      id: 'warn-chronic',
      severity: 'danger',
      title: isBn ? 'নিয়মিত অনুপস্থিতি সতর্কতা (১০%+)' : 'Chronic Absenteeism Flag (≥10%)',
      detail: isBn
        ? `${fmt(params.chronicAbsentCount)} জন শিক্ষার্থী টানা বা ১০%+-এর বেশি অনুপস্থিত`
        : `${params.chronicAbsentCount} students flagged with ≥10% or consecutive absences`,
      metric: `${fmt(params.chronicAbsentCount)}`,
      href: '/dashboard/academic/attendance',
    });
  } else if (params.lowAttendanceClasses.length > 0) {
    const worst = params.lowAttendanceClasses[0];
    warnings.push({
      id: 'warn-low-att',
      severity: 'warning',
      title: isBn ? 'কম উপস্থিতির শ্রেণি (<৮০%)' : 'Low Attendance Classes (<80%)',
      detail: isBn
        ? `${worst.gradeLabel} (${fmt(worst.rate)}%) সহ ${fmt(params.lowAttendanceClasses.length)}টি শ্রেণিতে নজর প্রয়োজন`
        : `${params.lowAttendanceClasses.length} class(es) below 80% target (lowest: ${worst.gradeLabel} ${worst.rate}%)`,
      metric: `${fmt(worst.rate)}%`,
      href: '/dashboard/academic/attendance',
    });
  }

  if (params.totalDue > 0) {
    warnings.push({
      id: 'warn-dues',
      severity: params.studentsWithDueCount > 20 ? 'warning' : 'warning',
      title: isBn ? 'বকেয়া ফি আদায় নজরদারি' : 'Outstanding Fee Dues',
      detail: isBn
        ? `${fmt(params.studentsWithDueCount)} জন শিক্ষার্থীর মোট বকেয়া ${formatBdtCurrency(params.totalDue, params.lang)}`
        : `${params.studentsWithDueCount} students with ${formatBdtCurrency(params.totalDue, params.lang)} due`,
      metric: formatBdtCurrency(params.totalDue, params.lang),
      href: '/dashboard/finance?tab=student_fees&sub=due_report',
    });
  }

  if (warnings.length === 0) {
    warnings.push({
      id: 'warn-ok',
      severity: 'success',
      title: isBn ? 'সব প্রধান সূচক স্বাভাবিক' : 'All Core Signals Healthy',
      detail: isBn
        ? 'বর্তমান ফিল্টারে কোনো জরুরি ঝুঁকিপূর্ণ সতর্কতা পাওয়া যায়নি।'
        : 'No critical academic, attendance, or dues alerts in the current filter.',
      metric: isBn ? 'স্বাভাবিক' : 'OK',
      href: '/dashboard',
    });
  }

  return warnings;
}

export function buildAnalyticsHubCsv(params: {
  tab: AnalyticsHubTab;
  lang: AppLanguage;
  subjectRows: SubjectHeatmapCell[];
  attendanceItems: MonthlyClassAttendanceItem[];
  demographics: ClassDemographicRow[];
  groupStats: GroupStreamRow[];
}): { filename: string; csv: string } {
  const esc = (v: string | number) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const isBn = params.lang === 'bn';
  let headers: string[] = [];
  let rows: (string | number)[][] = [];
  let filename = `analytics-${params.tab}.csv`;

  if (params.tab === 'subject') {
    headers = isBn
      ? ['শ্রেণি', 'বিষয়', 'মূল্যায়িত', 'পাস', 'ফেল', 'পাসের হার (%)', 'গড় নম্বর']
      : ['Class', 'Subject', 'Assessed', 'Passed', 'Failed', 'Pass Rate (%)', 'Avg Marks'];
    rows = params.subjectRows.map((r) => [
      r.gradeLabel,
      r.subjectName,
      r.assessedCount,
      r.passCount,
      r.failCount,
      r.passRate,
      r.avgMarks,
    ]);
  } else if (params.tab === 'attendance') {
    headers = isBn
      ? ['শ্রেণি', 'মোট শিক্ষার্থী', 'ছাত্র', 'ছাত্রী', 'গড় উপস্থিতি (%)', 'আজকের হার (%)']
      : ['Class', 'Total Students', 'Boys', 'Girls', 'Monthly Rate (%)', 'Today Rate (%)'];
    rows = params.attendanceItems.map((a) => [
      a.gradeLabel,
      a.total,
      a.boys,
      a.girls,
      a.attendanceRate,
      a.todayRate ?? a.attendanceRate,
    ]);
  } else if (params.tab === 'streams') {
    headers = isBn
      ? ['শ্রেণি', 'ছাত্র', 'ছাত্রী', 'মুসলিম', 'হিন্দু', 'অন্যান্য', 'মোট']
      : ['Class', 'Boys', 'Girls', 'Muslim', 'Hindu', 'Other', 'Total'];
    rows = params.demographics.map((d) => [
      d.gradeLabel,
      d.male,
      d.female,
      d.muslim,
      d.hindu,
      d.buddhist + d.christian + d.other + d.unspecified,
      d.total,
    ]);
    if (params.groupStats.length > 0) {
      rows.push([]);
      rows.push(
        isBn
          ? ['বিভাগ (৯ম–১০ম)', 'বিজ্ঞান', 'মানবিক', 'ব্যবসায়', 'সাধারণ/অনির্ধারিত', 'মোট']
          : ['Stream (9th–10th)', 'Science', 'Humanities', 'Business', 'General/Unassigned', 'Total'],
      );
      for (const g of params.groupStats) {
        rows.push([
          g.gradeLabel,
          g.scienceTotal,
          g.humanitiesTotal,
          g.commerceTotal,
          g.generalTotal + g.unassignedTotal,
          g.total,
        ]);
      }
    }
  } else {
    filename = 'analytics-overview.csv';
    headers = isBn
      ? ['শ্রেণি', 'মোট শিক্ষার্থী', 'ছাত্র', 'ছাত্রী', 'গড় উপস্থিতি (%)']
      : ['Class', 'Total Students', 'Boys', 'Girls', 'Attendance Rate (%)'];
    const attByGrade = new Map(params.attendanceItems.map((a) => [a.gradeKey, a.attendanceRate]));
    rows = params.demographics.map((d) => [
      d.gradeLabel,
      d.total,
      d.male,
      d.female,
      attByGrade.get(d.gradeKey) ?? 0,
    ]);
  }

  const csv = `\uFEFF${[headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\r\n')}`;
  return { filename, csv };
}

export function triggerCsvDownload(filename: string, csv: string): void {
  if (typeof document === 'undefined') return;
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function countStudentsWithDue(
  students: Student[],
  allLedgers: Record<string, { totalDue?: number }>,
): number {
  let cnt = 0;
  for (const s of students) {
    const ledger = allLedgers[s.id];
    if (ledger && (Number(ledger.totalDue) || 0) > 0) {
      cnt++;
    }
  }
  return cnt;
}

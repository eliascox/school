/**
 * Pure Utilities for `/dashboard/academic/marksheet` (Official Marksheet & Print Studio):
 *  - Dynamic Class 9–10 Group <-> Branch auto-sync
 *  - Bengali & English roll parsing, searching & sorting
 *  - Centralized Merit Position computation aligned with `resultService`
 *  - Selective Batch Print filtering (Selected, Passed Only, Roll Range, Full Class)
 *  - Synchronous Vector QR SVG path builder (zero async flash on immediate print)
 */

import QRCode from 'qrcode';
import { toAsciiDigits, toBanglaDigits } from '@/lib/omr/omrTemplates';
import type { PassEvaluationMode } from '@/services/resultService';
import type { StudentProfile } from '@/components/OfficialMarksheetSheet';
import {
  getEnglishAddress,
  getEnglishSchoolName,
  type SchoolSettings,
} from '@/services/settingsService';
import {
  computeUnifiedMeritRanking,
  type UnifiedMeritTier,
} from '@/lib/meritRankingUtils';

export type MarksheetBorderPreset =
  | 'classic_double'
  | 'emerald_gold'
  | 'royal_navy'
  | 'minimal'
  | 'custom_png';

export type MarksheetBatchFilterMode =
  | 'selected'
  | 'passed_only'
  | 'roll_range'
  | 'all';

export type MarksheetStatusFilter = 'all' | 'passed' | 'failed';

export interface EvaluatedMarksheetItem<TData = unknown> {
  student: StudentProfile;
  marksheetData: TData;
  totalObtained: number;
  totalFull: number;
  obtainedPercentage: number;
  gpaWithout4th: number;
  finalGPA: number;
  overallGrade: string;
  hasFailed: boolean;
  failedCount: number;
  /** Official unified class merit rank across passed, published fail tiers, and specially approved students */
  meritPosition: number | null;
  meritTier?: UnifiedMeritTier;
  totalClassStudents: number;
}

export const MARKSHEET_BORDER_PRESETS: Array<{
  id: Exclude<MarksheetBorderPreset, 'custom_png'>;
  labelBn: string;
  descBn: string;
  accentHex: string;
}> = [
  {
    id: 'classic_double',
    labelBn: 'ক্লাসিক বোর্ড',
    descBn: 'দ্বৈত কালো ফ্রেম ও কোণ অলংকরণ',
    accentHex: '#0f172a',
  },
  {
    id: 'emerald_gold',
    labelBn: 'এমেরাল্ড ও গোল্ড',
    descBn: 'প্রাতিষ্ঠানিক সবুজ ও সোনালি রেখা',
    accentHex: '#0B5D3B',
  },
  {
    id: 'royal_navy',
    labelBn: 'রয়্যাল নেভি',
    descBn: 'গাঢ় নীল ফরমাল একাডেমিক বর্ডার',
    accentHex: '#0f294a',
  },
  {
    id: 'minimal',
    labelBn: 'মিনিমাল ক্লিন',
    descBn: 'হালকা একক বর্ডার (ইংক-সেভার)',
    accentHex: '#334155',
  },
];

/**
 * Parses Bengali ("০৫", "১২") or English ("05", "12") roll strings to an integer.
 */
export function normalizeMarksheetRollNumber(roll: string | number | null | undefined): number {
  const ascii = toAsciiDigits(String(roll ?? '')).replace(/\D/g, '');
  if (!ascii) return Number.MAX_SAFE_INTEGER;
  const parsed = parseInt(ascii, 10);
  return Number.isFinite(parsed) ? parsed : Number.MAX_SAFE_INTEGER;
}

/**
 * Normalizes Grade + Group + Branch so Class 9–10 groups ALWAYS stay synced with
 * their matching storage branch ('Science' | 'Humanities' | 'Commerce').
 */
export function resolveBranchForGradeAndGroup(
  grade: string,
  branch: string,
  group: string,
): { normalizedBranch: string; normalizedGroupBn: string } {
  const is9or10 = grade === '9th' || grade === '10th';
  if (!is9or10) {
    const cleanSec = ['A', 'B', 'C'].includes(branch) ? branch : 'A';
    return { normalizedBranch: cleanSec, normalizedGroupBn: 'সাধারণ' };
  }

  const raw = `${group || ''} ${branch || ''}`.toLowerCase();
  if (raw.includes('মানবিক') || raw.includes('humanities') || raw.includes('arts')) {
    return { normalizedBranch: 'Humanities', normalizedGroupBn: 'মানবিক' };
  }
  if (raw.includes('ব্যবসা') || raw.includes('commerce') || raw.includes('business')) {
    return { normalizedBranch: 'Commerce', normalizedGroupBn: 'ব্যবসায় শিক্ষা' };
  }
  return { normalizedBranch: 'Science', normalizedGroupBn: 'বিজ্ঞান' };
}

/**
 * Formats an English ordinal string (1st, 2nd, 3rd, 4th, 11th, 21st...).
 */
export function formatMeritPositionEn(position: number | null | undefined): string {
  if (!position || position <= 0) return '—';
  const mod100 = position % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${position}th`;
  const mod10 = position % 10;
  if (mod10 === 1) return `${position}st`;
  if (mod10 === 2) return `${position}nd`;
  if (mod10 === 3) return `${position}rd`;
  return `${position}th`;
}

/**
 * Formats a Bangla ordinal string (১ম, ২য়, ৩য়, ৪র্থ, ৫ম...).
 */
export function formatMeritPositionBn(position: number | null | undefined): string {
  if (!position || position <= 0) return '—';
  const bn = toBanglaDigits(position);
  if (position === 1) return `${bn}ম`;
  if (position === 2 || position === 3) return `${bn}য়`;
  if (position === 4) return `${bn}র্থ`;
  if (position >= 5 && position <= 10) return `${bn}ম`;
  return `${bn}তম`;
}

export interface MarksheetSummaryCalcShape {
  totalObtained: number;
  totalFull: number;
  gpaWithout4th: number;
  finalGPA: number;
  overallGrade: string;
  hasFailed: boolean;
  subjects?: Array<{ isPassed?: boolean; isJointSlave?: boolean }>;
}

/**
 * Evaluates all students in a class/section/group in a SINGLE pass (using the centralized
 * `evaluateSubjectGradeAndPass` engine inside `generateStudentMarksheetData`) and attaches
 * TRUE Merit Positions strictly among 100% passed students (GPA -> GPA w/o 4th -> Total -> Roll asc).
 */
export function evaluateClassMarksheetsWithMerit<TData extends MarksheetSummaryCalcShape>(
  students: StudentProfile[],
  buildMarksheetData: (student: StudentProfile) => TData,
  _context?: {
    selectedExam: string;
    selectedGrade: string;
    selectedBranch: string;
    passMode?: PassEvaluationMode;
    publishMaxFailCount?: number | null;
    specialConsideredIds?: string[];
  },
): EvaluatedMarksheetItem<TData>[] {
  const totalClassStudents = students.length;

  const rawItems: EvaluatedMarksheetItem<TData>[] = students.map((student) => {
    const marksheetData = buildMarksheetData(student);
    const totalFull = marksheetData.totalFull;
    const totalObtained = marksheetData.totalObtained;
    const obtainedPercentage =
      totalFull > 0 ? Number(((totalObtained / totalFull) * 100).toFixed(1)) : 0;

    const hasFailed = Boolean(marksheetData.hasFailed);
    const finalGPA = hasFailed ? 0 : marksheetData.finalGPA;
    const gpaWithout4th = hasFailed ? 0 : marksheetData.gpaWithout4th;
    const overallGrade = hasFailed ? 'F' : marksheetData.overallGrade;
    const failedCount = Array.isArray(marksheetData.subjects)
      ? marksheetData.subjects.filter((s) => !s.isJointSlave && s.isPassed === false).length
      : hasFailed
        ? 1
        : 0;

    return {
      student,
      marksheetData,
      totalObtained,
      totalFull,
      obtainedPercentage,
      gpaWithout4th,
      finalGPA,
      overallGrade,
      hasFailed,
      failedCount,
      meritPosition: null,
      totalClassStudents,
    };
  });

  // Compute unified Merit Positions:
  // Passed (GPA) -> Failed Tiers within limit (Total Marks) -> Special Approval (in approval order)
  const { meritById, tierById } = computeUnifiedMeritRanking(
    rawItems.map((it) => ({
      id: it.student.id,
      roll: it.student.roll,
      hasFailed: it.hasFailed,
      failedCount: it.failedCount,
      finalGPA: it.finalGPA,
      gpaWithout4th: it.gpaWithout4th,
      totalObtained: it.totalObtained,
      totalFull: it.totalFull,
      obtainedPercentage: it.obtainedPercentage,
    })),
    {
      publishMaxFailCount: _context?.publishMaxFailCount ?? null,
      specialConsideredIds: _context?.specialConsideredIds || [],
    },
  );

  return rawItems.map((item) => ({
    ...item,
    meritPosition: meritById.get(item.student.id) ?? null,
    meritTier: tierById.get(item.student.id),
  }));
}

/**
 * Filters the student directory by Bengali/English roll or name + pass/fail status,
 * without altering each student's true meritPosition.
 */
export function filterMarksheetDirectory<TData>(
  items: EvaluatedMarksheetItem<TData>[],
  options: {
    searchQuery: string;
    statusFilter: MarksheetStatusFilter;
  },
): EvaluatedMarksheetItem<TData>[] {
  const q = (options.searchQuery || '').trim().toLowerCase();
  const qAscii = toAsciiDigits(q);

  return items.filter((item) => {
    if (options.statusFilter === 'passed' && item.hasFailed) return false;
    if (options.statusFilter === 'failed' && !item.hasFailed) return false;
    if (!q) return true;
    const nameMatch = item.student.name.toLowerCase().includes(q);
    const rollRaw = String(item.student.roll || '').toLowerCase();
    const rollAscii = toAsciiDigits(rollRaw);
    const rollMatch = rollRaw.includes(q) || rollAscii.includes(qAscii);
    return nameMatch || rollMatch;
  });
}

/**
 * Resolves exact students to include in Selective Batch Print:
 *  - 'selected': checkbox-checked students
 *  - 'passed_only': 100% passed students
 *  - 'roll_range': students whose numeric roll falls within [rollFrom..rollTo] (Bangla or English digits)
 *  - 'all': full class/section/group
 */
export function filterMarksheetBatchStudents<TData>(
  items: EvaluatedMarksheetItem<TData>[],
  options: {
    mode: MarksheetBatchFilterMode;
    selectedIds: string[];
    rollFrom?: string;
    rollTo?: string;
  },
): EvaluatedMarksheetItem<TData>[] {
  if (options.mode === 'all') {
    return items;
  }
  if (options.mode === 'passed_only') {
    return items.filter((it) => !it.hasFailed);
  }
  if (options.mode === 'selected') {
    const idSet = new Set(options.selectedIds);
    return items.filter((it) => idSet.has(it.student.id));
  }

  // 'roll_range'
  const fromRaw = toAsciiDigits(String(options.rollFrom ?? '')).replace(/\D/g, '');
  const toRaw = toAsciiDigits(String(options.rollTo ?? '')).replace(/\D/g, '');
  const fromNum = fromRaw ? parseInt(fromRaw, 10) : 1;
  const toNum = toRaw ? parseInt(toRaw, 10) : Number.MAX_SAFE_INTEGER;
  const minR = Math.min(fromNum, toNum);
  const maxR = Math.max(fromNum, toNum);

  return items.filter((it) => {
    const r = normalizeMarksheetRollNumber(it.student.roll);
    return r >= minR && r <= maxR;
  });
}

/**
 * Builds a compact, human- & scanner-readable verification payload for the marksheet QR code.
 */
export function buildMarksheetQrPayload(params: {
  eiin?: string;
  examName: string;
  grade: string;
  roll: string;
  studentName: string;
  gpa: string;
  gradeLetter: string;
  meritPosition?: number | null;
}): string {
  const parts = [
    'SCHOOLPRO-TRANSCRIPT',
    `EIIN:${toAsciiDigits(params.eiin || 'NA')}`,
    `EXAM:${params.examName}`,
    `CLASS:${params.grade}`,
    `ROLL:${toAsciiDigits(params.roll)}`,
    `NAME:${params.studentName}`,
    `GPA:${params.gpa}(${params.gradeLetter})`,
    `MERIT:${formatMeritPositionEn(params.meritPosition)}`,
  ];
  return parts.join('|');
}

/**
 * Synchronously generates a crisp SVG `<path>` for any QR code string using `QRCode.create`.
 * Guarantees zero async flicker and instant availability during immediate print / batch print.
 */
export function generateQrSvgPath(payload: string): { size: number; path: string } | null {
  try {
    const qr = QRCode.create(payload || 'SCHOOLPRO', { errorCorrectionLevel: 'M' });
    const size = qr.modules.size;
    let d = '';
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (qr.modules.get(r, c)) {
          d += `M${c},${r}h1v1h-1z`;
        }
      }
    }
    return { size, path: d };
  } catch {
    return null;
  }
}

export type MarksheetHeaderLang = 'bn' | 'en';

export interface MarksheetHeaderIdentity {
  schoolName: string;
  address: string;
  estdLabel: string;
  eiinLabel: string;
  metaLine: string;
  mobileLabel: string;
  phoneDisplay: string;
  hasServerData: boolean;
}

/**
 * Resolves the 4-line institutional marksheet header strictly from live server/settings data.
 * Never injects fake hardcoded defaults like 'Bangladesh', '1969', or 'EIIN: ---'.
 */
export function resolveMarksheetHeaderIdentity(
  settings?: Partial<SchoolSettings> | null,
  headerLang: MarksheetHeaderLang = 'bn',
): MarksheetHeaderIdentity {
  const rawNameBn = (settings?.schoolName || '').trim();
  const rawNameEn = (settings?.schoolNameEn || '').trim();
  const rawAddrBn = (settings?.address || '').trim();
  const rawAddrEn = (settings?.addressEn || '').trim();
  const rawEstd = (settings?.estdYear || '').trim();
  const rawEiin = (settings?.eiin || '').trim();
  const rawPhone = (settings?.phone || '').trim();

  const hasServerData = Boolean(rawNameBn || rawNameEn || rawAddrBn || rawAddrEn || rawEiin || rawPhone);

  if (headerLang === 'en') {
    const schoolName = getEnglishSchoolName(settings, '').toUpperCase();
    const address = getEnglishAddress(settings, '');
    const estdLabel = rawEstd ? `Estd: ${toAsciiDigits(rawEstd)}` : '';
    const eiinLabel = rawEiin ? `EIIN: ${toAsciiDigits(rawEiin)}` : '';
    const metaLine = [estdLabel, eiinLabel].filter(Boolean).join('  |  ');
    const phoneDisplay = rawPhone ? toAsciiDigits(rawPhone) : '';

    return {
      schoolName,
      address,
      estdLabel,
      eiinLabel,
      metaLine,
      mobileLabel: 'Mobile:',
      phoneDisplay,
      hasServerData,
    };
  }

  // Default Bangla 4-line institutional header synchronized with server settings
  const schoolName = rawNameBn || rawNameEn;
  const address = rawAddrBn || rawAddrEn;
  const estdLabel = rawEstd ? `স্থাপিত: ${toBanglaDigits(toAsciiDigits(rawEstd))}` : '';
  const eiinLabel = rawEiin ? `EIIN: ${toAsciiDigits(rawEiin)}` : '';
  const metaLine = [estdLabel, eiinLabel].filter(Boolean).join(', ');
  const phoneDisplay = rawPhone;

  return {
    schoolName,
    address,
    estdLabel,
    eiinLabel,
    metaLine,
    mobileLabel: 'মোবাইল নম্বর:',
    phoneDisplay,
    hasServerData,
  };
}

export interface StudentAttendanceSummary {
  totalWorkingDays: number | null;
  presentDays: number | null;
  absentDays: number | null;
  attendancePercent: number | null;
  hasRecordedData: boolean;
}

/**
 * Reads genuine recorded attendance for a student from `sms_attendance_*` logs (or explicit student percentage).
 * Never fabricates synthetic attendance numbers when no attendance records exist.
 */
export function resolveStudentAttendanceSummary(params: {
  studentId?: string;
  roll?: string;
  grade?: string;
  branch?: string;
  fallbackPercent?: number | null;
}): StudentAttendanceSummary {
  let totalWorkingDays = 0;
  let presentDays = 0;
  let absentDays = 0;

  if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
    try {
      const targetId = (params.studentId || '').trim();
      const targetRoll = normalizeMarksheetRollNumber(params.roll);
      const targetGrade = (params.grade || '').trim().toLowerCase();

      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key || !key.startsWith('sms_attendance_')) continue;
        if (targetGrade && !key.toLowerCase().includes(`_${targetGrade}-`)) continue;

        const raw = localStorage.getItem(key);
        if (!raw) continue;
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) continue;

        const matched = parsed.find((rec: Record<string, unknown>) => {
          if (targetId && String(rec.id || '').trim() === targetId) return true;
          if (targetRoll !== Number.MAX_SAFE_INTEGER) {
            return normalizeMarksheetRollNumber(String(rec.roll || '')) === targetRoll;
          }
          return false;
        });

        if (matched) {
          totalWorkingDays += 1;
          const st = String(matched.status || '').toLowerCase();
          if (st === 'present' || st === 'late') {
            presentDays += 1;
          } else if (st === 'absent') {
            absentDays += 1;
          }
        }
      }
    } catch {
      // Non-fatal if storage cannot be parsed
    }
  }

  if (totalWorkingDays > 0) {
    return {
      totalWorkingDays,
      presentDays,
      absentDays,
      attendancePercent: Number(((presentDays / totalWorkingDays) * 100).toFixed(1)),
      hasRecordedData: true,
    };
  }

  if (
    typeof params.fallbackPercent === 'number' &&
    Number.isFinite(params.fallbackPercent) &&
    params.fallbackPercent >= 0 &&
    params.fallbackPercent <= 100
  ) {
    return {
      totalWorkingDays: null,
      presentDays: null,
      absentDays: null,
      attendancePercent: Number(params.fallbackPercent.toFixed(1)),
      hasRecordedData: true,
    };
  }

  return {
    totalWorkingDays: null,
    presentDays: null,
    absentDays: null,
    attendancePercent: null,
    hasRecordedData: false,
  };
}

export interface MarksheetEvaluationMeta {
  statusCode: 'passed' | 'failed' | 'pending';
  statusLabelEn: string;
  promotionLabelEn: string;
  teacherRemarkEn: string;
  isBlankRemarkLines: boolean;
}

const NEXT_CLASS_MAP: Record<string, string> = {
  '6th': 'Class Seven (7th)',
  '7th': 'Class Eight (8th)',
  '8th': 'Class Nine (9th)',
  '9th': 'Class Ten (10th)',
  '10th': 'SSC Board Examination',
};

/**
 * Generates authentic institutional status, promotion eligibility, and constructive teacher remarks
 * for the lower evaluation panel of the A4 Academic Transcript.
 */
export function buildMarksheetEvaluationMeta(params: {
  grade: string;
  hasFailed: boolean;
  finalGPA: number;
  overallGrade: string;
  totalObtained: number;
  hasEnteredAnyMarks?: boolean;
  failedCount?: number;
  customTraits?: string[];
}): MarksheetEvaluationMeta {
  const entered =
    params.hasEnteredAnyMarks !== undefined
      ? params.hasEnteredAnyMarks
      : params.totalObtained > 0;

  if (!entered && params.totalObtained <= 0) {
    return {
      statusCode: 'pending',
      statusLabelEn: 'Marks Pending',
      promotionLabelEn: 'Pending Final Evaluation',
      teacherRemarkEn: '',
      isBlankRemarkLines: true,
    };
  }

  const nextClass = NEXT_CLASS_MAP[params.grade] || 'Next Academic Class';
  const traitSuffix =
    params.customTraits && params.customTraits.length > 0
      ? ` (${params.customTraits.slice(0, 2).join(', ')})`
      : '';

  if (params.hasFailed) {
    const fCount = params.failedCount && params.failedCount > 0 ? params.failedCount : 1;
    return {
      statusCode: 'failed',
      statusLabelEn: `Failed (${fCount} ${fCount === 1 ? 'Subject' : 'Subjects'})`,
      promotionLabelEn: 'Needs Improvement / Conditional',
      teacherRemarkEn: `Requires focused attention and regular practice in weaker subjects.${traitSuffix}`,
      isBlankRemarkLines: false,
    };
  }

  const promoText =
    params.grade === '10th'
      ? `Qualified for ${nextClass}`
      : `Promoted to ${nextClass}`;

  let remark = `Satisfactory performance. Consistent effort will bring even stronger results.${traitSuffix}`;
  if (params.finalGPA >= 5.0 || params.overallGrade === 'A+') {
    remark = `Outstanding academic excellence! Keep up the remarkable dedication.${traitSuffix}`;
  } else if (params.finalGPA >= 4.0) {
    remark = `Very good academic performance with strong potential for achieving A+.${traitSuffix}`;
  } else if (params.finalGPA >= 3.5) {
    remark = `Good performance overall. Continued focus can elevate results further.${traitSuffix}`;
  }

  return {
    statusCode: 'passed',
    statusLabelEn: 'PASSED',
    promotionLabelEn: promoText,
    teacherRemarkEn: remark,
    isBlankRemarkLines: false,
  };
}

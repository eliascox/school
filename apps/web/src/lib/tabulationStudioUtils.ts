/**
 * Pure Utilities for the Master Tabulation Sheet Split-Pane Studio (`/dashboard/exam/tabulation`).
 * Fixes the Class 9-10 section/group filter bug, computes official merit positions,
 * supports A4 / Legal / A3 Landscape printing, strict single-language (BN | EN) output,
 * and 1-click Excel (.xlsx) export rows.
 */

import type { SchoolSettings } from '@/services/settingsService';
import {
  getEnglishAddress,
  getEnglishPrincipalTitleFromSettings,
  getEnglishSchoolName,
} from '@/services/settingsService';
import type { Student } from '@/services/studentService';
import type { StudentExamResult, SubjectMarkEntry } from '@/services/resultService';
import {
  type MarkSpecialStatus,
  formatTotalWithSpecialStatus,
} from '@/lib/markStatusUtils';
import { getStudentReligion, isReligionSubject, type ReligionType } from '@/lib/religionUtils';
import { toAsciiDigits, toBanglaDigits } from '@/lib/omr/omrTemplates';
import {
  computeUnifiedMeritRanking,
  type UnifiedMeritTier,
} from '@/lib/meritRankingUtils';
import {
  RANK_GRADE_BN_MAP,
  RANK_GRADE_EN_MAP,
  formatEnglishOrdinal,
  getRankGroupEn,
  normalizeRankGrade,
  normalizeRankGroupAndSection,
  normalizeRankRollNumber,
} from '@/lib/rankResultUtils';
import { formatAdmitExamTitle } from '@/lib/admitCardStudioUtils';

export type TabulationGradeId = '6th' | '7th' | '8th' | '9th' | '10th';
export type TabulationGroupBn = 'সাধারণ' | 'বিজ্ঞান' | 'মানবিক' | 'ব্যবসায় শিক্ষা';
export type TabulationPaperSize = 'a4' | 'legal' | 'a3';
export type TabulationDocLang = 'bn' | 'en';
export type TabulationStatusFilter = 'all' | 'pass' | 'fail';
export type TabulationTextDensity = 'compact' | 'normal' | 'large';
export type TabulationFitMode = 'fit-page' | 'auto' | '100';
export type TabulationSubColKey = 'cq' | 'mcq' | 'practical' | 'ca' | 'tot';
export type TabulationHeaderTone = 'bangla' | 'english' | 'optional' | 'default';

export interface TabulationPaperSpec {
  id: TabulationPaperSize;
  cssPageSize: string;
  labelBn: string;
  labelEn: string;
  dimensionsText: string;
}

export const TABULATION_PAPER_SPECS: Record<TabulationPaperSize, TabulationPaperSpec> = {
  a4: {
    id: 'a4',
    cssPageSize: 'A4 landscape',
    labelBn: 'A4 ল্যান্ডস্কেপ',
    labelEn: 'A4 Landscape',
    dimensionsText: '297mm × 210mm',
  },
  legal: {
    id: 'legal',
    cssPageSize: 'legal landscape',
    labelBn: 'Legal ল্যান্ডস্কেপ',
    labelEn: 'Legal Landscape',
    dimensionsText: '355.6mm × 215.9mm',
  },
  a3: {
    id: 'a3',
    cssPageSize: 'A3 landscape',
    labelBn: 'A3 ওয়াইড শিট',
    labelEn: 'A3 Wide Sheet',
    dimensionsText: '420mm × 297mm',
  },
};

export interface TabulationColumnOptions {
  showCq: boolean;
  showMcq: boolean;
  showPractical: boolean;
  showOptionalSubject: boolean;
  showBreakdown: boolean;
  show4thSubject: boolean;
  showMerit: boolean;
  showGradePoint: boolean;
  compactRows: boolean;
  textDensity: TabulationTextDensity;
  fitMode: TabulationFitMode;
}

export const DEFAULT_TABULATION_COLUMNS: TabulationColumnOptions = {
  showCq: true,
  showMcq: true,
  showPractical: true,
  showOptionalSubject: true,
  showBreakdown: false,
  show4thSubject: false,
  showMerit: true,
  showGradePoint: false,
  compactRows: true,
  textDensity: 'compact',
  fitMode: 'fit-page',
};

export interface TabulationSubjectSpec {
  code: string;
  name: string;
  fullMarks: number;
  cqFull?: number;
  mcqFull?: number;
  practicalFull?: number;
  caFull?: number;
  isJointPass?: boolean;
  jointPairCode?: string;
  isOptional?: boolean;
  category?: string;
}

export interface TabulationStudentBase {
  id: string;
  roll: string;
  name: string;
  nameEn?: string;
  gradeKey: TabulationGradeId;
  sectionNorm: string;
  groupBn: TabulationGroupBn;
  optionalSubject: string;
  religion: ReligionType;
}

export interface TabulationCellMark {
  total: number;
  cq?: number;
  mcq?: number;
  practical?: number;
  ca?: number;
  cqStatus?: MarkSpecialStatus | null;
  mcqStatus?: MarkSpecialStatus | null;
  practicalStatus?: MarkSpecialStatus | null;
  caStatus?: MarkSpecialStatus | null;
  totalStatus?: MarkSpecialStatus | null;
  hasAbsent?: boolean;
  hasMissing?: boolean;
  grade: string;
  point: number;
  hasMarks?: boolean;
  isOptional?: boolean;
  isPassed?: boolean;
  isJointPass?: boolean;
  failedComponents?: string[];
  cqFailed?: boolean;
  mcqFailed?: boolean;
  practicalFailed?: boolean;
  caFailed?: boolean;
  totalFailed?: boolean;
}

export interface TabulationRow extends TabulationStudentBase {
  subjectMarksMap: Record<string, TabulationCellMark>;
  totalObtained: number;
  totalFull: number;
  gpaWithout4th: number;
  bonusGP: number;
  finalGPA: number;
  overallGrade: string;
  hasFailed: boolean;
  failedCount: number;
  meritPosition: number | null;
  meritTier?: UnifiedMeritTier;
  isSample?: boolean;
}

export interface TabulationMeritOptions {
  /** When true, populates unified merit positions for Passed + allowed fail tiers + special approvals. */
  useUnifiedMerit?: boolean;
  publishMaxFailCount?: number | null;
  specialConsideredIds?: string[];
}

export interface TabulationSummaryStats {
  total: number;
  passed: number;
  failed: number;
  aPlus: number;
  passRate: number;
  avgMarks: number;
  avgGpa: number;
  highestMarks: number;
}

/**
 * Filters students accurately for Tabulation Sheet:
 * - Class 6-8: matches canonical grade + section (A/B/C)
 * - Class 9-10: matches canonical grade + group (বিজ্ঞান/মানবিক/ব্যবসায় শিক্ষা)
 *   WITHOUT falsely rejecting students whose raw `section` is 'A' or 'Science'.
 */
export function filterTabulationStudents(params: {
  allStudents: Student[];
  grade: TabulationGradeId;
  section: string;
  groupBn: TabulationGroupBn;
}): TabulationStudentBase[] {
  const { allStudents, grade, section, groupBn } = params;
  const is9or10 = grade === '9th' || grade === '10th';

  const matched = allStudents.filter((st) => {
    const g = normalizeRankGrade(st.grade || st.gradeBn);
    if (g !== grade) return false;

    const { groupBn: normGroup, sectionNorm } = normalizeRankGroupAndSection(
      g,
      st.section || st.branch,
      st.group,
    );

    if (is9or10) {
      return normGroup === groupBn;
    }
    return sectionNorm.toLowerCase() === section.trim().toLowerCase();
  });

  const sorted = [...matched].sort(
    (a, b) => normalizeRankRollNumber(a.roll) - normalizeRankRollNumber(b.roll),
  );

  const uniqueByRoll = new Map<string, TabulationStudentBase>();
  sorted.forEach((st, idx) => {
    const rollStr = String(st.roll || idx + 1).trim();
    const dedupKey = String(normalizeRankRollNumber(rollStr)) || rollStr;
    if (uniqueByRoll.has(dedupKey)) return;

    const { groupBn: normGroup, sectionNorm } = normalizeRankGroupAndSection(
      grade,
      st.section || st.branch,
      st.group,
    );

    uniqueByRoll.set(dedupKey, {
      id: st.id || `tab-${grade}-${rollStr}-${idx}`,
      roll: rollStr,
      name: st.name || 'শিক্ষার্থী',
      nameEn: (st as unknown as { nameEn?: string }).nameEn,
      gradeKey: grade,
      sectionNorm,
      groupBn: (is9or10 ? normGroup : 'সাধারণ') as TabulationGroupBn,
      optionalSubject:
        st.optionalSubject ||
        (is9or10 ? (groupBn === 'বিজ্ঞান' ? 'উচ্চতর গণিত' : 'কৃষি শিক্ষা') : ''),
      religion: getStudentReligion(st),
    });
  });

  return Array.from(uniqueByRoll.values());
}

export function isOptionalSubjectSpec(sub: TabulationSubjectSpec): boolean {
  if (sub.isOptional) return true;
  const cat = (sub.category || '').toLowerCase();
  return cat.includes('৪র্থ') || cat.includes('ঐচ্ছিক') || cat.includes('optional') || cat.includes('4th');
}

export function getSubjectHeaderTone(sub: TabulationSubjectSpec): TabulationHeaderTone {
  if (isOptionalSubjectSpec(sub)) return 'optional';
  const code = String(sub.code || '').trim();
  const name = String(sub.name || '').toLowerCase();
  if (code === '101' || code === '102' || name.includes('বাংলা') || name.includes('bangla')) {
    return 'bangla';
  }
  if (
    code === '107' ||
    code === '108' ||
    name.includes('ইংরেজি') ||
    name.includes('ইং ১') ||
    name.includes('ইং ২') ||
    name.includes('english')
  ) {
    return 'english';
  }
  return 'default';
}

/**
 * Returns true if the student has at least one non-zero entered mark component.
 * Distinguishes actual marks from empty/Bulk-Save-All zero placeholders (`0/0/0/0`).
 */
export function hasEnteredTabulationMark(mark: TabulationCellMark | undefined): boolean {
  if (!mark) return false;
  return (
    Number(mark.total || 0) > 0 ||
    Number(mark.cq || 0) > 0 ||
    Number(mark.mcq || 0) > 0 ||
    Number(mark.practical || 0) > 0 ||
    Number(mark.ca || 0) > 0 ||
    Boolean(mark.hasAbsent) ||
    Boolean(mark.hasMissing)
  );
}

export function filterVisibleTabulationSubjects(
  subjects: TabulationSubjectSpec[],
  columns: Pick<TabulationColumnOptions, 'showOptionalSubject'>,
  rows?: TabulationRow[],
): TabulationSubjectSpec[] {
  if (!columns.showOptionalSubject) {
    return subjects.filter((s) => !isOptionalSubjectSpec(s));
  }
  if (!rows || rows.length === 0 || rows.every((r) => r.isSample)) {
    return subjects;
  }
  return subjects.filter((sub) => {
    if (!isOptionalSubjectSpec(sub)) return true;
    return rows.some((row) => hasEnteredTabulationMark(row.subjectMarksMap[sub.code]));
  });
}

/**
 * Resolves the ordered visible sub-columns under a subject header (e.g. CQ | MCQ | Pr | Tot).
 * Smartly avoids emitting empty Practical/MCQ columns for subjects that don't have them,
 * and avoids duplicating a single-component subject into identical CQ + Tot columns.
 */
export function resolveSubjectSubColumns(
  subject: TabulationSubjectSpec,
  columns: Pick<TabulationColumnOptions, 'showCq' | 'showMcq' | 'showPractical'>,
): TabulationSubColKey[] {
  const hasExplicitBreakdown =
    subject.cqFull !== undefined ||
    subject.mcqFull !== undefined ||
    subject.practicalFull !== undefined ||
    subject.caFull !== undefined;

  const cqFull = hasExplicitBreakdown ? Number(subject.cqFull || 0) : 70;
  const mcqFull = hasExplicitBreakdown ? Number(subject.mcqFull || 0) : 30;
  const prFull = hasExplicitBreakdown ? Number(subject.practicalFull || 0) : 0;
  const caFull = hasExplicitBreakdown ? Number(subject.caFull || 0) : 0;

  const activePartCount =
    (cqFull > 0 ? 1 : 0) +
    (mcqFull > 0 ? 1 : 0) +
    (prFull > 0 ? 1 : 0) +
    (caFull > 0 ? 1 : 0);

  // Single-component subjects (e.g. English 1st/2nd CQ=100, MCQ=0) stay crisp with a single Tot column
  if (hasExplicitBreakdown && activePartCount <= 1) {
    return ['tot'];
  }

  const subCols: TabulationSubColKey[] = [];
  if (columns.showCq && cqFull > 0) subCols.push('cq');
  if (columns.showMcq && mcqFull > 0) subCols.push('mcq');
  if (columns.showPractical && prFull > 0) subCols.push('practical');
  if (columns.showPractical && caFull > 0 && prFull === 0) subCols.push('ca');
  subCols.push('tot');
  return subCols;
}

/**
 * Computes exact component-level fail flags (CQ, MCQ, Practical, CA, Total)
 * respecting NCTB 33% part-by-part rules AND paired joint-pass rules (Bangla/English 1st+2nd).
 */
export function computeComponentFailFlags(
  entry: Pick<
    SubjectMarkEntry,
    'cq' | 'mcq' | 'practical' | 'ca' | 'totalMarks' | 'letterGrade' | 'isPassed' | 'isJointPass' | 'failedComponents' | 'fullMarks'
  >,
  subjectSpec?: TabulationSubjectSpec,
): {
  cqFailed: boolean;
  mcqFailed: boolean;
  practicalFailed: boolean;
  caFailed: boolean;
  totalFailed: boolean;
} {
  const passed = entry.isPassed ?? entry.letterGrade !== 'F';
  const isJoint = Boolean(entry.isJointPass || subjectSpec?.isJointPass);

  // If a paired joint-pass subject PASSED jointly (e.g. Bangla 1st + 2nd combined >= pass mark),
  // neither paper should be falsely highlighted in red.
  if (isJoint && passed) {
    return {
      cqFailed: false,
      mcqFailed: false,
      practicalFailed: false,
      caFailed: false,
      totalFailed: false,
    };
  }

  const failedList = Array.isArray(entry.failedComponents) ? entry.failedComponents : [];
  const hasCqTag = failedList.some((c) => /^CQ\b/i.test(c));
  const hasMcqTag = failedList.some((c) => /^MCQ\b/i.test(c));
  const hasPrTag = failedList.some((c) => /^Practical\b/i.test(c));
  const hasCaTag = failedList.some((c) => /^CA\b/i.test(c));

  const cqFull = Number(subjectSpec?.cqFull ?? 0);
  const mcqFull = Number(subjectSpec?.mcqFull ?? 0);
  const prFull = Number(subjectSpec?.practicalFull ?? 0);
  const caFull = Number(subjectSpec?.caFull ?? 0);

  const cqBelow = cqFull > 0 && entry.cq !== undefined && entry.cq < Math.round(cqFull * 0.33);
  const mcqBelow = mcqFull > 0 && entry.mcq !== undefined && entry.mcq < Math.round(mcqFull * 0.33);
  const prBelow = prFull > 0 && entry.practical !== undefined && entry.practical < Math.round(prFull * 0.33);
  const caBelow = caFull > 0 && entry.ca !== undefined && entry.ca < Math.round(caFull * 0.33);

  // For joint-pass pairs that FAILED, pinpoint the specific paper(s) dragging CQ/MCQ below 33%
  if (isJoint && !passed) {
    return {
      cqFailed: cqFull > 0 ? cqBelow : hasCqTag,
      mcqFailed: mcqFull > 0 ? mcqBelow : hasMcqTag,
      practicalFailed: prFull > 0 ? prBelow : hasPrTag,
      caFailed: caFull > 0 ? caBelow : hasCaTag,
      totalFailed: true,
    };
  }

  return {
    cqFailed: hasCqTag || (!passed && cqBelow),
    mcqFailed: hasMcqTag || (!passed && mcqBelow),
    practicalFailed: hasPrTag || (!passed && prBelow),
    caFailed: hasCaTag || (!passed && caBelow),
    totalFailed: !passed || entry.letterGrade === 'F',
  };
}

/**
 * Converts a `StudentExamResult` into a TabulationRow (before merit assignment).
 */
export function buildTabulationRow(
  student: TabulationStudentBase,
  evaluated: StudentExamResult | null | undefined,
  configuredSubjects: TabulationSubjectSpec[],
): TabulationRow {
  const subjectMarksMap: Record<string, TabulationCellMark> = {};
  const specByCode = new Map(configuredSubjects.map((s) => [s.code, s]));
  const religionColSpec = configuredSubjects.find((s) =>
    isReligionSubject(`${s.code} ${s.name}`),
  );

  const mapEntry = (
    entry: SubjectMarkEntry,
    isOpt = false,
    spec?: TabulationSubjectSpec,
  ): TabulationCellMark => {
    const flags = computeComponentFailFlags(entry, spec);
    return {
      total: entry.totalMarks,
      cq: entry.cq,
      mcq: entry.mcq,
      practical: entry.practical,
      ca: entry.ca,
      cqStatus: entry.cqStatus,
      mcqStatus: entry.mcqStatus,
      practicalStatus: entry.practicalStatus,
      caStatus: entry.caStatus,
      totalStatus: entry.totalStatus,
      hasAbsent: entry.hasAbsent,
      hasMissing: entry.hasMissing,
      grade: entry.letterGrade,
      point: entry.gradePoint,
      hasMarks: entry.hasMarks,
      isOptional: isOpt || Boolean(entry.isOptional),
      isPassed: entry.isPassed ?? entry.letterGrade !== 'F',
      isJointPass: Boolean(entry.isJointPass || spec?.isJointPass),
      failedComponents: entry.failedComponents,
      ...flags,
    };
  };

  if (evaluated) {
    for (const [code, entry] of Object.entries(evaluated.subjectMarks || {})) {
      const matchedSpec = specByCode.get(code);
      subjectMarksMap[code] = mapEntry(entry, false, matchedSpec);
      // Map faith-specific religion marks (e.g. Hindu 112, Buddhist 113, Christian 114)
      // onto the unified Tabulation Sheet Religion column (e.g. 111) so they display & sum cleanly.
      if (
        religionColSpec &&
        code !== religionColSpec.code &&
        isReligionSubject(`${code} ${entry.subjectName}`)
      ) {
        subjectMarksMap[religionColSpec.code] = mapEntry(entry, false, religionColSpec);
      }
    }
    if (evaluated.optionalSubjectMark) {
      const opt = evaluated.optionalSubjectMark;
      const matchedCfg = configuredSubjects.find(
        (s) =>
          s.code === opt.subjectCode ||
          s.name.includes(opt.subjectName) ||
          opt.subjectName.includes(s.name),
      );
      const targetKey = matchedCfg ? matchedCfg.code : opt.subjectCode;
      subjectMarksMap[targetKey] = mapEntry(opt, true, matchedCfg);
    }
  }

  return {
    ...student,
    subjectMarksMap,
    totalObtained: evaluated?.totalObtainedMarks ?? 0,
    totalFull: evaluated?.totalFullMarks ?? 0,
    gpaWithout4th: evaluated?.gpaWithout4th ?? 0,
    bonusGP: evaluated?.bonusGP ?? 0,
    finalGPA: evaluated?.gpa ?? 0,
    overallGrade: evaluated?.letterGrade ?? 'F',
    hasFailed: evaluated ? !evaluated.isPassed : true,
    failedCount: evaluated?.failedCount ?? 0,
    meritPosition: null,
  };
}

/**
 * Assigns official class merit positions (1..N) while strictly preserving roll-ascending order
 * for the Tabulation Register:
 *   - When `options.useUnifiedMerit` is enabled (or `publishMaxFailCount` / `specialConsideredIds` is provided),
 *     syncs 100% with Rank Studio & Marksheets: Passed (GPA) -> Allowed Fail Tiers (1 -> 2 -> 3... by Total Marks) -> Special Approval.
 *   - Otherwise, assigns merit positions (1..P) strictly to passed students.
 */
export function assignTabulationMeritPositions(
  rows: TabulationRow[],
  tieBreakerRules?: Array<{ key: string; enabled: boolean }>,
  options?: TabulationMeritOptions,
): TabulationRow[] {
  const activeRules =
    tieBreakerRules && tieBreakerRules.length > 0
      ? tieBreakerRules.filter((r) => r.enabled)
      : null;

  const shouldUseUnified = Boolean(
    options?.useUnifiedMerit ||
      options?.publishMaxFailCount !== undefined ||
      (options?.specialConsideredIds && options.specialConsideredIds.length > 0),
  );

  if (shouldUseUnified) {
    let tieBreaker: 'gpa_first' | 'marks_first' = 'gpa_first';
    if (activeRules && activeRules.length > 0) {
      const gpaIdx = activeRules.findIndex((r) => r.key === 'gpa');
      const marksIdx = activeRules.findIndex((r) => r.key === 'totalMarks');
      if (marksIdx !== -1 && (gpaIdx === -1 || marksIdx < gpaIdx)) {
        tieBreaker = 'marks_first';
      }
    }

    const { meritById, tierById } = computeUnifiedMeritRanking(
      rows.map((r) => ({
        id: r.id,
        roll: r.roll,
        hasFailed: r.hasFailed,
        failedCount: r.failedCount,
        finalGPA: r.finalGPA,
        gpaWithout4th: r.gpaWithout4th,
        totalObtained: r.totalObtained,
        totalFull: r.totalFull,
        obtainedPercentage:
          r.totalFull > 0 ? Number(((r.totalObtained / r.totalFull) * 100).toFixed(2)) : 0,
      })),
      {
        publishMaxFailCount: options?.publishMaxFailCount ?? null,
        specialConsideredIds: options?.specialConsideredIds || [],
        tieBreaker,
      },
    );

    return rows.map((r) => ({
      ...r,
      meritPosition: meritById.get(r.id) ?? null,
      meritTier: tierById.get(r.id),
    }));
  }

  const passed = rows
    .filter((r) => !r.hasFailed)
    .sort((a, b) => {
      if (activeRules && activeRules.length > 0) {
        for (const rule of activeRules) {
          if (rule.key === 'gpa' && b.finalGPA !== a.finalGPA) {
            return b.finalGPA - a.finalGPA;
          }
          if (rule.key === 'failedCount' && a.failedCount !== b.failedCount) {
            return a.failedCount - b.failedCount;
          }
          if (rule.key === 'totalMarks' && b.totalObtained !== a.totalObtained) {
            return b.totalObtained - a.totalObtained;
          }
          if (rule.key === 'gpaWithout4th' && b.gpaWithout4th !== a.gpaWithout4th) {
            return b.gpaWithout4th - a.gpaWithout4th;
          }
          if (rule.key === 'roll') {
            const diff = normalizeRankRollNumber(a.roll) - normalizeRankRollNumber(b.roll);
            if (diff !== 0) return diff;
          }
        }
        return normalizeRankRollNumber(a.roll) - normalizeRankRollNumber(b.roll);
      }
      if (b.finalGPA !== a.finalGPA) return b.finalGPA - a.finalGPA;
      if (b.gpaWithout4th !== a.gpaWithout4th) return b.gpaWithout4th - a.gpaWithout4th;
      if (b.totalObtained !== a.totalObtained) return b.totalObtained - a.totalObtained;
      return normalizeRankRollNumber(a.roll) - normalizeRankRollNumber(b.roll);
    });

  const rankById = new Map<string, number>();
  passed.forEach((r, idx) => rankById.set(r.id, idx + 1));

  return rows.map((r) => ({
    ...r,
    meritPosition: r.hasFailed ? null : (rankById.get(r.id) ?? null),
  }));
}

export function computeTabulationSummary(rows: TabulationRow[]): TabulationSummaryStats {
  if (rows.length === 0) {
    return {
      total: 0,
      passed: 0,
      failed: 0,
      aPlus: 0,
      passRate: 0,
      avgMarks: 0,
      avgGpa: 0,
      highestMarks: 0,
    };
  }
  const passed = rows.filter((r) => !r.hasFailed).length;
  const failed = rows.length - passed;
  const aPlus = rows.filter((r) => !r.hasFailed && r.finalGPA >= 5).length;
  const sumMarks = rows.reduce((acc, r) => acc + r.totalObtained, 0);
  const sumGpa = rows.reduce((acc, r) => acc + (r.hasFailed ? 0 : r.finalGPA), 0);
  const highestMarks = rows.reduce((mx, r) => Math.max(mx, r.totalObtained), 0);

  return {
    total: rows.length,
    passed,
    failed,
    aPlus,
    passRate: (passed / rows.length) * 100,
    avgMarks: sumMarks / rows.length,
    avgGpa: sumGpa / rows.length,
    highestMarks,
  };
}

export function formatTabulationDigits(val: string | number, lang: TabulationDocLang): string {
  return lang === 'bn' ? toBanglaDigits(val) : toAsciiDigits(val);
}

/**
 * Formats an individual sub-column cell (CQ, MCQ, Practical, CA, or Total) on the Tabulation Sheet,
 * preserving `'A'` (Absent) and `'M'` (Missing Script) tokens instead of rendering indistinguishable `0`.
 */
export function formatTabulationSubColCell(
  mark: TabulationCellMark,
  sc: TabulationSubColKey,
  lang: TabulationDocLang,
): { text: string; specialStatus: MarkSpecialStatus | null } {
  if (sc === 'cq') {
    if (mark.cqStatus) return { text: mark.cqStatus, specialStatus: mark.cqStatus };
    return { text: formatTabulationDigits(mark.cq ?? 0, lang), specialStatus: null };
  }
  if (sc === 'mcq') {
    if (mark.mcqStatus) return { text: mark.mcqStatus, specialStatus: mark.mcqStatus };
    return { text: formatTabulationDigits(mark.mcq ?? 0, lang), specialStatus: null };
  }
  if (sc === 'practical') {
    if (mark.practicalStatus) {
      return { text: mark.practicalStatus, specialStatus: mark.practicalStatus };
    }
    return { text: formatTabulationDigits(mark.practical ?? 0, lang), specialStatus: null };
  }
  if (sc === 'ca') {
    if (mark.caStatus) return { text: mark.caStatus, specialStatus: mark.caStatus };
    return { text: formatTabulationDigits(mark.ca ?? 0, lang), specialStatus: null };
  }

  const text = formatTotalWithSpecialStatus(
    mark.total,
    {
      totalStatus: mark.totalStatus,
      hasAbsent: mark.hasAbsent,
      hasMissing: mark.hasMissing,
    },
    (v) => formatTabulationDigits(v, lang),
  );
  const specialStatus: MarkSpecialStatus | null = mark.hasMissing
    ? 'M'
    : mark.hasAbsent
      ? 'A'
      : null;
  return { text, specialStatus };
}

/**
 * Formats subject column headers strictly in the selected single language.
 */
export function formatTabulationSubjectName(
  rawName: string,
  lang: TabulationDocLang,
  subjectCode?: string,
): string {
  if (!rawName && !subjectCode) return '';
  const code = String(subjectCode || '').trim();
  const lower = String(rawName || '').toLowerCase();
  const bnClean = String(rawName || '')
    .replace(/\s*\([A-Za-z0-9\s.&\-/]+\)/g, '')
    .replace(/[A-Za-z]+/g, '')
    .trim();

  const isBangla1st = code === '101' || bnClean.includes('বাংলা ১') || /\bban(gla)?\s*(1st|1\b|first)/i.test(lower);
  const isBangla2nd = code === '102' || bnClean.includes('বাংলা ২') || /\bban(gla)?\s*(2nd|2\b|second)/i.test(lower);
  const isEnglish1st =
    code === '107' ||
    bnClean.includes('ইংরেজি ১') ||
    bnClean.includes('ইং ১') ||
    /\beng(lish)?\s*(1st|1\b|first)/i.test(lower);
  const isEnglish2nd =
    code === '108' ||
    bnClean.includes('ইংরেজি ২') ||
    bnClean.includes('ইং ২') ||
    /\beng(lish)?\s*(2nd|2\b|second)/i.test(lower);

  if (lang === 'en') {
    if (isBangla1st) return 'Ban 1st';
    if (isBangla2nd) return 'Ban 2nd';
    if (bnClean.includes('বাংলা')) return 'Bangla';
    if (isEnglish1st) return 'Eng 1st';
    if (isEnglish2nd) return 'Eng 2nd';
    if (bnClean.includes('ইংরেজি') || lower.includes('english')) return 'English';
    if (bnClean.includes('উচ্চতর গণিত')) return 'H. Math';
    if (bnClean.includes('গণিত')) return 'Math';
    if (bnClean.includes('পদার্থ')) return 'Physics';
    if (bnClean.includes('রসায়ন') || bnClean.includes('রসায়ন')) return 'Chemistry';
    if (bnClean.includes('জীববিজ্ঞান')) return 'Biology';
    if (bnClean.includes('বিজ্ঞান')) return 'Science';
    if (bnClean.includes('ডিজিটাল') || bnClean.includes('তথ্য ও যোগাযোগ')) return 'ICT';
    if (bnClean.includes('বাংলাদেশ ও বিশ্ব')) return 'BGS';
    if (bnClean.includes('হিসাববিজ্ঞান')) return 'Accounting';
    if (bnClean.includes('ব্যবসায় উদ্যোগ') || bnClean.includes('ব্যবসায় উদ্যোগ')) return 'Bus. Ent.';
    if (bnClean.includes('ফিন্যান্স')) return 'Finance';
    if (bnClean.includes('ইতিহাস')) return 'History';
    if (bnClean.includes('ভূগোল')) return 'Geography';
    if (bnClean.includes('পৌরনীতি')) return 'Civics';
    if (bnClean.includes('অর্থনীতি')) return 'Economics';
    if (bnClean.includes('কৃষি')) return 'Agri.';
    if (bnClean.includes('গার্হস্থ্য')) return 'Home Sci.';
    if (bnClean.includes('ইসলাম') || bnClean.includes('হিন্দু') || bnClean.includes('ধর্ম')) {
      return 'Religion';
    }
    const paren = rawName.match(/\(([A-Za-z0-9\s.&\-/]+)\)/)?.[1]?.trim();
    return paren || toAsciiDigits(rawName).replace(/[\u0980-\u09FF]+/g, '').trim() || 'Sub';
  }

  // Strict Bangla short headers
  if (isBangla1st) return 'বাংলা ১';
  if (isBangla2nd) return 'বাংলা ২';
  if (isEnglish1st) return 'ইং ১ম';
  if (isEnglish2nd) return 'ইং ২য়';
  if (bnClean.includes('ইংরেজি') || lower.includes('english')) return 'ইংরেজি';
  if (bnClean.includes('ডিজিটাল প্রযুক্তি') || bnClean.includes('তথ্য ও যোগাযোগ')) return 'তথ্যপ্রযুক্তি';
  if (bnClean.includes('বাংলাদেশ ও বিশ্ব')) return 'বাওবি';
  if (bnClean.includes('ইতিহাস')) return 'ইতিহাস';
  if (bnClean.includes('কৃষি')) return 'কৃষি';
  if (bnClean.includes('গার্হস্থ্য')) return 'গার্হস্থ্য';
  if (bnClean.includes('উচ্চতর গণিত')) return 'উ. গণিত';
  if (bnClean.includes('ব্যবসায় উদ্যোগ') || bnClean.includes('ব্যবসায় উদ্যোগ')) return 'ব্য. উদ্যোগ';
  if (bnClean.includes('ইসলাম') || bnClean.includes('হিন্দু') || bnClean.includes('ধর্ম')) return 'ধর্ম';
  return toBanglaDigits(bnClean || rawName);
}

export function getTabulationInstitutionHeader(
  settings: Partial<SchoolSettings> | null | undefined,
  lang: TabulationDocLang,
) {
  const eiinRaw = (settings?.eiin || '').trim();
  const estdRaw = (settings?.estdYear || '').trim();
  if (lang === 'en') {
    const parts: string[] = [];
    if (eiinRaw) parts.push(`EIIN: ${toAsciiDigits(eiinRaw)}`);
    if (estdRaw) parts.push(`Estd: ${toAsciiDigits(estdRaw)}`);
    return {
      schoolName: getEnglishSchoolName(settings, 'Smart School'),
      address: getEnglishAddress(settings, ''),
      metaLine: parts.join(' • '),
      principalTitle: getEnglishPrincipalTitleFromSettings(settings, 'Headmaster'),
    };
  }
  const parts: string[] = [];
  if (eiinRaw) parts.push(`ইআইআইএন: ${toBanglaDigits(eiinRaw)}`);
  if (estdRaw) parts.push(`স্থাপিত: ${toBanglaDigits(estdRaw)} খ্রি.`);
  return {
    schoolName: (settings?.schoolName || '').trim() || 'শিক্ষা প্রতিষ্ঠান',
    address: (settings?.address || '').trim(),
    metaLine: parts.join(' • '),
    principalTitle: (settings?.principalTitle || '').trim() || 'প্রধান শিক্ষক',
  };
}

export function getTabulationDocLabels(lang: TabulationDocLang) {
  if (lang === 'en') {
    return {
      sheetTitle: 'TABULATION SHEET',
      colRoll: 'Roll',
      colName: 'Student Name',
      colCq: 'CQ',
      colMcq: 'MCQ',
      colPractical: 'Pr',
      colCa: 'CA',
      colSubTotal: 'Tot',
      colTotal: 'Total Marks',
      colGpaNo4th: 'GPA (Ex.4th)',
      colGpa: 'GPA',
      colGrade: 'Grade',
      colMerit: 'Merit',
      colStatus: 'Result',
      statusPass: 'PASS',
      statusFail: 'FAIL',
      optionalTag: 'Optional',
      metaClass: 'Class',
      metaSection: 'Section',
      metaGroup: 'Group',
      metaStudents: 'Students',
      summaryTitle: 'Summary',
      summaryExaminees: 'Examinees',
      summaryPassed: 'Passed',
      summaryFailed: 'Failed',
      summaryAPlus: 'GPA 5.00',
      summaryAvg: 'Avg',
      summaryPassRate: 'Pass Rate',
      sigPreparedBy: 'Prepared By',
      sigController: 'Exam Controller',
      printDateLabel: 'Date',
    };
  }
  return {
    sheetTitle: 'ফলাফল টেবুলেশন শিট',
    colRoll: 'রোল',
    colName: 'শিক্ষার্থীর নাম',
    colCq: 'সৃজ.',
    colMcq: 'বহু.',
    colPractical: 'ব্যা.',
    colCa: 'সিএ',
    colSubTotal: 'মোট',
    colTotal: 'সর্বমোট',
    colGpaNo4th: '৪র্থ ছাড়া জিপিএ',
    colGpa: 'জিপিএ',
    colGrade: 'গ্রেড',
    colMerit: 'মেধাক্রম',
    colStatus: 'ফলাফল',
    statusPass: 'কৃতকার্য',
    statusFail: 'অকৃতকার্য',
    optionalTag: 'ঐচ্ছিক',
    metaClass: 'শ্রেণি',
    metaSection: 'শাখা',
    metaGroup: 'বিভাগ',
    metaStudents: 'পরীক্ষার্থী',
    summaryTitle: 'পরিসংখ্যান',
    summaryExaminees: 'মোট পরীক্ষার্থী',
    summaryPassed: 'কৃতকার্য',
    summaryFailed: 'অকৃতকার্য',
    summaryAPlus: 'জিপিএ ৫.০০',
    summaryAvg: 'গড়',
    summaryPassRate: 'পাস হার',
    sigPreparedBy: 'প্রস্তুতকারীর স্বাক্ষর',
    sigController: 'পরীক্ষা নিয়ন্ত্রক',
    printDateLabel: 'তারিখ',
  };
}

export function formatTabulationResultCell(
  row: Pick<TabulationRow, 'hasFailed' | 'failedCount'>,
  lang: TabulationDocLang,
): string {
  const labels = getTabulationDocLabels(lang);
  if (!row.hasFailed) return labels.statusPass;
  const count = Number(row.failedCount || 0);
  if (count > 0) {
    return `${labels.statusFail} (${formatTabulationDigits(count, lang)})`;
  }
  return labels.statusFail;
}

export function formatTabulationScopeBanner(params: {
  examTitle: string;
  grade: TabulationGradeId;
  section: string;
  groupBn: TabulationGroupBn;
  lang: TabulationDocLang;
}): string {
  const { examTitle, grade, section, groupBn, lang } = params;
  const formattedExam = formatAdmitExamTitle(examTitle, lang);
  const labels = getTabulationDocLabels(lang);
  const is9or10 = grade === '9th' || grade === '10th';
  if (lang === 'en') {
    const scope = is9or10 ? getRankGroupEn(groupBn) : `Section ${section}`;
    return `${formattedExam} — ${labels.sheetTitle} (${RANK_GRADE_EN_MAP[grade]} • ${scope})`;
  }
  const scope = is9or10 ? `${groupBn} বিভাগ` : `শাখা ${section}`;
  return `${formattedExam} — ${labels.sheetTitle} (${RANK_GRADE_BN_MAP[grade]} • ${scope})`;
}

export function formatMeritCell(pos: number | null, lang: TabulationDocLang): string {
  if (!pos || pos <= 0) return '—';
  if (lang === 'en') return formatEnglishOrdinal(pos);
  if (pos === 1) return '১ম';
  if (pos === 2) return '২য়';
  if (pos === 3) return '৩য়';
  if (pos === 4) return '৪র্থ';
  if (pos === 5) return '৫ম';
  if (pos === 6) return '৬ষ্ঠ';
  if (pos === 7) return '৭ম';
  if (pos === 8) return '৮ম';
  if (pos === 9) return '৯ম';
  if (pos === 10) return '১০ম';
  return `${toBanglaDigits(pos)}তম`;
}

/**
 * Builds clean flat rows for 1-click Excel (.xlsx) download.
 * Supports both separate CQ/MCQ/Pr/Tot columns AND legacy combined breakdown mode.
 */
export function buildTabulationExcelRows(params: {
  rows: TabulationRow[];
  subjects: TabulationSubjectSpec[];
  lang: TabulationDocLang;
  columns: TabulationColumnOptions;
}): Array<Record<string, string | number>> {
  const { rows, subjects, lang, columns } = params;
  const labels = getTabulationDocLabels(lang);
  const visibleSubjects = filterVisibleTabulationSubjects(subjects, columns, rows);

  return rows.map((st) => {
    const out: Record<string, string | number> = {
      [labels.colRoll]: formatTabulationDigits(st.roll, lang),
      [labels.colName]: lang === 'en' ? st.nameEn || st.name : st.name,
    };

    for (const sub of visibleSubjects) {
      const shortName = formatTabulationSubjectName(sub.name, lang, sub.code);
      const colHeader = `${shortName} (${formatTabulationDigits(sub.fullMarks, lang)})`;
      const mark = st.subjectMarksMap[sub.code];

      if (columns.showBreakdown) {
        if (!mark) {
          out[colHeader] = '-';
        } else {
          const parts: string[] = [];
          if (mark.cq !== undefined) parts.push(`CQ:${mark.cq}`);
          if (mark.mcq !== undefined) parts.push(`MCQ:${mark.mcq}`);
          if (mark.practical !== undefined && mark.practical > 0) parts.push(`PR:${mark.practical}`);
          out[colHeader] =
            parts.length > 0
              ? `${mark.total} (${mark.grade}) [${parts.join('/')}]`
              : `${mark.total} (${mark.grade})`;
        }
        continue;
      }

      const subCols = resolveSubjectSubColumns(sub, columns);
      if (subCols.length === 1) {
        out[colHeader] = mark ? formatTabulationSubColCell(mark, 'tot', 'en').text : '-';
      } else {
        for (const sc of subCols) {
          const suffix =
            sc === 'cq'
              ? labels.colCq
              : sc === 'mcq'
                ? labels.colMcq
                : sc === 'practical'
                  ? labels.colPractical
                  : sc === 'ca'
                    ? labels.colCa
                    : labels.colSubTotal;
          const key = `${shortName} ${suffix}`;
          if (!mark) {
            out[key] = '-';
          } else {
            const formatted = formatTabulationSubColCell(mark, sc, 'en');
            out[key] = formatted.specialStatus ? formatted.text : Number(formatted.text) || formatted.text;
          }
        }
      }
    }

    out[labels.colTotal] = st.totalObtained;
    if (columns.show4thSubject) {
      out[labels.colGpaNo4th] = st.hasFailed ? '0.00' : st.gpaWithout4th.toFixed(2);
    }
    out[labels.colGpa] = st.hasFailed ? '0.00' : st.finalGPA.toFixed(2);
    out[labels.colGrade] = st.overallGrade;
    if (columns.showMerit) {
      out[labels.colMerit] = formatMeritCell(st.meritPosition, lang);
    }
    out[labels.colStatus] = formatTabulationResultCell(st, lang);
    return out;
  });
}

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Generates a Microsoft Word (.doc) compatible landscape HTML document
 * preserving 2-tier headers, paired Bangla/English tints, component-level red fail shading,
 * FAIL (N) counts, and official 3-column signature footer.
 */
export function buildTabulationWordHtml(params: {
  rows: TabulationRow[];
  subjects: TabulationSubjectSpec[];
  summary: TabulationSummaryStats;
  settings: Partial<SchoolSettings> | null | undefined;
  examTitle: string;
  grade: TabulationGradeId;
  section: string;
  groupBn: TabulationGroupBn;
  lang: TabulationDocLang;
  columns: TabulationColumnOptions;
  paperSize: TabulationPaperSize;
}): string {
  const {
    rows,
    subjects,
    summary,
    settings,
    examTitle,
    grade,
    section,
    groupBn,
    lang,
    columns,
    paperSize,
  } = params;
  const header = getTabulationInstitutionHeader(settings, lang);
  const labels = getTabulationDocLabels(lang);
  const visibleSubjects = filterVisibleTabulationSubjects(subjects, columns, rows);
  const paper = TABULATION_PAPER_SPECS[paperSize];
  const formattedExam = formatAdmitExamTitle(examTitle, lang);
  const is9or10 = grade === '9th' || grade === '10th';
  const gradeLabel = lang === 'en' ? RANK_GRADE_EN_MAP[grade] : RANK_GRADE_BN_MAP[grade];
  const scopeLabel = is9or10
    ? lang === 'en'
      ? getRankGroupEn(groupBn)
      : groupBn
    : section;
  const dateText =
    lang === 'bn' ? new Date().toLocaleDateString('bn-BD') : new Date().toLocaleDateString('en-GB');

  const toneBg = (tone: TabulationHeaderTone) => {
    if (tone === 'bangla') return '#ede9fe';
    if (tone === 'english') return '#e0f2fe';
    if (tone === 'optional') return '#fef3c7';
    return '#f1f5f9';
  };

  const subColLabel = (sc: TabulationSubColKey) =>
    sc === 'cq'
      ? labels.colCq
      : sc === 'mcq'
        ? labels.colMcq
        : sc === 'practical'
          ? labels.colPractical
          : sc === 'ca'
            ? labels.colCa
            : labels.colSubTotal;

  const subjectColSpecs = visibleSubjects.map((sub) => ({
    sub,
    subCols: resolveSubjectSubColumns(sub, columns),
    tone: getSubjectHeaderTone(sub),
  }));

  const headRow1 = subjectColSpecs
    .map(({ sub, subCols, tone }) => {
      const optNote = isOptionalSubjectSpec(sub)
        ? `<div style="font-size:7pt;font-weight:600;color:#92400e;">(${escapeHtml(labels.optionalTag)})</div>`
        : '';
      return `<th colspan="${subCols.length}" style="background:${toneBg(tone)};border:1px solid #475569;padding:3px 2px;text-align:center;font-size:8pt;">
        <div>${escapeHtml(formatTabulationSubjectName(sub.name, lang, sub.code))}</div>
        <div style="font-size:7pt;font-weight:600;color:#475569;">${escapeHtml(formatTabulationDigits(sub.code, lang))}</div>
        ${optNote}
      </th>`;
    })
    .join('');

  const headRow2 = subjectColSpecs
    .map(({ subCols, tone }) =>
      subCols
        .map(
          (sc) =>
            `<th style="background:${toneBg(tone)};border:1px solid #475569;padding:2px;text-align:center;font-size:7pt;font-weight:${sc === 'tot' ? '700' : '600'};">${escapeHtml(subColLabel(sc))}</th>`,
        )
        .join(''),
    )
    .join('');

  const bodyRows = rows
    .map((st) => {
      const cells = subjectColSpecs
        .map(({ sub, subCols }) => {
          const mark = st.subjectMarksMap[sub.code];
          const isOpt = Boolean(mark?.isOptional || isOptionalSubjectSpec(sub));
          return subCols
            .map((sc) => {
              if (!mark) {
                return `<td style="border:1px solid #94a3b8;padding:2px;text-align:center;color:#94a3b8;">—</td>`;
              }
              const formattedCell = formatTabulationSubColCell(mark, sc, lang);
              const isFailCell =
                sc === 'cq'
                  ? Boolean(mark.cqFailed || mark.cqStatus === 'M' || mark.cqStatus === 'A')
                  : sc === 'mcq'
                    ? Boolean(mark.mcqFailed || mark.mcqStatus === 'M' || mark.mcqStatus === 'A')
                    : sc === 'practical'
                      ? Boolean(mark.practicalFailed || mark.practicalStatus === 'M' || mark.practicalStatus === 'A')
                      : sc === 'ca'
                        ? Boolean(mark.caFailed || mark.caStatus === 'M' || mark.caStatus === 'A')
                        : Boolean(mark.totalFailed || mark.hasMissing);

              const bg =
                formattedCell.specialStatus === 'M'
                  ? '#fecdd3'
                  : formattedCell.specialStatus === 'A'
                    ? '#fef3c7'
                    : isFailCell
                      ? isOpt
                        ? '#fef3c7'
                        : '#fee2e2'
                      : '#ffffff';
              const color =
                formattedCell.specialStatus === 'M'
                  ? '#9f1239'
                  : formattedCell.specialStatus === 'A'
                    ? '#92400e'
                    : isFailCell
                      ? isOpt
                        ? '#b45309'
                        : '#b91c1c'
                      : '#0f172a';
              const fw = formattedCell.specialStatus || isFailCell || sc === 'tot' ? '700' : '400';
              return `<td style="border:1px solid #94a3b8;padding:2px;text-align:center;background:${bg};color:${color};font-weight:${fw};">${escapeHtml(formattedCell.text)}</td>`;
            })
            .join('');
        })
        .join('');

      const resultText = formatTabulationResultCell(st, lang);
      const resColor = st.hasFailed ? '#b91c1c' : '#15803d';
      return `<tr>
        <td style="border:1px solid #94a3b8;padding:2px 4px;text-align:center;font-weight:700;width:28px;white-space:nowrap;">${escapeHtml(formatTabulationDigits(st.roll, lang))}</td>
        <td style="border:1px solid #94a3b8;padding:2px 8px 2px 5px;text-align:left;font-weight:600;width:1%;white-space:nowrap;">${escapeHtml(lang === 'en' ? st.nameEn || st.name : st.name)}</td>
        ${cells}
        <td style="border:1px solid #94a3b8;padding:2px 4px;text-align:center;font-weight:700;">${escapeHtml(formatTabulationDigits(st.totalObtained, lang))}</td>
        ${columns.show4thSubject ? `<td style="border:1px solid #94a3b8;padding:2px 4px;text-align:center;">${escapeHtml(formatTabulationDigits(st.hasFailed ? '0.00' : st.gpaWithout4th.toFixed(2), lang))}</td>` : ''}
        <td style="border:1px solid #94a3b8;padding:2px 4px;text-align:center;font-weight:700;">${escapeHtml(formatTabulationDigits(st.hasFailed ? '0.00' : st.finalGPA.toFixed(2), lang))}</td>
        <td style="border:1px solid #94a3b8;padding:2px 4px;text-align:center;font-weight:700;color:${st.hasFailed ? '#b91c1c' : '#0f172a'};">${escapeHtml(st.overallGrade)}</td>
        <td style="border:1px solid #94a3b8;padding:2px 4px;text-align:center;font-weight:700;color:${resColor};white-space:nowrap;">${escapeHtml(resultText)}</td>
        ${columns.showMerit ? `<td style="border:1px solid #94a3b8;padding:2px 4px;text-align:center;font-weight:700;">${escapeHtml(formatMeritCell(st.meritPosition, lang))}</td>` : ''}
      </tr>`;
    })
    .join('');

  return `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" lang="${lang}">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(formattedExam)} - ${escapeHtml(labels.sheetTitle)}</title>
<style>
  @page { size: ${paper.cssPageSize}; margin: 8mm; }
  body { font-family: 'Noto Sans Bengali', 'Hind Siliguri', 'Segoe UI', 'Kalpurush', Arial, sans-serif; color: #0f172a; font-size: 8.5pt; }
  table { border-collapse: collapse; width: 100%; }
</style>
</head>
<body>
  <div style="text-align:center;margin-bottom:8px;">
    <div style="font-size:15pt;font-weight:800;">${escapeHtml(header.schoolName)}</div>
    ${header.address ? `<div style="font-size:8.5pt;color:#475569;">${escapeHtml(header.address)}</div>` : ''}
    <div style="margin:4px auto;display:inline-block;border:1px solid #334155;border-radius:4px;padding:2px 12px;font-size:9.5pt;font-weight:800;">${escapeHtml(labels.sheetTitle)}</div>
    <div style="font-size:9pt;font-weight:700;">${escapeHtml(formattedExam)}</div>
  </div>
  <div style="background:#f8fafc;border:1px solid #cbd5e1;padding:4px 8px;margin-bottom:6px;font-size:8pt;">
    <strong>${escapeHtml(labels.metaClass)}:</strong> ${escapeHtml(gradeLabel)} &nbsp;|&nbsp;
    <strong>${escapeHtml(is9or10 ? labels.metaGroup : labels.metaSection)}:</strong> ${escapeHtml(scopeLabel)} &nbsp;|&nbsp;
    <strong>${escapeHtml(labels.metaStudents)}:</strong> ${escapeHtml(formatTabulationDigits(summary.total, lang))} &nbsp;|&nbsp;
    <strong style="color:#15803d;">${escapeHtml(labels.summaryPassed)}: ${escapeHtml(formatTabulationDigits(summary.passed, lang))}</strong> &nbsp;|&nbsp;
    <strong style="color:#b91c1c;">${escapeHtml(labels.summaryFailed)}: ${escapeHtml(formatTabulationDigits(summary.failed, lang))}</strong> &nbsp;|&nbsp;
    <strong>${escapeHtml(labels.summaryPassRate)}:</strong> ${escapeHtml(formatTabulationDigits(summary.passRate.toFixed(1), lang))}% &nbsp;|&nbsp;
    <strong>${escapeHtml(labels.summaryAPlus)}:</strong> ${escapeHtml(formatTabulationDigits(summary.aPlus, lang))} &nbsp;|&nbsp;
    <strong>${escapeHtml(labels.printDateLabel)}:</strong> ${escapeHtml(dateText)}
  </div>
  <table>
    <thead>
      <tr>
        <th rowspan="2" style="background:#f1f5f9;border:1px solid #475569;padding:3px;text-align:center;width:28px;white-space:nowrap;">${escapeHtml(labels.colRoll)}</th>
        <th rowspan="2" style="background:#f1f5f9;border:1px solid #475569;padding:3px 8px 3px 5px;text-align:left;width:1%;white-space:nowrap;">${escapeHtml(labels.colName)}</th>
        ${headRow1}
        <th rowspan="2" style="background:#f1f5f9;border:1px solid #475569;padding:3px;text-align:center;">${escapeHtml(labels.colTotal)}</th>
        ${columns.show4thSubject ? `<th rowspan="2" style="background:#f1f5f9;border:1px solid #475569;padding:3px;text-align:center;">${escapeHtml(labels.colGpaNo4th)}</th>` : ''}
        <th rowspan="2" style="background:#f1f5f9;border:1px solid #475569;padding:3px;text-align:center;">${escapeHtml(labels.colGpa)}</th>
        <th rowspan="2" style="background:#f1f5f9;border:1px solid #475569;padding:3px;text-align:center;">${escapeHtml(labels.colGrade)}</th>
        <th rowspan="2" style="background:#f1f5f9;border:1px solid #475569;padding:3px;text-align:center;">${escapeHtml(labels.colStatus)}</th>
        ${columns.showMerit ? `<th rowspan="2" style="background:#f1f5f9;border:1px solid #475569;padding:3px;text-align:center;">${escapeHtml(labels.colMerit)}</th>` : ''}
      </tr>
      <tr>${headRow2}</tr>
    </thead>
    <tbody>${bodyRows}</tbody>
  </table>
  <table style="margin-top:28px;border:none;">
    <tr>
      <td style="border:none;text-align:center;width:33%;">_______________________<br/>${escapeHtml(labels.sigPreparedBy)}</td>
      <td style="border:none;text-align:center;width:33%;">_______________________<br/>${escapeHtml(labels.sigController)}</td>
      <td style="border:none;text-align:center;width:34%;"><strong>_______________________<br/>${escapeHtml(header.principalTitle)}</strong></td>
    </tr>
  </table>
</body>
</html>`;
}

/**
 * Generates clean read-only sample tabulation rows when DB has 0 students
 * so administrators can inspect print layout, paper widths, and red CQ/MCQ fail highlights immediately.
 */
export function buildSampleTabulationRows(
  grade: TabulationGradeId,
  section: string,
  groupBn: TabulationGroupBn,
  subjects: TabulationSubjectSpec[],
): TabulationRow[] {
  const presets = [
    {
      id: 'sample-tab-1',
      roll: '01',
      name: 'তানভীর আহমেদ চৌধুরী',
      nameEn: 'Tanvir Ahmed Chowdhury',
      scores: [86, 82, 84, 80, 92, 88, 85, 90, 84, 87, 89, 86],
      gpa: 5.0,
      gpaNo4th: 4.88,
      grade: 'A+',
      failed: false,
      failedCount: 0,
    },
    {
      id: 'sample-tab-2',
      roll: '02',
      name: 'নুসরাত জাহান মীম',
      nameEn: 'Nusrat Jahan Mim',
      scores: [78, 74, 76, 72, 82, 79, 75, 81, 77, 74, 80, 76],
      gpa: 4.5,
      gpaNo4th: 4.25,
      grade: 'A',
      failed: false,
      failedCount: 0,
    },
    {
      id: 'sample-tab-3',
      roll: '03',
      name: 'রাফিউল ইসলাম সাকিব',
      nameEn: 'Rafiul Islam Sakib',
      scores: [64, 62, 68, 60, 71, 66, 63, 70, 65, 67, 68, 64],
      gpa: 3.75,
      gpaNo4th: 3.5,
      grade: 'A-',
      failed: false,
      failedCount: 0,
    },
    {
      id: 'sample-tab-4',
      roll: '04',
      name: 'সাদিয়া আফরিন',
      nameEn: 'Sadia Afrin',
      scores: [55, 52, 26, 48, 39, 58, 54, 60, 29, 56, 54, 51],
      gpa: 0.0,
      gpaNo4th: 0.0,
      grade: 'F',
      failed: true,
      failedCount: 2,
    },
  ];

  const rows: TabulationRow[] = presets.map((p) => {
    const map: Record<string, TabulationCellMark> = {};
    let total = 0;
    let full = 0;
    let actualFailed = 0;

    subjects.forEach((sub, idx) => {
      const fm = sub.fullMarks || 100;
      const rawScore = p.scores[idx % p.scores.length];
      const sc = fm === 50 ? Math.round(rawScore / 2) : rawScore;
      const isOpt = isOptionalSubjectSpec(sub);

      let cq = Math.round(sc * 0.7);
      let mcq = sc - cq;
      let practical = 0;

      if ((sub.practicalFull ?? 0) > 0) {
        practical = Math.min(sub.practicalFull ?? 25, Math.round(sc * 0.25));
        const rem = Math.max(0, sc - practical);
        cq = (sub.cqFull ?? 50) > 0 ? Math.round(rem * 0.65) : 0;
        mcq = rem - cq;
      }

      // Showcase realistic component-level CQ fail & MCQ fail on sample student 04
      let cqFailed = false;
      let mcqFailed = false;
      const practicalFailed = false;
      let totalFailed = false;
      let lg: string;
      let gp: number;

      if (p.failed && !isOpt && idx === 4 && fm === 100) {
        // Passed total (39) BUT failed MCQ (7 < 10) — classic NCTB component fail!
        cq = 32;
        mcq = 7;
        mcqFailed = true;
        totalFailed = true;
        lg = 'F';
        gp = 0;
        actualFailed += 1;
      } else if (p.failed && !isOpt && (idx === 2 || idx === 8)) {
        // Low CQ + Low MCQ fail
        cq = Math.min(cq, 16);
        mcq = Math.min(mcq, 8);
        cqFailed = true;
        mcqFailed = (sub.mcqFull ?? 30) > 0;
        totalFailed = true;
        lg = 'F';
        gp = 0;
        actualFailed += 1;
      } else {
        const pct = (sc / fm) * 100;
        lg =
          pct >= 80
            ? 'A+'
            : pct >= 70
              ? 'A'
              : pct >= 60
                ? 'A-'
                : pct >= 50
                  ? 'B'
                  : pct >= 40
                    ? 'C'
                    : pct >= 33
                      ? 'D'
                      : 'F';
        gp =
          lg === 'A+'
            ? 5
            : lg === 'A'
              ? 4
              : lg === 'A-'
                ? 3.5
                : lg === 'B'
                  ? 3
                  : lg === 'C'
                    ? 2
                    : lg === 'D'
                      ? 1
                      : 0;
        totalFailed = lg === 'F';
        if (totalFailed && !isOpt) actualFailed += 1;
      }

      const finalTotal = cq + mcq + practical;
      map[sub.code] = {
        total: finalTotal,
        cq,
        mcq,
        practical: practical > 0 ? practical : undefined,
        grade: lg,
        point: gp,
        isOptional: isOpt,
        isPassed: !totalFailed,
        cqFailed,
        mcqFailed,
        practicalFailed,
        totalFailed,
      };
      total += finalTotal;
      full += fm;
    });

    return {
      id: p.id,
      roll: p.roll,
      name: p.name,
      nameEn: p.nameEn,
      gradeKey: grade,
      sectionNorm: section,
      groupBn: grade === '9th' || grade === '10th' ? groupBn : 'সাধারণ',
      optionalSubject: '',
      religion: 'Muslim',
      subjectMarksMap: map,
      totalObtained: total,
      totalFull: full,
      gpaWithout4th: p.gpaNo4th,
      bonusGP: Math.max(0, p.gpa - p.gpaNo4th),
      finalGPA: p.gpa,
      overallGrade: p.grade,
      hasFailed: p.failed,
      failedCount: p.failed ? Math.max(1, actualFailed) : 0,
      meritPosition: null,
      isSample: true,
    };
  });

  return assignTabulationMeritPositions(rows);
}

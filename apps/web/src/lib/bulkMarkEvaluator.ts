import type { DynamicClassSubject } from '@/lib/curriculumUtils';
import { getAllSubjectAliases } from '@/lib/markStorageUtils';
import type { MarkSpecialStatus } from '@/lib/markStatusUtils';
import { isReligionSubject } from '@/lib/religionUtils';
import {
  computeJointPassMarks,
  evaluateSubjectGradeAndPass,
  gpaToLetterGrade,
  PassEvaluationMode,
  resolveJointPairMatch,
} from '@/services/resultService';

export interface BulkSubjectBreakdown {
  cq: number;
  mcq: number;
  practical: number;
  ca?: number;
  total: number;
  cqStatus?: MarkSpecialStatus;
  mcqStatus?: MarkSpecialStatus;
  practicalStatus?: MarkSpecialStatus;
  caStatus?: MarkSpecialStatus;
  totalStatus?: MarkSpecialStatus;
}

export interface BulkRowEvaluationResult {
  totalObtained: number;
  totalFull: number;
  gpaWithout4th: number;
  bonusGP: number;
  gpa: number;
  grade: string;
  hasFailed: boolean;
  failedCount: number;
}

export interface SubjectComponentFlags {
  hasCq: boolean;
  hasMcq: boolean;
  hasPr: boolean;
  cqMax: number;
  mcqMax: number;
  prMax: number;
  activeParts: number;
  /** True only when the subject splits into 2+ distinct assessment boxes (e.g. CQ+MCQ, MCQ+Pr, CQ+MCQ+Pr). */
  isMultiPart: boolean;
}

/**
 * Resolves exact assessment component flags for a curriculum subject without falsely
 * inventing a 70-mark CQ input when `sub.cq === 0` (e.g. Class 9–10 ICT: MCQ 25 + Pr 25 = 50).
 */
export function resolveSubjectComponentFlags(
  sub: Partial<DynamicClassSubject> & { fullMarks?: number },
): SubjectComponentFlags {
  const full = Number(sub.fullMarks) || 100;
  const rawMcq = Number(sub.mcq) || 0;
  const rawPr = (Number(sub.practical) || 0) + (Number(sub.ca) || 0);
  const explicitCqDefined = sub.cq !== undefined && sub.cq !== null;
  const rawCq = explicitCqDefined ? Number(sub.cq) || 0 : Math.max(0, full - rawMcq - rawPr);

  const hasMcq = rawMcq > 0;
  const hasPr = rawPr > 0;
  const hasCq = rawCq > 0 || (!hasMcq && !hasPr);

  const cqMax = hasCq ? (rawCq > 0 ? rawCq : full) : 0;
  const mcqMax = hasMcq ? rawMcq : 0;
  const prMax = hasPr ? rawPr : 0;
  const activeParts = (hasCq ? 1 : 0) + (hasMcq ? 1 : 0) + (hasPr ? 1 : 0);

  return {
    hasCq,
    hasMcq,
    hasPr,
    cqMax,
    mcqMax,
    prMax,
    activeParts,
    isMultiPart: activeParts > 1,
  };
}

const OPTIONAL_KEYWORDS = [
  'কৃষি',
  'গার্হস্থ্য',
  'উচ্চতর গণিত',
  'কম্পিউটার শিক্ষা',
  'agriculture',
  'home science',
  'higher math',
];
const OPTIONAL_CODE_PREFIXES = ['AGR', 'HMS', 'HMT', 'CMP'];
const OPTIONAL_NCTB_CODES = ['126', '134', '151'];

export function isOptionalCurriculumSlot(s: Partial<DynamicClassSubject>): boolean {
  return (
    s.category === '৪র্থ বিষয়' ||
    s.category === 'ঐচ্ছিক' ||
    OPTIONAL_KEYWORDS.some((kw) => (s.name || '').toLowerCase().includes(kw)) ||
    OPTIONAL_CODE_PREFIXES.some((pfx) => String(s.code || '').startsWith(pfx)) ||
    OPTIONAL_NCTB_CODES.includes(String(s.code || '').trim())
  );
}

function doesSubjectMatchStudentOptional(
  s: Partial<DynamicClassSubject>,
  effectiveOptName: string,
): boolean {
  if (!effectiveOptName) return false;
  const sName = String(s.name || '').trim();
  const sCode = String(s.code || '').trim();
  const cleanOpt = effectiveOptName.trim();
  const cleanOptLower = cleanOpt.toLowerCase();
  return (
    sName === cleanOpt ||
    sName.includes(cleanOpt) ||
    cleanOpt.includes(sName) ||
    sCode === cleanOpt ||
    (cleanOpt.includes('উচ্চতর গণিত') && (sCode === '126' || sCode.startsWith('HMT'))) ||
    (cleanOpt.includes('কৃষি') && (sCode === '134' || sCode.startsWith('AGR'))) ||
    (cleanOpt.includes('জীববিজ্ঞান') && (sCode === '138' || sCode.startsWith('BIO'))) ||
    (cleanOpt.includes('গার্হস্থ্য') && (sCode === '151' || sCode.startsWith('HMS'))) ||
    ((cleanOpt.includes('অর্থনীতি') || cleanOptLower.includes('economics')) &&
      (sCode === '141' || sCode.startsWith('ECO')))
  );
}

/**
 * Evaluates a single student row in Bulk Mark Entry using the exact same NCTB rules
 * as `resultService.calculateStudentResult` and `OfficialMarksheetSheet`:
 * - Bangla 1st+2nd & English 1st+2nd joint pass (1 combined unit per pair)
 * - 4th / optional subject GP > 2.00 bonus (never failing overall GPA when < 33 or 0)
 * - Skipping un-taken `'৪র্থ বিষয়'` / `'ঐচ্ছিক'` curriculum slots (e.g. `141 অর্থনীতি`)
 * - Strict CQ / MCQ / Practical 33% component-wise pass in `'curriculum'` mode, or
 *   cumulative pass in `'total'` mode.
 */
export function evaluateBulkStudentRow(params: {
  grade: string;
  groupBn: string;
  optionalSubject?: string;
  subjects: DynamicClassSubject[];
  marks: Record<string, number>;
  subjectBreakdown: Record<string, BulkSubjectBreakdown>;
  passMode?: PassEvaluationMode;
}): BulkRowEvaluationResult {
  const {
    grade,
    groupBn,
    optionalSubject,
    subjects,
    marks,
    subjectBreakdown,
    passMode = 'curriculum',
  } = params;

  const isClass9or10 = grade === '9th' || grade === '10th';
  const rawOpt =
    optionalSubject && optionalSubject !== 'None' && optionalSubject !== 'নাই'
      ? optionalSubject.trim()
      : '';

  let effectiveOptName = rawOpt;
  if (!effectiveOptName && isClass9or10) {
    effectiveOptName = groupBn === 'বিজ্ঞান' ? 'উচ্চতর গণিত' : 'কৃষি শিক্ষা';
  }

  const compulsorySubjects = subjects.filter(
    (s) =>
      !doesSubjectMatchStudentOptional(s, effectiveOptName) &&
      !(isOptionalCurriculumSlot(s) && rawOpt !== 'নাই' && rawOpt !== 'None'),
  );

  let curriculumOptSubject = subjects.find((s) =>
    doesSubjectMatchStudentOptional(s, effectiveOptName),
  );
  if (!curriculumOptSubject && effectiveOptName) {
    curriculumOptSubject = subjects.find((s) => isOptionalCurriculumSlot(s));
  }
  // In Class 6–8, if student.optionalSubject wasn't explicitly set on the profile
  // but the class has a single 4th-subject slot with entered marks, evaluate it as 4th subject
  if (!curriculumOptSubject && !isClass9or10 && rawOpt !== 'নাই' && rawOpt !== 'None') {
    const candidateOpt = subjects.find((s) => isOptionalCurriculumSlot(s));
    if (candidateOpt && (Number(marks[candidateOpt.code] || 0) > 0 || Number(subjectBreakdown[candidateOpt.code]?.total || 0) > 0)) {
      curriculumOptSubject = candidateOpt;
    }
  }

  const readMark = (sub: DynamicClassSubject) => {
    const bd = subjectBreakdown[sub.code];
    const fallbackTotal = Number(marks[sub.code] || 0);
    if (!bd) {
      return { cq: fallbackTotal, mcq: 0, practical: 0, ca: 0, total: fallbackTotal };
    }
    const cq = bd.cqStatus ? 0 : Number(bd.cq || 0);
    const mcq = bd.mcqStatus ? 0 : Number(bd.mcq || 0);
    const rawPr = bd.practicalStatus ? 0 : Number(bd.practical || 0);
    const hasCaOnly = (Number(sub.practical) || 0) === 0 && (Number(sub.ca) || 0) > 0;
    const practical = hasCaOnly ? 0 : rawPr;
    const ca = hasCaOnly ? (bd.caStatus ? 0 : Number(bd.ca ?? rawPr)) : Number(bd.ca || 0);
    const total = bd.total !== undefined ? Number(bd.total || 0) : cq + mcq + rawPr;
    const hasMissing = Boolean(
      bd.cqStatus === 'M' ||
        bd.mcqStatus === 'M' ||
        bd.practicalStatus === 'M' ||
        bd.caStatus === 'M' ||
        bd.totalStatus === 'M',
    );
    const hasAbsent = Boolean(
      bd.cqStatus === 'A' ||
        bd.mcqStatus === 'A' ||
        bd.practicalStatus === 'A' ||
        bd.caStatus === 'A' ||
        bd.totalStatus === 'A',
    );
    return {
      cq,
      mcq,
      practical,
      ca,
      total,
      cqStatus: bd.cqStatus,
      mcqStatus: bd.mcqStatus,
      practicalStatus: bd.practicalStatus,
      caStatus: bd.caStatus,
      totalStatus: bd.totalStatus,
      hasMissing,
      hasAbsent,
    };
  };

  let totalObtained = 0;
  let totalFull = 0;
  let mainGPPoints = 0;
  let mainUnitsCount = 0;
  let failedCount = 0;

  const processedCodes = new Set<string>();
  const processedNames = new Set<string>();
  let hasReligionProcessed = false;

  for (let i = 0; i < compulsorySubjects.length; i++) {
    const sub = compulsorySubjects[i];
    if (processedCodes.has(sub.code) || processedNames.has(sub.name)) continue;

    const isRel = isReligionSubject(`${sub.code} ${sub.name}`);
    if (isRel) {
      if (hasReligionProcessed) continue;
      hasReligionProcessed = true;
    }

    const jointMatch = resolveJointPairMatch(compulsorySubjects, i, processedCodes, processedNames);
    if (jointMatch) {
      const primarySub = jointMatch.primary;
      const partnerSub = jointMatch.partner;
      const m1 = readMark(primarySub);
      const m2 = readMark(partnerSub);
      const jointTotal = m1.total + m2.total;
      const jointFull = (Number(primarySub.fullMarks) || 100) + (Number(partnerSub.fullMarks) || 100);

      const evalRes = evaluateSubjectGradeAndPass(
        {
          cq: m1.cq + m2.cq,
          mcq: m1.mcq + m2.mcq,
          practical: m1.practical + m2.practical,
          ca: m1.ca + m2.ca,
          total: jointTotal,
          hasMissing: Boolean(m1.hasMissing || m2.hasMissing),
        },
        {
          fullMarks: jointFull,
          cq: (Number(primarySub.cq) || 0) + (Number(partnerSub.cq) || 0),
          mcq: (Number(primarySub.mcq) || 0) + (Number(partnerSub.mcq) || 0),
          practical: (Number(primarySub.practical) || 0) + (Number(partnerSub.practical) || 0),
          ca: (Number(primarySub.ca) || 0) + (Number(partnerSub.ca) || 0),
          passMarks: computeJointPassMarks(primarySub, partnerSub),
          passRules: primarySub.passRules || partnerSub.passRules,
        },
        passMode,
      );

      if (!evalRes.isPassed) failedCount++;
      totalObtained += jointTotal;
      totalFull += jointFull;
      mainGPPoints += evalRes.gradePoint;
      mainUnitsCount += 1;

      processedCodes.add(primarySub.code);
      processedCodes.add(partnerSub.code);
      processedNames.add(primarySub.name);
      processedNames.add(partnerSub.name);
    } else {
      const m = readMark(sub);
      const fullMarks = Number(sub.fullMarks) || 100;
      const cqCap = Number(sub.cq) || 0;
      const isLegacyTotalOnlyEntry =
        passMode === 'curriculum' &&
        m.total > 0 &&
        m.mcq === 0 &&
        m.practical === 0 &&
        m.ca === 0 &&
        cqCap > 0 &&
        m.cq === m.total &&
        m.total > cqCap;

      const evalRes = evaluateSubjectGradeAndPass(
        m,
        sub,
        isLegacyTotalOnlyEntry ? 'total' : passMode,
      );

      if (!evalRes.isPassed) failedCount++;
      totalObtained += m.total;
      totalFull += fullMarks;
      mainGPPoints += evalRes.gradePoint;
      mainUnitsCount += 1;

      processedCodes.add(sub.code);
      processedNames.add(sub.name);
    }
  }

  let bonusGP = 0;
  if (curriculumOptSubject) {
    const optMark = readMark(curriculumOptSubject);
    const optFull = Number(curriculumOptSubject.fullMarks) || 100;
    const optEval = evaluateSubjectGradeAndPass(optMark, curriculumOptSubject, passMode);
    bonusGP = Math.max(0, Number((optEval.gradePoint - 2.0).toFixed(2)));
    totalObtained += optMark.total;
    totalFull += optFull;
  }

  const hasFailed = failedCount > 0;
  const gpaWithout4th =
    hasFailed || mainUnitsCount === 0 ? 0.0 : Number((mainGPPoints / mainUnitsCount).toFixed(2));
  const gpa =
    hasFailed || mainUnitsCount === 0
      ? 0.0
      : Math.min(5.0, Number(((mainGPPoints + bonusGP) / mainUnitsCount).toFixed(2)));
  const overallGrade = gpaToLetterGrade(gpa, hasFailed);

  return {
    totalObtained,
    totalFull,
    gpaWithout4th,
    bonusGP,
    gpa,
    grade: overallGrade,
    hasFailed,
    failedCount,
  };
}

function normalizeSubjectToken(raw: string): string {
  return raw
    .normalize('NFC')
    .replace(/য়/g, 'য়')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function stripParentheticalSuffix(raw: string): string {
  return normalizeSubjectToken(raw.replace(/\s*\([^)]*\)\s*/g, ' '));
}

export type BulkCsvComponentKind = 'mcq' | 'cq' | 'practical' | 'total';

export function parseBulkCsvHeader(rawHeader: string): {
  subjectPart: string;
  component: BulkCsvComponentKind;
} | null {
  const h = (rawHeader || '').trim();
  if (!h) return null;

  let component: BulkCsvComponentKind = 'total';
  let subjectPart = h;

  const patterns: Array<{ regex: RegExp; kind: BulkCsvComponentKind }> = [
    { regex: /\s*(?:\(\s*(?:mcq|এমসিকিউ)\s*\)|[_-]\s*mcq|\bmcq\b|এমসিকিউ)\s*$/i, kind: 'mcq' },
    { regex: /\s*(?:\(\s*(?:cq|লিখিত|সিকিউ)\s*\)|[_-]\s*cq|\bcq\b|লিখিত|সিকিউ)\s*$/i, kind: 'cq' },
    {
      regex: /\s*(?:\(\s*(?:practical|pr|ব্যবহারিক)\s*\)|[_-]\s*(?:practical|pr)|\bpractical\b|ব্যবহারিক)\s*$/i,
      kind: 'practical',
    },
    { regex: /\s*(?:\(\s*(?:total|মোট)\s*\)|[_-]\s*total|\btotal\b|মোট)\s*$/i, kind: 'total' },
  ];

  for (const p of patterns) {
    if (p.regex.test(h)) {
      component = p.kind;
      subjectPart = h.replace(p.regex, '').trim();
      break;
    }
  }

  if (!subjectPart) return null;
  return { subjectPart, component };
}

/**
 * Matches a CSV column header safely against a curriculum subject using exact normalized
 * aliases (supporting Bengali/English names, `য়` vs `য়`, and parenthetical suffixes like
 * `বাংলা ১ম পত্র (সাহিত্য)`) while preventing substring collisions (`বিজ্ঞান` ≠ `হিসাববিজ্ঞান`).
 */
export function matchBulkCsvHeaderToSubject(
  rawHeader: string,
  sub: Pick<DynamicClassSubject, 'code' | 'name' | 'nameBn' | 'nameEn'>,
): BulkCsvComponentKind | null {
  const parsed = parseBulkCsvHeader(rawHeader);
  if (!parsed) return null;

  const headerFull = normalizeSubjectToken(parsed.subjectPart);
  const headerStripped = stripParentheticalSuffix(parsed.subjectPart);
  if (!headerFull) return null;

  const candidateTokens = new Set<string>();
  const register = (v?: string) => {
    if (!v) return;
    const norm = normalizeSubjectToken(v);
    const stripped = stripParentheticalSuffix(v);
    if (norm) candidateTokens.add(norm);
    if (stripped) candidateTokens.add(stripped);
  };

  register(sub.code);
  register(sub.name);
  register(sub.nameBn);
  register(sub.nameEn);

  const aliasesByCode = getAllSubjectAliases(sub.code || '');
  aliasesByCode.names.forEach(register);
  aliasesByCode.codes.forEach(register);

  const aliasesByName = getAllSubjectAliases(sub.name || '');
  aliasesByName.names.forEach(register);
  aliasesByName.codes.forEach(register);

  // Unified Religion column in Bulk Entry accepts Islam/Hindu/Religion CSV headers cleanly
  if (isReligionSubject(`${sub.code} ${sub.name}`)) {
    register('ধর্ম ও নৈতিক শিক্ষা');
    register('ইসলাম ধর্ম ও নৈতিক শিক্ষা');
    register('ইসলাম ও নৈতিক শিক্ষা');
    register('হিন্দু ধর্ম ও নৈতিক শিক্ষা');
    register('Religion & Moral Education');
    register('Islam & Moral Education');
  }

  if (candidateTokens.has(headerFull) || (headerStripped && candidateTokens.has(headerStripped))) {
    return parsed.component;
  }
  return null;
}

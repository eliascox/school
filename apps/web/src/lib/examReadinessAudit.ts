/**
 * Pre-Result Readiness Audit Engine (`A` = Absent & `M` = Missing Script).
 *
 * Scans an exam cohort (either a single class/section/group or all classes across the school)
 * to report:
 *   1. Absent (`A`) students & subjects: e.g. "রোল ০১, ০২ এই বিষয়গুলোতে Absent (A)..."
 *   2. Missing (`M`) scripts & subjects: e.g. "রোল ০৫, ০৬ এর খাতার নম্বর মিসিং (M) দেখাচ্ছে..."
 *
 * Enforces the strict institutional rule:
 *   - `M` (Missing Script) STRICTLY BLOCKS result publication (`canPublish = false`) under all
 *     circumstances until every `M` cell is replaced with `0` or a valid numeric score.
 *   - `A` (Absent) shows an informational/readiness warning when preparing or publishing results,
 *     without blocking publication.
 */

import { type DynamicClassSubject, getActiveCurriculumSubjects } from '@/lib/curriculumUtils';
import { getUniversalStudentMark, type RetrievedMark } from '@/lib/markStorageUtils';
import { toBanglaDigits } from '@/lib/omr/omrTemplates';
import {
  RANK_GRADE_BN_MAP,
  buildStudentRankDedupKey,
  normalizeRankGrade,
  normalizeRankGroupAndSection,
  normalizeRankRollNumber,
} from '@/lib/rankResultUtils';
import {
  getReligionSubjectCode,
  getReligionSubjectDisplayName,
  getStudentReligion,
  isReligionSubject,
} from '@/lib/religionUtils';

export interface ReadinessScopeFilter {
  grade?: string;
  branchOrSection?: string;
  group?: string;
}

export interface ReadinessAuditSubjectDetail {
  subjectCode: string;
  subjectName: string;
  components: string[];
  labelBn: string;
}

export interface ReadinessStudentRecord {
  studentId: string;
  roll: string;
  rollBn: string;
  name: string;
  grade: '6th' | '7th' | '8th' | '9th' | '10th';
  gradeBn: string;
  branch: string;
  group: string;
  scopeLabelBn: string;
  subjects: ReadinessAuditSubjectDetail[];
}

export interface ReadinessSubjectRollGroup {
  key: string;
  grade: '6th' | '7th' | '8th' | '9th' | '10th';
  branch: string;
  group: string;
  scopeLabelBn: string;
  subjectCode: string;
  subjectName: string;
  rolls: string[];
  rollsBn: string[];
  markEntryHref: string;
  bulkEntryHref: string;
}

export interface ExamReadinessAuditReport {
  examTitle: string;
  isScoped: boolean;
  auditedStudentCount: number;
  hasAbsent: boolean;
  hasMissing: boolean;
  /** True ONLY when zero 'M' (Missing Script) cells exist in the audited scope. */
  canPublish: boolean;
  absentStudentCount: number;
  absentSubjectCellCount: number;
  missingStudentCount: number;
  missingSubjectCellCount: number;
  absentStudents: ReadinessStudentRecord[];
  missingStudents: ReadinessStudentRecord[];
  absentBySubject: ReadinessSubjectRollGroup[];
  missingBySubject: ReadinessSubjectRollGroup[];
  absentRollListBn: string;
  missingRollListBn: string;
  absentWarningTextBn: string;
  missingBlockerTextBn: string;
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

function isDefaultOptionalSlot(s: DynamicClassSubject): boolean {
  return (
    s.category === '৪র্থ বিষয়' ||
    s.category === 'ঐচ্ছিক' ||
    OPTIONAL_KEYWORDS.some((kw) => (s.name || '').toLowerCase().includes(kw)) ||
    OPTIONAL_CODE_PREFIXES.some((pfx) => (s.code || '').startsWith(pfx)) ||
    OPTIONAL_NCTB_CODES.includes(String(s.code || '').trim())
  );
}

function matchesStudentOptional(s: DynamicClassSubject, effectiveOptName: string): boolean {
  if (!effectiveOptName) return false;
  const sName = (s.name || '').trim();
  const sCode = (s.code || '').trim();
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

function collectMarkStatusComponents(
  mark: RetrievedMark,
  sub: DynamicClassSubject,
  target: 'A' | 'M',
): string[] {
  const hasMcq = (Number(sub.mcq) || 0) > 0;
  const hasPr = (Number(sub.practical) || 0) + (Number(sub.ca) || 0) > 0;
  const explicitCqDefined = sub.cq !== undefined && sub.cq !== null;
  const rawCq = explicitCqDefined
    ? Number(sub.cq) || 0
    : Math.max(0, (Number(sub.fullMarks) || 100) - (Number(sub.mcq) || 0) - ((Number(sub.practical) || 0) + (Number(sub.ca) || 0)));
  const hasCq = rawCq > 0 || (!hasMcq && !hasPr);
  const activePartCount = (hasCq ? 1 : 0) + (hasMcq ? 1 : 0) + (hasPr ? 1 : 0);

  const matchedParts: string[] = [];
  if (hasCq && mark.cqStatus === target) matchedParts.push('CQ');
  if (hasMcq && mark.mcqStatus === target) matchedParts.push('MCQ');
  if (hasPr && (mark.practicalStatus === target || mark.caStatus === target)) {
    matchedParts.push('ব্যবহারিক');
  }

  if (matchedParts.length === 0 && mark.totalStatus === target) {
    return [];
  }
  if (activePartCount <= 1 && matchedParts.length > 0) {
    // Single-component subject (e.g. English 1st Paper or Class 6-8 CQ-only): omit redundant '[CQ]' tag
    return [];
  }
  if (activePartCount > 1 && matchedParts.length === activePartCount) {
    // All parts of this multi-part subject have the same status -> concise subject-wide status
    return [];
  }
  return matchedParts;
}

function formatRollPadBn(roll: string): string {
  const trimmed = String(roll || '').trim();
  const num = normalizeRankRollNumber(trimmed);
  if (Number.isFinite(num) && num < 999999) {
    const padded = num < 10 ? String(num).padStart(2, '0') : String(num);
    return toBanglaDigits(padded);
  }
  return toBanglaDigits(trimmed);
}

function formatScopeLabelShortBn(
  grade: '6th' | '7th' | '8th' | '9th' | '10th',
  sectionNorm: string,
  groupBn: string,
): string {
  const gradeBn = RANK_GRADE_BN_MAP[grade] || grade;
  if (grade === '9th' || grade === '10th') {
    return `${gradeBn} (${groupBn})`;
  }
  return `${gradeBn} (শাখা ${sectionNorm})`;
}

export function buildMarkEntryDeepLink(params: {
  examTitle: string;
  grade: string;
  branch: string;
  subjectName: string;
}): string {
  const q = new URLSearchParams({
    exam: params.examTitle,
    grade: params.grade,
    branch: params.branch,
    subject: params.subjectName,
  });
  return `/dashboard/exam/mark-entry?${q.toString()}`;
}

export function buildBulkEntryDeepLink(params: {
  examTitle: string;
  grade: string;
  branch: string;
}): string {
  const q = new URLSearchParams({
    exam: params.examTitle,
    grade: params.grade,
    branch: params.branch,
  });
  return `/dashboard/exam/bulk-entry?${q.toString()}`;
}

const GRADE_SORT_ORDER: Record<string, number> = {
  '6th': 6,
  '7th': 7,
  '8th': 8,
  '9th': 9,
  '10th': 10,
};

/**
 * Audits all students in a given scope (or across the entire school when `scope` is omitted/null)
 * for `'A'` (Absent) and `'M'` (Missing Script) marks.
 */
export function auditExamAbsentAndMissing(params: {
  examTitle: string;
  students: Array<Record<string, unknown>>;
  scope?: ReadinessScopeFilter | null;
}): ExamReadinessAuditReport {
  const { examTitle, students, scope } = params;
  const isScoped = Boolean(scope?.grade);

  const targetScopeGrade = scope?.grade ? normalizeRankGrade(scope.grade) : null;
  const targetScopeMeta =
    targetScopeGrade && scope
      ? normalizeRankGroupAndSection(targetScopeGrade, scope.branchOrSection, scope.group)
      : null;

  interface NormalizedStudentItem {
    id: string;
    roll: string;
    name: string;
    grade: '6th' | '7th' | '8th' | '9th' | '10th';
    sectionNorm: string;
    branchForStorage: string;
    groupBn: string;
    optionalSubject: string;
    religion: ReturnType<typeof getStudentReligion>;
  }

  const deduped = new Map<string, NormalizedStudentItem>();
  students.forEach((st, idx) => {
    const g = normalizeRankGrade(st.grade ?? st.gradeBn ?? '6th');
    const { groupBn, sectionNorm } = normalizeRankGroupAndSection(
      g,
      st.section ?? st.branch,
      st.group,
    );
    if (targetScopeGrade && g !== targetScopeGrade) return;
    if (targetScopeGrade && targetScopeMeta) {
      const is910 = g === '9th' || g === '10th';
      if (is910 && groupBn !== targetScopeMeta.groupBn) return;
      if (!is910 && sectionNorm.toLowerCase() !== targetScopeMeta.sectionNorm.toLowerCase()) {
        return;
      }
    }

    const roll = String(st.roll ?? String(idx + 1).padStart(2, '0')).trim();
    const dedupKey = buildStudentRankDedupKey(g, sectionNorm, groupBn, roll);
    if (deduped.has(dedupKey)) return;

    const is910 = g === '9th' || g === '10th';
    const branchForStorage = is910
      ? groupBn === 'মানবিক'
        ? 'Humanities'
        : groupBn === 'ব্যবসায় শিক্ষা'
          ? 'Commerce'
          : 'Science'
      : sectionNorm || 'A';

    deduped.set(dedupKey, {
      id: String(st.id || `st_${dedupKey}`),
      roll,
      name: String(st.name || 'শিক্ষার্থী'),
      grade: g,
      sectionNorm,
      branchForStorage,
      groupBn: is910 ? groupBn : 'সাধারণ',
      optionalSubject: String(st.optionalSubject || ''),
      religion: getStudentReligion(st as { religion?: string; name?: string }),
    });
  });

  const orderedStudents = Array.from(deduped.values()).sort((a, b) => {
    const gDiff = (GRADE_SORT_ORDER[a.grade] || 99) - (GRADE_SORT_ORDER[b.grade] || 99);
    if (gDiff !== 0) return gDiff;
    const sDiff = a.branchForStorage.localeCompare(b.branchForStorage);
    if (sDiff !== 0) return sDiff;
    return normalizeRankRollNumber(a.roll) - normalizeRankRollNumber(b.roll);
  });

  const absentStudents: ReadinessStudentRecord[] = [];
  const missingStudents: ReadinessStudentRecord[] = [];
  let absentSubjectCellCount = 0;
  let missingSubjectCellCount = 0;

  const absentSubjectGroupMap = new Map<string, ReadinessSubjectRollGroup>();
  const missingSubjectGroupMap = new Map<string, ReadinessSubjectRollGroup>();

  const registerSubjectRoll = (
    targetMap: Map<string, ReadinessSubjectRollGroup>,
    st: NormalizedStudentItem,
    scopeLabelBn: string,
    subCode: string,
    subName: string,
  ) => {
    const key = `${st.grade}__${st.branchForStorage}__${subCode || subName}`;
    let grp = targetMap.get(key);
    if (!grp) {
      grp = {
        key,
        grade: st.grade,
        branch: st.branchForStorage,
        group: st.groupBn,
        scopeLabelBn,
        subjectCode: subCode,
        subjectName: subName,
        rolls: [],
        rollsBn: [],
        markEntryHref: buildMarkEntryDeepLink({
          examTitle,
          grade: st.grade,
          branch: st.branchForStorage,
          subjectName: subName,
        }),
        bulkEntryHref: buildBulkEntryDeepLink({
          examTitle,
          grade: st.grade,
          branch: st.branchForStorage,
        }),
      };
      targetMap.set(key, grp);
    }
    const rBn = formatRollPadBn(st.roll);
    if (!grp.rollsBn.includes(rBn)) {
      grp.rolls.push(st.roll);
      grp.rollsBn.push(rBn);
    }
  };

  for (const st of orderedStudents) {
    const is910 = st.grade === '9th' || st.grade === '10th';
    const configured = getActiveCurriculumSubjects(
      st.grade,
      st.groupBn,
      st.optionalSubject,
      st.religion,
    );
    if (!configured || configured.length === 0) continue;

    const rawOpt =
      st.optionalSubject && st.optionalSubject !== 'None' && st.optionalSubject !== 'নাই'
        ? st.optionalSubject.trim()
        : '';
    let effectiveOptName = rawOpt;
    if (!effectiveOptName && is910) {
      effectiveOptName = st.groupBn === 'বিজ্ঞান' ? 'উচ্চতর গণিত' : 'কৃষি শিক্ষা';
    }

    const compulsory = configured.filter(
      (s) =>
        !matchesStudentOptional(s, effectiveOptName) &&
        !(isDefaultOptionalSlot(s) && rawOpt !== 'নাই' && rawOpt !== 'None'),
    );
    const optSub = configured.find(
      (s) => matchesStudentOptional(s, effectiveOptName) || (effectiveOptName && isDefaultOptionalSlot(s)),
    );
    const subjectsToCheck: DynamicClassSubject[] = [...compulsory];
    if (optSub && !subjectsToCheck.some((s) => s.code === optSub.code)) {
      subjectsToCheck.push(optSub);
    }

    const scopeLabelBn = formatScopeLabelShortBn(st.grade, st.sectionNorm, st.groupBn);
    const stAbsentSubs: ReadinessAuditSubjectDetail[] = [];
    const stMissingSubs: ReadinessAuditSubjectDetail[] = [];
    let hasRelChecked = false;
    const seenCodes = new Set<string>();

    for (const sub of subjectsToCheck) {
      if (seenCodes.has(sub.code)) continue;
      seenCodes.add(sub.code);

      const isRel = isReligionSubject(`${sub.code} ${sub.name}`);
      if (isRel) {
        if (hasRelChecked) continue;
        hasRelChecked = true;
      }

      const resolvedCode = isRel ? getReligionSubjectCode(st.religion) : sub.code;
      const resolvedName = isRel
        ? getReligionSubjectDisplayName(st.religion)
        : sub.name.replace(/\s*\(.*?\)/g, '').trim() || sub.name;

      const retrieved = getUniversalStudentMark({
        exam: examTitle,
        grade: st.grade,
        branch: st.branchForStorage,
        group: st.groupBn,
        subjectCodeOrName: resolvedCode || resolvedName,
        studentRoll: st.roll,
        studentId: st.id,
        studentName: st.name,
        religion: st.religion,
      });

      if (!retrieved.hasMarks) continue;

      if (retrieved.hasAbsent) {
        const comps = collectMarkStatusComponents(retrieved, sub, 'A');
        const labelBn = comps.length > 0 ? `${resolvedName} (${comps.join(', ')})` : resolvedName;
        stAbsentSubs.push({
          subjectCode: resolvedCode,
          subjectName: resolvedName,
          components: comps,
          labelBn,
        });
        absentSubjectCellCount += Math.max(1, comps.length);
        registerSubjectRoll(absentSubjectGroupMap, st, scopeLabelBn, resolvedCode, resolvedName);
      }

      if (retrieved.hasMissing) {
        const comps = collectMarkStatusComponents(retrieved, sub, 'M');
        const labelBn = comps.length > 0 ? `${resolvedName} (${comps.join(', ')})` : resolvedName;
        stMissingSubs.push({
          subjectCode: resolvedCode,
          subjectName: resolvedName,
          components: comps,
          labelBn,
        });
        missingSubjectCellCount += Math.max(1, comps.length);
        registerSubjectRoll(missingSubjectGroupMap, st, scopeLabelBn, resolvedCode, resolvedName);
      }
    }

    const rollBn = formatRollPadBn(st.roll);
    if (stAbsentSubs.length > 0) {
      absentStudents.push({
        studentId: st.id,
        roll: st.roll,
        rollBn,
        name: st.name,
        grade: st.grade,
        gradeBn: RANK_GRADE_BN_MAP[st.grade] || st.grade,
        branch: st.branchForStorage,
        group: st.groupBn,
        scopeLabelBn,
        subjects: stAbsentSubs,
      });
    }

    if (stMissingSubs.length > 0) {
      missingStudents.push({
        studentId: st.id,
        roll: st.roll,
        rollBn,
        name: st.name,
        grade: st.grade,
        gradeBn: RANK_GRADE_BN_MAP[st.grade] || st.grade,
        branch: st.branchForStorage,
        group: st.groupBn,
        scopeLabelBn,
        subjects: stMissingSubs,
      });
    }
  }

  const absentRollListBn = absentStudents
    .map((s) => (isScoped ? s.rollBn : `${s.scopeLabelBn} রোল ${s.rollBn}`))
    .join(', ');
  const missingRollListBn = missingStudents
    .map((s) => (isScoped ? s.rollBn : `${s.scopeLabelBn} রোল ${s.rollBn}`))
    .join(', ');

  const formatStudentDetailList = (list: ReadinessStudentRecord[], maxItems = 6): string => {
    const shown = list.slice(0, maxItems).map((s) => {
      const prefix = isScoped ? `রোল ${s.rollBn}` : `${s.scopeLabelBn} রোল ${s.rollBn}`;
      return `${prefix} [${s.subjects.map((sub) => sub.labelBn).join(', ')}]`;
    });
    const extra =
      list.length > maxItems ? ` এবং আরও ${toBanglaDigits(list.length - maxItems)} জন` : '';
    return `${shown.join(' • ')}${extra}`;
  };

  const absentWarningTextBn =
    absentStudents.length === 0
      ? ''
      : isScoped
        ? `রোল ${absentStudents.map((s) => s.rollBn).join(', ')} — এই বিষয়গুলোতে অনুপস্থিত (Absent - A): ${formatStudentDetailList(absentStudents)}।`
        : `অনুপস্থিত (Absent - A) শিক্ষার্থী (${toBanglaDigits(absentStudents.length)} জন): ${formatStudentDetailList(absentStudents)}।`;

  const missingBlockerTextBn =
    missingStudents.length === 0
      ? ''
      : isScoped
        ? `রোল ${missingStudents.map((s) => s.rollBn).join(', ')} — এর খাতার নম্বর মিসিং (M) দেখাচ্ছে: ${formatStudentDetailList(missingStudents)}। M থাকলে কোনো অবস্থাতেই ফলাফল প্রকাশ করা যাবে না — নম্বর এন্ট্রিতে গিয়ে M-এর ঘরে ০ অথবা প্রাপ্ত ডিজিট বসান।`
        : `মোট ${toBanglaDigits(missingStudents.length)} জন শিক্ষার্থীর খাতার নম্বর মিসিং (M) দেখাচ্ছে: ${formatStudentDetailList(missingStudents)}। M থাকলে কোনো অবস্থাতেই ফলাফল প্রকাশ করা যাবে না — নম্বর এন্ট্রিতে গিয়ে M-এর ঘরে ০ অথবা প্রাপ্ত ডিজিট বসান।`;

  return {
    examTitle,
    isScoped,
    auditedStudentCount: orderedStudents.length,
    hasAbsent: absentStudents.length > 0,
    hasMissing: missingStudents.length > 0,
    canPublish: missingStudents.length === 0,
    absentStudentCount: absentStudents.length,
    absentSubjectCellCount,
    missingStudentCount: missingStudents.length,
    missingSubjectCellCount,
    absentStudents,
    missingStudents,
    absentBySubject: Array.from(absentSubjectGroupMap.values()),
    missingBySubject: Array.from(missingSubjectGroupMap.values()),
    absentRollListBn,
    missingRollListBn,
    absentWarningTextBn,
    missingBlockerTextBn,
  };
}

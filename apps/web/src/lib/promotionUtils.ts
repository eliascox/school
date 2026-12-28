import { normalizeRollDigits } from '@/lib/resultPortalUtils';

export type PromotionGradeKey = '6th' | '7th' | '8th' | '9th' | '10th';
export type PromotionRollMode = 'keep' | 'merit';
export type PromotionStatusFilter = 'all' | 'Pass' | 'Fail' | 'Pending' | 'selected';
export type PromotionType =
  | 'regular'
  | 'special_consideration'
  | 'application'
  | 'repeat_same_class'
  | 'group_split';

export const PROMOTION_TYPE_LABELS_BN: Record<PromotionType, string> = {
  regular: 'নিয়মিত (মেধাতালিকা)',
  special_consideration: 'বিশেষ বিবেচনা',
  application: 'আবেদনের ভিত্তিতে',
  repeat_same_class: 'একই শ্রেণিতে পুনঃভর্তি',
  group_split: '৯ম শ্রেণি বিভাগ বিভাজন',
};

export type PromotionMeritTier =
  | 'passed'
  | 'failed_tier'
  | 'special_approved'
  | 'withheld'
  | 'pending';

export interface StudentPromotionItem {
  id: string;
  roll: string;
  name: string;
  grade: string;
  section: string;
  group: string;
  session?: string;
  gpa: string;
  letterGrade?: string;
  status: 'Pass' | 'Fail' | 'Pending';
  hasMarks: boolean;
  failedCount?: number;
  totalObtained?: number;
  gpaWithout4th?: number;
  meritPosition?: number | null;
  meritTier?: PromotionMeritTier;
  isApprovedByMeritList?: boolean;
  isSpeciallyApproved?: boolean;
  selected: boolean;
  alreadyPromoted?: boolean;
}

export interface StagedPromotionEntry {
  studentId: string;
  name: string;
  prevRoll: string;
  newRoll: string;
  prevSection: string;
  newSection: string;
  prevGroup: string;
  newGroup: string;
  meritPosition?: number | null;
  meritTier?: PromotionMeritTier;
}

export interface StagedPromotionBatch {
  id: string;
  examTitle: string;
  fromGrade: PromotionGradeKey;
  toGrade: string;
  sourceSession: string;
  targetSession: string;
  rollMode: PromotionRollMode;
  targetGroup?: string;
  createdAt: string;
  entries: StagedPromotionEntry[];
}

export interface TargetClassCollisionResult {
  hasCollision: boolean;
  blockingCount: number;
  deferredSourceSessionCount: number;
  isTargetMainPromotionCompleted: boolean;
  sameTargetSessionCount: number;
  targetGradeKey: string;
  targetGradeLabelBn: string;
  recommendedPreviousGrade: PromotionGradeKey | null;
  recommendedPreviousLabelBn: string | null;
}

/**
 * Top-down safe rollover sequence so every destination class is emptied BEFORE
 * the lower class moves into it (10th → Alumni, 9th → 10th, 8th → 9th, 7th → 8th, 6th → 7th).
 */
export const TOP_DOWN_PROMOTION_ORDER: PromotionGradeKey[] = [
  '10th',
  '9th',
  '8th',
  '7th',
  '6th',
];

export interface PromotionStepConfig {
  fromKey: PromotionGradeKey;
  fromShortBn: string;
  fromLabelBn: string;
  toKey: string;
  toLabelBn: string;
  toShortBn: string;
}

export const PROMOTION_STEPS: PromotionStepConfig[] = [
  {
    fromKey: '6th',
    fromShortBn: '৬ষ্ঠ',
    fromLabelBn: '৬ষ্ঠ শ্রেণি',
    toKey: '7th',
    toLabelBn: '৭ম শ্রেণি (7th)',
    toShortBn: '৭ম শ্রেণি',
  },
  {
    fromKey: '7th',
    fromShortBn: '৭ম',
    fromLabelBn: '৭ম শ্রেণি',
    toKey: '8th',
    toLabelBn: '৮ম শ্রেণি (8th)',
    toShortBn: '৮ম শ্রেণি',
  },
  {
    fromKey: '8th',
    fromShortBn: '৮ম',
    fromLabelBn: '৮ম শ্রেণি',
    toKey: '9th',
    toLabelBn: '৯ম শ্রেণি (9th)',
    toShortBn: '৯ম শ্রেণি',
  },
  {
    fromKey: '9th',
    fromShortBn: '৯ম',
    fromLabelBn: '৯ম শ্রেণি',
    toKey: '10th',
    toLabelBn: '১০ম শ্রেণি (10th)',
    toShortBn: '১০ম শ্রেণি',
  },
  {
    fromKey: '10th',
    fromShortBn: '১০ম',
    fromLabelBn: '১০ম শ্রেণি',
    toKey: 'Alumni',
    toLabelBn: 'এসএসসি পাস আউট (Alumni)',
    toShortBn: 'অ্যালুমনাই (পাস আউট)',
  },
];

export function getPromotionStep(fromKey: PromotionGradeKey): PromotionStepConfig {
  return PROMOTION_STEPS.find((s) => s.fromKey === fromKey) || PROMOTION_STEPS[0];
}

export interface PromotionCounts {
  total: number;
  passed: number;
  failed: number;
  pending: number;
  alreadyPromoted: number;
  selected: number;
  selectedPassed: number;
  selectedPending: number;
  selectedFailed: number;
}

export function computePromotionCounts(students: StudentPromotionItem[]): PromotionCounts {
  let passed = 0;
  let failed = 0;
  let pending = 0;
  let alreadyPromoted = 0;
  let selected = 0;
  let selectedPassed = 0;
  let selectedPending = 0;
  let selectedFailed = 0;

  for (const st of students) {
    if (st.status === 'Pass') passed++;
    else if (st.status === 'Fail') failed++;
    else pending++;

    if (st.alreadyPromoted) {
      alreadyPromoted++;
      continue;
    }

    if (st.selected) {
      selected++;
      if (st.status === 'Pass') selectedPassed++;
      else if (st.status === 'Fail') selectedFailed++;
      else selectedPending++;
    }
  }

  return {
    total: students.length,
    passed,
    failed,
    pending,
    alreadyPromoted,
    selected,
    selectedPassed,
    selectedPending,
    selectedFailed,
  };
}

function parseRollNumber(roll: string): number {
  const digits = normalizeRollDigits(roll).replace(/\D/g, '');
  const n = parseInt(digits, 10);
  return Number.isNaN(n) ? Number.MAX_SAFE_INTEGER : n;
}

function formatPaddedRoll(num: number): string {
  return String(num).padStart(2, '0');
}

/**
 * Computes the previewed next-class roll number for every selected promotable student.
 * - `keep`: preserves normalized existing roll.
 * - `merit`: ranks eligible selected students by Pass > Pending > Fail, GPA desc,
 *            totalObtained desc, original roll asc, assigning sequential 01, 02, ...
 * - Returns `{}` when targetGradeKey === 'Alumni' (graduated students are archived, not re-rolled).
 */
export function computeNewRollPreviewMap(
  students: StudentPromotionItem[],
  rollMode: PromotionRollMode,
  targetGradeKey: string
): Record<string, string> {
  if (targetGradeKey === 'Alumni') return {};

  const eligibleSelected = students.filter((s) => s.selected && !s.alreadyPromoted);
  const result: Record<string, string> = {};

  if (rollMode === 'keep') {
    for (const st of eligibleSelected) {
      const clean = normalizeRollDigits(st.roll);
      const n = parseRollNumber(clean);
      result[st.id] = n !== Number.MAX_SAFE_INTEGER ? formatPaddedRoll(n) : clean || '01';
    }
    return result;
  }

  const statusRank = (status: StudentPromotionItem['status']): number => {
    if (status === 'Pass') return 0;
    if (status === 'Pending') return 1;
    return 2;
  };

  const ranked = [...eligibleSelected].sort((a, b) => {
    const sDiff = statusRank(a.status) - statusRank(b.status);
    if (sDiff !== 0) return sDiff;

    const gpaA = parseFloat(a.gpa);
    const gpaB = parseFloat(b.gpa);
    const safeGpaA = Number.isNaN(gpaA) ? -1 : gpaA;
    const safeGpaB = Number.isNaN(gpaB) ? -1 : gpaB;
    if (safeGpaB !== safeGpaA) return safeGpaB - safeGpaA;

    const marksA = a.totalObtained ?? 0;
    const marksB = b.totalObtained ?? 0;
    if (marksB !== marksA) return marksB - marksA;

    return parseRollNumber(a.roll) - parseRollNumber(b.roll);
  });

  ranked.forEach((st, idx) => {
    result[st.id] = formatPaddedRoll(idx + 1);
  });

  return result;
}

export function normalizeGroupForMatch(group: string | undefined): string {
  const g = (group || 'সাধারণ').trim();
  const low = g.toLowerCase();
  if (g.includes('বিজ্ঞান') || low.includes('science')) return 'বিজ্ঞান';
  if (g.includes('মানবিক') || low.includes('humanities') || low.includes('arts')) return 'মানবিক';
  if (
    g.includes('ব্যবসায়') ||
    g.includes('ব্যবসায়') ||
    low.includes('business') ||
    low.includes('commerce')
  ) {
    return 'ব্যবসায় শিক্ষা';
  }
  return 'সাধারণ';
}

export function filterPromotionStudents(
  students: StudentPromotionItem[],
  filters: {
    statusFilter?: PromotionStatusFilter;
    groupFilter?: string;
    query?: string;
  }
): StudentPromotionItem[] {
  const statusFilter = filters.statusFilter || 'all';
  const groupFilter = filters.groupFilter || 'all';
  const q = normalizeRollDigits(filters.query || '').toLowerCase();

  return students.filter((st) => {
    if (statusFilter === 'selected') {
      if (!st.selected || st.alreadyPromoted) return false;
    } else if (statusFilter !== 'all') {
      if (st.status !== statusFilter) return false;
    }

    if (groupFilter !== 'all') {
      if (normalizeGroupForMatch(st.group) !== normalizeGroupForMatch(groupFilter)) {
        return false;
      }
    }

    if (q) {
      const haystack = [
        st.name,
        st.id,
        normalizeRollDigits(st.roll),
        st.section,
        st.group,
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }

    return true;
  });
}

export function normalizePromotionSessionYear(session?: string | null): string {
  const ascii = normalizeRollDigits(String(session || '')).trim();
  if (!ascii) return '';
  const years = ascii.match(/\d{4}/g);
  if (years && years.length > 0) return years[years.length - 1];
  return ascii.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function normalizeGradeToken(grade?: string | null): string {
  const raw = String(grade || '').trim().toLowerCase();
  if (!raw) return '';
  if (raw === 'alumni' || raw.includes('alumni') || raw.includes('পাস আউট')) return 'Alumni';
  if (raw.includes('10') || raw.includes('ten') || raw.includes('১০')) return '10th';
  if (raw.includes('9') || raw.includes('nine') || raw.includes('৯')) return '9th';
  if (raw.includes('8') || raw.includes('eight') || raw.includes('৮')) return '8th';
  if (raw.includes('7') || raw.includes('seven') || raw.includes('৭')) return '7th';
  if (raw.includes('6') || raw.includes('six') || raw.includes('৬')) return '6th';
  return raw;
}

/**
 * Checks whether promoting from `sourceGrade` into `targetGradeKey` would collide with
 * active students from `sourceSession` still sitting inside `targetGradeKey`.
 * Once `targetGradeKey` has completed its own main promotion for `targetSession` (or remaining
 * failed/uncertain students are explicitly deferred in `sourceSession`), remaining `sourceSession`
 * students are reported as `deferredSourceSessionCount` and do NOT block `sourceGrade -> targetGradeKey`.
 */
export function detectTargetClassCollision(
  allStudents: Array<
    ExistingTargetStudentLike & {
      prevGrade?: string;
    }
  >,
  sourceGrade: PromotionGradeKey,
  targetGradeKey: string,
  sourceSession: string,
  targetSession: string,
  options?: {
    completedSourceGradesInTargetSession?: string[];
    forceDeferRemaining?: boolean;
  },
): TargetClassCollisionResult {
  const step = getPromotionStep(sourceGrade);
  if (targetGradeKey === 'Alumni') {
    return {
      hasCollision: false,
      blockingCount: 0,
      deferredSourceSessionCount: 0,
      isTargetMainPromotionCompleted: true,
      sameTargetSessionCount: 0,
      targetGradeKey,
      targetGradeLabelBn: step.toShortBn,
      recommendedPreviousGrade: null,
      recommendedPreviousLabelBn: null,
    };
  }

  const srcYear = normalizePromotionSessionYear(sourceSession);
  const tgtYear = normalizePromotionSessionYear(targetSession);
  const normSource = normalizeGradeToken(sourceGrade);
  const normTarget = normalizeGradeToken(targetGradeKey);

  let rawSourceSessionCount = 0;
  let sameTargetSessionCount = 0;
  let hasPromotedOutFromTargetToNext = false;
  let hasPromotedFromSourceIntoTarget = false;

  for (const st of allStudents) {
    const g = normalizeGradeToken(st.grade || st.gradeBn);
    const prevG = normalizeGradeToken(st.prevGrade);
    const stYear = normalizePromotionSessionYear(st.session);

    if (tgtYear && stYear === tgtYear && prevG === normTarget && g !== normTarget) {
      hasPromotedOutFromTargetToNext = true;
    }

    if (g !== normTarget) continue;

    if (tgtYear && stYear === tgtYear) {
      sameTargetSessionCount++;
      if (prevG === normSource) {
        hasPromotedFromSourceIntoTarget = true;
      }
    } else if (!srcYear || !stYear || stYear === srcYear || stYear !== tgtYear) {
      rawSourceSessionCount++;
    }
  }

  const completedSet = new Set(
    (options?.completedSourceGradesInTargetSession || []).map((g) => normalizeGradeToken(g)),
  );
  const isTargetMainPromotionCompleted =
    Boolean(options?.forceDeferRemaining) ||
    completedSet.has(normTarget) ||
    hasPromotedOutFromTargetToNext ||
    hasPromotedFromSourceIntoTarget;

  const blockingCount = isTargetMainPromotionCompleted ? 0 : rawSourceSessionCount;
  const deferredSourceSessionCount = isTargetMainPromotionCompleted ? rawSourceSessionCount : 0;

  const recommendedPrev =
    TOP_DOWN_PROMOTION_ORDER.includes(normTarget as PromotionGradeKey)
      ? (normTarget as PromotionGradeKey)
      : null;
  const recommendedStep = recommendedPrev ? getPromotionStep(recommendedPrev) : null;

  return {
    hasCollision: blockingCount > 0,
    blockingCount,
    deferredSourceSessionCount,
    isTargetMainPromotionCompleted,
    sameTargetSessionCount,
    targetGradeKey,
    targetGradeLabelBn: step.toShortBn,
    recommendedPreviousGrade: recommendedPrev,
    recommendedPreviousLabelBn: recommendedStep
      ? `${recommendedStep.fromShortBn} → ${recommendedStep.toShortBn}`
      : null,
  };
}

export interface ExistingTargetStudentLike {
  id?: string;
  grade?: string;
  gradeBn?: string;
  section?: string;
  branch?: string;
  group?: string;
  session?: string;
  roll?: string;
}

export interface DuplicateRollConflict {
  studentId: string;
  roll: string;
  scopeLabel: string;
}

function matchesTargetScope(
  st: ExistingTargetStudentLike,
  isTargetUpper: boolean,
  scope: { section?: string; group?: string },
): boolean {
  if (isTargetUpper) {
    return normalizeGroupForMatch(st.group) === normalizeGroupForMatch(scope.group);
  }
  const stSec = String(st.section || st.branch || 'A').trim().toUpperCase();
  const wantSec = String(scope.section || 'A').trim().toUpperCase();
  return stSec === wantSec;
}

function collectExistingTargetRollsInScope(
  allStudents: ExistingTargetStudentLike[],
  targetGradeKey: string,
  targetSession: string,
  scope: { section?: string; group?: string },
  excludeIds?: Set<string>,
): Set<number> {
  const used = new Set<number>();
  if (targetGradeKey === 'Alumni') return used;
  const normTarget = normalizeGradeToken(targetGradeKey);
  const tgtYear = normalizePromotionSessionYear(targetSession);
  if (!normTarget || !tgtYear) return used;
  const isTargetUpper = normTarget === '9th' || normTarget === '10th';

  for (const st of allStudents) {
    if (st.id && excludeIds?.has(st.id)) continue;
    if (normalizeGradeToken(st.grade || st.gradeBn) !== normTarget) continue;
    if (normalizePromotionSessionYear(st.session) !== tgtYear) continue;
    if (!matchesTargetScope(st, isTargetUpper, scope)) continue;

    const num = parseRollNumber(String(st.roll || ''));
    if (num > 0 && num !== Number.MAX_SAFE_INTEGER) {
      used.add(num);
    }
  }

  return used;
}

/**
 * Finds the highest numeric roll already assigned in `targetGradeKey` + `targetSession`
 * for a given Section (Class 6th–8th) or Group (Class 9th–10th).
 * Old source-session students (e.g. 2026) are strictly ignored.
 */
export function findMaxRollInTargetScope(
  allStudents: ExistingTargetStudentLike[],
  targetGradeKey: string,
  targetSession: string,
  scope: { section?: string; group?: string },
  excludeIds?: Set<string>,
): number {
  const used = collectExistingTargetRollsInScope(
    allStudents,
    targetGradeKey,
    targetSession,
    scope,
    excludeIds,
  );
  let maxRoll = 0;
  for (const r of used) {
    if (r > maxRoll) maxRoll = r;
  }
  return maxRoll;
}

export interface NextSequentialRollResult {
  maxRoll: number;
  nextRollNumber: number;
  nextRollFormatted: string;
  existingCount: number;
  scopeLabelBn: string;
}

/**
 * Shared single-source-of-truth `N + 1` sequential roll engine used by BOTH
 * Student Promotion (late/special/repeater) AND Admission (`/dashboard/admission`).
 * First-come-first-served: if 41 students exist in `session` for that class + section/group,
 * returns `nextRollFormatted: '42'`; once 42 is saved, the very next call returns `'43'`.
 */
export function computeNextSequentialRoll(
  allStudents: ExistingTargetStudentLike[],
  params: {
    grade: string;
    session: string;
    section?: string;
    group?: string;
  },
  excludeIds?: Set<string>,
): NextSequentialRollResult {
  const normGrade = normalizeGradeToken(params.grade) || '6th';
  const tgtYear = normalizePromotionSessionYear(params.session);
  const isUpper = normGrade === '9th' || normGrade === '10th';
  const normGroup = normalizeGroupForMatch(params.group);
  const normSec = String(params.section || 'A').trim().toUpperCase();
  const scope = isUpper ? { group: normGroup } : { section: normSec };

  let existingCount = 0;
  if (normGrade !== 'Alumni' && tgtYear) {
    for (const st of allStudents) {
      if (st.id && excludeIds?.has(st.id)) continue;
      if (normalizeGradeToken(st.grade || st.gradeBn) !== normGrade) continue;
      if (normalizePromotionSessionYear(st.session) !== tgtYear) continue;
      if (!matchesTargetScope(st, isUpper, scope)) continue;
      existingCount++;
    }
  }

  const maxRoll = findMaxRollInTargetScope(
    allStudents,
    normGrade,
    params.session,
    scope,
    excludeIds,
  );
  const nextRollNumber = maxRoll + 1;

  return {
    maxRoll,
    nextRollNumber,
    nextRollFormatted: formatPaddedRoll(nextRollNumber),
    existingCount,
    scopeLabelBn: isUpper ? normGroup : `শাখা ${normSec}`,
  };
}

export type NinthGroupSplitRollStrategy = 'group_sequential' | 'keep_current';

export interface NinthGroupSplitAssignmentInput {
  targetGroup: string;
  optionalSubject?: string;
  section?: string;
}

export interface NinthGroupSplitPlanEntry {
  studentId: string;
  name?: string;
  oldRoll: string;
  newRoll: string;
  oldGroup: string;
  newGroup: string;
  newSection: string;
  optionalSubject?: string;
  hasConflict: boolean;
}

/**
 * Computes the department assignment & roll sequencing plan when 9th-grade students
 * initially promoted into `'সাধারণ'` group are split into `'বিজ্ঞান'`, `'মানবিক'`, or `'ব্যবসায় শিক্ষা'`.
 */
export function computeNinthGradeGroupSplitPlan(
  studentsInGeneral: Array<
    ExistingTargetStudentLike & { name?: string; optionalSubject?: string }
  >,
  assignments: Record<string, NinthGroupSplitAssignmentInput | undefined>,
  allStudents: ExistingTargetStudentLike[],
  session: string,
  rollStrategy: NinthGroupSplitRollStrategy = 'group_sequential',
): NinthGroupSplitPlanEntry[] {
  const candidates = studentsInGeneral.filter((st) => {
    if (!st.id) return false;
    const assign = assignments[st.id];
    if (!assign || !assign.targetGroup) return false;
    return normalizeGroupForMatch(assign.targetGroup) !== 'সাধারণ';
  });

  if (candidates.length === 0) return [];

  // Sort ascending by current 9th (সাধারণ) merit roll so 01, 02... within each department preserves merit order
  const sorted = [...candidates].sort(
    (a, b) => parseRollNumber(String(a.roll || '')) - parseRollNumber(String(b.roll || '')),
  );
  const movingIds = new Set(sorted.map((s) => String(s.id)));

  const buckets = new Map<string, typeof sorted>();
  for (const st of sorted) {
    const assign = assignments[st.id!]!;
    const grp = normalizeGroupForMatch(assign.targetGroup);
    const list = buckets.get(grp);
    if (list) list.push(st);
    else buckets.set(grp, [st]);
  }

  const planById = new Map<string, NinthGroupSplitPlanEntry>();

  for (const [grp, groupStudents] of buckets) {
    const existingUsed = collectExistingTargetRollsInScope(
      allStudents,
      '9th',
      session,
      { group: grp },
      movingIds,
    );
    let maxExisting = 0;
    for (const r of existingUsed) {
      if (r > maxExisting) maxExisting = r;
    }

    const batchUsed = new Set<number>();

    groupStudents.forEach((st, idx) => {
      const id = st.id!;
      const assign = assignments[id]!;
      const oldRollRaw = String(st.roll || '').trim();
      const parsedOld = parseRollNumber(oldRollRaw);
      const formattedOld =
        parsedOld !== Number.MAX_SAFE_INTEGER ? formatPaddedRoll(parsedOld) : oldRollRaw || '01';
      const newSection = String(assign.section || st.section || st.branch || 'A')
        .trim()
        .toUpperCase();

      if (rollStrategy === 'keep_current') {
        const hasConflict =
          parsedOld !== Number.MAX_SAFE_INTEGER &&
          (existingUsed.has(parsedOld) || batchUsed.has(parsedOld));
        if (parsedOld !== Number.MAX_SAFE_INTEGER && !hasConflict) {
          batchUsed.add(parsedOld);
        }
        planById.set(id, {
          studentId: id,
          name: st.name,
          oldRoll: formattedOld,
          newRoll: formattedOld,
          oldGroup: st.group || 'সাধারণ',
          newGroup: grp,
          newSection,
          optionalSubject: assign.optionalSubject ?? st.optionalSubject,
          hasConflict,
        });
      } else {
        const seqNum = maxExisting + idx + 1;
        batchUsed.add(seqNum);
        planById.set(id, {
          studentId: id,
          name: st.name,
          oldRoll: formattedOld,
          newRoll: formatPaddedRoll(seqNum),
          oldGroup: st.group || 'সাধারণ',
          newGroup: grp,
          newSection,
          optionalSubject: assign.optionalSubject ?? st.optionalSubject,
          hasConflict: false,
        });
      }
    });
  }

  return sorted.map((st) => planById.get(st.id!)!).filter(Boolean);
}

/**
 * Validates that proposed new rolls do not collide with any student already in
 * `targetGradeKey` + `targetSession` (same section/group) or with another student in the same batch.
 */
export function detectDuplicateRollsInScope(
  existingTargetStudents: ExistingTargetStudentLike[],
  targetGradeKey: string,
  targetSession: string,
  proposedEntries: Array<{
    studentId: string;
    newRoll: string;
    section?: string;
    group?: string;
  }>,
): { hasDuplicates: boolean; conflicts: DuplicateRollConflict[] } {
  if (targetGradeKey === 'Alumni' || proposedEntries.length === 0) {
    return { hasDuplicates: false, conflicts: [] };
  }

  const normTarget = normalizeGradeToken(targetGradeKey);
  const isTargetUpper = normTarget === '9th' || normTarget === '10th';
  const movingIds = new Set(proposedEntries.map((e) => e.studentId));
  const batchSeenByScope = new Map<string, Set<number>>();
  const conflicts: DuplicateRollConflict[] = [];

  for (const entry of proposedEntries) {
    const scopeKey = isTargetUpper
      ? normalizeGroupForMatch(entry.group)
      : String(entry.section || 'A').trim().toUpperCase();
    const scopeLabel = isTargetUpper ? scopeKey : `শাখা ${scopeKey}`;
    const existingSet = collectExistingTargetRollsInScope(
      existingTargetStudents,
      targetGradeKey,
      targetSession,
      isTargetUpper ? { group: scopeKey } : { section: scopeKey },
      movingIds,
    );

    const num = parseRollNumber(entry.newRoll);
    if (num === Number.MAX_SAFE_INTEGER) continue;

    if (!batchSeenByScope.has(scopeKey)) {
      batchSeenByScope.set(scopeKey, new Set<number>());
    }
    const batchSet = batchSeenByScope.get(scopeKey)!;

    if (existingSet.has(num) || batchSet.has(num)) {
      conflicts.push({
        studentId: entry.studentId,
        roll: formatPaddedRoll(num),
        scopeLabel,
      });
    } else {
      batchSet.add(num);
    }
  }

  return {
    hasDuplicates: conflicts.length > 0,
    conflicts,
  };
}

function sortPromotionCandidatesForRoll(items: StudentPromotionItem[]): StudentPromotionItem[] {
  const tierPriority = (st: StudentPromotionItem): number => {
    if (st.meritTier === 'passed' || st.status === 'Pass') return 0;
    if (st.meritTier === 'failed_tier') return 1;
    if (st.meritTier === 'special_approved' || st.isSpeciallyApproved) return 2;
    if (st.meritTier === 'pending' || st.status === 'Pending') return 3;
    return 4;
  };

  return [...items].sort((a, b) => {
    const hasPosA = typeof a.meritPosition === 'number' && a.meritPosition > 0;
    const hasPosB = typeof b.meritPosition === 'number' && b.meritPosition > 0;
    if (hasPosA && hasPosB) {
      if (a.meritPosition! !== b.meritPosition!) {
        return a.meritPosition! - b.meritPosition!;
      }
    } else if (hasPosA !== hasPosB) {
      return hasPosA ? -1 : 1;
    }

    const tDiff = tierPriority(a) - tierPriority(b);
    if (tDiff !== 0) return tDiff;

    const fA = a.failedCount ?? 0;
    const fB = b.failedCount ?? 0;
    if (fA !== fB) return fA - fB;

    const gpaA = Number.isNaN(parseFloat(a.gpa)) ? -1 : parseFloat(a.gpa);
    const gpaB = Number.isNaN(parseFloat(b.gpa)) ? -1 : parseFloat(b.gpa);
    if (gpaB !== gpaA) return gpaB - gpaA;

    const no4A = typeof a.gpaWithout4th === 'number' ? a.gpaWithout4th : -1;
    const no4B = typeof b.gpaWithout4th === 'number' ? b.gpaWithout4th : -1;
    if (no4B !== no4A) return no4B - no4A;

    const mA = a.totalObtained ?? 0;
    const mB = b.totalObtained ?? 0;
    if (mB !== mA) return mB - mA;

    return parseRollNumber(a.roll) - parseRollNumber(b.roll);
  });
}

/**
 * Computes non-colliding `N+1, N+2...` rolls for late / special-consideration / application-based
 * promotions after the main promotion has already populated `targetGradeKey` in `targetSession`.
 */
export function computeLatePromotionRollMap(
  allStudents: ExistingTargetStudentLike[],
  candidates: StudentPromotionItem[],
  targetGradeKey: string,
  targetSession: string,
  options?: {
    targetGroup?: string;
    sectionOverrides?: Record<string, string>;
    groupOverrides?: Record<string, string>;
  },
): Record<string, string> {
  if (targetGradeKey === 'Alumni') return {};
  const eligible = candidates.filter((s) => s.selected && !s.alreadyPromoted);
  if (eligible.length === 0) return {};

  const normTarget = normalizeGradeToken(targetGradeKey);
  const isTargetUpper = normTarget === '9th' || normTarget === '10th';
  const movingIds = new Set(eligible.map((s) => s.id));
  const buckets = new Map<string, StudentPromotionItem[]>();

  for (const st of eligible) {
    const scopeKey = isTargetUpper
      ? normalizeGroupForMatch(
          options?.groupOverrides?.[st.id] || options?.targetGroup || st.group,
        )
      : String(options?.sectionOverrides?.[st.id] || st.section || 'A')
          .trim()
          .toUpperCase();
    const list = buckets.get(scopeKey);
    if (list) list.push(st);
    else buckets.set(scopeKey, [st]);
  }

  const result: Record<string, string> = {};
  for (const [scopeKey, bucketStudents] of buckets) {
    const baseMax = findMaxRollInTargetScope(
      allStudents,
      targetGradeKey,
      targetSession,
      isTargetUpper ? { group: scopeKey } : { section: scopeKey },
      movingIds,
    );
    const ranked = sortPromotionCandidatesForRoll(bucketStudents);
    ranked.forEach((st, idx) => {
      result[st.id] = formatPaddedRoll(baseMax + idx + 1);
    });
  }

  return result;
}

/**
 * Generates merit-synced new rolls ISOLATED per cohort scope:
 * - Class 6th–8th: separate 01, 02, ... sequence per Section (A, B, ...)
 * - Class 9th–10th: separate 01, 02, ... sequence per Group (বিজ্ঞান, মানবিক, ব্যবসায় শিক্ষা)
 * - When `existingTargetStudents` + `targetSession` are provided and the target scope already has
 *   promoted students (e.g. rolls 01..65 in 2027), automatically continues from `maxRoll + 1` (66, 67...)
 *   so late promotions NEVER create duplicate rolls!
 */
export function computeMeritSyncedRollMap(
  students: StudentPromotionItem[],
  rollMode: PromotionRollMode,
  targetGradeKey: string,
  options?: {
    sourceGrade?: PromotionGradeKey;
    targetGroup?: string;
    existingTargetStudents?: ExistingTargetStudentLike[];
    targetSession?: string;
  },
): Record<string, string> {
  if (targetGradeKey === 'Alumni') return {};
  const eligibleSelected = students.filter((s) => s.selected && !s.alreadyPromoted);
  if (eligibleSelected.length === 0) return {};

  const normTarget = normalizeGradeToken(targetGradeKey);
  const isTargetUpper = normTarget === '9th' || normTarget === '10th';
  const movingIds = new Set(eligibleSelected.map((s) => s.id));
  const hasExistingTargetContext =
    Array.isArray(options?.existingTargetStudents) && Boolean(options?.targetSession);

  const result: Record<string, string> = {};
  if (rollMode === 'keep') {
    const nextFallbackByScope = new Map<string, number>();
    const assignedByScope = new Map<string, Set<number>>();

    for (const st of eligibleSelected) {
      const scopeKey = isTargetUpper
        ? normalizeGroupForMatch(options?.targetGroup || st.group)
        : String(st.section || 'A').trim().toUpperCase();
      const clean = normalizeRollDigits(st.roll);
      const n = parseRollNumber(clean);

      if (!hasExistingTargetContext) {
        result[st.id] = n !== Number.MAX_SAFE_INTEGER ? formatPaddedRoll(n) : clean || '01';
        continue;
      }

      if (!assignedByScope.has(scopeKey)) {
        const existingUsed = collectExistingTargetRollsInScope(
          options!.existingTargetStudents!,
          targetGradeKey,
          options!.targetSession!,
          isTargetUpper ? { group: scopeKey } : { section: scopeKey },
          movingIds,
        );
        assignedByScope.set(scopeKey, existingUsed);
        let maxR = 0;
        for (const r of existingUsed) if (r > maxR) maxR = r;
        nextFallbackByScope.set(scopeKey, maxR);
      }

      const usedInScope = assignedByScope.get(scopeKey)!;
      if (n !== Number.MAX_SAFE_INTEGER && n > 0 && !usedInScope.has(n)) {
        usedInScope.add(n);
        if (n > (nextFallbackByScope.get(scopeKey) || 0)) {
          nextFallbackByScope.set(scopeKey, n);
        }
        result[st.id] = formatPaddedRoll(n);
      } else {
        let nextFree = (nextFallbackByScope.get(scopeKey) || 0) + 1;
        while (usedInScope.has(nextFree)) nextFree++;
        usedInScope.add(nextFree);
        nextFallbackByScope.set(scopeKey, nextFree);
        result[st.id] = formatPaddedRoll(nextFree);
      }
    }
    return result;
  }

  const buckets = new Map<string, StudentPromotionItem[]>();

  for (const st of eligibleSelected) {
    const scopeKey = isTargetUpper
      ? normalizeGroupForMatch(options?.targetGroup || st.group)
      : String(st.section || 'A').trim().toUpperCase();
    const list = buckets.get(scopeKey);
    if (list) list.push(st);
    else buckets.set(scopeKey, [st]);
  }

  for (const [scopeKey, bucketStudents] of buckets) {
    const baseMax = hasExistingTargetContext
      ? findMaxRollInTargetScope(
          options!.existingTargetStudents!,
          targetGradeKey,
          options!.targetSession!,
          isTargetUpper ? { group: scopeKey } : { section: scopeKey },
          movingIds,
        )
      : 0;

    const ranked = sortPromotionCandidatesForRoll(bucketStudents);
    ranked.forEach((st, idx) => {
      result[st.id] = formatPaddedRoll(baseMax + idx + 1);
    });
  }

  return result;
}

export interface DesyncedPromotionLog {
  logId: string;
  fromGrade: string;
  fromGradeKey?: string;
  toGrade: string;
  toGradeKey?: string;
  targetSession: string;
  sourceSession?: string;
  stuckStudentIds: string[];
  totalPromotedIds: number;
}

/**
 * Finds active (non-rolled-back) promotion logs whose `promotedIds` exist in `allStudents`
 * yet have NOT actually moved into the log's target `session` (e.g. '২০২৭') or target grade.
 * Prevents students from getting permanently locked as `alreadyPromoted` while showing 0 in 2027!
 */
export function detectDesyncedPromotionLogs(
  logs: Array<{
    id: string;
    fromGrade?: string;
    fromGradeKey?: string;
    toGrade?: string;
    toGradeKey?: string;
    session?: string;
    sourceSession?: string;
    promotedIds?: string[];
    rolledBackAt?: string;
  }>,
  allStudents: Array<{ id?: string; grade?: string; gradeBn?: string; session?: string }>,
): DesyncedPromotionLog[] {
  const byId = new Map<string, { grade?: string; gradeBn?: string; session?: string }>();
  for (const st of allStudents) {
    if (st.id) byId.set(String(st.id), st);
  }

  const results: DesyncedPromotionLog[] = [];
  for (const log of logs) {
    if (!log || log.rolledBackAt) continue;
    const ids = Array.isArray(log.promotedIds) ? log.promotedIds.filter(Boolean) : [];
    if (ids.length === 0) continue;

    const targetYear = normalizePromotionSessionYear(log.session);
    const targetGradeNorm = normalizeGradeToken(log.toGradeKey || log.toGrade);
    if (!targetYear && !targetGradeNorm) continue;

    const stuckStudentIds: string[] = [];
    for (const id of ids) {
      const st = byId.get(String(id));
      if (!st) continue;
      const stYear = normalizePromotionSessionYear(st.session);
      const stGradeNorm = normalizeGradeToken(st.grade || st.gradeBn);

      const sessionMismatch = Boolean(targetYear && stYear !== targetYear);
      const gradeMismatch = Boolean(
        targetGradeNorm && targetGradeNorm !== 'Alumni' && stGradeNorm !== targetGradeNorm,
      );

      if (sessionMismatch || gradeMismatch) {
        stuckStudentIds.push(String(id));
      }
    }

    if (stuckStudentIds.length > 0) {
      results.push({
        logId: log.id,
        fromGrade: log.fromGrade || log.fromGradeKey || '',
        fromGradeKey: log.fromGradeKey,
        toGrade: log.toGrade || log.toGradeKey || '',
        toGradeKey: log.toGradeKey,
        targetSession: log.session || '',
        sourceSession: log.sourceSession,
        stuckStudentIds,
        totalPromotedIds: ids.length,
      });
    }
  }

  return results;
}

export function buildSafeStagedBatch(params: {
  examTitle: string;
  fromGrade: PromotionGradeKey;
  toGrade: string;
  sourceSession: string;
  targetSession: string;
  rollMode: PromotionRollMode;
  targetGroup?: string;
  selectedStudents: StudentPromotionItem[];
  rollPreviewMap: Record<string, string>;
}): StagedPromotionBatch {
  return {
    id: `STAGED-${params.fromGrade}-${normalizePromotionSessionYear(params.targetSession) || 'next'}-${Date.now()}`,
    examTitle: params.examTitle,
    fromGrade: params.fromGrade,
    toGrade: params.toGrade,
    sourceSession: params.sourceSession,
    targetSession: params.targetSession,
    rollMode: params.rollMode,
    targetGroup: params.targetGroup,
    createdAt: new Date().toLocaleString('bn-BD'),
    entries: params.selectedStudents.map((st) => ({
      studentId: st.id,
      name: st.name,
      prevRoll: String(st.roll || '').padStart(2, '0'),
      newRoll: params.rollPreviewMap[st.id] || String(st.roll || '').padStart(2, '0'),
      prevSection: st.section || 'A',
      newSection: st.section || 'A',
      prevGroup: st.group || 'সাধারণ',
      newGroup: params.targetGroup || st.group || 'সাধারণ',
      meritPosition: st.meritPosition ?? null,
      meritTier: st.meritTier,
    })),
  };
}

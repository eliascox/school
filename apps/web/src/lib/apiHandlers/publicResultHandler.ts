import { after, NextRequest, NextResponse } from 'next/server';
import { buildCorsHeaders } from '@/lib/webApiSecurity';
import {
  enforcePublicRateLimit,
  expandBilingualExamTokens,
  getPublicClientIp,
  isMarkStorageKeyCompatibleWithStudent,
} from '@/lib/publicApiGuard';
import {
  getFirestoreDocumentAdmin,
  incrementFirestoreCountersAdmin,
  isServiceAccountConfigured,
  listFirestoreCollectionAdmin,
} from '@/lib/firebaseServerAdmin';
import {
  findStudentForPublicResultAdmin,
  getTableLatestUpdatedAtAdmin,
  isSupabaseAdminConfigured,
  listCohortStudentsAdmin,
  listExamMarksByGradeAdmin,
  readPublicSnapshotJsonAdmin,
  writePublicSnapshotJsonAdmin,
} from '@/lib/supabaseServerAdmin';
import { runWithInMemoryMarkStorage } from '@/lib/markStorageUtils';
import { runWithInMemoryCurriculum } from '@/lib/curriculumUtils';
import { computeUnifiedMeritRanking } from '@/lib/meritRankingUtils';
import {
  normalizeResultViewStats,
  safeExamViewKey,
} from '@/lib/resultPortalUtils';
import {
  buildExamScopeKey,
  isExamEffectivelyPublished,
  resolveScopedPublishMaxFailCount,
} from '@/services/examService';
import { resultService } from '@/services/resultService';
import { getStudentReligion } from '@/lib/religionUtils';
import {
  buildCohortResultSnapshot,
  buildCohortSnapshotStoragePath,
  computeExamPublishVersionToken,
  createResultViewCounterBatcher,
  lookupStudentFromCohortSnapshot,
  sanitizePublicResultStudent,
  SNAPSHOT_SCHEMA_VERSION,
  type BuildCohortSnapshotEntryInput,
  type PublishedCohortResultSnapshot,
} from '@/lib/resultSnapshotUtils';

const BN_TO_EN_DIGITS: Record<string, string> = {
  '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4',
  '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9',
};

function normalizeDigits(val: unknown): string {
  return String(val ?? '')
    .trim()
    .replace(/[০-৯]/g, (d) => BN_TO_EN_DIGITS[d] || d)
    .replace(/^0+(\d)/, '$1');
}

function normalizeGradeKey(raw: unknown): string {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return '';
  if (s.includes('6') || s.includes('৬') || s.includes('ষষ্ঠ') || s.includes('six')) return '6th';
  if (s.includes('7') || s.includes('৭') || s.includes('সপ্তম') || s.includes('seven')) return '7th';
  if (s.includes('8') || s.includes('৮') || s.includes('অষ্টম') || s.includes('eight')) return '8th';
  if (s.includes('9') || s.includes('৯') || s.includes('নবম') || s.includes('nine')) return '9th';
  if (s.includes('10') || s.includes('১০') || s.includes('দশম') || s.includes('ten') || s.includes('ssc')) return '10th';
  return s;
}

function normalizeGroupKey(raw: unknown): string {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s || s === 'all' || s === 'general' || s === 'সাধারণ') return 'general';
  if (s.includes('sci') || s.includes('বিজ্ঞান')) return 'science';
  if (s.includes('hum') || s.includes('arts') || s.includes('মানবিক')) return 'humanities';
  if (s.includes('bus') || s.includes('com') || s.includes('ব্যবস')) return 'business';
  return s;
}

function isFirestoreQuotaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { status?: unknown; code?: unknown; name?: unknown };
  return e.status === 429 || e.code === 'FIRESTORE_QUOTA_EXCEEDED' || e.name === 'FirestoreQuotaError';
}

const EXAM_SETUP_CACHE_TTL_MS = 60_000;
const COHORT_DATA_CACHE_TTL_MS = 10 * 60_000;
const MERIT_CACHE_TTL_MS = 10 * 60_000;
const SNAPSHOT_MEMORY_TTL_MS = 10 * 60_000;
const MARKS_WATERMARK_CACHE_TTL_MS = 60_000;

interface CachedCohortMerit {
  cachedAtMs: number;
  ranked: ReturnType<typeof computeUnifiedMeritRanking>;
  totalCohort: number;
  hasAnyMissingInCohort: boolean;
}

interface CachedCohortSnapshot {
  cachedAtMs: number;
  snapshot: PublishedCohortResultSnapshot;
}

const cohortMeritCache = new Map<string, CachedCohortMerit>();
const cohortSnapshotCache = new Map<string, CachedCohortSnapshot>();
let cachedMarksWatermark: { cachedAtMs: number; value: string } | null = null;

const resultViewBatcher = createResultViewCounterBatcher();

function getCachedCohortMerit(key: string): CachedCohortMerit | null {
  const entry = cohortMeritCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.cachedAtMs > MERIT_CACHE_TTL_MS) {
    cohortMeritCache.delete(key);
    return null;
  }
  return entry;
}

function setCachedCohortMerit(key: string, entry: CachedCohortMerit): void {
  if (cohortMeritCache.size >= 40) {
    const oldest = cohortMeritCache.keys().next().value;
    if (oldest) cohortMeritCache.delete(oldest);
  }
  cohortMeritCache.set(key, entry);
}

function getCachedCohortSnapshot(path: string): PublishedCohortResultSnapshot | null {
  const entry = cohortSnapshotCache.get(path);
  if (!entry) return null;
  if (Date.now() - entry.cachedAtMs > SNAPSHOT_MEMORY_TTL_MS) {
    cohortSnapshotCache.delete(path);
    return null;
  }
  return entry.snapshot;
}

function setCachedCohortSnapshot(path: string, snapshot: PublishedCohortResultSnapshot): void {
  if (cohortSnapshotCache.size >= 40) {
    const oldest = cohortSnapshotCache.keys().next().value;
    if (oldest) cohortSnapshotCache.delete(oldest);
  }
  cohortSnapshotCache.set(path, { cachedAtMs: Date.now(), snapshot });
}

async function getCachedMarksUpdatedAtAdmin(): Promise<string> {
  if (!isSupabaseAdminConfigured()) return '';
  if (cachedMarksWatermark && Date.now() - cachedMarksWatermark.cachedAtMs < MARKS_WATERMARK_CACHE_TTL_MS) {
    return cachedMarksWatermark.value;
  }
  const value = await Promise.resolve(getTableLatestUpdatedAtAdmin('exam_marks')).catch(() => '');
  cachedMarksWatermark = { cachedAtMs: Date.now(), value: String(value || '') };
  return cachedMarksWatermark.value;
}

export function invalidatePublicResultMeritCache(): void {
  cohortMeritCache.clear();
  cohortSnapshotCache.clear();
  cachedMarksWatermark = null;
}

export async function flushPublicResultViewsAdmin(): Promise<{ ok: boolean; flushed: number }> {
  const deltas = resultViewBatcher.takePending();
  const flushed = Math.max(0, Math.trunc(Number(deltas.totalViews || 0)));
  if (flushed <= 0) return { ok: true, flushed: 0 };
  try {
    const res = await incrementFirestoreCountersAdmin(
      'academic_data',
      'result_views',
      deltas,
      ['lastViewedAt', 'updatedAt'],
    );
    if (!res?.ok) {
      resultViewBatcher.requeue(deltas);
      return { ok: false, flushed: 0 };
    }
    return { ok: true, flushed };
  } catch {
    resultViewBatcher.requeue(deltas);
    return { ok: false, flushed: 0 };
  }
}

export function resetPublicResultViewBatcherForTests(): void {
  resultViewBatcher.reset();
}

function scheduleBackgroundWork(work: () => Promise<unknown>): void {
  const safeWork = () => Promise.resolve().then(work).catch(() => undefined);
  try {
    after(safeWork);
  } catch {
    void safeWork();
  }
}

function recordBatchedPublicResultView(params: {
  examKey: string;
  isUniqueVisitor?: boolean;
  isWithheld?: boolean;
}): void {
  resultViewBatcher.record({
    examKey: params.examKey,
    isUniqueVisitor: params.isUniqueVisitor,
    isWithheld: params.isWithheld,
  });
  if (resultViewBatcher.shouldFlush()) {
    scheduleBackgroundWork(flushPublicResultViewsAdmin);
  }
}

type ResultCachePolicy =
  | 'published_versioned'
  | 'published'
  | 'not_found_or_unpub'
  | 'missing_script'
  | 'no_store';

function buildResultResponseHeaders(
  cors: Record<string, string>,
  method: 'GET' | 'POST',
  policy: ResultCachePolicy,
): Record<string, string> {
  if (method !== 'GET' || policy === 'no_store') {
    return { ...cors, 'Cache-Control': 'no-store' };
  }
  switch (policy) {
    case 'published_versioned':
      return { ...cors, 'Cache-Control': 'public, s-maxage=600, stale-while-revalidate=3600' };
    case 'published':
      return { ...cors, 'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=3600' };
    case 'not_found_or_unpub':
      return { ...cors, 'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300' };
    case 'missing_script':
      return { ...cors, 'Cache-Control': 'public, s-maxage=30, stale-while-revalidate=60' };
  }
}

function filterStudentMarkEntries(params: {
  cohortMarksMap: Record<string, string>;
  studentId: string;
  targetRoll: string;
  allRosterIds: Set<string>;
}): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [storageKey, rawVal] of Object.entries(params.cohortMarksMap)) {
    try {
      const parsed = JSON.parse(rawVal);
      if (Array.isArray(parsed)) {
        const singleRows = parsed.filter((row: Record<string, unknown>) => {
          const rowId = String(row?.id || row?.studentId || '').trim();
          if (params.studentId && rowId === params.studentId) return true;
          if (rowId && params.allRosterIds.has(rowId) && rowId !== params.studentId) return false;
          return normalizeDigits(row?.roll) === params.targetRoll;
        });
        if (singleRows.length > 0) {
          out[storageKey] = JSON.stringify(singleRows);
        }
      }
    } catch {
      // Skip malformed mark sheet entry
    }
  }
  return out;
}

function computeSectionOrGroupCohort(params: {
  matchedExam: Record<string, unknown>;
  resolvedExamKey: string;
  targetGrade: string;
  isClass9or10: boolean;
  studentGroupKey: string;
  studentSectionNorm: string;
  cohortStudents: Array<Record<string, unknown>>;
  cohortMarksMap: Record<string, string>;
  rawCurriculumList: unknown[] | null;
  useIndexedSql: boolean;
}): {
  ranked: ReturnType<typeof computeUnifiedMeritRanking>;
  totalCohort: number;
  hasAnyMissingInCohort: boolean;
} {
  const {
    matchedExam,
    resolvedExamKey,
    targetGrade,
    isClass9or10,
    studentGroupKey,
    studentSectionNorm,
    cohortStudents,
    cohortMarksMap,
    rawCurriculumList,
    useIndexedSql,
  } = params;

  const scopeSelector = {
    grade: targetGrade,
    branchOrSection: isClass9or10 ? studentGroupKey : studentSectionNorm,
    group: isClass9or10
      ? studentGroupKey === 'science'
        ? 'বিজ্ঞান'
        : studentGroupKey === 'humanities'
          ? 'মানবিক'
          : studentGroupKey === 'business'
            ? 'ব্যবসায় শিক্ষা'
            : 'সাধারণ'
      : 'সাধারণ',
  };
  const publishMaxFailCount = resolveScopedPublishMaxFailCount(matchedExam, scopeSelector);
  const scopeKey = buildExamScopeKey(
    scopeSelector.grade,
    scopeSelector.branchOrSection,
    scopeSelector.group,
  );
  const specialMap =
    matchedExam?.specialConsideredMap && typeof matchedExam.specialConsideredMap === 'object'
      ? (matchedExam.specialConsideredMap as Record<string, unknown>)
      : {};
  const specialConsideredIds = Array.isArray(specialMap[scopeKey])
    ? (specialMap[scopeKey] as unknown[]).map((id) => String(id || '').trim()).filter(Boolean)
    : [];

  const meritCacheKey = useIndexedSql
    ? `${String(matchedExam?.id || resolvedExamKey)}::${targetGrade}::${studentSectionNorm}::${studentGroupKey}::${publishMaxFailCount ?? 'all'}::${specialConsideredIds.join(',')}`
    : '';
  const cachedMerit = meritCacheKey ? getCachedCohortMerit(meritCacheKey) : null;
  if (cachedMerit) {
    return {
      ranked: cachedMerit.ranked,
      totalCohort: cachedMerit.totalCohort,
      hasAnyMissingInCohort: cachedMerit.hasAnyMissingInCohort,
    };
  }

  const groupBn = scopeSelector.group;
  const canonicalBranch =
    studentGroupKey === 'science'
      ? 'Science'
      : studentGroupKey === 'humanities'
        ? 'Humanities'
        : studentGroupKey === 'business'
          ? 'Commerce'
          : studentSectionNorm || 'A';

  const computed = runWithInMemoryCurriculum(rawCurriculumList, () =>
    runWithInMemoryMarkStorage(cohortMarksMap, () => {
      let cohortHasMissing = false;
      const evaluatedInputs = cohortStudents.map((st) => {
        const stId = String(st.id || '');
        const res = resultService.calculateStudentResult({
          examId: resolvedExamKey,
          student: {
            id: stId,
            roll: String(st.roll || ''),
            name: String(st.name || ''),
            group: isClass9or10 ? groupBn : 'সাধারণ',
            optionalSubject: String(st.optionalSubject || ''),
            religion: getStudentReligion(st as { religion?: string; name?: string }),
          },
          grade: targetGrade,
          branch: canonicalBranch,
          group: isClass9or10 ? groupBn : 'সাধারণ',
        });
        if (res?.hasMissingMarks) {
          cohortHasMissing = true;
        }
        return {
          id: stId,
          roll: String(st.roll || ''),
          hasFailed: res ? !res.isPassed : true,
          failedCount: res?.failedCount ?? 0,
          finalGPA: res?.gpa ?? 0,
          gpaWithout4th: res?.gpaWithout4th ?? 0,
          totalObtained: res?.totalObtainedMarks ?? 0,
          totalFull: res?.totalFullMarks ?? 0,
          obtainedPercentage: res?.obtainedPercentage ?? 0,
        };
      });

      const ranked = computeUnifiedMeritRanking(evaluatedInputs, {
        publishMaxFailCount,
        specialConsideredIds,
      });
      return {
        ranked,
        totalCohort: evaluatedInputs.length,
        hasAnyMissingInCohort: cohortHasMissing,
      };
    }),
  );

  if (meritCacheKey) {
    setCachedCohortMerit(meritCacheKey, {
      cachedAtMs: Date.now(),
      ranked: computed.ranked,
      totalCohort: computed.totalCohort,
      hasAnyMissingInCohort: computed.hasAnyMissingInCohort,
    });
  }

  return computed;
}

function buildSnapshotForGradeScope(params: {
  matchedExam: Record<string, unknown>;
  resolvedExamKey: string;
  examMatchTokens: string[];
  targetGrade: string;
  isClass9or10: boolean;
  targetGroupKey: string;
  allGradeStudents: Array<Record<string, unknown>>;
  allGradeMarkDocs: Array<Record<string, unknown>>;
  rawCurriculumList: unknown[] | null;
  snapshotVersion: string;
  useIndexedSql: boolean;
}): PublishedCohortResultSnapshot {
  const {
    matchedExam,
    resolvedExamKey,
    examMatchTokens,
    targetGrade,
    isClass9or10,
    targetGroupKey,
    allGradeStudents,
    allGradeMarkDocs,
    rawCurriculumList,
    snapshotVersion,
    useIndexedSql,
  } = params;

  const allRosterIds = new Set(
    allGradeStudents.map((s) => String(s.id || '').trim()).filter(Boolean),
  );

  const relevantStudents = allGradeStudents.filter((st) => {
    if (normalizeGradeKey(st.grade || st.gradeBn) !== targetGrade) return false;
    if (isClass9or10 && targetGroupKey !== 'general') {
      return normalizeGroupKey(st.group) === targetGroupKey;
    }
    return true;
  });

  // Partition by section for Class 6-8 (or single group bucket for Class 9-10)
  const buckets = new Map<string, Array<Record<string, unknown>>>();
  for (const st of relevantStudents) {
    const secNorm = isClass9or10
      ? targetGroupKey.toUpperCase()
      : String(st.section || st.branch || 'A').trim().toUpperCase() || 'A';
    const arr = buckets.get(secNorm) || [];
    arr.push(st);
    buckets.set(secNorm, arr);
  }

  const entries: BuildCohortSnapshotEntryInput[] = [];
  const missingSections: string[] = [];
  let globalCohortMissing = false;

  for (const [secKey, rawSectionStudents] of buckets.entries()) {
    const seenRoll = new Set<string>();
    const dedupedStudents: Array<Record<string, unknown>> = [];
    for (const st of rawSectionStudents) {
      const rKey = normalizeDigits(st.roll) || String(st.id || '');
      if (seenRoll.has(rKey)) continue;
      seenRoll.add(rKey);
      dedupedStudents.push(st);
    }
    if (dedupedStudents.length === 0) continue;

    const studentSectionStr = isClass9or10 ? '' : secKey;
    const scopeGroupKey = isClass9or10 ? targetGroupKey : 'general';

    const cohortMarksMap: Record<string, string> = {};
    for (const docItem of allGradeMarkDocs) {
      const storageKey = String(docItem.storageKey || '');
      const rawVal = typeof docItem.value === 'string' ? docItem.value : '';
      if (!storageKey.startsWith('sms_marks_') || !rawVal) continue;
      const keyLower = storageKey.toLowerCase();
      const scopeCompatible = isMarkStorageKeyCompatibleWithStudent({
        storageKey,
        targetGrade,
        studentSection: studentSectionStr,
        targetGroup: scopeGroupKey,
      });
      const examMatches = examMatchTokens.some((tok) => keyLower.includes(tok));
      if (!scopeCompatible || !examMatches) continue;
      cohortMarksMap[storageKey] = rawVal;
    }

    const computed = computeSectionOrGroupCohort({
      matchedExam,
      resolvedExamKey,
      targetGrade,
      isClass9or10,
      studentGroupKey: scopeGroupKey,
      studentSectionNorm: isClass9or10 ? 'A' : secKey,
      cohortStudents: dedupedStudents,
      cohortMarksMap,
      rawCurriculumList,
      useIndexedSql,
    });

    if (computed.hasAnyMissingInCohort) {
      if (isClass9or10) {
        globalCohortMissing = true;
      } else {
        missingSections.push(secKey);
      }
    }

    for (const st of dedupedStudents) {
      const stId = String(st.id || '');
      const stRoll = normalizeDigits(st.roll);
      const meritPosition = computed.ranked.meritById.get(stId) ?? null;
      const meritTier = computed.ranked.tierById.get(stId) ?? 'withheld';
      const isWithheld = meritTier === 'withheld';
      const markEntries =
        isWithheld || computed.hasAnyMissingInCohort
          ? {}
          : filterStudentMarkEntries({
              cohortMarksMap,
              studentId: stId,
              targetRoll: stRoll,
              allRosterIds,
            });
      entries.push({
        student: st,
        sectionNorm: isClass9or10 ? String(st.section || st.branch || 'A').trim().toUpperCase() || 'A' : secKey,
        withheld: isWithheld,
        meritPosition,
        meritTier,
        totalClassStudents: computed.totalCohort,
        isSpeciallyApproved: meritTier === 'special_approved',
        sectionHasMissing: computed.hasAnyMissingInCohort,
        markEntries,
      });
    }
  }

  return buildCohortResultSnapshot({
    snapshotVersion,
    examId: String(matchedExam?.id || resolvedExamKey),
    examTitle: resolvedExamKey,
    gradeKey: targetGrade,
    scopeKey: `${targetGrade}__${isClass9or10 ? targetGroupKey : 'all'}`,
    groupKey: isClass9or10 ? targetGroupKey : 'general',
    sectionNorm: isClass9or10 ? targetGroupKey.toUpperCase() : 'ALL',
    showOnlineMarksheet: Boolean(matchedExam?.showOnlineMarksheet),
    curriculumSubjects: rawCurriculumList,
    entries,
    hasAnyMissingInCohort: globalCohortMissing,
    missingSections,
  });
}

/**
 * Publish-time pre-warmer: generates and uploads compact JSON snapshots to Supabase Storage
 * for all published exams so Result Day traffic hits static JSON + Edge CDN with near-zero DB load.
 */
export async function prewarmPublishedExamSnapshotsAdmin(
  examsInput?: Array<Record<string, unknown>>,
): Promise<{ generated: number; skipped: number }> {
  if (!isSupabaseAdminConfigured()) return { generated: 0, skipped: 0 };

  let exams = Array.isArray(examsInput) ? examsInput : [];
  if (exams.length === 0) {
    const examDoc = await getFirestoreDocumentAdmin('academic_data', 'exam_setup', {
      cacheTtlMs: EXAM_SETUP_CACHE_TTL_MS,
      staleOnError: true,
    }).catch(() => null);
    exams = Array.isArray(examDoc?.exams)
      ? (examDoc!.exams as Array<Record<string, unknown>>)
      : [];
  }

  const publishedExams = exams
    .filter((e) =>
      isExamEffectivelyPublished(
        e as { isPublished?: boolean; resultPublished?: boolean; publishScheduledAt?: string | null },
      ),
    )
    .slice(0, 3);

  if (publishedExams.length === 0) return { generated: 0, skipped: 0 };

  const [latestMarksUpdatedAt, curriculumDoc] = await Promise.all([
    getCachedMarksUpdatedAtAdmin(),
    getFirestoreDocumentAdmin('academic_data', 'curriculum_subjects', {
      cacheTtlMs: COHORT_DATA_CACHE_TTL_MS,
      staleOnError: true,
    }).catch(() => null),
  ]);

  const rawCurriculumList = Array.isArray(curriculumDoc?.subjects)
    ? curriculumDoc!.subjects
    : Array.isArray(curriculumDoc?.items)
      ? curriculumDoc!.items
      : Array.isArray(curriculumDoc?.curriculum)
        ? curriculumDoc!.curriculum
        : null;

  const scopes: Array<{ gradeKey: string; isClass9or10: boolean; groupKey: string }> = [
    { gradeKey: '6th', isClass9or10: false, groupKey: 'general' },
    { gradeKey: '7th', isClass9or10: false, groupKey: 'general' },
    { gradeKey: '8th', isClass9or10: false, groupKey: 'general' },
    { gradeKey: '9th', isClass9or10: true, groupKey: 'science' },
    { gradeKey: '9th', isClass9or10: true, groupKey: 'humanities' },
    { gradeKey: '9th', isClass9or10: true, groupKey: 'business' },
    { gradeKey: '10th', isClass9or10: true, groupKey: 'science' },
    { gradeKey: '10th', isClass9or10: true, groupKey: 'humanities' },
    { gradeKey: '10th', isClass9or10: true, groupKey: 'business' },
  ];

  let generated = 0;
  let skipped = 0;

  for (const exam of publishedExams) {
    const resolvedExamKey = String(exam.title || exam.name || exam.id || '').trim();
    if (!resolvedExamKey) continue;
    const snapshotVersion = computeExamPublishVersionToken(exam, latestMarksUpdatedAt);
    const examMatchTokens = expandBilingualExamTokens([
      resolvedExamKey,
      String(exam.id || ''),
      String(exam.title || ''),
      String(exam.name || ''),
    ]);

    for (const sc of scopes) {
      const snapshotPath = buildCohortSnapshotStoragePath({
        examIdOrTitle: String(exam.id || resolvedExamKey),
        gradeKey: sc.gradeKey,
        groupKey: sc.groupKey,
        isClass9or10: sc.isClass9or10,
        snapshotVersion,
      });

      const existingRam = getCachedCohortSnapshot(snapshotPath);
      if (existingRam && existingRam.snapshotVersion === snapshotVersion) {
        skipped++;
        continue;
      }

      const [students, marks] = await Promise.all([
        listCohortStudentsAdmin({
          gradeKey: sc.gradeKey,
          sectionNorm: '',
          groupKey: sc.groupKey,
          isClass9or10: sc.isClass9or10,
        }),
        listExamMarksByGradeAdmin(sc.gradeKey),
      ]);

      if (!students || students.length === 0) {
        skipped++;
        continue;
      }

      const snapshot = buildSnapshotForGradeScope({
        matchedExam: exam,
        resolvedExamKey,
        examMatchTokens,
        targetGrade: sc.gradeKey,
        isClass9or10: sc.isClass9or10,
        targetGroupKey: sc.groupKey,
        allGradeStudents: students,
        allGradeMarkDocs: marks || [],
        rawCurriculumList,
        snapshotVersion,
        useIndexedSql: true,
      });

      setCachedCohortSnapshot(snapshotPath, snapshot);
      const ok = await writePublicSnapshotJsonAdmin(snapshotPath, snapshot);
      if (ok) generated++;
    }
  }

  return { generated, skipped };
}

async function resolvePublicResultLookup(
  params: {
    exam: string;
    grade: string;
    group: string;
    roll: string;
    version?: string;
    isUniqueVisitor?: boolean;
    method: 'GET' | 'POST';
  },
  req: NextRequest,
  cors: Record<string, string>,
): Promise<NextResponse> {
  const clientIp = getPublicClientIp(req);
  // Generous limit on GET because Vercel Edge CDN absorbs repeat hits before origin runs
  const rateLimitMax = params.method === 'GET' ? 120 : 60;
  const rate = enforcePublicRateLimit(`pub:result:${clientIp}`, rateLimitMax, 5 * 60 * 1000);
  if (!rate.allowed) {
    return NextResponse.json(
      {
        success: false,
        error: 'অতিরিক্ত ফলাফল অনুসন্ধান করা হয়েছে। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।',
      },
      {
        status: 429,
        headers: { ...cors, 'Retry-After': String(rate.retryAfterSec), 'Cache-Control': 'no-store' },
      },
    );
  }

  if (!isServiceAccountConfigured()) {
    return NextResponse.json(
      { success: false, error: 'Public result service unavailable on this host.' },
      { status: 503, headers: buildResultResponseHeaders(cors, params.method, 'no_store') },
    );
  }

  const examTitle = String(params.exam || '').trim();
  const targetGrade = normalizeGradeKey(params.grade);
  const targetGroup = normalizeGroupKey(params.group);
  const targetRoll = normalizeDigits(params.roll);

  if (!examTitle || !targetGrade || !targetRoll) {
    return NextResponse.json(
      { success: false, error: 'Exam, grade, and roll are required.' },
      { status: 400, headers: buildResultResponseHeaders(cors, params.method, 'no_store') },
    );
  }

  const isClass9or10 = targetGrade === '9th' || targetGrade === '10th';
  const useIndexedSql = isSupabaseAdminConfigured();

  try {
    // 1. Load exam_setup (+ lightweight marks watermark when SQL is active)
    const [examDoc, latestMarksUpdatedAt] = await Promise.all([
      getFirestoreDocumentAdmin('academic_data', 'exam_setup', {
        cacheTtlMs: EXAM_SETUP_CACHE_TTL_MS,
        staleOnError: true,
        throwOnQuota: true,
      }),
      useIndexedSql ? getCachedMarksUpdatedAtAdmin() : Promise.resolve(''),
    ]);

    const exams = Array.isArray(examDoc?.exams)
      ? (examDoc!.exams as Array<Record<string, unknown>>)
      : [];
    const queryExamTokenSet = new Set(expandBilingualExamTokens([examTitle]));
    const matchedExam = exams.find((e) => {
      const idMatch = String(e.id || '').trim().toLowerCase() === examTitle.toLowerCase();
      const titleLower = String(e.title || e.name || '').trim().toLowerCase();
      return idMatch || (titleLower.length > 0 && queryExamTokenSet.has(titleLower));
    });
    const isPublished = isExamEffectivelyPublished(
      matchedExam as {
        isPublished?: boolean;
        resultPublished?: boolean;
        publishScheduledAt?: string | null;
      },
    );

    if (!isPublished || !matchedExam) {
      return NextResponse.json(
        {
          success: false,
          published: false,
          error: 'নির্বাচিত পরীক্ষার ফলাফল এখনো প্রকাশিত হয়নি।',
        },
        {
          status: 403,
          headers: buildResultResponseHeaders(cors, params.method, 'not_found_or_unpub'),
        },
      );
    }

    const resolvedExamKey = String(matchedExam.title || examTitle).trim();
    const snapshotVersion = computeExamPublishVersionToken(matchedExam, latestMarksUpdatedAt);
    const cachePolicy: ResultCachePolicy =
      params.version && params.version === snapshotVersion ? 'published_versioned' : 'published';
    const examViewKey = safeExamViewKey(String(matchedExam.id || examTitle || 'default_exam'));

    // 2. Solution 5 Fast Path: Check RAM & Supabase Storage Pre-Computed Snapshot BEFORE touching Postgres!
    const snapshotPath = useIndexedSql
      ? buildCohortSnapshotStoragePath({
          examIdOrTitle: String(matchedExam.id || resolvedExamKey),
          gradeKey: targetGrade,
          groupKey: isClass9or10 ? targetGroup : 'general',
          isClass9or10,
          snapshotVersion,
        })
      : '';

    if (useIndexedSql && snapshotPath) {
      let snapshot = getCachedCohortSnapshot(snapshotPath);
      if (!snapshot) {
        const fromStorage = await readPublicSnapshotJsonAdmin<PublishedCohortResultSnapshot>(
          snapshotPath,
        );
        if (
          fromStorage &&
          fromStorage.schemaVersion === SNAPSHOT_SCHEMA_VERSION &&
          fromStorage.snapshotVersion === snapshotVersion
        ) {
          snapshot = fromStorage;
          setCachedCohortSnapshot(snapshotPath, fromStorage);
        }
      }

      if (snapshot) {
        if (snapshot.hasAnyMissingInCohort) {
          return NextResponse.json(
            { success: true, published: false, exams },
            {
              status: 200,
              headers: buildResultResponseHeaders(cors, params.method, 'missing_script'),
            },
          );
        }

        const hit = lookupStudentFromCohortSnapshot(snapshot, targetRoll);
        if (!hit) {
          return NextResponse.json(
            {
              success: false,
              published: true,
              found: false,
              error: 'প্রদত্ত রোল ও শ্রেণিতে কোনো শিক্ষার্থী পাওয়া যায়নি।',
            },
            {
              status: 404,
              headers: buildResultResponseHeaders(cors, params.method, 'not_found_or_unpub'),
            },
          );
        }

        if (
          hit.sectionHasMissing ||
          (Array.isArray(snapshot.missingSections) &&
            snapshot.missingSections.includes(hit.sectionNorm))
        ) {
          return NextResponse.json(
            { success: true, published: false, exams },
            {
              status: 200,
              headers: buildResultResponseHeaders(cors, params.method, 'missing_script'),
            },
          );
        }

        recordBatchedPublicResultView({
          examKey: examViewKey,
          isUniqueVisitor: params.isUniqueVisitor === true,
          isWithheld: hit.withheld,
        });

        if (hit.withheld) {
          return NextResponse.json(
            {
              success: true,
              published: true,
              found: true,
              withheld: true,
              showOnlineMarksheet: snapshot.showOnlineMarksheet,
              student: hit.student,
              exams,
              servedFromSnapshot: true,
              snapshotVersion,
            },
            { status: 200, headers: buildResultResponseHeaders(cors, params.method, cachePolicy) },
          );
        }

        return NextResponse.json(
          {
            success: true,
            published: true,
            found: true,
            withheld: false,
            meritPosition: hit.meritPosition,
            totalClassStudents: hit.totalClassStudents || snapshot.totalClassStudents,
            isSpeciallyApproved: hit.isSpeciallyApproved,
            showOnlineMarksheet: snapshot.showOnlineMarksheet,
            student: hit.student,
            markEntries: hit.markEntries,
            exams,
            ...(snapshot.curriculumSubjects ? { curriculumSubjects: snapshot.curriculumSubjects } : {}),
            servedFromSnapshot: true,
            snapshotVersion,
          },
          { status: 200, headers: buildResultResponseHeaders(cors, params.method, cachePolicy) },
        );
      }
    }

    // 3. Snapshot Miss / Non-SQL Mode: Parallelize slim cohort reads in 1 round-trip
    const [preloadedGradeStudents, preloadedMarkDocs, preloadedCurriculumDoc] = useIndexedSql
      ? await Promise.all([
          listCohortStudentsAdmin({
            gradeKey: targetGrade,
            sectionNorm: '',
            groupKey: isClass9or10 ? targetGroup : 'general',
            isClass9or10,
          }),
          listExamMarksByGradeAdmin(targetGrade),
          Promise.resolve(
            getFirestoreDocumentAdmin('academic_data', 'curriculum_subjects', {
              cacheTtlMs: COHORT_DATA_CACHE_TTL_MS,
              staleOnError: true,
            }),
          ).catch(() => null),
        ])
      : [null, null, null];

    let allStudents: Array<Record<string, unknown> & { id: string }> = preloadedGradeStudents || [];
    let matchedStudent: (Record<string, unknown> & { id: string }) | undefined;

    if (useIndexedSql && allStudents.length > 0) {
      matchedStudent = allStudents.find((st) => {
        if (normalizeDigits(st.roll) !== targetRoll) return false;
        if (isClass9or10 && targetGroup !== 'general') {
          return normalizeGroupKey(st.group) === targetGroup;
        }
        return true;
      });
    } else if (useIndexedSql) {
      const sqlMatch = await findStudentForPublicResultAdmin({
        gradeKey: targetGrade,
        rollNorm: targetRoll,
        groupKey: isClass9or10 ? targetGroup : 'general',
      });
      if (sqlMatch) matchedStudent = sqlMatch;
    } else {
      allStudents = await listFirestoreCollectionAdmin('students', {
        cacheTtlMs: COHORT_DATA_CACHE_TTL_MS,
        staleOnError: true,
        throwOnQuota: true,
      });
      matchedStudent = allStudents.find((st) => {
        if (normalizeGradeKey(st.grade || st.gradeBn) !== targetGrade) return false;
        if (normalizeDigits(st.roll) !== targetRoll) return false;
        if (isClass9or10 && targetGroup !== 'general') {
          return normalizeGroupKey(st.group) === targetGroup;
        }
        return true;
      });
    }

    if (!matchedStudent) {
      return NextResponse.json(
        {
          success: false,
          published: true,
          found: false,
          error: 'প্রদত্ত রোল ও শ্রেণিতে কোনো শিক্ষার্থী পাওয়া যায়নি।',
        },
        {
          status: 404,
          headers: buildResultResponseHeaders(cors, params.method, 'not_found_or_unpub'),
        },
      );
    }

    const studentId = String(matchedStudent.id || '');
    const studentSection = String(matchedStudent.section || matchedStudent.branch || '');
    const studentGroupKey = isClass9or10
      ? normalizeGroupKey(matchedStudent.group || targetGroup)
      : 'general';
    const studentSectionNorm = (studentSection || 'A').trim().toUpperCase();

    const [allMarkDocs, curriculumDoc] = useIndexedSql
      ? [preloadedMarkDocs || [], preloadedCurriculumDoc]
      : await Promise.all([
          listFirestoreCollectionAdmin('exam_marks', {
            cacheTtlMs: COHORT_DATA_CACHE_TTL_MS,
            staleOnError: true,
            throwOnQuota: true,
          }),
          Promise.resolve(
            getFirestoreDocumentAdmin('academic_data', 'curriculum_subjects', {
              cacheTtlMs: COHORT_DATA_CACHE_TTL_MS,
              staleOnError: true,
            }),
          ).catch(() => null),
        ]);

    if (
      matchedStudent &&
      !allStudents.some((s) => String(s.id || '') === studentId)
    ) {
      allStudents = [...allStudents, matchedStudent];
    }

    const rawCurriculumList = Array.isArray(curriculumDoc?.subjects)
      ? curriculumDoc!.subjects
      : Array.isArray(curriculumDoc?.items)
        ? curriculumDoc!.items
        : Array.isArray(curriculumDoc?.curriculum)
          ? curriculumDoc!.curriculum
          : null;

    const allRosterIds = new Set(
      allStudents.map((s) => String(s.id || '').trim()).filter(Boolean),
    );
    const examMatchTokens = expandBilingualExamTokens([
      examTitle,
      String(matchedExam.id || ''),
      String(matchedExam.title || ''),
      String(matchedExam.name || ''),
    ]);

    const cohortMarksMap: Record<string, string> = {};
    for (const docItem of allMarkDocs) {
      const storageKey = String(docItem.storageKey || '');
      const rawVal = typeof docItem.value === 'string' ? docItem.value : '';
      if (!storageKey.startsWith('sms_marks_') || !rawVal) continue;
      const keyLower = storageKey.toLowerCase();
      const scopeCompatible = isMarkStorageKeyCompatibleWithStudent({
        storageKey,
        targetGrade,
        studentSection,
        targetGroup: studentGroupKey,
      });
      const examMatches = examMatchTokens.some((tok) => keyLower.includes(tok));
      if (!scopeCompatible || !examMatches) continue;
      cohortMarksMap[storageKey] = rawVal;
    }

    const markEntries = filterStudentMarkEntries({
      cohortMarksMap,
      studentId,
      targetRoll,
      allRosterIds,
    });

    const cohortSeenRoll = new Set<string>();
    const cohortStudents: Record<string, unknown>[] = [];
    for (const st of allStudents) {
      if (normalizeGradeKey(st.grade || st.gradeBn) !== targetGrade) continue;
      if (isClass9or10) {
        if (normalizeGroupKey(st.group) !== studentGroupKey) continue;
      } else {
        const stSec = String(st.section || st.branch || 'A').trim().toUpperCase();
        if (stSec !== studentSectionNorm) continue;
      }
      const rKey = normalizeDigits(st.roll) || String(st.id || '');
      if (cohortSeenRoll.has(rKey)) continue;
      cohortSeenRoll.add(rKey);
      cohortStudents.push(st);
    }

    const computed = computeSectionOrGroupCohort({
      matchedExam,
      resolvedExamKey,
      targetGrade,
      isClass9or10,
      studentGroupKey,
      studentSectionNorm,
      cohortStudents,
      cohortMarksMap,
      rawCurriculumList,
      useIndexedSql,
    });

    const meritPosition = computed.ranked.meritById.get(studentId) ?? null;
    const meritTier = computed.ranked.tierById.get(studentId) ?? 'withheld';
    const totalCohort = computed.totalCohort;
    const hasAnyMissingInCohort = computed.hasAnyMissingInCohort;

    // Lazy Write-Through Snapshot (Solution 5): build & upload full cohort snapshot asynchronously
    // so every subsequent student in this grade/group gets instant snapshot hits!
    if (useIndexedSql && snapshotPath && allStudents.length > 0 && !hasAnyMissingInCohort) {
      scheduleBackgroundWork(async () => {
        const builtSnapshot = buildSnapshotForGradeScope({
          matchedExam,
          resolvedExamKey,
          examMatchTokens,
          targetGrade,
          isClass9or10,
          targetGroupKey: studentGroupKey,
          allGradeStudents: allStudents,
          allGradeMarkDocs: allMarkDocs,
          rawCurriculumList,
          snapshotVersion,
          useIndexedSql: true,
        });
        setCachedCohortSnapshot(snapshotPath, builtSnapshot);
        await writePublicSnapshotJsonAdmin(snapshotPath, builtSnapshot);
      });
    }

    // Server defense-in-depth: never expose public results while 'M' (Missing Script) exists in the cohort!
    if (hasAnyMissingInCohort) {
      return NextResponse.json(
        {
          success: true,
          published: false,
          exams,
        },
        {
          status: 200,
          headers: buildResultResponseHeaders(cors, params.method, 'missing_script'),
        },
      );
    }

    const showOnlineMarksheet = Boolean(matchedExam.showOnlineMarksheet);
    recordBatchedPublicResultView({
      examKey: examViewKey,
      isUniqueVisitor: params.isUniqueVisitor === true,
      isWithheld: meritTier === 'withheld',
    });

    if (meritTier === 'withheld') {
      return NextResponse.json(
        {
          success: true,
          published: true,
          found: true,
          withheld: true,
          showOnlineMarksheet,
          student: sanitizePublicResultStudent(matchedStudent),
          exams,
          snapshotVersion,
        },
        { status: 200, headers: buildResultResponseHeaders(cors, params.method, cachePolicy) },
      );
    }

    return NextResponse.json(
      {
        success: true,
        published: true,
        found: true,
        withheld: false,
        meritPosition,
        totalClassStudents: totalCohort,
        isSpeciallyApproved: meritTier === 'special_approved',
        showOnlineMarksheet,
        student: sanitizePublicResultStudent(matchedStudent),
        markEntries,
        exams,
        ...(rawCurriculumList ? { curriculumSubjects: rawCurriculumList } : {}),
        snapshotVersion,
      },
      { status: 200, headers: buildResultResponseHeaders(cors, params.method, cachePolicy) },
    );
  } catch (err) {
    if (isFirestoreQuotaError(err)) {
      return NextResponse.json(
        {
          success: false,
          quotaExceeded: true,
          error:
            'সার্ভারের দৈনিক Firebase ডাটাবেস কোটা (Firestore Quota) শেষ হয়ে গেছে। অনুগ্রহ করে অ্যাডমিন প্যানেল থেকে Firebase প্ল্যান আপগ্রেড করুন অথবা কোটা রিসেট হওয়ার পর পুনরায় চেষ্টা করুন।',
        },
        { status: 503, headers: { ...cors, 'Cache-Control': 'no-store' } },
      );
    }
    return NextResponse.json(
      { success: false, error: 'Failed to look up result' },
      { status: 500, headers: { ...cors, 'Cache-Control': 'no-store' } },
    );
  }
}

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: buildCorsHeaders(req.headers.get('origin')) });
}

export async function GET(req: NextRequest) {
  const cors = buildCorsHeaders(req.headers.get('origin'));
  const searchParams =
    req.nextUrl?.searchParams || new URL(req.url, 'https://baraitalihs.vercel.app').searchParams;

  const qExam = String(searchParams.get('exam') || '').trim();
  const qGrade = String(searchParams.get('grade') || '').trim();
  const qGroup = String(searchParams.get('group') || '').trim();
  const qRoll = String(searchParams.get('roll') || '').trim();
  const qVersion = String(searchParams.get('v') || '').trim();

  // CDN-cached student result lookup when exam, grade & roll query params are provided
  if (qExam && qGrade && qRoll) {
    return resolvePublicResultLookup(
      {
        exam: qExam,
        grade: qGrade,
        group: qGroup,
        roll: qRoll,
        version: qVersion,
        isUniqueVisitor: false,
        method: 'GET',
      },
      req,
      cors,
    );
  }

  if (!isServiceAccountConfigured()) {
    return NextResponse.json(
      { success: false, serviceAccountConfigured: false, exams: [] },
      { status: 503, headers: cors },
    );
  }

  try {
    const useSql = isSupabaseAdminConfigured();
    const [examDoc, viewsDoc, marksUpdatedAt] = await Promise.all([
      getFirestoreDocumentAdmin('academic_data', 'exam_setup', {
        cacheTtlMs: EXAM_SETUP_CACHE_TTL_MS,
        staleOnError: true,
        throwOnQuota: true,
      }),
      Promise.resolve(
        getFirestoreDocumentAdmin('academic_data', 'result_views', {
          cacheTtlMs: EXAM_SETUP_CACHE_TTL_MS,
          staleOnError: true,
        }),
      ).catch(() => null),
      useSql ? getCachedMarksUpdatedAtAdmin() : Promise.resolve(''),
    ]);
    const rawExams = Array.isArray(examDoc?.exams)
      ? (examDoc!.exams as Array<Record<string, unknown>>)
      : [];
    const resultViews = normalizeResultViewStats(viewsDoc);
    const examVersions: Record<string, string> = {};
    for (const ex of rawExams) {
      const token = computeExamPublishVersionToken(ex, marksUpdatedAt);
      const idKey = String(ex.id || '').trim();
      const titleKey = String(ex.title || ex.name || '').trim();
      if (idKey) examVersions[idKey] = token;
      if (titleKey) examVersions[titleKey] = token;
    }

    return NextResponse.json(
      {
        success: true,
        exams: rawExams,
        resultViews,
        marksUpdatedAt,
        examVersions,
      },
      {
        status: 200,
        headers: { ...cors, 'Cache-Control': 'public, s-maxage=120, stale-while-revalidate=600' },
      },
    );
  } catch (err) {
    if (isFirestoreQuotaError(err)) {
      return NextResponse.json(
        {
          success: false,
          quotaExceeded: true,
          exams: [],
          error: 'সার্ভারের দৈনিক Firebase ডাটাবেস কোটা (Firestore Quota) শেষ হয়ে গেছে।',
        },
        { status: 503, headers: { ...cors, 'Cache-Control': 'no-store' } },
      );
    }
    return NextResponse.json(
      { success: false, error: 'Failed to load published exams' },
      { status: 500, headers: cors },
    );
  }
}

export async function POST(req: NextRequest) {
  const cors = buildCorsHeaders(req.headers.get('origin'));
  try {
    const body = (await req.json()) as {
      exam?: string;
      grade?: string;
      group?: string;
      roll?: string;
      isUniqueVisitor?: boolean;
    };
    return resolvePublicResultLookup(
      {
        exam: String(body.exam || ''),
        grade: String(body.grade || ''),
        group: String(body.group || ''),
        roll: String(body.roll || ''),
        isUniqueVisitor: body.isUniqueVisitor === true,
        method: 'POST',
      },
      req,
      cors,
    );
  } catch {
    return NextResponse.json(
      { success: false, error: 'Invalid request body.' },
      { status: 400, headers: { ...cors, 'Cache-Control': 'no-store' } },
    );
  }
}

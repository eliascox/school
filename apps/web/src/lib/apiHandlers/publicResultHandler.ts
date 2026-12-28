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
  isSupabaseAdminConfigured,
  listCohortStudentsAdmin,
  listExamMarksByGradeAdmin,
} from '@/lib/supabaseServerAdmin';
import { runWithInMemoryMarkStorage } from '@/lib/markStorageUtils';
import { runWithInMemoryCurriculum } from '@/lib/curriculumUtils';
import { computeUnifiedMeritRanking } from '@/lib/meritRankingUtils';
import {
  normalizePublishMaxFailCount,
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

function sanitizePublicStudent(st: Record<string, unknown>): Record<string, unknown> {
  return {
    id: st.id,
    name: st.name,
    nameEn: st.nameEn || '',
    roll: st.roll,
    grade: st.grade,
    gradeBn: st.gradeBn || '',
    section: st.section || st.branch || 'A',
    branch: st.branch || st.section || 'A',
    group: st.group || 'সাধারণ',
    optionalSubject: st.optionalSubject || '',
    fatherName: st.fatherName || st.guardian || '',
    fatherNameEn: st.fatherNameEn || '',
    motherName: st.motherName || '',
    motherNameEn: st.motherNameEn || '',
    session: st.session || '',
    registrationNo: st.registrationNo || '',
    sscRoll: st.sscRoll || '',
    photo: '',
    gender: st.gender || '',
    religion: st.religion || '',
  };
}

function isFirestoreQuotaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { status?: unknown; code?: unknown; name?: unknown };
  return e.status === 429 || e.code === 'FIRESTORE_QUOTA_EXCEEDED' || e.name === 'FirestoreQuotaError';
}

const EXAM_SETUP_CACHE_TTL_MS = 30_000;
const COHORT_DATA_CACHE_TTL_MS = 5 * 60_000;
const MERIT_CACHE_TTL_MS = 30_000;

interface CachedCohortMerit {
  cachedAtMs: number;
  ranked: ReturnType<typeof computeUnifiedMeritRanking>;
  totalCohort: number;
  hasAnyMissingInCohort: boolean;
}

const cohortMeritCache = new Map<string, CachedCohortMerit>();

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

export function invalidatePublicResultMeritCache(): void {
  cohortMeritCache.clear();
}

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: buildCorsHeaders(req.headers.get('origin')) });
}

export async function GET(req: NextRequest) {
  const cors = buildCorsHeaders(req.headers.get('origin'));
  if (!isServiceAccountConfigured()) {
    return NextResponse.json(
      { success: false, serviceAccountConfigured: false, exams: [] },
      { status: 503, headers: cors }
    );
  }

  try {
    const [examDoc, viewsDoc] = await Promise.all([
      getFirestoreDocumentAdmin('academic_data', 'exam_setup', {
        cacheTtlMs: EXAM_SETUP_CACHE_TTL_MS,
        staleOnError: true,
        throwOnQuota: true,
      }),
      Promise.resolve(
        getFirestoreDocumentAdmin('academic_data', 'result_views', {
          cacheTtlMs: EXAM_SETUP_CACHE_TTL_MS,
          staleOnError: true,
        })
      ).catch(() => null),
    ]);
    const rawExams = Array.isArray(examDoc?.exams) ? (examDoc!.exams as Array<Record<string, unknown>>) : [];
    const resultViews = normalizeResultViewStats(viewsDoc);
    return NextResponse.json(
      {
        success: true,
        exams: rawExams,
        resultViews,
      },
      { status: 200, headers: { ...cors, 'Cache-Control': 'public, s-maxage=120, stale-while-revalidate=600' } }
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
        { status: 503, headers: { ...cors, 'Cache-Control': 'no-store' } }
      );
    }
    return NextResponse.json(
      { success: false, error: 'Failed to load published exams' },
      { status: 500, headers: cors }
    );
  }
}

export async function POST(req: NextRequest) {
  const cors = buildCorsHeaders(req.headers.get('origin'));
  const clientIp = getPublicClientIp(req);
  const rate = enforcePublicRateLimit(`pub:result:${clientIp}`, 60, 5 * 60 * 1000);
  if (!rate.allowed) {
    return NextResponse.json(
      {
        success: false,
        error: 'অতিরিক্ত ফলাফল অনুসন্ধান করা হয়েছে। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।',
      },
      {
        status: 429,
        headers: { ...cors, 'Retry-After': String(rate.retryAfterSec) },
      }
    );
  }

  if (!isServiceAccountConfigured()) {
    return NextResponse.json(
      { success: false, error: 'Public result service unavailable on this host.' },
      { status: 503, headers: cors }
    );
  }

  try {
    const body = (await req.json()) as {
      exam?: string;
      grade?: string;
      group?: string;
      roll?: string;
      isUniqueVisitor?: boolean;
    };
    const examTitle = String(body.exam || '').trim();
    const targetGrade = normalizeGradeKey(body.grade);
    const targetGroup = normalizeGroupKey(body.group);
    const targetRoll = normalizeDigits(body.roll);

    if (!examTitle || !targetGrade || !targetRoll) {
      return NextResponse.json(
        { success: false, error: 'Exam, grade, and roll are required.' },
        { status: 400, headers: cors }
      );
    }

    const isClass9or10 = targetGrade === '9th' || targetGrade === '10th';
    const useIndexedSql = isSupabaseAdminConfigured();

    // Parallelize DB reads in 1 round-trip when Supabase SQL is active (cuts ~2s off cold/warm searches)
    const [examDoc, preloadedGradeStudents, preloadedMarkDocs, preloadedCurriculumDoc] = useIndexedSql
      ? await Promise.all([
          getFirestoreDocumentAdmin('academic_data', 'exam_setup', {
            cacheTtlMs: EXAM_SETUP_CACHE_TTL_MS,
            staleOnError: true,
            throwOnQuota: true,
          }),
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
            })
          ).catch(() => null),
        ])
      : [
          await getFirestoreDocumentAdmin('academic_data', 'exam_setup', {
            cacheTtlMs: EXAM_SETUP_CACHE_TTL_MS,
            staleOnError: true,
            throwOnQuota: true,
          }),
          null,
          null,
          null,
        ];

    const exams = Array.isArray(examDoc?.exams) ? (examDoc!.exams as Array<Record<string, unknown>>) : [];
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

    if (!isPublished) {
      return NextResponse.json(
        {
          success: false,
          published: false,
          error: 'নির্বাচিত পরীক্ষার ফলাফল এখনো প্রকাশিত হয়নি।',
        },
        { status: 403, headers: cors }
      );
    }

    // 2. Match ONLY the single requested student from the grade cohort (or fallback when unindexed)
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
        { status: 404, headers: cors }
      );
    }

    const studentId = String(matchedStudent.id || '');
    const studentSection = String(matchedStudent.section || matchedStudent.branch || '');
    const studentGroupKey = isClass9or10
      ? normalizeGroupKey(matchedStudent.group || targetGroup)
      : 'general';
    const studentSectionNorm = (studentSection || 'A').trim().toUpperCase();

    // 3. Reuse already-loaded grade marks & curriculum in SQL mode (falls back cleanly in mocked tests)
    const [allMarkDocs, curriculumDoc, sqlCohortStudents] = useIndexedSql
      ? [preloadedMarkDocs || [], preloadedCurriculumDoc, preloadedGradeStudents]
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
            })
          ).catch(() => null),
          Promise.resolve(null),
        ]);
    if (sqlCohortStudents && sqlCohortStudents.length > 0) {
      allStudents = sqlCohortStudents;
    } else if (
      matchedStudent &&
      !allStudents.some((s) => String(s.id || '') === studentId)
    ) {
      allStudents = [matchedStudent];
    }
    const rawCurriculumList = Array.isArray(curriculumDoc?.subjects)
      ? curriculumDoc!.subjects
      : Array.isArray(curriculumDoc?.items)
        ? curriculumDoc!.items
        : Array.isArray(curriculumDoc?.curriculum)
          ? curriculumDoc!.curriculum
          : null;

    const allRosterIds = new Set(
      allStudents.map((s) => String(s.id || '').trim()).filter(Boolean)
    );
    const examMatchTokens = expandBilingualExamTokens([
      examTitle,
      String(matchedExam?.id || ''),
      String(matchedExam?.title || ''),
      String(matchedExam?.name || ''),
    ]);

    const markEntries: Record<string, string> = {};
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

      try {
        const parsed = JSON.parse(rawVal);
        if (Array.isArray(parsed)) {
          const singleRows = parsed.filter((row: Record<string, unknown>) => {
            const rowId = String(row?.id || row?.studentId || '').trim();
            if (studentId && rowId === studentId) return true;
            // Never allow another known roster student's ID to match via shared Roll number
            if (rowId && allRosterIds.has(rowId) && rowId !== studentId) return false;
            return normalizeDigits(row?.roll) === targetRoll;
          });
          if (singleRows.length > 0) {
            markEntries[storageKey] = JSON.stringify(singleRows);
          }
        }
      } catch {
        // Skip malformed entry
      }
    }

    // 4. Server-verified cohort ranking & per-class publication threshold enforcement
    const scopeSelector = {
      grade: targetGrade,
      branchOrSection: isClass9or10 ? studentGroupKey : studentSectionNorm,
      group: isClass9or10 ? String(matchedStudent.group || targetGroup) : 'সাধারণ',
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

    const groupBn =
      studentGroupKey === 'science'
        ? 'বিজ্ঞান'
        : studentGroupKey === 'humanities'
          ? 'মানবিক'
          : studentGroupKey === 'business'
            ? 'ব্যবসায় শিক্ষা'
            : 'সাধারণ';
    const canonicalBranch =
      studentGroupKey === 'science'
        ? 'Science'
        : studentGroupKey === 'humanities'
          ? 'Humanities'
          : studentGroupKey === 'business'
            ? 'Commerce'
            : studentSectionNorm || 'A';

    const resolvedExamKey = String(matchedExam?.title || examTitle).trim();
    const meritCacheKey = useIndexedSql
      ? `${String(matchedExam?.id || resolvedExamKey)}::${targetGrade}::${studentSectionNorm}::${studentGroupKey}::${publishMaxFailCount ?? 'all'}::${specialConsideredIds.join(',')}`
      : '';
    const cachedMerit = meritCacheKey ? getCachedCohortMerit(meritCacheKey) : null;

    let meritPosition: number | null = null;
    let meritTier: string = 'withheld';
    let totalCohort = cohortStudents.length;
    let hasAnyMissingInCohort = false;

    if (cachedMerit) {
      meritPosition = cachedMerit.ranked.meritById.get(studentId) ?? null;
      meritTier = cachedMerit.ranked.tierById.get(studentId) ?? 'withheld';
      totalCohort = cachedMerit.totalCohort;
      hasAnyMissingInCohort = cachedMerit.hasAnyMissingInCohort;
    } else {
      const computed = runWithInMemoryCurriculum(
        rawCurriculumList,
        () =>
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
              cohortHasMissing,
            };
          }),
      );
      if (meritCacheKey) {
        setCachedCohortMerit(meritCacheKey, {
          cachedAtMs: Date.now(),
          ranked: computed.ranked,
          totalCohort: computed.totalCohort,
          hasAnyMissingInCohort: computed.cohortHasMissing,
        });
      }
      meritPosition = computed.ranked.meritById.get(studentId) ?? null;
      meritTier = computed.ranked.tierById.get(studentId) ?? 'withheld';
      totalCohort = computed.totalCohort;
      hasAnyMissingInCohort = computed.cohortHasMissing;
    }

    // Server defense-in-depth: never expose public results while 'M' (Missing Script) exists in the cohort!
    if (hasAnyMissingInCohort) {
      return NextResponse.json(
        {
          success: true,
          published: false,
          exams,
        },
        { status: 200, headers: { ...cors, 'Cache-Control': 'no-store' } }
      );
    }

    const showOnlineMarksheet = Boolean(matchedExam?.showOnlineMarksheet);
    const examKey = safeExamViewKey(String(matchedExam?.id || examTitle || 'default_exam'));
    const counterDeltas: Record<string, number> = {
      totalViews: 1,
      [`perExam.${examKey}`]: 1,
      ...(body.isUniqueVisitor === true ? { uniqueVisitors: 1 } : {}),
      ...(meritTier === 'withheld' ? { withheldViews: 1 } : { eligibleViews: 1 }),
    };
    const persistViewCounters = () =>
      Promise.resolve(
        incrementFirestoreCountersAdmin(
          'academic_data',
          'result_views',
          counterDeltas,
          ['lastViewedAt', 'updatedAt']
        )
      ).catch(() => ({ ok: false }));

    try {
      after(persistViewCounters);
    } catch {
      await persistViewCounters();
    }

    if (meritTier === 'withheld') {
      return NextResponse.json(
        {
          success: true,
          published: true,
          found: true,
          withheld: true,
          showOnlineMarksheet,
          student: sanitizePublicStudent(matchedStudent),
          exams,
        },
        { status: 200, headers: { ...cors, 'Cache-Control': 'no-store' } }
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
        student: sanitizePublicStudent(matchedStudent),
        markEntries,
        exams,
        ...(rawCurriculumList ? { curriculumSubjects: rawCurriculumList } : {}),
      },
      { status: 200, headers: { ...cors, 'Cache-Control': 'no-store' } }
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
        { status: 503, headers: { ...cors, 'Cache-Control': 'no-store' } }
      );
    }
    return NextResponse.json(
      { success: false, error: 'Failed to look up result' },
      { status: 500, headers: cors }
    );
  }
}

import { NextRequest, NextResponse } from 'next/server';
import { buildCorsHeaders } from '@/lib/webApiSecurity';
import {
  deduplicatePublicLandingAssets,
  sanitizePublicSchoolSettings,
} from '@/lib/publicApiGuard';
import {
  getFirestoreDocumentAdmin,
  isServiceAccountConfigured,
  listFirestoreCollectionAdmin,
  setFirestoreDocumentAdmin,
} from '@/lib/firebaseServerAdmin';
import {
  getPublicStudentCountsAdmin,
  getTableLatestUpdatedAtAdmin,
  isSupabaseAdminConfigured,
  listCollectionAdmin,
} from '@/lib/supabaseServerAdmin';
import {
  computeBestStudentsFromRecords,
  pickPublishedExamForBestStudents,
  type AutoSyncedBestStudent,
} from '@/lib/bestStudentsUtils';

function normalizeGradeBucket(raw: unknown, rawBn?: unknown): '6th' | '7th' | '8th' | '9th' | '10th' | null {
  const combined = `${String(raw ?? '')} ${String(rawBn ?? '')}`.toLowerCase();
  if (combined.includes('10') || combined.includes('১০') || combined.includes('দশম') || combined.includes('ten')) return '10th';
  if (combined.includes('9') || combined.includes('৯') || combined.includes('নবম') || combined.includes('nine')) return '9th';
  if (combined.includes('8') || combined.includes('৮') || combined.includes('অষ্টম') || combined.includes('eight')) return '8th';
  if (combined.includes('7') || combined.includes('৭') || combined.includes('সপ্তম') || combined.includes('seven')) return '7th';
  if (combined.includes('6') || combined.includes('৬') || combined.includes('ষষ্ঠ') || combined.includes('six')) return '6th';
  return null;
}

const GRADE_META: Array<{ key: '6th' | '7th' | '8th' | '9th' | '10th'; id: string; className: string }> = [
  { key: '6th', id: 'stat-6', className: 'ষষ্ঠ শ্রেণি' },
  { key: '7th', id: 'stat-7', className: 'সপ্তম শ্রেণি' },
  { key: '8th', id: 'stat-8', className: 'অষ্টম শ্রেণি' },
  { key: '9th', id: 'stat-9', className: 'নবম শ্রেণি' },
  { key: '10th', id: 'stat-10', className: 'দশম শ্রেণি' },
];

/**
 * Strips all private/sensitive credentials & personal data from teacher records
 * before exposing the institutional faculty directory to public website visitors.
 */
function toPublicTeacherProfile(t: Record<string, unknown>, idx: number): Record<string, unknown> {
  return {
    id: String(t.id || `TCH-${101 + idx}`),
    name: String(t.name || '').trim(),
    designation: String(t.designation || 'সহকারী শিক্ষক').trim(),
    subject: String(t.subject || t.subjectSpecialty || 'সাধারণ বিভাগ').trim(),
    qualification: String(t.qualification || '').trim(),
    joiningDate: String(t.joiningDate || '').trim(),
    email: String(t.email || '').trim(),
    photo: String(t.photoUrl || t.photo || '').trim(),
    photoUrl: String(t.photoUrl || t.photo || '').trim(),
    status: String(t.status || 'active').toLowerCase(),
  };
}

const SCHOOL_DATA_CACHE_TTL_MS = 5 * 60_000;
const BEST_STUDENTS_CACHE_TTL_MS = 30 * 60_000;

let cachedBestStudentsEntry: {
  examKey: string;
  cachedAtMs: number;
  items: AutoSyncedBestStudent[];
} | null = null;

export function invalidatePublicBestStudentsCache(): void {
  cachedBestStudentsEntry = null;
}

function isQuotaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { status?: unknown; code?: unknown; name?: unknown };
  return e.status === 429 || e.code === 'FIRESTORE_QUOTA_EXCEEDED' || e.name === 'FirestoreQuotaError';
}

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: buildCorsHeaders(req.headers.get('origin')) });
}

/**
 * GET /api/public/school-data
 * Server-First live school overview for ANY public browser / mobile / incognito visitor.
 * Reads live settings, CMS config, real student totals & class distribution, real PII-free
 * teacher directory, live notices, and classes directly from Cloud Firestore on the server.
 */
export async function GET(req: NextRequest) {
  const cors = buildCorsHeaders(req.headers.get('origin'));
  if (!isServiceAccountConfigured()) {
    return NextResponse.json(
      { success: false, serviceAccountConfigured: false, error: 'Server Firestore reader not configured.' },
      { status: 503, headers: cors }
    );
  }

  try {
    const readOpts = {
      cacheTtlMs: SCHOOL_DATA_CACHE_TTL_MS,
      staleOnError: true,
      throwOnQuota: true,
    };
    const useSqlCounts = isSupabaseAdminConfigured();
    const [settingsDoc, landingDoc, sqlCounts, studentDocs, teacherDocs, noticeDocs, classDocs, examDoc] =
      await Promise.all([
        getFirestoreDocumentAdmin('settings', 'general', readOpts),
        getFirestoreDocumentAdmin('landing_page', 'published', readOpts),
        useSqlCounts ? getPublicStudentCountsAdmin() : Promise.resolve(null),
        useSqlCounts ? Promise.resolve([]) : listFirestoreCollectionAdmin('students', readOpts),
        listFirestoreCollectionAdmin('teachers', readOpts),
        listFirestoreCollectionAdmin('notices', readOpts),
        listFirestoreCollectionAdmin('classes', readOpts),
        Promise.resolve(
          getFirestoreDocumentAdmin('academic_data', 'exam_setup', readOpts)
        ).catch(() => null),
      ]);

    // 1. Clean settings (strict public allowlist: strips uploadedPadTemplateUrl, principalSignature, customBorderPng, apiBackendUrl)
    const cleanSettings = sanitizePublicSchoolSettings(
      settingsDoc && typeof settingsDoc === 'object' ? (settingsDoc as Record<string, unknown>) : null
    );

    // 2. Real-time student counts (SQL aggregate RPC on Supabase, or in-memory bucket count in tests)
    const countsByGrade: Record<'6th' | '7th' | '8th' | '9th' | '10th', number> = sqlCounts
      ? { ...sqlCounts.countsByGrade }
      : {
          '6th': 0,
          '7th': 0,
          '8th': 0,
          '9th': 0,
          '10th': 0,
        };
    const genderCounts = sqlCounts ? { ...sqlCounts.genderCounts } : { boys: 0, girls: 0 };

    if (!sqlCounts) {
      for (const st of studentDocs) {
        const bucket = normalizeGradeBucket(st.grade, st.gradeBn);
        if (bucket) countsByGrade[bucket]++;
        const g = String(st.gender || '').toLowerCase();
        if (g.includes('fem') || g.includes('মহিলা') || g.includes('ছাত্রী') || g.includes('মেয়ে') || g.includes('নারী')) {
          genderCounts.girls++;
        } else if (g) {
          genderCounts.boys++;
        }
      }
    }

    const totalStudents = sqlCounts ? sqlCounts.totalStudents : studentDocs.length;
    const liveClassStats = GRADE_META.map((m) => ({
      id: m.id,
      className: m.className,
      grade: m.key,
      count: countsByGrade[m.key],
    }));

    // 3. Real-time PII-free public teachers directory (active teaching staff only)
    const activeMembers = teacherDocs.filter((t) => {
      const name = String(t.name || '').trim();
      const status = String(t.status || 'active').toLowerCase();
      return name.length > 0 && status !== 'inactive' && status !== 'suspended' && status !== 'deleted';
    });
    const activeMembersCount = activeMembers.length;
    const publicTeachers = activeMembers
      .filter((t) => String(t.staffCategory || '').toLowerCase() !== 'staff')
      .map((t, idx) => toPublicTeacherProfile(t, idx));

    // 4. Live notices sorted pinned-first, newest-first
    const sortedNotices = [...noticeDocs].sort((a, b) => {
      const aPin = Boolean(a.isPinned);
      const bPin = Boolean(b.isPinned);
      if (aPin && !bPin) return -1;
      if (!aPin && bPin) return 1;
      const aTime = new Date(String(a.publishedAt || a.date || 0)).getTime() || 0;
      const bTime = new Date(String(b.publishedAt || b.date || 0)).getTime() || 0;
      return bTime - aTime;
    });

    // 5. Enrich classes with real live student counts
    const enrichedClasses = classDocs
      .map((cls) => {
        const bucket = normalizeGradeBucket(cls.code || cls.name || cls.gradeNumber, cls.nameBn);
        return {
          ...cls,
          totalStudents: bucket && totalStudents > 0 ? countsByGrade[bucket] : Number(cls.totalStudents || 0),
        };
      })
      .sort((a, b) => Number((a as Record<string, unknown>).gradeNumber || 99) - Number((b as Record<string, unknown>).gradeNumber || 99));

    // 6. Enrich landingConfig with live stats & publicTeachers when real DB records exist
    const enrichedLanding: Record<string, unknown> | null = landingDoc ? { ...landingDoc } : null;
    if (enrichedLanding) {
      const prevStats =
        enrichedLanding.stats && typeof enrichedLanding.stats === 'object'
          ? { ...(enrichedLanding.stats as Record<string, unknown>) }
          : {};
      if (totalStudents > 0) {
        prevStats.totalStudentsOverride = totalStudents;
        prevStats.classStats = liveClassStats;
        prevStats.statsSource = 'live';
      }
      if (activeMembersCount > 0) {
        prevStats.totalTeachersOverride = activeMembersCount;
      } else if (publicTeachers.length > 0) {
        prevStats.totalTeachersOverride = publicTeachers.length;
      }
      enrichedLanding.stats = prevStats;

      const prevAcad =
        enrichedLanding.academic && typeof enrichedLanding.academic === 'object'
          ? { ...(enrichedLanding.academic as Record<string, unknown>) }
          : {};
      if (publicTeachers.length > 0) {
        prevAcad.publicTeachers = publicTeachers;
      }
      enrichedLanding.academic = prevAcad;
    }

    const optimizedLanding = deduplicatePublicLandingAssets(enrichedLanding, cleanSettings);

    // 7. Auto-sync real Top Achievers (Best Students) from active/published exam results
    const rawExams = Array.isArray(examDoc?.exams)
      ? (examDoc!.exams as Array<Record<string, unknown>>)
      : [];
    const publishedExam = pickPublishedExamForBestStudents(rawExams);
    let bestStudents: AutoSyncedBestStudent[] = [];

    if (publishedExam) {
      const publishedExamCacheKey = `${String(publishedExam.id || '')}::${String(publishedExam.title || publishedExam.name || '')}`;
      if (
        process.env.NODE_ENV !== 'test' &&
        cachedBestStudentsEntry &&
        cachedBestStudentsEntry.examKey === publishedExamCacheKey &&
        Date.now() - cachedBestStudentsEntry.cachedAtMs < BEST_STUDENTS_CACHE_TTL_MS
      ) {
        bestStudents = cachedBestStudentsEntry.items;
      } else {
        // Check persistent ~2 KB DB snapshot against 1-row exam_marks updated_at watermark
        // so Vercel serverless cold starts never re-download 5.7 MB of exam_marks unnecessarily!
        const [snapshotDoc, latestMarksAt] = await Promise.all([
          getFirestoreDocumentAdmin('academic_data', 'best_students_snapshot', readOpts).catch(() => null),
          useSqlCounts ? getTableLatestUpdatedAtAdmin('exam_marks').catch(() => '') : Promise.resolve(''),
        ]);

        const snapshotValid =
          snapshotDoc &&
          String(snapshotDoc.examKey || '') === publishedExamCacheKey &&
          Array.isArray(snapshotDoc.items) &&
          (!latestMarksAt || String(snapshotDoc.marksUpdatedAt || '') === latestMarksAt);

        if (snapshotValid) {
          bestStudents = snapshotDoc.items as AutoSyncedBestStudent[];
          cachedBestStudentsEntry = {
            examKey: publishedExamCacheKey,
            cachedAtMs: Date.now(),
            items: bestStudents,
          };
        } else {
          const [curriculumDoc, bestStudentsList, bestMarkDocs] = await Promise.all([
            Promise.resolve(
              getFirestoreDocumentAdmin('academic_data', 'curriculum_subjects', readOpts)
            ).catch(() => null),
            useSqlCounts ? listCollectionAdmin('students', readOpts) : Promise.resolve(studentDocs),
            useSqlCounts
              ? listCollectionAdmin('exam_marks', readOpts)
              : listFirestoreCollectionAdmin('exam_marks', readOpts),
          ]);

          const markEntriesMap: Record<string, string> = {};
          for (const docItem of bestMarkDocs || []) {
            const storageKey = String(docItem?.storageKey || '');
            const rawVal = typeof docItem?.value === 'string' ? docItem.value : '';
            if (storageKey.startsWith('sms_marks_') && rawVal) {
              markEntriesMap[storageKey] = rawVal;
            }
          }

          const rawCurriculumList = Array.isArray(curriculumDoc?.subjects)
            ? (curriculumDoc!.subjects as unknown[])
            : Array.isArray(curriculumDoc?.items)
              ? (curriculumDoc!.items as unknown[])
              : Array.isArray(curriculumDoc?.curriculum)
                ? (curriculumDoc!.curriculum as unknown[])
                : null;

          bestStudents = computeBestStudentsFromRecords({
            students: bestStudentsList || [],
            exams: rawExams,
            markEntries: markEntriesMap,
            curriculumSubjects: rawCurriculumList,
            perClassLimit: 3,
          });

          cachedBestStudentsEntry = {
            examKey: publishedExamCacheKey,
            cachedAtMs: Date.now(),
            items: bestStudents,
          };

          // Persist lightweight (~2 KB) snapshot so future cold starts skip 5.7 MB exam_marks scan
          if (useSqlCounts) {
            void setFirestoreDocumentAdmin('academic_data', 'best_students_snapshot', {
              examKey: publishedExamCacheKey,
              marksUpdatedAt: latestMarksAt,
              items: bestStudents,
              computedAt: new Date().toISOString(),
            }).catch(() => {});
          }
        }
      }
    }

    return NextResponse.json(
      {
        success: true,
        source: isSupabaseAdminConfigured() ? 'supabase-postgres-live' : 'firestore-server-live',
        fetchedAt: new Date().toISOString(),
        settings: cleanSettings,
        landingConfig: optimizedLanding,
        teachers: publicTeachers,
        totalTeachers: activeMembersCount > 0 ? activeMembersCount : publicTeachers.length,
        totalStudents,
        classStats: liveClassStats,
        genderCounts,
        notices: sortedNotices,
        classes: enrichedClasses,
        bestStudents,
      },
      {
        status: 200,
        headers: {
          ...cors,
          'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=1800',
        },
      }
    );
  } catch (err) {
    if (isQuotaError(err)) {
      return NextResponse.json(
        {
          success: false,
          quotaExceeded: true,
          error: 'Daily Firebase Firestore read quota exceeded.',
        },
        { status: 503, headers: { ...cors, 'Cache-Control': 'no-store' } }
      );
    }
    return NextResponse.json(
      { success: false, error: 'Failed to load live school overview from server.' },
      { status: 500, headers: cors }
    );
  }
}

import { NextRequest, NextResponse } from 'next/server';
import { buildCorsHeaders } from '@/lib/webApiSecurity';
import {
  enforcePublicRateLimit,
  expandBilingualExamTokens,
  getPublicClientIp,
  isMarkStorageKeyCompatibleWithStudent,
} from '@/lib/publicApiGuard';
import {
  getFirestoreDocumentAdmin,
  isServiceAccountConfigured,
  listFirestoreCollectionAdmin,
} from '@/lib/firebaseServerAdmin';
import {
  findStudentByUidAdmin,
  findStudentCandidatesForPortalAdmin,
  isSupabaseAdminConfigured,
  listAttendanceRecordsByGradeAdmin,
  listClassRoutinesByGradeAdmin,
  listCohortStudentsAdmin,
  listExamMarksByGradeAdmin,
  listStudentCertificatesAdmin,
  listStudentFeeBundleAdmin,
  normalizeSchoolGradeKey,
  normalizeSchoolGroupKey,
} from '@/lib/supabaseServerAdmin';
import { runWithInMemoryMarkStorage } from '@/lib/markStorageUtils';
import { runWithInMemoryCurriculum } from '@/lib/curriculumUtils';
import { computeUnifiedMeritRanking } from '@/lib/meritRankingUtils';
import { getStudentReligion } from '@/lib/religionUtils';
import {
  buildExamScopeKey,
  isExamEffectivelyPublished,
  resolveScopedPublishMaxFailCount,
} from '@/services/examService';
import { resultService, type StudentExamResult } from '@/services/resultService';
import {
  normalizeStudentUid,
} from '@/lib/studentUidUtils';
import {
  type PortalCertificateItem,
  type PortalExamResultSummary,
  type PortalExamRoutineRow,
  type PortalSubjectMarkRow,
  buildStudentAttendanceReport,
  sanitizeCertificateForPortal,
  sanitizeClassRoutineForPortal,
  sanitizeFeeSummaryForPortal,
  sanitizeStudentForPortal,
  toAsciiClean,
  verifyStudentPortalPasscode,
} from '@/lib/studentPortalUtils';

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, {
    status: 204,
    headers: buildCorsHeaders(req.headers.get('origin')),
  });
}

function mapSubjectEntriesToPortalRows(res: StudentExamResult): PortalSubjectMarkRow[] {
  const rows: PortalSubjectMarkRow[] = [];
  const entries = Object.values(res.subjectMarks || {});
  for (const s of entries) {
    rows.push({
      code: String(s.subjectCode || ''),
      subjectName: String(s.subjectName || ''),
      fullMarks: Number(s.fullMarks) || 100,
      cq: s.cqStatus === 'A' ? 'A' : s.cq ?? '-',
      mcq: s.mcqStatus === 'A' ? 'A' : s.mcq ?? '-',
      practical: s.practicalStatus === 'A' ? 'A' : s.practical ?? '-',
      total: Number(s.totalMarks) || 0,
      grade: String(s.letterGrade || 'F'),
      point: Number(s.gradePoint) || 0,
      isOptional: Boolean(s.isOptional),
      isAbsent: Boolean(s.hasAbsent),
    });
  }
  if (res.optionalSubjectMark && !entries.some((e) => e.subjectCode === res.optionalSubjectMark?.subjectCode)) {
    const opt = res.optionalSubjectMark;
    rows.push({
      code: String(opt.subjectCode || ''),
      subjectName: String(opt.subjectName || ''),
      fullMarks: Number(opt.fullMarks) || 100,
      cq: opt.cqStatus === 'A' ? 'A' : opt.cq ?? '-',
      mcq: opt.mcqStatus === 'A' ? 'A' : opt.mcq ?? '-',
      practical: opt.practicalStatus === 'A' ? 'A' : opt.practical ?? '-',
      total: Number(opt.totalMarks) || 0,
      grade: String(opt.letterGrade || 'F'),
      point: Number(opt.gradePoint) || 0,
      isOptional: true,
      isAbsent: Boolean(opt.hasAbsent),
    });
  }
  return rows.sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
}

export async function POST(req: NextRequest) {
  const cors = buildCorsHeaders(req.headers.get('origin'));
  const clientIp = getPublicClientIp(req);
  const rate = enforcePublicRateLimit(`pub:student-portal:${clientIp}`, 15, 10 * 60 * 1000);
  if (!rate.allowed) {
    return NextResponse.json(
      {
        success: false,
        error: 'অতিরিক্ত লগইন প্রচেষ্টা করা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।',
      },
      {
        status: 429,
        headers: { ...cors, 'Retry-After': String(rate.retryAfterSec) },
      },
    );
  }

  if (!isServiceAccountConfigured()) {
    return NextResponse.json(
      { success: false, error: 'Student portal cloud service unavailable.' },
      { status: 503, headers: cors },
    );
  }

  try {
    const body = (await req.json()) as {
      studentUid?: string;
      grade?: string;
      roll?: string;
      group?: string;
      passcode?: string;
    };

    const requestedUid = normalizeStudentUid(body.studentUid || '');
    let gradeKey = normalizeSchoolGradeKey(body.grade || '6th');
    const rollNorm = toAsciiClean(body.roll).replace(/\D/g, '').replace(/^0+/, '') || '0';
    const groupKey = normalizeSchoolGroupKey(body.group || '');
    const passcode = String(body.passcode || '').trim();

    if ((!requestedUid && (!gradeKey || rollNorm === '0')) || passcode.length < 4) {
      return NextResponse.json(
        {
          success: false,
          error: 'শ্রেণি ও রোল (অথবা ইউনিক স্টুডেন্ট আইডি) এবং অভিভাবকের মোবাইলের শেষ ৪ ডিজিট সঠিকভাবে দিন।',
        },
        { status: 400, headers: cors },
      );
    }

    let isUpper = gradeKey === '9th' || gradeKey === '10th';
    let candidates: Array<Record<string, unknown> & { id: string }> = [];
    const useSql = isSupabaseAdminConfigured();

    if (requestedUid) {
      if (useSql) {
        const uidMatch = await findStudentByUidAdmin(requestedUid);
        if (uidMatch) candidates = [uidMatch];
      } else {
        const all = await listFirestoreCollectionAdmin('students');
        candidates = all.filter(
          (s) => normalizeStudentUid(s.studentUid) === requestedUid,
        ) as Array<Record<string, unknown> & { id: string }>;
      }
    } else if (useSql) {
      candidates = await findStudentCandidatesForPortalAdmin({
        gradeKey,
        rollNorm,
        groupKey: isUpper ? groupKey : undefined,
      });
    } else {
      const all = await listFirestoreCollectionAdmin('students');
      candidates = (all.filter((s) => {
        const sGrade = normalizeSchoolGradeKey(s.grade, s.gradeBn);
        const sRoll = toAsciiClean(s.roll).replace(/\D/g, '').replace(/^0+/, '') || '0';
        const sPrevRoll = toAsciiClean(s.prevRoll).replace(/\D/g, '').replace(/^0+/, '');
        return sGrade === gradeKey && (sRoll === rollNorm || (sPrevRoll && sPrevRoll === rollNorm));
      }) as Array<Record<string, unknown> & { id: string }>).sort((a, b) => {
        const aActive = String(a.status || 'active').toLowerCase() === 'active' ? 1 : 0;
        const bActive = String(b.status || 'active').toLowerCase() === 'active' ? 1 : 0;
        if (aActive !== bActive) return bActive - aActive;
        if (isUpper && groupKey && groupKey !== 'general') {
          const aGrp = normalizeSchoolGroupKey(a.group) === groupKey ? 1 : 0;
          const bGrp = normalizeSchoolGroupKey(b.group) === groupKey ? 1 : 0;
          if (aGrp !== bGrp) return bGrp - aGrp;
        }
        return 0;
      });
    }

    // Generic 401 prevents roll/UID-enumeration attacks
    if (candidates.length === 0) {
      return NextResponse.json(
        {
          success: false,
          error: 'তথ্য মেলেনি। শ্রেণি, রোল / ইউনিক আইডি ও নিবন্ধিত মোবাইলের শেষ ৪ ডিজিট যাচাই করুন।',
        },
        { status: 401, headers: cors },
      );
    }

    // Verify passcode across all matching candidates (handles multi-section shared rolls & promoted prevRolls)
    let matchedStudent: (Record<string, unknown> & { id: string }) | null = null;
    let allMissingVerifier = true;
    for (const candidate of candidates) {
      const check = verifyStudentPortalPasscode(candidate, passcode);
      if (check.verified) {
        matchedStudent = candidate;
        break;
      }
      if (check.reason !== 'no_verifier_on_record') {
        allMissingVerifier = false;
      }
    }

    if (!matchedStudent) {
      return NextResponse.json(
        {
          success: false,
          error: allMissingVerifier
            ? 'এই শিক্ষার্থীর প্রোফাইলে এখনো অভিভাবকের মোবাইল বা জন্মতারিখ যুক্ত নেই। বিদ্যালয় অফিসে যোগাযোগ করুন।'
            : 'তথ্য মেলেনি। শ্রেণি, রোল ও নিবন্ধিত মোবাইলের শেষ ৪ ডিজিট যাচাই করুন।',
        },
        { status: 401, headers: cors },
      );
    }

    // Resolve student's CURRENT grade & group from record (essential after promotion when using permanent UID)
    gradeKey = normalizeSchoolGradeKey(matchedStudent.grade, matchedStudent.gradeBn) || gradeKey;
    isUpper = gradeKey === '9th' || gradeKey === '10th';

    const studentId = String(matchedStudent.id || '');
    const studentSection = String(matchedStudent.section || matchedStudent.branch || 'A').trim();
    const studentSectionNorm = studentSection.toUpperCase() || 'A';
    const studentGroupKey = isUpper ? normalizeSchoolGroupKey(matchedStudent.group || groupKey) : 'general';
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
            : studentSectionNorm;

    // Fetch strictly student-scoped / grade-indexed data in parallel
    const [
      examDoc,
      settingsDoc,
      noticesRaw,
      curriculumDoc,
      attendanceDocs,
      cohortStudents,
      markDocs,
      feeBundle,
      certDocs,
      classRoutineDocs,
      classRoutineSingleton,
    ] = await Promise.all([
      getFirestoreDocumentAdmin('academic_data', 'exam_setup', { cacheTtlMs: 30_000, staleOnError: true }).catch(() => null),
      getFirestoreDocumentAdmin('settings', 'general', { cacheTtlMs: 60_000, staleOnError: true }).catch(() => null),
      listFirestoreCollectionAdmin('notices', { cacheTtlMs: 30_000, staleOnError: true }).catch(() => []),
      getFirestoreDocumentAdmin('academic_data', 'curriculum_subjects', { cacheTtlMs: 120_000, staleOnError: true }).catch(() => null),
      useSql ? listAttendanceRecordsByGradeAdmin(gradeKey).catch(() => []) : Promise.resolve([]),
      useSql
        ? listCohortStudentsAdmin({
            gradeKey,
            sectionNorm: isUpper ? '' : studentSectionNorm,
            groupKey: studentGroupKey,
            isClass9or10: isUpper,
          }).catch(() => [])
        : Promise.resolve([]),
      useSql ? listExamMarksByGradeAdmin(gradeKey).catch(() => []) : Promise.resolve([]),
      useSql
        ? listStudentFeeBundleAdmin(studentId).catch(() => ({ invoices: [], ledgers: [], transactions: [] }))
        : Promise.resolve({ invoices: [], ledgers: [], transactions: [] }),
      useSql ? listStudentCertificatesAdmin(studentId).catch(() => []) : Promise.resolve([]),
      useSql ? listClassRoutinesByGradeAdmin(gradeKey).catch(() => []) : Promise.resolve([]),
      getFirestoreDocumentAdmin('academic_data', 'class_routines', { cacheTtlMs: 60_000, staleOnError: true }).catch(() => null),
    ]);

    const sanitizedProfile = sanitizeStudentForPortal(matchedStudent);

    // 1. Real Attendance Aggregation (strictly isolated to this student)
    const attendance = buildStudentAttendanceReport(
      attendanceDocs.map((d) => ({
        storageKey: String(d.storageKey || d.id || ''),
        recordDate: String(d.date || d.record_date || ''),
        grade: String(d.grade || d.grade_key || ''),
        section: String(d.section || d.section_norm || ''),
        value: d.value,
        records: d.records,
      })),
      {
        id: studentId,
        roll: matchedStudent.roll,
        grade: gradeKey,
        section: studentSectionNorm,
        group: groupBn,
      },
      { fallbackPct: sanitizedProfile.attendancePct },
    );
    if (attendance.attendancePct !== null) {
      sanitizedProfile.attendancePct = attendance.attendancePct;
    }

    // 2. Published Exam Results (reusing exact NCTB & policy-enforced calculation engines)
    const rawExams = Array.isArray(examDoc?.exams)
      ? (examDoc!.exams as Array<Record<string, unknown>>)
      : [];
    const publishedExamRecords = rawExams.filter((ex) =>
      isExamEffectivelyPublished(
        ex as {
          isPublished?: boolean;
          resultPublished?: boolean;
          publishScheduledAt?: string | null;
        },
      ),
    );

    const rawCurriculumList = Array.isArray(curriculumDoc?.subjects)
      ? curriculumDoc!.subjects
      : Array.isArray(curriculumDoc?.items)
        ? curriculumDoc!.items
        : Array.isArray(curriculumDoc?.curriculum)
          ? curriculumDoc!.curriculum
          : null;

    const cohortList = cohortStudents.length > 0 ? cohortStudents : [matchedStudent];
    const scopeSelector = {
      grade: gradeKey,
      branchOrSection: isUpper ? studentGroupKey : studentSectionNorm,
      group: isUpper ? groupBn : 'সাধারণ',
    };
    const scopeKey = buildExamScopeKey(
      scopeSelector.grade,
      scopeSelector.branchOrSection,
      scopeSelector.group,
    );

    const examResults: PortalExamResultSummary[] = [];
    for (const ex of publishedExamRecords) {
      const exId = String(ex.id || ex.title || '');
      const exTitle = String(ex.title || ex.name || '');
      const exDate = String(ex.date || '');
      const showOnlineMarksheet = Boolean(ex.showOnlineMarksheet);

      const examMatchTokens = expandBilingualExamTokens([exId, exTitle, String(ex.name || '')]);
      const cohortMarksMap: Record<string, string> = {};
      for (const docItem of markDocs) {
        const storageKey = String(docItem.storageKey || '');
        const rawVal = typeof docItem.value === 'string' ? docItem.value : '';
        if (!storageKey.startsWith('sms_marks_') || !rawVal) continue;
        const scopeCompatible = isMarkStorageKeyCompatibleWithStudent({
          storageKey,
          targetGrade: gradeKey,
          studentSection,
          targetGroup: studentGroupKey,
        });
        if (!scopeCompatible) continue;
        const keyLower = storageKey.toLowerCase();
        if (!examMatchTokens.some((tok) => keyLower.includes(tok))) continue;
        cohortMarksMap[storageKey] = rawVal;
      }

      if (Object.keys(cohortMarksMap).length === 0) {
        examResults.push({
          examId: exId,
          examTitle: exTitle,
          date: exDate,
          isPublished: true,
          isWithheld: false,
          showMarksheet: showOnlineMarksheet,
          isPassed: false,
          failedCount: 0,
          totalObtained: 0,
          totalFull: 0,
          percentage: 0,
          gpa: 0,
          gpaWithout4th: 0,
          letterGrade: '-',
          meritPosition: null,
          totalCohort: cohortList.length,
          meritTier: 'pending',
        });
        continue;
      }

      const publishMaxFailCount = resolveScopedPublishMaxFailCount(ex, scopeSelector);
      const specialMap =
        ex?.specialConsideredMap && typeof ex.specialConsideredMap === 'object'
          ? (ex.specialConsideredMap as Record<string, unknown>)
          : {};
      const specialConsideredIds = Array.isArray(specialMap[scopeKey])
        ? (specialMap[scopeKey] as unknown[]).map((id) => String(id || '').trim()).filter(Boolean)
        : [];

      const computed = runWithInMemoryCurriculum(rawCurriculumList, () =>
        runWithInMemoryMarkStorage(cohortMarksMap, () => {
          let cohortHasMissing = false;
          let targetRes: StudentExamResult | null = null;
          const evaluatedInputs = cohortList.map((st) => {
            const stId = String(st.id || '');
            const res = resultService.calculateStudentResult({
              examId: exTitle || exId,
              student: {
                id: stId,
                roll: String(st.roll || ''),
                name: String(st.name || ''),
                group: isUpper ? groupBn : 'সাধারণ',
                optionalSubject: String(st.optionalSubject || ''),
                religion: getStudentReligion(st as { religion?: string; name?: string }),
              },
              grade: gradeKey,
              branch: canonicalBranch,
              group: isUpper ? groupBn : 'সাধারণ',
            });
            if (res?.hasMissingMarks) cohortHasMissing = true;
            if (stId === studentId) targetRes = res;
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
            targetRes,
            cohortHasMissing,
            totalCohort: evaluatedInputs.length,
          };
        }),
      );

      // Never expose exam marks while 'M' (Missing Script) exists in cohort
      if (computed.cohortHasMissing || !computed.targetRes) {
        examResults.push({
          examId: exId,
          examTitle: exTitle,
          date: exDate,
          isPublished: false,
          isWithheld: true,
          showMarksheet: false,
          isPassed: false,
          failedCount: 0,
          totalObtained: 0,
          totalFull: 0,
          percentage: 0,
          gpa: 0,
          gpaWithout4th: 0,
          letterGrade: '-',
          meritPosition: null,
          totalCohort: computed.totalCohort,
          meritTier: 'withheld',
        });
        continue;
      }

      const tRes = computed.targetRes as StudentExamResult;
      const tier = computed.ranked.tierById.get(studentId) ?? 'withheld';
      const isWithheld = tier === 'withheld';
      const meritPos = isWithheld ? null : computed.ranked.meritById.get(studentId) ?? null;

      examResults.push({
        examId: exId,
        examTitle: exTitle,
        date: exDate,
        isPublished: true,
        isWithheld,
        showMarksheet: !isWithheld && showOnlineMarksheet,
        isPassed: isWithheld ? false : tRes.isPassed,
        failedCount: isWithheld ? 0 : tRes.failedCount,
        totalObtained: isWithheld ? 0 : tRes.totalObtainedMarks,
        totalFull: isWithheld ? 0 : tRes.totalFullMarks,
        percentage: isWithheld
          ? 0
          : Math.round(
              (tRes.obtainedPercentage ??
                (tRes.totalFullMarks > 0 ? (tRes.totalObtainedMarks / tRes.totalFullMarks) * 100 : 0)) *
                10,
            ) / 10,
        gpa: isWithheld ? 0 : tRes.gpa,
        gpaWithout4th: isWithheld ? 0 : tRes.gpaWithout4th,
        letterGrade: isWithheld ? '-' : tRes.letterGrade,
        meritPosition: meritPos,
        totalCohort: computed.totalCohort,
        meritTier: tier,
        ...(!isWithheld && showOnlineMarksheet ? { subjects: mapSubjectEntriesToPortalRows(tRes) } : {}),
      });
    }

    // 3. Fees & Stipend (strictly student_id scoped)
    const fees = sanitizeFeeSummaryForPortal(
      feeBundle.invoices,
      feeBundle.ledgers,
      feeBundle.transactions,
      studentId,
    );

    // 4. Class Routine (prefer dedicated table; fallback to academic_data singleton)
    const rawRoutineList =
      classRoutineDocs.length > 0
        ? classRoutineDocs
        : Array.isArray(classRoutineSingleton?.routines)
          ? (classRoutineSingleton!.routines as Array<Record<string, unknown>>)
          : [];
    const classRoutine = sanitizeClassRoutineForPortal(
      rawRoutineList,
      gradeKey,
      studentSectionNorm,
      groupBn,
    );

    // 5. Exam Routine (empty on server unless stored in exam_setup metadata; client enriches offline fallback)
    const examRoutine: PortalExamRoutineRow[] = [];

    // 6. Notices (top 12)
    const notices = noticesRaw.slice(0, 12).map((n) => ({
      id: String(n.id || ''),
      title: String(n.title || ''),
      date: String(n.date || n.publishedAt || ''),
      category: String(n.category || 'সাধারণ'),
      body: String(n.body || n.description || n.content || '').slice(0, 1200),
    }));

    // 7. Issued Certificates (strictly student_id scoped)
    const certificates: PortalCertificateItem[] = certDocs
      .map((c) => sanitizeCertificateForPortal(c, studentId))
      .filter((c): c is PortalCertificateItem => c !== null);

    return NextResponse.json(
      {
        success: true,
        school: {
          schoolName: String(settingsDoc?.schoolName || 'বরইতলী উচ্চ বিদ্যালয়'),
          schoolNameEn: String(settingsDoc?.schoolNameEn || 'Baraitali High School'),
          eiin: String(settingsDoc?.eiinNumber || settingsDoc?.eiin || '106184'),
          address: String(settingsDoc?.address || ''),
          addressEn: String(settingsDoc?.addressEn || ''),
          logoUrl: String(settingsDoc?.schoolLogo || settingsDoc?.logoUrl || ''),
        },
        student: sanitizedProfile,
        attendance,
        examResults,
        publishedExams: publishedExamRecords.map((ex) => ({
          id: String(ex.id || ex.title || ''),
          title: String(ex.title || ex.name || ''),
          date: String(ex.date || ''),
        })),
        fees,
        classRoutine,
        examRoutine,
        notices,
        certificates,
        fetchedAt: new Date().toISOString(),
      },
      { status: 200, headers: { ...cors, 'Cache-Control': 'no-store' } },
    );
  } catch {
    return NextResponse.json(
      { success: false, error: 'সার্ভারে সাময়িক ত্রুটি হয়েছে। আবার চেষ্টা করুন।' },
      { status: 500, headers: cors },
    );
  }
}

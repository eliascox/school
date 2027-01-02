import { NextRequest, NextResponse } from 'next/server';
import { buildCorsHeaders, verifyFirebaseTokenViaRest } from '@/lib/webApiSecurity';
import {
  getFirestoreDocumentAdmin,
  isServiceAccountConfigured,
  listFirestoreCollectionAdmin,
} from '@/lib/firebaseServerAdmin';
import {
  getWorkspaceWatermarksAdmin,
  isSupabaseAdminConfigured,
} from '@/lib/supabaseServerAdmin';

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: buildCorsHeaders(req.headers.get('origin')) });
}

/**
 * GET /api/workspace/bootstrap
 * Single fast authenticated server call (~300-500ms) that fetches all role-authorized
 * school collections directly from Firestore over server datacenter fiber.
 * Eliminates fragile 34-call browser long-polling waterfalls and manual "Pull from Cloud" flows.
 */
export async function GET(req: NextRequest) {
  const cors = buildCorsHeaders(req.headers.get('origin'));
  const verified = await verifyFirebaseTokenViaRest(req.headers.get('authorization'));
  if (!verified.valid || !verified.isStaff) {
    return NextResponse.json(
      { success: false, error: verified.error || 'Unauthorized workspace bootstrap request.' },
      { status: 401, headers: cors }
    );
  }

  if (!isServiceAccountConfigured()) {
    return NextResponse.json(
      { success: false, serviceAccountConfigured: false, error: 'Server Firestore service account not configured.' },
      { status: 503, headers: cors }
    );
  }

  try {
    const isAdmin = Boolean(verified.isAdmin || verified.isSuperAdmin);
    const isAccounts = Boolean(verified.isAccounts);
    const isFinanceRole = isAdmin || isAccounts;
    const isTeacher = Boolean(!isAdmin && !isAccounts && verified.role === 'teacher');
    const claimTid = String((verified as { teacherId?: string }).teacherId || '').trim();
    const uidTeacherId =
      verified.uid && String(verified.uid).startsWith('teacher_')
        ? String(verified.uid).slice('teacher_'.length).trim()
        : '';
    const ownTeacherId = claimTid || uidTeacherId;

    // Lightweight (< 1 KB) watermark check: skip downloading ~6.5 MB when workspace is unchanged,
    // and skip ~5.7 MB of exam_marks when only non-mark tables (notices/attendance/students) changed!
    const ifVersion = (req.nextUrl.searchParams.get('ifVersion') || '').trim();
    const clientMarksVersion = (req.nextUrl.searchParams.get('marksVersion') || '').trim();
    const forceFull = req.nextUrl.searchParams.get('force') === '1';

    let serverVersion = '';
    let serverMarksVersion = '';
    let skipExamMarks = false;

    if (!forceFull && isSupabaseAdminConfigured() && typeof getWorkspaceWatermarksAdmin === 'function') {
      const wm = await getWorkspaceWatermarksAdmin().catch(() => null);
      if (wm) {
        serverVersion = wm.workspaceVersion;
        serverMarksVersion = wm.marksVersion;
        if (ifVersion && ifVersion === serverVersion) {
          return NextResponse.json(
            {
              success: true,
              notModified: true,
              version: serverVersion,
              marksVersion: serverMarksVersion,
              fetchedAt: new Date().toISOString(),
              role: verified.role,
              uid: verified.uid,
            },
            { status: 200, headers: { ...cors, 'Cache-Control': 'no-store' } }
          );
        }
        if (clientMarksVersion && clientMarksVersion === serverMarksVersion) {
          skipExamMarks = true;
        }
      }
    }

    const warmCacheOpts = { cacheTtlMs: 20_000, staleOnError: true };

    // Single parallel wave: fetches core + role-scoped collections concurrently over server datacenter fiber
    // with shared 20s warm cache (eliminates sequential Wave 1 -> Wave 2 waterfall & 19 uncached queries).
    const [
      settingsDoc,
      landingDoc,
      students,
      classes,
      notices,
      academicDataDocs,
      workspaceConfigDocs,
      examMarksDocs,
      attendanceDocs,
      classRoutines,
      routineSubstitutions,
      homeworkAssignments,
      rawTeachers,
      rawLeaves,
      feeInvoices,
      feeLedgers,
      payrollRecords,
      expenseRecords,
      ledgerRecords,
      stipendStudents,
      feePaymentTransactions,
      certificates,
      onlineApplications,
      examSeatPlans,
      libraryBooks,
      libraryLoans,
      alumniArchive,
      sscTestimonials,
      smsGatewayDoc,
      smsLogs,
      auditLogs,
    ] = await Promise.all([
      getFirestoreDocumentAdmin('settings', 'general', warmCacheOpts).catch(() => null),
      getFirestoreDocumentAdmin('landing_page', 'published', warmCacheOpts).catch(() => null),
      listFirestoreCollectionAdmin('students', warmCacheOpts).catch(() => []),
      listFirestoreCollectionAdmin('classes', warmCacheOpts).catch(() => []),
      listFirestoreCollectionAdmin('notices', warmCacheOpts).catch(() => []),
      listFirestoreCollectionAdmin('academic_data', warmCacheOpts).catch(() => []),
      listFirestoreCollectionAdmin('workspace_config', warmCacheOpts).catch(() => []),
      (isAdmin || isTeacher) && !skipExamMarks
        ? listFirestoreCollectionAdmin('exam_marks', warmCacheOpts).catch(() => [])
        : Promise.resolve([]),
      listFirestoreCollectionAdmin('attendance_records', warmCacheOpts).catch(() => []),
      listFirestoreCollectionAdmin('class_routines', warmCacheOpts).catch(() => []),
      listFirestoreCollectionAdmin('routine_substitutions', warmCacheOpts).catch(() => []),
      listFirestoreCollectionAdmin('homework_assignments', warmCacheOpts).catch(() => []),
      isFinanceRole
        ? listFirestoreCollectionAdmin('teachers', warmCacheOpts).catch(() => [])
        : isTeacher && ownTeacherId
          ? getFirestoreDocumentAdmin('teachers', ownTeacherId, warmCacheOpts)
              .then((doc) => (doc ? [doc] : []))
              .catch(() => [])
          : Promise.resolve([]),
      isAdmin || isTeacher
        ? listFirestoreCollectionAdmin('teacher_leaves', warmCacheOpts).catch(() => [])
        : Promise.resolve([]),
      isFinanceRole ? listFirestoreCollectionAdmin('fee_invoices', warmCacheOpts).catch(() => []) : Promise.resolve([]),
      isFinanceRole ? listFirestoreCollectionAdmin('fee_ledgers', warmCacheOpts).catch(() => []) : Promise.resolve([]),
      isFinanceRole ? listFirestoreCollectionAdmin('payroll_records', warmCacheOpts).catch(() => []) : Promise.resolve([]),
      isFinanceRole ? listFirestoreCollectionAdmin('expense_records', warmCacheOpts).catch(() => []) : Promise.resolve([]),
      isFinanceRole ? listFirestoreCollectionAdmin('ledger_records', warmCacheOpts).catch(() => []) : Promise.resolve([]),
      isFinanceRole ? listFirestoreCollectionAdmin('stipend_students', warmCacheOpts).catch(() => []) : Promise.resolve([]),
      isFinanceRole ? listFirestoreCollectionAdmin('fee_payment_transactions', warmCacheOpts).catch(() => []) : Promise.resolve([]),
      isAdmin ? listFirestoreCollectionAdmin('certificates', warmCacheOpts).catch(() => []) : Promise.resolve([]),
      isAdmin ? listFirestoreCollectionAdmin('online_applications', warmCacheOpts).catch(() => []) : Promise.resolve([]),
      isAdmin ? listFirestoreCollectionAdmin('exam_seat_plans', warmCacheOpts).catch(() => []) : Promise.resolve([]),
      isAdmin ? listFirestoreCollectionAdmin('library_books', warmCacheOpts).catch(() => []) : Promise.resolve([]),
      isAdmin ? listFirestoreCollectionAdmin('library_loans', warmCacheOpts).catch(() => []) : Promise.resolve([]),
      isAdmin ? listFirestoreCollectionAdmin('alumni_archive', warmCacheOpts).catch(() => []) : Promise.resolve([]),
      isAdmin ? listFirestoreCollectionAdmin('ssc_testimonials', warmCacheOpts).catch(() => []) : Promise.resolve([]),
      isAdmin ? getFirestoreDocumentAdmin('sms_gateway', 'config', warmCacheOpts).catch(() => null) : Promise.resolve(null),
      isAdmin ? listFirestoreCollectionAdmin('sms_logs', warmCacheOpts).catch(() => []) : Promise.resolve([]),
      isAdmin ? listFirestoreCollectionAdmin('audit_logs', warmCacheOpts).catch(() => []) : Promise.resolve([]),
    ]);

    // Strip teacher passwordHash for non-Admin (Accounts Payroll view only needs salary/name/designation)
    const teachers = rawTeachers.map((t) => {
      if (isAdmin) return t;
      const copy = { ...t };
      delete copy.passwordHash;
      delete copy.password;
      return copy;
    });

    // Scope leaves strictly to the authenticated teacher when role === 'teacher'
    const teacherIdHint = ownTeacherId || req.nextUrl.searchParams.get('teacherId') || '';
    const teacherLeaves = isAdmin
      ? rawLeaves
      : rawLeaves.filter((lv) => {
          const lvTid = String(lv.teacherId || '').trim();
          return (
            (verified.uid && (lvTid === verified.uid || `teacher_${lvTid}` === verified.uid)) ||
            (teacherIdHint && lvTid === teacherIdHint)
          );
        });

    const academicData: Record<string, Record<string, unknown>> = {};
    for (const d of academicDataDocs) {
      if (d.id) academicData[d.id] = d;
    }

    const workspaceConfig: Record<string, Record<string, unknown>> = {};
    for (const d of workspaceConfigDocs) {
      if (d.id) workspaceConfig[d.id] = d;
    }

    // Clean stray rogue key on settings if present
    const cleanSettings: Record<string, unknown> | null = settingsDoc ? { ...settingsDoc } : null;
    if (cleanSettings) delete cleanSettings.test;

    const sortedClasses = [...classes].sort(
      (a, b) => Number(a.gradeNumber || 99) - Number(b.gradeNumber || 99)
    );
    const sortedNotices = [...notices].sort((a, b) => {
      if (a.isPinned && !b.isPinned) return -1;
      if (!a.isPinned && b.isPinned) return 1;
      return (
        (new Date(String(b.publishedAt || 0)).getTime() || 0) -
        (new Date(String(a.publishedAt || 0)).getTime() || 0)
      );
    });

    return NextResponse.json(
      {
        success: true,
        notModified: false,
        version: serverVersion || undefined,
        marksVersion: serverMarksVersion || undefined,
        examMarksUnchanged: skipExamMarks,
        fetchedAt: new Date().toISOString(),
        role: verified.role,
        uid: verified.uid,
        data: {
          settings: cleanSettings,
          landingConfig: landingDoc,
          smsGatewayConfig: smsGatewayDoc,
          students,
          teachers,
          classes: sortedClasses,
          notices: sortedNotices,
          academicData,
          workspaceConfig,
          examMarks: examMarksDocs,
          attendanceRecords: attendanceDocs,
          teacherLeaves,
          classRoutines,
          routineSubstitutions,
          homeworkAssignments,
          feeInvoices,
          feeLedgers,
          payrollRecords,
          expenseRecords,
          ledgerRecords,
          stipendStudents,
          feePaymentTransactions,
          certificates,
          onlineApplications,
          examSeatPlans,
          libraryBooks,
          libraryLoans,
          alumniArchive,
          sscTestimonials,
          smsLogs,
          auditLogs,
        },
      },
      { status: 200, headers: { ...cors, 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json(
      { success: false, error: 'Failed to bootstrap workspace data from server.' },
      { status: 500, headers: cors }
    );
  }
}

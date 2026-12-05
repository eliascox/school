import { NextRequest, NextResponse } from 'next/server';
import { buildCorsHeaders, verifyFirebaseTokenViaRest } from '@/lib/webApiSecurity';
import {
  deleteFirestoreDocumentAdmin,
  isServiceAccountConfigured,
  patchFirestoreDocumentAdmin,
  setFirestoreDocumentAdmin,
} from '@/lib/firebaseServerAdmin';

const ADMIN_ALL_COLLECTIONS = new Set([
  'settings',
  'landing_page',
  'students',
  'teachers',
  'classes',
  'notices',
  'academic_data',
  'workspace_config',
  'exam_marks',
  'attendance_records',
  'teacher_leaves',
  'certificates',
  'online_applications',
  'fee_invoices',
  'fee_ledgers',
  'payroll_records',
  'expense_records',
  'ledger_records',
  'stipend_students',
  'fee_payment_transactions',
  'class_routines',
  'routine_substitutions',
  'exam_seat_plans',
  'homework_assignments',
  'library_books',
  'library_loans',
  'alumni_archive',
  'ssc_testimonials',
]);

const ACCOUNTS_WRITABLE_COLLECTIONS = new Set([
  'fee_invoices',
  'fee_ledgers',
  'payroll_records',
  'expense_records',
  'ledger_records',
  'stipend_students',
  'fee_payment_transactions',
]);

const TEACHER_WRITABLE_COLLECTIONS = new Set([
  'exam_marks',
  'attendance_records',
  'teacher_leaves',
  'homework_assignments',
]);

const STIPEND_ONLY_STUDENT_KEYS = new Set([
  'isStipend',
  'stipendCategory',
  'stipendStatus',
  'stipendAmount',
  'stipendAccountNo',
  'updatedAt',
  'schoolId',
]);

function canRoleMutate(params: {
  isAdmin: boolean;
  isAccounts: boolean;
  isTeacher: boolean;
  collection: string;
  docId: string;
  action: 'set' | 'patch' | 'delete';
  data?: Record<string, unknown>;
}): boolean {
  const { isAdmin, isAccounts, isTeacher, collection, docId, action, data } = params;
  if (!ADMIN_ALL_COLLECTIONS.has(collection)) return false;
  if (isAdmin) return true;

  if (isAccounts) {
    if (ACCOUNTS_WRITABLE_COLLECTIONS.has(collection)) return true;
    if (collection === 'workspace_config' && (docId === 'finance_config' || docId === 'payroll_profiles') && action !== 'delete') {
      return true;
    }
    if (collection === 'students' && action === 'patch' && data) {
      const keys = Object.keys(data);
      return keys.length > 0 && keys.every((k) => STIPEND_ONLY_STUDENT_KEYS.has(k));
    }
    return false;
  }

  if (isTeacher) {
    if (TEACHER_WRITABLE_COLLECTIONS.has(collection)) return true;
    if (collection === 'academic_data' && docId === 'omr_store' && action !== 'delete') return true;
    return false;
  }

  return false;
}

function isSafeDocId(id: string): boolean {
  return Boolean(id) && id.length <= 200 && !id.includes('..') && !id.includes('/');
}

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: buildCorsHeaders(req.headers.get('origin')) });
}

/**
 * POST /api/workspace/mutate
 * Role-verified Server Write Gateway for Firestore persistence.
 * Guarantees saves/deletes land in Cloud Firestore reliably even behind ISP long-polling drops.
 */
export async function POST(req: NextRequest) {
  const cors = buildCorsHeaders(req.headers.get('origin'));
  const verified = await verifyFirebaseTokenViaRest(req.headers.get('authorization'));
  if (!verified.valid || !verified.isStaff) {
    return NextResponse.json(
      { success: false, error: verified.error || 'Unauthorized workspace mutation.' },
      { status: 401, headers: cors }
    );
  }

  if (!isServiceAccountConfigured()) {
    return NextResponse.json(
      { success: false, error: 'Server Firestore service account not configured.' },
      { status: 503, headers: cors }
    );
  }

  try {
    const body = (await req.json()) as {
      action?: 'set' | 'patch' | 'delete' | 'batch_set';
      collection?: string;
      docId?: string;
      data?: Record<string, unknown>;
      items?: Array<{ docId: string; data: Record<string, unknown> }>;
      replace?: boolean;
    };

    const action = body.action;
    const collection = String(body.collection || '').trim();
    const isAdmin = Boolean(verified.isAdmin || verified.isSuperAdmin);
    const isAccounts = Boolean(verified.isAccounts);
    const isTeacher = Boolean(!isAdmin && !isAccounts && verified.role === 'teacher');

    if (!action || !collection) {
      return NextResponse.json(
        { success: false, error: 'Missing action or collection.' },
        { status: 400, headers: cors }
      );
    }

    if (action === 'batch_set') {
      const items = Array.isArray(body.items) ? body.items.slice(0, 200) : [];
      if (items.length === 0) {
        return NextResponse.json({ success: true, written: 0 }, { status: 200, headers: cors });
      }
      for (const item of items) {
        const safeId = String(item?.docId || '').trim();
        if (
          !isSafeDocId(safeId) ||
          !canRoleMutate({ isAdmin, isAccounts, isTeacher, collection, docId: safeId, action: 'patch', data: item.data })
        ) {
          return NextResponse.json(
            { success: false, error: 'Forbidden collection or document mutation for your role.' },
            { status: 403, headers: cors }
          );
        }
      }
      let written = 0;
      const nowIso = new Date().toISOString();
      await Promise.all(
        items.map(async (item) => {
          const ok = await patchFirestoreDocumentAdmin(collection, String(item.docId).trim(), {
            ...item.data,
            updatedAt: nowIso,
            schoolId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'bhsedu-e0906',
          });
          if (ok) written++;
        })
      );
      return NextResponse.json({ success: written > 0, written }, { status: 200, headers: cors });
    }

    const docId = String(body.docId || '').trim();
    if (!isSafeDocId(docId)) {
      return NextResponse.json(
        { success: false, error: 'Invalid document ID.' },
        { status: 400, headers: cors }
      );
    }

    if (
      !canRoleMutate({
        isAdmin,
        isAccounts,
        isTeacher,
        collection,
        docId,
        action,
        data: body.data,
      })
    ) {
      return NextResponse.json(
        { success: false, error: 'Forbidden mutation for your role.' },
        { status: 403, headers: cors }
      );
    }

    if (action === 'delete') {
      const ok = await deleteFirestoreDocumentAdmin(collection, docId);
      return NextResponse.json({ success: ok }, { status: ok ? 200 : 502, headers: cors });
    }

    const payload = {
      ...(body.data || {}),
      updatedAt: new Date().toISOString(),
      schoolId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'bhsedu-e0906',
    };
    const ok =
      action === 'set' || body.replace
        ? await setFirestoreDocumentAdmin(collection, docId, payload)
        : await patchFirestoreDocumentAdmin(collection, docId, payload);

    return NextResponse.json({ success: ok }, { status: ok ? 200 : 502, headers: cors });
  } catch {
    return NextResponse.json(
      { success: false, error: 'Workspace mutation failed.' },
      { status: 500, headers: cors }
    );
  }
}

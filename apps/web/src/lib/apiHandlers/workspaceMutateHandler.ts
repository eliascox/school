import { after, NextRequest, NextResponse } from 'next/server';
import { buildCorsHeaders, verifyFirebaseTokenViaRest } from '@/lib/webApiSecurity';
import {
  commitFirestoreBatchAdmin,
  deleteFirestoreDocumentAdmin,
  isServiceAccountConfigured,
  patchFirestoreDocumentAdmin,
  setFirestoreDocumentAdmin,
  type FirestoreAdminBatchWriteOp,
} from '@/lib/firebaseServerAdmin';
import {
  isSupabaseAdminConfigured,
  offloadPayloadAssetsToStorageAdmin,
} from '@/lib/supabaseServerAdmin';
import {
  invalidatePublicResultMeritCache,
  prewarmPublishedExamSnapshotsAdmin,
} from '@/lib/apiHandlers/publicResultHandler';
import { invalidatePublicBestStudentsCache } from '@/lib/apiHandlers/publicSchoolDataHandler';
import { invalidatePublicBrandingCache } from '@/lib/apiHandlers/publicBrandingHandler';
import { supabaseConfig } from '@/lib/supabaseClient';

const PUBLIC_CACHE_SENSITIVE_COLLECTIONS = new Set([
  'exam_marks',
  'students',
  'academic_data',
  'exam_setup',
  'curriculum_subjects',
  'settings',
  'landing_page',
  'notices',
  'teachers',
  'classes',
]);

function invalidateAffectedPublicCaches(collection: string): void {
  if (PUBLIC_CACHE_SENSITIVE_COLLECTIONS.has(collection)) {
    invalidatePublicResultMeritCache();
    invalidatePublicBestStudentsCache();
  }
  if (collection === 'settings' || collection === 'workspace_config' || collection === 'landing_page') {
    invalidatePublicBrandingCache();
  }
}

function scheduleResultSnapshotPrewarmIfPublished(
  collection: string,
  docId: string,
  data?: Record<string, unknown>,
): void {
  if (!isSupabaseAdminConfigured()) return;
  const isExamSetupSave =
    (collection === 'academic_data' && docId === 'exam_setup') || collection === 'exam_setup';
  if (!isExamSetupSave) return;

  const examsList = Array.isArray(data?.exams)
    ? (data!.exams as Array<Record<string, unknown>>)
    : undefined;
  const work = () => prewarmPublishedExamSnapshotsAdmin(examsList).catch(() => undefined);
  try {
    after(work);
  } catch {
    void work();
  }
}

const ADMIN_ALL_COLLECTIONS = new Set([
  'settings',
  'landing_page',
  'students',
  'teachers',
  'classes',
  'notices',
  'exam_setup',
  'curriculum_subjects',
  'academic_data',
  'result_views',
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
  'transport_routes',
  'hostel_allocations',
  'alumni_archive',
  'ssc_testimonials',
  'sms_gateway',
  'sms_logs',
  'audit_logs',
  'fcm_tokens',
  'system_health',
  '_system_health',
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
    if (collection === 'audit_logs' && action !== 'delete') return true;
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
    if (collection === 'audit_logs' && action !== 'delete') return true;
    if (collection === 'notices' || collection === 'certificates' || collection === 'library_books' || collection === 'library_loans') {
      return action !== 'delete';
    }
    if (collection === 'academic_data' && docId === 'omr_store' && action !== 'delete') return true;
    return false;
  }

  return false;
}

/**
 * Firestore allows document IDs up to 1,500 UTF-8 bytes.
 * Bengali URL-encoded mark keys (`sms_marks_%E0%A6%...`) expand to ~500-750 ASCII bytes,
 * so the old `<= 200` cap rejected Bengali mark documents. 1,400 bytes safely supports all
 * URL-encoded Bengali mark/attendance keys while blocking path traversal & control chars.
 */
export function isSafeDocId(id: string): boolean {
  if (!id || id === '.' || id === '..') return false;
  if (id.includes('..') || id.includes('/')) return false;
  if (/[\x00-\x1f\x7f]/.test(id)) return false;
  return Buffer.byteLength(id, 'utf8') <= 1400;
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
      action?: 'set' | 'patch' | 'delete' | 'batch_set' | 'batch_delete';
      collection?: string;
      docId?: string;
      data?: Record<string, unknown>;
      items?: Array<{ docId: string; data: Record<string, unknown> }>;
      docIds?: string[];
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
      const items = Array.isArray(body.items) ? body.items.slice(0, 450) : [];
      if (items.length === 0) {
        return NextResponse.json({ success: true, written: 0 }, { status: 200, headers: cors });
      }
      const opType: 'set' | 'patch' = body.replace ? 'set' : 'patch';
      const nowDate = new Date();
      const schoolId = supabaseConfig.projectId || 'baraitalihs';
      const offloadMedia = isSupabaseAdminConfigured();
      const batchOps: FirestoreAdminBatchWriteOp[] = [];

      for (const item of items) {
        const safeId = String(item?.docId || '').trim();
        if (!isSafeDocId(safeId)) {
          return NextResponse.json(
            { success: false, error: 'Invalid document ID in batch.' },
            { status: 400, headers: cors }
          );
        }
        if (
          !canRoleMutate({
            isAdmin,
            isAccounts,
            isTeacher,
            collection,
            docId: safeId,
            action: opType,
            data: item.data,
          })
        ) {
          return NextResponse.json(
            { success: false, error: 'Forbidden collection or document mutation for your role.' },
            { status: 403, headers: cors }
          );
        }
        let cleanData = (item.data || {}) as Record<string, unknown>;
        if (offloadMedia) {
          const offloaded = await offloadPayloadAssetsToStorageAdmin(collection, safeId, cleanData);
          cleanData = offloaded.payload;
        }
        batchOps.push({
          type: opType,
          collection,
          docId: safeId,
          fields: {
            ...cleanData,
            updatedAt: nowDate,
            schoolId,
          },
        });
      }

      const batchRes = await commitFirestoreBatchAdmin(batchOps);
      if (batchRes.ok) {
        invalidateAffectedPublicCaches(collection);
        if (collection === 'exam_setup') {
          scheduleResultSnapshotPrewarmIfPublished('exam_setup', 'batch');
        } else if (collection === 'academic_data') {
          const examItem = items.find((it) => String(it?.docId || '').trim() === 'exam_setup');
          if (examItem) {
            scheduleResultSnapshotPrewarmIfPublished('academic_data', 'exam_setup', examItem.data);
          }
        }
      }
      return NextResponse.json(
        {
          success: batchRes.ok,
          written: batchRes.committed,
          ...(batchRes.error ? { error: batchRes.error } : {}),
        },
        { status: batchRes.ok ? 200 : 502, headers: cors }
      );
    }

    if (action === 'batch_delete') {
      const docIds = Array.isArray(body.docIds) ? body.docIds.slice(0, 450) : [];
      if (docIds.length === 0) {
        return NextResponse.json({ success: true, deleted: 0 }, { status: 200, headers: cors });
      }
      const deleteOps: FirestoreAdminBatchWriteOp[] = [];
      for (const rawId of docIds) {
        const safeId = String(rawId || '').trim();
        if (!isSafeDocId(safeId)) {
          return NextResponse.json(
            { success: false, error: 'Invalid document ID in batch_delete.' },
            { status: 400, headers: cors }
          );
        }
        if (
          !canRoleMutate({
            isAdmin,
            isAccounts,
            isTeacher,
            collection,
            docId: safeId,
            action: 'delete',
          })
        ) {
          return NextResponse.json(
            { success: false, error: 'Forbidden batch delete for your role.' },
            { status: 403, headers: cors }
          );
        }
        deleteOps.push({
          type: 'delete',
          collection,
          docId: safeId,
        });
      }

      const delRes = await commitFirestoreBatchAdmin(deleteOps);
      if (delRes.ok) invalidateAffectedPublicCaches(collection);
      return NextResponse.json(
        {
          success: delRes.ok,
          deleted: delRes.committed,
          ...(delRes.error ? { error: delRes.error } : {}),
        },
        { status: delRes.ok ? 200 : 502, headers: cors }
      );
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
      if (ok) invalidateAffectedPublicCaches(collection);
      return NextResponse.json({ success: ok }, { status: ok ? 200 : 502, headers: cors });
    }

    let rawData = (body.data || {}) as Record<string, unknown>;
    if (isSupabaseAdminConfigured()) {
      const offloaded = await offloadPayloadAssetsToStorageAdmin(collection, docId, rawData);
      rawData = offloaded.payload;
    }
    const payload = {
      ...rawData,
      updatedAt: new Date(),
      schoolId: supabaseConfig.projectId || 'baraitalihs',
    };
    const ok =
      action === 'set' || body.replace
        ? await setFirestoreDocumentAdmin(collection, docId, payload)
        : await patchFirestoreDocumentAdmin(collection, docId, payload);
    if (ok) {
      invalidateAffectedPublicCaches(collection);
      scheduleResultSnapshotPrewarmIfPublished(collection, docId, rawData);
    }

    return NextResponse.json({ success: ok }, { status: ok ? 200 : 502, headers: cors });
  } catch {
    return NextResponse.json(
      { success: false, error: 'Workspace mutation failed.' },
      { status: 500, headers: cors }
    );
  }
}

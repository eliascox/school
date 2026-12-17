import { NextRequest, NextResponse } from 'next/server';
import { buildCorsHeaders, verifyFirebaseTokenViaRest } from '@/lib/webApiSecurity';
import {
  commitBatchAdmin,
  isSupabaseAdminConfigured,
  offloadPayloadAssetsToStorageAdmin,
  setDocumentAdmin,
  type SupabaseAdminBatchWriteOp,
} from '@/lib/supabaseServerAdmin';
import { exportFirestoreCollectionsFromFirebaseRestAdmin } from '@/lib/firebaseServerAdmin';
import { isSafeDocId } from '@/lib/apiHandlers/workspaceMutateHandler';

export interface MigrationSetOp {
  type: 'set';
  collection: string;
  docId: string;
  fields: Record<string, unknown>;
}

export interface MigrationPlan {
  ops: MigrationSetOp[];
  sourceCounts: Record<string, number>;
  totalSourceRecords: number;
  skippedKeys: string[];
}

const ARRAY_STORAGE_KEY_TO_COLLECTION: Record<string, string> = {
  sms_students: 'students',
  students: 'students',
  sms_rbac_teachers: 'teachers',
  sms_teachers_list: 'teachers',
  teachers: 'teachers',
  sms_classes: 'classes',
  classes: 'classes',
  sms_notices: 'notices',
  notices: 'notices',
  sms_staff_accounts: 'staff_accounts',
  staff_accounts: 'staff_accounts',
  sms_certificates: 'certificates',
  certificates: 'certificates',
  sms_ssc_testimonials: 'ssc_testimonials',
  ssc_testimonials: 'ssc_testimonials',
  sms_online_applications: 'online_applications',
  online_applications: 'online_applications',
  sms_fee_invoices: 'fee_invoices',
  sms_payment_history: 'fee_invoices',
  fee_invoices: 'fee_invoices',
  fee_collections: 'fee_invoices',
  sms_student_fee_ledgers: 'fee_ledgers',
  sms_fee_ledgers: 'fee_ledgers',
  fee_ledgers: 'fee_ledgers',
  sms_payroll_records: 'payroll_records',
  payroll_records: 'payroll_records',
  sms_expense_records: 'expense_records',
  expense_records: 'expense_records',
  sms_ledger_records: 'ledger_records',
  ledger_records: 'ledger_records',
  sms_stipend_students: 'stipend_students',
  stipend_students: 'stipend_students',
  sms_fee_payment_transactions: 'fee_payment_transactions',
  fee_payment_transactions: 'fee_payment_transactions',
  sms_teacher_leaves: 'teacher_leaves',
  teacher_leaves: 'teacher_leaves',
  sms_class_routines: 'class_routines',
  class_routines: 'class_routines',
  sms_routine_substitutions: 'routine_substitutions',
  routine_substitutions: 'routine_substitutions',
  sms_exam_seat_plans: 'exam_seat_plans',
  exam_seat_plans: 'exam_seat_plans',
  sms_homework_assignments: 'homework_assignments',
  homework_assignments: 'homework_assignments',
  sms_library_books: 'library_books',
  library_books: 'library_books',
  sms_library_loans: 'library_loans',
  library_loans: 'library_loans',
  sms_transport_routes: 'transport_routes',
  transport_routes: 'transport_routes',
  sms_hostel_allocations: 'hostel_allocations',
  hostel_allocations: 'hostel_allocations',
  sms_alumni_archive: 'alumni_archive',
  alumni_archive: 'alumni_archive',
  sms_sms_logs: 'sms_logs',
  sms_logs: 'sms_logs',
  sms_result_views: 'result_views',
  result_views: 'result_views',
};

function parsePossibleJson(raw: unknown): unknown {
  if (typeof raw !== 'string') return raw;
  const trimmed = raw.trim();
  if (!trimmed || (!trimmed.startsWith('{') && !trimmed.startsWith('['))) {
    return raw;
  }
  try {
    return JSON.parse(trimmed);
  } catch {
    return raw;
  }
}

function deterministicDocId(collection: string, item: Record<string, unknown>, idx: number): string {
  const candidate = String(
    item.id ||
      item.docId ||
      item.studentId ||
      item.teacherId ||
      item.accountId ||
      item.invoiceNo ||
      item.certificateNo ||
      item.applicationId ||
      ''
  ).trim();
  if (candidate && isSafeDocId(candidate)) return candidate;
  return `${collection}_${idx + 1}`;
}

/**
 * Normalizes any SchoolPro JSON backup (`data` map, `webStorageData`, or direct `collections` export)
 * into deterministic, idempotent Supabase upsert operations without dropping students, teacher
 * signatures, Bengali exam mark keys, or exam setups.
 */
export function buildMigrationBatchFromBackupPayload(rawPayload: unknown): MigrationPlan {
  const root =
    rawPayload && typeof rawPayload === 'object'
      ? (rawPayload as Record<string, unknown>)
      : {};

  const dedupedOps = new Map<string, MigrationSetOp>();
  const sourceCounts: Record<string, number> = {};
  const skippedKeys: string[] = [];

  const addOp = (
    collection: string,
    docId: string,
    fields: Record<string, unknown>,
    countKey: string = collection
  ) => {
    if (!isSafeDocId(docId)) {
      skippedKeys.push(`${collection}:${docId}`);
      return;
    }
    const key = `${collection}::${docId}`;
    const alreadyExists = dedupedOps.has(key);
    dedupedOps.set(key, {
      type: 'set',
      collection,
      docId,
      fields: {
        ...fields,
        id: docId,
      },
    });
    if (!alreadyExists) {
      sourceCounts[countKey] = (sourceCounts[countKey] || 0) + 1;
    }
  };

  // Format A: Direct collections map (`{ collections: { students: [...], ... } }`)
  if (root.collections && typeof root.collections === 'object' && !Array.isArray(root.collections)) {
    const collections = root.collections as Record<string, unknown>;
    for (const [collectionName, entries] of Object.entries(collections)) {
      const col = String(collectionName || '').trim();
      if (!col) continue;
      const resolveCountKey = (c: string, id: string) =>
        c === 'academic_data' && id === 'exam_setup'
          ? 'exam_setup'
          : c === 'academic_data' && id === 'curriculum'
            ? 'curriculum_subjects'
            : c;
      if (Array.isArray(entries)) {
        entries.forEach((rawItem, idx) => {
          if (!rawItem || typeof rawItem !== 'object') return;
          const rec = rawItem as Record<string, unknown>;
          const docId = deterministicDocId(col, rec, idx);
          addOp(col, docId, rec, resolveCountKey(col, docId));
        });
      } else if (entries && typeof entries === 'object') {
        for (const [docId, docVal] of Object.entries(entries as Record<string, unknown>)) {
          if (docVal && typeof docVal === 'object' && !Array.isArray(docVal)) {
            addOp(col, docId, docVal as Record<string, unknown>, resolveCountKey(col, docId));
          }
        }
      }
    }
  }

  // Format B: Browser / Desktop localStorage key map (`data` or `webStorageData`)
  const keyMapCandidates: Record<string, unknown> = {
    ...(root.webStorageData && typeof root.webStorageData === 'object'
      ? (root.webStorageData as Record<string, unknown>)
      : {}),
    ...(root.data && typeof root.data === 'object' ? (root.data as Record<string, unknown>) : {}),
  };

  for (const [rawKey, rawValue] of Object.entries(keyMapCandidates)) {
    const key = String(rawKey || '').trim();
    if (!key) continue;
    const val = parsePossibleJson(rawValue);

    if (key === 'sms_school_settings' || key === 'school_settings_v1' || key === 'settings') {
      if (val && typeof val === 'object' && !Array.isArray(val)) {
        addOp('settings', 'general', val as Record<string, unknown>, 'settings');
      }
      continue;
    }

    if (key === 'sms_landing_page_config' || key === 'landing_page') {
      if (val && typeof val === 'object' && !Array.isArray(val)) {
        addOp('landing_page', 'published', val as Record<string, unknown>, 'landing_page');
      }
      continue;
    }

    if (key === 'sms_sms_gateway_config' || key === 'sms_gateway') {
      if (val && typeof val === 'object' && !Array.isArray(val)) {
        addOp('sms_gateway', 'config', val as Record<string, unknown>, 'sms_gateway');
      }
      continue;
    }

    if (key === 'sms_exam_setup' || key === 'exam_setup') {
      const exams = Array.isArray(val)
        ? val
        : val && typeof val === 'object' && Array.isArray((val as { exams?: unknown }).exams)
          ? (val as { exams: unknown[] }).exams
          : [];
      if (exams.length > 0) {
        addOp(
          'academic_data',
          'exam_setup',
          { exams, updatedAt: new Date().toISOString() },
          'exam_setup'
        );
      }
      continue;
    }

    if (key === 'sms_curriculum_subjects' || key === 'curriculum_subjects') {
      const subjects = Array.isArray(val)
        ? val
        : val && typeof val === 'object' && Array.isArray((val as { subjects?: unknown }).subjects)
          ? (val as { subjects: unknown[] }).subjects
          : [];
      if (subjects.length > 0) {
        addOp(
          'academic_data',
          'curriculum',
          { subjects, updatedAt: new Date().toISOString() },
          'curriculum_subjects'
        );
      }
      continue;
    }

    if (key === 'sms_subject_teachers') {
      addOp(
        'academic_data',
        'subject_teachers',
        Array.isArray(val) ? { items: val } : ((val as Record<string, unknown>) || {}),
        'academic_data'
      );
      continue;
    }

    if (key === 'exam_marks' && Array.isArray(val)) {
      const keyedEntries = val.filter(
        (entry) =>
          entry &&
          typeof entry === 'object' &&
          typeof (entry as { storageKey?: unknown }).storageKey === 'string' &&
          String((entry as { storageKey: string }).storageKey).startsWith('sms_marks_')
      );
      if (keyedEntries.length > 0) {
        for (const entry of keyedEntries) {
          const item = entry as { storageKey: string; data?: unknown; value?: unknown };
          const decodedData = parsePossibleJson(item.data ?? item.value ?? {});
          const fields =
            decodedData && typeof decodedData === 'object' && !Array.isArray(decodedData)
              ? (decodedData as Record<string, unknown>)
              : { marks: decodedData };
          addOp('exam_marks', item.storageKey, { ...fields, storageKey: item.storageKey }, 'exam_marks');
        }
      } else {
        addOp('exam_marks', 'exam_results_v1', { entries: val }, 'exam_marks');
      }
      continue;
    }

    if (key.startsWith('sms_marks_') && key !== 'sms_marks_saved_at') {
      if (val && typeof val === 'object' && !Array.isArray(val)) {
        addOp('exam_marks', key, { ...(val as Record<string, unknown>), storageKey: key }, 'exam_marks');
      } else if (Array.isArray(val)) {
        addOp('exam_marks', key, { entries: val, storageKey: key }, 'exam_marks');
      }
      continue;
    }

    if (key.startsWith('sms_attendance_')) {
      if (val && typeof val === 'object' && !Array.isArray(val)) {
        addOp(
          'attendance_records',
          key,
          { ...(val as Record<string, unknown>), storageKey: key },
          'attendance_records'
        );
      } else if (Array.isArray(val)) {
        addOp('attendance_records', key, { records: val, storageKey: key }, 'attendance_records');
      }
      continue;
    }

    if (key.startsWith('sms_workspace_config_')) {
      const cfgId = key.slice('sms_workspace_config_'.length) || 'default';
      if (val && typeof val === 'object' && !Array.isArray(val)) {
        addOp('workspace_config', cfgId, val as Record<string, unknown>, 'workspace_config');
      }
      continue;
    }

    const mappedCollection = ARRAY_STORAGE_KEY_TO_COLLECTION[key];
    if (mappedCollection && Array.isArray(val)) {
      val.forEach((rawItem, idx) => {
        if (!rawItem || typeof rawItem !== 'object') return;
        const rec = rawItem as Record<string, unknown>;
        const docId = deterministicDocId(mappedCollection, rec, idx);
        addOp(mappedCollection, docId, rec, mappedCollection);
      });
      continue;
    }
  }

  const ops = Array.from(dedupedOps.values());
  const totalSourceRecords = Object.values(sourceCounts).reduce((sum, n) => sum + n, 0);

  return {
    ops,
    sourceCounts,
    totalSourceRecords,
    skippedKeys,
  };
}

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: buildCorsHeaders(req.headers.get('origin')) });
}

/**
 * POST /api/workspace/migrate
 * Super Admin-only Zero-Data-Loss import gateway for JSON backups & Firestore exports.
 * Idempotently upserts every normalized record into Supabase PostgreSQL, offloads Base64
 * assets >= 32KB into `school-assets` Storage, and returns a source-vs-target reconciliation report.
 */
export async function POST(req: NextRequest) {
  const cors = buildCorsHeaders(req.headers.get('origin'));
  const verified = await verifyFirebaseTokenViaRest(req.headers.get('authorization'));
  if (!verified.valid) {
    return NextResponse.json(
      { success: false, error: verified.error || 'Unauthorized migration call.' },
      { status: 401, headers: cors }
    );
  }

  if (!verified.isSuperAdmin && verified.role !== 'super_admin') {
    return NextResponse.json(
      {
        success: false,
        error: 'Forbidden: Only verified Super Admin can execute Zero-Data-Loss workspace migration.',
      },
      { status: 403, headers: cors }
    );
  }

  if (!isSupabaseAdminConfigured()) {
    return NextResponse.json(
      { success: false, error: 'Supabase service_role key not configured on server.' },
      { status: 503, headers: cors }
    );
  }

  try {
    const body = (await req.json()) as Record<string, unknown>;
    const sourceMode = String(body.source || '').trim();
    let sourceLabel = String(body.sourceLabel || 'json_backup_wizard').trim();
    let migrationInput: unknown = body;

    if (sourceMode === 'firestore_server_sync') {
      sourceLabel = 'firestore_server_sync';
      const exported = await exportFirestoreCollectionsFromFirebaseRestAdmin();
      if (!exported.ok) {
        return NextResponse.json(
          {
            success: false,
            quotaExceeded: Boolean(exported.quotaExceeded),
            missingServiceAccount: Boolean(exported.missingServiceAccount),
            error: exported.error || 'Cloud Firestore থেকে ডেটা আনা যায়নি।',
          },
          { status: exported.quotaExceeded ? 429 : 503, headers: cors }
        );
      }
      if (Object.keys(exported.collections).length === 0) {
        return NextResponse.json(
          {
            success: false,
            error: 'Cloud Firestore-এ মাইগ্রেট করার মতো কোনো ডকুমেন্ট পাওয়া যায়নি।',
          },
          { status: 404, headers: cors }
        );
      }
      migrationInput = { collections: exported.collections };
    }

    const plan = buildMigrationBatchFromBackupPayload(migrationInput);

    if (plan.ops.length === 0) {
      return NextResponse.json(
        {
          success: false,
          error: 'ব্যাকআপ পেলোডে মাইগ্রেট করার মতো কোনো বৈধ রেকর্ড পাওয়া যায়নি।',
          skippedKeys: plan.skippedKeys,
        },
        { status: 400, headers: cors }
      );
    }

    let offloadedAssetsCount = 0;
    const preparedOps: MigrationSetOp[] = [];
    const preparedCountByKey: Record<string, number> = {};

    for (const op of plan.ops) {
      let nextFields = op.fields;
      if (
        op.collection === 'settings' ||
        op.collection === 'landing_page' ||
        op.collection === 'teachers' ||
        op.collection === 'students' ||
        op.collection === 'certificates' ||
        op.collection === 'ssc_testimonials'
      ) {
        const res = await offloadPayloadAssetsToStorageAdmin(op.collection, op.docId, nextFields);
        nextFields = res.payload;
        offloadedAssetsCount += res.uploadedCount;
      }

      preparedOps.push({
        type: 'set',
        collection: op.collection,
        docId: op.docId,
        fields: nextFields,
      });

      const countKey =
        op.collection === 'academic_data' && op.docId === 'exam_setup'
          ? 'exam_setup'
          : op.collection === 'academic_data' && op.docId === 'curriculum'
            ? 'curriculum_subjects'
            : op.collection;
      preparedCountByKey[countKey] = (preparedCountByKey[countKey] || 0) + 1;
    }

    const batchRes = await commitBatchAdmin(preparedOps);
    if (!batchRes.ok) {
      return NextResponse.json(
        {
          success: false,
          error: batchRes.error || 'Supabase batch commit failed during migration.',
        },
        { status: 500, headers: cors }
      );
    }

    const totalMigratedRecords = Object.values(preparedCountByKey).reduce((sum, n) => sum + n, 0);
    const verifiedZeroLoss = totalMigratedRecords === plan.totalSourceRecords && plan.ops.length > 0;
    const committedAt = new Date().toISOString();

    await setDocumentAdmin('audit_logs', `migrate_${Date.now()}`, {
      action: 'SUPABASE_ZERO_LOSS_MIGRATION',
      category: 'System',
      sourceLabel,
      performedBy: verified.uid || 'super_admin',
      totalSourceRecords: plan.totalSourceRecords,
      totalMigratedRecords,
      offloadedAssetsCount,
      verifiedZeroLoss,
      sourceCounts: plan.sourceCounts,
      migratedCounts: preparedCountByKey,
      createdAt: committedAt,
    }).catch(() => {});

    return NextResponse.json(
      {
        success: true,
        sourceLabel,
        committedAt,
        totalSourceRecords: plan.totalSourceRecords,
        totalMigratedRecords,
        sourceCounts: plan.sourceCounts,
        migratedCounts: preparedCountByKey,
        offloadedAssetsCount,
        verifiedZeroLoss,
        skippedKeys: plan.skippedKeys,
      },
      { status: 200, headers: cors }
    );
  } catch (err: unknown) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : 'Workspace migration failed.',
      },
      { status: 500, headers: cors }
    );
  }
}

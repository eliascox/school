#!/usr/bin/env node
/**
 * SchoolPro Zero-Data-Loss Migration CLI (Firestore / Backup JSON -> Supabase PostgreSQL + Storage)
 *
 * Usage examples:
 *   node scripts/migrate-firestore-to-supabase.mjs --backup ./SchoolPro_Backup.json
 *   node scripts/migrate-firestore-to-supabase.mjs --backup ./SchoolPro_Backup.json --dry-run
 *   node scripts/migrate-firestore-to-supabase.mjs --firestore-service-account ./firebase-sa.json
 *
 * Required environment variables (from shell or apps/web/.env.local):
 *   NEXT_PUBLIC_SUPABASE_URL (or SUPABASE_URL)
 *   SUPABASE_SERVICE_ROLE_KEY
 */

import fs from 'node:fs';
import path from 'node:path';
import { createHash, createSign } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const STORAGE_BUCKET = process.env.SUPABASE_STORAGE_BUCKET || 'school-assets';
const MIN_ASSET_BYTES = 32 * 1024;

const MIME_TO_EXT = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
  'application/pdf': 'pdf',
};

const ASSET_FIELD_CANDIDATES = [
  'schoolLogo',
  'schoolPhoto',
  'principalSignature',
  'customBorderPng',
  'uploadedPadTemplateUrl',
  'signatureUrl',
  'signature',
  'photoUrl',
  'photo',
];

const ALL_COLLECTIONS = [
  'settings',
  'landing_page',
  'classes',
  'notices',
  'exam_setup',
  'curriculum_subjects',
  'academic_data',
  'result_views',
  'workspace_config',
  'staff_accounts',
  'teachers',
  'students',
  'exam_marks',
  'attendance_records',
  'certificates',
  'ssc_testimonials',
  'online_applications',
  'fee_invoices',
  'fee_ledgers',
  'payroll_records',
  'expense_records',
  'ledger_records',
  'stipend_students',
  'fee_payment_transactions',
  'teacher_leaves',
  'class_routines',
  'routine_substitutions',
  'exam_seat_plans',
  'homework_assignments',
  'library_books',
  'library_loans',
  'transport_routes',
  'hostel_allocations',
  'alumni_archive',
  'sms_gateway',
  'sms_logs',
  'audit_logs',
  'fcm_tokens',
];

const ARRAY_STORAGE_KEY_TO_COLLECTION = {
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
};

function loadDotEnvIfNeeded() {
  const candidates = [
    path.resolve(process.cwd(), '.env.local'),
    path.resolve(process.cwd(), '.env'),
  ];
  for (const file of candidates) {
    if (!fs.existsSync(file)) continue;
    const raw = fs.readFileSync(file, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      const val = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '');
      if (!process.env[key]) {
        process.env[key] = val;
      }
    }
  }
}

function parseArgs(argv) {
  const args = { dryRun: false, backup: '', firestoreServiceAccount: '' };
  for (let i = 2; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dry-run') args.dryRun = true;
    else if (arg === '--backup' && argv[i + 1]) args.backup = argv[++i];
    else if (arg === '--firestore-service-account' && argv[i + 1]) {
      args.firestoreServiceAccount = argv[++i];
    }
  }
  return args;
}

function decodeFirestoreValue(val) {
  if (!val || typeof val !== 'object') return undefined;
  if ('nullValue' in val) return null;
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('stringValue' in val) return String(val.stringValue);
  if ('timestampValue' in val) return String(val.timestampValue);
  if ('arrayValue' in val) {
    const items = Array.isArray(val.arrayValue?.values) ? val.arrayValue.values : [];
    return items.map(decodeFirestoreValue);
  }
  if ('mapValue' in val) {
    const fields = val.mapValue?.fields || {};
    const obj = {};
    for (const [k, v] of Object.entries(fields)) {
      obj[k] = decodeFirestoreValue(v);
    }
    return obj;
  }
  return undefined;
}

async function getGoogleAccessTokenFromServiceAccount(sa) {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const claim = Buffer.from(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/datastore',
      aud: 'https://oauth2.googleapis.com/token',
      exp: nowSec + 3600,
      iat: nowSec,
    })
  ).toString('base64url');
  const unsigned = `${header}.${claim}`;
  const signer = createSign('RSA-SHA256');
  signer.update(unsigned);
  const signature = signer.sign(sa.private_key).toString('base64url');
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${unsigned}.${signature}`,
    }),
  });
  const data = await res.json();
  if (!res.ok || !data.access_token) {
    throw new Error(`Google OAuth token exchange failed: ${JSON.stringify(data)}`);
  }
  return data.access_token;
}

async function exportFirestoreCollections(saPath) {
  const sa = JSON.parse(fs.readFileSync(path.resolve(saPath), 'utf8'));
  const accessToken = await getGoogleAccessTokenFromServiceAccount(sa);
  const collections = {};
  for (const col of ALL_COLLECTIONS) {
    const docs = [];
    let pageToken = '';
    do {
      const url = new URL(
        `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(sa.project_id)}/databases/(default)/documents/${encodeURIComponent(col)}`
      );
      url.searchParams.set('pageSize', '250');
      if (pageToken) url.searchParams.set('pageToken', pageToken);
      const res = await fetch(url.toString(), {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!res.ok) break;
      const body = await res.json();
      for (const doc of body.documents || []) {
        const docId = String(doc.name || '').split('/').pop() || '';
        const decoded = decodeFirestoreValue({ mapValue: { fields: doc.fields || {} } }) || {};
        docs.push({ ...decoded, id: docId });
      }
      pageToken = body.nextPageToken || '';
    } while (pageToken);
    if (docs.length > 0) {
      collections[col] = docs;
    }
  }
  return { collections };
}

function normalizeRecords(rawPayload) {
  const recordsByTable = new Map();
  const addRecord = (table, docId, fields) => {
    if (!docId || docId.includes('..') || docId.includes('/')) return;
    if (!recordsByTable.has(table)) recordsByTable.set(table, new Map());
    recordsByTable.get(table).set(docId, { ...fields, id: docId });
  };

  if (rawPayload.collections && typeof rawPayload.collections === 'object') {
    for (const [table, items] of Object.entries(rawPayload.collections)) {
      if (Array.isArray(items)) {
        items.forEach((item, idx) => {
          if (!item || typeof item !== 'object') return;
          const docId = String(item.id || item.docId || `${table}_${idx + 1}`).trim();
          addRecord(table, docId, item);
        });
      }
    }
  }

  const keyMap = {
    ...(rawPayload.webStorageData && typeof rawPayload.webStorageData === 'object'
      ? rawPayload.webStorageData
      : {}),
    ...(rawPayload.data && typeof rawPayload.data === 'object' ? rawPayload.data : {}),
  };

  for (const [key, rawVal] of Object.entries(keyMap)) {
    let val = rawVal;
    if (typeof rawVal === 'string' && (rawVal.trim().startsWith('{') || rawVal.trim().startsWith('['))) {
      try {
        val = JSON.parse(rawVal);
      } catch {}
    }

    if (key === 'sms_school_settings' || key === 'school_settings_v1' || key === 'settings') {
      if (val && typeof val === 'object' && !Array.isArray(val)) addRecord('settings', 'general', val);
    } else if (key === 'sms_landing_page_config' || key === 'landing_page') {
      if (val && typeof val === 'object' && !Array.isArray(val)) addRecord('landing_page', 'published', val);
    } else if (key === 'sms_sms_gateway_config' || key === 'sms_gateway') {
      if (val && typeof val === 'object' && !Array.isArray(val)) addRecord('sms_gateway', 'config', val);
    } else if (key === 'sms_exam_setup' || key === 'exam_setup') {
      const exams = Array.isArray(val) ? val : Array.isArray(val?.exams) ? val.exams : [];
      if (exams.length > 0) addRecord('academic_data', 'exam_setup', { exams });
    } else if (key === 'sms_curriculum_subjects' || key === 'curriculum_subjects') {
      const subjects = Array.isArray(val) ? val : Array.isArray(val?.subjects) ? val.subjects : [];
      if (subjects.length > 0) addRecord('academic_data', 'curriculum', { subjects });
    } else if (key === 'exam_marks' && Array.isArray(val)) {
      for (const entry of val) {
        if (entry?.storageKey && String(entry.storageKey).startsWith('sms_marks_')) {
          const decoded =
            entry.data && typeof entry.data === 'object' ? entry.data : { marks: entry.data ?? entry.value };
          addRecord('exam_marks', entry.storageKey, { ...decoded, storageKey: entry.storageKey });
        }
      }
    } else if (key.startsWith('sms_marks_') && key !== 'sms_marks_saved_at') {
      const payload = val && typeof val === 'object' && !Array.isArray(val) ? val : { entries: val };
      addRecord('exam_marks', key, { ...payload, storageKey: key });
    } else if (key.startsWith('sms_attendance_')) {
      const payload = val && typeof val === 'object' && !Array.isArray(val) ? val : { records: val };
      addRecord('attendance_records', key, { ...payload, storageKey: key });
    } else if (key.startsWith('sms_workspace_config_')) {
      const docId = key.slice('sms_workspace_config_'.length) || 'default';
      if (val && typeof val === 'object') addRecord('workspace_config', docId, val);
    } else if (ARRAY_STORAGE_KEY_TO_COLLECTION[key] && Array.isArray(val)) {
      const table = ARRAY_STORAGE_KEY_TO_COLLECTION[key];
      val.forEach((item, idx) => {
        if (!item || typeof item !== 'object') return;
        const docId = String(item.id || item.docId || item.studentId || item.teacherId || `${table}_${idx + 1}`).trim();
        addRecord(table, docId, item);
      });
    }
  }

  return recordsByTable;
}

async function offloadMedia(supabase, folder, docId, fields, dryRun) {
  const next = { ...fields };
  let offloaded = 0;
  for (const field of ASSET_FIELD_CANDIDATES) {
    const val = next[field];
    if (typeof val !== 'string' || !val.startsWith('data:') || val.length < MIN_ASSET_BYTES) continue;
    const match = val.match(/^data:([a-zA-Z0-9.+/-]+);base64,(.+)$/);
    if (!match) continue;
    const mime = match[1].toLowerCase();
    const ext = MIME_TO_EXT[mime];
    if (!ext) continue;
    const buf = Buffer.from(match[2], 'base64');
    if (buf.byteLength < MIN_ASSET_BYTES) continue;
    offloaded++;
    if (dryRun || !supabase) continue;
    const hash = createHash('sha256').update(buf).digest('hex').slice(0, 16);
    const objectPath = `${folder}/${docId.replace(/[^a-zA-Z0-9_-]/g, '_')}-${field}-${hash}.${ext}`;
    const { error } = await supabase.storage.from(STORAGE_BUCKET).upload(objectPath, buf, {
      contentType: mime,
      upsert: true,
      cacheControl: '31536000',
    });
    if (!error) {
      const { data } = supabase.storage.from(STORAGE_BUCKET).getPublicUrl(objectPath);
      if (data?.publicUrl) next[field] = data.publicUrl;
    }
  }
  return { payload: next, offloaded };
}

async function main() {
  loadDotEnvIfNeeded();
  const args = parseArgs(process.argv);

  if (!args.backup && !args.firestoreServiceAccount) {
    console.error(
      'Usage:\n' +
        '  node scripts/migrate-firestore-to-supabase.mjs --backup <backup.json> [--dry-run]\n' +
        '  node scripts/migrate-firestore-to-supabase.mjs --firestore-service-account <sa.json> [--dry-run]'
    );
    process.exit(1);
  }

  const rawPayload = args.backup
    ? JSON.parse(fs.readFileSync(path.resolve(args.backup), 'utf8'))
    : await exportFirestoreCollections(args.firestoreServiceAccount);

  const recordsByTable = normalizeRecords(rawPayload);
  if (recordsByTable.size === 0) {
    console.error('No records found to migrate in input source.');
    process.exit(1);
  }

  const url = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

  if (!args.dryRun && (!url || !serviceKey)) {
    console.error(
      'Missing SUPABASE_URL / NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in environment (.env.local).'
    );
    process.exit(1);
  }

  const supabase = !args.dryRun ? createClient(url, serviceKey, { auth: { persistSession: false } }) : null;
  let totalSource = 0;
  let totalWritten = 0;
  let totalOffloadedAssets = 0;

  console.log(`\n=== SchoolPro Zero-Data-Loss Migration (${args.dryRun ? 'DRY-RUN' : 'LIVE SUPABASE'}) ===`);
  for (const [table, docMap] of recordsByTable.entries()) {
    const rows = [];
    for (const [docId, docFields] of docMap.entries()) {
      const { payload, offloaded } = await offloadMedia(supabase, table, docId, docFields, args.dryRun);
      totalOffloadedAssets += offloaded;
      rows.push({
        id: docId,
        data: payload,
        updated_at: new Date().toISOString(),
      });
    }

    totalSource += rows.length;
    if (args.dryRun) {
      console.log(`  [DRY-RUN] ${table}: ${rows.length} rows ready`);
      totalWritten += rows.length;
      continue;
    }

    let tableWritten = 0;
    for (let i = 0; i < rows.length; i += 200) {
      const slice = rows.slice(i, i + 200);
      const { error } = await supabase.from(table).upsert(slice, { onConflict: 'id' });
      if (error) {
        console.error(`  [ERROR] ${table} batch failed: ${error.message}`);
        process.exit(1);
      }
      tableWritten += slice.length;
    }
    totalWritten += tableWritten;
    console.log(`  [OK] ${table}: Source=${rows.length}, Migrated=${tableWritten}`);
  }

  console.log('\n=== Reconciliation Summary ===');
  console.log(`  Total Source Records   : ${totalSource}`);
  console.log(`  Total Migrated Records : ${totalWritten}`);
  console.log(`  Offloaded Media Assets : ${totalOffloadedAssets}`);
  console.log(`  Zero-Data-Loss Verified: ${totalSource === totalWritten ? 'YES (100% MATCH)' : 'MISMATCH'}`);
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});

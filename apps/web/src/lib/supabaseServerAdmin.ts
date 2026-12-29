import { createHash } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { DEFAULT_SUPABASE_STORAGE_BUCKET, DEFAULT_SUPABASE_URL } from './supabaseClient';
import { getStudentReligion } from './religionUtils';

export const ALLOWED_SUPABASE_TABLES = new Set([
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
  'otp_challenges',
  'sms_logs',
  'audit_logs',
  'fcm_tokens',
  'system_health',
] as const);

export type AllowedSupabaseTable =
  typeof ALLOWED_SUPABASE_TABLES extends Set<infer T> ? T : never;

export function resolveTableName(collection: string): AllowedSupabaseTable {
  const raw = String(collection || '').trim();
  const mapped = raw === '_system_health' ? 'system_health' : raw;
  if (!ALLOWED_SUPABASE_TABLES.has(mapped as AllowedSupabaseTable)) {
    throw new Error(`Unsupported or unauthorized Supabase table: ${raw}`);
  }
  return mapped as AllowedSupabaseTable;
}

const BN_TO_EN_DIGITS: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

export function normalizeDigitsToAscii(val: unknown): string {
  const s = String(val ?? '')
    .trim()
    .replace(/[০-৯]/g, (d) => BN_TO_EN_DIGITS[d] || d);
  return s.replace(/^0+(\d)/, '$1');
}

export function normalizeBdMobileDigits(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  const digits = String(raw)
    .replace(/[০-৯]/g, (ch) => BN_TO_EN_DIGITS[ch] || ch)
    .replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('880') && digits.length === 13) return digits.slice(2);
  if (digits.startsWith('88') && digits.length === 13) return digits.slice(2);
  if (digits.length === 10 && digits.startsWith('1')) return `0${digits}`;
  return digits;
}

export function normalizeSchoolGradeKey(raw: unknown, rawBn?: unknown): string {
  const combined = `${String(raw ?? '')} ${String(rawBn ?? '')}`.trim().toLowerCase();
  if (!combined) return '';
  if (combined.includes('10') || combined.includes('১০') || combined.includes('দশম') || combined.includes('ten') || combined.includes('ssc')) return '10th';
  if (combined.includes('9') || combined.includes('৯') || combined.includes('নবম') || combined.includes('nine')) return '9th';
  if (combined.includes('8') || combined.includes('৮') || combined.includes('অষ্টম') || combined.includes('eight')) return '8th';
  if (combined.includes('7') || combined.includes('৭') || combined.includes('সপ্তম') || combined.includes('seven')) return '7th';
  if (combined.includes('6') || combined.includes('৬') || combined.includes('ষষ্ঠ') || combined.includes('six')) return '6th';
  return String(raw ?? '').trim().toLowerCase();
}

export function normalizeSchoolGroupKey(raw: unknown): string {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s || s === 'all' || s === 'general' || s === 'সাধারণ') return 'general';
  if (s.includes('sci') || s.includes('বিজ্ঞান')) return 'science';
  if (s.includes('hum') || s.includes('arts') || s.includes('মানবিক')) return 'humanities';
  if (s.includes('bus') || s.includes('com') || s.includes('ব্যবস')) return 'business';
  return s;
}

export function normalizeSchoolSection(section?: unknown, branch?: unknown): string {
  const raw = String(section || branch || 'A').trim();
  if (!raw) return 'A';
  return raw.toUpperCase();
}

export function detectGenderBucket(raw: unknown): 'girls' | 'boys' | '' {
  const g = String(raw ?? '').trim().toLowerCase();
  if (!g) return '';
  if (
    g.includes('fem') ||
    g.includes('girl') ||
    g.includes('মহিলা') ||
    g.includes('ছাত্রী') ||
    g.includes('মেয়ে') ||
    g.includes('মেয়ে') ||
    g.includes('নারী')
  ) {
    return 'girls';
  }
  return 'boys';
}

export interface ParsedMarkStorageKeyMeta {
  storageKey: string;
  examTitle: string;
  gradeKey: string;
  sectionNorm: string;
  groupKey: string;
  subjectName: string;
}

export function parseMarkStorageKeyMeta(rawKey: string): ParsedMarkStorageKeyMeta {
  let decoded = String(rawKey || '').trim();
  if (decoded.includes('%')) {
    try {
      decoded = decodeURIComponent(decoded);
    } catch {
      // Keep original string if malformed percent sequence
    }
  }
  const withoutPrefix = decoded.startsWith('sms_marks_')
    ? decoded.slice('sms_marks_'.length)
    : decoded;

  const gradeMatch = withoutPrefix.match(/_(6th|7th|8th|9th|10th)_/i);
  if (!gradeMatch || gradeMatch.index === undefined) {
    return {
      storageKey: decoded,
      examTitle: '',
      gradeKey: '',
      sectionNorm: '',
      groupKey: 'general',
      subjectName: '',
    };
  }

  const examTitle = withoutPrefix.slice(0, gradeMatch.index).trim();
  const gradeKey = normalizeSchoolGradeKey(gradeMatch[1]);
  const rest = withoutPrefix.slice(gradeMatch.index + gradeMatch[0].length);
  const parts = rest.split('_');
  const rawSection = parts[0] || '';
  const rawGroup = parts[1] || '';
  const subjectName = parts.slice(2).join('_').trim();

  return {
    storageKey: decoded,
    examTitle,
    gradeKey,
    sectionNorm: rawSection ? rawSection.trim().toUpperCase() : '',
    groupKey: normalizeSchoolGroupKey(rawGroup || rawSection),
    subjectName,
  };
}

function parseAttendanceStorageKeyMeta(rawKey: string): {
  storageKey: string;
  gradeKey: string;
  sectionNorm: string;
  recordDate: string;
} {
  let decoded = String(rawKey || '').trim();
  if (decoded.includes('%')) {
    try {
      decoded = decodeURIComponent(decoded);
    } catch {}
  }
  const dateMatch = decoded.match(/(\d{4}-\d{2}-\d{2})/);
  const gradeMatch = decoded.match(/_(6th|7th|8th|9th|10th)_/i);
  let sectionNorm = '';
  if (gradeMatch && gradeMatch.index !== undefined) {
    const after = decoded.slice(gradeMatch.index + gradeMatch[0].length);
    sectionNorm = (after.split('_')[0] || '').trim().toUpperCase();
  }
  return {
    storageKey: decoded,
    gradeKey: gradeMatch ? normalizeSchoolGradeKey(gradeMatch[1]) : '',
    sectionNorm,
    recordDate: dateMatch ? dateMatch[1] : '',
  };
}

function toSafeIsoTimestamp(val: unknown): string | null {
  if (!val) return null;
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return val.toISOString();
  }
  if (typeof val === 'string' || typeof val === 'number') {
    const d = new Date(val);
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }
  return null;
}

function sanitizeJsonPayload(raw: Record<string, unknown>, docId: string): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw || {})) {
    if (v === undefined) continue;
    if (v instanceof Date) {
      clean[k] = v.toISOString();
    } else {
      clean[k] = v;
    }
  }
  if (!clean.id) clean.id = docId;
  return clean;
}

export function buildTableRowForUpsert(
  collection: string,
  docId: string,
  rawFields: Record<string, unknown>
): Record<string, unknown> {
  const table = resolveTableName(collection);
  const cleanId = String(docId || rawFields?.id || '').trim();
  if (!cleanId) {
    throw new Error(`Missing document ID for table ${table}`);
  }
  const data = sanitizeJsonPayload(rawFields || {}, cleanId);
  const baseRow: Record<string, unknown> = {
    id: cleanId,
    data,
    updated_at: new Date().toISOString(),
  };

  switch (table) {
    case 'students': {
      const gradeKey = normalizeSchoolGradeKey(data.grade, data.gradeBn);
      const is9or10 = gradeKey === '9th' || gradeKey === '10th';
      return {
        ...baseRow,
        roll_norm: normalizeDigitsToAscii(data.roll),
        grade_key: gradeKey,
        section_norm: normalizeSchoolSection(data.section, data.branch),
        group_key: is9or10 ? normalizeSchoolGroupKey(data.group) : 'general',
        gender_bucket: detectGenderBucket(data.gender),
        religion: getStudentReligion(data as { religion?: string; name?: string }),
        mobile_norm: normalizeBdMobileDigits(data.mobile || data.phone || data.guardianPhone),
        is_stipend: Boolean(data.isStipend),
        ...(data.studentUid
          ? { student_uid: String(data.studentUid).trim().toUpperCase().replace(/[^A-Z0-9]/g, '') }
          : {}),
      };
    }
    case 'teachers': {
      const cat = String(data.staffCategory || 'teacher').trim().toLowerCase();
      const rawHash = String(data.passwordHash || '').trim();
      const explicitClear = data.clearPasswordHash === true;
      delete data.clearPasswordHash;
      if (!rawHash && !explicitClear) {
        delete data.passwordHash;
      }
      const teacherRow: Record<string, unknown> = {
        ...baseRow,
        mobile_norm: normalizeBdMobileDigits(data.mobile || data.phone),
        email_lower: String(data.email || '').trim().toLowerCase(),
        status: String(data.status || 'active').trim().toLowerCase() || 'active',
        staff_category: cat === 'staff' ? 'staff' : 'teacher',
        signature_url: String(data.signatureUrl || data.signature || '').trim(),
        photo_url: String(data.photoUrl || data.photo || '').trim(),
      };
      if (rawHash || explicitClear) {
        teacherRow.password_hash = explicitClear ? '' : rawHash;
      }
      return teacherRow;
    }
    case 'staff_accounts': {
      return {
        ...baseRow,
        username_lower: String(data.username || '').trim().toLowerCase(),
        mobile_norm: normalizeBdMobileDigits(data.mobile || data.phone),
        email_lower: String(data.email || '').trim().toLowerCase(),
        role: String(data.role || 'admin').trim().toLowerCase(),
        active: data.active !== false,
        status: String(data.status || (data.active === false ? 'suspended' : 'active'))
          .trim()
          .toLowerCase(),
        password_hash: String(data.passwordHash || '').trim(),
        last_login_at: toSafeIsoTimestamp(data.lastLoginAt),
      };
    }
    case 'classes': {
      return {
        ...baseRow,
        code: String(data.code || data.grade || '').trim(),
        grade_number: Number(data.gradeNumber) || 99,
      };
    }
    case 'notices': {
      return {
        ...baseRow,
        is_pinned: Boolean(data.isPinned),
        published_at: toSafeIsoTimestamp(data.publishedAt || data.date) || new Date().toISOString(),
        category: String(data.category || 'general').trim(),
      };
    }
    case 'exam_setup': {
      return {
        ...baseRow,
        title: String(data.title || data.name || '').trim(),
        is_active: data.isActive !== false,
        is_default: Boolean(data.isDefault),
        is_published: Boolean(data.isPublished || data.resultPublished),
        publish_max_fail_count:
          typeof data.publishMaxFailCount === 'number' ? data.publishMaxFailCount : null,
        show_online_marksheet: Boolean(data.showOnlineMarksheet),
        special_considered_map:
          data.specialConsideredMap && typeof data.specialConsideredMap === 'object'
            ? data.specialConsideredMap
            : {},
      };
    }
    case 'curriculum_subjects': {
      return {
        ...baseRow,
        code: String(data.code || '').trim(),
        grade_key: normalizeSchoolGradeKey(data.grade || data.classCode),
        group_key: normalizeSchoolGroupKey(data.group),
      };
    }
    case 'exam_marks': {
      const storageKey = String(data.storageKey || cleanId).trim();
      const meta = parseMarkStorageKeyMeta(storageKey);
      const valueText =
        typeof data.value === 'string'
          ? data.value
          : Array.isArray(data.rows)
            ? JSON.stringify(data.rows)
            : '[]';
      let rowsJson: unknown[] = [];
      try {
        const parsed = JSON.parse(valueText);
        if (Array.isArray(parsed)) rowsJson = parsed;
      } catch {}
      data.storageKey = meta.storageKey;
      data.value = valueText;
      return {
        ...baseRow,
        storage_key: meta.storageKey,
        exam_title: String(data.examId || data.examTitle || meta.examTitle || '').trim(),
        grade_key: normalizeSchoolGradeKey(data.grade) || meta.gradeKey,
        section_norm: String(data.section || meta.sectionNorm || '').trim().toUpperCase(),
        group_key: meta.groupKey,
        subject_name: String(data.subject || meta.subjectName || '').trim(),
        value_text: valueText,
        rows_json: rowsJson,
        data,
      };
    }
    case 'attendance_records': {
      const storageKey = String(data.storageKey || cleanId).trim();
      const meta = parseAttendanceStorageKeyMeta(storageKey);
      const valueText =
        typeof data.value === 'string'
          ? data.value
          : data.records && typeof data.records === 'object'
            ? JSON.stringify(data.records)
            : '{}';
      data.storageKey = meta.storageKey;
      data.value = valueText;
      return {
        ...baseRow,
        storage_key: meta.storageKey,
        grade_key: normalizeSchoolGradeKey(data.grade) || meta.gradeKey,
        section_norm: String(data.section || meta.sectionNorm || '').trim().toUpperCase(),
        record_date: String(data.date || meta.recordDate || '').trim(),
        value_text: valueText,
        data,
      };
    }
    case 'certificates': {
      return {
        ...baseRow,
        student_id: String(data.studentId || '').trim(),
        verification_code_lower: String(data.verificationCode || '').trim().toLowerCase(),
        ref_no_lower: String(data.refNo || '').trim().toLowerCase(),
        cert_type: String(data.type || data.certType || '').trim(),
        status: String(data.status || 'active').trim().toLowerCase(),
      };
    }
    case 'ssc_testimonials': {
      return {
        ...baseRow,
        student_id: String(data.studentId || '').trim(),
        verification_code_lower: String(data.verificationCode || '').trim().toLowerCase(),
        ref_no_lower: String(data.refNo || '').trim().toLowerCase(),
      };
    }
    case 'online_applications': {
      return {
        ...baseRow,
        app_id_lower: String(data.appId || cleanId).trim().toLowerCase(),
        mobile_norm: normalizeBdMobileDigits(data.mobile || data.phone),
        applied_class: String(data.appliedClass || data.grade || '').trim(),
        status: String(data.status || 'pending').trim().toLowerCase(),
        applied_at: toSafeIsoTimestamp(data.appliedAt) || new Date().toISOString(),
      };
    }
    case 'fee_payment_transactions': {
      return {
        ...baseRow,
        student_id: String(data.studentId || '').trim(),
        receipt_id_lower: String(data.receiptId || '').trim().toLowerCase(),
        trx_id_lower: String(data.trxId || '').trim().toLowerCase(),
        status: String(data.status || 'pending').trim().toLowerCase(),
      };
    }
    case 'fee_invoices': {
      return {
        ...baseRow,
        student_id: String(data.studentId || '').trim(),
        status: String(data.status || '').trim().toLowerCase(),
        month_key: String(data.month || data.monthKey || '').trim(),
      };
    }
    case 'fee_ledgers': {
      return {
        ...baseRow,
        student_id: String(data.studentId || '').trim(),
      };
    }
    case 'payroll_records': {
      return {
        ...baseRow,
        teacher_id: String(data.teacherId || '').trim(),
        month_key: String(data.month || data.monthKey || '').trim(),
        status: String(data.status || '').trim().toLowerCase(),
      };
    }
    case 'expense_records': {
      return {
        ...baseRow,
        category: String(data.category || '').trim(),
        expense_date: String(data.date || data.expenseDate || '').trim(),
      };
    }
    case 'ledger_records': {
      return {
        ...baseRow,
        entry_type: String(data.type || data.entryType || '').trim(),
        entry_date: String(data.date || data.entryDate || '').trim(),
      };
    }
    case 'stipend_students': {
      return {
        ...baseRow,
        student_id: String(data.studentId || '').trim(),
        status: String(data.status || '').trim().toLowerCase(),
      };
    }
    case 'teacher_leaves': {
      return {
        ...baseRow,
        teacher_id: String(data.teacherId || '').trim(),
        status: String(data.status || 'pending').trim(),
      };
    }
    case 'class_routines': {
      return {
        ...baseRow,
        grade_key: normalizeSchoolGradeKey(data.grade || data.className),
        section_norm: normalizeSchoolSection(data.section, data.branch),
      };
    }
    case 'routine_substitutions': {
      return {
        ...baseRow,
        sub_date: String(data.date || '').trim(),
        teacher_id: String(data.proxyTeacherId || data.teacherId || '').trim(),
      };
    }
    case 'exam_seat_plans': {
      return {
        ...baseRow,
        exam_id: String(data.examId || '').trim(),
        student_id: String(data.studentId || '').trim(),
      };
    }
    case 'homework_assignments': {
      return {
        ...baseRow,
        grade_key: normalizeSchoolGradeKey(data.grade || data.className),
        section_norm: normalizeSchoolSection(data.section, data.branch),
        teacher_id: String(data.teacherId || '').trim(),
      };
    }
    case 'library_books': {
      return {
        ...baseRow,
        category: String(data.category || '').trim(),
        isbn: String(data.isbn || '').trim(),
      };
    }
    case 'library_loans': {
      return {
        ...baseRow,
        book_id: String(data.bookId || '').trim(),
        borrower_id: String(data.borrowerId || '').trim(),
        status: String(data.status || '').trim(),
      };
    }
    case 'transport_routes': {
      return {
        ...baseRow,
        route_code: String(data.routeCode || data.code || '').trim(),
      };
    }
    case 'hostel_allocations': {
      return {
        ...baseRow,
        student_id: String(data.studentId || '').trim(),
        hostel_name: String(data.hostelName || '').trim(),
      };
    }
    case 'alumni_archive': {
      return {
        ...baseRow,
        student_id: String(data.studentId || '').trim(),
        passing_year: String(data.passingYear || data.sscYear || '').trim(),
      };
    }
    case 'sms_gateway': {
      return {
        ...baseRow,
        provider: String(data.provider || '').trim().toLowerCase(),
      };
    }
    case 'otp_challenges': {
      return {
        ...baseRow,
        phone_norm: normalizeBdMobileDigits(data.phone || data.mobile),
        role: String(data.role || '').trim().toLowerCase(),
        attempts: Number(data.attempts || 0),
        consumed: Boolean(data.consumed),
        expires_at: toSafeIsoTimestamp(data.expiresAt),
      };
    }
    case 'sms_logs': {
      return {
        ...baseRow,
        mobile_norm: normalizeBdMobileDigits(data.mobile || data.phone),
        recipient_category: String(data.recipientCategory || '').trim(),
        status: String(data.status || '').trim(),
        sms_count: Number(data.smsCount || 1),
        sent_at: toSafeIsoTimestamp(data.date || data.sentAt) || new Date().toISOString(),
      };
    }
    case 'audit_logs': {
      return {
        ...baseRow,
        action: String(data.action || '').trim(),
        category: String(data.category || 'SYSTEM').trim(),
        performed_by: String(data.performedBy || '').trim(),
        target_id: String(data.targetId || '').trim(),
        severity: String(data.severity || 'info').trim(),
        status: String(data.status || 'SUCCESS').trim(),
        details: String(data.details || '').trim(),
      };
    }
    case 'fcm_tokens': {
      return {
        ...baseRow,
        uid: String(data.uid || '').trim(),
        role: String(data.role || 'guardian').trim(),
      };
    }
    case 'result_views': {
      return {
        ...baseRow,
        total_views: Number(data.totalViews || 0),
        unique_visitors: Number(data.uniqueVisitors || 0),
        eligible_views: Number(data.eligibleViews || 0),
        withheld_views: Number(data.withheldViews || 0),
        per_exam: data.perExam && typeof data.perExam === 'object' ? data.perExam : {},
        last_viewed_at: toSafeIsoTimestamp(data.lastViewedAt),
      };
    }
    default:
      return baseRow;
  }
}

export function decodeRowToDocument(
  row: Record<string, unknown> | null | undefined
): Record<string, unknown> & { id: string } {
  if (!row || typeof row !== 'object') {
    return { id: '' };
  }
  const dataObj =
    row.data && typeof row.data === 'object' && !Array.isArray(row.data)
      ? { ...(row.data as Record<string, unknown>) }
      : {};
  const id = String(row.id || dataObj.id || '');
  if (typeof row.storage_key === 'string' && !dataObj.storageKey) {
    dataObj.storageKey = row.storage_key;
  }
  if (typeof row.value_text === 'string' && dataObj.value === undefined) {
    dataObj.value = row.value_text;
  }
  if (typeof row.exam_title === 'string' && row.exam_title && dataObj.examTitle === undefined) {
    dataObj.examTitle = row.exam_title;
    if (dataObj.examId === undefined) dataObj.examId = row.exam_title;
  }
  if (typeof row.grade_key === 'string' && row.grade_key && dataObj.grade === undefined) {
    dataObj.grade = row.grade_key;
  }
  if (typeof row.section_norm === 'string' && row.section_norm && dataObj.section === undefined) {
    dataObj.section = row.section_norm;
  }
  if (typeof row.subject_name === 'string' && row.subject_name && dataObj.subject === undefined) {
    dataObj.subject = row.subject_name;
  }
  if (typeof row.record_date === 'string' && row.record_date && dataObj.date === undefined) {
    dataObj.date = row.record_date;
  }
  if (typeof row.password_hash === 'string' && row.password_hash && !dataObj.passwordHash) {
    dataObj.passwordHash = row.password_hash;
  }
  if (typeof row.total_views === 'number' && dataObj.totalViews === undefined) {
    dataObj.totalViews = row.total_views;
    dataObj.uniqueVisitors = Number(row.unique_visitors || 0);
    dataObj.eligibleViews = Number(row.eligible_views || 0);
    dataObj.withheldViews = Number(row.withheld_views || 0);
    dataObj.perExam = row.per_exam || {};
    dataObj.lastViewedAt = row.last_viewed_at || null;
  }
  return {
    ...dataObj,
    id,
  };
}

// =============================================================================
// Server Supabase Service-Role Singleton & Bounded TTL Read Cache
// =============================================================================

export interface SupabaseReadOptions {
  cacheTtlMs?: number;
  staleOnError?: boolean;
}

let cachedAdminClient: { key: string; client: SupabaseClient } | null = null;

export function resolveSupabaseServerEnv(
  env: Record<string, string | undefined> = process.env
): {
  url: string;
  serviceRoleKey: string;
  storageBucket: string;
} | null {
  const url = (env.SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL || DEFAULT_SUPABASE_URL)
    .trim()
    .replace(/\/+$/, '');
  const serviceRoleKey = (
    env.SUPABASE_SERVICE_ROLE_KEY ||
    env.SUPABASE_SECRET_KEY ||
    ''
  ).trim();
  const storageBucket = (
    env.SUPABASE_STORAGE_BUCKET ||
    env.NEXT_PUBLIC_SUPABASE_STORAGE_BUCKET ||
    DEFAULT_SUPABASE_STORAGE_BUCKET
  ).trim();

  if (!url || !serviceRoleKey) return null;
  return { url, serviceRoleKey, storageBucket };
}

export function isSupabaseAdminConfigured(
  env: Record<string, string | undefined> = process.env
): boolean {
  return resolveSupabaseServerEnv(env) !== null;
}

export function getSupabaseAdminClient(
  env: Record<string, string | undefined> = process.env
): SupabaseClient | null {
  const cfg = resolveSupabaseServerEnv(env);
  if (!cfg) return null;
  const cacheKey = `${cfg.url}::${cfg.serviceRoleKey.slice(0, 16)}::${cfg.serviceRoleKey.length}`;
  if (cachedAdminClient && cachedAdminClient.key === cacheKey) {
    return cachedAdminClient.client;
  }
  const client = createClient(cfg.url, cfg.serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  cachedAdminClient = { key: cacheKey, client };
  return client;
}

interface CacheItem<T> {
  data: T;
  cachedAtMs: number;
}

const MAX_CACHE_ENTRIES = 128;
const docCache = new Map<string, CacheItem<Record<string, unknown> | null>>();
const colCache = new Map<string, CacheItem<Array<Record<string, unknown> & { id: string }>>>();

function putCache<T>(map: Map<string, CacheItem<T>>, key: string, data: T) {
  if (map.size >= MAX_CACHE_ENTRIES && !map.has(key)) {
    const first = map.keys().next().value;
    if (first !== undefined) map.delete(first);
  }
  map.set(key, { data, cachedAtMs: Date.now() });
}

let cachedWorkspaceWatermark: {
  cachedAtMs: number;
  data: { workspaceVersion: string; marksVersion: string; latestMarksUpdatedAt: string };
} | null = null;

export function invalidateSupabaseReadCache(collection?: string, docId?: string): void {
  cachedWorkspaceWatermark = null;
  if (!collection) {
    docCache.clear();
    colCache.clear();
    return;
  }
  let table: string;
  try {
    table = resolveTableName(collection);
  } catch {
    return;
  }
  for (const key of colCache.keys()) {
    if (key === table || key.startsWith(`${table}:`)) {
      colCache.delete(key);
    }
  }
  if (docId) {
    docCache.delete(`${table}/${docId}`);
  } else {
    for (const key of docCache.keys()) {
      if (key.startsWith(`${table}/`)) docCache.delete(key);
    }
  }
}

// =============================================================================
// Core Document & Collection CRUD Operations
// =============================================================================

export async function getDocumentAdmin(
  collection: string,
  docId: string,
  options?: SupabaseReadOptions
): Promise<Record<string, unknown> | null> {
  const table = resolveTableName(collection);
  const cacheKey = `${table}/${docId}`;
  const ttl = options?.cacheTtlMs ?? 0;
  const cached = docCache.get(cacheKey);
  if (ttl > 0 && cached && Date.now() - cached.cachedAtMs < ttl) {
    return cached.data;
  }

  const client = getSupabaseAdminClient();
  if (!client) {
    return (options?.staleOnError ?? true) && cached ? cached.data : null;
  }

  const { data, error } = await client
    .from(table)
    .select('*')
    .eq('id', docId)
    .maybeSingle();

  if (error) {
    if ((options?.staleOnError ?? true) && cached) return cached.data;
    return null;
  }
  if (!data) {
    if (ttl > 0) putCache(docCache, cacheKey, null);
    return null;
  }
  const decoded = decodeRowToDocument(data as Record<string, unknown>);
  if (ttl > 0 || cached) putCache(docCache, cacheKey, decoded);
  return decoded;
}

const EXAM_MARKS_SLIM_SELECT =
  'id, storage_key, exam_title, grade_key, section_norm, group_key, subject_name, value_text';
const ATTENDANCE_SLIM_SELECT =
  'id, storage_key, grade_key, section_norm, record_date, value_text';
export const STUDENTS_COHORT_SLIM_SELECT = [
  'id',
  'roll_norm',
  'grade_key',
  'section_norm',
  'group_key',
  'gender_bucket',
  'religion',
  'name:data->>name',
  'nameEn:data->>nameEn',
  'roll:data->>roll',
  'grade:data->>grade',
  'gradeBn:data->>gradeBn',
  'section:data->>section',
  'branch:data->>branch',
  'group:data->>group',
  'optionalSubject:data->>optionalSubject',
  'fatherName:data->>fatherName',
  'fatherNameEn:data->>fatherNameEn',
  'guardian:data->>guardian',
  'motherName:data->>motherName',
  'motherNameEn:data->>motherNameEn',
  'session:data->>session',
  'registrationNo:data->>registrationNo',
  'sscRoll:data->>sscRoll',
  'gender:data->>gender',
  'studentUid:data->>studentUid',
  'status:data->>status',
].join(', ');
export const COHORT_STUDENTS_CACHE_TTL_MS = 10 * 60_000;
export const EXAM_MARKS_GRADE_CACHE_TTL_MS = 10 * 60_000;

export function decodeSlimCohortStudentRow(
  row: Record<string, unknown> | null | undefined
): Record<string, unknown> & { id: string } {
  if (!row || typeof row !== 'object') return { id: '' };
  const base =
    row.data && typeof row.data === 'object' && !Array.isArray(row.data)
      ? decodeRowToDocument(row)
      : row;
  const id = String(base.id || row.id || '').trim();
  const grade = String(base.grade || row.grade_key || '').trim();
  const section = String(base.section || base.branch || row.section_norm || 'A').trim();
  const roll = String(base.roll || row.roll_norm || '').trim();
  const groupRaw = String(base.group || '').trim();
  const groupKey = String(row.group_key || '').trim();
  const group =
    groupRaw ||
    (groupKey === 'science'
      ? 'বিজ্ঞান'
      : groupKey === 'humanities'
        ? 'মানবিক'
        : groupKey === 'business'
          ? 'ব্যবসায় শিক্ষা'
          : 'সাধারণ');
  return {
    id,
    name: String(base.name || '').trim(),
    nameEn: String(base.nameEn || '').trim(),
    roll,
    grade,
    gradeBn: String(base.gradeBn || '').trim(),
    section,
    branch: String(base.branch || section).trim(),
    group,
    optionalSubject: String(base.optionalSubject || '').trim(),
    fatherName: String(base.fatherName || base.guardian || '').trim(),
    fatherNameEn: String(base.fatherNameEn || '').trim(),
    guardian: String(base.guardian || base.fatherName || '').trim(),
    motherName: String(base.motherName || '').trim(),
    motherNameEn: String(base.motherNameEn || '').trim(),
    session: String(base.session || '').trim(),
    registrationNo: String(base.registrationNo || '').trim(),
    sscRoll: String(base.sscRoll || '').trim(),
    gender: String(base.gender || '').trim(),
    religion: String(base.religion || row.religion || '').trim(),
    studentUid: String(base.studentUid || row.student_uid || '').trim(),
    status: String(base.status || 'active').trim(),
    photo: '',
  };
}

export async function listCollectionAdmin(
  collection: string,
  options?: SupabaseReadOptions & { pageSize?: number; maxPages?: number }
): Promise<Array<Record<string, unknown> & { id: string }>> {
  const table = resolveTableName(collection);
  const ttl = options?.cacheTtlMs ?? 0;
  const cached = colCache.get(table);
  if (ttl > 0 && cached && Date.now() - cached.cachedAtMs < ttl) {
    return cached.data;
  }

  const client = getSupabaseAdminClient();
  if (!client) {
    return (options?.staleOnError ?? true) && cached ? cached.data : [];
  }

  const selectCols =
    table === 'exam_marks'
      ? EXAM_MARKS_SLIM_SELECT
      : table === 'attendance_records'
        ? ATTENDANCE_SLIM_SELECT
        : '*';
  const pageSize = Math.min(1000, Math.max(100, options?.pageSize ?? 1000));
  const maxPages = Math.max(1, options?.maxPages ?? 10);
  const out: Array<Record<string, unknown> & { id: string }> = [];

  for (let page = 0; page < maxPages; page++) {
    const from = page * pageSize;
    const to = from + pageSize - 1;
    const { data, error } = await client.from(table).select(selectCols).range(from, to);
    if (error) {
      if ((options?.staleOnError ?? true) && cached) return cached.data;
      break;
    }
    const rows = (data || []) as unknown as Array<Record<string, unknown>>;
    for (const r of rows) {
      out.push(decodeRowToDocument(r));
    }
    if (rows.length < pageSize) break;
  }

  if (ttl > 0 || cached) putCache(colCache, table, out);
  return out;
}

async function mirrorAcademicSingletonTables(
  client: SupabaseClient,
  docId: string,
  fields: Record<string, unknown>
): Promise<void> {
  if (docId === 'exam_setup' && Array.isArray(fields.exams)) {
    const rows = (fields.exams as Array<Record<string, unknown>>)
      .map((ex, idx) => {
        const exId = String(ex?.id || `exam_${idx + 1}`).trim();
        return exId ? buildTableRowForUpsert('exam_setup', exId, ex) : null;
      })
      .filter(Boolean) as Array<Record<string, unknown>>;
    if (rows.length > 0) {
      await client.from('exam_setup').upsert(rows, { onConflict: 'id' });
      invalidateSupabaseReadCache('exam_setup');
    }
  } else if (docId === 'curriculum_subjects') {
    const list = Array.isArray(fields.subjects)
      ? fields.subjects
      : Array.isArray(fields.items)
        ? fields.items
        : Array.isArray(fields.curriculum)
          ? fields.curriculum
          : null;
    if (Array.isArray(list) && list.length > 0) {
      const rows = (list as Array<Record<string, unknown>>)
        .map((sub, idx) => {
          const sId = String(sub?.id || sub?.code || `sub_${idx + 1}`).trim();
          return sId ? buildTableRowForUpsert('curriculum_subjects', sId, sub) : null;
        })
        .filter(Boolean) as Array<Record<string, unknown>>;
      if (rows.length > 0) {
        await client.from('curriculum_subjects').upsert(rows, { onConflict: 'id' });
        invalidateSupabaseReadCache('curriculum_subjects');
      }
    }
  }
}

export async function setDocumentAdmin(
  collection: string,
  docId: string,
  fields: Record<string, unknown>
): Promise<boolean> {
  const client = getSupabaseAdminClient();
  if (!client) return false;
  const table = resolveTableName(collection);
  let safeFields = fields;
  if (
    table === 'teachers' &&
    fields.clearPasswordHash !== true &&
    !String(fields.passwordHash || '').trim()
  ) {
    const existing = await getDocumentAdmin('teachers', docId);
    const existingHash = String(existing?.passwordHash || '').trim();
    if (existingHash) {
      safeFields = { ...fields, passwordHash: existingHash };
    }
  }
  const row = buildTableRowForUpsert(table, docId, safeFields);
  const conflictCol =
    table === 'exam_marks' || table === 'attendance_records' ? 'id' : 'id';
  const { error } = await client.from(table).upsert(row, { onConflict: conflictCol });
  if (error) return false;
  invalidateSupabaseReadCache(table, docId);
  if (table === 'academic_data') {
    await mirrorAcademicSingletonTables(client, docId, safeFields).catch(() => {});
  }
  return true;
}

export async function patchDocumentAdmin(
  collection: string,
  docId: string,
  partialFields: Record<string, unknown>
): Promise<boolean> {
  const client = getSupabaseAdminClient();
  if (!client) return false;
  const table = resolveTableName(collection);
  const existing = await getDocumentAdmin(table, docId);
  const merged: Record<string, unknown> = {
    ...(existing || {}),
    ...partialFields,
    id: docId,
  };
  if (
    table === 'teachers' &&
    partialFields.clearPasswordHash !== true &&
    !String(partialFields.passwordHash || '').trim() &&
    existing?.passwordHash &&
    String(existing.passwordHash).trim()
  ) {
    merged.passwordHash = String(existing.passwordHash).trim();
  }
  return setDocumentAdmin(table, docId, merged);
}

export async function deleteDocumentAdmin(
  collection: string,
  docId: string
): Promise<boolean> {
  const client = getSupabaseAdminClient();
  if (!client) return false;
  const table = resolveTableName(collection);
  const { error } = await client.from(table).delete().eq('id', docId);
  if (error) return false;
  invalidateSupabaseReadCache(table, docId);
  return true;
}

export type SupabaseAdminBatchWriteOp =
  | {
      type: 'set' | 'patch';
      collection: string;
      docId: string;
      fields: Record<string, unknown>;
    }
  | {
      type: 'delete';
      collection: string;
      docId: string;
    };

export function resolveBatchStudentUidCollisions(
  slice: Array<Record<string, unknown>>,
  occupiedUidToOwnerId: Map<string, string>,
  existingDocsByStudentId?: Map<string, Record<string, unknown>>,
): Array<Record<string, unknown>> {
  const occupied = new Map<string, string>();
  for (const [uid, owner] of occupiedUidToOwnerId.entries()) {
    const clean = String(uid || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (clean) occupied.set(clean, String(owner));
  }

  const pickFreeUidNear = (desiredUid: string): string => {
    const digitsOnly = desiredUid.replace(/\D/g, '');
    const prefix = digitsOnly.length >= 4 ? digitsOnly.slice(0, 4) : '2606';
    const baseRoll = digitsOnly.length >= 7 ? parseInt(digitsOnly.slice(4, 7), 10) || 1 : 1;
    const desiredNum = Math.min(999, Math.max(1, baseRoll));

    for (let band = 1; band <= 9; band++) {
      const n = desiredNum + band * 100;
      if (n <= 999) {
        const candidate = `${prefix}${String(n).padStart(3, '0')}`;
        if (!occupied.has(candidate)) return candidate;
      }
    }
    for (let n = 1; n <= 999; n++) {
      const candidate = `${prefix}${String(n).padStart(3, '0')}`;
      if (!occupied.has(candidate)) return candidate;
    }
    // Ultra-safe fallback beyond 999 slots
    for (let extra = 1000; extra <= 9999; extra++) {
      const candidate = `${prefix}${String(extra)}`;
      if (!occupied.has(candidate)) return candidate;
    }
    return `${prefix}${Date.now().toString().slice(-4)}`;
  };

  return slice.map((r) => {
    const rowId = String(r.id || '').trim();
    const copy = { ...r };
    const inner =
      copy.data && typeof copy.data === 'object' && !Array.isArray(copy.data)
        ? { ...(copy.data as Record<string, unknown>) }
        : {};

    const rawCandidate = String(copy.student_uid || inner.studentUid || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');

    if (!rawCandidate) {
      copy.data = inner;
      return copy;
    }

    const currentOwner = occupied.get(rawCandidate);
    if (!currentOwner || currentOwner === rowId) {
      // No collision — preserve this student's UID intact!
      copy.student_uid = rawCandidate;
      inner.studentUid = rawCandidate;
      occupied.set(rawCandidate, rowId);
      copy.data = inner;
      return copy;
    }

    // Collided with a DIFFERENT student in DB or earlier in this batch:
    // 1) If this student already has a distinct UID in DB, preserve it;
    // 2) Otherwise assign the next free collision-free offset UID (NEVER wipe!)
    const existingRow = existingDocsByStudentId?.get(rowId);
    const existingOwnUid = String(existingRow?.studentUid || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');
    const resolvedUid =
      existingOwnUid && (!occupied.has(existingOwnUid) || occupied.get(existingOwnUid) === rowId)
        ? existingOwnUid
        : pickFreeUidNear(rawCandidate);

    copy.student_uid = resolvedUid;
    inner.studentUid = resolvedUid;
    occupied.set(resolvedUid, rowId);
    copy.data = inner;
    return copy;
  });
}

export async function commitBatchAdmin(
  ops: SupabaseAdminBatchWriteOp[]
): Promise<{ ok: boolean; committed: number; error?: string }> {
  if (!Array.isArray(ops) || ops.length === 0) {
    return { ok: true, committed: 0 };
  }
  const client = getSupabaseAdminClient();
  if (!client) {
    return { ok: false, committed: 0, error: 'Supabase service_role key not configured on server.' };
  }

  let committed = 0;
  const upsertsByTable = new Map<AllowedSupabaseTable, Map<string, Record<string, unknown>>>();
  const deletesByTable = new Map<AllowedSupabaseTable, Set<string>>();
  const academicMirrors: Array<{ docId: string; fields: Record<string, unknown> }> = [];

  // Prefetch existing documents for any 'patch' ops (AND any 'teachers' 'set' ops missing passwordHash)
  // in ONE batched IN(...) query per table so batch syncs never wipe existing teacher password_hash!
  const patchIdsByTable = new Map<AllowedSupabaseTable, Set<string>>();
  for (const op of ops) {
    const table = resolveTableName(op.collection);
    const needsTeacherHashGuard =
      table === 'teachers' &&
      op.type === 'set' &&
      op.fields.clearPasswordHash !== true &&
      !String(op.fields.passwordHash || '').trim();
    if (op.type === 'patch' || needsTeacherHashGuard) {
      if (!patchIdsByTable.has(table)) patchIdsByTable.set(table, new Set());
      patchIdsByTable.get(table)!.add(op.docId);
    }
  }

  const existingDocsByTable = new Map<AllowedSupabaseTable, Map<string, Record<string, unknown>>>();
  const prefetchChunkSize = 250;
  for (const [table, idSet] of patchIdsByTable.entries()) {
    const docMap = new Map<string, Record<string, unknown>>();
    const allIds = Array.from(idSet);
    for (let i = 0; i < allIds.length; i += prefetchChunkSize) {
      const slice = allIds.slice(i, i + prefetchChunkSize);
      const { data } = await client.from(table).select('*').in('id', slice);
      if (Array.isArray(data)) {
        for (const r of data) {
          const decoded = decodeRowToDocument(r as Record<string, unknown>);
          if (decoded.id) docMap.set(decoded.id, decoded);
        }
      }
    }
    existingDocsByTable.set(table, docMap);
  }

  for (const op of ops) {
    const table = resolveTableName(op.collection);
    if (op.type === 'delete') {
      if (!deletesByTable.has(table)) deletesByTable.set(table, new Set());
      deletesByTable.get(table)!.add(op.docId);
      upsertsByTable.get(table)?.delete(op.docId);
    } else {
      let payload = op.fields;
      const existing = existingDocsByTable.get(table)?.get(op.docId) || null;
      if (op.type === 'patch') {
        payload = { ...(existing || {}), ...op.fields, id: op.docId };
      }
      if (
        table === 'teachers' &&
        op.fields.clearPasswordHash !== true &&
        !String(op.fields.passwordHash || '').trim() &&
        existing?.passwordHash &&
        String(existing.passwordHash).trim()
      ) {
        payload = { ...payload, passwordHash: String(existing.passwordHash).trim() };
      }
      const row = buildTableRowForUpsert(table, op.docId, payload);
      if (!upsertsByTable.has(table)) upsertsByTable.set(table, new Map());
      upsertsByTable.get(table)!.set(op.docId, row);
      if (table === 'academic_data') {
        academicMirrors.push({ docId: op.docId, fields: payload });
      }
    }
  }

  const chunkSize = 250;
  for (const [table, rowMap] of upsertsByTable.entries()) {
    const allRows = Array.from(rowMap.values());
    for (let i = 0; i < allRows.length; i += chunkSize) {
      const slice = allRows.slice(i, i + chunkSize);
      const { error } = await client.from(table).upsert(slice, { onConflict: 'id' });
      if (error) {
        const errMsg = String(error.message || '');
        const isMissingStudentUidColumn =
          table === 'students' &&
          errMsg.toLowerCase().includes('student_uid') &&
          (errMsg.toLowerCase().includes('schema cache') ||
            errMsg.toLowerCase().includes('does not exist') ||
            error.code === '42703' ||
            error.code === 'PGRST204');

        if (isMissingStudentUidColumn) {
          // SQL migration for top-level column not applied yet: strip ONLY top-level `student_uid`,
          // while strictly PRESERVING `data.studentUid` inside JSONB so UIDs are NEVER lost!
          const jsonOnlySlice = slice.map((r) => {
            const copy = { ...r };
            delete copy.student_uid;
            return copy;
          });
          const retryRes = await client.from(table).upsert(jsonOnlySlice, { onConflict: 'id' });
          if (!retryRes.error) {
            committed += jsonOnlySlice.length;
            continue;
          }
          return {
            ok: false,
            committed,
            error: `Supabase batch upsert failed on ${table} (json-uid fallback): ${retryRes.error.message}`,
          };
        }

        const isStudentUidConflict =
          table === 'students' &&
          (error.code === '23505' ||
            errMsg.includes('idx_students_student_uid_unique') ||
            errMsg.includes('student_uid'));
        if (isStudentUidConflict) {
          // Fetch all occupied `id, student_uid` across `public.students` so we preserve EVERY
          // non-colliding UID and auto-offset ONLY the specific colliding row(s)!
          const occupiedUidMap = new Map<string, string>();
          try {
            const { data: existingUidRows } = await client
              .from('students')
              .select('id, student_uid')
              .not('student_uid', 'is', null)
              .neq('student_uid', '')
              .limit(10000);
            if (Array.isArray(existingUidRows)) {
              for (const er of existingUidRows as Array<{ id?: unknown; student_uid?: unknown }>) {
                const uidVal = String(er.student_uid || '')
                  .trim()
                  .toUpperCase()
                  .replace(/[^A-Z0-9]/g, '');
                if (uidVal && er.id) occupiedUidMap.set(uidVal, String(er.id));
              }
            }
          } catch {
            // Fall back to existingDocsByTable map below
          }
          for (const [idKey, docVal] of (existingDocsByTable.get('students') || new Map()).entries()) {
            const uidVal = String(docVal?.studentUid || '')
              .trim()
              .toUpperCase()
              .replace(/[^A-Z0-9]/g, '');
            if (uidVal && !occupiedUidMap.has(uidVal)) occupiedUidMap.set(uidVal, idKey);
          }

          const safeSlice = resolveBatchStudentUidCollisions(
            slice,
            occupiedUidMap,
            existingDocsByTable.get('students'),
          );
          const retryRes = await client.from(table).upsert(safeSlice, { onConflict: 'id' });
          if (!retryRes.error) {
            committed += safeSlice.length;
            continue;
          }
          return {
            ok: false,
            committed,
            error: `Supabase batch upsert failed on ${table} (uid-resolve retry): ${retryRes.error.message}`,
          };
        }
        return {
          ok: false,
          committed,
          error: `Supabase batch upsert failed on ${table}: ${error.message}`,
        };
      }
      committed += slice.length;
    }
    invalidateSupabaseReadCache(table);
  }

  for (const [table, idSet] of deletesByTable.entries()) {
    const allIds = Array.from(idSet);
    for (let i = 0; i < allIds.length; i += chunkSize) {
      const slice = allIds.slice(i, i + chunkSize);
      const { error } = await client.from(table).delete().in('id', slice);
      if (error) {
        return {
          ok: false,
          committed,
          error: `Supabase batch delete failed on ${table}: ${error.message}`,
        };
      }
      committed += slice.length;
    }
    invalidateSupabaseReadCache(table);
  }

  for (const m of academicMirrors) {
    await mirrorAcademicSingletonTables(client, m.docId, m.fields).catch(() => {});
  }

  return { ok: true, committed };
}

// =============================================================================
// Targeted Indexed SQL Queries (Zero Full-Table Scans for Public & Auth Portals)
// =============================================================================

export async function findStudentForPublicResultAdmin(params: {
  gradeKey: string;
  rollNorm: string;
  groupKey?: string;
}): Promise<(Record<string, unknown> & { id: string }) | null> {
  const client = getSupabaseAdminClient();
  if (!client) return null;

  const isClass9or10 = params.gradeKey === '9th' || params.gradeKey === '10th';
  let query = client
    .from('students')
    .select('*')
    .eq('grade_key', params.gradeKey)
    .eq('roll_norm', params.rollNorm);

  if (isClass9or10 && params.groupKey && params.groupKey !== 'general') {
    query = query.eq('group_key', params.groupKey);
  }

  const { data, error } = await query.limit(5);
  if (error || !data || data.length === 0) return null;
  return decodeRowToDocument(data[0] as Record<string, unknown>);
}

/**
 * Returns ALL candidate students matching grade + roll (including padded rolls like "01",
 * multiple sections A/B/C sharing the same roll, and legacy unindexed rows), sorted with
 * active non-TC students and matching group first so guardian login always verifies against
 * the exact right child instead of failing on `data[0]`.
 */
export async function findStudentCandidatesForPortalAdmin(params: {
  gradeKey: string;
  rollNorm: string;
  groupKey?: string;
}): Promise<Array<Record<string, unknown> & { id: string }>> {
  const client = getSupabaseAdminClient();
  if (!client) return [];

  const cleanRoll = normalizeDigitsToAscii(params.rollNorm).replace(/\D/g, '') || '0';
  const rollForms = Array.from(
    new Set([cleanRoll, cleanRoll.padStart(2, '0'), cleanRoll.padStart(3, '0')].filter(Boolean))
  );

  const collected = new Map<string, Record<string, unknown> & { id: string }>();
  const { data: exactRows } = await client
    .from('students')
    .select('*')
    .eq('grade_key', params.gradeKey)
    .in('roll_norm', rollForms)
    .limit(50);

  if (Array.isArray(exactRows)) {
    for (const r of exactRows) {
      const decoded = decodeRowToDocument(r as Record<string, unknown>);
      if (decoded.id) collected.set(decoded.id, decoded);
    }
  }

  // Fallback scan within this grade if roll_norm wasn't indexed (e.g. Bengali digits or prevRoll after promotion)
  if (collected.size === 0) {
    const { data: gradeRows } = await client
      .from('students')
      .select('*')
      .eq('grade_key', params.gradeKey)
      .limit(500);
    if (Array.isArray(gradeRows)) {
      for (const r of gradeRows) {
        const decoded = decodeRowToDocument(r as Record<string, unknown>);
        const curRoll = normalizeDigitsToAscii(decoded.roll).replace(/\D/g, '') || '0';
        const prevRoll = normalizeDigitsToAscii(decoded.prevRoll).replace(/\D/g, '');
        if (decoded.id && (curRoll === cleanRoll || (prevRoll && prevRoll === cleanRoll))) {
          collected.set(decoded.id, decoded);
        }
      }
    }
  }

  const targetGroup =
    params.groupKey && params.groupKey !== 'general'
      ? normalizeSchoolGroupKey(params.groupKey)
      : '';

  return Array.from(collected.values()).sort((a, b) => {
    const aActive = String(a.status || 'active').toLowerCase() === 'active' ? 1 : 0;
    const bActive = String(b.status || 'active').toLowerCase() === 'active' ? 1 : 0;
    if (aActive !== bActive) return bActive - aActive;

    if (targetGroup) {
      const aGrp = normalizeSchoolGroupKey(a.group) === targetGroup ? 1 : 0;
      const bGrp = normalizeSchoolGroupKey(b.group) === targetGroup ? 1 : 0;
      if (aGrp !== bGrp) return bGrp - aGrp;
    }

    const aSess = Number(normalizeDigitsToAscii(a.session).replace(/\D/g, '')) || 0;
    const bSess = Number(normalizeDigitsToAscii(b.session).replace(/\D/g, '')) || 0;
    return bSess - aSess;
  });
}

export async function getTableLatestUpdatedAtAdmin(
  collection: string
): Promise<string> {
  const client = getSupabaseAdminClient();
  if (!client) return '';
  let table: AllowedSupabaseTable;
  try {
    table = resolveTableName(collection);
  } catch {
    return '';
  }
  const { data, error } = await client
    .from(table)
    .select('updated_at')
    .order('updated_at', { ascending: false })
    .limit(1);
  if (error || !data || data.length === 0) return '';
  return String((data[0] as { updated_at?: unknown }).updated_at || '');
}

const WORKSPACE_WATERMARK_TABLES: AllowedSupabaseTable[] = [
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
  'class_routines',
  'routine_substitutions',
  'homework_assignments',
  'exam_seat_plans',
  'fee_invoices',
  'fee_ledgers',
  'fee_payment_transactions',
  'certificates',
  'online_applications',
];

/**
 * Lightweight (< 1 KB) Postgres watermark across core workspace tables.
 * Lets `/api/workspace/bootstrap` skip downloading ~6.5 MB of unchanged rows (and ~5.7 MB of
 * unchanged `exam_marks` even when another table changed) — cutting Supabase egress by 80%+.
 */
export async function getWorkspaceWatermarksAdmin(): Promise<{
  workspaceVersion: string;
  marksVersion: string;
  latestMarksUpdatedAt: string;
} | null> {
  if (
    cachedWorkspaceWatermark &&
    Date.now() - cachedWorkspaceWatermark.cachedAtMs < 10_000
  ) {
    return cachedWorkspaceWatermark.data;
  }
  const client = getSupabaseAdminClient();
  if (!client) return null;

  const stamps = await Promise.all(
    WORKSPACE_WATERMARK_TABLES.map((tbl) => getTableLatestUpdatedAtAdmin(tbl).catch(() => ''))
  );
  const marksIdx = WORKSPACE_WATERMARK_TABLES.indexOf('exam_marks');
  const latestMarksUpdatedAt = marksIdx >= 0 ? stamps[marksIdx] || '' : '';

  const hash = createHash('sha256').update(stamps.join('|')).digest('hex').slice(0, 16);
  const marksHash = createHash('sha256')
    .update(latestMarksUpdatedAt || 'empty')
    .digest('hex')
    .slice(0, 12);

  const result = {
    workspaceVersion: `w1:${hash}`,
    marksVersion: `m1:${marksHash}`,
    latestMarksUpdatedAt,
  };
  cachedWorkspaceWatermark = { cachedAtMs: Date.now(), data: result };
  return result;
}

export async function findStudentByUidAdmin(
  studentUid: string,
): Promise<(Record<string, unknown> & { id: string }) | null> {
  const client = getSupabaseAdminClient();
  const clean = String(studentUid || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!client || !clean) return null;

  // Prefer JSON data->>studentUid or dedicated student_uid column (backward compatible before SQL migration)
  const { data: colRows, error: colErr } = await client
    .from('students')
    .select('*')
    .eq('student_uid', clean)
    .limit(1);
  if (!colErr && colRows && colRows.length > 0) {
    return decodeRowToDocument(colRows[0] as Record<string, unknown>);
  }

  const { data: jsonRows } = await client
    .from('students')
    .select('*')
    .filter('data->>studentUid', 'ilike', clean)
    .limit(1);
  if (jsonRows && jsonRows.length > 0) {
    return decodeRowToDocument(jsonRows[0] as Record<string, unknown>);
  }
  return null;
}

export async function listCohortStudentsAdmin(params: {
  gradeKey: string;
  sectionNorm: string;
  groupKey: string;
  isClass9or10: boolean;
}): Promise<Array<Record<string, unknown> & { id: string }>> {
  const isGroupScoped = params.isClass9or10 && Boolean(params.groupKey) && params.groupKey !== 'general';
  const cacheKey = `students:cohort:${params.gradeKey}:${isGroupScoped ? params.groupKey : params.sectionNorm || 'all'}`;
  const cached = colCache.get(cacheKey);
  if (cached && Date.now() - cached.cachedAtMs < COHORT_STUDENTS_CACHE_TTL_MS) {
    return cached.data;
  }

  const client = getSupabaseAdminClient();
  if (!client) return cached ? cached.data : [];

  const runSelect = async (selectExpr: string) => {
    let query = client.from('students').select(selectExpr).eq('grade_key', params.gradeKey);
    if (isGroupScoped) {
      query = query.eq('group_key', params.groupKey);
    } else if (params.sectionNorm) {
      query = query.eq('section_norm', params.sectionNorm);
    }
    return query.limit(1000);
  };

  let { data, error } = await runSelect(STUDENTS_COHORT_SLIM_SELECT);
  if (error || !data) {
    // Defensive fallback if PostgREST JSON path select fails on an older schema/mock
    const fallback = await runSelect('*');
    data = fallback.data;
    error = fallback.error;
  }
  if (error || !data) return cached ? cached.data : [];
  const decoded = (data as unknown as Array<Record<string, unknown>>).map(decodeSlimCohortStudentRow);
  putCache(colCache, cacheKey, decoded);
  return decoded;
}

export async function listExamMarksByGradeAdmin(
  gradeKey: string
): Promise<Array<Record<string, unknown> & { id: string }>> {
  const cacheKey = `exam_marks:grade:${gradeKey}`;
  const cached = colCache.get(cacheKey);
  if (cached && Date.now() - cached.cachedAtMs < EXAM_MARKS_GRADE_CACHE_TTL_MS) {
    return cached.data;
  }

  const client = getSupabaseAdminClient();
  if (!client) return cached ? cached.data : [];

  const { data, error } = await client
    .from('exam_marks')
    .select(EXAM_MARKS_SLIM_SELECT)
    .in('grade_key', [gradeKey, ''])
    .limit(1000);

  if (error || !data) return cached ? cached.data : [];
  const decoded = (data as unknown as Array<Record<string, unknown>>).map(decodeRowToDocument);
  putCache(colCache, cacheKey, decoded);
  return decoded;
}

export async function listAttendanceRecordsByGradeAdmin(
  gradeKey: string
): Promise<Array<Record<string, unknown> & { id: string }>> {
  const client = getSupabaseAdminClient();
  if (!client) return [];

  const { data, error } = await client
    .from('attendance_records')
    .select(ATTENDANCE_SLIM_SELECT)
    .in('grade_key', [gradeKey, ''])
    .order('record_date', { ascending: false })
    .limit(500);

  if (error || !data) return [];
  return (data as Array<Record<string, unknown>>).map(decodeRowToDocument);
}

export async function listStudentFeeBundleAdmin(studentId: string): Promise<{
  invoices: Array<Record<string, unknown> & { id: string }>;
  ledgers: Array<Record<string, unknown> & { id: string }>;
  transactions: Array<Record<string, unknown> & { id: string }>;
}> {
  const client = getSupabaseAdminClient();
  const cleanId = String(studentId || '').trim();
  if (!client || !cleanId) return { invoices: [], ledgers: [], transactions: [] };

  const [invRes, ledRes, txRes] = await Promise.all([
    client.from('fee_invoices').select('*').eq('student_id', cleanId).limit(100),
    client.from('fee_ledgers').select('*').eq('student_id', cleanId).limit(20),
    client.from('fee_payment_transactions').select('*').eq('student_id', cleanId).limit(100),
  ]);

  return {
    invoices: (invRes.data as Array<Record<string, unknown>> | null)?.map(decodeRowToDocument) || [],
    ledgers: (ledRes.data as Array<Record<string, unknown>> | null)?.map(decodeRowToDocument) || [],
    transactions: (txRes.data as Array<Record<string, unknown>> | null)?.map(decodeRowToDocument) || [],
  };
}

export async function listStudentCertificatesAdmin(
  studentId: string
): Promise<Array<Record<string, unknown> & { id: string }>> {
  const client = getSupabaseAdminClient();
  const cleanId = String(studentId || '').trim();
  if (!client || !cleanId) return [];

  const { data, error } = await client
    .from('certificates')
    .select('*')
    .eq('student_id', cleanId)
    .limit(50);

  if (error || !data) return [];
  return (data as Array<Record<string, unknown>>).map(decodeRowToDocument);
}

export async function listClassRoutinesByGradeAdmin(
  gradeKey: string
): Promise<Array<Record<string, unknown> & { id: string }>> {
  const client = getSupabaseAdminClient();
  if (!client) return [];

  const { data, error } = await client
    .from('class_routines')
    .select('*')
    .in('grade_key', [gradeKey, ''])
    .limit(300);

  if (error || !data) return [];
  return (data as Array<Record<string, unknown>>).map(decodeRowToDocument);
}

export async function getPublicStudentCountsAdmin(): Promise<{
  totalStudents: number;
  countsByGrade: Record<'6th' | '7th' | '8th' | '9th' | '10th', number>;
  genderCounts: { boys: number; girls: number };
}> {
  const fallback = {
    totalStudents: 0,
    countsByGrade: { '6th': 0, '7th': 0, '8th': 0, '9th': 0, '10th': 0 },
    genderCounts: { boys: 0, girls: 0 },
  };
  const client = getSupabaseAdminClient();
  if (!client) return fallback;

  const { data, error } = await client.rpc('get_public_student_counts');
  if (error || !data || typeof data !== 'object') return fallback;
  const obj = data as {
    totalStudents?: number;
    countsByGrade?: Record<string, number>;
    genderCounts?: { boys?: number; girls?: number };
  };
  return {
    totalStudents: Number(obj.totalStudents || 0),
    countsByGrade: {
      '6th': Number(obj.countsByGrade?.['6th'] || 0),
      '7th': Number(obj.countsByGrade?.['7th'] || 0),
      '8th': Number(obj.countsByGrade?.['8th'] || 0),
      '9th': Number(obj.countsByGrade?.['9th'] || 0),
      '10th': Number(obj.countsByGrade?.['10th'] || 0),
    },
    genderCounts: {
      boys: Number(obj.genderCounts?.boys || 0),
      girls: Number(obj.genderCounts?.girls || 0),
    },
  };
}

export async function incrementResultViewCountersAdmin(params: {
  examKey: string;
  isUniqueVisitor: boolean;
  isWithheld: boolean;
}): Promise<{ ok: boolean; stats?: Record<string, unknown>; error?: string }> {
  const client = getSupabaseAdminClient();
  if (!client) return { ok: false, error: 'Supabase admin client unconfigured' };
  const { data, error } = await client.rpc('increment_result_view_counters', {
    p_exam_key: params.examKey,
    p_is_unique: params.isUniqueVisitor,
    p_is_withheld: params.isWithheld,
  });
  if (error) return { ok: false, error: error.message };
  invalidateSupabaseReadCache('result_views', 'global');
  invalidateSupabaseReadCache('academic_data', 'result_views');
  return { ok: true, stats: (data as Record<string, unknown>) || undefined };
}

/**
 * Flushes a batched delta map (e.g. 25–100 buffered result views) to `result_views` & `academic_data/result_views`
 * in a single read-modify-write instead of 1 DB write per page view.
 */
export async function applyBatchedResultViewDeltasAdmin(
  deltas: Record<string, number>
): Promise<{ ok: boolean; error?: string }> {
  const totalDelta = Math.max(0, Math.trunc(Number(deltas.totalViews || 0)));
  if (totalDelta <= 0) return { ok: true };

  const perExamEntries = Object.entries(deltas).filter(
    ([k, v]) => k.startsWith('perExam.') && Math.trunc(Number(v)) > 0
  );
  if (totalDelta === 1 && perExamEntries.length <= 1) {
    const examKey = perExamEntries[0] ? perExamEntries[0][0].slice('perExam.'.length) : 'default_exam';
    const res = await incrementResultViewCountersAdmin({
      examKey,
      isUniqueVisitor: Math.trunc(Number(deltas.uniqueVisitors || 0)) > 0,
      isWithheld: Math.trunc(Number(deltas.withheldViews || 0)) > 0,
    });
    return { ok: res.ok, error: res.error };
  }

  const client = getSupabaseAdminClient();
  if (!client) return { ok: false, error: 'Supabase admin client unconfigured' };

  const { data: existingRow } = await client
    .from('result_views')
    .select('total_views, unique_visitors, eligible_views, withheld_views, per_exam')
    .eq('id', 'global')
    .maybeSingle();

  const cur = (existingRow || {}) as {
    total_views?: number;
    unique_visitors?: number;
    eligible_views?: number;
    withheld_views?: number;
    per_exam?: Record<string, number>;
  };

  const nextPerExam: Record<string, number> =
    cur.per_exam && typeof cur.per_exam === 'object' ? { ...cur.per_exam } : {};
  for (const [k, rawDelta] of perExamEntries) {
    const examKey = k.slice('perExam.'.length) || 'default_exam';
    const d = Math.max(0, Math.trunc(Number(rawDelta)));
    nextPerExam[examKey] = Math.max(0, Number(nextPerExam[examKey] || 0)) + d;
  }

  const nowIso = new Date().toISOString();
  const nextTotal = Math.max(0, Number(cur.total_views || 0)) + totalDelta;
  const nextUnique =
    Math.max(0, Number(cur.unique_visitors || 0)) +
    Math.max(0, Math.trunc(Number(deltas.uniqueVisitors || 0)));
  const nextEligible =
    Math.max(0, Number(cur.eligible_views || 0)) +
    Math.max(0, Math.trunc(Number(deltas.eligibleViews || 0)));
  const nextWithheld =
    Math.max(0, Number(cur.withheld_views || 0)) +
    Math.max(0, Math.trunc(Number(deltas.withheldViews || 0)));

  const payload = {
    totalViews: nextTotal,
    uniqueVisitors: nextUnique,
    eligibleViews: nextEligible,
    withheldViews: nextWithheld,
    perExam: nextPerExam,
    lastViewedAt: nowIso,
  };

  const [rvRes, acRes] = await Promise.all([
    client.from('result_views').upsert(
      {
        id: 'global',
        total_views: nextTotal,
        unique_visitors: nextUnique,
        eligible_views: nextEligible,
        withheld_views: nextWithheld,
        per_exam: nextPerExam,
        last_viewed_at: nowIso,
        data: payload,
        updated_at: nowIso,
      },
      { onConflict: 'id' }
    ),
    client.from('academic_data').upsert(
      {
        id: 'result_views',
        data: payload,
        updated_at: nowIso,
      },
      { onConflict: 'id' }
    ),
  ]);

  if (rvRes.error && acRes.error) {
    return { ok: false, error: rvRes.error.message || acRes.error.message };
  }
  invalidateSupabaseReadCache('result_views', 'global');
  invalidateSupabaseReadCache('academic_data', 'result_views');
  return { ok: true };
}

// =============================================================================
// Pre-Computed Public Result Snapshot Storage Helpers (Solution 5)
// =============================================================================

export async function readPublicSnapshotJsonAdmin<T = Record<string, unknown>>(
  objectPath: string
): Promise<T | null> {
  const cleanPath = String(objectPath || '').trim().replace(/^\/+/, '');
  if (!cleanPath || cleanPath.includes('..')) return null;

  const cfg = resolveSupabaseServerEnv();
  const client = getSupabaseAdminClient();
  if (!cfg || !client) return null;

  try {
    const { data, error } = await client.storage.from(cfg.storageBucket).download(cleanPath);
    if (error || !data) return null;
    const text = await data.text();
    if (!text) return null;
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

export async function writePublicSnapshotJsonAdmin(
  objectPath: string,
  payload: unknown
): Promise<boolean> {
  const cleanPath = String(objectPath || '').trim().replace(/^\/+/, '');
  if (!cleanPath || cleanPath.includes('..')) return false;

  const cfg = resolveSupabaseServerEnv();
  const client = getSupabaseAdminClient();
  if (!cfg || !client) return false;

  try {
    const body = Buffer.from(JSON.stringify(payload), 'utf8');
    const { error } = await client.storage.from(cfg.storageBucket).upload(cleanPath, body, {
      contentType: 'application/json; charset=utf-8',
      upsert: true,
      cacheControl: '3600',
    });
    return !error;
  } catch {
    return false;
  }
}

export async function findOnlineApplicationsByQueryAdmin(params: {
  rawQuery: string;
  appIdLower: string;
  mobileNorm: string;
}): Promise<Array<Record<string, unknown> & { id: string }>> {
  const client = getSupabaseAdminClient();
  if (!client) return [];

  const filters: string[] = [];
  const safeId = params.rawQuery.replace(/[,()]/g, '').trim();
  const safeAppLower = params.appIdLower.replace(/[,()]/g, '').trim();
  if (safeId) filters.push(`id.eq.${safeId}`);
  if (safeAppLower) filters.push(`app_id_lower.eq.${safeAppLower}`);
  if (params.mobileNorm.length === 11) {
    filters.push(`mobile_norm.eq.${params.mobileNorm}`);
  }
  if (filters.length === 0) return [];

  const { data, error } = await client
    .from('online_applications')
    .select('*')
    .or(filters.join(','))
    .order('applied_at', { ascending: false })
    .limit(25);

  if (error || !data) return [];
  return (data as Array<Record<string, unknown>>).map(decodeRowToDocument);
}

export async function findVerificationRecordAdmin(params: {
  code: string;
  codeLower: string;
  looksLikeReceipt: boolean;
}): Promise<{
  kind: 'receipt' | 'certificate';
  record: Record<string, unknown> & { id: string };
} | null> {
  const client = getSupabaseAdminClient();
  if (!client) return null;

  const safeExact = params.code.replace(/[,()]/g, '').trim();
  const safeLower = params.codeLower.replace(/[,()]/g, '').trim();
  if (!safeLower) return null;

  if (params.looksLikeReceipt) {
    const { data: txRows } = await client
      .from('fee_payment_transactions')
      .select('*')
      .or(`id.eq.${safeExact},id.ilike.${safeLower},receipt_id_lower.eq.${safeLower},trx_id_lower.eq.${safeLower}`)
      .limit(1);
    if (txRows && txRows.length > 0) {
      return {
        kind: 'receipt',
        record: decodeRowToDocument(txRows[0] as Record<string, unknown>),
      };
    }
  }

  const certFilter = `id.eq.${safeExact},id.ilike.${safeLower},verification_code_lower.eq.${safeLower},ref_no_lower.eq.${safeLower}`;
  const [{ data: certRows }, { data: sscRows }] = await Promise.all([
    client.from('certificates').select('*').or(certFilter).limit(1),
    client.from('ssc_testimonials').select('*').or(certFilter).limit(1),
  ]);

  if (certRows && certRows.length > 0) {
    return {
      kind: 'certificate',
      record: decodeRowToDocument(certRows[0] as Record<string, unknown>),
    };
  }
  if (sscRows && sscRows.length > 0) {
    return {
      kind: 'certificate',
      record: decodeRowToDocument(sscRows[0] as Record<string, unknown>),
    };
  }
  return null;
}

export async function findStaffAccountForLoginAdmin(params: {
  rawId: string;
  lowerId: string;
  mobileNorm: string;
}): Promise<(Record<string, unknown> & { id: string }) | null> {
  const client = getSupabaseAdminClient();
  if (!client) return null;

  const safeExact = params.rawId.replace(/[,()]/g, '').trim();
  const safeLower = params.lowerId.replace(/[,()]/g, '').trim();
  const clauses: string[] = [];
  if (safeExact) clauses.push(`id.eq.${safeExact}`);
  if (safeLower) {
    clauses.push(`id.ilike.${safeLower}`);
    clauses.push(`username_lower.eq.${safeLower}`);
    clauses.push(`email_lower.eq.${safeLower}`);
  }
  if (params.mobileNorm.length >= 10) {
    clauses.push(`mobile_norm.eq.${params.mobileNorm}`);
  }
  if (clauses.length === 0) return null;

  const { data, error } = await client
    .from('staff_accounts')
    .select('*')
    .or(clauses.join(','))
    .limit(1);
  if (error || !data || data.length === 0) return null;
  return decodeRowToDocument(data[0] as Record<string, unknown>);
}

export async function findTeacherForLoginAdmin(params: {
  rawId: string;
  lowerId: string;
  mobileNorm: string;
}): Promise<(Record<string, unknown> & { id: string }) | null> {
  const client = getSupabaseAdminClient();
  if (!client) return null;

  const safeExact = params.rawId.replace(/[,()]/g, '').trim();
  const safeLower = params.lowerId.replace(/[,()]/g, '').trim();
  const clauses: string[] = [];
  if (safeExact) clauses.push(`id.eq.${safeExact}`);
  if (safeLower) {
    clauses.push(`id.ilike.${safeLower}`);
    clauses.push(`email_lower.eq.${safeLower}`);
  }
  if (params.mobileNorm.length >= 10) {
    clauses.push(`mobile_norm.eq.${params.mobileNorm}`);
  }
  if (clauses.length > 0) {
    const { data, error } = await client
      .from('teachers')
      .select('*')
      .or(clauses.join(','))
      .limit(1);
    if (!error && data && data.length > 0) {
      return decodeRowToDocument(data[0] as Record<string, unknown>);
    }
  }

  // Fallback scan for legacy rows where mobile_norm/email_lower wasn't indexed yet
  // or phone was saved with Bengali digits / +880 / dashes inside data.phone or data.mobile
  const { data: allRows, error: scanErr } = await client
    .from('teachers')
    .select('*')
    .limit(500);
  if (scanErr || !allRows || allRows.length === 0) return null;

  const matchedRow = (allRows as Array<Record<string, unknown>>)
    .map(decodeRowToDocument)
    .find((t) => {
      const tMobile = normalizeBdMobileDigits(t.mobile);
      const tPhone = normalizeBdMobileDigits(t.phone);
      const tId = String(t.id || '').trim().toLowerCase();
      const tEmail = String(t.email || '').trim().toLowerCase();
      return (
        (params.mobileNorm.length >= 10 &&
          (tMobile === params.mobileNorm || tPhone === params.mobileNorm)) ||
        (safeLower && tId === safeLower) ||
        (safeLower && tEmail === safeLower)
      );
    });

  if (!matchedRow) return null;

  // Lazily backfill normalized search indexes without touching password_hash
  const backfilledMobile = normalizeBdMobileDigits(matchedRow.mobile || matchedRow.phone);
  if (backfilledMobile.length >= 10 || matchedRow.email) {
    void client
      .from('teachers')
      .update({
        ...(backfilledMobile.length >= 10 ? { mobile_norm: backfilledMobile } : {}),
        ...(matchedRow.email ? { email_lower: String(matchedRow.email).trim().toLowerCase() } : {}),
      })
      .eq('id', matchedRow.id);
  }

  return matchedRow;
}

// =============================================================================
// Supabase Storage Base64 Media Offloader (Logos, Signatures, Borders, Photos)
// =============================================================================

const MIME_TO_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'image/gif': 'gif',
  'application/pdf': 'pdf',
};

export async function offloadBase64AssetToStorageAdmin(params: {
  dataUri: string;
  folder: string;
  fileStem: string;
  minBytes?: number;
}): Promise<string> {
  const raw = String(params.dataUri || '').trim();
  const minBytes = params.minBytes ?? 32 * 1024;
  if (!raw.startsWith('data:') || raw.length < minBytes) {
    return raw;
  }

  const match = raw.match(/^data:([a-zA-Z0-9.+/-]+);base64,(.+)$/);
  if (!match) return raw;
  const mimeType = match[1].toLowerCase();
  const ext = MIME_TO_EXT[mimeType];
  if (!ext) return raw;

  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.byteLength < minBytes) return raw;

  const cfg = resolveSupabaseServerEnv();
  const client = getSupabaseAdminClient();
  if (!cfg || !client) return raw;

  const hash = createHash('sha256').update(buffer).digest('hex').slice(0, 16);
  const safeFolder = params.folder.replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeStem = params.fileStem.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'asset';
  const objectPath = `${safeFolder}/${safeStem}-${hash}.${ext}`;

  const { error } = await client.storage.from(cfg.storageBucket).upload(objectPath, buffer, {
    contentType: mimeType,
    upsert: true,
    cacheControl: '31536000',
  });
  if (error) return raw;

  const { data } = client.storage.from(cfg.storageBucket).getPublicUrl(objectPath);
  return data?.publicUrl || raw;
}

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
] as const;

export async function offloadPayloadAssetsToStorageAdmin(
  collection: string,
  docId: string,
  payload: Record<string, unknown>,
  minBytes: number = 32 * 1024
): Promise<{ payload: Record<string, unknown>; uploadedCount: number }> {
  const next: Record<string, unknown> = { ...payload };
  let uploadedCount = 0;

  for (const field of ASSET_FIELD_CANDIDATES) {
    const val = next[field];
    if (typeof val === 'string' && val.startsWith('data:') && val.length >= minBytes) {
      const url = await offloadBase64AssetToStorageAdmin({
        dataUri: val,
        folder: collection,
        fileStem: `${docId}-${field}`,
        minBytes,
      });
      if (url !== val) {
        next[field] = url;
        uploadedCount++;
      }
    }
  }

  if (Array.isArray(next.customBorders)) {
    const updatedBorders = [];
    for (let i = 0; i < next.customBorders.length; i++) {
      const b = next.customBorders[i] as Record<string, unknown>;
      if (b && typeof b.url === 'string' && b.url.startsWith('data:') && b.url.length >= minBytes) {
        const url = await offloadBase64AssetToStorageAdmin({
          dataUri: b.url,
          folder: `${collection}_borders`,
          fileStem: `${docId}-border-${i}`,
          minBytes,
        });
        if (url !== b.url) uploadedCount++;
        updatedBorders.push({ ...b, url });
      } else {
        updatedBorders.push(b);
      }
    }
    next.customBorders = updatedBorders;
  }

  return { payload: next, uploadedCount };
}

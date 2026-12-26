/**
 * Pure Backup Verification & DB Health Manifest Utilities (Dry-Run Safe)
 * Never mutates live localStorage or Supabase tables.
 */

export interface BackupTableStat {
  key: string;
  labelBn: string;
  labelEn: string;
  count: number;
  kind: 'array' | 'object' | 'scalar';
}

export interface BackupManifest {
  version: string;
  createdAt: string;
  totalCollections: number;
  totalRecords: number;
  tables: BackupTableStat[];
  checksum: string;
}

export interface BackupDryRunReport {
  valid: boolean;
  errors: string[];
  warnings: string[];
  formatDetected: 'schoolpro_v2' | 'generic_kv' | 'firebase_rtdb' | 'unknown';
  createdAt?: string;
  totalCollections: number;
  totalRecords: number;
  tables: BackupTableStat[];
  checksum: string;
}

const KNOWN_TABLE_LABELS: Record<string, { bn: string; en: string }> = {
  sms_students: { bn: 'শিক্ষার্থী তালিকা', en: 'Students' },
  students: { bn: 'শিক্ষার্থী তালিকা', en: 'Students' },
  sms_teachers: { bn: 'শিক্ষক ও স্টাফ', en: 'Teachers & Staff' },
  teachers: { bn: 'শিক্ষক ও স্টাফ', en: 'Teachers & Staff' },
  sms_exams: { bn: 'পরীক্ষা সেটআপ', en: 'Exams' },
  exam_setup: { bn: 'পরীক্ষা সেটআপ', en: 'Exams' },
  sms_notices: { bn: 'নোটিশ বোর্ড', en: 'Notices' },
  notices: { bn: 'নোটিশ বোর্ড', en: 'Notices' },
  sms_fee_invoices: { bn: 'ফি ইনভয়েস', en: 'Fee Invoices' },
  fee_invoices: { bn: 'ফি ইনভয়েস', en: 'Fee Invoices' },
  sms_payment_history: { bn: 'পেমেন্ট রসিদ', en: 'Payments' },
  fee_payment_transactions: { bn: 'পেমেন্ট রসিদ', en: 'Payments' },
  sms_certificates: { bn: 'সনদপত্র', en: 'Certificates' },
  certificates: { bn: 'সনদপত্র', en: 'Certificates' },
  sms_staff_accounts: { bn: 'স্টাফ অ্যাকাউন্ট', en: 'Staff Accounts' },
  staff_accounts: { bn: 'স্টাফ অ্যাকাউন্ট', en: 'Staff Accounts' },
  sms_master_class_routine: { bn: 'ক্লাস রুটিন', en: 'Class Routine' },
  class_routines: { bn: 'ক্লাস রুটিন', en: 'Class Routine' },
  sms_settings: { bn: 'প্রতিষ্ঠান সেটিংস', en: 'School Settings' },
  settings: { bn: 'প্রতিষ্ঠান সেটিংস', en: 'School Settings' },
};

/**
 * Deterministic lightweight FNV-1a 32-bit hex checksum usable in browser & Node.
 */
export function computeDeterministicChecksum(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0').toUpperCase();
}

function summarizeRecordMap(map: Record<string, unknown>): BackupTableStat[] {
  const stats: BackupTableStat[] = [];
  for (const [key, raw] of Object.entries(map)) {
    let val = raw;
    if (typeof raw === 'string') {
      const trimmed = raw.trim();
      if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
        try {
          val = JSON.parse(trimmed);
        } catch {
          // Keep as scalar string
        }
      }
    }

    const label = KNOWN_TABLE_LABELS[key] || { bn: key, en: key };
    if (Array.isArray(val)) {
      stats.push({ key, labelBn: label.bn, labelEn: label.en, count: val.length, kind: 'array' });
    } else if (val && typeof val === 'object') {
      stats.push({
        key,
        labelBn: label.bn,
        labelEn: label.en,
        count: Object.keys(val as Record<string, unknown>).length,
        kind: 'object',
      });
    } else if (val !== null && val !== undefined && String(val).length > 0) {
      stats.push({ key, labelBn: label.bn, labelEn: label.en, count: 1, kind: 'scalar' });
    }
  }
  return stats.sort((a, b) => b.count - a.count);
}

export function buildBackupManifest(
  snapshotData: Record<string, unknown>,
  version = '2.0',
): BackupManifest {
  const tables = summarizeRecordMap(snapshotData);
  const totalRecords = tables.reduce((sum, t) => sum + t.count, 0);
  const checksum = computeDeterministicChecksum(
    JSON.stringify(
      tables
        .map((t) => `${t.key}:${t.count}`)
        .sort()
        .join('|'),
    ),
  );
  return {
    version,
    createdAt: new Date().toISOString(),
    totalCollections: tables.length,
    totalRecords,
    tables,
    checksum,
  };
}

/**
 * Dry-run validates an uploaded JSON backup WITHOUT writing anything to storage or DB.
 */
export function validateSchoolBackupSnapshot(parsed: unknown): BackupDryRunReport {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      valid: false,
      errors: ['ফাইলটি বৈধ JSON অবজেক্ট নয়।'],
      warnings: [],
      formatDetected: 'unknown',
      totalCollections: 0,
      totalRecords: 0,
      tables: [],
      checksum: '00000000',
    };
  }

  const obj = parsed as Record<string, unknown>;
  let formatDetected: BackupDryRunReport['formatDetected'] = 'unknown';
  let dataMap: Record<string, unknown> = {};
  let createdAt: string | undefined;

  if (obj.data && typeof obj.data === 'object' && !Array.isArray(obj.data)) {
    formatDetected = 'schoolpro_v2';
    dataMap = obj.data as Record<string, unknown>;
    createdAt = typeof obj.createdAt === 'string'
      ? obj.createdAt
      : typeof obj.timestamp === 'string'
        ? obj.timestamp
        : undefined;
  } else if (obj.storage && typeof obj.storage === 'object' && !Array.isArray(obj.storage)) {
    formatDetected = 'schoolpro_v2';
    dataMap = obj.storage as Record<string, unknown>;
    createdAt = typeof obj.exportedAt === 'string' ? obj.exportedAt : undefined;
  } else if (
    Object.keys(obj).some(
      (k) => k === 'students' || k === 'exam_setup' || k === 'sms_students',
    )
  ) {
    formatDetected =
      Object.keys(obj).some((k) => k.startsWith('sms_')) ? 'generic_kv' : 'firebase_rtdb';
    dataMap = obj;
  } else {
    formatDetected = 'unknown';
    dataMap = obj;
    warnings.push('অপরিচিত ব্যাকআপ ফরম্যাট — স্কুল প্রো ব্যাকআপ ফাইল কিনা যাচাই করুন।');
  }

  const tables = summarizeRecordMap(dataMap);
  const totalRecords = tables.reduce((sum, t) => sum + t.count, 0);

  if (tables.length === 0 || totalRecords === 0) {
    errors.push('ব্যাকআপ ফাইলে কোনো রেকর্ড পাওয়া যায়নি (ফাঁকা ফাইল)।');
  }

  const hasStudents = tables.some(
    (t) =>
      (t.key === 'sms_students' || t.key === 'students') && t.count > 0,
  );
  if (tables.length > 0 && !hasStudents) {
    warnings.push('এই ব্যাকআপ ফাইলে শিক্ষার্থী তালিকা (`students` / `sms_students`) পাওয়া যায়নি।');
  }

  const checksum = computeDeterministicChecksum(
    JSON.stringify(
      tables
        .map((t) => `${t.key}:${t.count}`)
        .sort()
        .join('|'),
    ),
  );

  return {
    valid: errors.length === 0 && formatDetected !== 'unknown',
    errors,
    warnings,
    formatDetected,
    createdAt,
    totalCollections: tables.length,
    totalRecords,
    tables,
    checksum,
  };
}

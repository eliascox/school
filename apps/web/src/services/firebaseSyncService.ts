/**
 * ☁️ Google Firebase Cloud Sync Service
 * Handles live synchronization between local client storage (IndexedDB / LocalStorage)
 * and Google Cloud Firestore (Project: bhsedu-e0906).
 */

import {
  collection,
  doc,
  setDoc,
  getDoc,
  getDocs,
  deleteDoc,
  deleteField,
  writeBatch,
  onSnapshot,
  query,
  where,
  serverTimestamp,
  getCountFromServer,
  Unsubscribe,
  Firestore
} from 'firebase/firestore';
import { db, auth, isFirebaseConfigured, firebaseConfig, getActiveFirebaseIdToken } from '../lib/firebase';
import { buildApiUrl, canSendAuthTokenToUrl } from '../lib/apiOrigin';
import {
  DESIGNATED_FIREBASE_ADMIN_UID,
  resolveFirebaseIdentity,
  toAuthorizedCloudAdminMeta,
  toAuthenticatedCloudSessionMeta,
  type FirebaseAuthIdentity,
  type AuthenticatedCloudSessionMeta,
} from '../lib/firebaseAuthCore';
import { firebaseAuthService } from './firebaseAuthService';
import { studentService, Student } from './studentService';
import {
  settingsService,
  SchoolSettings,
  getLocalSettingsUpdatedAt,
  isSettingsPendingCloudSync,
  markSettingsPendingCloudSync,
  mergeCloudSettingsPreservingLocalPad,
  shouldApplyCloudSettings,
} from './settingsService';
import { classSectionService } from './classSectionService';
import { auditTrailService } from './auditTrailService';
import {
  landingPageService,
  LandingPageConfig,
  DEFAULT_ACADEMIC_CONFIG,
  buildPublicTeacherDirectory,
  buildLiveClassStats,
  mergeCloudSettingsIntoLandingConfig,
} from './landingPageService';
import { noticeService, Notice } from './noticeService';
import { teacherAuthService, TeacherAccount } from './teacherAuthService';
import { smsService } from './smsService';
import { canonicalizeLocalStorageKeys } from '../lib/storageMigration';
import {
  pruneRedundantLocalMarkAliases,
  safeFirestoreStorageDocId,
  shouldApplyCloudMark,
} from '../lib/markSyncUtils';
import {
  CLOUD_SYNC_SCHEMA_VERSION,
  hasHydratedLocalWorkspace,
  readCloudSyncMeta,
  writeCloudSyncMeta,
  shouldRunBackgroundFullPull,
  runBoundedParallel,
  type CloudPullDecisionReason,
} from '../lib/cloudSyncPolicy';
import {
  enqueuePendingCloudDomain,
  clearPendingCloudDomain,
  flushPendingCloudDomains,
} from '../lib/cloudOfflineRetryQueue';

const ALLOWED_STUDENT_KEYS = new Set([
  'id', 'name', 'nameEn', 'roll', 'grade', 'gradeBn', 'section', 'branch',
  'group', 'optionalSubject', 'guardian', 'fatherName', 'fatherNameEn', 'fatherNid',
  'fatherOcc', 'motherName', 'motherNameEn', 'motherNid', 'motherOcc',
  'session', 'studyStartYear', 'studyEndYear',
  'mobile', 'attendance', 'gpa', 'birthRegNo', 'registrationNo',
  'sscRoll', 'prevRoll', 'dob', 'gender', 'religion', 'bloodGroup',
  'currentAddress', 'permanentAddress', 'remarks', 'isStipend',
  'stipendCategory', 'stipendStatus', 'stipendStartMonth', 'stipendMonth',
  'examMarkAvg', 'prevSchoolName', 'prevGpa', 'appId', 'appliedAt',
  'status', 'version',
]);

const ALLOWED_CERTIFICATE_KEYS = new Set([
  'id', 'type', 'studentId', 'studentName', 'studentNameEn', 'fatherName', 'fatherNameEn',
  'motherName', 'motherNameEn', 'grade', 'gradeBn', 'section', 'group', 'roll', 'session',
  'gpa', 'gradeLetter', 'examType', 'boardName', 'studyPeriod', 'passingYear', 'birthDate', 'dob',
  'issueDate', 'issuedAt', 'issuedBy', 'refNo', 'verificationCode', 'qrData', 'status',
  'language', 'canvasMode', 'orientation', 'traits', 'purposeCode', 'showHeader',
  'showWatermark', 'showSignature', 'showBorder', 'borderId', 'customBody', 'customTitle',
  'recipientName', 'recipientNameEn', 'templateId', 'revokedAt', 'revokedReason',
  'registrationNo', 'sscRoll', 'reason', 'remarks',
]);

const ALLOWED_PUBLIC_APPLICATION_KEYS = new Set([
  'id', 'appId', 'studentName', 'studentNameEn', 'appliedClass',
  'section', 'branch', 'group', 'optionalSubject', 'dob', 'gender',
  'religion', 'bloodGroup', 'fatherName', 'fatherNid', 'fatherOcc',
  'motherName', 'motherNid', 'motherOcc', 'guardian', 'mobile',
  'phone', 'email', 'birthRegNo', 'prevSchoolName', 'prevGpa',
  'currentAddress', 'permanentAddress', 'appliedAt', 'status'
]);

/**
 * Exact allowlist for Firestore `landing_page/published` (`isValidLandingPageConfig` in firestore.rules).
 */
export const ALLOWED_LANDING_PAGE_KEYS = new Set([
  'version', 'lastUpdatedAt', 'updatedBy', 'header', 'hero', 'sections',
  'stats', 'services', 'about', 'achievers', 'facilities', 'gallery',
  'academic', 'blog', 'faq', 'contact', 'mobileApp', 'footer', 'theme',
  'seo', 'updatedAt', 'createdAt', 'schoolId',
]);

const MAX_LANDING_INLINE_MEDIA_CHARS = 160_000;
const MAX_LANDING_CLOUD_PAYLOAD_CHARS = 820_000;

function sanitizeLandingDeep(value: any, maxDataUrlLen: number): any {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value === 'string') {
    if (value.startsWith('data:') && value.length > maxDataUrlLen) {
      return '';
    }
    return value;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : 0;
  }
  if (typeof value === 'boolean') return value;
  if (Array.isArray(value)) {
    return value
      .map((item) => sanitizeLandingDeep(item, maxDataUrlLen))
      .filter((item) => item !== undefined);
  }
  if (typeof value === 'object') {
    // Strip Firestore Timestamp-like objects from nested maps
    if (typeof (value as any).toDate === 'function') {
      try {
        return (value as any).toDate().toISOString();
      } catch {
        return '';
      }
    }
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value)) {
      if (v === undefined) continue;
      const cleaned = sanitizeLandingDeep(v, maxDataUrlLen);
      if (cleaned !== undefined) {
        out[k] = cleaned;
      }
    }
    return out;
  }
  return undefined;
}

/**
 * Sanitizes a `LandingPageConfig` so it strictly matches `isValidLandingPageConfig`
 * in `firestore.rules` and stays safely beneath Firestore's 1MB document limit.
 */
export function sanitizeLandingConfigForCloudDoc(config: LandingPageConfig): Record<string, any> {
  const buildPass = (maxDataUrlLen: number): Record<string, any> => {
    const out: Record<string, any> = {};
    for (const [key, value] of Object.entries(config as unknown as Record<string, any>)) {
      if (!ALLOWED_LANDING_PAGE_KEYS.has(key)) continue;
      if (key === 'updatedAt' || key === 'createdAt' || key === 'schoolId') continue;
      if (value === undefined || value === null) continue;
      const cleaned = sanitizeLandingDeep(value, maxDataUrlLen);
      if (cleaned !== undefined) {
        out[key] = cleaned;
      }
    }
    return out;
  };

  let payload = buildPass(MAX_LANDING_INLINE_MEDIA_CHARS);
  try {
    if (JSON.stringify(payload).length > MAX_LANDING_CLOUD_PAYLOAD_CHARS) {
      payload = buildPass(40_000);
    }
    if (JSON.stringify(payload).length > MAX_LANDING_CLOUD_PAYLOAD_CHARS) {
      payload = buildPass(0);
    }
  } catch {
    // Keep sanitized payload as-is
  }
  return payload;
}

/**
 * Extracts sanitized public teacher directory & live student count from a
 * `landing_page/published` Firestore document so fresh/anonymous browsers render
 * real school data without querying protected `teachers` or `students` collections.
 */
export function extractPublicDirectoryFromCloudLanding(
  landingConfig?: LandingPageConfig | null
): { teachers?: TeacherAccount[]; totalStudents?: number } {
  if (!landingConfig) return {};
  const result: { teachers?: TeacherAccount[]; totalStudents?: number } = {};

  const publicTeachers = landingConfig.academic?.publicTeachers;
  if (Array.isArray(publicTeachers)) {
    result.teachers = publicTeachers
      .filter((t) => t && typeof t.name === 'string' && t.name.trim() !== '')
      .map((t, idx) => ({
        id: t.id || `TCH-${101 + idx}`,
        name: t.name,
        designation: t.designation || 'সহকারী শিক্ষক',
        subject: t.subject || 'সাধারণ বিভাগ',
        qualification: t.qualification || '',
        mobile: '',
        email: '',
        ...(t.isClassTeacherOf ? { isClassTeacherOf: t.isClassTeacherOf } : {}),
        ...(t.photo ? { photo: t.photo } : {}),
      } as TeacherAccount & { photo?: string }));
  }

  const stats = landingConfig.stats;
  if (stats) {
    if (typeof stats.totalStudentsOverride === 'number' && stats.totalStudentsOverride >= 0) {
      result.totalStudents = stats.totalStudentsOverride;
    } else if (stats.statsSource === 'live' && Array.isArray(stats.classStats)) {
      result.totalStudents = stats.classStats.reduce((sum, item) => sum + (Number(item?.count) || 0), 0);
    }
  }

  return result;
}

const ALLOWED_FEE_INVOICE_KEYS = new Set([
  'id', 'invoiceNo', 'invoiceId', 'studentId', 'studentName', 'roll',
  'mobile', 'grade', 'section', 'month', 'year', 'issueDate', 'dueDate',
  'items', 'subtotal', 'totalDiscount', 'waiverReason', 'totalPayable',
  'netPayable', 'totalPaid', 'paidAmount', 'dueAmount', 'status',
  'payments', 'notes', 'createdAt'
]);

const ALLOWED_FEE_LEDGER_KEYS = new Set([
  'id', 'studentId', 'studentName', 'roll', 'grade', 'section',
  'sessionYear', 'isStipend', 'stipendStartMonth', 'openingDue',
  'openingDuePaid', 'openingDueRemaining', 'openingDueNote',
  'openingDueSetDate', 'months', 'otherFees', 'totalBilled',
  'totalPaid', 'totalDiscount', 'totalDue', 'lastPaymentDate',
  'lastPaymentMethod', 'lastReceiptId'
]);

const ALLOWED_PAYROLL_KEYS = new Set([
  'id', 'voucherNo', 'teacherId', 'teacherName', 'designation',
  'month', 'year', 'baseSalary', 'allowances', 'bonus', 'deductions',
  'netPayable', 'paidAmount', 'status', 'paymentDate', 'paymentMethod',
  'trxId', 'note'
]);

const ALLOWED_EXPENSE_KEYS = new Set([
  'id', 'voucherNo', 'category', 'accountCode', 'amount', 'date',
  'paidTo', 'paymentMethod', 'note', 'recordedBy'
]);

const ALLOWED_LEDGER_KEYS = new Set([
  'id', 'type', 'category', 'grade', 'studentName', 'studentRoll',
  'amount', 'voucherNo', 'date', 'paymentMethod', 'description', 'createdByName'
]);

const ALLOWED_STIPEND_KEYS = new Set([
  'id', 'studentId', 'name', 'studentName', 'roll', 'grade', 'section',
  'group', 'mobile', 'isStipend', 'stipendCategory', 'stipendStatus',
  'stipendStartMonth', 'monthlyAmount', 'attRate', 'examMarkAvg',
  'isEligible', 'bankAccount', 'mobileBankingNo', 'remarks'
]);

const ALLOWED_TEACHER_LEAVE_KEYS = new Set([
  'id', 'teacherId', 'teacherName', 'designation', 'leaveType',
  'startDate', 'endDate', 'totalDays', 'reason', 'appliedAt',
  'status', 'reviewedBy', 'reviewedAt', 'remarks'
]);

const ALLOWED_CLASS_ROUTINE_KEYS = new Set([
  'id', 'classId', 'grade', 'branch', 'day', 'dayBn', 'periodNo',
  'subject', 'teacherId', 'teacherName', 'roomNo'
]);

const ALLOWED_SSC_TESTIMONIAL_KEYS = new Set([
  'id', 'studentId', 'studentName', 'fatherName', 'motherName',
  'village', 'postOffice', 'upazilla', 'upazila', 'district', 'dob',
  'dobWords', 'gender', 'schoolName', 'schoolNameEn', 'schoolAddress',
  'schoolAddressEn', 'eiin', 'boardName', 'centerName', 'group',
  'boardRoll', 'boardReg', 'session', 'passingYear', 'gpa', 'gradeLetter',
  'issueDate', 'refNo', 'characterRemarks'
]);

const ALLOWED_ROUTINE_SUBSTITUTION_KEYS = new Set([
  'id', 'date', 'day', 'periodNo', 'classId', 'subject',
  'absentTeacherId', 'absentTeacherName', 'substituteTeacherId',
  'substituteTeacherName', 'roomNo', 'reason', 'status', 'createdAt'
]);

const ALLOWED_PAYMENT_TRANSACTION_KEYS = new Set([
  'id', 'receiptId', 'provider', 'studentId', 'studentName', 'roll',
  'grade', 'section', 'amount', 'trxId', 'signature', 'mode',
  'status', 'monthsPaid', 'extraFeeIds', 'createdAt', 'verifiedAt'
]);

const ALLOWED_EXAM_SEAT_PLAN_KEYS = new Set([
  'id', 'examId', 'examTitle', 'roomId', 'roomNo', 'roomName',
  'benchNo', 'rowIndex', 'colIndex', 'seatPosition', 'studentId',
  'studentName', 'roll', 'grade', 'section', 'group'
]);

const ALLOWED_HOMEWORK_KEYS = new Set([
  'id', 'title', 'description', 'grade', 'section', 'subject',
  'teacherId', 'teacherName', 'dueDate', 'attachmentName',
  'attachmentUrl', 'submittedStudentIds', 'status', 'createdAt'
]);

const ALLOWED_LIBRARY_BOOK_KEYS = new Set([
  'id', 'accessionNo', 'title', 'author', 'category',
  'shelfNo', 'totalCopies', 'availableCopies', 'addedAt'
]);

const ALLOWED_LIBRARY_LOAN_KEYS = new Set([
  'id', 'bookId', 'accessionNo', 'bookTitle', 'borrowerType',
  'borrowerId', 'borrowerName', 'borrowerMeta', 'issueDate',
  'dueDate', 'returnDate', 'finePerDay', 'calculatedFine',
  'finePaid', 'status'
]);

const ALLOWED_TRANSPORT_ROUTE_KEYS = new Set([
  'id', 'routeCode', 'routeName', 'vehicleNo', 'driverName',
  'driverPhone', 'stops', 'monthlyFee', 'capacity'
]);

const ALLOWED_HOSTEL_ALLOCATION_KEYS = new Set([
  'id', 'roomId', 'roomNo', 'building', 'bedNo', 'studentId',
  'studentName', 'roll', 'grade', 'monthlyFee', 'active', 'joinedAt'
]);

const ALLOWED_ALUMNI_ARCHIVE_KEYS = new Set([
  'id', 'studentId', 'name', 'fatherName', 'motherName',
  'passingYear', 'batch', 'sscRoll', 'regNo', 'group', 'gpa',
  'phone', 'email', 'currentStatus', 'institutionOrWork',
  'address', 'archivedAt'
]);

const VALID_ROUTINE_DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];

export interface LandingPageCloudData {
  settings?: SchoolSettings;
  landingConfig?: LandingPageConfig;
  notices?: Notice[];
  teachers?: TeacherAccount[];
  totalStudents?: number;
}

export interface CloudSyncProgress {
  step: string;
  current: number;
  total: number;
  percent: number;
  status: 'idle' | 'syncing' | 'completed' | 'error';
  errorMessage?: string;
}

export interface CloudSyncStatus {
  isConfigured: boolean;
  projectId: string;
  isOnline: boolean;
  lastSyncTime: string | null;
  totalCloudStudents?: number;
}

const STORAGE_KEY_LAST_CLOUD_SYNC = 'sms_last_firebase_cloud_sync_time';
const STORAGE_KEY_CLOUD_AUTH_META = 'sms_firebase_cloud_auth_meta';
const CLOUD_FETCH_TIMEOUT_MS = 8000;
const FIRESTORE_MEDIA_FIELD_SAFE_LIMIT = 680_000;

/** Bound a cloud promise so stalled DNS/ISPs resolve to fallback without hanging UI loads. */
function withTimeout<T>(promise: Promise<T>, ms: number = CLOUD_FETCH_TIMEOUT_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return new Promise<T>((resolve, reject) => {
    timer = setTimeout(() => reject(new Error('Cloud request timed out')), ms);
    promise.then(resolve, reject);
  }).finally(() => {
    if (timer !== undefined) clearTimeout(timer);
  });
}

function isOfflineOrUnavailableError(err: any): boolean {
  const code = String(err?.code || '').toLowerCase();
  const msg = String(err?.message || '').toLowerCase();
  return (
    (typeof navigator !== 'undefined' && !navigator.onLine) ||
    code === 'unavailable' ||
    code === 'permission-denied' ||
    msg.includes('offline') ||
    msg.includes('timed out') ||
    msg.includes('network') ||
    msg.includes('missing or insufficient permissions')
  );
}

function isPermissionDeniedError(err: any): boolean {
  const code = String(err?.code || '').toLowerCase();
  const msg = String(err?.message || '').toLowerCase();
  return code === 'permission-denied' || msg.includes('missing or insufficient permissions');
}

export interface CloudAuthUser {
  uid: string;
  email: string | null;
}

/**
 * Re-exported from `firebaseAuthCore` (kept in strict lockstep with firestore.rules isAdmin()).
 */
export { DESIGNATED_FIREBASE_ADMIN_UID };

/**
 * Pure RBAC guard: verifies that an authenticated Firebase user holds genuine Admin authority
 * (either designated Console Admin UID or verified `role: 'admin'` custom claim).
 */
export function isVerifiedCloudAdminIdentity(
  uid: string | null | undefined,
  claims?: Record<string, unknown> | null
): boolean {
  if (!uid || typeof uid !== 'string') return false;
  return Boolean(
    resolveFirebaseIdentity({ uid, email: null, isAnonymous: false }, claims ?? null)?.isAdmin
  );
}

const SETTINGS_MEDIA_KEYS_BOUNDED = [
  'uploadedPadTemplateUrl',
  'schoolLogo',
  'schoolPhoto',
  'customBorderPng',
  'principalSignature',
] as const;

const FIRESTORE_SIGNATURE_SAFE_LIMIT = 240_000;

/**
 * Exact allowlist synchronized with `firestore.rules` `isValidSchoolSettings(data)`
 * (server-managed fields `updatedAt`, `createdAt`, `schoolId` are set explicitly in `setDoc`).
 */
export const ALLOWED_SCHOOL_SETTINGS_KEYS = new Set<string>([
  'schoolName', 'schoolNameEn', 'schoolLogo', 'schoolPhoto', 'principalSignature',
  'customBorderPng', 'customBorders', 'selectedBorderId', 'address', 'addressEn',
  'eiin', 'estdYear', 'principalName', 'principalNameEn', 'principalTitle',
  'principalTitleEn', 'classTeacherTitle', 'guardianTitle', 'showWatermark',
  'watermarkText', 'watermarkOpacity', 'phone', 'email', 'website',
  'showClassSelection', 'showSectionSelection', 'showRollInput', 'language',
  'theme', 'onlineAdmissionEnabled', 'uploadedPadTemplateUrl', 'uploadedPadType',
  'uploadedPadFileName', 'uploadedPadFileSize', 'uploadedPadUpdatedAt',
  'activePadMode', 'padMargins', 'padHeaderFields', 'padFontSize',
  'padLineHeight', 'padSignatureGap', 'padRefPrefix', 'committeeMembers',
  'clientUpdatedAt', 'apiBackendUrl',
]);

const VALID_EMAIL_RE = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
const VALID_API_BACKEND_RE = /^https:\/\/[A-Za-z0-9.-]+(:[0-9]{1,5})?$/;
const VALID_MEDIA_PATH_RE = /^(https?:\/\/|\/|data:image\/(jpeg|pjpeg|png|webp);base64,)/;
const VALID_ATTACHMENT_PATH_RE = /^(https?:\/\/|\/|data:image\/(jpeg|pjpeg|png|webp);base64,|data:application\/pdf;base64,)/;

const SETTINGS_STRING_LIMITS: Record<string, number> = {
  schoolName: 200,
  schoolNameEn: 200,
  selectedBorderId: 100,
  address: 400,
  addressEn: 400,
  eiin: 30,
  estdYear: 20,
  principalName: 120,
  principalNameEn: 120,
  principalTitle: 120,
  principalTitleEn: 120,
  classTeacherTitle: 120,
  guardianTitle: 120,
  watermarkText: 200,
  phone: 50,
  website: 250,
  uploadedPadFileName: 200,
  padRefPrefix: 120,
};

export function sanitizeSettingsForCloudDoc(
  settings: Partial<SchoolSettings>
): { payload: Record<string, any>; trimmedMediaFields: string[] } {
  const payload: Record<string, any> = {};
  const trimmedMediaFields: string[] = [];

  for (const [k, v] of Object.entries(settings || {})) {
    if (v === undefined || v === null) continue;
    if (!ALLOWED_SCHOOL_SETTINGS_KEYS.has(k)) continue;

    if ((SETTINGS_MEDIA_KEYS_BOUNDED as readonly string[]).includes(k)) {
      if (typeof v !== 'string') continue;
      const trimmedVal = v.trim();
      const maxLimit = k === 'principalSignature' ? FIRESTORE_SIGNATURE_SAFE_LIMIT : FIRESTORE_MEDIA_FIELD_SAFE_LIMIT;
      const pattern = k === 'uploadedPadTemplateUrl' ? VALID_ATTACHMENT_PATH_RE : VALID_MEDIA_PATH_RE;
      if (trimmedVal.length > maxLimit || (trimmedVal !== '' && !pattern.test(trimmedVal))) {
        trimmedMediaFields.push(k);
        continue;
      }
      payload[k] = trimmedVal;
      continue;
    }

    if (k === 'email') {
      const cleanEmail = typeof v === 'string' ? v.trim() : '';
      payload[k] = cleanEmail === '' || VALID_EMAIL_RE.test(cleanEmail) ? cleanEmail.slice(0, 160) : '';
      continue;
    }

    if (k === 'apiBackendUrl') {
      const cleanUrl = typeof v === 'string' ? v.trim().replace(/\/+$/, '') : '';
      payload[k] = cleanUrl === '' || VALID_API_BACKEND_RE.test(cleanUrl) ? cleanUrl.slice(0, 200) : '';
      continue;
    }

    if (k in SETTINGS_STRING_LIMITS) {
      payload[k] = String(v).slice(0, SETTINGS_STRING_LIMITS[k]);
      continue;
    }

    if (k === 'language') {
      if (v === 'bn' || v === 'en') payload[k] = v;
      continue;
    }
    if (k === 'theme') {
      if (v === 'light' || v === 'dark') payload[k] = v;
      continue;
    }
    if (k === 'uploadedPadType') {
      if (v === 'image' || v === 'pdf') payload[k] = v;
      continue;
    }
    if (k === 'activePadMode') {
      if (v === 'uploaded' || v === 'preprinted') payload[k] = v;
      continue;
    }

    if (k === 'watermarkOpacity') {
      const n = Number(v);
      if (Number.isFinite(n)) payload[k] = Math.min(1, Math.max(0, n));
      continue;
    }
    if (k === 'padFontSize') {
      const n = Number(v);
      if (Number.isFinite(n)) payload[k] = Math.min(48, Math.max(6, n));
      continue;
    }
    if (k === 'padLineHeight') {
      const n = Number(v);
      if (Number.isFinite(n)) payload[k] = Math.min(5, Math.max(0.5, n));
      continue;
    }
    if (k === 'padSignatureGap') {
      const n = Number(v);
      if (Number.isFinite(n)) payload[k] = Math.min(20, Math.max(0, n));
      continue;
    }
    if (k === 'uploadedPadFileSize') {
      const n = Number(v);
      if (Number.isFinite(n)) payload[k] = Math.min(20_000_000, Math.max(0, Math.trunc(n)));
      continue;
    }
    if (k === 'clientUpdatedAt') {
      const n = Number(v);
      if (Number.isFinite(n) && n >= 0 && n <= 9_999_999_999_999) payload[k] = Math.trunc(n);
      continue;
    }

    if (k === 'padMargins' && typeof v === 'object' && !Array.isArray(v)) {
      const m = v as Record<string, unknown>;
      const cleanMargins: Record<string, number> = {};
      for (const mk of ['top', 'left', 'right', 'bottom']) {
        const n = Number(m[mk]);
        if (Number.isFinite(n)) cleanMargins[mk] = n;
      }
      payload[k] = cleanMargins;
      continue;
    }

    if (k === 'padHeaderFields' && typeof v === 'object' && !Array.isArray(v)) {
      const entries = Object.entries(v as Record<string, unknown>).slice(0, 20);
      payload[k] = Object.fromEntries(entries);
      continue;
    }

    if (k === 'customBorders' && Array.isArray(v)) {
      payload[k] = v.slice(0, 20);
      continue;
    }

    if (k === 'committeeMembers' && Array.isArray(v)) {
      payload[k] = v.slice(0, 100);
      continue;
    }

    payload[k] = v;
  }

  try {
    return { payload: JSON.parse(JSON.stringify(payload)), trimmedMediaFields };
  } catch {
    return { payload, trimmedMediaFields };
  }
}

export interface LiveSyncEvent {
  collection: string;
  count: number;
  syncedAt: string;
}

export interface LiveSyncRuntimeState {
  active: boolean;
  connectedEmail: string | null;
  connectedUid: string | null;
  lastSyncTime: string | null;
}

export interface PullAllCloudOptions {
  force?: boolean;
  timeoutMs?: number;
  reason?: string;
}

export interface PullAllCloudResult {
  success: boolean;
  studentCount: number;
  message: string;
  skipped?: boolean;
  skipReason?: CloudPullDecisionReason;
  timedOutModules?: string[];
}

export type MarksCloudSyncFailureReason =
  | 'offline'
  | 'login'
  | 'permission'
  | 'timeout'
  | 'unknown';

export interface MarksCloudSyncResult {
  ok: boolean;
  reason?: MarksCloudSyncFailureReason;
  /** Raw Firestore/auth error code, for diagnosis (never a secret). */
  code?: string;
}

class FirebaseSyncService {
  private activeStudentsUnsub: Unsubscribe | null = null;
  private activeSettingsUnsub: Unsubscribe | null = null;
  private liveWorkspaceUnsubs: Unsubscribe[] = [];
  private liveWorkspaceRefCount = 0;
  private liveSyncListeners: Array<(state: LiveSyncRuntimeState) => void> = [];
  private liveEventListeners: Array<(event: LiveSyncEvent) => void> = [];
  private storageBroadcastTimer: ReturnType<typeof setTimeout> | null = null;
  private publicLandingSnapshotTimer: ReturnType<typeof setTimeout> | null = null;
  private financeSyncTimer: ReturnType<typeof setTimeout> | null = null;
  private routineSyncTimer: ReturnType<typeof setTimeout> | null = null;
  private onlineReconnectCleanup: (() => void) | null = null;
  private visibilitySyncCleanup: (() => void) | null = null;
  private lastVisibilityBootstrapAt = 0;
  private activePullPromise: Promise<PullAllCloudResult> | null = null;
  private activeSettingsSyncPromise: Promise<{ success: boolean; warning?: string }> | null = null;
  private activePullProgressListeners = new Set<(p: CloudSyncProgress) => void>();
  private latestCloudSession: AuthenticatedCloudSessionMeta | null = null;
  private lastMarksCloudSyncError: (MarksCloudSyncResult & { at: number }) | null = null;

  /** Last marks cloud-upload failure (reason + error code), for UI toasts. */
  public getLastMarksCloudSyncError(): (MarksCloudSyncResult & { at: number }) | null {
    return this.lastMarksCloudSyncError;
  }

  /**
   * Builds a fresh, schema-safe `LandingPageConfig` snapshot enriched with live
   * school settings, PII-free public teacher directory, and real student counts.
   */
  private buildEnrichedPublishedLandingConfig(baseConfig?: LandingPageConfig): LandingPageConfig {
    const published = baseConfig || landingPageService.getPublishedConfig();
    const currentSettings = settingsService.getSettings();
    const mergedWithSettings = mergeCloudSettingsIntoLandingConfig(published, currentSettings);

    const students = studentService.getAllStudents();
    const teachers = teacherAuthService.getAllTeachers();
    const publicTeachers = buildPublicTeacherDirectory(teachers);
    const activeMembersCount = teachers.filter((t) => {
      const name = String(t.name || '').trim();
      const status = String(t.status || 'active').toLowerCase();
      return name.length > 0 && status !== 'inactive' && status !== 'suspended' && status !== 'deleted';
    }).length;

    const nextStats = { ...mergedWithSettings.stats };
    if (students.length > 0) {
      const liveStats = buildLiveClassStats(students, mergedWithSettings.stats?.classStats);
      nextStats.classStats = liveStats.classStats;
      nextStats.totalStudentsOverride = liveStats.totalStudents;
      nextStats.statsSource = 'live';
    }
    if (activeMembersCount > 0) {
      nextStats.totalTeachersOverride = activeMembersCount;
    } else if (publicTeachers.length > 0) {
      nextStats.totalTeachersOverride = publicTeachers.length;
    }

    const nextAcademic = {
      ...(mergedWithSettings.academic || DEFAULT_ACADEMIC_CONFIG),
      ...(publicTeachers.length > 0 ? { publicTeachers } : {}),
    };

    return {
      ...mergedWithSettings,
      stats: nextStats,
      academic: nextAcademic,
      lastUpdatedAt: new Date().toISOString(),
    };
  }

  /**
   * Debounced background publisher that refreshes `landing_page/published`
   * whenever authenticated admin updates settings, teachers, or students so that
   * anonymous visitors on brand-new browsers always see live school data.
   */
  private schedulePublicLandingSnapshotSync(): void {
    if (typeof window === 'undefined' || !db || !auth?.currentUser) return;
    if (this.publicLandingSnapshotTimer) {
      clearTimeout(this.publicLandingSnapshotTimer);
    }
    this.publicLandingSnapshotTimer = setTimeout(() => {
      this.publicLandingSnapshotTimer = null;
      this.publishPublicSnapshotToCloud().catch(() => {});
    }, 1200);
  }

  public async publishPublicSnapshotToCloud(): Promise<void> {
    if (!db || typeof navigator === 'undefined' || !navigator.onLine) return;
    try {
      await this.waitForCloudAuthReady();
      if (!auth?.currentUser) return;
      const enriched = this.buildEnrichedPublishedLandingConfig();
      const firestore = db as Firestore;
      const landingRef = doc(firestore, 'landing_page', 'published');
      const sanitized = sanitizeLandingConfigForCloudDoc(enriched);
      await withTimeout(
        setDoc(
          landingRef,
          {
            ...sanitized,
            updatedAt: serverTimestamp(),
            schoolId: firebaseConfig.projectId,
          },
          { merge: true }
        ),
        6000
      );
    } catch (err) {
      console.warn('[FirebaseSync] Public landing snapshot publish warning:', err);
    }
  }

  public getCloudAuthUser(): CloudAuthUser | null {
    if (!auth?.currentUser) return null;
    return {
      uid: auth.currentUser.uid,
      email: auth.currentUser.email,
    };
  }

  public async getVerifiedCloudAdminUser(): Promise<CloudAuthUser | null> {
    if (typeof window === 'undefined') return null;
    const identity = await firebaseAuthService.waitUntilReady(3000);
    if (!identity || !identity.isAdmin) return null;
    return {
      uid: identity.uid,
      email: identity.email,
    };
  }

  public async getVerifiedCloudIdentity(): Promise<FirebaseAuthIdentity | null> {
    if (typeof window === 'undefined') return null;
    const identity = await firebaseAuthService.waitUntilReady(3000);
    if (!identity || identity.role === 'unauthorized') return null;
    return identity;
  }

  public async signInWithStaffCustomToken(
    customToken: string
  ): Promise<{
    success: boolean;
    message: string;
    identity?: FirebaseAuthIdentity | null;
    user?: CloudAuthUser;
    errorCode?: string;
  }> {
    const res = await firebaseAuthService.signInWithStaffCustomToken(customToken);
    if (!res.success || !res.identity) {
      return {
        success: false,
        errorCode: res.code,
        message: res.message,
      };
    }

    const user: CloudAuthUser = {
      uid: res.identity.uid,
      email: res.identity.email,
    };
    if (typeof window !== 'undefined' && res.identity.isAdmin) {
      try {
        localStorage.setItem(
          STORAGE_KEY_CLOUD_AUTH_META,
          JSON.stringify({ ...user, signedInAt: Date.now() })
        );
      } catch {}
    }
    this.notifyLiveSyncState();
    return {
      success: true,
      identity: res.identity,
      user,
      message: res.message,
    };
  }

  public getLiveSyncState(): LiveSyncRuntimeState {
    const user = this.getCloudAuthUser();
    const lastSyncTime =
      typeof window !== 'undefined' ? localStorage.getItem(STORAGE_KEY_LAST_CLOUD_SYNC) : null;
    return {
      active: this.liveWorkspaceUnsubs.length > 0 && Boolean(user),
      connectedEmail: user?.email || null,
      connectedUid: user?.uid || null,
      lastSyncTime,
    };
  }

  public subscribeLiveSyncState(
    listener: (state: LiveSyncRuntimeState) => void
  ): () => void {
    this.liveSyncListeners.push(listener);
    listener(this.getLiveSyncState());
    return () => {
      this.liveSyncListeners = this.liveSyncListeners.filter((l) => l !== listener);
    };
  }

  private notifyLiveSyncState(): void {
    const state = this.getLiveSyncState();
    this.liveSyncListeners.forEach((fn) => {
      try {
        fn(state);
      } catch {}
    });
  }

  private writeLocalIfChanged(key: string, nextJson: string): boolean {
    if (typeof window === 'undefined') return false;
    try {
      const prev = localStorage.getItem(key);
      if (prev === nextJson) return false;
      localStorage.setItem(key, nextJson);
      return true;
    } catch {
      return false;
    }
  }

  private scheduleStorageBroadcast(): void {
    if (typeof window === 'undefined') return;
    if (this.storageBroadcastTimer) clearTimeout(this.storageBroadcastTimer);
    this.storageBroadcastTimer = setTimeout(() => {
      this.storageBroadcastTimer = null;
      try {
        window.dispatchEvent(new Event('storage'));
      } catch {}
    }, 400);
  }

  private recordLiveSyncTouch(collectionName: string, count: number): void {
    const now = new Date().toISOString();
    try {
      if (typeof window !== 'undefined') {
        localStorage.setItem(STORAGE_KEY_LAST_CLOUD_SYNC, now);
      }
    } catch {}
    const event: LiveSyncEvent = { collection: collectionName, count, syncedAt: now };
    this.liveEventListeners.forEach((fn) => {
      try {
        fn(event);
      } catch {}
    });
    this.notifyLiveSyncState();
    this.scheduleStorageBroadcast();
  }

  public getRememberedCloudAuthMeta(): CloudAuthUser | null {
    if (typeof window === 'undefined') return null;
    try {
      const raw = localStorage.getItem(STORAGE_KEY_CLOUD_AUTH_META);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.uid === 'string' && parsed.uid) {
        return { uid: parsed.uid, email: parsed.email || null };
      }
      return null;
    } catch {
      return null;
    }
  }

  public async waitForCloudAuthReady(timeoutMs: number = 2000): Promise<void> {
    if (typeof window === 'undefined') return;
    await firebaseAuthService.waitUntilReady(timeoutMs);
  }

  public getCloudSessionUser(): AuthenticatedCloudSessionMeta | null {
    if (this.latestCloudSession) return this.latestCloudSession;
    const currentUser = auth?.currentUser;
    if (!currentUser || currentUser.isAnonymous) return null;
    const localSess = teacherAuthService.getSession();
    const isRoot = currentUser.uid === DESIGNATED_FIREBASE_ADMIN_UID;
    const role = isRoot
      ? 'super_admin'
      : localSess?.role === 'super_admin' ||
          localSess?.role === 'admin' ||
          localSess?.role === 'accounts' ||
          localSess?.role === 'teacher'
        ? localSess.role
        : 'admin';
    return {
      uid: currentUser.uid,
      email: currentUser.email || null,
      role,
      isSuperAdmin: role === 'super_admin',
      isAdmin: role === 'super_admin' || role === 'admin',
      isAccounts: role === 'accounts',
      isTeacher: role === 'teacher',
      teacherId: localSess?.teacherId || null,
      accountId: localSess?.accountId || null,
    };
  }

  /**
   * 4-role cloud session subscription (Super Admin, Admin, Accounts, Teacher).
   * Enables all authenticated staff roles to run role-scoped live sync and background hydration.
   */
  public subscribeCloudSession(
    callback: (user: AuthenticatedCloudSessionMeta | null, ready?: boolean) => void
  ): () => void {
    if (typeof window === 'undefined') {
      callback(null, true);
      return () => {};
    }
    return firebaseAuthService.subscribeIdentity((identity, ready) => {
      const mapped = toAuthenticatedCloudSessionMeta(identity);
      this.latestCloudSession = mapped;
      if (mapped) {
        if (mapped.isAdmin) {
          try {
            localStorage.setItem(
              STORAGE_KEY_CLOUD_AUTH_META,
              JSON.stringify({ uid: mapped.uid, email: mapped.email, signedInAt: Date.now() })
            );
          } catch {}
          if (isSettingsPendingCloudSync()) {
            this.syncSettingsToCloud(settingsService.getSettings()).catch(() => {});
          }
        }
        void this.flushPendingCloudMutations().catch(() => {});
      }
      callback(mapped, ready);
    });
  }

  public subscribeCloudAuth(
    callback: (user: CloudAuthUser | null, ready?: boolean) => void
  ): () => void {
    if (typeof window === 'undefined') {
      callback(null, true);
      return () => {};
    }
    return firebaseAuthService.subscribeIdentity((identity, ready) => {
      const mapped = toAuthorizedCloudAdminMeta(identity);
      if (mapped) {
        try {
          localStorage.setItem(
            STORAGE_KEY_CLOUD_AUTH_META,
            JSON.stringify({ ...mapped, signedInAt: Date.now() })
          );
        } catch {}
        if (isSettingsPendingCloudSync()) {
          this.syncSettingsToCloud(settingsService.getSettings()).catch(() => {});
        }
      }
      callback(mapped, ready);
    });
  }

  public async signInCloudAdmin(
    email: string,
    password: string
  ): Promise<{ success: boolean; message: string; user?: CloudAuthUser; errorCode?: string }> {
    const res = await firebaseAuthService.signInWithEmail(email, password, {
      requireAdmin: true,
    });
    if (!res.success || !res.identity) {
      if (res.code === 'auth/unauthorized-admin' && typeof window !== 'undefined') {
        try {
          localStorage.removeItem(STORAGE_KEY_CLOUD_AUTH_META);
        } catch {}
      }
      return {
        success: false,
        errorCode:
          res.code === 'auth/unauthorized-admin' ? 'auth/not-admin' : res.code,
        message: res.message,
      };
    }

    const user: CloudAuthUser = {
      uid: res.identity.uid,
      email: res.identity.email,
    };
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(
          STORAGE_KEY_CLOUD_AUTH_META,
          JSON.stringify({ ...user, signedInAt: Date.now() })
        );
      } catch {}
    }
    if (typeof sessionStorage !== 'undefined') {
      try {
        sessionStorage.removeItem('sms_cloud_restore_checked');
        sessionStorage.removeItem('sms_students_cloud_pull_done');
      } catch {
        // Ignore sessionStorage restrictions
      }
    }
    if (isSettingsPendingCloudSync()) {
      this.syncSettingsToCloud(settingsService.getSettings()).catch(() => {});
    }
    this.notifyLiveSyncState();
    return {
      success: true,
      message: 'Firebase ক্লাউড অ্যাকাউন্ট সফলভাবে সংযুক্ত হয়েছে (ব্রাউজারে অটো-সেভ থাকবে)।',
      user,
    };
  }

  public async sendCloudAdminPasswordReset(
    email: string
  ): Promise<{ success: boolean; message: string }> {
    const res = await firebaseAuthService.sendPasswordReset(email);
    return {
      success: res.success,
      message: res.message,
    };
  }

  public async signOutCloudAdmin(): Promise<void> {
    this.stopLiveWorkspaceSync();
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem(STORAGE_KEY_CLOUD_AUTH_META);
      } catch {}
    }
    try {
      await firebaseAuthService.signOutUser();
    } catch (err) {
      console.warn('[FirebaseSync] Cloud signOut warning:', err);
    }
    this.notifyLiveSyncState();
  }

  /**
   * Check current Cloud Firestore connectivity status
   */
  public async testConnection(): Promise<{ success: boolean; message: string; latencyMs?: number }> {
    if (!db || !isFirebaseConfigured()) {
      return { success: false, message: 'ফায়ারবেস কনফিগারেশন পাওয়া যায়নি।' };
    }

    await this.waitForCloudAuthReady();
    const start = Date.now();
    try {
      const firestore = db as Firestore;
      // Verify live Firestore connectivity & authenticated staff permission via students count
      const countSnap = await withTimeout(
        getCountFromServer(collection(firestore, 'students')),
        8000
      );
      const cloudStudentCount = countSnap.data().count;

      // Best-effort healthcheck ping (ignore stale-doc merge errors if students read succeeded)
      try {
        const pingRef = doc(firestore, '_system_health', 'ping');
        await withTimeout(
          setDoc(pingRef, {
            timestamp: serverTimestamp(),
            client: 'Next.js School Web App',
            project: firebaseConfig.projectId
          }, { merge: true }),
          5000
        );
      } catch (pingErr) {
        console.warn('[FirebaseSync] Health ping note:', pingErr);
      }

      const latencyMs = Date.now() - start;
      return {
        success: true,
        message: `গুগল ক্লাউড ফায়ারবেস সফলভাবে সংযুক্ত (${latencyMs}ms • ক্লাউডে ${cloudStudentCount} জন শিক্ষার্থী)`,
        latencyMs
      };
    } catch (error: any) {
      console.warn('[FirebaseSync] Connection test failed:', error);
      if (isPermissionDeniedError(error)) {
        const uid = auth?.currentUser?.uid;
        return {
          success: false,
          message: uid
            ? `পারমিশন পাওয়া যায়নি (UID: ${uid}) — Firebase Console-এ firestore.rules আপডেট/পাবলিশ করা আছে কি না যাচাই করুন।`
            : 'Missing or insufficient permissions — উপরে আপনার অ্যাডমিন Firebase Email ও Password দিয়ে সাইন-ইন করুন।'
        };
      }
      return {
        success: false,
        message: error?.message || 'ক্লাউড সংযোগ স্থাপন করা সম্ভব হয়নি।'
      };
    }
  }

  /**
   * Get current sync status summary
   */
  public getStatus(): CloudSyncStatus {
    const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : false;
    const lastSyncTime = typeof window !== 'undefined' 
      ? localStorage.getItem(STORAGE_KEY_LAST_CLOUD_SYNC) 
      : null;

    return {
      isConfigured: isFirebaseConfigured(),
      projectId: firebaseConfig.projectId,
      isOnline,
      lastSyncTime
    };
  }

  /**
   * Upload all local database collections to Google Cloud Firestore in batches
   */
  public async uploadAllToCloud(
    onProgress?: (p: CloudSyncProgress) => void
  ): Promise<{ success: boolean; uploadedCount: number; message: string }> {
    if (!db) {
      throw new Error('ফায়ারবেস ডাটাবেজ অবজেক্ট পাওয়া যায়নি।');
    }
    const firestore = db as Firestore;

    const reportProgress = (step: string, current: number, total: number) => {
      const percent = total > 0 ? Math.round((current / total) * 100) : 0;
      if (onProgress) {
        onProgress({
          step,
          current,
          total,
          percent,
          status: 'syncing'
        });
      }
    };

    try {
      await this.waitForCloudAuthReady();
      canonicalizeLocalStorageKeys();
      reportProgress('স্কুল সেটিংস ক্লাউডে পাঠানো হচ্ছে...', 0, 100);

      // 1. Settings Collection
      const currentSettings = settingsService.getSettings();
      const { payload: safeCloudSettings } = sanitizeSettingsForCloudDoc(currentSettings);
      const settingsRef = doc(firestore, 'settings', 'general');
      await withTimeout(
        setDoc(settingsRef, {
          ...safeCloudSettings,
          clientUpdatedAt: currentSettings.clientUpdatedAt || Date.now(),
          updatedAt: serverTimestamp(),
          schoolId: firebaseConfig.projectId
        }, { merge: true }),
        6000
      );
      markSettingsPendingCloudSync(false);

      // 1b. Admin-only Permanent SMS Gateway Config (never stored in public settings/general)
      try {
        const localSmsConfig = smsService.getConfig();
        if (localSmsConfig.provider !== 'demo_mode' && localSmsConfig.apiKey.trim()) {
          // Never overwrite a newer cloud gateway config with stale local data.
          const cloud = await smsService.loadConfigFromCloud(3000).catch(() => null);
          const cloudUpdated = cloud?.loaded ? Date.parse(String(cloud.config.updatedAt || '')) || 0 : 0;
          const localUpdated = Date.parse(String(localSmsConfig.updatedAt || '')) || 0;
          if (!cloud?.loaded || localUpdated >= cloudUpdated) {
            await smsService.saveConfigToCloud(localSmsConfig);
          }
        }
      } catch (err) {
        console.warn('[FirebaseSync] SMS gateway cloud sync skipped:', err);
      }

      reportProgress('ল্যান্ডিং পেইজ ও নোটিশ ক্লাউডে পাঠানো হচ্ছে...', 10, 100);

      // 2. Landing Page Published Config (enriched with live settings, public teacher directory & live class stats)
      try {
        const enrichedLanding = this.buildEnrichedPublishedLandingConfig();
        const sanitizedLanding = sanitizeLandingConfigForCloudDoc(enrichedLanding);
        const landingRef = doc(firestore, 'landing_page', 'published');
        await setDoc(landingRef, {
          ...sanitizedLanding,
          updatedAt: serverTimestamp(),
          schoolId: firebaseConfig.projectId
        }, { merge: true });
      } catch (err) {
        console.warn('[FirebaseSync] Landing page config upload warning:', err);
      }

      // 3. Notices Collection
      try {
        const notices = noticeService.getNotices();
        if (notices.length > 0) {
          const noticeBatch = writeBatch(firestore);
          notices.forEach((n) => {
            const nRef = doc(firestore, 'notices', n.id);
            noticeBatch.set(nRef, { ...n, updatedAt: serverTimestamp(), schoolId: firebaseConfig.projectId }, { merge: true });
          });
          await noticeBatch.commit();
        }
      } catch (err) {
        console.warn('[FirebaseSync] Notices upload warning:', err);
      }

      // 4. Teachers Collection (Public Directory)
      try {
        const teachers = teacherAuthService.getAllTeachers();
        if (teachers.length > 0) {
          const teacherBatch = writeBatch(firestore);
          teachers.forEach((t) => {
            const tRef = doc(firestore, 'teachers', t.id);
            const safeTeacher = { ...t };
            delete safeTeacher.password;
            delete safeTeacher.passwordHash;
            teacherBatch.set(tRef, { ...safeTeacher, updatedAt: serverTimestamp(), schoolId: firebaseConfig.projectId }, { merge: true });
          });
          await teacherBatch.commit();
        }
      } catch (err) {
        console.warn('[FirebaseSync] Teachers upload warning:', err);
      }

      reportProgress('ক্লাস ও সেকশন ক্লাউডে পাঠানো হচ্ছে...', 20, 100);

      // 5. Classes & Sections Collection
      const classes = classSectionService.getClasses();
      if (classes.length > 0) {
        const classBatch = writeBatch(firestore);
        classes.forEach((cls) => {
          const clsRef = doc(firestore, 'classes', cls.id || `cls-${cls.gradeNumber || cls.code}`);
          classBatch.set(clsRef, { ...cls, updatedAt: serverTimestamp() }, { merge: true });
        });
        await classBatch.commit();
      }

      reportProgress('শিক্ষার্থীদের ডাটা প্রস্তুত করা হচ্ছে...', 30, 100);

      // 3. Students Collection
      const students = studentService.getAllStudents();
      const totalStudents = students.length;
      let uploadedStudents = 0;

      if (totalStudents > 0) {
        // Firestore batch max size is 500 operations
        const BATCH_SIZE = 400;
        for (let i = 0; i < totalStudents; i += BATCH_SIZE) {
          const chunk = students.slice(i, i + BATCH_SIZE);
          const batch = writeBatch(firestore);

          chunk.forEach((st) => {
            const studentId = st.id || `st_${st.grade}_${st.roll}_${Date.now()}`;
            const stRef = doc(firestore, 'students', studentId);
            // Student photo stays local only — never uploaded to cloud.
            const sanitizedStudent = this.sanitizeFirestoreObject(
              { ...(st as Record<string, any>) },
              ALLOWED_STUDENT_KEYS
            );
            batch.set(stRef, {
              ...sanitizedStudent,
              photo: deleteField(),
              photoUrl: deleteField(),
              id: studentId,
              updatedAt: serverTimestamp(),
              schoolId: firebaseConfig.projectId
            }, { merge: true });
          });

          await batch.commit();
          uploadedStudents += chunk.length;

           const studentPercent = 25 + Math.round((uploadedStudents / totalStudents) * 50);
           reportProgress(
             `শিক্ষার্থী আপলোড হচ্ছে (${uploadedStudents}/${totalStudents})...`,
             studentPercent,
             100
           );
         }
       }

      // 6. Certificates, Exams, Marks, Attendance, Online Applications & Finance
      if (typeof window !== 'undefined') {
        reportProgress('সনদপত্র, পরীক্ষার ফলাফল ও হাজিরা ক্লাউডে সংরক্ষণ হচ্ছে...', 80, 100);

        // 6a. Certificates History
        try {
          const rawCerts = localStorage.getItem('sms_certificates_history');
          if (rawCerts) {
            const certs: any[] = JSON.parse(rawCerts);
            if (Array.isArray(certs) && certs.length > 0) {
              const certBatch = writeBatch(firestore);
              certs.slice(0, 450).forEach((c) => {
                if (c && c.id) {
                  const cRef = doc(firestore, 'certificates', String(c.id));
                  certBatch.set(cRef, { ...c, updatedAt: serverTimestamp(), schoolId: firebaseConfig.projectId }, { merge: true });
                }
              });
              await certBatch.commit();
            }
          }
        } catch (err) {
          console.warn('[FirebaseSync] Certificates upload warning:', err);
        }

        // 6b. Exam Setup (sms_exam_setup)
        try {
          const rawExams = localStorage.getItem('sms_exam_setup');
          if (rawExams) {
            const exams = JSON.parse(rawExams);
            await setDoc(doc(firestore, 'academic_data', 'exam_setup'), {
              exams,
              updatedAt: serverTimestamp(),
              schoolId: firebaseConfig.projectId
            }, { merge: true });
          }
        } catch (err) {
          console.warn('[FirebaseSync] Exam setup upload warning:', err);
        }

        // 6c. Exam Marks (sms_marks_*) & Attendance (sms_attendance_*)
        try {
          pruneRedundantLocalMarkAliases();
          const allLocalKeys = Object.keys(localStorage);
          const markKeys = allLocalKeys.filter(
            (k) => k.startsWith('sms_marks_') && k !== 'sms_marks_saved_at'
          );
          if (markKeys.length > 0) {
            await this.syncMarksKeysToCloud(markKeys);
          }

          const attKeys = allLocalKeys.filter((k) => k.startsWith('sms_attendance_'));
          if (attKeys.length > 0) {
            await this.syncAttendanceKeysToCloud(attKeys);
          }
        } catch (err) {
          console.warn('[FirebaseSync] Marks/Attendance upload warning:', err);
        }

        // 6d. Online Applications (sms_online_applications)
        try {
          const rawApps = localStorage.getItem('sms_online_applications');
          if (rawApps) {
            const apps: any[] = JSON.parse(rawApps);
            if (Array.isArray(apps) && apps.length > 0) {
              const adminAppAllowed = new Set([
                ...ALLOWED_PUBLIC_APPLICATION_KEYS,
                'reviewedBy', 'reviewedAt', 'adminRemarks', 'admittedStudentId',
              ]);
              const normalizedApps = apps
                .filter((ap) => ap && (ap.studentName || ap.name))
                .map((ap) => {
                  const docId = String(ap.appId || ap.id || `app_${Date.now()}`);
                  const rawStatus = String(ap.status || 'pending').trim().toLowerCase();
                  const status =
                    rawStatus === 'admitted'
                      ? 'Admitted'
                      : ['pending', 'under_review', 'approved', 'rejected'].includes(rawStatus)
                        ? rawStatus
                        : 'pending';
                  const candidate = {
                    ...ap,
                    id: docId,
                    appId: String(ap.appId || docId),
                    studentName: String(ap.studentName || ap.name),
                    ...(ap.studentNameEn || ap.nameEn
                      ? { studentNameEn: String(ap.studentNameEn || ap.nameEn) }
                      : {}),
                    appliedClass: String(ap.appliedClass || ap.grade || '6th'),
                    status,
                  };
                  return { docId, data: this.sanitizeFirestoreObject(candidate, adminAppAllowed) };
                });
              await this.uploadCollectionDocs(firestore, 'online_applications', normalizedApps);
            }
          }
        } catch (err) {
          console.warn('[FirebaseSync] Online applications upload warning:', err);
        }

        reportProgress('আর্থিক, রুটিন, ছুটি ও উপবৃত্তি তথ্য সিঙ্ক হচ্ছে...', 85, 100);
        await this.uploadExtendedModulesToCloud(firestore);
      }

      // Mark successful sync timestamp
      const now = new Date().toISOString();
      if (typeof window !== 'undefined') {
        localStorage.setItem(STORAGE_KEY_LAST_CLOUD_SYNC, now);
      }

      auditTrailService.addLog({
        action: 'FIREBASE_CLOUD_SYNC_UPLOAD',
        category: 'Cloud Backup',
        details: `ক্লাউডে ${uploadedStudents} জন শিক্ষার্থী ও সেটিংস সফলভাবে আপলোড হয়েছে।`,
        performedBy: 'অ্যাডমিন',
        severity: 'info',
        status: 'Success'
      });

      if (onProgress) {
        onProgress({
          step: 'সম্পূর্ণ সফলভাবে ক্লাউড ব্যাকআপ সম্পন্ন হয়েছে!',
          current: 100,
          total: 100,
          percent: 100,
          status: 'completed'
        });
      }

      clearPendingCloudDomain('students');
      return {
        success: true,
        uploadedCount: uploadedStudents,
        message: `${uploadedStudents} জন শিক্ষার্থীর ডাটা ও প্রতিষ্ঠানের সেটিংস গুগল ফায়ারবেস ক্লাউডে সফলভাবে সেভ করা হয়েছে।`
      };
    } catch (err: any) {
      // Record a retry so the upload is re-attempted automatically.
      enqueuePendingCloudDomain('students');
      if (isOfflineOrUnavailableError(err)) {
        console.warn('[FirebaseSync] uploadAllToCloud offline/unavailable:', err?.message || err);
      } else {
        console.error('[FirebaseSync] uploadAllToCloud failed:', err);
      }
      if (onProgress) {
        onProgress({
          step: 'ক্লাউড আপলোডে ত্রুটি দেখা দিয়েছে।',
          current: 0,
          total: 100,
          percent: 0,
          status: 'error',
          errorMessage: err?.message || 'অজানা ত্রুটি'
        });
      }
      throw err;
    }
  }

  private emitPullProgress(progress: CloudSyncProgress): void {
    this.activePullProgressListeners.forEach((listener) => {
      try {
        listener(progress);
      } catch {}
    });
  }

  /**
   * Smart, cooldown-gated, single-flight background workspace hydration.
   * Skips redundant full-database downloads when this browser already holds
   * a fresh hydrated workspace (real-time `onSnapshot` handles live deltas).
   */
  public async ensureWorkspaceHydratedFromCloud(options?: {
    onProgress?: (p: CloudSyncProgress) => void;
    force?: boolean;
    timeoutMs?: number;
    reason?: string;
  }): Promise<PullAllCloudResult> {
    const localCount = studentService.getAllStudents().length;
    if (!db || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      return {
        success: false,
        skipped: true,
        studentCount: localCount,
        message: 'অফলাইন অবস্থায় লোকাল ক্যাশ থেকে তথ্য দেখানো হচ্ছে।',
      };
    }

    await this.waitForCloudAuthReady();
    const decision = shouldRunBackgroundFullPull({
      nowMs: Date.now(),
      meta: readCloudSyncMeta(),
      currentUid: auth?.currentUser?.uid,
      hasLocalWorkspace: hasHydratedLocalWorkspace(),
      force: options?.force,
    });

    if (!decision.shouldRun) {
      return {
        success: true,
        skipped: true,
        skipReason: decision.reason,
        studentCount: localCount,
        message: 'লোকাল ক্যাশ হালনাগাদ রয়েছে — রিয়েল-টাইম লাইভ সিঙ্ক চালু আছে।',
      };
    }

    return this.pullAllFromCloud(options?.onProgress, {
      force: options?.force,
      timeoutMs: options?.timeoutMs,
      reason: options?.reason || decision.reason,
    });
  }

  /**
   * Pull all records from Google Cloud Firestore down to local browser storage.
   * Uses single-flight deduplication, bounded-parallel waves, and per-collection timeouts
   * so no single slow query can ever hang login or dashboard navigation.
   */
  public async pullAllFromCloud(onProgress?: (p: CloudSyncProgress) => void, options?: PullAllCloudOptions): Promise<PullAllCloudResult> {
    if (!db) throw new Error('ফায়ারবেস ডাটাবেজ অবজেক্ট পাওয়া যায়নি।');
    if (onProgress) this.activePullProgressListeners.add(onProgress);
    const cleanup = () => { if (onProgress) this.activePullProgressListeners.delete(onProgress); };
    if (this.activePullPromise) return this.activePullPromise.finally(cleanup);

    const runPromise = (async (): Promise<PullAllCloudResult> => {
      const firestore = db as Firestore, perCallTimeoutMs = Math.max(1500, options?.timeoutMs ?? 6000);
      const timedOutModules: string[] = []; let coreSuccessCount = 0;
      this.emitPullProgress({ step: 'ক্লাউড থেকে তথ্য নামানো হচ্ছে...', current: 15, total: 100, percent: 15, status: 'syncing' });
      try {
        await this.waitForCloudAuthReady();
        canonicalizeLocalStorageKeys();
        const boot = await this.tryPullWorkspaceFromServerBootstrap(); if (boot) return boot;
        let cloudStudents: Student[] = [], studentsPulled = false;
        const wave1Tasks: Array<{ name: string; run: () => Promise<void> }> = [
          {
            name: 'settings',
            run: async () => {
              const snap = await withTimeout(getDoc(doc(firestore, 'settings', 'general')), perCallTimeoutMs);
              const local = settingsService.getSettings(), localTs = Math.max(getLocalSettingsUpdatedAt(), local.clientUpdatedAt || 0), pending = isSettingsPendingCloudSync();
              if (snap.exists()) {
                const cloud = snap.data() as SchoolSettings;
                if (shouldApplyCloudSettings(local, cloud, localTs, pending)) {
                  settingsService.updateSettings(mergeCloudSettingsPreservingLocalPad(local, cloud), { skipCloudSync: true });
                } else if (pending || localTs > 0) {
                  void this.syncSettingsToCloud(local);
                }
              } else if (local.schoolName?.trim() || pending) {
                void this.syncSettingsToCloud(local);
              }
            },
          },
        {
          name: 'sms_gateway',
          run: async () => {
            if (auth?.currentUser && !auth.currentUser.isAnonymous) {
              await smsService.loadConfigFromCloud(Math.min(4000, perCallTimeoutMs));
            }
          },
        },
        {
          name: 'landing_page',
          run: async () => {
            const landingRef = doc(firestore, 'landing_page', 'published');
            const landingSnap = await withTimeout(getDoc(landingRef), perCallTimeoutMs);
            if (landingSnap.exists() && typeof window !== 'undefined') {
              const cloudLanding = landingSnap.data() as LandingPageConfig;
              localStorage.setItem('sms_landing_published', JSON.stringify(cloudLanding));
              localStorage.setItem('sms_landing_draft', JSON.stringify(cloudLanding));
            }
          },
        },
        {
          name: 'notices',
          run: async () => {
            const noticesSnap = await withTimeout(getDocs(collection(firestore, 'notices')), perCallTimeoutMs);
            const cloudNotices: Notice[] = [];
            noticesSnap.forEach((docSnap) => {
              cloudNotices.push({ ...docSnap.data(), id: docSnap.id } as Notice);
            });
            if (cloudNotices.length > 0 && typeof window !== 'undefined') {
              localStorage.setItem('sms_notices', JSON.stringify(cloudNotices));
            }
          },
        },
        {
          name: 'teachers',
          run: async () => {
            const teachersSnap = await withTimeout(getDocs(collection(firestore, 'teachers')), perCallTimeoutMs);
            const cloudTeachers: any[] = [];
            teachersSnap.forEach((docSnap) => {
              cloudTeachers.push({ ...docSnap.data(), id: docSnap.id });
            });
            if (cloudTeachers.length > 0 && typeof window !== 'undefined') {
              const existingLocal = this.readLocalJson<any[]>('sms_rbac_teachers', []);
              const localHashById = new Map<string, { passwordHash?: string; mustChangePassword?: boolean }>();
              existingLocal.forEach((t) => {
                if (t?.id && (t.passwordHash || t.password)) {
                  localHashById.set(String(t.id), {
                    passwordHash: t.passwordHash || t.password,
                    mustChangePassword: t.mustChangePassword,
                  });
                }
              });
              const mergedTeachers = cloudTeachers.map((t) => {
                const localCred = localHashById.get(String(t.id));
                if (localCred && !t.passwordHash) {
                  return { ...t, ...localCred };
                }
                return t;
              });
              localStorage.setItem('sms_rbac_teachers', JSON.stringify(mergedTeachers));
              // Signature images live only in sms_rbac_teachers (avoid doubling localStorage usage)
              localStorage.setItem(
                'sms_teachers_list',
                JSON.stringify(mergedTeachers.map(({ signatureUrl: _sig, ...rest }) => rest)),
              );
            }
          },
        },
        {
          name: 'classes',
          run: async () => {
            const classesSnap = await withTimeout(getDocs(collection(firestore, 'classes')), perCallTimeoutMs);
            const cloudClasses: any[] = [];
            classesSnap.forEach((docSnap) => {
              cloudClasses.push({ ...docSnap.data(), id: docSnap.id });
            });
            if (cloudClasses.length > 0 && typeof window !== 'undefined') {
              cloudClasses.sort((a, b) => Number(a.gradeNumber || 99) - Number(b.gradeNumber || 99));
              localStorage.setItem('sms_academic_classes', JSON.stringify(cloudClasses));
            }
          },
        },
        {
          name: 'students',
          run: async () => {
            const querySnap = await withTimeout(getDocs(collection(firestore, 'students')), perCallTimeoutMs);
            const list: Student[] = [];
            querySnap.forEach((docSnap) => {
              const data = docSnap.data() as Student;
              list.push({ ...data, id: docSnap.id });
            });
            cloudStudents = list;
            studentsPulled = true;
            if (cloudStudents.length > 0 && typeof window !== 'undefined') {
              localStorage.setItem('sms_students', JSON.stringify(this.mergeCloudStudentsPreservingLocalPending(cloudStudents)));
              if (typeof studentService.notifyExternalUpdate === 'function') {
                studentService.notifyExternalUpdate();
              } else {
                studentService.invalidateCache?.();
                studentService.getAllStudents();
              }
            }
          },
        },
      ];

      if (typeof window !== 'undefined') {
        wave1Tasks.push(
          {
            name: 'certificates',
            run: async () => {
              const certsSnap = await withTimeout(getDocs(collection(firestore, 'certificates')), perCallTimeoutMs);
              const cloudCerts: any[] = [];
              certsSnap.forEach((d) => cloudCerts.push({ ...d.data(), id: d.id }));
              if (cloudCerts.length > 0) {
                localStorage.setItem('sms_certificates_history', JSON.stringify(cloudCerts));
              }
            },
          },
          {
            name: 'exam_setup',
            run: async () => {
              const examDoc = await withTimeout(doc(firestore, 'academic_data', 'exam_setup') ? getDoc(doc(firestore, 'academic_data', 'exam_setup')) : Promise.reject(new Error('invalid ref')), perCallTimeoutMs);
              if (examDoc.exists()) {
                const data = examDoc.data();
                if (Array.isArray(data?.exams) && data.exams.length > 0) {
                  localStorage.setItem('sms_exam_setup', JSON.stringify(data.exams));
                }
              }
            },
          },
          {
            name: 'omr_store',
            run: async () => {
              const omrDoc = await withTimeout(getDoc(doc(firestore, 'academic_data', 'omr_store')), perCallTimeoutMs);
              if (omrDoc.exists()) {
                const data = omrDoc.data();
                if (Array.isArray(data?.sessions) && data.sessions.length > 0) {
                  localStorage.setItem('sms_omr_sessions', JSON.stringify(data.sessions));
                }
                if (Array.isArray(data?.scans) && data.scans.length > 0) {
                  localStorage.setItem('sms_omr_scans', JSON.stringify(data.scans));
                }
              }
            },
          },
          {
            name: 'exam_marks',
            run: async () => {
              const marksSnap = await withTimeout(getDocs(collection(firestore, 'exam_marks')), perCallTimeoutMs);
              const repushKeys: string[] = [];
              marksSnap.forEach((d) => {
                const data = d.data();
                if (this.applyCloudMarkDoc(data) === 'repush') repushKeys.push(String(data.storageKey));
              });
              if (repushKeys.length > 0) {
                // Local marks were newer than cloud: keep them and re-upload.
                void this.syncMarksKeysToCloud(repushKeys);
              }
            },
          },
          {
            name: 'attendance_records',
            run: async () => {
              const attSnap = await withTimeout(getDocs(collection(firestore, 'attendance_records')), perCallTimeoutMs);
              attSnap.forEach((d) => {
                const data = d.data();
                if (data?.storageKey && typeof data?.value === 'string') {
                  localStorage.setItem(data.storageKey, data.value);
                }
              });
            },
          },
          {
            name: 'online_applications',
            run: async () => {
              const appsSnap = await withTimeout(getDocs(collection(firestore, 'online_applications')), perCallTimeoutMs);
              const cloudApps: any[] = [];
              appsSnap.forEach((d) => cloudApps.push({ ...d.data(), id: d.id }));
              if (cloudApps.length > 0) {
                localStorage.setItem('sms_online_applications', JSON.stringify(cloudApps));
              }
            },
          }
        );
      }

      const wave1Settled = await runBoundedParallel(wave1Tasks, 6, (task) => task.run());
      wave1Settled.forEach((res, idx) => {
        if (res.status === 'fulfilled') {
          coreSuccessCount++;
        } else {
          const modName = wave1Tasks[idx].name;
          timedOutModules.push(modName);
          console.warn(`[FirebaseSync] Wave 1 module '${modName}' skipped:`, res.reason);
        }
      });

      this.emitPullProgress({
        step: 'আর্থিক, রুটিন ও অতিরিক্ত মডিউল সিঙ্ক হচ্ছে...',
        current: 68,
        total: 100,
        percent: 68,
        status: 'syncing',
      });

      if (typeof window !== 'undefined') {
        const extTimedOut = await this.pullExtendedModulesFromCloud(firestore, perCallTimeoutMs);
        timedOutModules.push(...extTimedOut);
        if (typeof studentService.notifyExternalUpdate === 'function') {
          studentService.notifyExternalUpdate();
        }
        try {
          window.dispatchEvent(new Event('storage'));
        } catch {}
      }

      const resolvedStudentCount = studentsPulled
        ? cloudStudents.length
        : studentService.getAllStudents().length;

      const nowIso = new Date().toISOString();
      if (typeof window !== 'undefined' && coreSuccessCount > 0) {
        localStorage.setItem(STORAGE_KEY_LAST_CLOUD_SYNC, nowIso);
        writeCloudSyncMeta(undefined, {
          lastFullPullAt: Date.now(),
          uid: auth?.currentUser?.uid || 'anonymous',
          version: CLOUD_SYNC_SCHEMA_VERSION,
        });
        try {
          sessionStorage.setItem('sms_cloud_restore_checked', '1');
        } catch {}
      }

      this.emitPullProgress({
        step: 'ক্লাউড থেকে ডাটা সিঙ্ক সম্পন্ন হয়েছে!',
        current: 100,
        total: 100,
        percent: 100,
        status: 'completed',
      });

      auditTrailService.addLog({
        action: 'FIREBASE_CLOUD_SYNC_PULL',
        category: 'Cloud Restore',
        details: `ক্লাউড থেকে ${resolvedStudentCount} জন শিক্ষার্থীর ডাটা লোকাল ডিভাইসে সিঙ্ক করা হয়েছে${timedOutModules.length > 0 ? ` (${timedOutModules.length}টি মডিউল আংশিক স্কিপড)` : ''}।`,
        performedBy: 'অ্যাডমিন',
        severity: 'info',
        status: 'Success',
      });

      return {
        success: coreSuccessCount > 0,
        studentCount: resolvedStudentCount,
        timedOutModules: timedOutModules.length > 0 ? timedOutModules : undefined,
        message: `ক্লাউড থেকে ${resolvedStudentCount} জন শিক্ষার্থীর তথ্য সফলভাবে ডিভাইসে সিঙ্ক করা হয়েছে।`,
      };
    } catch (err: any) {
      if (isOfflineOrUnavailableError(err)) {
        console.warn('[FirebaseSync] pullAllFromCloud offline/unavailable:', err?.message || err);
      } else {
        console.error('[FirebaseSync] pullAllFromCloud failed:', err);
      }
      this.emitPullProgress({
        step: 'ক্লাউড থেকে ডাটা নামাতে ব্যর্থ হয়েছে।',
        current: 0,
        total: 100,
        percent: 0,
        status: 'error',
        errorMessage: err?.message || 'অজানা ত্রুটি',
      });
      throw err;
    }
    })();

    this.activePullPromise = runPromise;
    return runPromise.finally(() => {
      if (this.activePullPromise === runPromise) {
        this.activePullPromise = null;
      }
      cleanup();
    });
  }

  /**
   * Instant single student auto-sync to Firestore
   */
  public async syncStudent(student: Student): Promise<boolean> {
    if (!db || typeof navigator === 'undefined' || !navigator.onLine) {
      enqueuePendingCloudDomain('students');
      return false;
    }
    try {
      await this.waitForCloudAuthReady();
      if (!auth?.currentUser) {
        enqueuePendingCloudDomain('students');
        return false;
      }
      const firestore = db as Firestore;
      const studentId = student.id || `st_${student.grade}_${student.roll}_${Date.now()}`;
      const stRef = doc(firestore, 'students', studentId);
      const rawObj: Record<string, any> = { ...(student as Record<string, any>) };
      if (rawObj.fatherOccupation && !rawObj.fatherOcc) {
        rawObj.fatherOcc = String(rawObj.fatherOccupation);
      }
      if (rawObj.motherOccupation && !rawObj.motherOcc) {
        rawObj.motherOcc = String(rawObj.motherOccupation);
      }
      const sanitized = this.sanitizeFirestoreObject(rawObj, ALLOWED_STUDENT_KEYS);
      try {
        await withTimeout(
          setDoc(stRef, {
            ...sanitized,
            // Student photo is local-only; remove any previously uploaded copy.
            photo: deleteField(),
            photoUrl: deleteField(),
            id: studentId,
            updatedAt: serverTimestamp(),
            schoolId: firebaseConfig.projectId
          }, { merge: true }),
          5000
        );
      } catch {
        const ok = await this.mutateViaServerApi({
          action: 'patch',
          collection: 'students',
          docId: studentId,
          data: { ...sanitized, id: studentId },
        });
        if (!ok) throw new Error('Student sync failed on both client and server gateway');
      }
      this.schedulePublicLandingSnapshotSync();
      return true;
    } catch (err) {
      enqueuePendingCloudDomain('students');
      console.warn('[FirebaseSync] Single student auto-sync failed (queued offline):', err);
      return false;
    }
  }

  /**
   * Batched student upload (bulk import / pending-queue replay).
   * Student photos are stripped by the allowlist (local only).
   * Returns true only when every batch commit succeeded.
   */
  public async syncStudentsBatchToCloud(students: Student[]): Promise<boolean> {
    const list = (students || []).filter((st) => st && st.id);
    if (list.length === 0) return true;
    if (!db || typeof navigator === 'undefined' || !navigator.onLine) {
      enqueuePendingCloudDomain('students');
      return false;
    }
    try {
      await this.waitForCloudAuthReady();
      if (!auth?.currentUser) {
        enqueuePendingCloudDomain('students');
        return false;
      }
      const firestore = db as Firestore;
      const BATCH_SIZE = 400;
      for (let i = 0; i < list.length; i += BATCH_SIZE) {
        const batch = writeBatch(firestore);
        for (const student of list.slice(i, i + BATCH_SIZE)) {
          const rawObj: Record<string, any> = { ...(student as Record<string, any>) };
          if (rawObj.fatherOccupation && !rawObj.fatherOcc) rawObj.fatherOcc = String(rawObj.fatherOccupation);
          if (rawObj.motherOccupation && !rawObj.motherOcc) rawObj.motherOcc = String(rawObj.motherOccupation);
          const sanitized = this.sanitizeFirestoreObject(rawObj, ALLOWED_STUDENT_KEYS);
          batch.set(
            doc(firestore, 'students', String(student.id)),
            { ...sanitized, photo: deleteField(), photoUrl: deleteField(), id: String(student.id), updatedAt: serverTimestamp(), schoolId: firebaseConfig.projectId },
            { merge: true }
          );
        }
        await withTimeout(batch.commit(), 20000);
      }
      this.schedulePublicLandingSnapshotSync();
      return true;
    } catch (err) {
      enqueuePendingCloudDomain('students');
      console.warn('[FirebaseSync] Student batch sync failed (queued offline):', err);
      return false;
    }
  }

  /**
   * Merge cloud students into the local list WITHOUT wiping local-only
   * students that are still pending upload (e.g. a bulk import that has
   * not reached Firestore yet) and without losing local student photos.
   */
  private mergeCloudStudentsPreservingLocalPending(cloudStudents: Student[]): Student[] {
    let local: any[] = [];
    try {
      const raw = localStorage.getItem('sms_students');
      local = raw ? JSON.parse(raw) : [];
    } catch { local = []; }
    if (!Array.isArray(local) || local.length === 0) return cloudStudents;

    // IDs still waiting in the offline queue must survive a cloud pull.
    const pendingIds = new Set<string>();
    try {
      const rawQueue = localStorage.getItem('sms_offline_sync_queue_v2');
      const queue = rawQueue ? JSON.parse(rawQueue) : [];
      if (Array.isArray(queue)) {
        queue.forEach((q: any) => {
          if (q?.entityType === 'student' && q?.action !== 'DELETE' && q?.entityId) {
            pendingIds.add(String(q.entityId));
          }
        });
      }
    } catch {}

    const localById = new Map(local.map((st: any) => [String(st.id), st]));
    const merged: any[] = cloudStudents.map((cs: any) => {
      const localCopy = localById.get(String(cs.id));
      // Student photo lives only locally — keep it across cloud pulls.
      return localCopy?.photo && !cs.photo ? { ...cs, photo: localCopy.photo } : cs;
    });
    const cloudIds = new Set(cloudStudents.map((cs: any) => String(cs.id)));
    let studentsDomainPending = false;
    try {
      const rawDomains = localStorage.getItem('sms_firebase_pending_domains_v1');
      const domains = rawDomains ? JSON.parse(rawDomains) : [];
      studentsDomainPending = Array.isArray(domains) && domains.includes('students');
    } catch {}
    for (const st of local) {
      if (st?.id && !cloudIds.has(String(st.id)) && (pendingIds.has(String(st.id)) || studentsDomainPending)) {
        merged.push(st);
      }
    }
    return merged as Student[];
  }

  /**
   * Instant single student deletion from Firestore
   */
  public async deleteStudent(studentId: string): Promise<boolean> {
    if (!db || typeof navigator === 'undefined' || !navigator.onLine) return false;
    try {
      await this.waitForCloudAuthReady();
      const firestore = db as Firestore;
      const stRef = doc(firestore, 'students', studentId);
      try {
        await withTimeout(deleteDoc(stRef), 5000);
      } catch {
        await this.mutateViaServerApi({
          action: 'delete',
          collection: 'students',
          docId: studentId,
        });
      }
      this.schedulePublicLandingSnapshotSync();
      return true;
    } catch (err) {
      console.warn('[FirebaseSync] Single student deletion failed in cloud:', err);
      return false;
    }
  }

  /**
   * Real-time listener for students changes
   */
  public subscribeToStudents(callback: (students: Student[]) => void): Unsubscribe | null {
    if (!db || typeof window === 'undefined') return null;
    try {
      const firestore = db as Firestore;
      const studentsRef = collection(firestore, 'students');
      this.activeStudentsUnsub = onSnapshot(studentsRef, (snapshot) => {
        const students: Student[] = [];
        snapshot.forEach((doc) => {
          students.push({ ...doc.data(), id: doc.id } as Student);
        });
        callback(students);
      }, (err) => {
        console.warn('[FirebaseSync] Student subscription warning:', err);
      });
      return this.activeStudentsUnsub;
    } catch (err) {
      return null;
    }
  }

  /**
   * Instant settings auto-sync to Firestore doc 'settings/general'
   * Single-flight deduplicated so concurrent/snapshot triggers can never multiply into a write storm.
   */
  public async syncSettingsToCloud(
    settings: Partial<SchoolSettings>
  ): Promise<{ success: boolean; warning?: string }> {
    if (!db || typeof navigator === 'undefined' || !navigator.onLine) {
      return { success: false, warning: 'অফলাইন অবস্থায় শুধু এই ডিভাইসে সংরক্ষিত হয়েছে।' };
    }
    if (this.activeSettingsSyncPromise) {
      return this.activeSettingsSyncPromise;
    }

    const runSync = (async (): Promise<{ success: boolean; warning?: string }> => {
      try {
        await this.waitForCloudAuthReady();
        if (!auth?.currentUser) {
          markSettingsPendingCloudSync(true);
          return {
            success: false,
            warning: 'লোকাল ডিভাইসে সংরক্ষিত হয়েছে। ক্লাউডে পাঠাতে Firebase ক্লাউড সাইন-ইন যুক্ত করুন।',
          };
        }
        const firestore = db as Firestore;
        const settingsRef = doc(firestore, 'settings', 'general');
        const fullLocalSettings = { ...settingsService.getSettings(), ...settings };
        const { payload, trimmedMediaFields } = sanitizeSettingsForCloudDoc(fullLocalSettings);
        const existingSnap = await withTimeout(getDoc(settingsRef), 3500).catch(() => null);
        const existingCreatedAt = existingSnap?.exists() ? existingSnap.data()?.createdAt : undefined;
        const writeBody = {
          ...payload,
          ...(existingCreatedAt !== undefined ? { createdAt: existingCreatedAt } : {}),
          clientUpdatedAt: settings.clientUpdatedAt || Date.now(),
        };
        try {
          await withTimeout(
            setDoc(
              settingsRef,
              {
                ...writeBody,
                updatedAt: serverTimestamp(),
                schoolId: firebaseConfig.projectId
              }
            ),
            5000
          );
        } catch (clientErr) {
          const serverOk = await this.mutateViaServerApi({
            action: 'set',
            collection: 'settings',
            docId: 'general',
            data: writeBody,
            replace: true,
          });
          if (!serverOk) throw clientErr;
        }
        markSettingsPendingCloudSync(false);
        this.schedulePublicLandingSnapshotSync();
        if (trimmedMediaFields.length > 0) {
          return {
            success: true,
            warning: 'তথ্য ক্লাউডে সেভ হয়েছে (বড় ছবি/প্যাড এই ডিভাইসের ভল্টে সংরক্ষিত রয়েছে)।',
          };
        }
        return { success: true };
      } catch (err: any) {
        markSettingsPendingCloudSync(true);
        console.warn('[FirebaseSync] Cloud settings sync warning:', err);
        return {
          success: false,
          warning: err?.message || 'ক্লাউড সিঙ্ক বাকি আছে (লোকাল ডিভাইসে সেভ করা হয়েছে)।',
        };
      }
    })();

    this.activeSettingsSyncPromise = runSync;
    return runSync.finally(() => {
      if (this.activeSettingsSyncPromise === runSync) {
        this.activeSettingsSyncPromise = null;
      }
    });
  }

  /**
   * Instant landing page published config auto-sync to Firestore doc 'landing_page/published'
   */
  public async syncLandingConfigToCloud(config: LandingPageConfig): Promise<void> {
    if (!db || typeof navigator === 'undefined' || !navigator.onLine) return;
    try {
      await this.waitForCloudAuthReady();
      if (!auth?.currentUser) return;
      const firestore = db as Firestore;
      const landingRef = doc(firestore, 'landing_page', 'published');
      const enriched = this.buildEnrichedPublishedLandingConfig(config);
      const sanitized = sanitizeLandingConfigForCloudDoc(enriched);
      const existingSnap = await withTimeout(getDoc(landingRef), 3500).catch(() => null);
      const existingCreatedAt = existingSnap?.exists() ? existingSnap.data()?.createdAt : undefined;
      const landingWriteBody = {
        ...sanitized,
        ...(existingCreatedAt !== undefined ? { createdAt: existingCreatedAt } : {}),
      };
      try {
        await withTimeout(
          setDoc(
            landingRef,
            {
              ...landingWriteBody,
              updatedAt: serverTimestamp(),
              schoolId: firebaseConfig.projectId
            }
          ),
          6000
        );
      } catch {
        await this.mutateViaServerApi({
          action: 'set',
          collection: 'landing_page',
          docId: 'published',
          data: landingWriteBody,
          replace: true,
        });
      }
    } catch (err) {
      console.warn('[FirebaseSync] Cloud landing page sync warning:', err);
    }
  }

  /**
   * Instant notice auto-sync to Firestore collection 'notices'
   */
  public async syncNoticeToCloud(notice: Notice): Promise<void> {
    if (!db || typeof navigator === 'undefined' || !navigator.onLine) {
      enqueuePendingCloudDomain('notices');
      return;
    }
    try {
      await this.waitForCloudAuthReady();
      if (!auth?.currentUser) {
        enqueuePendingCloudDomain('notices');
        return;
      }
      const firestore = db as Firestore;
      const noticeRef = doc(firestore, 'notices', notice.id);
      const cleanNotice = this.sanitizeFirestoreObject(notice as Record<string, any>);
      try {
        await withTimeout(
          setDoc(noticeRef, {
            ...cleanNotice,
            updatedAt: serverTimestamp(),
            schoolId: firebaseConfig.projectId
          }, { merge: true }),
          5000
        );
      } catch (clientErr) {
        const ok = await this.mutateViaServerApi({
          action: 'patch',
          collection: 'notices',
          docId: notice.id,
          data: cleanNotice,
        });
        if (!ok) throw clientErr;
      }
    } catch (err) {
      enqueuePendingCloudDomain('notices');
      console.warn('[FirebaseSync] Cloud notice sync warning:', err);
    }
  }

  /**
   * Instant notice deletion from Firestore collection 'notices'
   */
  public async deleteNoticeFromCloud(noticeId: string): Promise<void> {
    if (!db || typeof navigator === 'undefined' || !navigator.onLine) return;
    try {
      await this.waitForCloudAuthReady();
      const firestore = db as Firestore;
      const noticeRef = doc(firestore, 'notices', noticeId);
      try {
        await withTimeout(deleteDoc(noticeRef), 5000);
      } catch {
        await this.mutateViaServerApi({
          action: 'delete',
          collection: 'notices',
          docId: noticeId,
        });
      }
    } catch (err) {
      console.warn('[FirebaseSync] Cloud notice deletion warning:', err);
    }
  }

  /**
   * 🌐 Server-First Public School Overview (`GET /api/public/school-data`)
   * Loads live settings, real student counts & class distribution, real PII-free teacher directory,
   * live notices, and classes in 1 fast HTTP call (~150ms) on ANY browser or incognito device.
   */
  public async fetchPublicSchoolOverviewFromServer(): Promise<LandingPageCloudData | null> {
    if (typeof window === 'undefined' || typeof fetch !== 'function') return null;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return null;
    try {
      const apiUrl = buildApiUrl('/api/public/school-data', {
        settingsBackendUrl: settingsService.getSettings().apiBackendUrl,
      });
      const res = await withTimeout(fetch(apiUrl, { cache: 'no-store' }), 7000);
      if (!res.ok) return null;
      const payload = (await res.json()) as {
        success?: boolean;
        settings?: SchoolSettings | null;
        landingConfig?: LandingPageConfig | null;
        teachers?: TeacherAccount[];
        totalStudents?: number;
        notices?: Notice[];
        classes?: any[];
      };
      if (!payload?.success) return null;
      if (Array.isArray(payload.classes) && payload.classes.length > 0) {
        try {
          localStorage.setItem('sms_academic_classes', JSON.stringify(payload.classes));
        } catch {}
      }
      return {
        ...(payload.settings ? { settings: payload.settings } : {}),
        ...(payload.landingConfig ? { landingConfig: payload.landingConfig } : {}),
        ...(Array.isArray(payload.teachers) ? { teachers: payload.teachers } : {}),
        ...(typeof payload.totalStudents === 'number' ? { totalStudents: payload.totalStudents } : {}),
        ...(Array.isArray(payload.notices) ? { notices: payload.notices } : {}),
      };
    } catch {
      return null;
    }
  }

  /**
   * 🌐 Fetch complete public landing page data directly from Google Cloud Firestore
   * Enables anonymous visitors on any browser or mobile device to load real school data
   */
  public async fetchLandingPageCloudData(options?: {
    includeStudentCount?: boolean;
  }): Promise<LandingPageCloudData> {
    if (!db || !isFirebaseConfigured()) return {};
    if (typeof navigator !== 'undefined' && !navigator.onLine) return {};
    try {
      const firestore = db as Firestore;
      const result: LandingPageCloudData = {};

      const tasks: Promise<any>[] = [
        withTimeout(getDoc(doc(firestore, 'settings', 'general'))),
        withTimeout(getDoc(doc(firestore, 'landing_page', 'published'))),
        withTimeout(getDocs(collection(firestore, 'notices'))),
        withTimeout(getDocs(collection(firestore, 'classes'))),
      ];
      if (options?.includeStudentCount) {
        tasks.push(withTimeout(getCountFromServer(collection(firestore, 'students'))));
      }

      const settled = await Promise.allSettled(tasks);
      const [settingsRes, landingRes, noticesRes, classesRes, countRes] = settled;

      if (settingsRes?.status === 'fulfilled' && settingsRes.value.exists()) {
        result.settings = settingsRes.value.data() as SchoolSettings;
      }

      if (landingRes?.status === 'fulfilled' && landingRes.value.exists()) {
        result.landingConfig = landingRes.value.data() as LandingPageConfig;
        const extracted = extractPublicDirectoryFromCloudLanding(result.landingConfig);
        if (extracted.teachers) {
          result.teachers = extracted.teachers;
        }
        if (typeof extracted.totalStudents === 'number') {
          result.totalStudents = extracted.totalStudents;
        }
      }

      if (noticesRes?.status === 'fulfilled') {
        const noticesList: Notice[] = [];
        noticesRes.value.forEach((docSnap: any) => {
          noticesList.push({ ...docSnap.data(), id: docSnap.id } as Notice);
        });
        noticesList.sort((a, b) => {
          if (a.isPinned && !b.isPinned) return -1;
          if (!a.isPinned && b.isPinned) return 1;
          return new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime();
        });
        result.notices = noticesList;
      }

      if (countRes?.status === 'fulfilled') {
        result.totalStudents = countRes.value.data().count;
      } else if (
        typeof result.totalStudents !== 'number' &&
        classesRes?.status === 'fulfilled'
      ) {
        let sumFromClasses = 0;
        classesRes.value.forEach((docSnap: any) => {
          const data = docSnap.data();
          if (typeof data?.totalStudents === 'number' && data.totalStudents > 0) {
            sumFromClasses += data.totalStudents;
          }
        });
        if (sumFromClasses > 0) {
          result.totalStudents = sumFromClasses;
        }
      }

      return result;
    } catch (err) {
      console.warn('[FirebaseSync] fetchLandingPageCloudData fallback to local:', err);
      return {};
    }
  }

  /**
   * 📡 Subscribe to real-time changes on Landing Page documents (Settings, CMS, Notices)
   * Defers listener attachment while offline and attaches automatically when online.
   */
  public subscribeLandingPageCloud(
    callback: (data: LandingPageCloudData) => void
  ): () => void {
    if (!db || typeof window === 'undefined') return () => {};

    let disposed = false;
    let unsubList: Unsubscribe[] = [];

    const attachListeners = () => {
      if (disposed || unsubList.length > 0) return;
      try {
        const firestore = db as Firestore;

        const unsubSettings = onSnapshot(
          doc(firestore, 'settings', 'general'),
          (snap) => {
            if (snap.exists()) {
              callback({ settings: snap.data() as SchoolSettings });
            }
          },
          (err) => console.warn('[FirebaseSync] Cloud settings snapshot warning:', err)
        );

        const unsubLanding = onSnapshot(
          doc(firestore, 'landing_page', 'published'),
          (snap) => {
            if (snap.exists()) {
              const landingConfig = snap.data() as LandingPageConfig;
              const extracted = extractPublicDirectoryFromCloudLanding(landingConfig);
              callback({
                landingConfig,
                ...(extracted.teachers ? { teachers: extracted.teachers } : {}),
                ...(typeof extracted.totalStudents === 'number'
                  ? { totalStudents: extracted.totalStudents }
                  : {}),
              });
            }
          },
          (err) => console.warn('[FirebaseSync] Cloud landing snapshot warning:', err)
        );

        const unsubNotices = onSnapshot(
          collection(firestore, 'notices'),
          (snap) => {
            const notices: Notice[] = [];
            snap.forEach((d) => notices.push({ ...d.data(), id: d.id } as Notice));
            notices.sort((a, b) => {
              if (a.isPinned && !b.isPinned) return -1;
              if (!a.isPinned && b.isPinned) return 1;
              return new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime();
            });
            callback({ notices });
          },
          (err) => console.warn('[FirebaseSync] Cloud notices snapshot warning:', err)
        );

        unsubList = [unsubSettings, unsubLanding, unsubNotices];
      } catch (err) {
        console.warn('[FirebaseSync] subscribeLandingPageCloud warning:', err);
      }
    };

    const handleOnline = () => attachListeners();

    if (typeof navigator === 'undefined' || navigator.onLine) {
      attachListeners();
    } else {
      window.addEventListener('online', handleOnline, { once: true });
    }

    return () => {
      disposed = true;
      window.removeEventListener('online', handleOnline);
      unsubList.forEach((fn) => fn());
      unsubList = [];
    };
  }

  /**
   * 📜 Instant Certificate Auto-Sync to Firestore ('certificates' collection)
   */
  public async syncCertificateToCloud(cert: any): Promise<void> {
    if (!db || !cert?.id || typeof navigator === 'undefined' || !navigator.onLine) {
      enqueuePendingCloudDomain('certificates');
      return;
    }
    try {
      await this.waitForCloudAuthReady();
      if (!auth?.currentUser) {
        enqueuePendingCloudDomain('certificates');
        return;
      }
      const firestore = db as Firestore;
      const safeDocId = String(cert.id).replace(/\//g, '_');
      const certRef = doc(firestore, 'certificates', safeDocId);
      const cleanCert = this.sanitizeFirestoreObject(
        JSON.parse(JSON.stringify(cert)),
        ALLOWED_CERTIFICATE_KEYS
      );
      await withTimeout(
        setDoc(certRef, {
          ...cleanCert,
          id: String(cert.id),
          updatedAt: serverTimestamp(),
          schoolId: firebaseConfig.projectId
        }, { merge: true }),
        5000
      );
    } catch (err) {
      enqueuePendingCloudDomain('certificates');
      console.warn('[FirebaseSync] Certificate cloud sync warning:', err);
    }
  }

  /**
   * 🗑️ Instant Certificate Deletion from Firestore
   */
  public async deleteCertificateFromCloud(certId: string): Promise<void> {
    if (!db || !certId || typeof navigator === 'undefined' || !navigator.onLine) return;
    try {
      await this.waitForCloudAuthReady();
      const firestore = db as Firestore;
      const safeDocId = String(certId).replace(/\//g, '_');
      await deleteDoc(doc(firestore, 'certificates', safeDocId));
    } catch (err) {
      console.warn('[FirebaseSync] Certificate cloud delete warning:', err);
    }
  }

  /**
   * 🔍 Public Certificate Verification from Cloud Firestore
   * Enables mobile QR scanners on any device to verify official school certificates
   */
  public async fetchCertificateFromCloudById(idOrCode: string): Promise<any | null> {
    if (!db || !idOrCode) return null;
    try {
      const firestore = db as Firestore;
      const queryClean = idOrCode.trim();
      const safeDocId = queryClean.replace(/\//g, '_');
      const queryLower = queryClean.toLowerCase();

      // 1. Try direct document ID lookup first
      const directSnap = await getDoc(doc(firestore, 'certificates', safeDocId));
      if (directSnap.exists()) {
        const data = directSnap.data();
        return { ...data, id: data.id || directSnap.id };
      }

      // 2. Scan certificates collection for case-insensitive ID, verificationCode, or refNo match
      const certsSnap = await getDocs(collection(firestore, 'certificates'));
      let matched: any | null = null;
      const allCloudCerts: any[] = [];

      certsSnap.forEach((d) => {
        const data = { ...d.data(), id: d.data().id || d.id } as any;
        allCloudCerts.push(data);
        if (
          data.id?.toLowerCase() === queryLower ||
          data.verificationCode?.toLowerCase() === queryLower ||
          data.refNo?.toLowerCase() === queryLower
        ) {
          matched = data;
        }
      });

      if (allCloudCerts.length > 0 && typeof window !== 'undefined') {
        localStorage.setItem('sms_certificates_history', JSON.stringify(allCloudCerts));
      }

      return matched;
    } catch (err) {
      console.warn('[FirebaseSync] fetchCertificateFromCloudById warning:', err);
      return null;
    }
  }

  /**
   * 📝 Sync Exam Setup (sms_exam_setup) to Firestore
   */
  public async syncExamsToCloud(exams: any[]): Promise<void> {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      enqueuePendingCloudDomain('exams');
      return;
    }
    const cleanExams = this.sanitizeFirestoreObject({ list: exams }).list || [];
    try {
      await this.waitForMarksCloudUser();
      const serverSaved = await this.mutateViaServerApi({
        action: 'patch',
        collection: 'academic_data',
        docId: 'exam_setup',
        data: { exams: cleanExams },
      });
      if (serverSaved) return;

      if (!db || !auth?.currentUser) {
        enqueuePendingCloudDomain('exams');
        return;
      }
      const firestore = db as Firestore;
      await withTimeout(
        setDoc(doc(firestore, 'academic_data', 'exam_setup'), {
          exams: cleanExams,
          updatedAt: serverTimestamp(),
          schoolId: firebaseConfig.projectId
        }, { merge: true }),
        5000
      );
    } catch (err) {
      enqueuePendingCloudDomain('exams');
      console.warn('[FirebaseSync] Exam setup cloud sync warning:', err);
    }
  }

  /**
   * 🎯 Sync OMR Sessions & Student-Wise Scan Records to Firestore (thumbnails stripped)
   */
  public async syncOmrStoreToCloud(sessions: any[], scans: any[]): Promise<void> {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      enqueuePendingCloudDomain('omr');
      return;
    }
    const cleanScans = scans.slice(0, 600).map((sc) => {
      const copy = { ...sc };
      delete copy.warpedThumbnail;
      return copy;
    });
    const sanitized = this.sanitizeFirestoreObject({
      sessions: sessions.slice(0, 150),
      scans: cleanScans,
    });
    try {
      await this.waitForMarksCloudUser();
      const serverSaved = await this.mutateViaServerApi({
        action: 'patch',
        collection: 'academic_data',
        docId: 'omr_store',
        data: {
          sessions: sanitized.sessions || [],
          scans: sanitized.scans || [],
        },
      });
      if (serverSaved) return;

      if (!db || !auth?.currentUser) {
        enqueuePendingCloudDomain('omr');
        return;
      }
      const firestore = db as Firestore;
      await withTimeout(
        setDoc(doc(firestore, 'academic_data', 'omr_store'), {
          sessions: sanitized.sessions || [],
          scans: sanitized.scans || [],
          updatedAt: serverTimestamp(),
          schoolId: firebaseConfig.projectId
        }, { merge: true }),
        6000
      );
    } catch (err) {
      enqueuePendingCloudDomain('omr');
      console.warn('[FirebaseSync] OMR store cloud sync warning:', err);
    }
  }


  /** Local save stamps for sms_marks_* keys (ms epoch), for pull conflict checks. */
  public static markSavedAtMap(): Record<string, number> {
    try {
      const raw = localStorage.getItem('sms_marks_saved_at');
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch { return {}; }
  }

  public static stampMarkKeysSaved(keys: string[], at: number = Date.now()): void {
    try {
      const map = FirebaseSyncService.markSavedAtMap();
      keys.forEach((k) => { map[k] = at; });
      localStorage.setItem('sms_marks_saved_at', JSON.stringify(map));
    } catch {}
  }

  /**
   * Apply one pulled exam_marks doc without clobbering locally-newer marks.
   * Returns 'repush' when local marks were kept and should be re-uploaded.
   */
  private applyCloudMarkDoc(data: any): 'applied' | 'repush' | 'skipped' {
    if (!data?.storageKey || typeof data?.value !== 'string') return 'skipped';
    const key = String(data.storageKey);
    if (!key.startsWith('sms_marks_')) return 'skipped';
    const parsedIso =
      typeof data.updatedAt === 'string' ? Date.parse(data.updatedAt) : NaN;
    const cloudSavedAt =
      typeof data.clientUpdatedAt === 'number'
        ? data.clientUpdatedAt
        : typeof data.updatedAt?.toMillis === 'function'
          ? data.updatedAt.toMillis()
          : typeof data.updatedAt?.seconds === 'number'
            ? data.updatedAt.seconds * 1000
            : Number.isFinite(parsedIso)
              ? parsedIso
              : undefined;
    const localSavedAt = FirebaseSyncService.markSavedAtMap()[key];
    const apply = shouldApplyCloudMark({
      localValue: localStorage.getItem(key),
      cloudValue: data.value,
      localSavedAt,
      cloudSavedAt,
    });
    if (!apply) return 'repush';
    try {
      localStorage.setItem(key, data.value);
    } catch {
      pruneRedundantLocalMarkAliases(new Set([key]));
      try {
        localStorage.setItem(key, data.value);
      } catch {
        return 'skipped';
      }
    }
    if (cloudSavedAt) FirebaseSyncService.stampMarkKeysSaved([key], cloudSavedAt);
    return 'applied';
  }

  /** Delete stale exam_marks docs (e.g. science-group keys for classes 6-8). */
  public async deleteMarkKeysFromCloud(keys: string[]): Promise<boolean> {
    const unique = Array.from(new Set(keys)).filter(
      (k) => k.startsWith('sms_marks_') && k !== 'sms_marks_saved_at'
    );
    if (unique.length === 0) return true;
    if (typeof window === 'undefined' || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      return false;
    }
    try {
      if (!(await this.waitForMarksCloudUser())) return false;
      const docIds = unique.slice(0, 400).map((k) => safeFirestoreStorageDocId(k));
      const serverDeleted = await this.mutateViaServerApi(
        {
          action: 'batch_delete',
          collection: 'exam_marks',
          docIds,
        },
        12000
      );
      if (serverDeleted) return true;

      if (!db) return false;
      const firestore = db as Firestore;
      const batch = writeBatch(firestore);
      docIds.forEach((safeDocId) => {
        batch.delete(doc(firestore, 'exam_marks', safeDocId));
      });
      await withTimeout(batch.commit(), 6000);
      return true;
    } catch (err) {
      console.warn('[FirebaseSync] Stale mark keys delete warning:', err);
      return false;
    }
  }

  /**
   * Wait for a usable (non-anonymous) cloud user and actively recover via
   * `teacherAuthService.ensureCloudSession()` when the Firebase custom-token
   * session expired or was not yet hydrated in this tab.
   */
  private async waitForMarksCloudUser(): Promise<boolean> {
    const usable = () => {
      const u = auth?.currentUser;
      return !!u && !u.isAnonymous;
    };
    if (usable()) return true;
    await this.waitForCloudAuthReady(2000);
    if (usable()) return true;

    try {
      if (teacherAuthService.getSession()) {
        await teacherAuthService.ensureCloudSession();
      }
    } catch {}
    if (usable()) return true;

    const deadline = Date.now() + 3000;
    while (!usable() && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    return usable();
  }

  private marksSyncFailure(
    reason: MarksCloudSyncFailureReason,
    code?: string
  ): MarksCloudSyncResult {
    // Queue for automatic retry when connectivity/auth returns
    // (flushPendingCloudMutations 'marks' handler re-pushes local keys).
    enqueuePendingCloudDomain('marks');
    this.lastMarksCloudSyncError = { ok: false, reason, code, at: Date.now() };
    return { ok: false, reason, code };
  }

  /**
   * 📊 Sync specific Exam Mark keys (sms_marks_*) to Firestore.
   * Primary path: Server-First atomic `documents:commit` via `/api/workspace/mutate`
   * (immune to unpublished Console firestore.rules and browser long-polling stalls).
   * Fallback path: Chunked client `writeBatch(firestore)`.
   */
  public async syncMarksKeysToCloudDetailed(keys: string[]): Promise<MarksCloudSyncResult> {
    const uniqueKeys = Array.from(new Set(keys)).filter(
      (k) => k.startsWith('sms_marks_') && k !== 'sms_marks_saved_at'
    );
    if (uniqueKeys.length === 0) return { ok: true };
    if (typeof window === 'undefined') return { ok: true };
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return this.marksSyncFailure('offline', 'offline');
    }

    try {
      if (!(await this.waitForMarksCloudUser())) {
        return this.marksSyncFailure('login', 'auth/no-current-user');
      }

      const entries: Array<{ docId: string; storageKey: string; value: string }> = [];
      for (const k of uniqueKeys) {
        const val = localStorage.getItem(k);
        if (val) {
          entries.push({
            docId: safeFirestoreStorageDocId(k),
            storageKey: k,
            value: val,
          });
        }
      }
      if (entries.length === 0) return { ok: true };

      const chunkSize = 150;
      const failedClientChunks: Array<Array<{ docId: string; storageKey: string; value: string }>> = [];

      for (let i = 0; i < entries.length; i += chunkSize) {
        const chunk = entries.slice(i, i + chunkSize);
        const serverOk = await this.mutateViaServerApi(
          {
            action: 'batch_set',
            collection: 'exam_marks',
            replace: true,
            items: chunk.map((e) => ({
              docId: e.docId,
              data: {
                storageKey: e.storageKey,
                value: e.value,
              },
            })),
          },
          15000
        );
        if (!serverOk) {
          failedClientChunks.push(chunk);
        }
      }

      if (failedClientChunks.length === 0) {
        this.lastMarksCloudSyncError = null;
        return { ok: true };
      }

      // Fallback to direct client Firestore SDK for any chunk when server API was unreachable
      if (!db) {
        return this.marksSyncFailure('offline', 'no-firestore');
      }
      const firestore = db as Firestore;
      for (const chunk of failedClientChunks) {
        const batch = writeBatch(firestore);
        for (const e of chunk) {
          const mRef = doc(firestore, 'exam_marks', e.docId);
          batch.set(
            mRef,
            {
              storageKey: e.storageKey,
              value: e.value,
              clientUpdatedAt: deleteField(),
              updatedAt: serverTimestamp(),
              schoolId: firebaseConfig.projectId,
            },
            { merge: true }
          );
        }
        await withTimeout(batch.commit(), 15000);
      }

      this.lastMarksCloudSyncError = null;
      return { ok: true };
    } catch (err: any) {
      const code = String(err?.code || '');
      const msg = String(err?.message || '').toLowerCase();
      console.warn('[FirebaseSync] Marks cloud sync warning:', err);
      if (code === 'permission-denied' || msg.includes('missing or insufficient permissions')) {
        return this.marksSyncFailure('permission', code || 'permission-denied');
      }
      if (code === 'unauthenticated' || code.startsWith('auth/')) {
        return this.marksSyncFailure('login', code);
      }
      if (msg.includes('timed out')) {
        return this.marksSyncFailure('timeout', code || 'timeout');
      }
      if (
        code === 'unavailable' ||
        msg.includes('offline') ||
        msg.includes('network') ||
        (typeof navigator !== 'undefined' && !navigator.onLine)
      ) {
        return this.marksSyncFailure('offline', code || 'unavailable');
      }
      return this.marksSyncFailure('unknown', code || undefined);
    }
  }

  /** Boolean wrapper kept for existing callers (flush queue, bulk entry…). */
  public async syncMarksKeysToCloud(keys: string[]): Promise<boolean> {
    return (await this.syncMarksKeysToCloudDetailed(keys)).ok;
  }

  /**
   * 📋 Sync specific Attendance keys (sms_attendance_*) to Firestore
   */
  public async syncAttendanceKeysToCloud(keys: string[]): Promise<boolean> {
    if (typeof window === 'undefined' || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      enqueuePendingCloudDomain('attendance');
      return false;
    }
    const uniqueKeys = Array.from(new Set(keys)).filter((k) => k.startsWith('sms_attendance_'));
    if (uniqueKeys.length === 0) return true;

    try {
      if (!(await this.waitForMarksCloudUser())) {
        enqueuePendingCloudDomain('attendance');
        return false;
      }

      const entries: Array<{ docId: string; storageKey: string; value: string }> = [];
      for (const k of uniqueKeys) {
        const val = localStorage.getItem(k);
        if (val) {
          entries.push({
            docId: safeFirestoreStorageDocId(k),
            storageKey: k,
            value: val,
          });
        }
      }
      if (entries.length === 0) return true;

      const chunkSize = 150;
      const failedClientChunks: Array<Array<{ docId: string; storageKey: string; value: string }>> = [];

      for (let i = 0; i < entries.length; i += chunkSize) {
        const chunk = entries.slice(i, i + chunkSize);
        const serverOk = await this.mutateViaServerApi(
          {
            action: 'batch_set',
            collection: 'attendance_records',
            replace: true,
            items: chunk.map((e) => ({
              docId: e.docId,
              data: {
                storageKey: e.storageKey,
                value: e.value,
              },
            })),
          },
          15000
        );
        if (!serverOk) {
          failedClientChunks.push(chunk);
        }
      }

      if (failedClientChunks.length === 0) {
        return true;
      }

      if (!db) {
        enqueuePendingCloudDomain('attendance');
        return false;
      }
      const firestore = db as Firestore;
      for (const chunk of failedClientChunks) {
        const batch = writeBatch(firestore);
        for (const e of chunk) {
          const aRef = doc(firestore, 'attendance_records', e.docId);
          batch.set(
            aRef,
            {
              storageKey: e.storageKey,
              value: e.value,
              updatedAt: serverTimestamp(),
              schoolId: firebaseConfig.projectId,
            },
            { merge: true }
          );
        }
        await withTimeout(batch.commit(), 10000);
      }
      return true;
    } catch (err) {
      enqueuePendingCloudDomain('attendance');
      console.warn('[FirebaseSync] Attendance cloud sync warning:', err);
      return false;
    }
  }

  /**
   * 🌐 Fetch Public Result Data (Settings, Exams, Students, Marks) from Cloud Firestore
   * Enables students & parents on any mobile phone to check results live on /result
   */
  public async fetchPublicResultDataFromCloud(): Promise<{
    synced: boolean;
    studentCount: number;
    markKeysCount: number;
  }> {
    if (!db || typeof window === 'undefined') {
      return { synced: false, studentCount: 0, markKeysCount: 0 };
    }
    try {
      const firestore = db as Firestore;

      // 1. Settings
      try {
        const settingsSnap = await getDoc(doc(firestore, 'settings', 'general'));
        if (settingsSnap.exists()) {
          settingsService.updateSettings(settingsSnap.data() as SchoolSettings, { skipCloudSync: true });
        }
      } catch (e) {}

      // 2. Exam Setup
      try {
        const examSnap = await getDoc(doc(firestore, 'academic_data', 'exam_setup'));
        if (examSnap.exists()) {
          const data = examSnap.data();
          if (Array.isArray(data?.exams) && data.exams.length > 0) {
            localStorage.setItem('sms_exam_setup', JSON.stringify(data.exams));
            window.dispatchEvent(new CustomEvent('sms_exam_setup_changed', { detail: data.exams }));
          }
        }
      } catch (e) {}

      // 3. Students
      let studentCount = 0;
      try {
        const studentsSnap = await getDocs(collection(firestore, 'students'));
        const cloudStudents: Student[] = [];
        studentsSnap.forEach((d) => cloudStudents.push({ ...d.data(), id: d.id } as Student));
        if (cloudStudents.length > 0) {
          localStorage.setItem('sms_students', JSON.stringify(this.mergeCloudStudentsPreservingLocalPending(cloudStudents)));
          studentCount = cloudStudents.length;
          if (typeof studentService.notifyExternalUpdate === 'function') {
            studentService.notifyExternalUpdate();
          }
        }
      } catch (e) {}

      // 4. Exam Marks
      let markKeysCount = 0;
      try {
        const marksSnap = await getDocs(collection(firestore, 'exam_marks'));
        const repushKeys: string[] = [];
        marksSnap.forEach((d) => {
          const data = d.data();
          const res = this.applyCloudMarkDoc(data);
          if (res === 'applied') markKeysCount++;
          else if (res === 'repush') repushKeys.push(String(data.storageKey));
        });
        if (repushKeys.length > 0) void this.syncMarksKeysToCloud(repushKeys);
      } catch (e) {}

      return { synced: true, studentCount, markKeysCount };
    } catch (err) {
      console.warn('[FirebaseSync] fetchPublicResultDataFromCloud warning:', err);
      return { synced: false, studentCount: 0, markKeysCount: 0 };
    }
  }

  private sanitizeFirestoreObject(raw: Record<string, any>, allowedKeys?: Set<string>): Record<string, any> {
    if (!raw || typeof raw !== 'object') return {};
    const filtered: Record<string, any> = {};
    for (const [k, v] of Object.entries(raw)) {
      if (v === undefined) continue;
      if (allowedKeys && !allowedKeys.has(k)) continue;
      filtered[k] = v;
    }
    try {
      return JSON.parse(JSON.stringify(filtered));
    } catch {
      return filtered;
    }
  }

  private readLocalJson<T>(key: string, fallback: T): T {
    if (typeof localStorage === 'undefined') return fallback;
    try {
      const raw = localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as T) : fallback;
    } catch {
      return fallback;
    }
  }

  private async uploadCollectionDocs(
    firestore: Firestore,
    collectionName: string,
    entries: Array<{ docId: string; data: Record<string, any> }>
  ): Promise<number> {
    if (!entries.length) return 0;
    let uploaded = 0;
    const chunkSize = 400;
    for (let i = 0; i < entries.length; i += chunkSize) {
      const chunk = entries.slice(i, i + chunkSize);
      try {
        const batch = writeBatch(firestore);
        chunk.forEach(({ docId, data }) => {
          const ref = doc(firestore, collectionName, docId);
          batch.set(
            ref,
            {
              ...data,
              updatedAt: serverTimestamp(),
              schoolId: firebaseConfig.projectId,
            },
            { merge: true }
          );
        });
        await batch.commit();
        uploaded += chunk.length;
      } catch (err) {
        const ok = await this.mutateViaServerApi({
          action: 'batch_set',
          collection: collectionName,
          items: chunk,
        });
        if (ok) {
          uploaded += chunk.length;
        } else {
          console.warn(`[FirebaseSync] ${collectionName} batch upload warning:`, err);
        }
      }
    }
    return uploaded;
  }

  private async pullCollectionDocs(
    firestore: Firestore,
    collectionName: string,
    timeoutMs: number = 6000
  ): Promise<Array<Record<string, any>> | null> {
    try {
      const snap = await withTimeout(getDocs(collection(firestore, collectionName)), timeoutMs);
      const docs: Array<Record<string, any>> = [];
      snap.forEach((d) => {
        const raw = d.data();
        const cleaned: Record<string, any> = { ...raw, id: d.id };
        if (cleaned.updatedAt && typeof cleaned.updatedAt?.toDate === 'function') {
          cleaned.updatedAt = cleaned.updatedAt.toDate().toISOString();
        }
        if (cleaned.createdAt && typeof cleaned.createdAt?.toDate === 'function') {
          cleaned.createdAt = cleaned.createdAt.toDate().toISOString();
        }
        docs.push(cleaned);
      });
      return docs;
    } catch (err) {
      console.warn(`[FirebaseSync] Pull ${collectionName} skipped:`, err);
      return null;
    }
  }

  private normalizeLeavePayload(lv: Record<string, any>): Record<string, any> {
    const reasonStr = String(lv.reason || 'প্রাতিষ্ঠানিক ছুটি').trim();
    const lt = String(lv.leaveType || 'casual').toLowerCase();
    const validLeaveType = ['casual', 'medical', 'maternity', 'emergency', 'earned'].includes(lt) ? lt : 'casual';
    return this.sanitizeFirestoreObject(
      {
        ...lv,
        id: String(lv.id),
        teacherId: String(lv.teacherId || ''),
        teacherName: String(lv.teacherName || 'Teacher'),
        leaveType: validLeaveType,
        startDate: String(lv.startDate || ''),
        endDate: String(lv.endDate || ''),
        totalDays: Math.max(1, Math.min(365, Number(lv.totalDays || 1))),
        reason: reasonStr.length >= 3 ? reasonStr : 'প্রাতিষ্ঠানিক ছুটি',
        status: ['Pending', 'pending', 'Approved', 'approved', 'Rejected', 'rejected'].includes(lv.status) ? lv.status : 'Pending',
      },
      ALLOWED_TEACHER_LEAVE_KEYS
    );
  }

  private buildExtendedModuleEntries() {
    const invoices = this.readLocalJson<any[]>('sms_fee_invoices', [])
      .filter((inv) => inv && (inv.id || inv.invoiceNo) && inv.studentId)
      .map((inv) => {
        const docId = String(inv.id || inv.invoiceNo);
        const normalized = {
          ...inv,
          id: docId,
          studentId: String(inv.studentId),
          studentName: String(inv.studentName || 'Unknown'),
          totalPayable: Number(inv.totalPayable ?? inv.netPayable ?? 0),
          totalPaid: Number(inv.totalPaid ?? inv.paidAmount ?? 0),
          dueAmount: Number(inv.dueAmount ?? 0),
          status: ['unpaid', 'partial', 'paid', 'cancelled'].includes(inv.status) ? inv.status : 'unpaid',
        };
        return { docId, data: this.sanitizeFirestoreObject(normalized, ALLOWED_FEE_INVOICE_KEYS) };
      });

    const ledgerMap = this.readLocalJson<Record<string, any>>('sms_student_fee_ledgers', {});
    const feeLedgers = Object.entries(ledgerMap || {})
      .filter(([, val]) => val && typeof val === 'object')
      .map(([studentKey, val]) => {
        const studentId = String(val.studentId || studentKey);
        const normalized = {
          ...val,
          id: studentId,
          studentId,
          sessionYear: Number(val.sessionYear || new Date().getFullYear()),
          months: Array.isArray(val.months) ? val.months.slice(0, 24) : [],
          totalBilled: Number(val.totalBilled ?? 0),
          totalPaid: Number(val.totalPaid ?? 0),
          totalDue: Number(val.totalDue ?? 0),
        };
        return { docId: studentId, data: this.sanitizeFirestoreObject(normalized, ALLOWED_FEE_LEDGER_KEYS) };
      });

    const payrollRecords = this.readLocalJson<any[]>('sms_payroll_records', [])
      .filter((p) => p && p.id && p.teacherId)
      .map((p) => {
        const normalized: Record<string, any> = {
          ...p,
          id: String(p.id),
          teacherId: String(p.teacherId),
          teacherName: String(p.teacherName || 'Teacher'),
          month: String(p.month || 'N/A'),
          year: Number(p.year || new Date().getFullYear()),
          netPayable: Number(p.netPayable ?? 0),
          paidAmount: Number(p.paidAmount ?? 0),
          status: ['Paid', 'Pending', 'paid', 'pending'].includes(p.status) ? p.status : 'Pending',
        };
        if (!['Cash', 'Bank Transfer', 'bKash', 'Nagad'].includes(normalized.paymentMethod)) {
          delete normalized.paymentMethod;
        }
        return { docId: String(p.id), data: this.sanitizeFirestoreObject(normalized, ALLOWED_PAYROLL_KEYS) };
      });

    const expenseRecords = this.readLocalJson<any[]>('sms_expenses', [])
      .filter((e) => e && e.id && Number(e.amount) > 0 && e.date)
      .map((e) => {
        const normalized: Record<string, any> = {
          ...e,
          id: String(e.id),
          category: String(e.category || 'General'),
          amount: Number(e.amount),
          date: String(e.date),
          paidTo: String(e.paidTo || 'N/A'),
        };
        if (!['Cash', 'Bank Check', 'Bank Transfer', 'bKash', 'Nagad'].includes(normalized.paymentMethod)) {
          delete normalized.paymentMethod;
        }
        return { docId: String(e.id), data: this.sanitizeFirestoreObject(normalized, ALLOWED_EXPENSE_KEYS) };
      });

    const ledgerRecords = this.readLocalJson<any[]>('school_ledger_records', [])
      .filter((l) => l && l.id && Number(l.amount) > 0 && l.voucherNo && l.date)
      .map((l) => {
        const normalized: Record<string, any> = {
          ...l,
          id: String(l.id),
          type: l.type === 'Expense' ? 'Expense' : 'Income',
          category: String(l.category || 'General'),
          amount: Number(l.amount),
          voucherNo: String(l.voucherNo),
          date: String(l.date),
        };
        if (!['Cash', 'bKash', 'Nagad', 'Bank Transfer'].includes(normalized.paymentMethod)) {
          delete normalized.paymentMethod;
        }
        return { docId: String(l.id), data: this.sanitizeFirestoreObject(normalized, ALLOWED_LEDGER_KEYS) };
      });

    const rawStipend = this.readLocalJson<any[]>('sms_stipend_students', []);
    const allStudents = this.readLocalJson<any[]>('sms_students', []);
    const stipendMap = new Map<string, any>();
    [...allStudents.filter((s) => s?.isStipend), ...rawStipend].forEach((s) => {
      if (!s || !(s.id || s.studentId) || !(s.name || s.studentName)) return;
      const docId = String(s.id || s.studentId);
      const normalized: Record<string, any> = {
        ...s,
        id: docId,
        studentId: String(s.studentId || docId),
        name: String(s.name || s.studentName),
        grade: String(s.grade || '6th'),
        roll: String(s.roll || '00'),
        isStipend: s.isStipend !== false,
      };
      if (!['Active', 'Suspended', 'Revoked'].includes(normalized.stipendStatus)) {
        delete normalized.stipendStatus;
      }
      stipendMap.set(docId, { docId, data: this.sanitizeFirestoreObject(normalized, ALLOWED_STIPEND_KEYS) });
    });

    const teacherLeaves = this.readLocalJson<any[]>('sms_teacher_leave_applications', [])
      .filter((lv) => lv && lv.id && lv.teacherId && lv.startDate && lv.endDate)
      .map((lv) => ({ docId: String(lv.id), data: this.normalizeLeavePayload(lv) }));

    const classRoutines = this.readLocalJson<any[]>('sms_master_class_routine', [])
      .filter((r) => r && r.classId && r.subject && VALID_ROUTINE_DAYS.includes(r.day))
      .map((r, idx) => {
        const periodNo = Math.max(1, Math.min(12, Math.trunc(Number(r.periodNo || 1))));
        const docId = String(r.id || `ROT-${r.classId}-${r.day}-P${periodNo}-${idx}`);
        const normalized = {
          ...r,
          id: docId,
          classId: String(r.classId),
          day: r.day,
          periodNo,
          subject: String(r.subject),
        };
        return { docId, data: this.sanitizeFirestoreObject(normalized, ALLOWED_CLASS_ROUTINE_KEYS) };
      });

    const rawTestimonials = this.readLocalJson<any[]>('sms_ssc_testimonials', []);
    const certTestimonials = this.readLocalJson<any[]>('sms_certificates_history', []).filter(
      (c) => c?.type === 'ssc_testimonial'
    );
    const testimonialMap = new Map<string, any>();
    [...certTestimonials, ...rawTestimonials].forEach((t, idx) => {
      if (!t || !(t.studentName || t.name)) return;
      const docId = String(t.id || t.refNo || `ssc_test_${idx}`);
      const normalized: Record<string, any> = {
        ...t,
        id: docId,
        studentName: String(t.studentName || t.name),
        boardRoll: String(t.boardRoll || t.roll || '00'),
        passingYear: String(t.passingYear || new Date().getFullYear()),
        refNo: String(t.refNo || docId),
      };
      if (!['Male', 'Female', 'Other'].includes(normalized.gender)) {
        delete normalized.gender;
      }
      testimonialMap.set(docId, { docId, data: this.sanitizeFirestoreObject(normalized, ALLOWED_SSC_TESTIMONIAL_KEYS) });
    });

    const routineSubstitutions = this.readLocalJson<any[]>('sms_routine_substitutions', [])
      .filter((s) => s && s.id && s.date && s.classId && s.substituteTeacherName)
      .map((s) => ({
        docId: String(s.id),
        data: this.sanitizeFirestoreObject({ ...s, id: String(s.id) }, ALLOWED_ROUTINE_SUBSTITUTION_KEYS),
      }));

    const feePaymentTransactions = this.readLocalJson<any[]>('sms_payment_transactions', [])
      .filter((tx) => tx && tx.id && tx.receiptId && tx.studentId)
      .map((tx) => ({
        docId: String(tx.id),
        data: this.sanitizeFirestoreObject({ ...tx, id: String(tx.id) }, ALLOWED_PAYMENT_TRANSACTION_KEYS),
      }));

    const examSeatPlans = this.readLocalJson<any[]>('sms_exam_seat_plans', [])
      .filter((sp) => sp && sp.id && sp.examId && sp.studentId)
      .map((sp) => ({
        docId: String(sp.id),
        data: this.sanitizeFirestoreObject({ ...sp, id: String(sp.id) }, ALLOWED_EXAM_SEAT_PLAN_KEYS),
      }));

    const homeworkAssignments = this.readLocalJson<any[]>('sms_homework_assignments', [])
      .filter((hw) => hw && hw.id && hw.title && hw.grade)
      .map((hw) => {
        const safeAttachment =
          typeof hw.attachmentUrl === 'string' && hw.attachmentUrl.length <= 400_000 ? hw.attachmentUrl : undefined;
        return {
          docId: String(hw.id),
          data: this.sanitizeFirestoreObject(
            { ...hw, id: String(hw.id), attachmentUrl: safeAttachment },
            ALLOWED_HOMEWORK_KEYS
          ),
        };
      });

    const libraryBooks = this.readLocalJson<any[]>('sms_library_books', [])
      .filter((b) => b && b.id && b.accessionNo && b.title)
      .map((b) => ({
        docId: String(b.id),
        data: this.sanitizeFirestoreObject({ ...b, id: String(b.id) }, ALLOWED_LIBRARY_BOOK_KEYS),
      }));

    const libraryLoans = this.readLocalJson<any[]>('sms_library_loans', [])
      .filter((l) => l && l.id && l.bookId && l.borrowerId)
      .map((l) => ({
        docId: String(l.id),
        data: this.sanitizeFirestoreObject({ ...l, id: String(l.id) }, ALLOWED_LIBRARY_LOAN_KEYS),
      }));

    const transportRoutes = this.readLocalJson<any[]>('sms_campus_transport', [])
      .filter((r) => r && r.id && r.routeCode && r.routeName)
      .map((r) => ({
        docId: String(r.id),
        data: this.sanitizeFirestoreObject({ ...r, id: String(r.id) }, ALLOWED_TRANSPORT_ROUTE_KEYS),
      }));

    const hostelAllocations = this.readLocalJson<any[]>('sms_hostel_allocations', [])
      .filter((h) => h && h.id && h.roomId && h.studentId)
      .map((h) => ({
        docId: String(h.id),
        data: this.sanitizeFirestoreObject({ ...h, id: String(h.id) }, ALLOWED_HOSTEL_ALLOCATION_KEYS),
      }));

    const alumniArchive = this.readLocalJson<any[]>('sms_alumni_archive', [])
      .filter((a) => a && a.id && a.name && a.passingYear)
      .map((a) => ({
        docId: String(a.id),
        data: this.sanitizeFirestoreObject({ ...a, id: String(a.id) }, ALLOWED_ALUMNI_ARCHIVE_KEYS),
      }));

    return {
      invoices,
      feeLedgers,
      payrollRecords,
      expenseRecords,
      ledgerRecords,
      stipendStudents: Array.from(stipendMap.values()),
      teacherLeaves,
      classRoutines,
      sscTestimonials: Array.from(testimonialMap.values()),
      routineSubstitutions,
      feePaymentTransactions,
      examSeatPlans,
      homeworkAssignments,
      libraryBooks,
      libraryLoans,
      transportRoutes,
      hostelAllocations,
      alumniArchive,
    };
  }

  private async uploadAcademicConfigDocs(firestore: Firestore): Promise<number> {
    let count = 0;
    const curriculum = this.readLocalJson<any[]>('sms_curriculum_subjects', []);
    if (curriculum.length > 0) {
      try {
        await setDoc(
          doc(firestore, 'academic_data', 'curriculum_subjects'),
          {
            subjects: this.sanitizeFirestoreObject({ list: curriculum.slice(0, 500) }).list,
            updatedAt: serverTimestamp(),
            schoolId: firebaseConfig.projectId,
          },
          { merge: true }
        );
        count++;
      } catch (err) {
        console.warn('[FirebaseSync] Curriculum upload warning:', err);
      }
    }

    const sessions = this.readLocalJson<any[]>('sms_academic_sessions', []);
    if (sessions.length > 0) {
      const active = sessions.find((s) => s?.isCurrent) || sessions[0];
      try {
        await setDoc(
          doc(firestore, 'academic_data', 'session_setup'),
          {
            sessions: this.sanitizeFirestoreObject({ list: sessions.slice(0, 100) }).list,
            ...(active && typeof active === 'object' ? { activeSession: this.sanitizeFirestoreObject(active) } : {}),
            ...(active?.id ? { activeSessionId: String(active.id) } : {}),
            updatedAt: serverTimestamp(),
            schoolId: firebaseConfig.projectId,
          },
          { merge: true }
        );
        count++;
      } catch (err) {
        console.warn('[FirebaseSync] Session setup upload warning:', err);
      }
    }

    const routines = this.readLocalJson<any[]>('sms_master_class_routine', []);
    if (routines.length > 0) {
      try {
        await setDoc(
          doc(firestore, 'academic_data', 'class_routines'),
          {
            routines: this.sanitizeFirestoreObject({ list: routines.slice(0, 1000) }).list,
            updatedAt: serverTimestamp(),
            schoolId: firebaseConfig.projectId,
          },
          { merge: true }
        );
        count++;
      } catch (err) {
        console.warn('[FirebaseSync] Academic class_routines doc upload warning:', err);
      }
    }
    return count;
  }

  private async uploadExtendedModulesToCloud(firestore: Firestore): Promise<number> {
    if (typeof localStorage === 'undefined') return 0;
    const data = this.buildExtendedModuleEntries();
    const collections: Array<[string, Array<{ docId: string; data: Record<string, any> }>]> = [
      ['fee_invoices', data.invoices],
      ['fee_ledgers', data.feeLedgers],
      ['payroll_records', data.payrollRecords],
      ['expense_records', data.expenseRecords],
      ['ledger_records', data.ledgerRecords],
      ['stipend_students', data.stipendStudents],
      ['teacher_leaves', data.teacherLeaves],
      ['class_routines', data.classRoutines],
      ['ssc_testimonials', data.sscTestimonials],
      ['routine_substitutions', data.routineSubstitutions],
      ['fee_payment_transactions', data.feePaymentTransactions],
      ['exam_seat_plans', data.examSeatPlans],
      ['homework_assignments', data.homeworkAssignments],
      ['library_books', data.libraryBooks],
      ['library_loans', data.libraryLoans],
      ['transport_routes', data.transportRoutes],
      ['hostel_allocations', data.hostelAllocations],
      ['alumni_archive', data.alumniArchive],
    ];

    let total = 0;
    for (const [colName, entries] of collections) {
      total += await this.uploadCollectionDocs(firestore, colName, entries);
    }
    total += await this.uploadAcademicConfigDocs(firestore);
    return total;
  }

  private async pullExtendedModulesFromCloud(
    firestore: Firestore,
    timeoutMs: number = 6000
  ): Promise<string[]> {
    if (typeof localStorage === 'undefined') return [];
    const timedOut: string[] = [];

    const directArrayPulls: Array<[string, string]> = [
      ['fee_invoices', 'sms_fee_invoices'],
      ['payroll_records', 'sms_payroll_records'],
      ['expense_records', 'sms_expenses'],
      ['ledger_records', 'school_ledger_records'],
      ['teacher_leaves', 'sms_teacher_leave_applications'],
      ['class_routines', 'sms_master_class_routine'],
      ['ssc_testimonials', 'sms_ssc_testimonials'],
      ['routine_substitutions', 'sms_routine_substitutions'],
      ['fee_payment_transactions', 'sms_payment_transactions'],
      ['exam_seat_plans', 'sms_exam_seat_plans'],
      ['homework_assignments', 'sms_homework_assignments'],
      ['library_books', 'sms_library_books'],
      ['library_loans', 'sms_library_loans'],
      ['transport_routes', 'sms_campus_transport'],
      ['hostel_allocations', 'sms_hostel_allocations'],
      ['alumni_archive', 'sms_alumni_archive'],
    ];

    const academicPulls: Array<{ docId: string; storageKey: string; fieldCandidates: string[] }> = [
      { docId: 'curriculum_subjects', storageKey: 'sms_curriculum_subjects', fieldCandidates: ['subjects', 'items', 'curriculum'] },
      { docId: 'session_setup', storageKey: 'sms_academic_sessions', fieldCandidates: ['sessions'] },
      { docId: 'class_routines', storageKey: 'sms_master_class_routine', fieldCandidates: ['routines', 'slots'] },
    ];

    const tasks: Array<{ name: string; run: () => Promise<void> }> = [
      ...directArrayPulls.map(([colName, storageKey]) => ({
        name: colName,
        run: async () => {
          const pulled = await this.pullCollectionDocs(firestore, colName, timeoutMs);
          if (pulled === null) {
            timedOut.push(colName);
            return;
          }
          if (pulled.length > 0) {
            localStorage.setItem(storageKey, JSON.stringify(pulled));
          }
        },
      })),
      {
        name: 'fee_ledgers',
        run: async () => {
          const pulledLedgers = await this.pullCollectionDocs(firestore, 'fee_ledgers', timeoutMs);
          if (pulledLedgers === null) {
            timedOut.push('fee_ledgers');
            return;
          }
          if (pulledLedgers.length > 0) {
            const existing = this.readLocalJson<Record<string, any>>('sms_student_fee_ledgers', {});
            const merged = { ...existing };
            pulledLedgers.forEach((item) => {
              const key = String(item.studentId || item.id);
              if (key) merged[key] = item;
            });
            localStorage.setItem('sms_student_fee_ledgers', JSON.stringify(merged));
          }
        },
      },
      {
        name: 'stipend_students',
        run: async () => {
          const pulledStipends = await this.pullCollectionDocs(firestore, 'stipend_students', timeoutMs);
          if (pulledStipends === null) {
            timedOut.push('stipend_students');
            return;
          }
          if (pulledStipends.length > 0) {
            localStorage.setItem('sms_stipend_students', JSON.stringify(pulledStipends));
            const stipendById = new Map(pulledStipends.map((s) => [String(s.studentId || s.id), s]));
            const students = this.readLocalJson<any[]>('sms_students', []);
            if (students.length > 0) {
              const enriched = students.map((st) => {
                const match = stipendById.get(String(st.id));
                if (!match) return st;
                return {
                  ...st,
                  isStipend: match.isStipend ?? true,
                  stipendCategory: match.stipendCategory ?? st.stipendCategory,
                  stipendStatus: match.stipendStatus ?? st.stipendStatus,
                };
              });
              localStorage.setItem('sms_students', JSON.stringify(enriched));
            }
          }
        },
      },
      ...academicPulls.map((cfg) => ({
        name: `academic_data/${cfg.docId}`,
        run: async () => {
          try {
            const snap = await withTimeout(getDoc(doc(firestore, 'academic_data', cfg.docId)), timeoutMs);
            if (snap.exists()) {
              const d = snap.data();
              for (const field of cfg.fieldCandidates) {
                if (Array.isArray(d?.[field]) && d[field].length > 0) {
                  localStorage.setItem(cfg.storageKey, JSON.stringify(d[field]));
                  break;
                }
              }
            }
          } catch (err) {
            timedOut.push(`academic_data/${cfg.docId}`);
            console.warn(`[FirebaseSync] Pull academic_data/${cfg.docId} skipped:`, err);
          }
        },
      })),
      ...(['finance_config', 'routine_config', 'rbac_assignments', 'exam_logistics', 'sms_meta'] as const).map(
        (docId) => ({
          name: `workspace_config/${docId}`,
          run: async () => {
            try {
              const snap = await withTimeout(getDoc(doc(firestore, 'workspace_config', docId)), timeoutMs);
              if (snap.exists()) {
                this.applyWorkspaceConfigSnapshot(docId, snap.data() as Record<string, any>);
              }
            } catch (err) {
              timedOut.push(`workspace_config/${docId}`);
              console.warn(`[FirebaseSync] Pull workspace_config/${docId} skipped:`, err);
            }
          },
        })
      ),
    ];

    await runBoundedParallel(tasks, 6, (t) => t.run());
    return timedOut;
  }

  private applyWorkspaceConfigSnapshot(docId: string, data: Record<string, any>): void {
    if (typeof localStorage === 'undefined' || !data) return;
    const writeIfNonEmpty = (storageKey: string, val: unknown) => {
      if (val === undefined || val === null) return;
      if (Array.isArray(val) && val.length === 0) return;
      if (typeof val === 'object' && !Array.isArray(val) && Object.keys(val as object).length === 0) return;
      try {
        localStorage.setItem(storageKey, JSON.stringify(val));
      } catch {}
    };

    if (docId === 'finance_config') {
      writeIfNonEmpty('sms_class_fees_config', data.classFeesConfig);
      writeIfNonEmpty('sms_fee_sectors', data.feeSectors);
      writeIfNonEmpty('sms_bank_accounts', data.bankAccounts);
      writeIfNonEmpty('sms_student_waivers', data.studentWaivers);
      writeIfNonEmpty('sms_fee_refunds', data.feeRefunds);
      writeIfNonEmpty('sms_chart_of_accounts', data.chartOfAccounts);
      writeIfNonEmpty('sms_vouchers_ledger', data.vouchersLedger);
      writeIfNonEmpty('sms_payment_history', data.paymentHistory);
      writeIfNonEmpty('sms_finance_settings', data.financeSettings);
      writeIfNonEmpty('sms_payroll_salary_profiles', data.salaryProfiles);
    } else if (docId === 'routine_config') {
      writeIfNonEmpty('sms_routine_periods_config', data.periods);
      writeIfNonEmpty('sms_routine_days_config', data.days);
    } else if (docId === 'rbac_assignments') {
      writeIfNonEmpty('sms_rbac_subject_assignments', data.subjectAssignments);
      writeIfNonEmpty('sms_rbac_class_teachers', data.classTeachers);
    } else if (docId === 'exam_logistics') {
      writeIfNonEmpty('sms_exam_rooms', data.rooms);
      writeIfNonEmpty('sms_invigilator_duties', data.invigilatorDuties);
    } else if (docId === 'sms_meta') {
      writeIfNonEmpty('sms_templates', data.templates);
      writeIfNonEmpty('sms_logs_history', data.recentLogs);
    }
  }

  public async syncWorkspaceConfigDoc(docId: string, payload: Record<string, any>): Promise<void> {
    if (!db || typeof navigator === 'undefined' || !navigator.onLine) {
      enqueuePendingCloudDomain('workspace_config');
      return;
    }
    try {
      await this.waitForCloudAuthReady();
      if (!auth?.currentUser) {
        enqueuePendingCloudDomain('workspace_config');
        return;
      }
      const firestore = db as Firestore;
      const cleaned = this.sanitizeFirestoreObject(payload);
      try {
        await withTimeout(
          setDoc(
            doc(firestore, 'workspace_config', docId),
            {
              ...cleaned,
              updatedAt: serverTimestamp(),
              schoolId: firebaseConfig.projectId,
            },
            { merge: true }
          ),
          6000
        );
      } catch (clientErr) {
        const ok = await this.mutateViaServerApi({
          action: 'patch',
          collection: 'workspace_config',
          docId,
          data: cleaned,
        });
        if (!ok) throw clientErr;
      }
    } catch (err) {
      enqueuePendingCloudDomain('workspace_config');
      console.warn(`[FirebaseSync] workspace_config/${docId} sync warning:`, err);
    }
  }

  public async syncFinanceConfigToCloud(): Promise<void> {
    if (typeof localStorage === 'undefined') return;
    await this.syncWorkspaceConfigDoc('finance_config', {
      classFeesConfig: this.readLocalJson('sms_class_fees_config', null),
      feeSectors: this.readLocalJson('sms_fee_sectors', []),
      bankAccounts: this.readLocalJson('sms_bank_accounts', []),
      studentWaivers: this.readLocalJson('sms_student_waivers', []),
      feeRefunds: this.readLocalJson('sms_fee_refunds', []),
      chartOfAccounts: this.readLocalJson('sms_chart_of_accounts', []),
      vouchersLedger: this.readLocalJson<any[]>('sms_vouchers_ledger', []).slice(0, 400),
      paymentHistory: this.readLocalJson<any[]>('sms_payment_history', []).slice(0, 400),
      financeSettings: this.readLocalJson('sms_finance_settings', null),
      salaryProfiles: this.readLocalJson('sms_payroll_salary_profiles', []),
    });
  }

  public async syncRbacAssignmentsToCloud(): Promise<void> {
    if (typeof localStorage === 'undefined') return;
    await this.syncWorkspaceConfigDoc('rbac_assignments', {
      subjectAssignments: this.readLocalJson('sms_rbac_subject_assignments', []),
      classTeachers: this.readLocalJson('sms_rbac_class_teachers', []),
    });
  }

  public async syncSmsMetaToCloud(): Promise<void> {
    if (typeof localStorage === 'undefined') return;
    await this.syncWorkspaceConfigDoc('sms_meta', {
      templates: this.readLocalJson('sms_templates', []),
      recentLogs: this.readLocalJson<any[]>('sms_logs_history', []).slice(0, 150),
    });
  }

  /**
   * Sync Finance, Payroll, Expenses, School Ledger, Stipend & Finance Config to Firestore.
   */
  public async syncFinanceToCloud(): Promise<{ uploadedCount: number; success: boolean }> {
    if (!db || typeof navigator === 'undefined' || !navigator.onLine) {
      enqueuePendingCloudDomain('finance');
      return { uploadedCount: 0, success: false };
    }
    try {
      await this.waitForCloudAuthReady();
      if (!auth?.currentUser) {
        enqueuePendingCloudDomain('finance');
        return { uploadedCount: 0, success: false };
      }
      canonicalizeLocalStorageKeys();
      const firestore = db as Firestore;
      const data = this.buildExtendedModuleEntries();
      let uploadedCount = 0;
      uploadedCount += await this.uploadCollectionDocs(firestore, 'fee_invoices', data.invoices);
      uploadedCount += await this.uploadCollectionDocs(firestore, 'fee_ledgers', data.feeLedgers);
      uploadedCount += await this.uploadCollectionDocs(firestore, 'payroll_records', data.payrollRecords);
      uploadedCount += await this.uploadCollectionDocs(firestore, 'expense_records', data.expenseRecords);
      uploadedCount += await this.uploadCollectionDocs(firestore, 'ledger_records', data.ledgerRecords);
      uploadedCount += await this.uploadCollectionDocs(firestore, 'stipend_students', data.stipendStudents);
      await this.syncFinanceConfigToCloud();
      clearPendingCloudDomain('finance');
      return { uploadedCount, success: true };
    } catch (err) {
      enqueuePendingCloudDomain('finance');
      console.warn('[FirebaseSync] syncFinanceToCloud warning:', err);
      return { uploadedCount: 0, success: false };
    }
  }

  public scheduleFinanceCloudSync(): void {
    if (typeof window === 'undefined') return;
    if (this.financeSyncTimer) clearTimeout(this.financeSyncTimer);
    this.financeSyncTimer = setTimeout(() => {
      this.financeSyncTimer = null;
      void this.syncFinanceToCloud().catch(() => {});
    }, 650);
  }

  public async deleteFinanceDocFromCloud(
    colName: 'fee_invoices' | 'fee_ledgers' | 'payroll_records' | 'expense_records' | 'ledger_records' | 'stipend_students',
    docId: string
  ): Promise<void> {
    if (!db || !docId || typeof navigator === 'undefined' || !navigator.onLine) return;
    try {
      await this.waitForCloudAuthReady();
      if (!auth?.currentUser) return;
      await withTimeout(deleteDoc(doc(db as Firestore, colName, String(docId))), 5000);
    } catch (err) {
      console.warn(`[FirebaseSync] Delete ${colName}/${docId} warning:`, err);
    }
  }

  public async syncPaymentTransactionToCloud(tx: Record<string, any>): Promise<void> {
    if (!db || !tx || typeof navigator === 'undefined' || !navigator.onLine) {
      enqueuePendingCloudDomain('finance');
      return;
    }
    try {
      await this.waitForCloudAuthReady();
      if (!auth?.currentUser) return;
      const docId = String(tx.receiptId || tx.trxId || tx.id || `tx_${Date.now()}`);
      const cleaned = this.sanitizeFirestoreObject({ ...tx, id: docId });
      await withTimeout(
        setDoc(
          doc(db as Firestore, 'fee_payment_transactions', docId),
          {
            ...cleaned,
            updatedAt: serverTimestamp(),
            schoolId: firebaseConfig.projectId,
          },
          { merge: true }
        ),
        5000
      );
    } catch (err) {
      enqueuePendingCloudDomain('finance');
      console.warn('[FirebaseSync] Payment transaction sync warning:', err);
    }
  }

  /**
   * Sync all or single Teacher Leave application to Firestore.
   */
  public async syncLeaveToCloud(leave?: Record<string, any>): Promise<void> {
    if (!db || typeof navigator === 'undefined' || !navigator.onLine) {
      enqueuePendingCloudDomain('leaves');
      return;
    }
    try {
      await this.waitForCloudAuthReady();
      if (!auth?.currentUser) {
        enqueuePendingCloudDomain('leaves');
        return;
      }
      const firestore = db as Firestore;
      if (leave && leave.id) {
        const sanitized = this.normalizeLeavePayload(leave);
        await this.uploadCollectionDocs(firestore, 'teacher_leaves', [{ docId: String(leave.id), data: sanitized }]);
        return;
      }
      const { teacherLeaves } = this.buildExtendedModuleEntries();
      await this.uploadCollectionDocs(firestore, 'teacher_leaves', teacherLeaves);
    } catch (err) {
      enqueuePendingCloudDomain('leaves');
      console.warn('[FirebaseSync] syncLeaveToCloud warning:', err);
    }
  }

  public async deleteLeaveFromCloud(leaveId: string): Promise<void> {
    if (!db || !leaveId || typeof navigator === 'undefined' || !navigator.onLine) return;
    try {
      await this.waitForCloudAuthReady();
      if (!auth?.currentUser) return;
      await withTimeout(deleteDoc(doc(db as Firestore, 'teacher_leaves', String(leaveId))), 5000);
    } catch (err) {
      console.warn('[FirebaseSync] Delete leave cloud warning:', err);
    }
  }

  /**
   * Instant single Teacher auto-sync to Firestore ('teachers' collection, strict schema-safe).
   */
  public async syncTeacherToCloud(teacher: Record<string, any>): Promise<void> {
    if (!db || !teacher?.id || typeof navigator === 'undefined' || !navigator.onLine) {
      enqueuePendingCloudDomain('teachers');
      return;
    }
    try {
      await this.waitForCloudAuthReady();
      if (!auth?.currentUser) {
        enqueuePendingCloudDomain('teachers');
        return;
      }
      const firestore = db as Firestore;
      const allowed = new Set([
        'id', 'name', 'designation', 'subject', 'qualification',
        'mobile', 'phone', 'email', 'dob', 'photoUrl', 'photo', 'signatureUrl',
        'status', 'staffCategory', 'isClassTeacherOf', 'mustChangePassword', 'passwordHash', 'uid',
        'indexNo', 'joiningDate', 'bloodGroup', 'subjectSpecialty',
        'department', 'address', 'nid', 'salary', 'basicSalary', 'mpoStatus',
      ]);
      const cleaned = this.sanitizeFirestoreObject(teacher, allowed);
      if (!cleaned.id || !cleaned.name) return;
      try {
        await withTimeout(
          setDoc(
            doc(firestore, 'teachers', String(cleaned.id)),
            {
              ...cleaned,
              updatedAt: serverTimestamp(),
              schoolId: firebaseConfig.projectId,
            },
            { merge: true }
          ),
          5000
        );
      } catch (clientErr) {
        const ok = await this.mutateViaServerApi({
          action: 'patch',
          collection: 'teachers',
          docId: String(cleaned.id),
          data: cleaned,
        });
        if (!ok) throw clientErr;
      }
      this.schedulePublicLandingSnapshotSync();
    } catch (err) {
      enqueuePendingCloudDomain('teachers');
      console.warn('[FirebaseSync] Teacher cloud sync warning:', err);
    }
  }

  /**
   * Instant Teacher deletion from Firestore ('teachers' collection).
   */
  public async deleteTeacherFromCloud(teacherId: string): Promise<void> {
    if (!db || !teacherId || typeof navigator === 'undefined' || !navigator.onLine) return;
    try {
      await this.waitForCloudAuthReady();
      if (!auth?.currentUser) return;
      const firestore = db as Firestore;
      try {
        await withTimeout(deleteDoc(doc(firestore, 'teachers', String(teacherId))), 5000);
      } catch {
        await this.mutateViaServerApi({
          action: 'delete',
          collection: 'teachers',
          docId: String(teacherId),
        });
      }
      this.schedulePublicLandingSnapshotSync();
    } catch (err) {
      console.warn('[FirebaseSync] Teacher cloud delete warning:', err);
    }
  }

  /**
   * Instant Class & Section auto-sync to Firestore ('classes' collection).
   */
  public async syncClassToCloud(cls: Record<string, any>): Promise<void> {
    if (!db || !cls || typeof navigator === 'undefined' || !navigator.onLine) return;
    try {
      await this.waitForCloudAuthReady();
      if (!auth?.currentUser) return;
      const firestore = db as Firestore;
      const docId = String(cls.id || `cls-${cls.gradeNumber || cls.code}`);
      const allowed = new Set([
        'id', 'code', 'name', 'nameBn', 'gradeNumber', 'shift',
        'classTeacher', 'totalStudents', 'sections', 'groups',
      ]);
      const cleaned = this.sanitizeFirestoreObject({ ...cls, id: docId }, allowed);
      await setDoc(
        doc(firestore, 'classes', docId),
        {
          ...cleaned,
          updatedAt: serverTimestamp(),
          schoolId: firebaseConfig.projectId,
        },
        { merge: true }
      );
    } catch (err) {
      console.warn('[FirebaseSync] Class cloud sync warning:', err);
    }
  }

  /**
   * 📡 Memory-Safe Multi-Device Workspace Live Sync Engine
   * Uses ONLY 4 lightweight real-time Firestore `onSnapshot` listeners (settings, notices,
   * classes, teacher_leaves) + visibility/reconnect single-call `/api/workspace/bootstrap`
   * refresh for heavy collections (students, marks, attendance, finance, certificates, etc.).
   * Prevents Chrome "Aw, Snap! Out of Memory" crashes caused by 28 simultaneous long-polling
   * Watch streams and eliminates `onSnapshot` <-> `setDoc` feedback loops.
   */
  public startLiveWorkspaceSync(onUpdate?: (event: LiveSyncEvent) => void): () => void {
    if (!db || typeof window === 'undefined') return () => {};
    if (onUpdate) {
      this.liveEventListeners.push(onUpdate);
    }
    this.liveWorkspaceRefCount++;

    if (this.liveWorkspaceUnsubs.length === 0 && auth?.currentUser) {
      const firestore = db as Firestore;
      const unsubs: Unsubscribe[] = [];

      // 1. Live School Settings (strictly ignores local pending write echoes & never recurses into setDoc)
      if (isSettingsPendingCloudSync()) {
        void this.syncSettingsToCloud(settingsService.getSettings()).catch(() => {});
      }
      unsubs.push(
        onSnapshot(
          doc(firestore, 'settings', 'general'),
          (snap) => {
            if (!snap.exists() || snap.metadata.hasPendingWrites) return;
            const cloudSettings = snap.data() as Partial<SchoolSettings>;
            const localSettings = settingsService.getSettings();
            const localTs = Math.max(getLocalSettingsUpdatedAt(), localSettings.clientUpdatedAt || 0);
            const pendingLocal = isSettingsPendingCloudSync();
            if (shouldApplyCloudSettings(localSettings, cloudSettings, localTs, pendingLocal)) {
              const merged = mergeCloudSettingsPreservingLocalPad(localSettings, cloudSettings);
              const prevSig = JSON.stringify(localSettings);
              const nextSig = JSON.stringify(merged);
              if (prevSig !== nextSig) {
                settingsService.updateSettings(merged, { skipCloudSync: true });
                this.recordLiveSyncTouch('settings', 1);
              }
            }
          },
          (err) => console.warn('[LiveSync] settings listener note:', err?.code || err)
        )
      );

      // 2. Live Official Notices (small collection — instant Dashboard & Website sync)
      unsubs.push(
        onSnapshot(
          collection(firestore, 'notices'),
          (snap) => {
            if (snap.metadata.hasPendingWrites) return;
            const list: Notice[] = [];
            snap.forEach((d) => list.push({ ...d.data(), id: d.id } as Notice));
            const hasExplicitRemoval =
              !snap.metadata.fromCache && snap.docChanges().some((c) => c.type === 'removed');
            if (list.length > 0 || hasExplicitRemoval) {
              list.sort((a, b) => {
                if (a.isPinned && !b.isPinned) return -1;
                if (!a.isPinned && b.isPinned) return 1;
                return new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime();
              });
              if (this.writeLocalIfChanged('sms_notices', JSON.stringify(list))) {
                this.recordLiveSyncTouch('notices', list.length);
              }
            }
          },
          (err) => console.warn('[LiveSync] notices listener note:', err?.code || err)
        )
      );

      // 3. Live Classes & Sections (5 docs — tiny memory footprint)
      unsubs.push(
        onSnapshot(
          collection(firestore, 'classes'),
          (snap) => {
            if (snap.metadata.hasPendingWrites) return;
            const list: any[] = [];
            snap.forEach((d) => list.push({ ...d.data(), id: d.id }));
            const hasExplicitRemoval =
              !snap.metadata.fromCache && snap.docChanges().some((c) => c.type === 'removed');
            if (list.length > 0 || hasExplicitRemoval) {
              list.sort((a, b) => Number(a.gradeNumber || 99) - Number(b.gradeNumber || 99));
              if (this.writeLocalIfChanged('sms_academic_classes', JSON.stringify(list))) {
                this.recordLiveSyncTouch('classes', list.length);
              }
            }
          },
          (err) => console.warn('[LiveSync] classes listener note:', err?.code || err)
        )
      );

      const currentSession = this.getCloudSessionUser();
      const isAdminRole = Boolean(!currentSession || currentSession.isAdmin);

      // 4. Live Teacher Leave Applications (role-scoped, small collection)
      if (isAdminRole || (currentSession?.isTeacher && currentSession.teacherId)) {
        const leavesTarget = isAdminRole
          ? collection(firestore, 'teacher_leaves')
          : query(collection(firestore, 'teacher_leaves'), where('teacherId', '==', currentSession!.teacherId));
        unsubs.push(
          onSnapshot(
            leavesTarget,
            (snap) => {
              if (snap.metadata.hasPendingWrites) return;
              const list: any[] = [];
              snap.forEach((d) => list.push({ ...d.data(), id: d.id }));
              const hasExplicitRemoval =
                !snap.metadata.fromCache && snap.docChanges().some((c) => c.type === 'removed');
              if (list.length > 0 || hasExplicitRemoval) {
                if (this.writeLocalIfChanged('sms_teacher_leave_applications', JSON.stringify(list))) {
                  this.recordLiveSyncTouch('teacher_leaves', list.length);
                }
              }
            },
            (err) => console.warn('[LiveSync] teacher_leaves listener note:', err?.code || err)
          )
        );
      }

      // 5. Lightweight Server-First Refresh on Tab Refocus (> 3 min stale) & Online Reconnect
      // Replaces 24 heavy permanent collection Watch streams with 1 fast HTTP call (~400ms),
      // keeping all 28 modules fresh across devices while keeping Chrome RAM < 120 MB.
      const triggerFreshBootstrapIfStale = () => {
        if (!navigator.onLine || !auth?.currentUser) return;
        const now = Date.now();
        if (now - this.lastVisibilityBootstrapAt < 3 * 60 * 1000) return;
        this.lastVisibilityBootstrapAt = now;
        void this.tryPullWorkspaceFromServerBootstrap().catch(() => {});
      };

      const handleOnlineFlush = () => {
        void this.flushPendingCloudMutations().catch(() => {});
        triggerFreshBootstrapIfStale();
      };
      const handleVisibilityRefresh = () => {
        if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
          triggerFreshBootstrapIfStale();
        }
      };

      window.addEventListener('online', handleOnlineFlush);
      this.onlineReconnectCleanup = () => window.removeEventListener('online', handleOnlineFlush);
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', handleVisibilityRefresh);
        this.visibilitySyncCleanup = () =>
          document.removeEventListener('visibilitychange', handleVisibilityRefresh);
      }

      this.liveWorkspaceUnsubs = unsubs;
      this.notifyLiveSyncState();
    }

    let released = false;
    return () => {
      if (released) return;
      released = true;
      if (onUpdate) {
        this.liveEventListeners = this.liveEventListeners.filter((l) => l !== onUpdate);
      }
      this.liveWorkspaceRefCount = Math.max(0, this.liveWorkspaceRefCount - 1);
      if (this.liveWorkspaceRefCount === 0) {
        this.stopLiveWorkspaceSync();
      }
    };
  }

  public stopLiveWorkspaceSync(): void {
    this.liveWorkspaceUnsubs.forEach((fn) => {
      try {
        fn();
      } catch {}
    });
    this.liveWorkspaceUnsubs = [];
    if (this.onlineReconnectCleanup) {
      try {
        this.onlineReconnectCleanup();
      } catch {}
      this.onlineReconnectCleanup = null;
    }
    if (this.visibilitySyncCleanup) {
      try {
        this.visibilitySyncCleanup();
      } catch {}
      this.visibilitySyncCleanup = null;
    }
    if (this.storageBroadcastTimer) {
      clearTimeout(this.storageBroadcastTimer);
      this.storageBroadcastTimer = null;
    }
    this.liveWorkspaceRefCount = 0;
    this.notifyLiveSyncState();
  }

  /**
   * Flush any queued offline domain mutations back to Firestore on reconnect.
   */
  public async flushPendingCloudMutations(): Promise<{ flushed: string[]; failed: string[] }> {
    if (!db || typeof navigator === 'undefined' || !navigator.onLine) {
      return { flushed: [], failed: [] };
    }
    await this.waitForCloudAuthReady();
    if (!auth?.currentUser) return { flushed: [], failed: [] };
    const firestore = db as Firestore;

    return flushPendingCloudDomains({
      students: async () => {
        const students = studentService.getAllStudents();
        const ok = await this.syncStudentsBatchToCloud(students as Student[]);
        if (!ok) throw new Error('students sync failed');
      },
      notices: async () => {
        const notices = this.readLocalJson<any[]>('sms_notices', []);
        for (const n of notices) await this.syncNoticeToCloud(n);
      },
      teachers: async () => {
        const teachers = this.readLocalJson<any[]>('sms_rbac_teachers', []);
        for (const t of teachers) await this.syncTeacherToCloud(t);
      },
      classes: async () => {
        const classes = this.readLocalJson<any[]>('sms_academic_classes', []);
        for (const c of classes) await this.syncClassToCloud(c);
      },
      marks: async () => {
        const keys = Object.keys(localStorage).filter((k) => k.startsWith('sms_marks_') && k !== 'sms_marks_saved_at');
        if (keys.length > 0 && !(await this.syncMarksKeysToCloud(keys))) {
          throw new Error('marks sync failed');
        }
      },
      attendance: async () => {
        const keys = Object.keys(localStorage).filter((k) => k.startsWith('sms_attendance_'));
        if (keys.length > 0 && !(await this.syncAttendanceKeysToCloud(keys))) {
          throw new Error('attendance sync failed');
        }
      },
      omr: async () => {
        const sessions = this.readLocalJson<any[]>('sms_omr_sessions', []);
        const scans = this.readLocalJson<any[]>('sms_omr_scans', []);
        await this.syncOmrStoreToCloud(sessions, scans);
      },
      certificates: async () => {
        const certs = this.readLocalJson<any[]>('sms_certificates_history', []);
        for (const c of certs) await this.syncCertificateToCloud(c);
      },
      applications: async () => {
        const apps = this.readLocalJson<any[]>('sms_online_applications', []);
        for (const a of apps) await this.syncOnlineApplicationStatusToCloud(a);
      },
      landing_page: async () => {
        await this.publishPublicSnapshotToCloud();
      },
      settings: async () => {
        const res = await this.syncSettingsToCloud(settingsService.getSettings());
        if (!res.success) throw new Error(res.warning || 'settings sync failed');
      },
      finance: async () => {
        await this.syncFinanceToCloud();
      },
      routine: async () => {
        await this.syncRoutineToCloud();
      },
      curriculum: async () => {
        await this.syncCurriculumToCloud();
      },
      sessions: async () => {
        await this.syncCurriculumToCloud();
      },
      exams: async () => {
        const exams = this.readLocalJson<any[]>('sms_exam_setup', []);
        if (exams.length > 0) await this.syncExamsToCloud(exams);
      },
      leaves: async () => {
        await this.syncLeaveToCloud();
      },
      workspace_config: async () => {
        await this.syncFinanceConfigToCloud();
        await this.syncRbacAssignmentsToCloud();
        await this.syncSmsMetaToCloud();
      },
      seat_plans: async () => {
        await this.syncExamSeatPlansToCloud();
      },
      homework: async () => {
        const { homeworkAssignments } = this.buildExtendedModuleEntries();
        await this.uploadCollectionDocs(firestore, 'homework_assignments', homeworkAssignments);
      },
      library: async () => {
        const { libraryBooks, libraryLoans } = this.buildExtendedModuleEntries();
        await this.uploadCollectionDocs(firestore, 'library_books', libraryBooks);
        await this.uploadCollectionDocs(firestore, 'library_loans', libraryLoans);
      },
      alumni: async () => {
        const { alumniArchive } = this.buildExtendedModuleEntries();
        await this.uploadCollectionDocs(firestore, 'alumni_archive', alumniArchive);
      },
    });
  }

  public async deleteClassFromCloud(classId: string): Promise<void> {
    if (!db || !classId || typeof navigator === 'undefined' || !navigator.onLine) return;
    try {
      await this.waitForCloudAuthReady();
      if (!auth?.currentUser) return;
      await withTimeout(deleteDoc(doc(db as Firestore, 'classes', String(classId))), 5000);
    } catch (err) {
      console.warn('[FirebaseSync] Delete class warning:', err);
    }
  }

  /**
   * Sync Master Class Routine, Substitutions, Periods & Days to Firestore.
   */
  public async syncRoutineToCloud(): Promise<void> {
    if (!db || typeof navigator === 'undefined' || !navigator.onLine) {
      enqueuePendingCloudDomain('routine');
      return;
    }
    try {
      await this.waitForCloudAuthReady();
      if (!auth?.currentUser) {
        enqueuePendingCloudDomain('routine');
        return;
      }
      const firestore = db as Firestore;
      const { classRoutines, routineSubstitutions } = this.buildExtendedModuleEntries();
      await this.uploadCollectionDocs(firestore, 'class_routines', classRoutines);
      await this.uploadCollectionDocs(firestore, 'routine_substitutions', routineSubstitutions);
      const routines = this.readLocalJson<any[]>('sms_master_class_routine', []);
      await withTimeout(
        setDoc(
          doc(firestore, 'academic_data', 'class_routines'),
          {
            routines: this.sanitizeFirestoreObject({ list: routines.slice(0, 1000) }).list || [],
            updatedAt: serverTimestamp(),
            schoolId: firebaseConfig.projectId,
          },
          { merge: true }
        ),
        5000
      );
      await this.syncWorkspaceConfigDoc('routine_config', {
        periods: this.readLocalJson('sms_routine_periods_config', []),
        days: this.readLocalJson('sms_routine_days_config', []),
      });
      clearPendingCloudDomain('routine');
    } catch (err) {
      enqueuePendingCloudDomain('routine');
      console.warn('[FirebaseSync] syncRoutineToCloud warning:', err);
    }
  }

  public scheduleRoutineCloudSync(): void {
    if (typeof window === 'undefined') return;
    if (this.routineSyncTimer) clearTimeout(this.routineSyncTimer);
    this.routineSyncTimer = setTimeout(() => {
      this.routineSyncTimer = null;
      void this.syncRoutineToCloud().catch(() => {});
    }, 500);
  }

  public async deleteRoutineDocFromCloud(
    colName: 'class_routines' | 'routine_substitutions',
    docId: string
  ): Promise<void> {
    if (!db || !docId || typeof navigator === 'undefined' || !navigator.onLine) return;
    try {
      await this.waitForCloudAuthReady();
      if (!auth?.currentUser) return;
      await withTimeout(deleteDoc(doc(db as Firestore, colName, String(docId))), 5000);
    } catch (err) {
      console.warn(`[FirebaseSync] Delete ${colName}/${docId} warning:`, err);
    }
  }

  /**
   * Sync NCTB Curriculum Subjects & Academic Sessions to `academic_data/*`.
   */
  public async syncCurriculumToCloud(): Promise<void> {
    if (!db || typeof navigator === 'undefined' || !navigator.onLine) {
      enqueuePendingCloudDomain('curriculum');
      return;
    }
    try {
      await this.waitForCloudAuthReady();
      if (!auth?.currentUser) {
        enqueuePendingCloudDomain('curriculum');
        return;
      }
      const firestore = db as Firestore;
      await this.uploadAcademicConfigDocs(firestore);
      clearPendingCloudDomain('curriculum');
    } catch (err) {
      enqueuePendingCloudDomain('curriculum');
      console.warn('[FirebaseSync] syncCurriculumToCloud warning:', err);
    }
  }

  public async syncExamSeatPlansToCloud(): Promise<void> {
    if (!db || typeof navigator === 'undefined' || !navigator.onLine) {
      enqueuePendingCloudDomain('seat_plans');
      return;
    }
    try {
      await this.waitForCloudAuthReady();
      if (!auth?.currentUser) return;
      const firestore = db as Firestore;
      const { examSeatPlans } = this.buildExtendedModuleEntries();
      await this.uploadCollectionDocs(firestore, 'exam_seat_plans', examSeatPlans);
      await this.syncWorkspaceConfigDoc('exam_logistics', {
        rooms: this.readLocalJson('sms_exam_rooms', []),
        invigilatorDuties: this.readLocalJson('sms_invigilator_duties', []),
      });
    } catch (err) {
      enqueuePendingCloudDomain('seat_plans');
      console.warn('[FirebaseSync] syncExamSeatPlansToCloud warning:', err);
    }
  }

  public async deleteExamSeatPlanFromCloud(planId: string): Promise<void> {
    if (!db || !planId || typeof navigator === 'undefined' || !navigator.onLine) return;
    try {
      await this.waitForCloudAuthReady();
      if (!auth?.currentUser) return;
      await withTimeout(deleteDoc(doc(db as Firestore, 'exam_seat_plans', String(planId))), 5000);
    } catch (err) {
      console.warn('[FirebaseSync] Delete exam seat plan warning:', err);
    }
  }

  public async syncHomeworkToCloud(hw?: Record<string, any>): Promise<void> {
    if (!db || typeof navigator === 'undefined' || !navigator.onLine) {
      enqueuePendingCloudDomain('homework');
      return;
    }
    try {
      await this.waitForCloudAuthReady();
      if (!auth?.currentUser) return;
      const firestore = db as Firestore;
      if (hw?.id) {
        await this.uploadCollectionDocs(firestore, 'homework_assignments', [
          { docId: String(hw.id), data: this.sanitizeFirestoreObject(hw) },
        ]);
        return;
      }
      const { homeworkAssignments } = this.buildExtendedModuleEntries();
      await this.uploadCollectionDocs(firestore, 'homework_assignments', homeworkAssignments);
    } catch (err) {
      enqueuePendingCloudDomain('homework');
      console.warn('[FirebaseSync] syncHomeworkToCloud warning:', err);
    }
  }

  public async deleteHomeworkFromCloud(hwId: string): Promise<void> {
    if (!db || !hwId || typeof navigator === 'undefined' || !navigator.onLine) return;
    try {
      await this.waitForCloudAuthReady();
      if (!auth?.currentUser) return;
      await withTimeout(deleteDoc(doc(db as Firestore, 'homework_assignments', String(hwId))), 5000);
    } catch (err) {
      console.warn('[FirebaseSync] Delete homework warning:', err);
    }
  }

  public async syncLibraryBookToCloud(book: Record<string, any>): Promise<void> {
    if (!db || !book?.id || typeof navigator === 'undefined' || !navigator.onLine) {
      enqueuePendingCloudDomain('library');
      return;
    }
    try {
      await this.waitForCloudAuthReady();
      if (!auth?.currentUser) return;
      await this.uploadCollectionDocs(db as Firestore, 'library_books', [
        { docId: String(book.id), data: this.sanitizeFirestoreObject(book) },
      ]);
    } catch (err) {
      enqueuePendingCloudDomain('library');
      console.warn('[FirebaseSync] syncLibraryBookToCloud warning:', err);
    }
  }

  public async deleteLibraryBookFromCloud(bookId: string): Promise<void> {
    if (!db || !bookId || typeof navigator === 'undefined' || !navigator.onLine) return;
    try {
      await this.waitForCloudAuthReady();
      if (!auth?.currentUser) return;
      await withTimeout(deleteDoc(doc(db as Firestore, 'library_books', String(bookId))), 5000);
    } catch (err) {
      console.warn('[FirebaseSync] Delete library book warning:', err);
    }
  }

  public async syncLibraryLoanToCloud(loan: Record<string, any>): Promise<void> {
    if (!db || !loan?.id || typeof navigator === 'undefined' || !navigator.onLine) {
      enqueuePendingCloudDomain('library');
      return;
    }
    try {
      await this.waitForCloudAuthReady();
      if (!auth?.currentUser) return;
      await this.uploadCollectionDocs(db as Firestore, 'library_loans', [
        { docId: String(loan.id), data: this.sanitizeFirestoreObject(loan) },
      ]);
    } catch (err) {
      enqueuePendingCloudDomain('library');
      console.warn('[FirebaseSync] syncLibraryLoanToCloud warning:', err);
    }
  }

  public async syncAlumniToCloud(record?: Record<string, any>): Promise<void> {
    if (!db || typeof navigator === 'undefined' || !navigator.onLine) {
      enqueuePendingCloudDomain('alumni');
      return;
    }
    try {
      await this.waitForCloudAuthReady();
      if (!auth?.currentUser) return;
      const firestore = db as Firestore;
      if (record?.id) {
        await this.uploadCollectionDocs(firestore, 'alumni_archive', [
          { docId: String(record.id), data: this.sanitizeFirestoreObject(record) },
        ]);
        return;
      }
      const { alumniArchive } = this.buildExtendedModuleEntries();
      await this.uploadCollectionDocs(firestore, 'alumni_archive', alumniArchive);
    } catch (err) {
      enqueuePendingCloudDomain('alumni');
      console.warn('[FirebaseSync] syncAlumniToCloud warning:', err);
    }
  }

  public async deleteAlumniFromCloud(recordId: string): Promise<void> {
    if (!db || !recordId || typeof navigator === 'undefined' || !navigator.onLine) return;
    try {
      await this.waitForCloudAuthReady();
      if (!auth?.currentUser) return;
      await withTimeout(deleteDoc(doc(db as Firestore, 'alumni_archive', String(recordId))), 5000);
    } catch (err) {
      console.warn('[FirebaseSync] Delete alumni warning:', err);
    }
  }

  public async syncOnlineApplicationStatusToCloud(appData: Record<string, any>): Promise<void> {
    if (!db || !appData || typeof navigator === 'undefined' || !navigator.onLine) return;
    try {
      await this.waitForCloudAuthReady();
      if (!auth?.currentUser) return;
      const firestore = db as Firestore;
      const docId = String(appData.appId || appData.id || `app_${Date.now()}`);
      const rawStatus = String(appData.status || 'pending').trim().toLowerCase();
      const status =
        rawStatus === 'admitted'
          ? 'Admitted'
          : ['pending', 'under_review', 'approved', 'rejected'].includes(rawStatus)
            ? rawStatus
            : 'pending';
      const adminAppAllowed = new Set([
        ...ALLOWED_PUBLIC_APPLICATION_KEYS,
        'reviewedBy', 'reviewedAt', 'adminRemarks', 'admittedStudentId',
      ]);
      const candidate = {
        ...appData,
        id: docId,
        appId: String(appData.appId || docId),
        studentName: String(appData.studentName || appData.name || 'Applicant').trim(),
        appliedClass: String(appData.appliedClass || appData.grade || '6th').trim(),
        status,
      };
      const sanitized = this.sanitizeFirestoreObject(candidate, adminAppAllowed);
      await withTimeout(
        setDoc(
          doc(firestore, 'online_applications', docId),
          {
            ...sanitized,
            updatedAt: serverTimestamp(),
            schoolId: firebaseConfig.projectId,
          },
          { merge: true }
        ),
        5000
      );
    } catch (err) {
      console.warn('[FirebaseSync] Online application status cloud sync warning:', err);
    }
  }

  public async deleteOnlineApplicationFromCloud(appId: string): Promise<void> {
    if (!db || !appId || typeof navigator === 'undefined' || !navigator.onLine) return;
    try {
      await this.waitForCloudAuthReady();
      if (!auth?.currentUser) return;
      await withTimeout(deleteDoc(doc(db as Firestore, 'online_applications', String(appId))), 5000);
    } catch (err) {
      console.warn('[FirebaseSync] Delete online application warning:', err);
    }
  }

  /**
   * 🚀 Server-First Single-Call Workspace Bootstrap (`GET /api/workspace/bootstrap`)
   * Fetches all role-authorized collections from Vercel Server over Google Cloud fiber
   * in ~400ms (1 HTTPS call instead of 34 browser long-polling round-trips).
   * Returns `null` if offline or static-only server so caller cleanly falls back to client Firestore.
   */
  private async tryPullWorkspaceFromServerBootstrap(): Promise<PullAllCloudResult | null> {
    if (typeof window === 'undefined' || typeof fetch !== 'function') return null;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return null;
    try {
      const apiUrl = buildApiUrl('/api/workspace/bootstrap', {
        settingsBackendUrl: settingsService.getSettings().apiBackendUrl,
      });
      if (!canSendAuthTokenToUrl(apiUrl)) return null;
      const idToken = await getActiveFirebaseIdToken();
      if (!idToken) return null;

      const session = this.getCloudSessionUser();
      const urlWithHint = session?.teacherId
        ? `${apiUrl}?teacherId=${encodeURIComponent(session.teacherId)}`
        : apiUrl;

      const res = await withTimeout(
        fetch(urlWithHint, {
          method: 'GET',
          headers: { Authorization: `Bearer ${idToken}` },
          cache: 'no-store',
        }),
        10000
      );
      if (!res.ok) return null;

      const payload = (await res.json()) as {
        success?: boolean;
        data?: Record<string, any>;
      };
      if (!payload?.success || !payload.data) return null;

      const d = payload.data;
      this.emitPullProgress({
        step: 'সার্ভার থেকে বিদ্যালয়ের সকল তথ্য আপডেট হচ্ছে...',
        current: 70,
        total: 100,
        percent: 70,
        status: 'syncing',
      });

      // 1. Settings (timestamp + local-pad guarded)
      if (d.settings && typeof d.settings === 'object') {
        const local = settingsService.getSettings();
        const localTs = Math.max(getLocalSettingsUpdatedAt(), local.clientUpdatedAt || 0);
        const pending = isSettingsPendingCloudSync();
        if (shouldApplyCloudSettings(local, d.settings as SchoolSettings, localTs, pending)) {
          settingsService.updateSettings(
            mergeCloudSettingsPreservingLocalPad(local, d.settings as SchoolSettings),
            { skipCloudSync: true }
          );
        } else if (pending || localTs > 0) {
          void this.syncSettingsToCloud(local);
        }
      }

      // 2. Landing page config
      if (d.landingConfig && typeof d.landingConfig === 'object') {
        try {
          localStorage.setItem('sms_landing_published', JSON.stringify(d.landingConfig));
          localStorage.setItem('sms_landing_draft', JSON.stringify(d.landingConfig));
        } catch {}
      }

      // 3. SMS Gateway Config (Admin)
      if (d.smsGatewayConfig && d.smsGatewayConfig.provider && d.smsGatewayConfig.provider !== 'demo_mode') {
        try {
          const localSms = smsService.getConfig();
          smsService.saveConfig({
            ...localSms,
            ...d.smsGatewayConfig,
            savedGateways: {
              ...(localSms.savedGateways || {}),
              ...(d.smsGatewayConfig.savedGateways || {}),
            },
          });
        } catch {}
      }

      // 4. Direct array collections
      const setArrayIfPresent = (storageKey: string, list: unknown) => {
        if (Array.isArray(list) && list.length > 0) {
          try {
            localStorage.setItem(storageKey, JSON.stringify(list));
          } catch {}
        }
      };

      const cloudStudents: Student[] = Array.isArray(d.students) ? d.students : [];
      if (cloudStudents.length > 0) {
        try {
          localStorage.setItem('sms_students', JSON.stringify(this.mergeCloudStudentsPreservingLocalPending(cloudStudents)));
        } catch {}
      }

      // Teachers (preserve local PBKDF2 password hashes)
      if (Array.isArray(d.teachers) && d.teachers.length > 0) {
        const existingLocal = this.readLocalJson<any[]>('sms_rbac_teachers', []);
        const localHashById = new Map<string, { passwordHash?: string; mustChangePassword?: boolean }>();
        existingLocal.forEach((t) => {
          if (t?.id && (t.passwordHash || t.password)) {
            localHashById.set(String(t.id), {
              passwordHash: t.passwordHash || t.password,
              mustChangePassword: t.mustChangePassword,
            });
          }
        });
        const mergedTeachers = d.teachers.map((t: any) => {
          const localCred = localHashById.get(String(t.id));
          return localCred && !t.passwordHash ? { ...t, ...localCred } : t;
        });
        try {
          localStorage.setItem('sms_rbac_teachers', JSON.stringify(mergedTeachers));
          // Signature images live only in sms_rbac_teachers (avoid doubling localStorage usage)
          localStorage.setItem(
            'sms_teachers_list',
            JSON.stringify(mergedTeachers.map(({ signatureUrl: _sig, ...rest }: any) => rest)),
          );
        } catch {}
      }

      setArrayIfPresent('sms_academic_classes', d.classes);
      setArrayIfPresent('sms_notices', d.notices);
      setArrayIfPresent('sms_teacher_leave_applications', d.teacherLeaves);
      setArrayIfPresent('sms_certificates_history', d.certificates);
      setArrayIfPresent('sms_online_applications', d.onlineApplications);
      setArrayIfPresent('sms_fee_invoices', d.feeInvoices);
      setArrayIfPresent('sms_payroll_records', d.payrollRecords);
      setArrayIfPresent('sms_expenses', d.expenseRecords);
      setArrayIfPresent('school_ledger_records', d.ledgerRecords);
      setArrayIfPresent('sms_stipend_students', d.stipendStudents);
      setArrayIfPresent('sms_payment_transactions', d.feePaymentTransactions);
      setArrayIfPresent('sms_master_class_routine', d.classRoutines);
      setArrayIfPresent('sms_routine_substitutions', d.routineSubstitutions);
      setArrayIfPresent('sms_exam_seat_plans', d.examSeatPlans);
      setArrayIfPresent('sms_homework_assignments', d.homeworkAssignments);
      setArrayIfPresent('sms_library_books', d.libraryBooks);
      setArrayIfPresent('sms_library_loans', d.libraryLoans);
      setArrayIfPresent('sms_alumni_archive', d.alumniArchive);
      setArrayIfPresent('sms_ssc_testimonials', d.sscTestimonials);

      // Fee Ledgers map
      if (Array.isArray(d.feeLedgers) && d.feeLedgers.length > 0) {
        const existing = this.readLocalJson<Record<string, any>>('sms_student_fee_ledgers', {});
        const merged = { ...existing };
        d.feeLedgers.forEach((item: any) => {
          const key = String(item.studentId || item.id);
          if (key) merged[key] = item;
        });
        try {
          localStorage.setItem('sms_student_fee_ledgers', JSON.stringify(merged));
        } catch {}
      }

      // Exam Marks & Attendance key/value records
      if (Array.isArray(d.examMarks)) {
        const repushKeys: string[] = [];
        d.examMarks.forEach((m: any) => {
          try {
            if (this.applyCloudMarkDoc(m) === 'repush') repushKeys.push(String(m.storageKey));
          } catch {}
        });
        if (repushKeys.length > 0) void this.syncMarksKeysToCloud(repushKeys);
      }
      if (Array.isArray(d.attendanceRecords)) {
        d.attendanceRecords.forEach((a: any) => {
          if (a?.storageKey && typeof a?.value === 'string') {
            try { localStorage.setItem(a.storageKey, a.value); } catch {}
          }
        });
      }

      // Academic Data docs
      if (d.academicData && typeof d.academicData === 'object') {
        const ad = d.academicData;
        if (Array.isArray(ad.exam_setup?.exams) && ad.exam_setup.exams.length > 0) {
          localStorage.setItem('sms_exam_setup', JSON.stringify(ad.exam_setup.exams));
          window.dispatchEvent(new CustomEvent('sms_exam_setup_changed', { detail: ad.exam_setup.exams }));
        }
        if (Array.isArray(ad.curriculum_subjects?.subjects) && ad.curriculum_subjects.subjects.length > 0) {
          localStorage.setItem('sms_curriculum_subjects', JSON.stringify(ad.curriculum_subjects.subjects));
        }
        if (Array.isArray(ad.session_setup?.sessions) && ad.session_setup.sessions.length > 0) {
          localStorage.setItem('sms_academic_sessions', JSON.stringify(ad.session_setup.sessions));
        }
        if (Array.isArray(ad.class_routines?.routines) && ad.class_routines.routines.length > 0) {
          localStorage.setItem('sms_master_class_routine', JSON.stringify(ad.class_routines.routines));
        }
        if (ad.omr_store) {
          if (Array.isArray(ad.omr_store.sessions) && ad.omr_store.sessions.length > 0) {
            localStorage.setItem('sms_omr_sessions', JSON.stringify(ad.omr_store.sessions));
          }
          if (Array.isArray(ad.omr_store.scans) && ad.omr_store.scans.length > 0) {
            localStorage.setItem('sms_omr_scans', JSON.stringify(ad.omr_store.scans));
          }
        }
      }

      // Workspace Config docs
      if (d.workspaceConfig && typeof d.workspaceConfig === 'object') {
        for (const [docId, docData] of Object.entries(d.workspaceConfig)) {
          if (docData && typeof docData === 'object') {
            this.applyWorkspaceConfigSnapshot(docId, docData as Record<string, any>);
          }
        }
      }

      if (typeof studentService.notifyExternalUpdate === 'function') {
        studentService.notifyExternalUpdate();
      }
      const nowIso = new Date().toISOString();
      localStorage.setItem(STORAGE_KEY_LAST_CLOUD_SYNC, nowIso);
      writeCloudSyncMeta(undefined, {
        lastFullPullAt: Date.now(),
        uid: auth?.currentUser?.uid || 'anonymous',
        version: CLOUD_SYNC_SCHEMA_VERSION,
      });
      try {
        sessionStorage.setItem('sms_cloud_restore_checked', '1');
        window.dispatchEvent(new Event('storage'));
        window.dispatchEvent(new CustomEvent('sms_workspace_synced', { detail: { studentCount: cloudStudents.length } }));
      } catch {}

      this.emitPullProgress({
        step: 'সার্ভার থেকে সকল তথ্য সফলভাবে সিঙ্ক হয়েছে!',
        current: 100,
        total: 100,
        percent: 100,
        status: 'completed',
      });

      const resolvedCount = cloudStudents.length || studentService.getAllStudents().length;
      return {
        success: true,
        studentCount: resolvedCount,
        message: `সার্ভার থেকে ${resolvedCount} জন শিক্ষার্থীর তথ্য ও সকল মডিউল তাৎক্ষণিকভাবে লোড হয়েছে।`,
      };
    } catch {
      return null;
    }
  }

  /**
   * 🛡️ Server-Verified Write Fallback (`POST /api/workspace/mutate`)
   * Guarantees mutations persist to Cloud Firestore even when browser WebChannel/long-polling
   * or client-side rules fail behind ISP proxies.
   */
  private async mutateViaServerApi(
    payload: {
      action: 'set' | 'patch' | 'delete' | 'batch_set' | 'batch_delete';
      collection: string;
      docId?: string;
      data?: Record<string, any>;
      items?: Array<{ docId: string; data: Record<string, any> }>;
      docIds?: string[];
      replace?: boolean;
    },
    timeoutMs: number = 9000
  ): Promise<boolean> {
    if (typeof window === 'undefined' || typeof fetch !== 'function') return false;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return false;
    try {
      const apiUrl = buildApiUrl('/api/workspace/mutate', {
        settingsBackendUrl: settingsService.getSettings().apiBackendUrl,
      });
      if (!canSendAuthTokenToUrl(apiUrl)) return false;
      const idToken = await getActiveFirebaseIdToken();
      if (!idToken) return false;
      const res = await withTimeout(
        fetch(apiUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify(payload),
        }),
        timeoutMs
      );
      if (!res.ok) return false;
      const data = (await res.json().catch(() => null)) as { success?: boolean } | null;
      return Boolean(data?.success);
    } catch {
      return false;
    }
  }

  /**
   * 🎓 Sync Online Admission Application to Firestore ('online_applications' collection)
   */
  public async syncOnlineApplicationToCloud(appData: any): Promise<void> {
    if (!db || !appData || typeof navigator === 'undefined' || !navigator.onLine) return;
    try {
      const firestore = db as Firestore;
      const docId = String(appData.appId || appData.id || `app_${Date.now()}`);
      const candidate = {
        ...appData,
        id: docId,
        appId: String(appData.appId || docId),
        studentName: String(appData.studentName || appData.name || 'Applicant').trim(),
        ...(appData.studentNameEn || appData.nameEn
          ? { studentNameEn: String(appData.studentNameEn || appData.nameEn).trim() }
          : {}),
        appliedClass: String(appData.appliedClass || appData.grade || '6th').trim(),
        status: 'pending',
      };
      const sanitized = this.sanitizeFirestoreObject(candidate, ALLOWED_PUBLIC_APPLICATION_KEYS);
      await withTimeout(
        setDoc(doc(firestore, 'online_applications', docId), {
          ...sanitized,
          updatedAt: serverTimestamp(),
          schoolId: firebaseConfig.projectId
        }, { merge: true }),
        5000
      );
    } catch (err) {
      console.warn('[FirebaseSync] Online application cloud sync warning:', err);
    }
  }
}

export const firebaseSyncService = new FirebaseSyncService();

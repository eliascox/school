/**
 * ☁️ Enterprise Supabase Cloud Sync Service
 * Handles live synchronization between local client storage (LocalStorage),
 * Vercel Server APIs (`/api/workspace/bootstrap`, `/api/workspace/mutate`),
 * and Supabase PostgreSQL + Realtime + Storage.
 */

import type { RealtimeChannel } from '@supabase/supabase-js';
import {
  getActiveSupabaseAccessToken,
  getSupabaseBrowserClient,
  isSupabaseConfigured,
  supabaseConfig,
} from '../lib/supabaseClient';
import { buildApiUrl, canSendAuthTokenToUrl } from '../lib/apiOrigin';
import {
  DESIGNATED_FIREBASE_ADMIN_UID,
  toAuthorizedCloudAdminMeta,
  toAuthenticatedCloudSessionMeta,
  type FirebaseAuthIdentity,
  type AuthenticatedCloudSessionMeta,
} from '../lib/firebaseAuthCore';
import { firebaseAuthService } from './firebaseAuthService';
import { studentService, type Student } from './studentService';
import {
  settingsService,
  type SchoolSettings,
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
  type LandingPageConfig,
  DEFAULT_ACADEMIC_CONFIG,
  buildPublicTeacherDirectory,
  buildLiveClassStats,
  mergeCloudSettingsIntoLandingConfig,
} from './landingPageService';
import { noticeService, type Notice } from './noticeService';
import {
  isCloudIdentityCompatibleWithSession,
  teacherAuthService,
  type TeacherAccount,
} from './teacherAuthService';
import { smsService } from './smsService';
import { canonicalizeLocalStorageKeys } from '../lib/storageMigration';
import {
  pruneRedundantLocalMarkAliases,
  safeFirestoreStorageDocId,
  shouldApplyCloudMark,
} from '../lib/markSyncUtils';
import { invalidateMarkStorageCache } from '../lib/markStorageUtils';
import {
  CLOUD_SYNC_SCHEMA_VERSION,
  hasHydratedLocalWorkspace,
  readCloudSyncMeta,
  writeCloudSyncMeta,
  shouldRunBackgroundFullPull,
  type CloudPullDecisionReason,
} from '../lib/cloudSyncPolicy';
import {
  enqueuePendingCloudDomain,
  clearPendingCloudDomain,
  flushPendingCloudDomains,
} from '../lib/cloudOfflineRetryQueue';

export const ALLOWED_STUDENT_KEYS = new Set([
  'id', 'studentUid', 'admissionType', 'name', 'nameEn', 'roll', 'grade', 'gradeBn', 'section', 'branch',
  'group', 'optionalSubject', 'guardian', 'guardianRelation', 'guardianMobile', 'guardianNid', 'guardianDob',
  'fatherName', 'fatherNameEn', 'fatherMobile', 'fatherNid', 'fatherOcc', 'fatherOccupation',
  'motherName', 'motherNameEn', 'motherMobile', 'motherNid', 'motherOcc', 'motherOccupation',
  'session', 'studyStartYear', 'studyEndYear',
  'mobile', 'attendance', 'gpa', 'birthRegNo', 'registrationNo',
  'sscRoll', 'prevRoll', 'prevClass', 'prevGrade', 'prevGradeBn', 'prevSection', 'prevGroup', 'prevSession',
  'promotionType', 'promotionReason', 'promotionRefNo', 'promotionApprovedBy', 'promotedAt',
  'dob', 'gender', 'religion', 'bloodGroup',
  'currentAddress', 'permanentAddress',
  'village', 'postOffice', 'upazila', 'district',
  'permanentVillage', 'permanentPostOffice', 'permanentUpazila', 'permanentDistrict',
  'remarks', 'isStipend',
  'stipendCategory', 'stipendStatus', 'stipendStartMonth', 'stipendMonth',
  'examMarkAvg', 'prevSchoolName', 'prevGpa', 'appId', 'appliedAt',
  'status', 'tcDate', 'tcCertificateId', 'tcRefNo', 'tcReason',
  'tcDestinationSchool', 'tcIssuedBy', 'tcIssuedAt',
  'tcReinstatedAt', 'tcReinstatedReason', 'version',
]);

export const PENDING_STUDENT_MUTATIONS_KEY = 'sms_pending_student_mutations_v1';
const PENDING_STUDENT_MUTATION_TTL_MS = 10 * 60 * 1000;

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

export const ALLOWED_PUBLIC_APPLICATION_KEYS = new Set([
  'id', 'appId', 'admissionType', 'session', 'studentName', 'studentNameEn', 'appliedClass',
  'section', 'branch', 'group', 'optionalSubject', 'dob', 'gender',
  'religion', 'bloodGroup',
  'fatherName', 'fatherNameEn', 'fatherMobile', 'fatherNid', 'fatherOcc', 'fatherOccupation',
  'motherName', 'motherNameEn', 'motherMobile', 'motherNid', 'motherOcc', 'motherOccupation',
  'guardian', 'guardianRelation', 'guardianMobile', 'guardianNid', 'guardianDob',
  'mobile', 'phone', 'email', 'birthRegNo', 'prevSchoolName', 'prevClass', 'prevRoll', 'prevGpa',
  'currentAddress', 'permanentAddress',
  'village', 'postOffice', 'upazila', 'district',
  'permanentVillage', 'permanentPostOffice', 'permanentUpazila', 'permanentDistrict',
  'appliedAt', 'status',
]);

export const ALLOWED_LANDING_PAGE_KEYS = new Set([
  'version', 'lastUpdatedAt', 'updatedBy', 'header', 'hero', 'sections',
  'stats', 'services', 'about', 'achievers', 'facilities', 'gallery',
  'academic', 'blog', 'faq', 'contact', 'mobileApp', 'footer', 'theme',
  'seo', 'updatedAt', 'createdAt', 'schoolId',
]);

const ALLOWED_FEE_INVOICE_KEYS = new Set([
  'id', 'studentId', 'studentName', 'roll', 'grade', 'month', 'year',
  'tuitionFee', 'examFee', 'sessionFee', 'labFee', 'libraryFee', 'transportFee',
  'fine', 'waiverAmount', 'totalAmount', 'paidAmount', 'dueAmount', 'status',
  'dueDate', 'paidDate', 'items', 'remarks', 'createdAt',
]);

const ALLOWED_FEE_LEDGER_KEYS = new Set([
  'id', 'studentId', 'studentName', 'roll', 'grade', 'totalBilled',
  'totalPaid', 'totalDue', 'waiverTotal', 'lastPaymentDate', 'transactions',
  'history', 'updatedAt',
]);

const ALLOWED_PAYROLL_KEYS = new Set([
  'id', 'voucherNo', 'teacherId', 'teacherName', 'designation', 'staffCategory',
  'month', 'year', 'baseSalary', 'allowances', 'bonus', 'deductions',
  'pfDeduction', 'otherDeduction', 'approvedLeaveDays', 'netPayable',
  'paidAmount', 'status', 'paymentDate', 'paymentMethod', 'bankAccountId',
  'trxId', 'note',
  // Legacy field aliases preserved for backwards compatibility
  'basicSalary', 'houseRent', 'medicalAllowance', 'transportAllowance',
  'deduction', 'absentDeduction', 'netSalary', 'paidDate', 'remarks',
]);

const ALLOWED_EXPENSE_KEYS = new Set([
  'id', 'title', 'category', 'accountCode', 'amount', 'date', 'voucherNo',
  'paidTo', 'paymentMethod', 'bankAccountId', 'approvedBy', 'description',
  'note', 'remarks', 'recipient', 'recordedBy',
]);

const ALLOWED_LEDGER_KEYS = new Set([
  'id', 'date', 'type', 'category', 'title', 'description', 'amount',
  'paymentMethod', 'referenceId', 'voucherNo', 'balanceAfter', 'recordedBy',
]);

const ALLOWED_STIPEND_KEYS = new Set([
  'id', 'studentId', 'name', 'grade', 'section', 'roll', 'isStipend',
  'stipendCategory', 'stipendStatus', 'stipendAmount', 'stipendAccountNo',
  'accountHolder', 'remarks',
]);

const ALLOWED_CLASS_ROUTINE_KEYS = new Set([
  'id', 'classId', 'grade', 'section', 'group', 'day', 'periodNo',
  'startTime', 'endTime', 'subject', 'teacherId', 'teacherName', 'roomNo',
]);

const ALLOWED_SSC_TESTIMONIAL_KEYS = new Set([
  'id', 'studentId', 'studentName', 'studentNameEn', 'fatherName', 'fatherNameEn',
  'motherName', 'motherNameEn', 'gender', 'boardRoll', 'registrationNo',
  'passingYear', 'session', 'group', 'gpa', 'boardName', 'dob', 'refNo',
  'issueDate', 'verificationCode', 'status', 'remarks',
]);

const ALLOWED_ROUTINE_SUBSTITUTION_KEYS = new Set([
  'id', 'date', 'classId', 'periodNo', 'subject', 'absentTeacherId',
  'absentTeacherName', 'substituteTeacherId', 'substituteTeacherName',
  'reason', 'createdBy',
]);

const ALLOWED_PAYMENT_TRANSACTION_KEYS = new Set([
  'id', 'receiptId', 'trxId', 'studentId', 'studentName', 'roll', 'grade',
  'amount', 'gateway', 'method', 'status', 'paidAt', 'month', 'feeType',
  'mobile', 'reference', 'verifiedBy', 'remarks',
]);

const ALLOWED_EXAM_SEAT_PLAN_KEYS = new Set([
  'id', 'examId', 'studentId', 'studentName', 'roll', 'grade', 'section',
  'group', 'roomId', 'roomNo', 'benchNo', 'seatNo',
]);

const ALLOWED_HOMEWORK_KEYS = new Set([
  'id', 'title', 'description', 'grade', 'section', 'group', 'subject',
  'teacherId', 'teacherName', 'dueDate', 'assignedDate', 'attachmentUrl',
  'status', 'createdAt',
]);

const ALLOWED_LIBRARY_BOOK_KEYS = new Set([
  'id', 'accessionNo', 'title', 'author', 'category', 'isbn', 'publisher',
  'totalCopies', 'availableCopies', 'shelfNo', 'status', 'addedAt',
]);

const ALLOWED_LIBRARY_LOAN_KEYS = new Set([
  'id', 'bookId', 'bookTitle', 'borrowerId', 'borrowerName', 'borrowerType',
  'issueDate', 'dueDate', 'returnDate', 'status', 'fine', 'remarks',
]);

const ALLOWED_TRANSPORT_ROUTE_KEYS = new Set([
  'id', 'routeCode', 'routeName', 'vehicleNo', 'driverName',
  'driverPhone', 'stops', 'monthlyFee', 'capacity',
]);

const ALLOWED_HOSTEL_ALLOCATION_KEYS = new Set([
  'id', 'roomId', 'roomNo', 'building', 'bedNo', 'studentId',
  'studentName', 'roll', 'grade', 'monthlyFee', 'active', 'joinedAt',
]);

const ALLOWED_ALUMNI_ARCHIVE_KEYS = new Set([
  'id', 'studentId', 'name', 'fatherName', 'motherName',
  'passingYear', 'batch', 'sscRoll', 'regNo', 'group', 'gpa',
  'phone', 'email', 'currentStatus', 'institutionOrWork',
  'address', 'archivedAt',
]);

const ALLOWED_LEAVE_KEYS = new Set([
  'id', 'teacherId', 'teacherName', 'designation', 'leaveType',
  'startDate', 'endDate', 'totalDays', 'reason', 'status',
  'appliedAt', 'reviewedBy', 'reviewedAt', 'remarks',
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

export interface CloudAuthUser {
  uid: string;
  email: string | null;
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
  code?: string;
}

export {
  DESIGNATED_FIREBASE_ADMIN_UID,
  toAuthorizedCloudAdminMeta,
  toAuthenticatedCloudSessionMeta,
};

const STORAGE_KEY_LAST_CLOUD_SYNC = 'sms_last_firebase_cloud_sync_time';
const STORAGE_KEY_CLOUD_AUTH_META = 'sms_firebase_cloud_auth_meta';
const CLOUD_FETCH_TIMEOUT_MS = 10000;

function withTimeout<T>(promise: Promise<T>, ms: number = CLOUD_FETCH_TIMEOUT_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return new Promise<T>((resolve, reject) => {
    timer = setTimeout(() => reject(new Error('Cloud request timed out')), ms);
    promise.then(resolve, reject);
  }).finally(() => {
    if (timer !== undefined) clearTimeout(timer);
  });
}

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

export function sanitizeSettingsForCloudDoc(
  settings: Partial<SchoolSettings>
): { payload: Record<string, any>; trimmedMediaFields: string[] } {
  const payload: Record<string, any> = {};
  const trimmedMediaFields: string[] = [];
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  for (const [k, rawVal] of Object.entries(settings || {})) {
    if (rawVal === undefined || rawVal === null) continue;
    if (!ALLOWED_SCHOOL_SETTINGS_KEYS.has(k)) continue;

    if (k === 'email') {
      const s = String(rawVal).trim();
      payload.email = s && emailRegex.test(s) ? s : '';
      continue;
    }

    if (k === 'apiBackendUrl') {
      const s = String(rawVal).trim();
      payload.apiBackendUrl = s && /^https:\/\/[^\s/$.?#].[^\s]*$/i.test(s) ? s : '';
      continue;
    }

    if (k === 'padMargins' && rawVal && typeof rawVal === 'object' && !Array.isArray(rawVal)) {
      const m = rawVal as Record<string, unknown>;
      const cleanMargins: Record<string, number> = {};
      for (const side of ['top', 'left', 'right', 'bottom'] as const) {
        const num = Number(m[side]);
        if (Number.isFinite(num) && num >= 0 && num <= 20) {
          cleanMargins[side] = num;
        }
      }
      payload.padMargins = cleanMargins;
      continue;
    }

    if (typeof rawVal === 'string' && rawVal.startsWith('data:')) {
      if (k === 'principalSignature' || k === 'uploadedPadTemplateUrl') {
        if (rawVal.length > 250_000) {
          trimmedMediaFields.push(k);
          continue;
        }
      } else if (
        (k === 'schoolLogo' || k === 'schoolPhoto' || k === 'customBorderPng') &&
        rawVal.length > 680_000
      ) {
        trimmedMediaFields.push(k);
        continue;
      }
    }

    payload[k] = rawVal;
  }
  try {
    return { payload: JSON.parse(JSON.stringify(payload)), trimmedMediaFields };
  } catch {
    return { payload, trimmedMediaFields };
  }
}

export function isVerifiedCloudAdminIdentity(
  uid: string | null | undefined,
  claims?: Record<string, unknown> | null
): boolean {
  if (!uid || typeof uid !== 'string') return false;
  if (claims?.email_verified === false && uid !== DESIGNATED_FIREBASE_ADMIN_UID) {
    return false;
  }
  const role = String(claims?.role || '').toLowerCase();
  return uid === DESIGNATED_FIREBASE_ADMIN_UID || role === 'super_admin' || role === 'admin';
}

function decodeSupabaseRow(row: Record<string, any> | null | undefined): Record<string, any> {
  if (!row || typeof row !== 'object') return {};
  const inner =
    row.data && typeof row.data === 'object' && !Array.isArray(row.data)
      ? { ...(row.data as Record<string, any>) }
      : {};
  return {
    ...inner,
    ...(row.id ? { id: String(row.id) } : {}),
  };
}

function sanitizeLandingDeep(value: any, maxDataUrlLen: number): any {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value === 'string') {
    if (value.startsWith('data:') && value.length > maxDataUrlLen) return '';
    return value;
  }
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'boolean') return value;
  if (Array.isArray(value)) {
    return value
      .map((item) => sanitizeLandingDeep(item, maxDataUrlLen))
      .filter((item) => item !== undefined);
  }
  if (typeof value === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value)) {
      const cleaned = sanitizeLandingDeep(v, maxDataUrlLen);
      if (cleaned !== undefined) out[k] = cleaned;
    }
    return out;
  }
  return undefined;
}

export function sanitizeLandingConfigForCloudDoc(config: LandingPageConfig): Record<string, any> {
  const raw: Record<string, any> = {};
  for (const [k, v] of Object.entries(config || {})) {
    if (v === undefined || !ALLOWED_LANDING_PAGE_KEYS.has(k)) continue;
    raw[k] = v;
  }
  try {
    return sanitizeLandingDeep(JSON.parse(JSON.stringify(raw)), 2_500_000) || {};
  } catch {
    return raw;
  }
}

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
      result.totalStudents = stats.classStats.reduce(
        (sum, item) => sum + (Number(item?.count) || 0),
        0
      );
    }
  }

  return result;
}

function normalizeCloudTeacherStatus(raw: unknown): 'active' | 'inactive' {
  const s = String(raw ?? 'active').trim().toLowerCase();
  if (['inactive', 'disabled', 'suspended', 'terminated', 'resigned', 'archived'].includes(s)) {
    return 'inactive';
  }
  return 'active';
}

/**
 * Merges `/api/workspace/bootstrap` teachers into local storage safely by role:
 * - When `bootstrapRole === 'teacher'`, the server intentionally returns ONLY that 1 teacher's
 *   sanitized profile; we MUST merge that 1 record into `existingLocalTeachers` rather than
 *   wiping out the remaining 15+ teachers in localStorage!
 * - For Admin / Super Admin / Accounts full-directory pulls, preserves local `passwordHash`,
 *   `mustChangePassword`, and `signatureUrl` when omitted by non-admin responses, and normalizes `status`.
 */
export function mergeBootstrapTeachersByRole(params: {
  cloudTeachers: any[];
  existingLocalTeachers: any[];
  bootstrapRole?: string | null;
  preserveLocalOnlyIds?: Set<string>;
}): any[] {
  const cloudList = Array.isArray(params.cloudTeachers) ? params.cloudTeachers : [];
  const localList = Array.isArray(params.existingLocalTeachers) ? params.existingLocalTeachers : [];
  const roleNorm = String(params.bootstrapRole || '').trim().toLowerCase();

  const localById = new Map<string, any>();
  for (const t of localList) {
    if (t && t.id) localById.set(String(t.id), t);
  }

  const enrichFromLocal = (cloudRec: any) => {
    const id = String(cloudRec?.id || '');
    const prev = localById.get(id);
    const merged = prev ? { ...prev, ...cloudRec } : { ...cloudRec };
    if (prev) {
      if (!merged.passwordHash && (prev.passwordHash || prev.password)) {
        merged.passwordHash = prev.passwordHash || prev.password;
      }
      if (merged.mustChangePassword === undefined && prev.mustChangePassword !== undefined) {
        merged.mustChangePassword = prev.mustChangePassword;
      }
      if (!merged.signatureUrl && (prev.signatureUrl || prev.signature)) {
        merged.signatureUrl = prev.signatureUrl || prev.signature;
      }
      if (!merged.photoUrl && (prev.photoUrl || prev.photo)) {
        merged.photoUrl = prev.photoUrl || prev.photo;
      }
    }
    merged.status = normalizeCloudTeacherStatus(merged.status);
    return merged;
  };

  const isFullDirectoryRole =
    roleNorm === 'admin' || roleNorm === 'super_admin' || roleNorm === 'accounts';
  const isTeacherScopedSinglePayload =
    roleNorm === 'teacher' ||
    (!isFullDirectoryRole && cloudList.length === 1 && localList.length > 1);

  if (isTeacherScopedSinglePayload) {
    const updatedById = new Map<string, any>();
    for (const c of cloudList) {
      if (c && c.id) updatedById.set(String(c.id), enrichFromLocal(c));
    }
    const result = localList
      .filter((t) => t && t.id)
      .map((t) => {
        const id = String(t.id);
        if (updatedById.has(id)) {
          const hit = updatedById.get(id)!;
          updatedById.delete(id);
          return hit;
        }
        return { ...t, status: normalizeCloudTeacherStatus(t.status) };
      });
    for (const remaining of updatedById.values()) {
      result.push(remaining);
    }
    return result;
  }

  const mergedFull = cloudList.filter((c) => c && c.id).map(enrichFromLocal);
  if (params.preserveLocalOnlyIds && params.preserveLocalOnlyIds.size > 0) {
    const seen = new Set(mergedFull.map((t) => String(t.id)));
    for (const loc of localList) {
      const id = String(loc?.id || '');
      if (id && !seen.has(id) && params.preserveLocalOnlyIds.has(id)) {
        mergedFull.push({ ...loc, status: normalizeCloudTeacherStatus(loc.status) });
      }
    }
  }
  return mergedFull;
}

class SupabaseSyncService {
  private liveRealtimeChannel: RealtimeChannel | null = null;
  private studentsRealtimeChannel: RealtimeChannel | null = null;
  private landingRealtimeChannel: RealtimeChannel | null = null;
  private liveWorkspaceActive = false;
  private liveWorkspaceRefCount = 0;
  private liveSyncListeners: Array<(state: LiveSyncRuntimeState) => void> = [];
  private liveEventListeners: Array<(event: LiveSyncEvent) => void> = [];
  private storageBroadcastTimer: ReturnType<typeof setTimeout> | null = null;
  private publicLandingSnapshotTimer: ReturnType<typeof setTimeout> | null = null;
  private financeSyncTimer: ReturnType<typeof setTimeout> | null = null;
  private routineSyncTimer: ReturnType<typeof setTimeout> | null = null;
  private rbacSyncTimer: ReturnType<typeof setTimeout> | null = null;
  private realtimeBootstrapTimer: ReturnType<typeof setTimeout> | null = null;
  private onlineReconnectCleanup: (() => void) | null = null;
  private visibilitySyncCleanup: (() => void) | null = null;
  private lastVisibilityBootstrapAt = 0;
  private activePullPromise: Promise<PullAllCloudResult> | null = null;
  private activeSettingsSyncPromise: Promise<{ success: boolean; warning?: string }> | null = null;
  private activePullProgressListeners = new Set<(p: CloudSyncProgress) => void>();
  private latestCloudSession: AuthenticatedCloudSessionMeta | null = null;
  private latestIdentity: FirebaseAuthIdentity | null = null;
  private lastMarksCloudSyncError: (MarksCloudSyncResult & { at: number }) | null = null;
  private inFlightStudentMutations = 0;
  private lastOwnStudentWriteAt = 0;
  private inFlightRbacMutations = 0;
  private pendingRbacSyncUntil = 0;

  public markRbacAssignmentsPendingSync(ttlMs: number = 15000): void {
    this.pendingRbacSyncUntil = Math.max(this.pendingRbacSyncUntil, Date.now() + ttlMs);
  }

  private isRbacAssignmentsSyncProtected(): boolean {
    if (this.inFlightRbacMutations > 0 || Date.now() < this.pendingRbacSyncUntil) {
      return true;
    }
    try {
      const rawDomains = localStorage.getItem('sms_firebase_pending_domains_v1');
      const domains = rawDomains ? JSON.parse(rawDomains) : [];
      return Array.isArray(domains) && domains.includes('workspace_config');
    } catch {
      return false;
    }
  }

  public scheduleRbacAssignmentsCloudSync(): void {
    this.markRbacAssignmentsPendingSync(15000);
    if (typeof window === 'undefined') return;
    if (this.rbacSyncTimer) clearTimeout(this.rbacSyncTimer);
    this.rbacSyncTimer = setTimeout(() => {
      this.rbacSyncTimer = null;
      void this.syncRbacAssignmentsToCloud().catch(() => {});
    }, 350);
  }

  public markStudentsPendingCloudSync(studentIds: string[]): void {
    if (typeof localStorage === 'undefined' || !Array.isArray(studentIds) || studentIds.length === 0) {
      return;
    }
    try {
      const raw = localStorage.getItem(PENDING_STUDENT_MUTATIONS_KEY);
      const map: Record<string, number> = raw ? JSON.parse(raw) : {};
      const now = Date.now();
      for (const id of studentIds) {
        if (id) map[String(id)] = now;
      }
      localStorage.setItem(PENDING_STUDENT_MUTATIONS_KEY, JSON.stringify(map));
    } catch {}
  }

  public clearStudentsPendingCloudSync(studentIds?: string[]): void {
    if (typeof localStorage === 'undefined') return;
    try {
      if (!studentIds) {
        localStorage.removeItem(PENDING_STUDENT_MUTATIONS_KEY);
        return;
      }
      const raw = localStorage.getItem(PENDING_STUDENT_MUTATIONS_KEY);
      if (!raw) return;
      const map: Record<string, number> = JSON.parse(raw) || {};
      for (const id of studentIds) {
        delete map[String(id)];
      }
      if (Object.keys(map).length === 0) {
        localStorage.removeItem(PENDING_STUDENT_MUTATIONS_KEY);
      } else {
        localStorage.setItem(PENDING_STUDENT_MUTATIONS_KEY, JSON.stringify(map));
      }
    } catch {}
  }

  public getLastMarksCloudSyncError(): (MarksCloudSyncResult & { at: number }) | null {
    return this.lastMarksCloudSyncError;
  }

  private sanitizeObject(raw: Record<string, any>, allowedKeys?: Set<string>): Record<string, any> {
    if (!raw || typeof raw !== 'object') return {};
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(raw)) {
      if (v === undefined) continue;
      if (allowedKeys && !allowedKeys.has(k)) continue;
      out[k] = v;
    }
    try {
      return JSON.parse(JSON.stringify(out));
    } catch {
      return out;
    }
  }

  private readLocalJson<T>(key: string, fallback: T): T {
    if (typeof localStorage === 'undefined') return fallback;
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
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
    }, 350);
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

  private notifyLiveSyncState(): void {
    const state = this.getLiveSyncState();
    this.liveSyncListeners.forEach((fn) => {
      try {
        fn(state);
      } catch {}
    });
  }

  private emitPullProgress(progress: CloudSyncProgress): void {
    this.activePullProgressListeners.forEach((listener) => {
      try {
        listener(progress);
      } catch {}
    });
  }

  // ===========================================================================
  // 1. Auth & Cloud Session Metadata
  // ===========================================================================

  public getCloudAuthUser(): CloudAuthUser | null {
    if (this.latestIdentity?.uid) {
      return {
        uid: this.latestIdentity.uid,
        email: this.latestIdentity.email,
      };
    }
    if (this.latestCloudSession?.uid) {
      return {
        uid: this.latestCloudSession.uid,
        email: this.latestCloudSession.email,
      };
    }
    return null;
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

  public async waitForCloudAuthReady(timeoutMs: number = 2500): Promise<void> {
    if (typeof window === 'undefined') return;
    const identity = await firebaseAuthService.waitUntilReady(timeoutMs);
    if (identity) {
      this.latestIdentity = identity;
      this.latestCloudSession = toAuthenticatedCloudSessionMeta(identity);
    }
  }

  public async getVerifiedCloudAdminUser(): Promise<CloudAuthUser | null> {
    if (typeof window === 'undefined') return null;
    const identity = await firebaseAuthService.waitUntilReady(3000);
    if (!identity || !identity.isAdmin) return null;
    this.latestIdentity = identity;
    return { uid: identity.uid, email: identity.email };
  }

  public async getVerifiedCloudIdentity(): Promise<FirebaseAuthIdentity | null> {
    if (typeof window === 'undefined') return null;
    const identity = await firebaseAuthService.waitUntilReady(3000);
    if (!identity || identity.role === 'unauthorized') return null;
    this.latestIdentity = identity;
    return identity;
  }

  public getCloudSessionUser(): AuthenticatedCloudSessionMeta | null {
    if (this.latestCloudSession) return this.latestCloudSession;
    const localSess = teacherAuthService.getSession();
    const remembered = this.getRememberedCloudAuthMeta();
    if (!remembered && !localSess) return null;
    const role = localSess?.role || 'unauthorized';
    if (role === 'unauthorized') return null;
    return {
      uid: remembered?.uid || `local_${localSess?.accountId || localSess?.teacherId || 'user'}`,
      email: remembered?.email || null,
      role,
      isSuperAdmin: role === 'super_admin',
      isAdmin: role === 'super_admin' || role === 'admin',
      isAccounts: role === 'accounts',
      isTeacher: role === 'teacher',
      teacherId: localSess?.teacherId || null,
      accountId: localSess?.accountId || null,
    };
  }

  public async signInWithStaffCustomToken(customToken: string): Promise<{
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
    this.latestIdentity = res.identity;
    this.latestCloudSession = toAuthenticatedCloudSessionMeta(res.identity);
    const user: CloudAuthUser = { uid: res.identity.uid, email: res.identity.email };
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

  public subscribeCloudSession(
    callback: (user: AuthenticatedCloudSessionMeta | null, ready?: boolean) => void
  ): () => void {
    if (typeof window === 'undefined') {
      callback(null, true);
      return () => {};
    }
    return firebaseAuthService.subscribeIdentity((identity, ready) => {
      this.latestIdentity = identity;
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
            void this.syncSettingsToCloud(settingsService.getSettings()).catch(() => {});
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
      this.latestIdentity = identity;
      const mapped = toAuthorizedCloudAdminMeta(identity);
      if (mapped) {
        try {
          localStorage.setItem(
            STORAGE_KEY_CLOUD_AUTH_META,
            JSON.stringify({ ...mapped, signedInAt: Date.now() })
          );
        } catch {}
        if (isSettingsPendingCloudSync()) {
          void this.syncSettingsToCloud(settingsService.getSettings()).catch(() => {});
        }
      }
      callback(mapped, ready);
    });
  }

  public async signInCloudAdmin(
    email: string,
    password: string
  ): Promise<{ success: boolean; message: string; user?: CloudAuthUser; errorCode?: string }> {
    const res = await firebaseAuthService.signInWithEmail(email, password, { requireAdmin: true });
    if (!res.success || !res.identity) {
      if (res.code === 'auth/unauthorized-admin' && typeof window !== 'undefined') {
        try {
          localStorage.removeItem(STORAGE_KEY_CLOUD_AUTH_META);
        } catch {}
      }
      return {
        success: false,
        errorCode: res.code === 'auth/unauthorized-admin' ? 'auth/not-admin' : res.code,
        message: res.message,
      };
    }
    this.latestIdentity = res.identity;
    this.latestCloudSession = toAuthenticatedCloudSessionMeta(res.identity);
    const user: CloudAuthUser = { uid: res.identity.uid, email: res.identity.email };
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
      } catch {}
    }
    if (isSettingsPendingCloudSync()) {
      void this.syncSettingsToCloud(settingsService.getSettings()).catch(() => {});
    }
    this.notifyLiveSyncState();
    return {
      success: true,
      message: 'Supabase ক্লাউড অ্যাকাউন্ট সফলভাবে সংযুক্ত হয়েছে।',
      user,
    };
  }

  public async sendCloudAdminPasswordReset(
    email: string
  ): Promise<{ success: boolean; message: string }> {
    const res = await firebaseAuthService.sendPasswordReset(email);
    return { success: res.success, message: res.message };
  }

  public async signOutCloudAdmin(): Promise<void> {
    this.stopLiveWorkspaceSync();
    this.latestIdentity = null;
    this.latestCloudSession = null;
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem(STORAGE_KEY_CLOUD_AUTH_META);
      } catch {}
    }
    try {
      await firebaseAuthService.signOutUser();
    } catch {}
    this.notifyLiveSyncState();
  }

  public getLiveSyncState(): LiveSyncRuntimeState {
    const user = this.getCloudAuthUser();
    const lastSyncTime =
      typeof window !== 'undefined' ? localStorage.getItem(STORAGE_KEY_LAST_CLOUD_SYNC) : null;
    return {
      active: this.liveWorkspaceActive && Boolean(user),
      connectedEmail: user?.email || null,
      connectedUid: user?.uid || null,
      lastSyncTime,
    };
  }

  public subscribeLiveSyncState(listener: (state: LiveSyncRuntimeState) => void): () => void {
    this.liveSyncListeners.push(listener);
    listener(this.getLiveSyncState());
    return () => {
      this.liveSyncListeners = this.liveSyncListeners.filter((l) => l !== listener);
    };
  }

  public getStatus(): CloudSyncStatus {
    const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : false;
    const lastSyncTime =
      typeof window !== 'undefined' ? localStorage.getItem(STORAGE_KEY_LAST_CLOUD_SYNC) : null;
    return {
      isConfigured: isSupabaseConfigured(),
      projectId: supabaseConfig.projectId,
      isOnline,
      lastSyncTime,
    };
  }

  // ===========================================================================
  // 2. Server API Mutation & Bootstrap Gateways
  // ===========================================================================

  public async ensureAuthToken(): Promise<string | null> {
    const localSess = teacherAuthService.getSession();
    if (
      localSess &&
      this.latestIdentity &&
      !isCloudIdentityCompatibleWithSession(localSess, this.latestIdentity)
    ) {
      this.latestIdentity = null;
      this.latestCloudSession = null;
      await firebaseAuthService.signOutUser().catch(() => {});
      await teacherAuthService.ensureCloudSession().catch(() => false);
    }
    let token = await getActiveSupabaseAccessToken();
    if (!token && localSess) {
      await teacherAuthService.ensureCloudSession().catch(() => false);
      token = await getActiveSupabaseAccessToken();
    }
    return token;
  }

  private async mutateViaServerApiDetailed(
    payload: {
      action: 'set' | 'patch' | 'delete' | 'batch_set' | 'batch_delete';
      collection: string;
      docId?: string;
      data?: Record<string, any>;
      items?: Array<{ docId: string; data: Record<string, any> }>;
      docIds?: string[];
      replace?: boolean;
    },
    timeoutMs: number = 15000
  ): Promise<{ ok: boolean; error?: string; status?: number }> {
    if (typeof window === 'undefined' || typeof fetch !== 'function') {
      return { ok: false, error: 'Browser environment unavailable' };
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return { ok: false, error: 'ডিভাইস অফলাইনে আছে।' };
    }
    try {
      const apiUrl = buildApiUrl('/api/workspace/mutate/', {
        settingsBackendUrl: settingsService.getSettings().apiBackendUrl,
      });
      if (!canSendAuthTokenToUrl(apiUrl)) {
        return { ok: false, error: 'অননুমোদিত API ঠিকানা।' };
      }
      const token = await this.ensureAuthToken();
      if (!token) {
        return { ok: false, error: 'ক্লাউড লগইন সেশন পাওয়া যায়নি। পুনরায় লগইন করুন।' };
      }
      const res = await withTimeout(
        fetch(apiUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(payload),
        }),
        timeoutMs
      );
      const data = (await res.json().catch(() => null)) as {
        success?: boolean;
        error?: string;
      } | null;
      if (!res.ok || !data?.success) {
        return {
          ok: false,
          status: res.status,
          error: data?.error || `সার্ভার এরর (HTTP ${res.status})`,
        };
      }
      return { ok: true, status: res.status };
    } catch (err: any) {
      return {
        ok: false,
        error: err?.message || 'নেটওয়ার্ক টাইমআউট। পুনরায় চেষ্টা করুন।',
      };
    }
  }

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
    timeoutMs: number = 12000
  ): Promise<boolean> {
    return (await this.mutateViaServerApiDetailed(payload, timeoutMs)).ok;
  }

  private async uploadCollectionDocs(
    collectionName: string,
    entries: Array<{ docId: string; data: Record<string, any> }>,
    replace = false
  ): Promise<number> {
    if (!entries || entries.length === 0) return 0;
    // Students & large collections upload in crisp 50-row chunks so Vercel functions stay fast & reliable
    const chunkSize = collectionName === 'students' ? 50 : 150;
    let uploaded = 0;
    for (let i = 0; i < entries.length; i += chunkSize) {
      const slice = entries.slice(i, i + chunkSize);
      const res = await this.mutateViaServerApiDetailed(
        {
          action: 'batch_set',
          collection: collectionName,
          replace,
          items: slice,
        },
        25000
      );
      if (!res.ok) {
        throw new Error(res.error || `Supabase batch upload failed for ${collectionName}`);
      }
      uploaded += slice.length;
    }
    return uploaded;
  }

  public async testConnection(): Promise<{ success: boolean; message: string; latencyMs?: number }> {
    if (!isSupabaseConfigured()) {
      return { success: false, message: 'Supabase কনফিগারেশন পাওয়া যায়নি।' };
    }
    const start = Date.now();
    try {
      const apiUrl = buildApiUrl('/api/public/school-data/', {
        settingsBackendUrl: settingsService.getSettings().apiBackendUrl,
      });
      const res = await withTimeout(fetch(apiUrl, { cache: 'no-store' }), 8000);
      const data = (await res.json().catch(() => null)) as {
        success?: boolean;
        totalStudents?: number;
        error?: string;
      } | null;
      const latencyMs = Date.now() - start;
      if (!res.ok || !data?.success) {
        return {
          success: false,
          message: data?.error || `সার্ভার রেসপন্স HTTP ${res.status}`,
          latencyMs,
        };
      }
      const studentCount = Number(data.totalStudents || 0);
      return {
        success: true,
        message: `Supabase PostgreSQL সফলভাবে সংযুক্ত (${latencyMs}ms • ক্লাউডে ${studentCount} জন শিক্ষার্থী)`,
        latencyMs,
      };
    } catch (err: any) {
      return {
        success: false,
        message: err?.message || 'Supabase ক্লাউড সংযোগ স্থাপন করা সম্ভব হয়নি।',
      };
    }
  }

  // ===========================================================================
  // 3. Full Cloud Pull / Workspace Bootstrap Hydration
  // ===========================================================================

  private applyWorkspaceConfigSnapshot(docId: string, docData: Record<string, any>): void {
    const setIfDefined = (key: string, val: unknown) => {
      if (val !== undefined && val !== null) {
        try {
          localStorage.setItem(key, JSON.stringify(val));
        } catch {}
      }
    };
    if (docId === 'finance_config') {
      setIfDefined('sms_class_fees_config', docData.classFeesConfig);
      setIfDefined('sms_fee_sectors', docData.feeSectors);
      setIfDefined('sms_bank_accounts', docData.bankAccounts);
      setIfDefined('sms_student_waivers', docData.studentWaivers);
      setIfDefined('sms_fee_refunds', docData.feeRefunds);
      setIfDefined('sms_chart_of_accounts', docData.chartOfAccounts);
      setIfDefined('sms_vouchers_ledger', docData.vouchersLedger);
      setIfDefined('sms_payment_history', docData.paymentHistory);
      setIfDefined('sms_finance_settings', docData.financeSettings);
      if (docData.salaryProfiles && typeof docData.salaryProfiles === 'object' && !Array.isArray(docData.salaryProfiles)) {
        setIfDefined('sms_staff_salary_profiles', docData.salaryProfiles);
      }
    } else if (docId === 'rbac_assignments') {
      if (this.isRbacAssignmentsSyncProtected()) {
        return;
      }
      setIfDefined('sms_rbac_subject_assignments', docData.subjectAssignments);
      setIfDefined('sms_rbac_class_teachers', docData.classTeachers);
    } else if (docId === 'sms_meta') {
      setIfDefined('sms_templates', docData.templates);
      setIfDefined('sms_logs_history', docData.recentLogs);
    } else if (docId === 'routine_config') {
      setIfDefined('sms_routine_periods_config', docData.periods);
      setIfDefined('sms_routine_days_config', docData.days);
    } else if (docId === 'exam_logistics') {
      if (Array.isArray(docData.rooms) && docData.rooms.length > 0) {
        setIfDefined('sms_exam_hall_rooms', docData.rooms);
        setIfDefined('sms_exam_rooms', docData.rooms);
      }
      if (Array.isArray(docData.invigilatorDuties) && docData.invigilatorDuties.length > 0) {
        setIfDefined('sms_exam_invigilator_duties', docData.invigilatorDuties);
        setIfDefined('sms_invigilator_duties', docData.invigilatorDuties);
      }
      setIfDefined('sms_seat_plan_active_template_v1', docData.activeTemplate);
      setIfDefined('sms_seat_plan_saved_presets_v1', docData.savedTemplates);
      setIfDefined('sms_exam_duty_plans_v2', docData.dutyPlansV2);
      setIfDefined('sms_exam_duty_bills_v1', docData.dutyBillsV1);
    } else if (docId === 'app_branding') {
      setIfDefined('sms_app_branding_config_v1', docData);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('sms_app_branding_updated'));
      }
    }
  }

  private mergeCloudStudentsPreservingLocalPending(cloudStudents: Student[]): Student[] {
    let local: any[] = [];
    try {
      const raw = localStorage.getItem('sms_students');
      local = raw ? JSON.parse(raw) : [];
    } catch {
      local = [];
    }
    if (!Array.isArray(local) || local.length === 0) return cloudStudents;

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

    let studentsDomainPending = false;
    try {
      const rawDomains = localStorage.getItem('sms_firebase_pending_domains_v1');
      const domains = rawDomains ? JSON.parse(rawDomains) : [];
      studentsDomainPending = Array.isArray(domains) && domains.includes('students');
    } catch {}

    try {
      const rawMutated = localStorage.getItem(PENDING_STUDENT_MUTATIONS_KEY);
      const mutatedMap: Record<string, number> = rawMutated ? JSON.parse(rawMutated) : {};
      const now = Date.now();
      for (const [id, ts] of Object.entries(mutatedMap)) {
        if (studentsDomainPending || this.inFlightStudentMutations > 0 || now - Number(ts || 0) < PENDING_STUDENT_MUTATION_TTL_MS) {
          pendingIds.add(String(id));
        }
      }
    } catch {}

    const localById = new Map(local.map((st: any) => [String(st.id), st]));
    const merged: any[] = cloudStudents.map((cs: any) => {
      const idStr = String(cs.id);
      const localCopy = localById.get(idStr);
      // Protect in-flight or unsynced local promotions/edits (e.g. session '২০২৭') from stale cloud overwrites!
      if (localCopy && (pendingIds.has(idStr) || this.inFlightStudentMutations > 0)) {
        return {
          ...cs,
          ...localCopy,
          photo: localCopy.photo || cs.photo || '',
        };
      }
      return localCopy?.photo && !cs.photo ? { ...cs, photo: localCopy.photo } : cs;
    });
    const cloudIds = new Set(cloudStudents.map((cs: any) => String(cs.id)));
    for (const st of local) {
      if (st?.id && !cloudIds.has(String(st.id)) && (pendingIds.has(String(st.id)) || studentsDomainPending)) {
        merged.push(st);
      }
    }
    return merged as Student[];
  }

  private static markSavedAtMap(): Record<string, number> {
    try {
      const raw = localStorage.getItem('sms_marks_saved_at');
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  private static stampMarkKeysSaved(keys: string[], at: number): void {
    try {
      const map = SupabaseSyncService.markSavedAtMap();
      keys.forEach((k) => {
        map[k] = at;
      });
      localStorage.setItem('sms_marks_saved_at', JSON.stringify(map));
    } catch {}
  }

  private applyCloudMarkDoc(data: any): 'applied' | 'repush' | 'skipped' {
    if (!data?.storageKey || typeof data?.value !== 'string') return 'skipped';
    const key = String(data.storageKey);
    if (!key.startsWith('sms_marks_')) return 'skipped';
    const parsedIso = typeof data.updatedAt === 'string' ? Date.parse(data.updatedAt) : NaN;
    const cloudSavedAt =
      typeof data.clientUpdatedAt === 'number'
        ? data.clientUpdatedAt
        : Number.isFinite(parsedIso)
          ? parsedIso
          : undefined;
    const localSavedAt = SupabaseSyncService.markSavedAtMap()[key];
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
    if (cloudSavedAt) SupabaseSyncService.stampMarkKeysSaved([key], cloudSavedAt);
    invalidateMarkStorageCache();
    return 'applied';
  }

  private async tryPullWorkspaceFromServerBootstrap(
    timeoutMs: number = 12000,
    forceFull: boolean = false
  ): Promise<PullAllCloudResult | null> {
    if (typeof window === 'undefined' || typeof fetch !== 'function') return null;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return null;
    try {
      const apiUrl = buildApiUrl('/api/workspace/bootstrap/', {
        settingsBackendUrl: settingsService.getSettings().apiBackendUrl,
      });
      if (!canSendAuthTokenToUrl(apiUrl)) return null;
      const token = await this.ensureAuthToken();
      if (!token) return null;

      const session = this.getCloudSessionUser();
      const localSess = teacherAuthService.getSession();
      const activeRole = String(localSess?.role || session?.role || '').trim().toLowerCase();
      const isFullDirectoryRole =
        activeRole === 'admin' || activeRole === 'super_admin' || activeRole === 'accounts';
      const currentUid = session?.uid || 'supabase-staff';
      const params = new URLSearchParams();
      if (session?.teacherId) params.set('teacherId', session.teacherId);

      let needsForcedDirectoryUpgrade = false;
      if (isFullDirectoryRole) {
        try {
          const cachedRole = (localStorage.getItem('sms_bootstrap_role') || '').trim().toLowerCase();
          const localTeachers = this.readLocalJson<any[]>('sms_rbac_teachers', []);
          if (cachedRole === 'teacher' || localTeachers.length <= 1) {
            needsForcedDirectoryUpgrade = true;
          }
        } catch {}
      }

      if (forceFull || needsForcedDirectoryUpgrade) {
        params.set('force', '1');
      } else if (hasHydratedLocalWorkspace()) {
        try {
          const cachedUid = localStorage.getItem('sms_bootstrap_uid') || '';
          const cachedVer = localStorage.getItem('sms_bootstrap_version') || '';
          const cachedMarksVer = localStorage.getItem('sms_bootstrap_marks_version') || '';
          if (cachedUid === currentUid) {
            if (cachedVer) params.set('ifVersion', cachedVer);
            if (cachedMarksVer) params.set('marksVersion', cachedMarksVer);
          }
        } catch {}
      }
      const qs = params.toString();
      const urlWithHint = qs ? `${apiUrl}?${qs}` : apiUrl;

      const res = await withTimeout(
        fetch(urlWithHint, {
          method: 'GET',
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        }),
        timeoutMs
      );
      if (!res.ok) return null;

      const payload = (await res.json()) as {
        success?: boolean;
        notModified?: boolean;
        version?: string;
        marksVersion?: string;
        examMarksUnchanged?: boolean;
        role?: string;
        data?: Record<string, any>;
      };
      if (!payload?.success) return null;

      if (payload.notModified) {
        writeCloudSyncMeta(undefined, {
          lastFullPullAt: Date.now(),
          uid: currentUid,
          version: CLOUD_SYNC_SCHEMA_VERSION,
        });
        this.emitPullProgress({
          step: 'ক্লাউডের সাথে সকল তথ্য ইতিমধ্যেই হালনাগাদ রয়েছে ✓',
          current: 100,
          total: 100,
          percent: 100,
          status: 'completed',
        });
        return {
          success: true,
          skipped: true,
          skipReason: 'fresh-local-cache',
          studentCount: studentService.getAllStudents().length,
          message: 'ক্লাউডে নতুন কোনো পরিবর্তন নেই — লোকাল ক্যাশ হালনাগাদ রয়েছে।',
        };
      }

      if (!payload.data) return null;

      const d = payload.data;
      this.emitPullProgress({
        step: 'সার্ভার থেকে বিদ্যালয়ের সকল তথ্য আপডেট হচ্ছে...',
        current: 70,
        total: 100,
        percent: 70,
        status: 'syncing',
      });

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

      if (d.landingConfig && typeof d.landingConfig === 'object') {
        try {
          localStorage.setItem('sms_landing_published', JSON.stringify(d.landingConfig));
          localStorage.setItem('sms_landing_draft', JSON.stringify(d.landingConfig));
        } catch {}
      }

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
          localStorage.setItem(
            'sms_students',
            JSON.stringify(this.mergeCloudStudentsPreservingLocalPending(cloudStudents))
          );
        } catch {}
      }

      if (Array.isArray(d.teachers) && d.teachers.length > 0) {
        const existingLocal = teacherAuthService.getAllTeachers();
        let teachersPendingDomain = false;
        try {
          const rawDomains = localStorage.getItem('sms_firebase_pending_domains_v1');
          const domains = rawDomains ? JSON.parse(rawDomains) : [];
          teachersPendingDomain = Array.isArray(domains) && domains.includes('teachers');
        } catch {}
        const preserveIds = teachersPendingDomain
          ? new Set(existingLocal.map((t: any) => String(t.id)))
          : undefined;

        const mergedTeachers = mergeBootstrapTeachersByRole({
          cloudTeachers: d.teachers,
          existingLocalTeachers: existingLocal,
          bootstrapRole: payload.role || activeRole,
          preserveLocalOnlyIds: preserveIds,
        });
        try {
          localStorage.setItem('sms_rbac_teachers', JSON.stringify(mergedTeachers));
          localStorage.setItem(
            'sms_teachers_list',
            JSON.stringify(mergedTeachers.map(({ signatureUrl: _sig, ...rest }: any) => rest))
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
      setArrayIfPresent('sms_logs_history', d.smsLogs);
      setArrayIfPresent('sms_audit_logs', d.auditLogs);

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

      if (!payload.examMarksUnchanged && Array.isArray(d.examMarks)) {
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
            try {
              localStorage.setItem(a.storageKey, a.value);
            } catch {}
          }
        });
      }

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
        if (ad.promotion_state && typeof ad.promotion_state === 'object') {
          if (Array.isArray(ad.promotion_state.history)) {
            localStorage.setItem('sms_promotion_history', JSON.stringify(ad.promotion_state.history));
          }
          if (Array.isArray(ad.promotion_state.staged)) {
            localStorage.setItem('sms_staged_promotions', JSON.stringify(ad.promotion_state.staged));
          }
          window.dispatchEvent(new CustomEvent('sms_promotion_state_changed', { detail: ad.promotion_state }));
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
      try {
        localStorage.setItem('sms_bootstrap_uid', currentUid);
        localStorage.setItem('sms_bootstrap_role', String(payload.role || activeRole || ''));
        if (payload.version) localStorage.setItem('sms_bootstrap_version', payload.version);
        if (payload.marksVersion) {
          localStorage.setItem('sms_bootstrap_marks_version', payload.marksVersion);
        }
      } catch {}
      writeCloudSyncMeta(undefined, {
        lastFullPullAt: Date.now(),
        uid: this.getCloudAuthUser()?.uid || 'supabase-staff',
        version: CLOUD_SYNC_SCHEMA_VERSION,
      });
      try {
        sessionStorage.setItem('sms_cloud_restore_checked', '1');
        window.dispatchEvent(new Event('storage'));
        window.dispatchEvent(
          new CustomEvent('sms_workspace_synced', { detail: { studentCount: cloudStudents.length } })
        );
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
        message: `Supabase সার্ভার থেকে ${resolvedCount} জন শিক্ষার্থীর তথ্য ও সকল মডিউল লোড হয়েছে।`,
      };
    } catch {
      return null;
    }
  }

  public async ensureWorkspaceHydratedFromCloud(options?: {
    onProgress?: (p: CloudSyncProgress) => void;
    force?: boolean;
    timeoutMs?: number;
    reason?: string;
  }): Promise<PullAllCloudResult> {
    const localCount = studentService.getAllStudents().length;
    if (!isSupabaseConfigured() || (typeof navigator !== 'undefined' && !navigator.onLine)) {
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
      currentUid: this.getCloudAuthUser()?.uid,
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

  public async pullAllFromCloud(
    onProgress?: (p: CloudSyncProgress) => void,
    options?: PullAllCloudOptions
  ): Promise<PullAllCloudResult> {
    if (!isSupabaseConfigured()) {
      throw new Error('Supabase কনফিগারেশন পাওয়া যায়নি।');
    }
    if (onProgress) this.activePullProgressListeners.add(onProgress);
    const cleanup = () => {
      if (onProgress) this.activePullProgressListeners.delete(onProgress);
    };
    if (this.activePullPromise) return this.activePullPromise.finally(cleanup);

    const runPromise = (async (): Promise<PullAllCloudResult> => {
      this.emitPullProgress({
        step: 'Supabase ক্লাউড থেকে তথ্য নামানো হচ্ছে...',
        current: 15,
        total: 100,
        percent: 15,
        status: 'syncing',
      });
      try {
        await this.waitForCloudAuthReady();
        canonicalizeLocalStorageKeys();
        const boot = await this.tryPullWorkspaceFromServerBootstrap(
          options?.timeoutMs ?? 12000,
          Boolean(options?.force)
        );
        if (boot) return boot;

        // Public fallback if unauthenticated
        const pub = await this.fetchPublicSchoolOverviewFromServer();
        const count = pub?.totalStudents || studentService.getAllStudents().length;
        this.emitPullProgress({
          step: 'পাবলিক ক্লাউড তথ্য লোড হয়েছে।',
          current: 100,
          total: 100,
          percent: 100,
          status: 'completed',
        });
        return {
          success: Boolean(pub),
          studentCount: count,
          message: pub
            ? 'পাবলিক ডাটা লোড হয়েছে। সম্পূর্ণ কাজের জন্য অনুগ্রহ করে স্টাফ/অ্যাডমিন লগইন করুন।'
            : 'সার্ভার থেকে ডাটা লোড করা যায়নি।',
        };
      } catch (err: any) {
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
      if (this.activePullPromise === runPromise) this.activePullPromise = null;
      cleanup();
    });
  }

  // ===========================================================================
  // 4. Full Cloud Upload & Module Syncs (Zero-Loss via Server Gateway)
  // ===========================================================================

  private buildExtendedModuleEntries() {
    const invoices = this.readLocalJson<any[]>('sms_fee_invoices', [])
      .filter((inv) => inv && inv.id && inv.studentId)
      .map((inv) => ({
        docId: String(inv.id),
        data: this.sanitizeObject(
          {
            ...inv,
            id: String(inv.id),
            studentId: String(inv.studentId),
            studentName: String(inv.studentName || 'Student'),
            totalAmount: Number(inv.totalAmount ?? inv.amount ?? 0),
          },
          ALLOWED_FEE_INVOICE_KEYS
        ),
      }));

    const rawLedgers = this.readLocalJson<Record<string, any>>('sms_student_fee_ledgers', {});
    const feeLedgers = Object.entries(rawLedgers)
      .filter(([, val]) => val && typeof val === 'object')
      .map(([studentId, val]) => ({
        docId: String(val.id || studentId),
        data: this.sanitizeObject({ ...val, id: String(val.id || studentId), studentId }, ALLOWED_FEE_LEDGER_KEYS),
      }));

    const payrollRecords = this.readLocalJson<any[]>('sms_payroll_records', [])
      .filter((pr) => pr && pr.id && (pr.teacherId || pr.teacherName))
      .map((pr) => ({
        docId: String(pr.id),
        data: this.sanitizeObject({ ...pr, id: String(pr.id) }, ALLOWED_PAYROLL_KEYS),
      }));

    const expenseRecords = this.readLocalJson<any[]>('sms_expenses', [])
      .filter((ex) => ex && ex.id && (ex.title || ex.category || ex.paidTo))
      .map((ex) => ({
        docId: String(ex.id),
        data: this.sanitizeObject({ ...ex, id: String(ex.id) }, ALLOWED_EXPENSE_KEYS),
      }));

    const ledgerRecords = this.readLocalJson<any[]>('school_ledger_records', [])
      .filter((l) => l && l.id && l.date)
      .map((l) => ({
        docId: String(l.id),
        data: this.sanitizeObject({ ...l, id: String(l.id) }, ALLOWED_LEDGER_KEYS),
      }));

    const rawStipend = this.readLocalJson<any[]>('sms_stipend_students', []);
    const allStudents = this.readLocalJson<any[]>('sms_students', []);
    const stipendMap = new Map<string, any>();
    [...allStudents.filter((s) => s?.isStipend), ...rawStipend].forEach((s) => {
      if (!s || !(s.id || s.studentId)) return;
      const docId = String(s.id || s.studentId);
      stipendMap.set(docId, {
        docId,
        data: this.sanitizeObject(
          { ...s, id: docId, studentId: String(s.studentId || docId), isStipend: s.isStipend !== false },
          ALLOWED_STIPEND_KEYS
        ),
      });
    });

    const teacherLeaves = this.readLocalJson<any[]>('sms_teacher_leave_applications', [])
      .filter((lv) => lv && lv.id && lv.teacherId)
      .map((lv) => ({
        docId: String(lv.id),
        data: this.sanitizeObject(lv, ALLOWED_LEAVE_KEYS),
      }));

    const classRoutines = this.readLocalJson<any[]>('sms_master_class_routine', [])
      .filter((r) => r && r.classId && r.subject && VALID_ROUTINE_DAYS.includes(r.day))
      .map((r, idx) => {
        const periodNo = Math.max(1, Math.min(12, Math.trunc(Number(r.periodNo || 1))));
        const docId = String(r.id || `ROT-${r.classId}-${r.day}-P${periodNo}-${idx}`);
        return {
          docId,
          data: this.sanitizeObject({ ...r, id: docId, periodNo }, ALLOWED_CLASS_ROUTINE_KEYS),
        };
      });

    const rawTestimonials = this.readLocalJson<any[]>('sms_ssc_testimonials', []);
    const certTestimonials = this.readLocalJson<any[]>('sms_certificates_history', []).filter(
      (c) => c?.type === 'ssc_testimonial'
    );
    const testimonialMap = new Map<string, any>();
    [...certTestimonials, ...rawTestimonials].forEach((t, idx) => {
      if (!t || !(t.studentName || t.name)) return;
      const docId = String(t.id || t.refNo || `ssc_test_${idx}`);
      testimonialMap.set(docId, {
        docId,
        data: this.sanitizeObject({ ...t, id: docId, refNo: String(t.refNo || docId) }, ALLOWED_SSC_TESTIMONIAL_KEYS),
      });
    });

    const routineSubstitutions = this.readLocalJson<any[]>('sms_routine_substitutions', [])
      .filter((s) => s && s.id && s.date)
      .map((s) => ({ docId: String(s.id), data: this.sanitizeObject(s, ALLOWED_ROUTINE_SUBSTITUTION_KEYS) }));

    const feePaymentTransactions = this.readLocalJson<any[]>('sms_payment_transactions', [])
      .filter((tx) => tx && tx.id && tx.studentId)
      .map((tx) => ({ docId: String(tx.id), data: this.sanitizeObject(tx, ALLOWED_PAYMENT_TRANSACTION_KEYS) }));

    const examSeatPlans = this.readLocalJson<any[]>('sms_exam_seat_plans', [])
      .filter((sp) => sp && sp.id && sp.examId && sp.studentId)
      .map((sp) => ({ docId: String(sp.id), data: this.sanitizeObject(sp, ALLOWED_EXAM_SEAT_PLAN_KEYS) }));

    const homeworkAssignments = this.readLocalJson<any[]>('sms_homework_assignments', [])
      .filter((hw) => hw && hw.id && hw.title)
      .map((hw) => ({ docId: String(hw.id), data: this.sanitizeObject(hw, ALLOWED_HOMEWORK_KEYS) }));

    const libraryBooks = this.readLocalJson<any[]>('sms_library_books', [])
      .filter((b) => b && b.id && b.title)
      .map((b) => ({ docId: String(b.id), data: this.sanitizeObject(b, ALLOWED_LIBRARY_BOOK_KEYS) }));

    const libraryLoans = this.readLocalJson<any[]>('sms_library_loans', [])
      .filter((l) => l && l.id && l.bookId)
      .map((l) => ({ docId: String(l.id), data: this.sanitizeObject(l, ALLOWED_LIBRARY_LOAN_KEYS) }));

    const transportRoutes = this.readLocalJson<any[]>('sms_campus_transport', [])
      .filter((r) => r && r.id && r.routeName)
      .map((r) => ({ docId: String(r.id), data: this.sanitizeObject(r, ALLOWED_TRANSPORT_ROUTE_KEYS) }));

    const hostelAllocations = this.readLocalJson<any[]>('sms_hostel_allocations', [])
      .filter((h) => h && h.id && h.studentId)
      .map((h) => ({ docId: String(h.id), data: this.sanitizeObject(h, ALLOWED_HOSTEL_ALLOCATION_KEYS) }));

    const alumniArchive = this.readLocalJson<any[]>('sms_alumni_archive', [])
      .filter((a) => a && a.id && a.name)
      .map((a) => ({ docId: String(a.id), data: this.sanitizeObject(a, ALLOWED_ALUMNI_ARCHIVE_KEYS) }));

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

  public async uploadAllToCloud(
    onProgress?: (p: CloudSyncProgress) => void
  ): Promise<{ success: boolean; uploadedCount: number; message: string }> {
    const reportProgress = (step: string, current: number, total: number) => {
      if (onProgress) {
        onProgress({
          step,
          current,
          total,
          percent: total > 0 ? Math.round((current / total) * 100) : 0,
          status: 'syncing',
        });
      }
    };

    try {
      await this.waitForCloudAuthReady();
      canonicalizeLocalStorageKeys();
      reportProgress('স্কুল সেটিংস ও কনফিগারেশন ক্লাউডে পাঠানো হচ্ছে...', 5, 100);

      const currentSettings = settingsService.getSettings();
      await this.syncSettingsToCloud(currentSettings);

      try {
        const localSmsConfig = smsService.getConfig();
        if (localSmsConfig.provider !== 'demo_mode' && localSmsConfig.apiKey.trim()) {
          await smsService.saveConfigToCloud(localSmsConfig);
        }
      } catch {}

      reportProgress('ল্যান্ডিং পেইজ, নোটিশ ও শিক্ষক তালিকা পাঠানো হচ্ছে...', 18, 100);
      await this.publishPublicSnapshotToCloud();

      const notices = noticeService.getNotices();
      if (notices.length > 0) {
        await this.uploadCollectionDocs(
          'notices',
          notices.map((n) => ({ docId: String(n.id), data: this.sanitizeObject(n as Record<string, any>) }))
        );
      }

      const teachers = teacherAuthService.getAllTeachers();
      if (teachers.length > 0) {
        await this.uploadCollectionDocs(
          'teachers',
          teachers.map((t) => ({
            docId: String(t.id),
            data: this.sanitizeTeacherPayload(t as Record<string, any>),
          }))
        );
      }

      const classes = classSectionService.getClasses();
      if (classes.length > 0) {
        await this.uploadCollectionDocs(
          'classes',
          classes.map((cls) => ({
            docId: String(cls.id || `cls-${cls.gradeNumber || cls.code}`),
            data: this.sanitizeObject(cls as Record<string, any>),
          }))
        );
      }

      reportProgress('শিক্ষার্থীদের তালিকা ক্লাউডে আপলোড হচ্ছে...', 35, 100);
      const students = studentService.getAllStudents();
      if (students.length > 0) {
        await this.uploadCollectionDocs(
          'students',
          students.map((st, idx) => {
            const stId = String(st.id || `st_${st.grade}_${st.roll}_${idx}`);
            const clean = this.sanitizeObject({ ...st, id: stId }, ALLOWED_STUDENT_KEYS);
            return { docId: stId, data: clean };
          })
        );
      }

      reportProgress('পরীক্ষার সেটআপ, কারিকুলাম ও নম্বরসমূহ আপলোড হচ্ছে...', 65, 100);
      if (typeof window !== 'undefined') {
        const rawCerts = this.readLocalJson<any[]>('sms_certificates_history', []);
        if (rawCerts.length > 0) {
          await this.uploadCollectionDocs(
            'certificates',
            rawCerts.filter((c) => c?.id).map((c) => ({ docId: String(c.id), data: this.sanitizeObject(c) }))
          );
        }

        const rawExams = this.readLocalJson<any[]>('sms_exam_setup', []);
        if (rawExams.length > 0) {
          await this.syncExamsToCloud(rawExams);
        }

        await this.uploadAcademicConfigDocs();

        pruneRedundantLocalMarkAliases();
        const allLocalKeys = Object.keys(localStorage);
        const markKeys = allLocalKeys.filter((k) => k.startsWith('sms_marks_') && k !== 'sms_marks_saved_at');
        if (markKeys.length > 0) {
          await this.syncMarksKeysToCloud(markKeys);
        }
        const attKeys = allLocalKeys.filter((k) => k.startsWith('sms_attendance_'));
        if (attKeys.length > 0) {
          await this.syncAttendanceKeysToCloud(attKeys);
        }

        const apps = this.readLocalJson<any[]>('sms_online_applications', []);
        if (apps.length > 0) {
          await this.uploadCollectionDocs(
            'online_applications',
            apps
              .filter((a) => a && (a.studentName || a.name))
              .map((a, idx) => {
                const docId = String(a.appId || a.id || `app_${idx}`);
                return { docId, data: this.sanitizeObject({ ...a, id: docId }) };
              })
          );
        }

        reportProgress('আর্থিক, রুটিন ও অতিরিক্ত মডিউল আপলোড হচ্ছে...', 85, 100);
        await this.uploadExtendedModulesToCloud();
        await this.syncFinanceConfigToCloud();
        await this.syncRbacAssignmentsToCloud();
        await this.syncSmsMetaToCloud();

        localStorage.setItem(STORAGE_KEY_LAST_CLOUD_SYNC, new Date().toISOString());
      }

      clearPendingCloudDomain('students');
      if (onProgress) {
        onProgress({
          step: 'সম্পূর্ণ সফলভাবে Supabase ক্লাউডে সংরক্ষণ সম্পন্ন হয়েছে!',
          current: 100,
          total: 100,
          percent: 100,
          status: 'completed',
        });
      }

      auditTrailService.addLog({
        action: 'SUPABASE_CLOUD_SYNC_UPLOAD',
        category: 'Cloud Backup',
        details: `Supabase-এ ${students.length} জন শিক্ষার্থী ও সকল মডিউল আপলোড করা হয়েছে।`,
        performedBy: 'অ্যাডমিন',
        severity: 'info',
        status: 'Success',
      });

      return {
        success: true,
        uploadedCount: students.length,
        message: `${students.length} জন শিক্ষার্থীর ডাটা ও প্রতিষ্ঠানের সকল তথ্য Supabase ক্লাউডে সফলভাবে সংরক্ষিত হয়েছে।`,
      };
    } catch (err: any) {
      enqueuePendingCloudDomain('students');
      if (onProgress) {
        onProgress({
          step: 'ক্লাউড আপলোডে ত্রুটি দেখা দিয়েছে।',
          current: 0,
          total: 100,
          percent: 0,
          status: 'error',
          errorMessage: err?.message || 'অজানা ত্রুটি',
        });
      }
      throw err;
    }
  }

  private async uploadAcademicConfigDocs(): Promise<void> {
    const curriculum = this.readLocalJson<any[]>('sms_curriculum_subjects', []);
    if (curriculum.length > 0) {
      await this.mutateViaServerApi({
        action: 'patch',
        collection: 'academic_data',
        docId: 'curriculum_subjects',
        data: { subjects: curriculum.slice(0, 500) },
      });
    }
    const sessions = this.readLocalJson<any[]>('sms_academic_sessions', []);
    if (sessions.length > 0) {
      const active = sessions.find((s) => s?.isCurrent) || sessions[0];
      await this.mutateViaServerApi({
        action: 'patch',
        collection: 'academic_data',
        docId: 'session_setup',
        data: {
          sessions: sessions.slice(0, 100),
          ...(active ? { activeSession: active, activeSessionId: String(active.id || '') } : {}),
        },
      });
    }
    const routines = this.readLocalJson<any[]>('sms_master_class_routine', []);
    if (routines.length > 0) {
      await this.mutateViaServerApi({
        action: 'patch',
        collection: 'academic_data',
        docId: 'class_routines',
        data: { routines: routines.slice(0, 1000) },
      });
    }
    const promoHistory = this.readLocalJson<any[]>('sms_promotion_history', []);
    const stagedPromos = this.readLocalJson<any[]>('sms_staged_promotions', []);
    if (promoHistory.length > 0 || stagedPromos.length > 0) {
      await this.mutateViaServerApi({
        action: 'patch',
        collection: 'academic_data',
        docId: 'promotion_state',
        data: {
          history: promoHistory.slice(0, 100),
          staged: stagedPromos.slice(0, 20),
        },
      });
    }
  }

  private async uploadExtendedModulesToCloud(): Promise<void> {
    const data = this.buildExtendedModuleEntries();
    const pairs: Array<[string, Array<{ docId: string; data: Record<string, any> }>]> = [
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
    for (const [col, entries] of pairs) {
      if (entries.length > 0) {
        await this.uploadCollectionDocs(col, entries).catch(() => 0);
      }
    }
  }

  // ===========================================================================
  // 5. Targeted Entity Syncs (Students, Teachers, Marks, Attendance, Settings...)
  // ===========================================================================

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
    if (activeMembersCount > 0) nextStats.totalTeachersOverride = activeMembersCount;
    else if (publicTeachers.length > 0) nextStats.totalTeachersOverride = publicTeachers.length;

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

  private schedulePublicLandingSnapshotSync(): void {
    if (typeof window === 'undefined') return;
    if (this.publicLandingSnapshotTimer) clearTimeout(this.publicLandingSnapshotTimer);
    this.publicLandingSnapshotTimer = setTimeout(() => {
      this.publicLandingSnapshotTimer = null;
      void this.publishPublicSnapshotToCloud().catch(() => {});
    }, 1000);
  }

  public async publishPublicSnapshotToCloud(): Promise<void> {
    if (typeof navigator === 'undefined' || !navigator.onLine) return;
    const enriched = this.buildEnrichedPublishedLandingConfig();
    const sanitized = sanitizeLandingConfigForCloudDoc(enriched);
    await this.mutateViaServerApi({
      action: 'set',
      collection: 'landing_page',
      docId: 'published',
      data: sanitized,
      replace: true,
    });
  }

  public async syncStudent(student: Student): Promise<boolean> {
    const studentId = student.id || `st_${student.grade}_${student.roll}_${Date.now()}`;
    this.markStudentsPendingCloudSync([studentId]);
    if (typeof navigator === 'undefined' || navigator.onLine === false) {
      enqueuePendingCloudDomain('students');
      return false;
    }
    const rawObj: Record<string, any> = { ...(student as Record<string, any>) };
    if (rawObj.fatherOccupation && !rawObj.fatherOcc) rawObj.fatherOcc = String(rawObj.fatherOccupation);
    if (rawObj.motherOccupation && !rawObj.motherOcc) rawObj.motherOcc = String(rawObj.motherOccupation);
    const sanitized = this.sanitizeObject(rawObj, ALLOWED_STUDENT_KEYS);
    this.inFlightStudentMutations++;
    try {
      const ok = await this.mutateViaServerApi({
        action: 'patch',
        collection: 'students',
        docId: studentId,
        data: { ...sanitized, id: studentId },
      });
      if (!ok) {
        enqueuePendingCloudDomain('students');
        return false;
      }
      this.lastOwnStudentWriteAt = Date.now();
      this.clearStudentsPendingCloudSync([studentId]);
      this.schedulePublicLandingSnapshotSync();
      return true;
    } finally {
      this.inFlightStudentMutations = Math.max(0, this.inFlightStudentMutations - 1);
    }
  }

  public async syncStudentsBatchToCloudDetailed(
    students: Student[],
  ): Promise<{ ok: boolean; error?: string }> {
    const list = (students || []).filter((st) => st && st.id);
    if (list.length === 0) return { ok: true };
    const ids = list.map((st) => String(st.id));
    this.markStudentsPendingCloudSync(ids);
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      enqueuePendingCloudDomain('students');
      return { ok: false, error: 'ডিভাইস অফলাইনে আছে।' };
    }
    this.inFlightStudentMutations++;
    try {
      await this.uploadCollectionDocs(
        'students',
        list.map((st) => ({
          docId: String(st.id),
          data: this.sanitizeObject({ ...st, id: String(st.id) }, ALLOWED_STUDENT_KEYS),
        }))
      );
      this.lastOwnStudentWriteAt = Date.now();
      this.clearStudentsPendingCloudSync(ids);
      clearPendingCloudDomain('students');
      try {
        const { syncQueueService } = await import('./syncQueueService');
        syncQueueService.markEntitiesSynced('student', ids);
      } catch {}
      this.schedulePublicLandingSnapshotSync();
      return { ok: true };
    } catch (err: any) {
      enqueuePendingCloudDomain('students');
      return { ok: false, error: err?.message || 'ক্লাউডে সংরক্ষণ ব্যর্থ হয়েছে।' };
    } finally {
      this.inFlightStudentMutations = Math.max(0, this.inFlightStudentMutations - 1);
    }
  }

  public async syncStudentsBatchToCloud(students: Student[]): Promise<boolean> {
    return (await this.syncStudentsBatchToCloudDetailed(students)).ok;
  }

  public async syncAcademicSessionsToCloud(): Promise<boolean> {
    const sessions = this.readLocalJson<any[]>('sms_academic_sessions', []);
    if (!Array.isArray(sessions) || sessions.length === 0) return true;
    const active = sessions.find((s) => s?.isCurrent) || sessions[0];
    return this.mutateViaServerApi({
      action: 'patch',
      collection: 'academic_data',
      docId: 'session_setup',
      data: {
        sessions: sessions.slice(0, 100),
        ...(active ? { activeSession: active, activeSessionId: String(active.id || '') } : {}),
      },
    });
  }

  public async deleteStudent(studentId: string): Promise<boolean> {
    const ok = await this.mutateViaServerApi({
      action: 'delete',
      collection: 'students',
      docId: String(studentId),
    });
    if (ok) this.schedulePublicLandingSnapshotSync();
    return ok;
  }

  public subscribeToStudents(callback: (students: Student[]) => void): (() => void) | null {
    const client = getSupabaseBrowserClient();
    if (!client || typeof window === 'undefined') return null;

    const reload = async () => {
      const { data } = await client.from('students').select('*').limit(2000);
      if (Array.isArray(data)) {
        callback(data.map((r) => decodeSupabaseRow(r) as Student));
      }
    };
    void reload();

    this.studentsRealtimeChannel = client
      .channel('sms_students_live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'students' }, () => {
        void reload();
      })
      .subscribe();

    return () => {
      if (this.studentsRealtimeChannel) {
        void client.removeChannel(this.studentsRealtimeChannel);
        this.studentsRealtimeChannel = null;
      }
    };
  }

  public async syncSettingsToCloud(
    settings: Partial<SchoolSettings>
  ): Promise<{ success: boolean; warning?: string }> {
    if (typeof navigator === 'undefined' || !navigator.onLine) {
      return { success: false, warning: 'অফলাইন অবস্থায় শুধু এই ডিভাইসে সংরক্ষিত হয়েছে।' };
    }
    if (this.activeSettingsSyncPromise) return this.activeSettingsSyncPromise;

    const run = (async (): Promise<{ success: boolean; warning?: string }> => {
      const fullLocal = { ...settingsService.getSettings(), ...settings };
      const { payload } = sanitizeSettingsForCloudDoc(fullLocal);
      const ok = await this.mutateViaServerApi({
        action: 'set',
        collection: 'settings',
        docId: 'general',
        data: {
          ...payload,
          clientUpdatedAt: settings.clientUpdatedAt || Date.now(),
        },
        replace: true,
      });
      if (!ok) {
        markSettingsPendingCloudSync(true);
        return {
          success: false,
          warning: 'লোকাল ডিভাইসে সংরক্ষিত হয়েছে। ক্লাউড সিঙ্ক ব্যাকগ্রাউন্ডে পুনরায় চেষ্টা করবে।',
        };
      }
      markSettingsPendingCloudSync(false);
      this.schedulePublicLandingSnapshotSync();
      return { success: true };
    })();

    this.activeSettingsSyncPromise = run;
    return run.finally(() => {
      if (this.activeSettingsSyncPromise === run) this.activeSettingsSyncPromise = null;
    });
  }

  public async syncLandingConfigToCloud(config: LandingPageConfig): Promise<void> {
    const enriched = this.buildEnrichedPublishedLandingConfig(config);
    const sanitized = sanitizeLandingConfigForCloudDoc(enriched);
    await this.mutateViaServerApi({
      action: 'set',
      collection: 'landing_page',
      docId: 'published',
      data: sanitized,
      replace: true,
    });
  }

  public async syncNoticeToCloud(notice: Notice): Promise<void> {
    const ok = await this.mutateViaServerApi({
      action: 'patch',
      collection: 'notices',
      docId: String(notice.id),
      data: this.sanitizeObject(notice as Record<string, any>),
    });
    if (!ok) enqueuePendingCloudDomain('notices');
  }

  public async deleteNoticeFromCloud(noticeId: string): Promise<void> {
    await this.mutateViaServerApi({
      action: 'delete',
      collection: 'notices',
      docId: String(noticeId),
    });
  }

  public async fetchPublicSchoolOverviewFromServer(): Promise<LandingPageCloudData | null> {
    if (typeof window === 'undefined' || typeof fetch !== 'function') return null;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return null;
    try {
      const apiUrl = buildApiUrl('/api/public/school-data/', {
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

  public async fetchLandingPageCloudData(options?: {
    includeStudentCount?: boolean;
  }): Promise<LandingPageCloudData> {
    const serverOverview = await this.fetchPublicSchoolOverviewFromServer();
    if (serverOverview && (serverOverview.settings || serverOverview.landingConfig || serverOverview.notices)) {
      return serverOverview;
    }

    const client = getSupabaseBrowserClient();
    if (!client) return {};
    try {
      const [settingsRes, landingRes, noticesRes, classesRes] = await Promise.all([
        client.from('settings').select('*').eq('id', 'general').maybeSingle(),
        client.from('landing_page').select('*').eq('id', 'published').maybeSingle(),
        client.from('notices').select('*').order('is_pinned', { ascending: false }).order('published_at', { ascending: false }),
        client.from('classes').select('*').order('grade_number', { ascending: true }),
      ]);
      const result: LandingPageCloudData = {};
      if (settingsRes.data) result.settings = decodeSupabaseRow(settingsRes.data) as SchoolSettings;
      if (landingRes.data) result.landingConfig = decodeSupabaseRow(landingRes.data) as LandingPageConfig;
      if (Array.isArray(noticesRes.data)) {
        result.notices = noticesRes.data.map((r) => decodeSupabaseRow(r) as Notice);
      }
      if (options?.includeStudentCount && Array.isArray(classesRes.data)) {
        let sum = 0;
        for (const row of classesRes.data) {
          const decoded = decodeSupabaseRow(row);
          if (typeof decoded.totalStudents === 'number') sum += decoded.totalStudents;
        }
        if (sum > 0) result.totalStudents = sum;
      }
      return result;
    } catch {
      return {};
    }
  }

  public subscribeLandingPageCloud(
    callback: (data: LandingPageCloudData) => void
  ): () => void {
    const client = getSupabaseBrowserClient();
    if (!client || typeof window === 'undefined') return () => {};

    let landingPullTimer: ReturnType<typeof setTimeout> | null = null;
    const pullLatest = async () => {
      const overview = await this.fetchLandingPageCloudData();
      if (overview && Object.keys(overview).length > 0) {
        callback(overview);
      }
    };
    const schedulePullLatest = () => {
      if (landingPullTimer) clearTimeout(landingPullTimer);
      landingPullTimer = setTimeout(() => {
        landingPullTimer = null;
        void pullLatest();
      }, 900);
    };

    this.landingRealtimeChannel = client
      .channel('sms_landing_public_live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'settings' }, schedulePullLatest)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'landing_page' }, schedulePullLatest)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notices' }, schedulePullLatest)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'students' }, schedulePullLatest)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'academic_data' }, schedulePullLatest)
      .subscribe();

    return () => {
      if (landingPullTimer) {
        clearTimeout(landingPullTimer);
        landingPullTimer = null;
      }
      if (this.landingRealtimeChannel) {
        void client.removeChannel(this.landingRealtimeChannel);
        this.landingRealtimeChannel = null;
      }
    };
  }

  public async syncCertificateToCloud(cert: any): Promise<void> {
    if (!cert?.id) return;
    const safeDocId = String(cert.id).replace(/\//g, '_');
    const cleanCert = this.sanitizeObject(cert, ALLOWED_CERTIFICATE_KEYS);
    const ok = await this.mutateViaServerApi({
      action: 'patch',
      collection: 'certificates',
      docId: safeDocId,
      data: { ...cleanCert, id: String(cert.id) },
    });
    if (!ok) enqueuePendingCloudDomain('certificates');
  }

  public async deleteCertificateFromCloud(certId: string): Promise<void> {
    if (!certId) return;
    await this.mutateViaServerApi({
      action: 'delete',
      collection: 'certificates',
      docId: String(certId).replace(/\//g, '_'),
    });
  }

  public async fetchCertificateFromCloudById(idOrCode: string): Promise<any | null> {
    if (typeof window === 'undefined' || !idOrCode) return null;
    try {
      const apiUrl = buildApiUrl(
        `/api/public/verify/?code=${encodeURIComponent(idOrCode.trim())}`,
        { settingsBackendUrl: settingsService.getSettings().apiBackendUrl }
      );
      const res = await withTimeout(fetch(apiUrl, { cache: 'no-store' }), 7000);
      if (!res.ok) return null;
      const body = (await res.json()) as { success?: boolean; record?: any };
      return body?.success ? body.record || null : null;
    } catch {
      return null;
    }
  }

  public async syncExamsToCloud(exams: any[]): Promise<void> {
    const cleanExams = this.sanitizeObject({ list: exams }).list || [];
    const ok = await this.mutateViaServerApi({
      action: 'patch',
      collection: 'academic_data',
      docId: 'exam_setup',
      data: { exams: cleanExams },
    });
    if (!ok) enqueuePendingCloudDomain('exams');
  }

  public async syncOmrStoreToCloud(sessions: any[], scans: any[]): Promise<void> {
    const cleanScans = (scans || []).slice(0, 600).map((sc) => {
      const copy = { ...sc };
      delete copy.warpedThumbnail;
      return copy;
    });
    const ok = await this.mutateViaServerApi({
      action: 'patch',
      collection: 'academic_data',
      docId: 'omr_store',
      data: this.sanitizeObject({
        sessions: (sessions || []).slice(0, 120),
        scans: cleanScans,
      }),
    });
    if (!ok) enqueuePendingCloudDomain('omr');
  }

  public async deleteMarkKeysFromCloud(keys: string[]): Promise<boolean> {
    const unique = Array.from(new Set(keys)).filter(
      (k) => k.startsWith('sms_marks_') && k !== 'sms_marks_saved_at'
    );
    if (unique.length === 0) return true;
    return this.mutateViaServerApi(
      {
        action: 'batch_delete',
        collection: 'exam_marks',
        docIds: unique.slice(0, 400).map((k) => safeFirestoreStorageDocId(k)),
      },
      12000
    );
  }

  private marksSyncFailure(reason: MarksCloudSyncFailureReason, code?: string): MarksCloudSyncResult {
    enqueuePendingCloudDomain('marks');
    this.lastMarksCloudSyncError = { ok: false, reason, code, at: Date.now() };
    return { ok: false, reason, code };
  }

  public async syncMarksKeysToCloudDetailed(keys: string[]): Promise<MarksCloudSyncResult> {
    const uniqueKeys = Array.from(new Set(keys)).filter(
      (k) => k.startsWith('sms_marks_') && k !== 'sms_marks_saved_at'
    );
    if (uniqueKeys.length === 0 || typeof window === 'undefined') return { ok: true };
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return this.marksSyncFailure('offline', 'offline');
    }

    const token = await this.ensureAuthToken();
    if (!token) {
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
    for (let i = 0; i < entries.length; i += chunkSize) {
      const chunk = entries.slice(i, i + chunkSize);
      const ok = await this.mutateViaServerApi(
        {
          action: 'batch_set',
          collection: 'exam_marks',
          replace: true,
          items: chunk.map((e) => ({
            docId: e.docId,
            data: { storageKey: e.storageKey, value: e.value },
          })),
        },
        15000
      );
      if (!ok) {
        return this.marksSyncFailure('unknown', 'server-mutate-failed');
      }
    }

    this.lastMarksCloudSyncError = null;
    return { ok: true };
  }

  public async syncMarksKeysToCloud(keys: string[]): Promise<boolean> {
    return (await this.syncMarksKeysToCloudDetailed(keys)).ok;
  }

  public async syncAttendanceKeysToCloud(keys: string[]): Promise<boolean> {
    if (typeof window === 'undefined' || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      enqueuePendingCloudDomain('attendance');
      return false;
    }
    const uniqueKeys = Array.from(new Set(keys)).filter((k) => k.startsWith('sms_attendance_'));
    if (uniqueKeys.length === 0) return true;

    const entries = uniqueKeys
      .map((k) => ({ docId: safeFirestoreStorageDocId(k), storageKey: k, value: localStorage.getItem(k) || '' }))
      .filter((e) => Boolean(e.value));
    if (entries.length === 0) return true;

    const ok = await this.mutateViaServerApi(
      {
        action: 'batch_set',
        collection: 'attendance_records',
        replace: true,
        items: entries.map((e) => ({
          docId: e.docId,
          data: { storageKey: e.storageKey, value: e.value },
        })),
      },
      15000
    );
    if (!ok) enqueuePendingCloudDomain('attendance');
    return ok;
  }

  public async fetchPublicResultDataFromCloud(): Promise<{
    synced: boolean;
    studentCount: number;
    markKeysCount: number;
  }> {
    if (typeof window === 'undefined') return { synced: false, studentCount: 0, markKeysCount: 0 };
    try {
      const apiUrl = buildApiUrl('/api/public/result/', {
        settingsBackendUrl: settingsService.getSettings().apiBackendUrl,
      });
      const res = await withTimeout(fetch(apiUrl, { cache: 'no-store' }), 7000);
      if (res.ok) {
        const payload = (await res.json()) as { success?: boolean; exams?: any[] };
        if (payload?.success && Array.isArray(payload.exams) && payload.exams.length > 0) {
          localStorage.setItem('sms_exam_setup', JSON.stringify(payload.exams));
          window.dispatchEvent(new CustomEvent('sms_exam_setup_changed', { detail: payload.exams }));
        }
        return { synced: true, studentCount: 0, markKeysCount: 0 };
      }
      const client = getSupabaseBrowserClient();
      if (client) {
        const { data } = await client
          .from('academic_data')
          .select('*')
          .eq('id', 'exam_setup')
          .maybeSingle();
        const decoded = decodeSupabaseRow(data);
        if (Array.isArray(decoded.exams) && decoded.exams.length > 0) {
          localStorage.setItem('sms_exam_setup', JSON.stringify(decoded.exams));
          window.dispatchEvent(new CustomEvent('sms_exam_setup_changed', { detail: decoded.exams }));
        }
      }
      return { synced: true, studentCount: 0, markKeysCount: 0 };
    } catch {
      return { synced: false, studentCount: 0, markKeysCount: 0 };
    }
  }

  public async syncPromotionStateToCloud(
    history: unknown[],
    staged: unknown[],
  ): Promise<void> {
    const ok = await this.mutateViaServerApi({
      action: 'patch',
      collection: 'academic_data',
      docId: 'promotion_state',
      data: this.sanitizeObject({
        history: Array.isArray(history) ? history.slice(0, 100) : [],
        staged: Array.isArray(staged) ? staged.slice(0, 20) : [],
      }),
    });
    if (!ok) enqueuePendingCloudDomain('exams');
  }

  public async syncWorkspaceConfigDoc(docId: string, payload: Record<string, any>): Promise<void> {
    const ok = await this.mutateViaServerApi({
      action: 'patch',
      collection: 'workspace_config',
      docId,
      data: this.sanitizeObject(payload),
    });
    if (!ok) enqueuePendingCloudDomain('workspace_config');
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
      salaryProfiles: this.readLocalJson('sms_staff_salary_profiles', {}),
    });
  }

  public async syncRbacAssignmentsToCloud(): Promise<void> {
    if (typeof localStorage === 'undefined') return;
    if (this.rbacSyncTimer) {
      clearTimeout(this.rbacSyncTimer);
      this.rbacSyncTimer = null;
    }
    this.inFlightRbacMutations++;
    this.markRbacAssignmentsPendingSync(15000);
    try {
      const ok = await this.mutateViaServerApi({
        action: 'patch',
        collection: 'workspace_config',
        docId: 'rbac_assignments',
        data: this.sanitizeObject({
          subjectAssignments: this.readLocalJson('sms_rbac_subject_assignments', []),
          classTeachers: this.readLocalJson('sms_rbac_class_teachers', []),
        }),
      });
      if (ok) {
        this.pendingRbacSyncUntil = Date.now() + 2000;
        clearPendingCloudDomain('workspace_config');
      } else {
        enqueuePendingCloudDomain('workspace_config');
      }
    } catch {
      enqueuePendingCloudDomain('workspace_config');
    } finally {
      this.inFlightRbacMutations = Math.max(0, this.inFlightRbacMutations - 1);
    }
  }

  public async syncSmsMetaToCloud(): Promise<void> {
    if (typeof localStorage === 'undefined') return;
    await this.syncWorkspaceConfigDoc('sms_meta', {
      templates: this.readLocalJson('sms_templates', []),
      recentLogs: this.readLocalJson<any[]>('sms_logs_history', []).slice(0, 150),
    });
  }

  public async syncFinanceToCloud(): Promise<{ uploadedCount: number; success: boolean }> {
    try {
      canonicalizeLocalStorageKeys();
      const data = this.buildExtendedModuleEntries();
      let uploadedCount = 0;
      const finPairs: Array<[string, Array<{ docId: string; data: Record<string, any> }>]> = [
        ['fee_invoices', data.invoices],
        ['fee_ledgers', data.feeLedgers],
        ['payroll_records', data.payrollRecords],
        ['expense_records', data.expenseRecords],
        ['ledger_records', data.ledgerRecords],
        ['stipend_students', data.stipendStudents],
      ];
      for (const [col, entries] of finPairs) {
        if (entries.length > 0) uploadedCount += await this.uploadCollectionDocs(col, entries);
      }
      await this.syncFinanceConfigToCloud();
      clearPendingCloudDomain('finance');
      return { uploadedCount, success: true };
    } catch {
      enqueuePendingCloudDomain('finance');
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
    await this.mutateViaServerApi({ action: 'delete', collection: colName, docId: String(docId) });
  }

  public async syncPaymentTransactionToCloud(tx: Record<string, any>): Promise<void> {
    const docId = String(tx.receiptId || tx.trxId || tx.id || `tx_${Date.now()}`);
    const ok = await this.mutateViaServerApi({
      action: 'patch',
      collection: 'fee_payment_transactions',
      docId,
      data: this.sanitizeObject({ ...tx, id: docId }),
    });
    if (!ok) enqueuePendingCloudDomain('finance');
  }

  public async syncLeaveToCloud(leave?: Record<string, any>): Promise<void> {
    if (leave?.id) {
      const ok = await this.mutateViaServerApi({
        action: 'patch',
        collection: 'teacher_leaves',
        docId: String(leave.id),
        data: this.sanitizeObject(leave, ALLOWED_LEAVE_KEYS),
      });
      if (!ok) enqueuePendingCloudDomain('leaves');
      return;
    }
    try {
      const { teacherLeaves } = this.buildExtendedModuleEntries();
      if (teacherLeaves.length > 0) await this.uploadCollectionDocs('teacher_leaves', teacherLeaves);
      clearPendingCloudDomain('leaves');
    } catch {
      enqueuePendingCloudDomain('leaves');
    }
  }

  public async deleteLeaveFromCloud(leaveId: string): Promise<void> {
    await this.mutateViaServerApi({ action: 'delete', collection: 'teacher_leaves', docId: String(leaveId) });
  }

  private sanitizeTeacherPayload(teacher: Record<string, any>): Record<string, any> {
    const clean = this.sanitizeObject(teacher);
    if (!String(clean.passwordHash || '').trim()) {
      delete clean.passwordHash;
    }
    return clean;
  }

  public async syncTeacherToCloudDetailed(
    teacher: Record<string, any>
  ): Promise<{ ok: boolean; queued: boolean; error?: string }> {
    if (!teacher?.id) {
      return { ok: false, queued: false, error: 'শিক্ষক আইডি পাওয়া যায়নি।' };
    }
    const res = await this.mutateViaServerApiDetailed({
      action: 'patch',
      collection: 'teachers',
      docId: String(teacher.id),
      data: this.sanitizeTeacherPayload(teacher),
    });
    if (!res.ok) {
      enqueuePendingCloudDomain('teachers');
      return { ok: false, queued: true, error: res.error || 'ক্লাউডে সিঙ্ক করা যায়নি।' };
    }
    this.schedulePublicLandingSnapshotSync();
    return { ok: true, queued: false };
  }

  public async syncTeacherToCloud(teacher: Record<string, any>): Promise<void> {
    await this.syncTeacherToCloudDetailed(teacher);
  }

  public async syncTeachersBatchToCloud(
    teachers: Array<Record<string, any>>
  ): Promise<{ ok: boolean; count: number; error?: string }> {
    const valid = (teachers || []).filter((t) => Boolean(t?.id));
    if (valid.length === 0) return { ok: true, count: 0 };
    try {
      const count = await this.uploadCollectionDocs(
        'teachers',
        valid.map((t) => ({
          docId: String(t.id),
          data: this.sanitizeTeacherPayload(t),
        }))
      );
      this.schedulePublicLandingSnapshotSync();
      return { ok: true, count };
    } catch (err: any) {
      enqueuePendingCloudDomain('teachers');
      return {
        ok: false,
        count: 0,
        error: err?.message || 'শিক্ষকদের তথ্য ক্লাউডে সিঙ্ক করা যায়নি।',
      };
    }
  }

  public async deleteTeacherFromCloud(teacherId: string): Promise<void> {
    await this.mutateViaServerApi({ action: 'delete', collection: 'teachers', docId: String(teacherId) });
    this.schedulePublicLandingSnapshotSync();
  }

  public async syncClassToCloud(cls: Record<string, any>): Promise<void> {
    if (!cls) return;
    const docId = String(cls.id || `cls-${cls.gradeNumber || cls.code}`);
    await this.mutateViaServerApi({
      action: 'patch',
      collection: 'classes',
      docId,
      data: this.sanitizeObject({ ...cls, id: docId }),
    });
  }

  public async deleteClassFromCloud(classId: string): Promise<void> {
    await this.mutateViaServerApi({ action: 'delete', collection: 'classes', docId: String(classId) });
  }

  public async syncRoutineToCloud(): Promise<void> {
    try {
      const { classRoutines, routineSubstitutions } = this.buildExtendedModuleEntries();
      if (classRoutines.length > 0) await this.uploadCollectionDocs('class_routines', classRoutines);
      if (routineSubstitutions.length > 0) await this.uploadCollectionDocs('routine_substitutions', routineSubstitutions);
      const routines = this.readLocalJson<any[]>('sms_master_class_routine', []);
      await this.mutateViaServerApi({
        action: 'patch',
        collection: 'academic_data',
        docId: 'class_routines',
        data: { routines: routines.slice(0, 1000) },
      });
      await this.syncWorkspaceConfigDoc('routine_config', {
        periods: this.readLocalJson('sms_routine_periods_config', []),
        days: this.readLocalJson('sms_routine_days_config', []),
      });
      clearPendingCloudDomain('routine');
    } catch {
      enqueuePendingCloudDomain('routine');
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
    await this.mutateViaServerApi({ action: 'delete', collection: colName, docId: String(docId) });
  }

  public async syncCurriculumToCloud(): Promise<void> {
    try {
      await this.uploadAcademicConfigDocs();
      clearPendingCloudDomain('curriculum');
    } catch {
      enqueuePendingCloudDomain('curriculum');
    }
  }

  public async syncExamSeatPlansToCloud(): Promise<void> {
    try {
      const { examSeatPlans } = this.buildExtendedModuleEntries();
      if (examSeatPlans.length > 0) await this.uploadCollectionDocs('exam_seat_plans', examSeatPlans);
      const hallRooms = this.readLocalJson<any[]>('sms_exam_hall_rooms', []);
      const legacyRooms = this.readLocalJson<any[]>('sms_exam_rooms', []);
      const duties = this.readLocalJson<any[]>('sms_exam_invigilator_duties', []);
      const legacyDuties = this.readLocalJson<any[]>('sms_invigilator_duties', []);
      await this.syncWorkspaceConfigDoc('exam_logistics', {
        rooms: hallRooms.length > 0 ? hallRooms : legacyRooms,
        invigilatorDuties: duties.length > 0 ? duties : legacyDuties,
        activeTemplate: this.readLocalJson<any>('sms_seat_plan_active_template_v1', null),
        savedTemplates: this.readLocalJson<any[]>('sms_seat_plan_saved_presets_v1', []),
        dutyPlansV2: this.readLocalJson<Record<string, any>>('sms_exam_duty_plans_v2', {}),
        dutyBillsV1: this.readLocalJson<Record<string, any>>('sms_exam_duty_bills_v1', {}),
      });
    } catch {
      enqueuePendingCloudDomain('seat_plans');
    }
  }

  public async syncAppBrandingToCloud(): Promise<void> {
    if (typeof localStorage === 'undefined') return;
    try {
      const cfg = this.readLocalJson<Record<string, any> | null>(
        'sms_app_branding_config_v1',
        null
      );
      if (cfg && typeof cfg === 'object') {
        await this.syncWorkspaceConfigDoc('app_branding', cfg);
      }
    } catch {
      enqueuePendingCloudDomain('workspace_config');
    }
  }

  public async deleteExamSeatPlanFromCloud(planId: string): Promise<void> {
    await this.mutateViaServerApi({ action: 'delete', collection: 'exam_seat_plans', docId: String(planId) });
  }

  public async syncHomeworkToCloud(hw?: Record<string, any>): Promise<void> {
    if (hw?.id) {
      await this.mutateViaServerApi({
        action: 'patch',
        collection: 'homework_assignments',
        docId: String(hw.id),
        data: this.sanitizeObject(hw, ALLOWED_HOMEWORK_KEYS),
      });
      return;
    }
    const { homeworkAssignments } = this.buildExtendedModuleEntries();
    if (homeworkAssignments.length > 0) await this.uploadCollectionDocs('homework_assignments', homeworkAssignments);
  }

  public async deleteHomeworkFromCloud(hwId: string): Promise<void> {
    await this.mutateViaServerApi({ action: 'delete', collection: 'homework_assignments', docId: String(hwId) });
  }

  public async syncLibraryBookToCloud(book: Record<string, any>): Promise<void> {
    if (!book?.id) return;
    await this.mutateViaServerApi({
      action: 'patch',
      collection: 'library_books',
      docId: String(book.id),
      data: this.sanitizeObject(book, ALLOWED_LIBRARY_BOOK_KEYS),
    });
  }

  public async deleteLibraryBookFromCloud(bookId: string): Promise<void> {
    await this.mutateViaServerApi({ action: 'delete', collection: 'library_books', docId: String(bookId) });
  }

  public async syncLibraryLoanToCloud(loan: Record<string, any>): Promise<void> {
    if (!loan?.id) return;
    await this.mutateViaServerApi({
      action: 'patch',
      collection: 'library_loans',
      docId: String(loan.id),
      data: this.sanitizeObject(loan, ALLOWED_LIBRARY_LOAN_KEYS),
    });
  }

  public async syncAlumniToCloud(record?: Record<string, any>): Promise<void> {
    if (record?.id) {
      await this.mutateViaServerApi({
        action: 'patch',
        collection: 'alumni_archive',
        docId: String(record.id),
        data: this.sanitizeObject(record, ALLOWED_ALUMNI_ARCHIVE_KEYS),
      });
      return;
    }
    const { alumniArchive } = this.buildExtendedModuleEntries();
    if (alumniArchive.length > 0) await this.uploadCollectionDocs('alumni_archive', alumniArchive);
  }

  public async deleteAlumniFromCloud(recordId: string): Promise<void> {
    await this.mutateViaServerApi({ action: 'delete', collection: 'alumni_archive', docId: String(recordId) });
  }

  public async syncOnlineApplicationStatusToCloud(appData: Record<string, any>): Promise<void> {
    if (!appData) return;
    const docId = String(appData.appId || appData.id || `app_${Date.now()}`);
    await this.mutateViaServerApi({
      action: 'patch',
      collection: 'online_applications',
      docId,
      data: this.sanitizeObject({ ...appData, id: docId }),
    });
  }

  public async deleteOnlineApplicationFromCloud(appId: string): Promise<void> {
    await this.mutateViaServerApi({ action: 'delete', collection: 'online_applications', docId: String(appId) });
  }

  public async syncOnlineApplicationToCloud(appData: any): Promise<void> {
    if (!appData || typeof navigator === 'undefined' || !navigator.onLine) return;
    const docId = String(appData.appId || appData.id || `app_${Date.now()}`);
    const sanitized = this.sanitizeObject(
      {
        ...appData,
        id: docId,
        appId: String(appData.appId || docId),
        studentName: String(appData.studentName || appData.name || 'Applicant').trim(),
        appliedClass: String(appData.appliedClass || appData.grade || '6th').trim(),
        status: 'pending',
      },
      ALLOWED_PUBLIC_APPLICATION_KEYS
    );

    const client = getSupabaseBrowserClient();
    if (!client) return;
    await client.from('online_applications').upsert(
      {
        id: docId,
        app_id_lower: String(sanitized.appId || docId).toLowerCase(),
        mobile_norm: String(sanitized.mobile || sanitized.phone || '').replace(/\D/g, ''),
        applied_class: String(sanitized.appliedClass || '6th'),
        status: 'pending',
        data: sanitized,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'id' }
    );
  }

  // ===========================================================================
  // 6. Live Multi-Device Realtime Sync & Offline Queue Replay
  // ===========================================================================

  private applyAcademicDataRealtimeRow(row: Record<string, any> | null): boolean {
    if (!row?.id) return false;
    if (row.id === 'exam_setup') {
      const decoded = decodeSupabaseRow(row);
      if (Array.isArray(decoded.exams) && decoded.exams.length > 0) {
        if (this.writeLocalIfChanged('sms_exam_setup', JSON.stringify(decoded.exams))) {
          window.dispatchEvent(new CustomEvent('sms_exam_setup_changed', { detail: decoded.exams }));
          window.dispatchEvent(new CustomEvent('sms_workspace_synced', { detail: { collection: 'exam_setup' } }));
          this.recordLiveSyncTouch('exam_setup', decoded.exams.length);
        }
        return true;
      }
    }
    if (row.id === 'curriculum_subjects') {
      const decoded = decodeSupabaseRow(row);
      if (Array.isArray(decoded.subjects) && decoded.subjects.length > 0) {
        if (this.writeLocalIfChanged('sms_curriculum_subjects', JSON.stringify(decoded.subjects))) {
          window.dispatchEvent(new CustomEvent('sms_workspace_synced', { detail: { collection: 'curriculum_subjects' } }));
          this.recordLiveSyncTouch('curriculum_subjects', decoded.subjects.length);
        }
        return true;
      }
    }
    if (row.id === 'promotion_state') {
      const decoded = decodeSupabaseRow(row);
      let changed = false;
      if (Array.isArray(decoded.history)) {
        changed = this.writeLocalIfChanged('sms_promotion_history', JSON.stringify(decoded.history)) || changed;
      }
      if (Array.isArray(decoded.staged)) {
        changed = this.writeLocalIfChanged('sms_staged_promotions', JSON.stringify(decoded.staged)) || changed;
      }
      if (changed) {
        window.dispatchEvent(new CustomEvent('sms_promotion_state_changed', { detail: decoded }));
        this.recordLiveSyncTouch('promotion_state', 1);
      }
      return true;
    }
    if (row.id === 'session_setup') {
      const decoded = decodeSupabaseRow(row);
      if (Array.isArray(decoded.sessions) && decoded.sessions.length > 0) {
        if (this.writeLocalIfChanged('sms_academic_sessions', JSON.stringify(decoded.sessions))) {
          this.recordLiveSyncTouch('session_setup', decoded.sessions.length);
        }
      }
      return true;
    }
    return false;
  }

  public startLiveWorkspaceSync(onUpdate?: (event: LiveSyncEvent) => void): () => void {
    const client = getSupabaseBrowserClient();
    if (!client || typeof window === 'undefined') return () => {};

    if (onUpdate) this.liveEventListeners.push(onUpdate);
    this.liveWorkspaceRefCount++;

    if (!this.liveRealtimeChannel && this.getCloudSessionUser()) {
      this.liveWorkspaceActive = true;
      if (isSettingsPendingCloudSync()) {
        void this.syncSettingsToCloud(settingsService.getSettings()).catch(() => {});
      }

      const scheduleDebouncedWorkspaceBootstrap = (collection: string) => {
        if (!navigator.onLine) return;
        if (this.realtimeBootstrapTimer) clearTimeout(this.realtimeBootstrapTimer);
        this.realtimeBootstrapTimer = setTimeout(() => {
          this.realtimeBootstrapTimer = null;
          void this.tryPullWorkspaceFromServerBootstrap()
            .then((ok) => {
              if (ok) this.recordLiveSyncTouch(collection, 1);
            })
            .catch(() => {});
        }, 700);
      };

      this.liveRealtimeChannel = client
        .channel('sms_workspace_live_sync')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'settings' }, (payload) => {
          if (payload.new && typeof payload.new === 'object') {
            const decoded = decodeSupabaseRow(payload.new as Record<string, any>) as Partial<SchoolSettings>;
            const local = settingsService.getSettings();
            const localTs = Math.max(getLocalSettingsUpdatedAt(), local.clientUpdatedAt || 0);
            if (shouldApplyCloudSettings(local, decoded, localTs, isSettingsPendingCloudSync())) {
              settingsService.updateSettings(mergeCloudSettingsPreservingLocalPad(local, decoded), {
                skipCloudSync: true,
              });
              this.recordLiveSyncTouch('settings', 1);
            }
          }
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'notices' }, () => {
          void client.from('notices').select('*').order('is_pinned', { ascending: false }).then(({ data }) => {
            if (Array.isArray(data)) {
              const list = data.map((r) => decodeSupabaseRow(r));
              if (this.writeLocalIfChanged('sms_notices', JSON.stringify(list))) {
                this.recordLiveSyncTouch('notices', list.length);
              }
            }
          });
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'classes' }, () => {
          void client.from('classes').select('*').order('grade_number', { ascending: true }).then(({ data }) => {
            if (Array.isArray(data)) {
              const list = data.map((r) => decodeSupabaseRow(r));
              if (this.writeLocalIfChanged('sms_academic_classes', JSON.stringify(list))) {
                this.recordLiveSyncTouch('classes', list.length);
              }
            }
          });
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'students' }, () => {
          if (this.inFlightStudentMutations > 0 || Date.now() - this.lastOwnStudentWriteAt < 4500) {
            return;
          }
          scheduleDebouncedWorkspaceBootstrap('students');
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'exam_marks' }, (payload) => {
          const eventType = String((payload as { eventType?: string }).eventType || '').toUpperCase();
          if (eventType === 'DELETE') {
            return;
          }
          const newRow = payload.new && typeof payload.new === 'object'
            ? (payload.new as Record<string, any>)
            : null;
          if (newRow) {
            const decoded = decodeSupabaseRow(newRow);
            if (decoded?.storageKey && typeof decoded?.value === 'string') {
              const status = this.applyCloudMarkDoc(decoded);
              if (status === 'applied') {
                this.recordLiveSyncTouch('exam_marks', 1);
                try {
                  window.dispatchEvent(new Event('storage'));
                  window.dispatchEvent(new CustomEvent('sms_workspace_synced', { detail: { collection: 'exam_marks' } }));
                } catch {}
              }
              return;
            }
          }
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'academic_data' }, (payload) => {
          const row = payload.new && typeof payload.new === 'object'
            ? (payload.new as Record<string, any>)
            : null;
          if (this.applyAcademicDataRealtimeRow(row)) return;
          scheduleDebouncedWorkspaceBootstrap('academic_data');
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'attendance_records' }, () => {
          scheduleDebouncedWorkspaceBootstrap('attendance_records');
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'teachers' }, () => {
          scheduleDebouncedWorkspaceBootstrap('teachers');
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'teacher_leaves' }, () => {
          scheduleDebouncedWorkspaceBootstrap('teacher_leaves');
        })
        .subscribe();

      const triggerFreshBootstrapIfStale = () => {
        if (!navigator.onLine) return;
        const now = Date.now();
        if (now - this.lastVisibilityBootstrapAt < 3 * 60 * 1000) return;
        this.lastVisibilityBootstrapAt = now;
        void this.tryPullWorkspaceFromServerBootstrap().catch(() => {});
      };

      const handleOnline = () => {
        void this.flushPendingCloudMutations().catch(() => {});
        triggerFreshBootstrapIfStale();
      };
      const handleVisibility = () => {
        if (document.visibilityState === 'visible') triggerFreshBootstrapIfStale();
      };
      window.addEventListener('online', handleOnline);
      this.onlineReconnectCleanup = () => window.removeEventListener('online', handleOnline);
      document.addEventListener('visibilitychange', handleVisibility);
      this.visibilitySyncCleanup = () => document.removeEventListener('visibilitychange', handleVisibility);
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
      if (this.liveWorkspaceRefCount === 0) this.stopLiveWorkspaceSync();
    };
  }

  public stopLiveWorkspaceSync(): void {
    this.liveWorkspaceActive = false;
    if (this.realtimeBootstrapTimer) {
      clearTimeout(this.realtimeBootstrapTimer);
      this.realtimeBootstrapTimer = null;
    }
    const client = getSupabaseBrowserClient();
    if (this.liveRealtimeChannel && client) {
      void client.removeChannel(this.liveRealtimeChannel);
    }
    this.liveRealtimeChannel = null;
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
    this.notifyLiveSyncState();
  }

  public async flushPendingCloudMutations(): Promise<{ flushed: string[]; failed: string[] }> {
    return flushPendingCloudDomains({
      settings: async () => {
        const res = await this.syncSettingsToCloud(settingsService.getSettings());
        if (!res.success) throw new Error(res.warning || 'settings sync failed');
      },
      students: async () => {
        await this.syncStudentsBatchToCloud(studentService.getAllStudents());
      },
      teachers: async () => {
        const list = teacherAuthService.getAllTeachers();
        if (list.length > 0) {
          await this.uploadCollectionDocs(
            'teachers',
            list.map((t) => ({
              docId: String(t.id),
              data: this.sanitizeTeacherPayload(t as Record<string, any>),
            }))
          );
        }
      },
      notices: async () => {
        const list = noticeService.getNotices();
        if (list.length > 0) {
          await this.uploadCollectionDocs(
            'notices',
            list.map((n) => ({ docId: String(n.id), data: this.sanitizeObject(n as Record<string, any>) }))
          );
        }
      },
      exams: async () => {
        const exams = this.readLocalJson<any[]>('sms_exam_setup', []);
        if (exams.length > 0) await this.syncExamsToCloud(exams);
      },
      omr: async () => {
        await this.syncOmrStoreToCloud(
          this.readLocalJson('sms_omr_sessions', []),
          this.readLocalJson('sms_omr_scans', [])
        );
      },
      marks: async () => {
        if (typeof localStorage === 'undefined') return;
        const markKeys = Object.keys(localStorage).filter(
          (k) => k.startsWith('sms_marks_') && k !== 'sms_marks_saved_at'
        );
        if (markKeys.length > 0) await this.syncMarksKeysToCloud(markKeys);
      },
      attendance: async () => {
        if (typeof localStorage === 'undefined') return;
        const attKeys = Object.keys(localStorage).filter((k) => k.startsWith('sms_attendance_'));
        if (attKeys.length > 0) await this.syncAttendanceKeysToCloud(attKeys);
      },
      certificates: async () => {
        const certs = this.readLocalJson<any[]>('sms_certificates_history', []);
        if (certs.length > 0) {
          await this.uploadCollectionDocs(
            'certificates',
            certs.filter((c) => c?.id).map((c) => ({ docId: String(c.id), data: this.sanitizeObject(c) }))
          );
        }
      },
      finance: async () => {
        const res = await this.syncFinanceToCloud();
        if (!res.success) throw new Error('finance sync incomplete');
      },
      leaves: async () => {
        await this.syncLeaveToCloud();
      },
      routine: async () => {
        await this.syncRoutineToCloud();
      },
      curriculum: async () => {
        await this.syncCurriculumToCloud();
      },
      workspace_config: async () => {
        await this.syncRbacAssignmentsToCloud();
        await this.syncSmsMetaToCloud();
      },
    });
  }
}

export const supabaseSyncService = new SupabaseSyncService();
export const firebaseSyncService = supabaseSyncService;

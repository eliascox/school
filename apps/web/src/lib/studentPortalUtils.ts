import { maskPublicPhone } from '@/lib/publicApiGuard';

const BN_TO_EN: Record<string, string> = {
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

const WEAK_PINS = new Set(['1234', '0000', '1111', '2222', '123456', '0123']);
const PLACEHOLDER_PHONES = new Set(['01800000000', '01700000000', '00000000000']);

export function toAsciiClean(val: unknown): string {
  return String(val ?? '')
    .replace(/[০-৯]/g, (d) => BN_TO_EN[d] || d)
    .trim();
}

export function normalizeBdMobile11(raw: unknown): string {
  const digits = toAsciiClean(raw).replace(/\D/g, '');
  if (digits.startsWith('8801') && digits.length === 13) return digits.slice(2);
  if (digits.startsWith('881') && digits.length === 12) return `0${digits.slice(2)}`;
  if (digits.length === 10 && digits.startsWith('1')) return `0${digits}`;
  return digits;
}

function normalizeDobToIso(raw: unknown): string {
  const s = toAsciiClean(raw);
  if (!s) return '';
  const isoMatch = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
  }
  const bdMatch = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (bdMatch) {
    return `${bdMatch[3]}-${bdMatch[2].padStart(2, '0')}-${bdMatch[1].padStart(2, '0')}`;
  }
  return '';
}

/**
 * Securely verifies a student/guardian portal login passcode without allowing weak default PINs (e.g. '1234').
 * Accepted verifiers (must match the specific student's own record):
 *  1. Last 4 digits (or full 11 digits) of ANY non-placeholder registered BD mobile field on the student
 *  2. Last 4 digits of Birth Registration No. / Board Registration No. (>= 8 digits stored)
 *  3. Exact Date of Birth (`YYYY-MM-DD`, `DD/MM/YYYY`, or `DD-MM-YYYY`)
 *  4. Custom non-weak portal PIN (`portalPin` / `appPin`, >= 4 chars, not in WEAK_PINS)
 */
export function verifyStudentPortalPasscode(
  student: Record<string, unknown>,
  rawPasscode: string,
): { verified: boolean; reason?: 'empty' | 'no_verifier_on_record' | 'mismatch' } {
  const pass = toAsciiClean(rawPasscode);
  if (pass.length < 4) {
    return { verified: false, reason: 'empty' };
  }

  let hasAnyConfiguredVerifier = false;
  const passDigits = pass.replace(/\D/g, '');

  // 1. Custom non-weak PIN
  const customPin = toAsciiClean(student.portalPin || student.appPin || '');
  if (customPin.length >= 4 && !WEAK_PINS.has(customPin)) {
    hasAnyConfiguredVerifier = true;
    if (pass === customPin) return { verified: true };
  }

  // 2. All Registered Guardian / Parent Mobile Fields (last 4 digits or full 11 digits)
  const phoneCandidates = [
    student.mobile,
    student.guardianPhone,
    student.guardianMobile,
    student.phone,
    student.fatherPhone,
    student.motherPhone,
    student.emergencyPhone,
    student.contactNo,
  ];
  for (const rawPhone of phoneCandidates) {
    const mobile = normalizeBdMobile11(rawPhone);
    if (mobile.length !== 11 || PLACEHOLDER_PHONES.has(mobile)) continue;
    hasAnyConfiguredVerifier = true;
    const normalizedPassMobile = normalizeBdMobile11(passDigits);
    if (
      (passDigits.length === 4 && mobile.endsWith(passDigits)) ||
      (normalizedPassMobile.length === 11 && mobile === normalizedPassMobile)
    ) {
      return { verified: true };
    }
  }

  // 3. Birth Reg / Board Reg last 4 digits
  const regDigits = toAsciiClean(
    student.birthRegNo || student.registrationNo || '',
  ).replace(/\D/g, '');
  if (regDigits.length >= 8) {
    hasAnyConfiguredVerifier = true;
    if (passDigits.length >= 4 && regDigits.endsWith(passDigits)) {
      return { verified: true };
    }
  }

  // 4. Date of Birth (ISO YYYY-MM-DD or BD DD/MM/YYYY / DD-MM-YYYY)
  const storedDobIso = normalizeDobToIso(student.dob);
  if (storedDobIso) {
    hasAnyConfiguredVerifier = true;
    const inputDobIso = normalizeDobToIso(pass);
    if (inputDobIso && inputDobIso === storedDobIso) {
      return { verified: true };
    }
  }

  if (!hasAnyConfiguredVerifier) {
    return { verified: false, reason: 'no_verifier_on_record' };
  }
  return { verified: false, reason: 'mismatch' };
}

export interface PortalStudentProfile {
  id: string;
  studentUid?: string;
  name: string;
  nameEn: string;
  roll: string;
  grade: string;
  section: string;
  group: string;
  session: string;
  fatherName: string;
  motherName: string;
  maskedMobile: string;
  religion: string;
  bloodGroup: string;
  optionalSubject: string;
  isStipend: boolean;
  stipendCategory: string;
  stipendStatus: string;
  attendancePct: number | null;
}

export function sanitizeStudentForPortal(
  st: Record<string, unknown>,
): PortalStudentProfile {
  const rawAtt = Number(st.attendance);
  return {
    id: String(st.id || ''),
    ...(st.studentUid ? { studentUid: String(st.studentUid) } : {}),
    name: String(st.name || ''),
    nameEn: String(st.nameEn || ''),
    roll: String(st.roll || ''),
    grade: String(st.grade || '6th'),
    section: String(st.section || st.branch || 'A'),
    group: String(st.group || 'সাধারণ'),
    session: String(st.session || '২০২৬'),
    fatherName: String(st.fatherName || st.guardian || ''),
    motherName: String(st.motherName || ''),
    maskedMobile: maskPublicPhone(st.mobile || st.guardianPhone || st.phone || ''),
    religion: String(st.religion || ''),
    bloodGroup: String(st.bloodGroup || ''),
    optionalSubject: String(st.optionalSubject || ''),
    isStipend: Boolean(st.isStipend),
    stipendCategory: String(st.stipendCategory || ''),
    stipendStatus: String(st.stipendStatus || ''),
    attendancePct: Number.isFinite(rawAtt) && rawAtt > 0 ? rawAtt : null,
  };
}

export interface QrJoinSubmissionInput {
  name?: unknown;
  nameEn?: unknown;
  grade?: unknown;
  section?: unknown;
  group?: unknown;
  previousRoll?: unknown;
  fatherName?: unknown;
  motherName?: unknown;
  mobile?: unknown;
  dob?: unknown;
  gender?: unknown;
  religion?: unknown;
  bloodGroup?: unknown;
  address?: unknown;
  previousSchool?: unknown;
  qrKey?: unknown;
}

const ALLOWED_GRADES = new Set(['6th', '7th', '8th', '9th', '10th']);

export function validateQrJoinSubmission(
  input: QrJoinSubmissionInput,
  options?: { expectedQrKey?: string | null; joinEnabled?: boolean },
): {
  valid: boolean;
  error?: string;
  record?: Record<string, unknown>;
} {
  if (options?.joinEnabled === false) {
    return { valid: false, error: 'বর্তমানে QR সেল্ফ-রেজিস্ট্রেশন বন্ধ রয়েছে।' };
  }

  const expectedKey = String(options?.expectedQrKey || '').trim();
  if (expectedKey) {
    const providedKey = String(input.qrKey || '').trim();
    if (providedKey !== expectedKey) {
      return { valid: false, error: 'অবৈধ বা মেয়াদোত্তীর্ণ QR রেজিস্ট্রেশন কী।' };
    }
  }

  const name = String(input.name || '').trim();
  if (name.length < 2 || name.length > 120) {
    return { valid: false, error: 'শিক্ষার্থীর পূর্ণ নাম সঠিকভাবে লিখুন।' };
  }

  const grade = String(input.grade || '6th').trim();
  if (!ALLOWED_GRADES.has(grade)) {
    return { valid: false, error: 'সঠিক শ্রেণি নির্বাচন করুন (৬ষ্ঠ–১০ম)।' };
  }

  const fatherName = String(input.fatherName || '').trim();
  if (fatherName.length < 2 || fatherName.length > 120) {
    return { valid: false, error: 'পিতা বা অভিভাবকের নাম আবশ্যক।' };
  }

  const mobile = normalizeBdMobile11(input.mobile);
  if (!/^01[3-9]\d{8}$/.test(mobile)) {
    return { valid: false, error: 'সঠিক ১১ ডিজিটের বাংলাদেশি মোবাইল নম্বর দিন (01XXXXXXXXX)।' };
  }

  const isUpper = grade === '9th' || grade === '10th';
  const group = isUpper
    ? String(input.group || 'বিজ্ঞান').trim() || 'বিজ্ঞান'
    : 'সাধারণ';
  const section = String(input.section || 'A').trim().toUpperCase().slice(0, 12) || 'A';
  const appId = `APP-QR-${Date.now().toString().slice(-6)}-${Math.floor(10 + Math.random() * 89)}`;

  return {
    valid: true,
    record: {
      id: appId,
      appId,
      name,
      studentName: name,
      nameEn: String(input.nameEn || '').trim().slice(0, 120),
      grade,
      appliedClass: grade,
      section,
      branch: section,
      group,
      roll: toAsciiClean(input.previousRoll || '').slice(0, 10),
      fatherName,
      guardian: fatherName,
      motherName: String(input.motherName || '').trim().slice(0, 120),
      mobile,
      dob: toAsciiClean(input.dob || '').slice(0, 20),
      gender: String(input.gender || 'ছাত্র').trim().slice(0, 20),
      religion: String(input.religion || 'ইসলাম').trim().slice(0, 30),
      bloodGroup: String(input.bloodGroup || '').trim().slice(0, 10),
      currentAddress: String(input.address || '').trim().slice(0, 250),
      previousSchool: String(input.previousSchool || '').trim().slice(0, 160),
      source: 'qr_join',
      status: 'pending',
      appliedAt: new Date().toISOString(),
    },
  };
}

// ─── Full Student & Guardian Portal Dashboard Contracts & Pure Aggregators ───

export interface PortalSchoolInfo {
  schoolName: string;
  schoolNameEn?: string;
  eiin: string;
  address: string;
  addressEn?: string;
  logoUrl?: string;
}

export interface PortalAttendanceDayLog {
  date: string; // YYYY-MM-DD
  status: 'Present' | 'Absent' | 'Leave';
  checkInTime?: string;
  checkOutTime?: string;
  reason?: string;
  verificationMethod?: string;
}

export interface PortalAttendanceMonthSummary {
  monthKey: string; // YYYY-MM
  totalDays: number;
  presentDays: number;
  absentDays: number;
  leaveDays: number;
  attendancePct: number;
}

export interface PortalAttendanceReport {
  totalDays: number;
  presentDays: number;
  absentDays: number;
  leaveDays: number;
  attendancePct: number | null;
  monthlyBreakdown: PortalAttendanceMonthSummary[];
  recentDays: PortalAttendanceDayLog[];
}

export interface PortalSubjectMarkRow {
  code: string;
  subjectName: string;
  fullMarks: number;
  cq: number | string;
  mcq: number | string;
  practical: number | string;
  total: number;
  grade: string;
  point: number;
  isCombinedParent?: boolean;
  isOptional?: boolean;
  isAbsent?: boolean;
}

export interface PortalExamResultSummary {
  examId: string;
  examTitle: string;
  date: string;
  isPublished: boolean;
  isWithheld: boolean;
  showMarksheet: boolean;
  isPassed: boolean;
  failedCount: number;
  totalObtained: number;
  totalFull: number;
  percentage: number;
  gpa: number;
  gpaWithout4th: number;
  letterGrade: string;
  meritPosition: number | null;
  totalCohort: number;
  meritTier: string; // 'passed' | 'fail_1' | 'fail_2' | 'fail_other' | 'special_approved' | 'withheld'
  subjects?: PortalSubjectMarkRow[];
}

export interface PortalFeeInvoiceItem {
  id: string;
  invoiceNo: string;
  month: string;
  year: number;
  dueDate: string;
  totalPayable: number;
  totalPaid: number;
  dueAmount: number;
  status: string;
}

export interface PortalFeePaymentItem {
  receiptId: string;
  date: string;
  paidAmount: number;
  paymentMethod: string;
  trxId?: string;
  itemsSummary: string;
}

export interface PortalFeeSummary {
  totalBilled: number;
  totalPaid: number;
  totalDue: number;
  pendingCount: number;
  invoices: PortalFeeInvoiceItem[];
  recentPayments: PortalFeePaymentItem[];
}

export interface PortalClassRoutineSlot {
  id: string;
  day: string;
  dayBn: string;
  periodNo: number;
  subject: string;
  teacherName: string;
  roomNo: string;
  grade: string;
  branch: string;
}

export interface PortalExamRoutineRow {
  id: string;
  examTitle?: string;
  subjectName: string;
  examDate: string;
  dayLabelBn: string;
  startTime: string;
  endTime: string;
}

export interface PortalNoticeItem {
  id: string;
  title: string;
  date: string;
  category: string;
  body?: string;
}

export interface PortalCertificateItem {
  id: string;
  type: string;
  title: string;
  refNo: string;
  issuedAt: string;
  status: string;
  verificationCode: string;
}

export interface PortalDashboardPayload {
  school: PortalSchoolInfo;
  student: PortalStudentProfile;
  attendance: PortalAttendanceReport;
  examResults: PortalExamResultSummary[];
  fees: PortalFeeSummary;
  classRoutine: PortalClassRoutineSlot[];
  examRoutine: PortalExamRoutineRow[];
  notices: PortalNoticeItem[];
  certificates: PortalCertificateItem[];
  fetchedAt: string;
}

export interface RawAttendanceStorageEntry {
  storageKey?: string;
  recordDate?: string;
  date?: string;
  grade?: string;
  grade_key?: string;
  section?: string;
  section_norm?: string;
  value?: unknown;
  records?: unknown;
}

function normalizeSimpleGradeKey(raw: unknown): string {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return '';
  if (s.includes('10') || s.includes('১০') || s.includes('দশম') || s.includes('ten') || s.includes('ssc')) return '10th';
  if (s.includes('9') || s.includes('৯') || s.includes('নবম') || s.includes('nine')) return '9th';
  if (s.includes('8') || s.includes('৮') || s.includes('অষ্টম') || s.includes('eight')) return '8th';
  if (s.includes('7') || s.includes('৭') || s.includes('সপ্তম') || s.includes('seven')) return '7th';
  if (s.includes('6') || s.includes('৬') || s.includes('ষষ্ঠ') || s.includes('six')) return '6th';
  return s;
}

function normalizeSimpleRoll(raw: unknown): string {
  return toAsciiClean(raw).replace(/\D/g, '').replace(/^0+/, '') || '0';
}

function normalizeSimpleGroupKey(raw: unknown): string {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s || s === 'all' || s === 'general' || s === 'সাধারণ') return 'general';
  if (s.includes('sci') || s.includes('বিজ্ঞান')) return 'science';
  if (s.includes('hum') || s.includes('arts') || s.includes('মানবিক')) return 'humanities';
  if (s.includes('bus') || s.includes('com') || s.includes('ব্যবস')) return 'business';
  return s;
}

function parseAttendanceDate(entry: RawAttendanceStorageEntry): string {
  const direct = toAsciiClean(entry.recordDate || entry.date || '');
  if (/^\d{4}-\d{2}-\d{2}$/.test(direct)) return direct;
  const key = String(entry.storageKey || '');
  const m = key.match(/(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : '';
}

function parseAttendanceGrade(entry: RawAttendanceStorageEntry): string {
  const direct = normalizeSimpleGradeKey(entry.grade || entry.grade_key || '');
  if (direct) return direct;
  const key = String(entry.storageKey || '');
  const m = key.match(/_(6th|7th|8th|9th|10th)(?:[-_]|$)/i);
  return m ? normalizeSimpleGradeKey(m[1]) : '';
}

function parseAttendanceRows(entry: RawAttendanceStorageEntry): Array<Record<string, unknown>> {
  if (Array.isArray(entry.records)) {
    return entry.records as Array<Record<string, unknown>>;
  }
  if (Array.isArray(entry.value)) {
    return entry.value as Array<Record<string, unknown>>;
  }
  if (typeof entry.value === 'string' && entry.value.trim().startsWith('[')) {
    try {
      const parsed = JSON.parse(entry.value);
      return Array.isArray(parsed) ? (parsed as Array<Record<string, unknown>>) : [];
    } catch {
      return [];
    }
  }
  return [];
}

/**
 * Pure aggregator that safely extracts ONLY the target student's own attendance history,
 * deduplicating multiple saves on the same calendar date and strictly enforcing class/ID/roll isolation.
 */
export function buildStudentAttendanceReport(
  entries: RawAttendanceStorageEntry[],
  targetStudent: {
    id?: unknown;
    roll?: unknown;
    grade?: unknown;
    section?: unknown;
    branch?: unknown;
    group?: unknown;
  },
  options?: { fallbackPct?: number | null; maxRecentDays?: number },
): PortalAttendanceReport {
  const targetId = String(targetStudent.id || '').trim();
  const targetRoll = normalizeSimpleRoll(targetStudent.roll);
  const targetGrade = normalizeSimpleGradeKey(targetStudent.grade);
  const targetSection = String(targetStudent.section || targetStudent.branch || '').trim().toUpperCase();
  const targetGroup = normalizeSimpleGroupKey(targetStudent.group);
  const isUpper = targetGrade === '9th' || targetGrade === '10th';
  const maxRecentDays = options?.maxRecentDays ?? 60;

  const byDate = new Map<string, PortalAttendanceDayLog>();

  for (const entry of entries || []) {
    const entryGrade = parseAttendanceGrade(entry);
    if (targetGrade && entryGrade && entryGrade !== targetGrade) {
      continue;
    }
    const dateStr = parseAttendanceDate(entry);
    if (!dateStr) continue;

    const entrySecRaw = String(entry.section || entry.section_norm || '').trim();
    const entryGroup = normalizeSimpleGroupKey(entrySecRaw);
    const entrySecUpper = entrySecRaw.toUpperCase();

    const rows = parseAttendanceRows(entry);
    for (const row of rows) {
      const rowId = String(row?.id || row?.studentId || '').trim();
      const rowGrade = normalizeSimpleGradeKey(row?.grade || entryGrade);
      if (targetGrade && rowGrade && rowGrade !== targetGrade) continue;

      let matched = false;
      if (targetId && rowId && rowId === targetId) {
        matched = true;
      } else if (!rowId || rowId !== targetId) {
        // Strict fallback when ID isn't present in an older attendance row
        if (rowId && targetId && rowId !== targetId) continue;
        const rowRoll = normalizeSimpleRoll(row?.roll);
        if (rowRoll === '0' || rowRoll !== targetRoll) continue;
        if (isUpper && targetGroup !== 'general') {
          const rowGroup = normalizeSimpleGroupKey(row?.branch || row?.group || entryGroup);
          if (rowGroup !== 'general' && rowGroup !== targetGroup) continue;
        } else if (targetSection && entrySecUpper && !['A', 'B', 'C'].includes(targetSection)) {
          // Non-standard section fallback allowed only if identical
          if (entrySecUpper !== targetSection) continue;
        } else if (targetSection && ['A', 'B', 'C'].includes(targetSection) && ['A', 'B', 'C'].includes(entrySecUpper)) {
          if (entrySecUpper !== targetSection) continue;
        }
        matched = true;
      }

      if (!matched) continue;

      const rawStatus = String(row?.status || '').trim();
      const status: 'Present' | 'Absent' | 'Leave' =
        rawStatus === 'Absent' ? 'Absent' : rawStatus === 'Leave' ? 'Leave' : 'Present';

      const prev = byDate.get(dateStr);
      // Prefer exact ID match if collision ever happens on the same date
      if (!prev || (targetId && rowId === targetId)) {
        byDate.set(dateStr, {
          date: dateStr,
          status,
          ...(row?.checkInTime ? { checkInTime: String(row.checkInTime).slice(0, 16) } : {}),
          ...(row?.checkOutTime ? { checkOutTime: String(row.checkOutTime).slice(0, 16) } : {}),
          ...(row?.reason ? { reason: String(row.reason).trim().slice(0, 160) } : {}),
          ...(row?.verificationMethod
            ? { verificationMethod: String(row.verificationMethod).slice(0, 20) }
            : {}),
        });
      }
    }
  }

  const allDays = Array.from(byDate.values()).sort((a, b) => b.date.localeCompare(a.date));
  let presentDays = 0;
  let absentDays = 0;
  let leaveDays = 0;

  const monthMap = new Map<string, { present: number; absent: number; leave: number }>();
  for (const day of allDays) {
    if (day.status === 'Present') presentDays += 1;
    else if (day.status === 'Absent') absentDays += 1;
    else leaveDays += 1;

    const mk = day.date.slice(0, 7);
    const cur = monthMap.get(mk) || { present: 0, absent: 0, leave: 0 };
    if (day.status === 'Present') cur.present += 1;
    else if (day.status === 'Absent') cur.absent += 1;
    else cur.leave += 1;
    monthMap.set(mk, cur);
  }

  const totalDays = allDays.length;
  const computedPct =
    totalDays > 0 ? Math.round((presentDays / totalDays) * 1000) / 10 : null;
  const attendancePct =
    computedPct !== null
      ? computedPct
      : typeof options?.fallbackPct === 'number' && Number.isFinite(options.fallbackPct) && options.fallbackPct > 0
        ? options.fallbackPct
        : null;

  const monthlyBreakdown: PortalAttendanceMonthSummary[] = Array.from(monthMap.entries())
    .sort((a, b) => b[0].localeCompare(a[0]))
    .slice(0, 12)
    .map(([monthKey, m]) => {
      const mTotal = m.present + m.absent + m.leave;
      return {
        monthKey,
        totalDays: mTotal,
        presentDays: m.present,
        absentDays: m.absent,
        leaveDays: m.leave,
        attendancePct: mTotal > 0 ? Math.round((m.present / mTotal) * 1000) / 10 : 0,
      };
    });

  return {
    totalDays,
    presentDays,
    absentDays,
    leaveDays,
    attendancePct,
    monthlyBreakdown,
    recentDays: allDays.slice(0, maxRecentDays),
  };
}

function toFiniteMoney(val: unknown): number {
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : 0;
}

/**
 * Sanitizes student fee invoices, optional ledger summary, and payment receipts
 * so NO mobile numbers, staff credentials, or peer data are leaked.
 */
export function sanitizeFeeSummaryForPortal(
  invoicesRaw: Array<Record<string, unknown>>,
  ledgersRaw: Array<Record<string, unknown>>,
  transactionsRaw: Array<Record<string, unknown>>,
  targetStudentId: string,
): PortalFeeSummary {
  const sid = String(targetStudentId || '').trim();
  const safeFilter = (row: Record<string, unknown>) => {
    if (!sid) return false;
    return String(row.studentId || row.student_id || '').trim() === sid;
  };

  const invoices: PortalFeeInvoiceItem[] = (invoicesRaw || [])
    .filter(safeFilter)
    .filter((inv) => String(inv.status || '').toLowerCase() !== 'cancelled')
    .map((inv) => {
      const payable = toFiniteMoney(inv.totalPayable ?? inv.netPayable ?? inv.totalAmount ?? inv.subtotal);
      const paid = toFiniteMoney(inv.totalPaid ?? inv.paidAmount);
      const due = toFiniteMoney(inv.dueAmount ?? Math.max(0, payable - paid));
      return {
        id: String(inv.id || inv.invoiceNo || ''),
        invoiceNo: String(inv.invoiceNo || inv.invoiceId || inv.id || ''),
        month: String(inv.month || inv.monthKey || ''),
        year: Number(inv.year) || new Date().getFullYear(),
        dueDate: String(inv.dueDate || inv.issueDate || ''),
        totalPayable: payable,
        totalPaid: paid,
        dueAmount: due,
        status: String(inv.status || (due <= 0 ? 'paid' : paid > 0 ? 'partial' : 'unpaid')).toLowerCase(),
      };
    })
    .sort((a, b) => `${b.year}-${b.dueDate}`.localeCompare(`${a.year}-${a.dueDate}`))
    .slice(0, 24);

  const recentPayments: PortalFeePaymentItem[] = (transactionsRaw || [])
    .filter(safeFilter)
    .filter((tx) => String(tx.status || 'completed').toLowerCase() !== 'cancelled')
    .map((tx) => {
      const rawItems = Array.isArray(tx.feeItems)
        ? (tx.feeItems as Array<Record<string, unknown>>)
            .map((it) => String(it?.name || '').trim())
            .filter(Boolean)
            .slice(0, 4)
            .join(', ')
        : String(tx.description || tx.purpose || 'বিদ্যালয় ফি');
      return {
        receiptId: String(tx.receiptId || tx.id || ''),
        date: String(tx.date || tx.paidAt || ''),
        paidAmount: toFiniteMoney(tx.paidAmount ?? tx.amount),
        paymentMethod: String(tx.paymentMethod || tx.method || 'Cash'),
        ...(tx.trxId ? { trxId: String(tx.trxId).slice(0, 64) } : {}),
        itemsSummary: rawItems.slice(0, 120),
      };
    })
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 15);

  let totalBilled = invoices.reduce((s, i) => s + i.totalPayable, 0);
  let totalPaid = invoices.reduce((s, i) => s + i.totalPaid, 0);
  let totalDue = invoices.reduce((s, i) => s + i.dueAmount, 0);

  if (invoices.length === 0) {
    const ledger = (ledgersRaw || []).find(safeFilter);
    if (ledger) {
      totalBilled = toFiniteMoney(ledger.totalDue ?? ledger.totalPayable ?? ledger.annualFee);
      totalPaid = toFiniteMoney(ledger.totalPaid ?? ledger.paidAmount);
      totalDue = toFiniteMoney(ledger.balance ?? ledger.outstandingDue ?? Math.max(0, totalBilled - totalPaid));
    } else if (recentPayments.length > 0) {
      totalPaid = recentPayments.reduce((s, p) => s + p.paidAmount, 0);
      totalBilled = totalPaid;
      totalDue = 0;
    }
  }

  return {
    totalBilled: toFiniteMoney(totalBilled),
    totalPaid: toFiniteMoney(totalPaid),
    totalDue: toFiniteMoney(totalDue),
    pendingCount: invoices.filter((i) => i.dueAmount > 0 || i.status === 'unpaid' || i.status === 'partial').length,
    invoices,
    recentPayments,
  };
}

const DAY_ORDER: Record<string, number> = {
  Saturday: 0,
  Sunday: 1,
  Monday: 2,
  Tuesday: 3,
  Wednesday: 4,
  Thursday: 5,
  Friday: 6,
};

export function sanitizeClassRoutineForPortal(
  slotsRaw: Array<Record<string, unknown>>,
  grade: string,
  section: string,
  group: string,
): PortalClassRoutineSlot[] {
  const gKey = normalizeSimpleGradeKey(grade);
  const isUpper = gKey === '9th' || gKey === '10th';
  const secUpper = String(section || 'A').trim().toUpperCase();
  const grpKey = normalizeSimpleGroupKey(group);

  return (slotsRaw || [])
    .filter((s) => {
      if (normalizeSimpleGradeKey(s.grade || s.className) !== gKey) return false;
      const bRaw = String(s.branch || s.section || '').trim();
      if (!bRaw) return true;
      if (isUpper && grpKey !== 'general') {
        const bGroup = normalizeSimpleGroupKey(bRaw);
        return bGroup === 'general' || bGroup === grpKey || bRaw.toUpperCase() === secUpper;
      }
      return bRaw.toUpperCase() === secUpper || bRaw.toUpperCase() === 'ALL';
    })
    .map((s) => ({
      id: String(s.id || `${s.day}-${s.periodNo}-${s.subject}`),
      day: String(s.day || ''),
      dayBn: String(s.dayBn || s.day || ''),
      periodNo: Number(s.periodNo) || 0,
      subject: String(s.subject || ''),
      teacherName: String(s.teacherName || ''),
      roomNo: String(s.roomNo || ''),
      grade: gKey,
      branch: String(s.branch || secUpper),
    }))
    .sort((a, b) => {
      const da = DAY_ORDER[a.day] ?? 99;
      const db = DAY_ORDER[b.day] ?? 99;
      if (da !== db) return da - db;
      return a.periodNo - b.periodNo;
    });
}

export function sanitizeCertificateForPortal(
  cert: Record<string, unknown>,
  targetStudentId: string,
): PortalCertificateItem | null {
  const sid = String(targetStudentId || '').trim();
  const certSid = String(cert.studentId || cert.student_id || '').trim();
  if (!sid || certSid !== sid) return null;

  return {
    id: String(cert.id || ''),
    type: String(cert.type || cert.certType || 'certificate'),
    title: String(cert.title || cert.achievementTitle || cert.type || 'সনদপত্র'),
    refNo: String(cert.refNo || ''),
    issuedAt: String(cert.issueDate || cert.issuedAt || ''),
    status: String(cert.status || 'valid').toLowerCase(),
    verificationCode: String(cert.verificationCode || cert.id || ''),
  };
}

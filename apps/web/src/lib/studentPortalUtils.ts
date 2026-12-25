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
  return digits;
}

/**
 * Securely verifies a student/guardian portal login passcode without allowing weak default PINs (e.g. '1234').
 * Accepted verifiers (must match the specific student's own record):
 *  1. Last 4 digits (or full 11 digits) of guardian's registered BD mobile number
 *  2. Last 4 digits of Birth Registration No. / Board Registration No. (>= 8 digits stored)
 *  3. Exact ISO Date of Birth (YYYY-MM-DD)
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

  // 1. Custom non-weak PIN
  const customPin = toAsciiClean(student.portalPin || student.appPin || '');
  if (customPin.length >= 4 && !WEAK_PINS.has(customPin)) {
    hasAnyConfiguredVerifier = true;
    if (pass === customPin) return { verified: true };
  }

  // 2. Registered Guardian Mobile (last 4 digits or full 11 digits)
  const mobile = normalizeBdMobile11(
    student.mobile || student.guardianPhone || student.phone || '',
  );
  if (mobile.length === 11 && !PLACEHOLDER_PHONES.has(mobile)) {
    hasAnyConfiguredVerifier = true;
    const passDigits = pass.replace(/\D/g, '');
    if (
      (passDigits.length === 4 && mobile.endsWith(passDigits)) ||
      (passDigits.length === 11 && mobile === passDigits)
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
    const passDigits = pass.replace(/\D/g, '');
    if (passDigits.length >= 4 && regDigits.endsWith(passDigits)) {
      return { verified: true };
    }
  }

  // 4. Full Date of Birth (YYYY-MM-DD)
  const dob = toAsciiClean(student.dob || '');
  if (/^\d{4}-\d{2}-\d{2}$/.test(dob)) {
    hasAnyConfiguredVerifier = true;
    if (pass === dob) return { verified: true };
  }

  if (!hasAnyConfiguredVerifier) {
    return { verified: false, reason: 'no_verifier_on_record' };
  }
  return { verified: false, reason: 'mismatch' };
}

export interface PortalStudentProfile {
  id: string;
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

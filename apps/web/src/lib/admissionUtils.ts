import { normalizeRollDigits, toBanglaDigits } from '@/lib/resultPortalUtils';
import {
  extractStudentAddressState,
  StructuredAddressParts,
} from '@/lib/addressUtils';

export interface OnlineApplicationRecord {
  id?: string;
  appId?: string;
  admissionType?: 'new' | 'old';
  session?: string;
  name: string;
  nameEn?: string;
  grade: string;
  section?: string;
  branch?: string;
  roll?: string;
  group?: string;
  optionalSubject?: string;
  dob?: string;
  gender?: string;
  religion?: string;
  bloodGroup?: string;
  fatherName?: string;
  fatherNameEn?: string;
  fatherMobile?: string;
  fatherNid?: string;
  fatherOcc?: string;
  fatherOccupation?: string;
  motherName?: string;
  motherNameEn?: string;
  motherMobile?: string;
  motherNid?: string;
  motherOcc?: string;
  motherOccupation?: string;
  guardian?: string;
  guardianRelation?: string;
  guardianMobile?: string;
  guardianNid?: string;
  guardianDob?: string;
  mobile?: string;
  birthRegNo?: string;
  prevSchoolName?: string;
  prevClass?: string;
  prevRoll?: string;
  prevGpa?: string;
  currentAddress?: string;
  permanentAddress?: string;
  village?: string;
  postOffice?: string;
  upazila?: string;
  district?: string;
  permanentVillage?: string;
  permanentPostOffice?: string;
  permanentUpazila?: string;
  permanentDistrict?: string;
  photo?: string;
  appliedAt?: string;
  status?: string;
  isStipend?: boolean;
  stipendCategory?: string;
}

/**
 * Normalizes Bangla (০-৯) and English digits and strips non-digits.
 */
export function normalizeNumericField(input: string | number | null | undefined): string {
  return normalizeRollDigits(String(input ?? '')).replace(/\D/g, '');
}

/**
 * Splits a Bangla or English Birth Registration Number into exact individual character boxes
 * (default 17 boxes for Bangladesh Digital Birth Registration).
 */
export function splitBirthRegDigits(
  birthRegNo?: string | null,
  length: number = 17
): string[] {
  const digits = normalizeNumericField(birthRegNo).slice(0, length);
  return Array.from({ length }, (_, idx) => digits[idx] ?? '');
}

/**
 * Formats the academic session label cleanly in Bangla or English without hardcoding an outdated year.
 */
export function resolveAdmissionSessionLabel(
  session?: string | null,
  isEn: boolean = false
): string {
  const raw = String(session || '').trim();
  const fallbackYear = String(new Date().getFullYear());
  const normalizedAscii = normalizeRollDigits(raw || fallbackYear);
  return isEn ? normalizedAscii : toBanglaDigits(normalizedAscii);
}

/**
 * Normalizes any class/grade label into canonical code ('6th'..'10th') for checkbox ticking.
 */
export function resolveAdmissionGradeCode(
  grade?: string | null
): '6th' | '7th' | '8th' | '9th' | '10th' | '' {
  const g = normalizeRollDigits(String(grade || '')).toLowerCase().trim();
  if (!g) return '';
  if (g.includes('10') || g.includes('ten') || g.includes('১০')) return '10th';
  if (g.includes('9') || g.includes('nine') || g.includes('৯')) return '9th';
  if (g.includes('8') || g.includes('eight') || g.includes('৮')) return '8th';
  if (g.includes('7') || g.includes('seven') || g.includes('৭')) return '7th';
  if (g.includes('6') || g.includes('six') || g.includes('৬')) return '6th';
  return '';
}

/**
 * Normalizes academic group into canonical code for checkbox ticking.
 */
export function resolveAdmissionGroupCode(
  group?: string | null
): 'science' | 'business' | 'humanities' | 'general' | '' {
  const g = String(group || '').toLowerCase().trim();
  if (!g) return '';
  if (g.includes('বিজ্ঞান') || g.includes('science')) return 'science';
  if (g.includes('ব্যবসা') || g.includes('business') || g.includes('commerce')) return 'business';
  if (g.includes('মানবিক') || g.includes('humanities') || g.includes('arts')) return 'humanities';
  if (g.includes('সাধারণ') || g.includes('general')) return 'general';
  return '';
}

/**
 * Normalizes gender string into canonical male/female code for checkbox ticking.
 */
export function resolveAdmissionGenderCode(
  gender?: string | null
): 'male' | 'female' | '' {
  const g = String(gender || '').toLowerCase().trim();
  if (!g) return '';
  if (g === 'female' || g.includes('নারী') || g.includes('ছাত্রী') || g.includes('মেয়ে') || g.includes('মেয়ে')) {
    return 'female';
  }
  if (g === 'male' || g.includes('পুরুষ') || g.includes('ছাত্র') || g.includes('ছেলে')) {
    return 'male';
  }
  return '';
}

/**
 * Resolves structured present & permanent address parts for the printable A4 admission form.
 * Returns empty fields in blank mode so handwriting lines stay uncluttered.
 */
export function resolveAdmissionAddressFields(
  data?: {
    currentAddress?: string;
    permanentAddress?: string;
    village?: string;
    postOffice?: string;
    upazila?: string;
    district?: string;
    permanentVillage?: string;
    permanentPostOffice?: string;
    permanentUpazila?: string;
    permanentDistrict?: string;
  } | null,
  isBlank: boolean = false
): { present: StructuredAddressParts; permanent: StructuredAddressParts } {
  const empty: StructuredAddressParts = {
    village: '',
    postOffice: '',
    upazila: '',
    district: '',
  };
  if (isBlank || !data) {
    return { present: { ...empty }, permanent: { ...empty } };
  }
  const extracted = extractStudentAddressState(data, { applyDefaultsWhenEmpty: false });
  return {
    present: extracted.present,
    permanent: extracted.permanent,
  };
}

export interface PublicAdmissionValidationInput {
  selectedClass: string;
  fullName: string;
  mobile: string;
  birthRegNo: string;
  dob: string;
  fatherName: string;
  motherName: string;
  currentAddress: string;
  presentVillage?: string;
  permanentVillage?: string;
  isSameAddress?: boolean;
  declaredCorrect: boolean;
}

export interface AdmissionValidationResult {
  valid: boolean;
  errorMessage?: string;
  scrollSectionId?: string;
}

export function validatePublicAdmissionFields(
  input: PublicAdmissionValidationInput
): AdmissionValidationResult {
  if (!input.selectedClass) {
    return {
      valid: false,
      errorMessage: 'অনুগ্রহ করে ভর্তির শ্রেণি নির্বাচন করুন।',
      scrollSectionId: 'admission-step-1',
    };
  }
  if (!input.fullName.trim()) {
    return {
      valid: false,
      errorMessage: 'শিক্ষার্থীর পূর্ণ নাম (বাংলায়) লিখুন।',
      scrollSectionId: 'admission-step-2',
    };
  }
  const cleanPhone = normalizeNumericField(input.mobile);
  if (!cleanPhone || cleanPhone.length < 11) {
    return {
      valid: false,
      errorMessage:
        'অভিভাবকের সঠিক ১১ ডিজিটের সচল মোবাইল নম্বর লিখুন (যেমন: 018XXXXXXXX)। এই নম্বরে নিশ্চিতকরণ SMS যাবে।',
      scrollSectionId: 'admission-step-2',
    };
  }
  const cleanBreg = normalizeNumericField(input.birthRegNo);
  if (!cleanBreg || cleanBreg.length < 17) {
    return {
      valid: false,
      errorMessage: '১৭ ডিজিটের ডিজিটাল জন্ম নিবন্ধন নম্বর সঠিকভাবে প্রদান করুন।',
      scrollSectionId: 'admission-step-2',
    };
  }
  if (!input.dob) {
    return {
      valid: false,
      errorMessage: 'শিক্ষার্থীর জন্ম তারিখ নির্বাচন করুন।',
      scrollSectionId: 'admission-step-2',
    };
  }
  if (!input.fatherName.trim() && !input.motherName.trim()) {
    return {
      valid: false,
      errorMessage: 'পিতা অথবা মাতার নাম অবশ্যই পূরণ করুন।',
      scrollSectionId: 'admission-step-3',
    };
  }
  if (input.presentVillage !== undefined) {
    if (!input.presentVillage.trim()) {
      return {
        valid: false,
        errorMessage: 'অনুগ্রহ করে শিক্ষার্থীর বর্তমান ঠিকানার গ্রাম লিখুন।',
        scrollSectionId: 'admission-step-4',
      };
    }
    if (
      input.isSameAddress === false &&
      input.permanentVillage !== undefined &&
      !input.permanentVillage.trim()
    ) {
      return {
        valid: false,
        errorMessage: 'অনুগ্রহ করে শিক্ষার্থীর স্থায়ী ঠিকানার গ্রাম লিখুন।',
        scrollSectionId: 'admission-step-4',
      };
    }
  } else if (!input.currentAddress.trim()) {
    return {
      valid: false,
      errorMessage: 'বর্তমান ঠিকানা প্রদান করুন।',
      scrollSectionId: 'admission-step-4',
    };
  }
  if (!input.declaredCorrect) {
    return {
      valid: false,
      errorMessage: 'তথ্য সঠিক হওয়ার ঘোষণা বক্সে টিক চিহ্ন দিন।',
      scrollSectionId: 'admission-step-4',
    };
  }
  return { valid: true };
}

export interface AdmissionStepCompletion {
  step1Academic: boolean;
  step2Personal: boolean;
  step3Parents: boolean;
  step4Address: boolean;
  completedCount: number;
}

export function computeAdmissionStepCompletion(fields: {
  selectedClass: string;
  section: string;
  fullName: string;
  mobile: string;
  dob: string;
  birthRegNo: string;
  fatherName: string;
  motherName: string;
  currentAddress: string;
  presentVillage?: string;
}): AdmissionStepCompletion {
  const step1Academic = Boolean(fields.selectedClass && fields.section);
  const step2Personal = Boolean(
    fields.fullName.trim() &&
      normalizeNumericField(fields.mobile).length >= 11 &&
      fields.dob &&
      normalizeNumericField(fields.birthRegNo).length >= 10
  );
  const step3Parents = Boolean(fields.fatherName.trim() || fields.motherName.trim());
  const step4Address =
    fields.presentVillage !== undefined
      ? Boolean(fields.presentVillage.trim())
      : Boolean(fields.currentAddress.trim());

  const completedCount = [step1Academic, step2Personal, step3Parents, step4Address].filter(
    Boolean
  ).length;

  return {
    step1Academic,
    step2Personal,
    step3Parents,
    step4Address,
    completedCount,
  };
}

export function filterOnlineApplications(
  apps: OnlineApplicationRecord[],
  filters: { grade?: string; group?: string; query?: string }
): OnlineApplicationRecord[] {
  const targetGrade = (filters.grade || 'all').trim();
  const targetGroup = (filters.group || 'all').trim();
  const q = normalizeRollDigits(filters.query || '').toLowerCase();

  return apps.filter((app) => {
    if (targetGrade && targetGrade !== 'all') {
      const appGrade = (app.grade || '').trim();
      if (appGrade !== targetGrade) return false;
    }

    if (targetGroup && targetGroup !== 'all') {
      const appGroup = (app.group || 'সাধারণ').trim();
      if (appGroup !== targetGroup) return false;
    }

    if (q) {
      const haystack = [
        app.name,
        app.nameEn,
        app.appId,
        app.id,
        normalizeRollDigits(app.mobile || ''),
        normalizeRollDigits(app.birthRegNo || ''),
        app.fatherName,
        app.motherName,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }

    return true;
  });
}

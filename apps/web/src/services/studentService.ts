import { auditTrailService } from './auditTrailService';
import { syncQueueService } from './syncQueueService';
import { systemResetService, SystemPurgeReport } from './systemResetService';
import { sortStudentsGroupAndRoll } from './studentBulkImportEngine';
import {
  generateNextStudentUid,
  normalizeStudentUid,
} from '@/lib/studentUidUtils';
import { formatStructuredAddress } from '@/lib/addressUtils';

export type StudentLifecycleStatus = 'active' | 'tc_issued' | 'alumni' | 'inactive';

export interface Student {
  id: string;
  studentUid?: string;  // স্থায়ী ইউনিক স্টুডেন্ট আইডি (যেমন: 2606001) — প্রমোশনেও অপরিবর্তিত
  status?: StudentLifecycleStatus; // সক্রিয় / টিসি আর্কাইভ / অ্যালুমনাই / নিষ্ক্রিয়
  tcDate?: string;              // YYYY-MM-DD (যে তারিখ থেকে রোল কল ও নম্বর এন্ট্রিতে নাম আসবে না)
  tcCertificateId?: string;     // সংযুক্ত TC সনদ আইডি (যেমন CERT-2026-...)
  tcRefNo?: string;             // ছাড়পত্র স্মারক নম্বর
  tcReason?: string;            // টিসি নেওয়ার কারণ
  tcDestinationSchool?: string; // যে বিদ্যালয়ে যাচ্ছে (ঐচ্ছিক)
  tcIssuedBy?: string;          // কে ইস্যু করেছেন
  tcIssuedAt?: string;          // ইস্যুর সময়
  tcReinstatedAt?: string;      // পুনর্বহালের সময়
  tcReinstatedReason?: string;  // পুনর্বহালের কারণ
  name: string;
  nameEn?: string;      // ইংরেজি নাম (Certificate & Testimonial Bilingual Sync)
  roll: string;
  grade: string;        // '6th', '7th', '8th', '9th', '10th'
  gradeBn?: string;
  section: string;      // 'A', 'B', 'C'
  branch?: string;
  group: string;        // 'বিজ্ঞান', 'মানবিক', 'ব্যবসায় শিক্ষা', 'সাধারণ'
  optionalSubject?: string;
  admissionType?: 'new' | 'old';
  guardian?: string;
  guardianRelation?: string;
  guardianMobile?: string;
  guardianNid?: string;
  guardianDob?: string;
  fatherName?: string;
  fatherNameEn?: string;
  fatherMobile?: string;
  fatherNid?: string;
  fatherOccupation?: string;
  motherName?: string;
  motherNameEn?: string;
  motherMobile?: string;
  motherNid?: string;
  motherOccupation?: string;
  prevSchoolName?: string;
  prevClass?: string;
  prevGpa?: string;
  session?: string;
  studyStartYear?: string;
  studyEndYear?: string;
  mobile?: string;
  attendance?: number;
  gpa?: string;
  birthRegNo?: string;
  registrationNo?: string;      // ৯-১০ম শ্রেণির শিক্ষা বোর্ড রেজিস্ট্রেশন নম্বর (Board Registration No)
  sscRoll?: string;             // এসএসসি রোল নম্বর (SSC Roll)
  dob?: string;
  gender?: string;
  religion?: string;
  bloodGroup?: string;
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
  remarks?: string;
  isStipend?: boolean;          // উপবৃত্তি প্রাপ্ত কিনা (Stipend Beneficiary Flag)
  stipendCategory?: string;     // উপবৃত্তি ক্যাটাগরি ('সাধারণ উপবৃত্তি', 'মেধাভিত্তিক')
  stipendStatus?: 'Active' | 'Suspended' | 'Revoked'; // উপবৃত্তি স্থিতি
  stipendStartMonth?: string;   // উপবৃত্তি কার্যকর হওয়ার মাস ('জানুয়ারি', ...)
  examMarkAvg?: number;         // ৬ মাসিক/বার্ষিক অর্জিত নম্বর (%)
  prevRoll?: string;            // পূর্ববর্তী বা ফাইলে প্রাপ্ত রোল নম্বর (Uploaded original / previous roll)
  prevGrade?: string;           // প্রমোশনের আগের শ্রেণি (Undo / historical lookup)
  prevSection?: string;         // প্রমোশনের আগের শাখা (Undo / historical lookup)
  prevGroup?: string;           // প্রমোশনের আগের বিভাগ (Undo / historical lookup)
  prevSession?: string;         // প্রমোশনের আগের সেশন (Undo / historical lookup)
  promotionType?: 'regular' | 'special_consideration' | 'application' | 'repeat_same_class' | 'group_split'; // প্রমোশনের ধরন
  promotionReason?: string;     // বিশেষ বিবেচনা / আবেদনের কারণ বা মন্তব্য
  promotionRefNo?: string;      // আবেদন / স্মারক নম্বর
  promotionApprovedBy?: string; // অনুমোদনকারী (যেমন: প্রধান শিক্ষক)
  promotedAt?: string;          // প্রমোশনের তারিখ ও সময়
}

export interface PromotionMetadataInput {
  promotionType?: 'regular' | 'special_consideration' | 'application' | 'repeat_same_class' | 'group_split';
  promotionReason?: string;
  promotionRefNo?: string;
  promotionApprovedBy?: string;
  promotedAt?: string;
}

export interface PromotionRollbackSnapshot {
  studentId: string;
  grade: string;
  gradeBn?: string;
  roll: string;
  section: string;
  branch?: string;
  group: string;
  session: string;
  optionalSubject?: string;
  prevRoll?: string;
  prevGrade?: string;
  prevSection?: string;
  prevGroup?: string;
  prevSession?: string;
  prevPromotionType?: 'regular' | 'special_consideration' | 'application' | 'repeat_same_class' | 'group_split';
  prevPromotionReason?: string;
  prevPromotionRefNo?: string;
  prevPromotionApprovedBy?: string;
  prevPromotedAt?: string;
}

const TARGET_GRADE_BN_LABELS: Record<string, string> = {
  '6th': '৬ষ্ঠ শ্রেণি',
  '7th': '৭ম শ্রেণি',
  '8th': '৮ম শ্রেণি',
  '9th': '৯ম শ্রেণি',
  '10th': '১০ম শ্রেণি',
  Alumni: 'অ্যালুমনাই',
};

function resolveGradeBnForKey(gradeKey: string, fallback?: string): string {
  const k = String(gradeKey || '').trim();
  if (TARGET_GRADE_BN_LABELS[k]) return TARGET_GRADE_BN_LABELS[k];
  const low = k.toLowerCase();
  if (low.includes('10') || low.includes('১০')) return '১০ম শ্রেণি';
  if (low.includes('9') || low.includes('৯')) return '৯ম শ্রেণি';
  if (low.includes('8') || low.includes('৮')) return '৮ম শ্রেণি';
  if (low.includes('7') || low.includes('৭')) return '৭ম শ্রেণি';
  if (low.includes('6') || low.includes('৬')) return '৬ষ্ঠ শ্রেণি';
  if (low.includes('alumni')) return 'অ্যালুমনাই';
  return fallback || k;
}

function markStudentIdsPendingSyncSync(studentIds: string[]): void {
  if (typeof localStorage === 'undefined' || studentIds.length === 0) return;
  try {
    const key = 'sms_pending_student_mutations_v1';
    const raw = localStorage.getItem(key);
    const map: Record<string, number> = raw ? JSON.parse(raw) : {};
    const now = Date.now();
    for (const id of studentIds) {
      if (id) map[String(id)] = now;
    }
    localStorage.setItem(key, JSON.stringify(map));
  } catch {}
}

function ensureTargetSessionRegistered(targetSession: string): void {
  if (typeof localStorage === 'undefined') return;
  const token = normalizeSessionToken(targetSession);
  const yearNum = Number(token);
  if (!Number.isInteger(yearNum) || yearNum < 2000 || yearNum > 2100) return;
  try {
    const raw = localStorage.getItem('sms_academic_sessions');
    const bnDigits = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
    const yearBn = String(yearNum).replace(/\d/g, (d) => bnDigits[Number(d)] ?? d);
    let parsed: any[] = [];
    if (raw) {
      const candidate = JSON.parse(raw);
      if (Array.isArray(candidate)) parsed = candidate;
    }
    if (parsed.length === 0) {
      parsed = [
        {
          id: 'ses-2026',
          name: 'Academic Session 2026',
          nameBn: '২০২৬ শিক্ষাবর্ষ',
          year: 2026,
          startDate: '2026-01-01',
          endDate: '2026-12-31',
          isCurrent: true,
          admissionStatus: 'Open',
          totalStudents: 0,
          totalClasses: 5,
          status: 'Active',
          remarks: 'বর্তমান সক্রিয় শিক্ষাবর্ষ।',
        },
        {
          id: 'ses-2027',
          name: 'Academic Session 2027',
          nameBn: '২০২৭ শিক্ষাবর্ষ',
          year: 2027,
          startDate: '2027-01-01',
          endDate: '2027-12-31',
          isCurrent: false,
          admissionStatus: 'Open',
          totalStudents: 0,
          totalClasses: 5,
          status: 'Upcoming',
          remarks: '২০২৭ শিক্ষাবর্ষের প্রমোশন ও নতুন ভর্তি তালিকা।',
        },
      ];
    }
    const existingIdx = parsed.findIndex((s: any) => Number(s?.year) === yearNum);
    if (existingIdx === -1) {
      parsed.push({
        id: `ses-${yearNum}`,
        name: `Academic Session ${yearNum}`,
        nameBn: `${yearBn} শিক্ষাবর্ষ`,
        year: yearNum,
        startDate: `${yearNum}-01-01`,
        endDate: `${yearNum}-12-31`,
        isCurrent: false,
        admissionStatus: 'Open',
        totalStudents: 0,
        totalClasses: 5,
        status: 'Upcoming',
        remarks: `${yearBn} শিক্ষাবর্ষের প্রমোশন ও ভর্তি তালিকা।`,
      });
    }
    localStorage.setItem('sms_academic_sessions', JSON.stringify(parsed));
  } catch {}
}

const normalizeSessionToken = (session?: string): string => {
  const ascii = String(session || '')
    .replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)))
    .trim();
  if (!ascii) return '';
  const years = ascii.match(/\d{4}/g);
  if (years && years.length > 0) return years[years.length - 1];
  return ascii.toLowerCase().replace(/[^a-z0-9]/g, '');
};

// ─── NO DEMO / HARDCODED STUDENTS HERE ───
// The system starts EMPTY. Admin must bulk upload or add students manually.
// All student data comes from localStorage keys:
//   sms_students         → manually added students
//   sms_uploaded_students → CSV-imported students
// When sms_demo_cleared === 'true', system returns [] until real data is entered.

const getStudentDedupeKey = (s: Partial<Student>, idx: number): string => {
  const session = normalizeSessionToken(s.session);
  const grade = (s.grade || s.gradeBn || '8th').toString().toLowerCase().replace(/[^a-z0-9]/g, '');
  const section = (s.section || s.branch || 'a').toString().toLowerCase().trim();
  const roll = (s.roll || String(idx + 1)).toString().trim().replace(/^0+/, '');
  const group = (s.group || '').toString().toLowerCase().trim().replace(/[\s_\-]+/g, '');
  const name = (s.name || '').toString().toLowerCase().trim().replace(/\s+/g, '');

  if (grade && roll) {
    // 🛡️ CRITICAL FIX: Include session AND group in dedupe key so different sessions (e.g. 2026 vs 2027)
    // and different departments (বিজ্ঞান, মানবিক, ব্যবসায় শিক্ষা) with identical rolls never collide or overwrite!
    return `${session}_${grade}_${group}_${section}_${roll}`;
  }
  return `${session}_${grade}_${group}_${name}_${idx}`;
};

const deduplicateStudentList = (list: Student[]): Student[] => {
  const uniqueMap = new Map<string, Student>();
  list.forEach((st, idx) => {
    const key = getStudentDedupeKey(st, idx);
    if (!uniqueMap.has(key)) {
      uniqueMap.set(key, {
        ...st,
        branch: st.branch || st.section || 'A',
        section: st.section || st.branch || 'A',
        religion: st.religion !== undefined ? st.religion : ''
      });
    } else {
      const existing = uniqueMap.get(key)!;
      uniqueMap.set(key, {
        ...existing,
        ...st,
        photo: st.photo || existing.photo || '',
        religion: (st.religion !== undefined && st.religion !== '') ? st.religion : (existing.religion || ''),
        branch: st.branch || existing.branch || 'A',
        section: st.section || existing.section || 'A'
      });
    }
  });
  return Array.from(uniqueMap.values());
};

const listeners: (() => void)[] = [];

// ⚡ Raw-string fingerprint in-memory cache:
// Eliminates repeated multi-MB JSON.parse + sortStudentsGroupAndRoll on main thread
// while instantly invalidating whenever sms_students changes (even from external localStorage writes).
let cachedStudentsRaw: string | null | undefined = undefined;
let cachedStudentsList: Student[] | null = null;

function invalidateStudentCache(): void {
  cachedStudentsRaw = undefined;
  cachedStudentsList = null;
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('storage', (e) => {
    if (!e || !('key' in e) || !(e as StorageEvent).key || (e as StorageEvent).key === 'sms_students' || (e as StorageEvent).key === 'sms_uploaded_students') {
      invalidateStudentCache();
    }
  });
}

export interface IssueStudentTcInput {
  tcDate?: string;
  tcCertificateId?: string;
  tcRefNo?: string;
  tcReason?: string;
  tcDestinationSchool?: string;
  issuedBy?: string;
}

const isTcStatusValue = (status?: string | null): boolean => {
  const s = String(status || '').trim().toLowerCase();
  return s === 'tc_issued' || s === 'transferred' || s === 'tc';
};

const isInactiveLifecycleValue = (status?: string | null): boolean => {
  const s = String(status || '').trim().toLowerCase();
  return (
    isTcStatusValue(s) ||
    s === 'inactive' ||
    s === 'left' ||
    s === 'dropout' ||
    s === 'archived'
  );
};

export const studentService = {
  // Single-source lifecycle helpers
  isTcStudent: (student?: Partial<Student> | null): boolean => {
    if (!student) return false;
    return isTcStatusValue(student.status);
  },

  isActiveStudent: (student?: Partial<Student> | null): boolean => {
    if (!student) return false;
    return !isInactiveLifecycleValue(student.status);
  },

  getActiveStudents: (): Student[] => {
    return studentService.getAllStudents().filter((s) => studentService.isActiveStudent(s));
  },

  getTcStudents: (): Student[] => {
    return studentService.getAllStudents().filter((s) => studentService.isTcStudent(s));
  },

  // Explicitly invalidate in-memory cache (useful for tests/external mutations)
  invalidateCache: invalidateStudentCache,

  // Notify subscribers and refresh cache when external sync (e.g. Firebase pull) writes sms_students
  notifyExternalUpdate: (): void => {
    invalidateStudentCache();
    studentService.getAllStudents();
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      try {
        window.dispatchEvent(new Event('storage'));
      } catch {
        // Ignore storage event dispatch errors
      }
    }
    listeners.forEach((fn) => fn());
  },

  // Get all active students from Central Storage (cached by raw localStorage string fingerprint)
  getAllStudents: (): Student[] => {
    if (typeof window === 'undefined') return [];

    const storedStudents = localStorage.getItem('sms_students');
    const storedUploaded = localStorage.getItem('sms_uploaded_students');

    if (!storedUploaded && cachedStudentsList !== null && storedStudents === cachedStudentsRaw) {
      return cachedStudentsList.slice();
    }

    let combined: Student[] = [];
    let hadUploaded = false;

    if (storedStudents) {
      try { combined = [...combined, ...JSON.parse(storedStudents)]; } catch (e) {}
    }
    if (storedUploaded) {
      try {
        const uploaded: Student[] = JSON.parse(storedUploaded);
        if (Array.isArray(uploaded) && uploaded.length > 0) {
          combined = [...combined, ...uploaded];
          hadUploaded = true;
        }
        localStorage.removeItem('sms_uploaded_students');
      } catch (e) {}
    }

    if (hadUploaded) {
      // Only write to localStorage when newly uploaded batch was merged
      const deduped = sortStudentsGroupAndRoll(deduplicateStudentList(combined), 'roll_asc');
      const serialized = JSON.stringify(deduped);
      localStorage.setItem('sms_students', serialized);
      cachedStudentsRaw = serialized;
      cachedStudentsList = deduped;
      return deduped.slice();
    }

    const sorted = sortStudentsGroupAndRoll(combined, 'roll_asc');
    cachedStudentsRaw = storedStudents;
    cachedStudentsList = sorted;
    return sorted.slice();
  },

  // Get filtered students for specific Grade, Section, Group & optional Session
  // By default EXCLUDES TC-issued / archived students so roll call, mark entry, promotion, etc. stay clean.
  getStudentsByFilter: (
    grade?: string,
    section?: string,
    group?: string,
    session?: string,
    options?: { includeTc?: boolean },
  ): Student[] => {
    const includeTc = options?.includeTc === true;
    const all = studentService.getAllStudents();
    const targetSessionToken = session && session !== 'all' ? normalizeSessionToken(session) : '';
    const gradeBnMap: Record<string, string> = {
      '6th': '৬ষ্ঠ শ্রেণি',
      '7th': '৭ম শ্রেণি',
      '8th': '৮ম শ্রেণি',
      '9th': '৯ম শ্রেণি',
      '10th': '১০ম শ্রেণি'
    };
    const targetGradeBn = grade ? (gradeBnMap[grade] || grade) : '';

    return all.filter(s => {
      if (!includeTc && !studentService.isActiveStudent(s)) return false;
      const sGrade = s.grade || s.gradeBn || '';
      const sSection = s.section || s.branch || '';
      const sGroup = s.group || '';

      const matchGrade = !grade || grade === 'all' || sGrade === grade || sGrade === targetGradeBn || sGrade.includes(grade) ||
        (grade === '6th' && (sGrade.includes('6') || sGrade.includes('Six') || sGrade.includes('৬'))) ||
        (grade === '7th' && (sGrade.includes('7') || sGrade.includes('Seven') || sGrade.includes('৭'))) ||
        (grade === '8th' && (sGrade.includes('8') || sGrade.includes('Eight') || sGrade.includes('৮'))) ||
        (grade === '9th' && (sGrade.includes('9') || sGrade.includes('Nine') || sGrade.includes('৯'))) ||
        (grade === '10th' && (sGrade.includes('10') || sGrade.includes('Ten') || sGrade.includes('১০')));

      const is9or10 = grade === '9th' || grade === '10th' || sGrade.includes('9') || sGrade.includes('10') || sGrade.includes('৯') || sGrade.includes('১০');

      let matchSection = true;
      if (section && section !== 'all') {
        const secLower = section.toLowerCase();
        const sSecLower = sSection.toLowerCase();
        const sGrpLower = sGroup.toLowerCase();

        if (is9or10) {
          if (secLower.includes('science') || secLower.includes('বিজ্ঞান') || secLower === 'a') {
            matchSection = sGrpLower.includes('বিজ্ঞান') || sGrpLower.includes('science') || sSecLower.includes('science') || sSecLower.includes('বিজ্ঞান') || sSecLower === 'a';
          } else if (secLower.includes('humanities') || secLower.includes('মানবিক') || secLower === 'b') {
            matchSection = sGrpLower.includes('মানবিক') || sGrpLower.includes('humanities') || sSecLower.includes('humanities') || sSecLower.includes('মানবিক') || sSecLower === 'b';
          } else if (secLower.includes('commerce') || secLower.includes('business') || secLower.includes('ব্যবসায়') || secLower === 'c') {
            matchSection = sGrpLower.includes('ব্যবসায়') || sGrpLower.includes('commerce') || sSecLower.includes('commerce') || sSecLower.includes('ব্যবসায়') || sSecLower === 'c';
          } else {
            matchSection = sSecLower.includes(secLower) || sSecLower === secLower;
          }
        } else {
          matchSection = sSecLower.includes(secLower) || sSecLower === secLower;
        }
      }

      let matchGroup = true;
      if (group && group !== 'all') {
        const grpLower = group.toLowerCase();
        const sGrpLower = sGroup.toLowerCase();
        
        if (grpLower.includes('science') || grpLower.includes('বিজ্ঞান')) {
          matchGroup = sGrpLower.includes('বিজ্ঞান') || sGrpLower.includes('science');
        } else if (grpLower.includes('humanities') || grpLower.includes('মানবিক') || grpLower.includes('arts')) {
          matchGroup = sGrpLower.includes('মানবিক') || sGrpLower.includes('humanities') || sGrpLower.includes('arts');
        } else if (grpLower.includes('commerce') || grpLower.includes('business') || grpLower.includes('ব্যবসায়')) {
          matchGroup = sGrpLower.includes('ব্যবসায়') || sGrpLower.includes('commerce') || sGrpLower.includes('business');
        } else {
          matchGroup = sGrpLower.includes(grpLower) || sGrpLower === grpLower;
        }
      }

      let matchSession = true;
      if (targetSessionToken) {
        const sSessionToken = normalizeSessionToken(s.session);
        // Treat blank legacy session values as belonging to the queried session only if none was assigned
        matchSession = !sSessionToken || sSessionToken === targetSessionToken;
      }

      return matchGrade && matchSection && matchGroup && matchSession;
    });
  },

  /**
   * Validates a student record and checks for duplicate roll in the same grade and section.
   */
  validateStudent: (student: Partial<Student>, excludeId?: string): { isValid: boolean; error?: string } => {
    if (!student.name || !student.name.trim()) {
      return { isValid: false, error: 'শিক্ষার্থীর নাম প্রদান করা আবশ্যক।' };
    }
    const roll = (student.roll || '').trim();
    if (!roll) {
      return { isValid: false, error: 'রোল নম্বর প্রদান করা আবশ্যক।' };
    }
    const grade = (student.grade || student.gradeBn || '6th').toString().toLowerCase().replace(/[^a-z0-9]/g, '');
    const section = (student.section || student.branch || 'a').toString().toLowerCase().trim();

    const all = studentService.getAllStudents();
    const isClass9or10 = grade.includes('9') || grade.includes('10') || grade.includes('nine') || grade.includes('ten');
    const checkGroup = (student.group || '').toString().toLowerCase().trim();
    const checkSessionToken = normalizeSessionToken(student.session) || '2026';

    const duplicate = all.find(s => {
      if (excludeId && s.id === excludeId) return false;
      // Allow a new admission or promotion to reuse a roll number freed by a TC-issued student
      if (studentService.isTcStudent(s)) return false;
      const sSessionToken = normalizeSessionToken(s.session) || '2026';
      if (sSessionToken !== checkSessionToken) return false;

      const sGrade = (s.grade || s.gradeBn || '6th').toString().toLowerCase().replace(/[^a-z0-9]/g, '');
      const sSection = (s.section || s.branch || 'a').toString().toLowerCase().trim();
      const sGroup = (s.group || '').toString().toLowerCase().trim();
      const sRoll = (s.roll || '').trim().replace(/^0+/, '');
      const checkRoll = roll.replace(/^0+/, '');

      if (isClass9or10) {
        // For Class 9 and 10, identical rolls in different groups (Science, Humanities, Business, General) are valid!
        return sGrade === grade && sSection === section && sGroup === checkGroup && sRoll === checkRoll;
      }
      return sGrade === grade && sSection === section && sRoll === checkRoll;
    });

    if (duplicate) {
      return {
        isValid: false,
        error: `শিক্ষাবর্ষ ${student.session || '২০২৬'}-এ শ্রেণি ${student.grade || '৬ষ্ঠ'}, শাখা ${student.section || 'A'} ${isClass9or10 ? `(${student.group || 'সাধারণ'})` : ''} এ ইতিমধ্যে রোল ${roll} বিশিষ্ট শিক্ষার্থী (${duplicate.name}) বিদ্যমান!`
      };
    }

    return { isValid: true };
  },

  // Save/Add single student
  addStudent: (data: Partial<Student>): Student => {
    const all = studentService.getAllStudents();
    const rawAny = data as Record<string, any>;
    const normalizedAny: Record<string, any> = { ...rawAny };
    if (rawAny.fatherOccupation && !normalizedAny.fatherOcc) {
      normalizedAny.fatherOcc = String(rawAny.fatherOccupation);
    }
    if (rawAny.motherOccupation && !normalizedAny.motherOcc) {
      normalizedAny.motherOcc = String(rawAny.motherOccupation);
    }
    delete normalizedAny.fatherOccupation;
    delete normalizedAny.motherOccupation;
    const normalizedData = normalizedAny as Partial<Student>;

    const assignedUid =
      normalizeStudentUid(data.studentUid) ||
      generateNextStudentUid({
        session: data.session || '২০২৬',
        grade: data.grade || '6th',
        roll: data.roll || '01',
        existingUids: all.map((s) => s.studentUid || '').filter(Boolean),
      });

    const newStudent: Student = {
      ...normalizedData,
      id: data.id || `STD-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`,
      studentUid: assignedUid,
      name: data.name || 'নতুন শিক্ষার্থী',
      roll: data.roll || '01',
      grade: data.grade || '6th',
      section: data.section || data.branch || 'A',
      branch: data.branch || data.section || 'A',
      group: data.group || 'সাধারণ',
      optionalSubject: data.optionalSubject || 'কৃষি শিক্ষা',
      guardian: data.guardian || data.fatherName || '',
      fatherName: data.fatherName || data.guardian || '',
      fatherNid: data.fatherNid || '',
      motherName: data.motherName || '',
      motherNid: data.motherNid || '',
      mobile: data.mobile || '',
      attendance: data.attendance || 0,
      gpa: data.gpa || '',
      birthRegNo: data.birthRegNo || '',
      registrationNo: data.registrationNo || '',
      dob: data.dob || '',
      gender: data.gender || 'পুরুষ',
      religion: data.religion || 'ইসলাম',
      bloodGroup: data.bloodGroup || 'A+',
      currentAddress:
        data.currentAddress ||
        formatStructuredAddress({
          village: data.village,
          postOffice: data.postOffice,
          upazila: data.upazila,
          district: data.district,
        }),
      permanentAddress:
        data.permanentAddress ||
        formatStructuredAddress({
          village: data.permanentVillage ?? data.village,
          postOffice: data.permanentPostOffice ?? data.postOffice,
          upazila: data.permanentUpazila ?? data.upazila,
          district: data.permanentDistrict ?? data.district,
        }) ||
        data.currentAddress ||
        '',
      village: data.village?.trim() ?? '',
      postOffice: data.postOffice?.trim() ?? '',
      upazila: data.upazila?.trim() ?? '',
      district: data.district?.trim() ?? '',
      permanentVillage: data.permanentVillage?.trim() ?? '',
      permanentPostOffice: data.permanentPostOffice?.trim() ?? '',
      permanentUpazila: data.permanentUpazila?.trim() ?? '',
      permanentDistrict: data.permanentDistrict?.trim() ?? '',
      photo: data.photo || '',
      session: data.session || '২০২৬',
      remarks: data.remarks || '',
      isStipend: data.isStipend || false,
      stipendCategory: data.stipendCategory,
      stipendStatus: data.stipendStatus
    };

    const updated = sortStudentsGroupAndRoll(deduplicateStudentList([newStudent, ...all]), 'roll_asc');
    if (typeof window !== 'undefined') {
      localStorage.setItem('sms_students', JSON.stringify(updated));
      window.dispatchEvent(new Event('storage'));
      syncQueueService.enqueue('student', newStudent.id, 'CREATE', newStudent).catch(() => {});
      // ☁️ Auto-sync to Firebase Cloud Firestore
      import('./firebaseSyncService').then(({ firebaseSyncService }) => {
        firebaseSyncService.syncStudent(newStudent).catch(() => {});
      }).catch(() => {});
    }
    listeners.forEach((fn) => fn());
    return newStudent;
  },

  // Update existing student
  updateStudent: (student: Student): boolean => {
    if (typeof window === 'undefined') return false;
    const all = studentService.getAllStudents();
    const index = all.findIndex(
      (s) =>
        s.id === student.id ||
        (student.roll &&
          s.roll === student.roll &&
          s.grade === student.grade &&
          (s.group || '') === (student.group || '') &&
          (s.section || '') === (student.section || ''))
    );
    let updated: Student[];
    let syncedStudent: Student = student;
    if (index !== -1) {
      updated = [...all];
      syncedStudent = {
        ...all[index],
        ...student,
        photo: student.photo !== undefined ? student.photo : all[index].photo
      };
      updated[index] = syncedStudent;
      updated = sortStudentsGroupAndRoll(updated, 'roll_asc');
    } else {
      updated = sortStudentsGroupAndRoll(deduplicateStudentList([student, ...all]), 'roll_asc');
    }
    try {
      localStorage.setItem('sms_students', JSON.stringify(updated));
      if (syncedStudent.photo) {
        const pSaved = localStorage.getItem('sms_student_photos');
        const pMap = pSaved ? JSON.parse(pSaved) : {};
        if (syncedStudent.id) pMap[syncedStudent.id] = syncedStudent.photo;
        if (syncedStudent.roll) {
          pMap[syncedStudent.roll] = syncedStudent.photo;
          const g = (syncedStudent.grade || syncedStudent.gradeBn || '').toLowerCase().replace(/[^a-z0-9]/g, '');
          if (g) pMap[`${g}_${syncedStudent.roll}`] = syncedStudent.photo;
        }
        localStorage.setItem('sms_student_photos', JSON.stringify(pMap));
      }
      syncQueueService.enqueue('student', syncedStudent.id, 'UPDATE', syncedStudent).catch(() => {});
      // ☁️ Auto-sync to Firebase Cloud Firestore
      import('./firebaseSyncService').then(({ firebaseSyncService }) => {
        firebaseSyncService.syncStudent(syncedStudent).catch(() => {});
      }).catch(() => {});
    } catch (e) {
      console.error('Storage error in updateStudent:', e);
    }
    window.dispatchEvent(new Event('storage'));
    listeners.forEach((fn) => fn());
    return true;
  },

  // Save/Update student photo directly (bidirectionally linked with Admit Card)
  saveStudentPhoto: (studentId: string, photoDataUrl: string): boolean => {
    if (typeof window === 'undefined' || !studentId) return false;
    const all = studentService.getAllStudents();
    let index = all.findIndex((s) => s.id === studentId);
    if (index === -1) {
      index = all.findIndex((s) => s.roll === studentId);
    }
    if (index !== -1) {
      all[index] = { ...all[index], photo: photoDataUrl };
      try {
        localStorage.setItem('sms_students', JSON.stringify(all));
      } catch (e) {
        console.error('Storage error in saveStudentPhoto:', e);
      }
    }

    try {
      const pSaved = localStorage.getItem('sms_student_photos');
      const pMap = pSaved ? JSON.parse(pSaved) : {};
      pMap[studentId] = photoDataUrl;
      if (index !== -1) {
        const found = all[index];
        if (found.id) pMap[found.id] = photoDataUrl;
        if (found.roll) {
          pMap[found.roll] = photoDataUrl;
          const g = (found.grade || found.gradeBn || '').toLowerCase().replace(/[^a-z0-9]/g, '');
          if (g) pMap[`${g}_${found.roll}`] = photoDataUrl;
        }
      }
      localStorage.setItem('sms_student_photos', JSON.stringify(pMap));
    } catch (e) {}

    window.dispatchEvent(new Event('storage'));
    listeners.forEach((fn) => fn());
    if (index !== -1) {
      const updatedTarget = all[index];
      import('./firebaseSyncService').then(({ firebaseSyncService }) => {
        firebaseSyncService.syncStudent(updatedTarget).catch(() => {});
      }).catch(() => {});
    }
    return true;
  },

  // Update only basic demographic info (for Class Teachers with limited edit rights)
  updateStudentBasicInfo: (
    studentId: string,
    basicInfo: {
      name?: string;
      guardian?: string;
      fatherName?: string;
      motherName?: string;
      mobile?: string;
      dob?: string;
      gender?: string;
      religion?: string;
      bloodGroup?: string;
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
      remarks?: string;
    },
    modifiedBy: string = 'শ্রেণি শিক্ষক'
  ): { success: boolean; message: string; student?: Student } => {
    if (typeof window === 'undefined') return { success: false, message: 'ব্রাউজার অনুপস্থিত' };
    const all = studentService.getAllStudents();
    const index = all.findIndex((s) => s.id === studentId);
    if (index === -1) {
      return { success: false, message: 'শিক্ষার্থী পাওয়া যায়নি!' };
    }

    const current = all[index];
    // Strictly preserve academic fields: grade, roll, section, session, stipend, marks, etc.
    const updatedStudent: Student = {
      ...current,
      name: basicInfo.name !== undefined ? basicInfo.name.trim() : current.name,
      guardian: basicInfo.guardian !== undefined ? basicInfo.guardian.trim() : current.guardian,
      fatherName: basicInfo.fatherName !== undefined ? basicInfo.fatherName.trim() : current.fatherName,
      motherName: basicInfo.motherName !== undefined ? basicInfo.motherName.trim() : current.motherName,
      mobile: basicInfo.mobile !== undefined ? basicInfo.mobile.trim() : current.mobile,
      dob: basicInfo.dob !== undefined ? basicInfo.dob : current.dob,
      gender: basicInfo.gender !== undefined ? basicInfo.gender : current.gender,
      religion: basicInfo.religion !== undefined ? basicInfo.religion : current.religion,
      bloodGroup: basicInfo.bloodGroup !== undefined ? basicInfo.bloodGroup : current.bloodGroup,
      currentAddress:
        basicInfo.currentAddress !== undefined
          ? basicInfo.currentAddress.trim()
          : (basicInfo.village !== undefined ||
              basicInfo.postOffice !== undefined ||
              basicInfo.upazila !== undefined ||
              basicInfo.district !== undefined)
          ? formatStructuredAddress({
              village: basicInfo.village ?? current.village,
              postOffice: basicInfo.postOffice ?? current.postOffice,
              upazila: basicInfo.upazila ?? current.upazila,
              district: basicInfo.district ?? current.district,
            })
          : current.currentAddress,
      permanentAddress:
        basicInfo.permanentAddress !== undefined
          ? basicInfo.permanentAddress.trim()
          : (basicInfo.permanentVillage !== undefined ||
              basicInfo.permanentPostOffice !== undefined ||
              basicInfo.permanentUpazila !== undefined ||
              basicInfo.permanentDistrict !== undefined)
          ? formatStructuredAddress({
              village: basicInfo.permanentVillage ?? current.permanentVillage,
              postOffice: basicInfo.permanentPostOffice ?? current.permanentPostOffice,
              upazila: basicInfo.permanentUpazila ?? current.permanentUpazila,
              district: basicInfo.permanentDistrict ?? current.permanentDistrict,
            })
          : current.permanentAddress,
      village: basicInfo.village !== undefined ? basicInfo.village.trim() : current.village,
      postOffice: basicInfo.postOffice !== undefined ? basicInfo.postOffice.trim() : current.postOffice,
      upazila: basicInfo.upazila !== undefined ? basicInfo.upazila.trim() : current.upazila,
      district: basicInfo.district !== undefined ? basicInfo.district.trim() : current.district,
      permanentVillage:
        basicInfo.permanentVillage !== undefined
          ? basicInfo.permanentVillage.trim()
          : current.permanentVillage,
      permanentPostOffice:
        basicInfo.permanentPostOffice !== undefined
          ? basicInfo.permanentPostOffice.trim()
          : current.permanentPostOffice,
      permanentUpazila:
        basicInfo.permanentUpazila !== undefined
          ? basicInfo.permanentUpazila.trim()
          : current.permanentUpazila,
      permanentDistrict:
        basicInfo.permanentDistrict !== undefined
          ? basicInfo.permanentDistrict.trim()
          : current.permanentDistrict,
      photo: basicInfo.photo !== undefined ? basicInfo.photo : current.photo,
      remarks: basicInfo.remarks !== undefined ? basicInfo.remarks.trim() : current.remarks,
    };

    all[index] = updatedStudent;
    localStorage.setItem('sms_students', JSON.stringify(all));
    syncQueueService.enqueue('student', updatedStudent.id, 'UPDATE', updatedStudent).catch(() => {});

    auditTrailService.addLog({
      action: 'UPDATE_STUDENT_BASIC_PROFILE',
      category: 'STUDENT',
      details: `শিক্ষার্থী '${updatedStudent.name}' (রোল: ${updatedStudent.roll}, শ্রেণি: ${updatedStudent.grade}) এর মৌলিক প্রোফাইল তথ্য এডিট করা হয়েছে`,
      performedBy: modifiedBy,
      status: 'SUCCESS'
    });

    window.dispatchEvent(new Event('storage'));
    listeners.forEach((fn) => fn());
    import('./firebaseSyncService').then(({ firebaseSyncService }) => {
      firebaseSyncService.syncStudent(updatedStudent).catch(() => {});
    }).catch(() => {});
    return { success: true, message: 'শিক্ষার্থীর মৌলিক তথ্য সফলভাবে আপডেট করা হয়েছে!', student: updatedStudent };
  },

  // Find student by permanent unique ID (`studentUid`, e.g. `2606001`)
  findStudentByUid: (rawUid: string): Student | undefined => {
    const clean = normalizeStudentUid(rawUid);
    if (!clean) return undefined;
    return studentService.getAllStudents().find(
      (s) => normalizeStudentUid(s.studentUid) === clean,
    );
  },

  // Bulk apply collision-free `studentUid` assignments (never modifies internal `id` or `roll`)
  applyStudentUidBackfill: (
    assignments: Array<{ id: string; studentUid: string }>,
  ): { updatedCount: number; updatedStudents: Student[] } => {
    if (typeof window === 'undefined' || assignments.length === 0) {
      return { updatedCount: 0, updatedStudents: [] };
    }
    const map = new Map<string, string>();
    for (const a of assignments) {
      const cleanUid = normalizeStudentUid(a.studentUid);
      if (a.id && cleanUid) map.set(a.id, cleanUid);
    }
    const all = studentService.getAllStudents();
    let updatedCount = 0;
    const updatedStudents: Student[] = [];
    const nextList = all.map((st) => {
      const nextUid = map.get(st.id);
      if (nextUid && !st.studentUid) {
        updatedCount += 1;
        const patched = { ...st, studentUid: nextUid };
        updatedStudents.push(patched);
        return patched;
      }
      return st;
    });
    if (updatedCount > 0) {
      markStudentIdsPendingSyncSync(updatedStudents.map((s) => s.id));
      localStorage.setItem('sms_students', JSON.stringify(nextList));
      window.dispatchEvent(new Event('storage'));
      for (const st of updatedStudents) {
        syncQueueService.enqueue('student', st.id, 'UPDATE', st).catch(() => {});
      }
      listeners.forEach((fn) => fn());
    }
    return { updatedCount, updatedStudents };
  },

  // Delete student by ID
  deleteStudent: (studentId: string): boolean => {
    if (typeof window === 'undefined') return false;
    const all = studentService.getAllStudents();
    const filtered = all.filter((s) => s.id !== studentId);
    localStorage.setItem('sms_students', JSON.stringify(filtered));
    window.dispatchEvent(new Event('storage'));
    listeners.forEach((fn) => fn());
    syncQueueService.enqueue('student', studentId, 'DELETE', { id: studentId }).catch(() => {});
    // ☁️ Auto-delete from Firebase Cloud Firestore
    import('./firebaseSyncService').then(({ firebaseSyncService }) => {
      firebaseSyncService.deleteStudent(studentId).catch(() => {});
    }).catch(() => {});
    return true;
  },

  // Save Bulk Imported Students
  saveBulkStudents: (importedList: Student[], replaceExisting: boolean = false): void => {
    if (typeof window === 'undefined') return;
    localStorage.removeItem('sms_uploaded_students');

    const existing = replaceExisting ? [] : studentService.getAllStudents();
    const merged = deduplicateStudentList([...importedList, ...existing]);

    localStorage.setItem('sms_students', JSON.stringify(merged));
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      try { window.dispatchEvent(new Event('storage')); } catch (e) {}
    }
    listeners.forEach((fn) => fn());
    importedList.forEach(st => {
      syncQueueService.enqueue('student', st.id, 'CREATE', st).catch(() => {});
    });

    // ☁️ CRITICAL: Automatically upload entire student list to Google Cloud Firestore
    import('./firebaseSyncService').then(({ firebaseSyncService }) => {
      firebaseSyncService.uploadAllToCloud().catch((err) => {
        console.warn('[studentService.saveBulkStudents] Firebase auto-sync deferred:', err);
      });
    }).catch(() => {});
  },

  // Delete all students completely from the system & sync
  clearAllStudents: (performedBy: string = 'অ্যাডমিন'): { success: boolean; message: string; count: number } => {
    if (typeof window === 'undefined') return { success: false, message: 'Browser missing', count: 0 };
    const all = studentService.getAllStudents();
    const count = all.length;
    localStorage.setItem('sms_students', JSON.stringify([]));
    localStorage.removeItem('sms_uploaded_students');
    localStorage.removeItem('students');
    localStorage.setItem('sms_student_photos', JSON.stringify({}));
    localStorage.setItem('sms_online_applications', JSON.stringify([]));
    localStorage.setItem('sms_promotion_history', JSON.stringify([]));
    localStorage.setItem('sms_stipend_students', JSON.stringify([]));
    localStorage.setItem('sms_ssc_transcripts', JSON.stringify([]));
    localStorage.setItem('sms_ssc_testimonials', JSON.stringify([]));

    // Clear marks and attendance for students
    const allKeys = Object.keys(localStorage);
    allKeys.forEach((key) => {
      if (key.startsWith('sms_marks_') || key.startsWith('sms_attendance_') || key.startsWith('sms_marksheet_')) {
        localStorage.removeItem(key);
      }
    });

    localStorage.setItem('sms_demo_cleared', 'true');
    window.dispatchEvent(new Event('storage'));
    listeners.forEach((fn) => fn());

    auditTrailService.addLog({
      action: 'CLEAR_ALL_STUDENTS',
      category: 'Student',
      details: `সকল শিক্ষার্থীর তথ্য (${count} জন) সিস্টেম থেকে সফলভাবে মুছে ফ্রেশ করা হয়েছে`,
      performedBy: performedBy,
      status: 'SUCCESS'
    });

    return { success: true, message: `সকল শিক্ষার্থীর তথ্য (${count} জন) সফলভাবে মুছে ফেলা হয়েছে!`, count };
  },

  // Clear All Demo/Real Data & Reset DB completely (Synchronized across all system layers)
  clearAllDemoData: (comment?: string, performedBy?: string): SystemPurgeReport => {
    const report = systemResetService.purgeAllSystemData(comment, performedBy);
    listeners.forEach((fn) => fn());
    return report;
  },

  // Restore Default Demo Data (explicit admin action only)
  restoreDemoData: (): void => {
    if (typeof window === 'undefined') return;
    localStorage.removeItem('sms_demo_cleared');
    localStorage.removeItem('sms_students');
    localStorage.removeItem('sms_uploaded_students');
    localStorage.removeItem('school_ledger_records');
    localStorage.removeItem('sms_student_fee_ledgers');
    localStorage.removeItem('sms_payment_history');
    localStorage.removeItem('sms_vouchers_ledger');
    localStorage.removeItem('sms_payroll_records');
    localStorage.removeItem('sms_expense_records');
    localStorage.removeItem('sms_fee_invoices');
    localStorage.removeItem('sms_waivers');
    localStorage.removeItem('sms_refunds');
    window.dispatchEvent(new Event('storage'));
    listeners.forEach((fn) => fn());
  },

  // Bulk promote students to new grade/session (with optional merit-based roll overrides, promotion metadata & prev* rollback backup)
  promoteStudents: (
    studentIds: string[],
    targetGrade: string,
    targetSession: string = '২০২৭',
    groupOverride?: string,
    rollOverrides?: Record<string, string>,
    extraOverrides?: Record<string, { section?: string; group?: string }>,
    promotionMeta?: PromotionMetadataInput,
    options?: { skipAutoCloudSync?: boolean },
  ): {
    success: boolean;
    message: string;
    count: number;
    rollbackSnapshots: PromotionRollbackSnapshot[];
    changedStudents: Student[];
  } => {
    if (typeof window === 'undefined') {
      return {
        success: false,
        message: 'Browser environment missing',
        count: 0,
        rollbackSnapshots: [],
        changedStudents: [],
      };
    }

    const all = studentService.getAllStudents();
    let updatedCount = 0;
    const rollbackSnapshots: PromotionRollbackSnapshot[] = [];
    const effectiveType = promotionMeta?.promotionType || 'regular';
    const effectivePromotedAt = promotionMeta?.promotedAt || new Date().toLocaleString('bn-BD');
    const cleanReason = promotionMeta?.promotionReason?.trim();
    const cleanRefNo = promotionMeta?.promotionRefNo?.trim();
    const cleanApprovedBy = promotionMeta?.promotionApprovedBy?.trim();

    const changedStudents: Student[] = [];
    const updatedStudents = all.map(st => {
      if (studentIds.includes(st.id)) {
        updatedCount++;
        const currentSection = st.section || st.branch || 'A';
        const currentGroup = st.group || 'সাধারণ';
        const currentSession = st.session || '২০২৬';
        rollbackSnapshots.push({
          studentId: st.id,
          grade: st.grade,
          gradeBn: st.gradeBn,
          roll: st.roll,
          section: currentSection,
          branch: st.branch || currentSection,
          group: currentGroup,
          session: currentSession,
          optionalSubject: st.optionalSubject,
          prevRoll: st.prevRoll,
          prevGrade: st.prevGrade,
          prevSection: st.prevSection,
          prevGroup: st.prevGroup,
          prevSession: st.prevSession,
          prevPromotionType: st.promotionType,
          prevPromotionReason: st.promotionReason,
          prevPromotionRefNo: st.promotionRefNo,
          prevPromotionApprovedBy: st.promotionApprovedBy,
          prevPromotedAt: st.promotedAt,
        });

        const nextRoll = rollOverrides?.[st.id];
        const nextSection = extraOverrides?.[st.id]?.section || currentSection;
        const nextGroup = groupOverride || extraOverrides?.[st.id]?.group || currentGroup;
        const nextStudent: Student = {
          ...st,
          prevGrade: st.grade,
          prevRoll: st.roll,
          prevSection: currentSection,
          prevGroup: currentGroup,
          prevSession: currentSession,
          grade: targetGrade,
          gradeBn: resolveGradeBnForKey(targetGrade, st.gradeBn),
          session: targetSession,
          section: nextSection,
          branch: nextSection,
          group: nextGroup,
          promotionType: effectiveType,
          promotedAt: effectivePromotedAt,
          ...(nextRoll ? { roll: nextRoll } : {}),
        };

        if (cleanReason) nextStudent.promotionReason = cleanReason;
        else delete nextStudent.promotionReason;

        if (cleanRefNo) nextStudent.promotionRefNo = cleanRefNo;
        else delete nextStudent.promotionRefNo;

        if (cleanApprovedBy) nextStudent.promotionApprovedBy = cleanApprovedBy;
        else delete nextStudent.promotionApprovedBy;

        changedStudents.push(nextStudent);
        return nextStudent;
      }
      // Stamp explicit '২০২৬' on any legacy blank-session unpromoted student so 2027 filters never mix cohorts
      if (!st.session || !st.session.trim()) {
        const stamped = { ...st, session: '২০২৬' };
        changedStudents.push(stamped);
        return stamped;
      }
      return st;
    });

    markStudentIdsPendingSyncSync(changedStudents.map((s) => s.id));
    ensureTargetSessionRegistered(targetSession);
    localStorage.setItem('sms_students', JSON.stringify(updatedStudents));
    invalidateStudentCache();
    window.dispatchEvent(new Event('storage'));
    listeners.forEach((fn) => fn());
    if (changedStudents.length > 0 && !options?.skipAutoCloudSync) {
      import('./firebaseSyncService').then(({ firebaseSyncService }) => {
        firebaseSyncService.syncStudentsBatchToCloud(changedStudents).catch(() => {});
        firebaseSyncService.syncAcademicSessionsToCloud?.().catch(() => {});
      }).catch(() => {});
    }

    return {
      success: true,
      message: `${updatedCount} জন শিক্ষার্থীকে সফলভাবে ${targetGrade} (সেশন ${targetSession}) এ প্রমোশন দেওয়া হয়েছে!`,
      count: updatedCount,
      rollbackSnapshots,
      changedStudents,
    };
  },

  // Re-admit failed/uncertain students into the SAME class for the new targetSession (at auto-roll N+1), keeping studentUid immutable
  reAdmitStudentsInSameClass: (
    studentIds: string[],
    targetSession: string = '২০২৭',
    rollOverrides?: Record<string, string>,
    promotionMeta?: PromotionMetadataInput,
    extraOverrides?: Record<string, { section?: string; group?: string }>,
    options?: { skipAutoCloudSync?: boolean },
  ): {
    success: boolean;
    message: string;
    count: number;
    rollbackSnapshots: PromotionRollbackSnapshot[];
    changedStudents: Student[];
  } => {
    if (typeof window === 'undefined') {
      return {
        success: false,
        message: 'Browser environment missing',
        count: 0,
        rollbackSnapshots: [],
        changedStudents: [],
      };
    }
    const all = studentService.getAllStudents();
    let updatedCount = 0;
    const rollbackSnapshots: PromotionRollbackSnapshot[] = [];
    const effectiveType = promotionMeta?.promotionType || 'repeat_same_class';
    const effectivePromotedAt = promotionMeta?.promotedAt || new Date().toLocaleString('bn-BD');
    const cleanReason = promotionMeta?.promotionReason?.trim();
    const cleanRefNo = promotionMeta?.promotionRefNo?.trim();
    const cleanApprovedBy = promotionMeta?.promotionApprovedBy?.trim();

    const changedStudents: Student[] = [];
    const updatedStudents = all.map((st) => {
      if (studentIds.includes(st.id)) {
        updatedCount++;
        const currentSection = st.section || st.branch || 'A';
        const currentGroup = st.group || 'সাধারণ';
        const currentSession = st.session || '২০২৬';
        rollbackSnapshots.push({
          studentId: st.id,
          grade: st.grade,
          gradeBn: st.gradeBn,
          roll: st.roll,
          section: currentSection,
          branch: st.branch || currentSection,
          group: currentGroup,
          session: currentSession,
          optionalSubject: st.optionalSubject,
          prevRoll: st.prevRoll,
          prevGrade: st.prevGrade,
          prevSection: st.prevSection,
          prevGroup: st.prevGroup,
          prevSession: st.prevSession,
          prevPromotionType: st.promotionType,
          prevPromotionReason: st.promotionReason,
          prevPromotionRefNo: st.promotionRefNo,
          prevPromotionApprovedBy: st.promotionApprovedBy,
          prevPromotedAt: st.promotedAt,
        });

        const nextRoll = rollOverrides?.[st.id];
        const nextSection = extraOverrides?.[st.id]?.section || currentSection;
        const nextGroup = extraOverrides?.[st.id]?.group || currentGroup;
        const nextStudent: Student = {
          ...st,
          gradeBn: resolveGradeBnForKey(st.grade, st.gradeBn),
          prevGrade: st.grade,
          prevRoll: st.roll,
          prevSection: currentSection,
          prevGroup: currentGroup,
          prevSession: currentSession,
          section: nextSection,
          branch: nextSection,
          group: nextGroup,
          session: targetSession,
          promotionType: effectiveType,
          promotedAt: effectivePromotedAt,
          ...(nextRoll ? { roll: nextRoll } : {}),
        };
        if (cleanReason) nextStudent.promotionReason = cleanReason;
        else delete nextStudent.promotionReason;
        if (cleanRefNo) nextStudent.promotionRefNo = cleanRefNo;
        else delete nextStudent.promotionRefNo;
        if (cleanApprovedBy) nextStudent.promotionApprovedBy = cleanApprovedBy;
        else delete nextStudent.promotionApprovedBy;
        changedStudents.push(nextStudent);
        return nextStudent;
      }
      if (!st.session || !st.session.trim()) {
        const stamped = { ...st, session: '২০২৬' };
        changedStudents.push(stamped);
        return stamped;
      }
      return st;
    });

    markStudentIdsPendingSyncSync(changedStudents.map((s) => s.id));
    ensureTargetSessionRegistered(targetSession);
    localStorage.setItem('sms_students', JSON.stringify(updatedStudents));
    invalidateStudentCache();
    window.dispatchEvent(new Event('storage'));
    listeners.forEach((fn) => fn());
    if (changedStudents.length > 0 && !options?.skipAutoCloudSync) {
      import('./firebaseSyncService').then(({ firebaseSyncService }) => {
        firebaseSyncService.syncStudentsBatchToCloud(changedStudents).catch(() => {});
        firebaseSyncService.syncAcademicSessionsToCloud?.().catch(() => {});
      }).catch(() => {});
    }

    return {
      success: true,
      message: `${updatedCount} জন শিক্ষার্থীকে একই শ্রেণিতে (সেশন ${targetSession}) সফলভাবে পুনঃভর্তি ও রোল বরাদ্দ করা হয়েছে!`,
      count: updatedCount,
      rollbackSnapshots,
      changedStudents,
    };
  },

  // Batch split 9th-grade 'সাধারণ' students into বিজ্ঞান / মানবিক / ব্যবসায় শিক্ষা with auto-sequenced rolls while preserving studentUid
  assignDepartmentSplitBatch: (
    entries: Array<{
      studentId: string;
      newGroup: string;
      newRoll: string;
      newSection?: string;
      optionalSubject?: string;
    }>,
    session: string = '২০২৭',
    promotionMeta?: PromotionMetadataInput,
  ): {
    success: boolean;
    message: string;
    count: number;
    rollbackSnapshots: PromotionRollbackSnapshot[];
    changedStudents: Student[];
  } => {
    if (typeof window === 'undefined') {
      return {
        success: false,
        message: 'Browser environment missing',
        count: 0,
        rollbackSnapshots: [],
        changedStudents: [],
      };
    }
    const entryMap = new Map(entries.map((e) => [e.studentId, e]));
    if (entryMap.size === 0) {
      return {
        success: false,
        message: 'বিভাগ বিভাজনের জন্য কোনো শিক্ষার্থী নির্বাচন করা হয়নি।',
        count: 0,
        rollbackSnapshots: [],
        changedStudents: [],
      };
    }

    const all = studentService.getAllStudents();
    let updatedCount = 0;
    const rollbackSnapshots: PromotionRollbackSnapshot[] = [];
    const effectivePromotedAt = promotionMeta?.promotedAt || new Date().toLocaleString('bn-BD');
    const cleanReason = promotionMeta?.promotionReason?.trim();

    const changedStudents: Student[] = [];
    const updatedStudents = all.map((st) => {
      const entry = entryMap.get(st.id);
      if (!entry) return st;

      updatedCount++;
      const currentSection = st.section || st.branch || 'A';
      const currentGroup = st.group || 'সাধারণ';
      const currentSession = st.session || session;
      rollbackSnapshots.push({
        studentId: st.id,
        grade: st.grade,
        gradeBn: st.gradeBn,
        roll: st.roll,
        section: currentSection,
        branch: st.branch || currentSection,
        group: currentGroup,
        session: currentSession,
        optionalSubject: st.optionalSubject,
        prevRoll: st.prevRoll,
        prevGrade: st.prevGrade,
        prevSection: st.prevSection,
        prevGroup: st.prevGroup,
        prevSession: st.prevSession,
        prevPromotionType: st.promotionType,
        prevPromotionReason: st.promotionReason,
        prevPromotionRefNo: st.promotionRefNo,
        prevPromotionApprovedBy: st.promotionApprovedBy,
        prevPromotedAt: st.promotedAt,
      });

      const nextSection = entry.newSection || currentSection;
      const nextStudent: Student = {
        ...st,
        gradeBn: resolveGradeBnForKey(st.grade, st.gradeBn),
        prevRoll: st.roll,
        prevGroup: currentGroup,
        group: entry.newGroup,
        roll: entry.newRoll || st.roll,
        section: nextSection,
        branch: nextSection,
        session: currentSession,
        optionalSubject: entry.optionalSubject || st.optionalSubject,
        promotionType: promotionMeta?.promotionType || 'group_split',
        promotedAt: effectivePromotedAt,
      };
      if (cleanReason) nextStudent.promotionReason = cleanReason;
      changedStudents.push(nextStudent);
      return nextStudent;
    });

    markStudentIdsPendingSyncSync(changedStudents.map((s) => s.id));
    localStorage.setItem('sms_students', JSON.stringify(updatedStudents));
    invalidateStudentCache();
    window.dispatchEvent(new Event('storage'));
    listeners.forEach((fn) => fn());
    if (changedStudents.length > 0) {
      import('./firebaseSyncService').then(({ firebaseSyncService }) => {
        firebaseSyncService.syncStudentsBatchToCloud(changedStudents).catch(() => {});
      }).catch(() => {});
    }

    return {
      success: true,
      message: `${updatedCount} জন ৯ম শ্রেণির শিক্ষার্থীর বিভাগ ও ক্রমিক রোল সফলভাবে নির্ধারণ করা হয়েছে!`,
      count: updatedCount,
      rollbackSnapshots,
      changedStudents,
    };
  },

  // Restore students back to their exact pre-promotion state using captured batch snapshots
  rollbackPromotionBatch: (
    snapshots: PromotionRollbackSnapshot[]
  ): { success: boolean; message: string; count: number } => {
    if (typeof window === 'undefined') {
      return { success: false, message: 'Browser environment missing', count: 0 };
    }
    if (!Array.isArray(snapshots) || snapshots.length === 0) {
      return { success: false, message: 'পূর্বাবস্থায় ফেরানোর মতো কোনো স্ন্যাপশট পাওয়া যায়নি।', count: 0 };
    }

    const snapMap = new Map<string, PromotionRollbackSnapshot>();
    snapshots.forEach((snap) => {
      if (snap && snap.studentId) snapMap.set(snap.studentId, snap);
    });

    const all = studentService.getAllStudents();
    let restoredCount = 0;

    const restoredStudentsBatch: Student[] = [];
    const updatedStudents = all.map((st) => {
      const snap = snapMap.get(st.id);
      if (!snap) return st;
      restoredCount++;
      const restored: Student = {
        ...st,
        grade: snap.grade,
        gradeBn: snap.gradeBn ?? resolveGradeBnForKey(snap.grade, st.gradeBn),
        roll: snap.roll,
        section: snap.section || st.section || 'A',
        branch: snap.branch || snap.section || st.branch || 'A',
        group: snap.group || st.group || 'সাধারণ',
        session: snap.session || '২০২৬',
      };
      if (snap.optionalSubject !== undefined) restored.optionalSubject = snap.optionalSubject;
      if (snap.prevRoll !== undefined) restored.prevRoll = snap.prevRoll;
      else delete restored.prevRoll;

      if (snap.prevGrade !== undefined) restored.prevGrade = snap.prevGrade;
      else delete restored.prevGrade;

      if (snap.prevSection !== undefined) restored.prevSection = snap.prevSection;
      else delete restored.prevSection;

      if (snap.prevGroup !== undefined) restored.prevGroup = snap.prevGroup;
      else delete restored.prevGroup;

      if (snap.prevSession !== undefined) restored.prevSession = snap.prevSession;
      else delete restored.prevSession;

      if (snap.prevPromotionType !== undefined) restored.promotionType = snap.prevPromotionType;
      else delete restored.promotionType;

      if (snap.prevPromotionReason !== undefined) restored.promotionReason = snap.prevPromotionReason;
      else delete restored.promotionReason;

      if (snap.prevPromotionRefNo !== undefined) restored.promotionRefNo = snap.prevPromotionRefNo;
      else delete restored.promotionRefNo;

      if (snap.prevPromotionApprovedBy !== undefined) restored.promotionApprovedBy = snap.prevPromotionApprovedBy;
      else delete restored.promotionApprovedBy;

      if (snap.prevPromotedAt !== undefined) restored.promotedAt = snap.prevPromotedAt;
      else delete restored.promotedAt;

      restoredStudentsBatch.push(restored);
      return restored;
    });

    markStudentIdsPendingSyncSync(restoredStudentsBatch.map((s) => s.id));
    localStorage.setItem('sms_students', JSON.stringify(updatedStudents));
    invalidateStudentCache();
    window.dispatchEvent(new Event('storage'));
    listeners.forEach((fn) => fn());
    if (restoredStudentsBatch.length > 0) {
      import('./firebaseSyncService').then(({ firebaseSyncService }) => {
        firebaseSyncService.syncStudentsBatchToCloud(restoredStudentsBatch).catch(() => {});
      }).catch(() => {});
    }

    return {
      success: true,
      message: `${restoredCount} জন শিক্ষার্থীকে সফলভাবে পূর্বের শ্রেণি, রোল ও সেশনে ফিরিয়ে আনা হয়েছে।`,
      count: restoredCount,
    };
  },

  // Toggle stipend beneficiary status for a student
  toggleStipendStatus: (
    studentId: string,
    isStipend: boolean,
    category?: string,
    stipendStartMonth?: string
  ): { success: boolean; message: string } => {
    if (typeof window === 'undefined') return { success: false, message: 'Browser window unavailable' };

    const all = studentService.getAllStudents();
    let found = false;

    const updated = all.map(st => {
      if (st.id === studentId) {
        found = true;
        if (!isStipend) {
          return {
            ...st,
            isStipend: false,
            stipendCategory: undefined,
            stipendStartMonth: undefined,
            stipendStatus: 'Revoked' as const
          };
        }
        return {
          ...st,
          isStipend: true,
          stipendCategory: category || st.stipendCategory || 'সাধারণ উপবৃত্তি',
          stipendStartMonth: stipendStartMonth || st.stipendStartMonth || 'জানুয়ারি',
          stipendStatus: 'Active' as const
        };
      }
      return st;
    });

    if (!found) {
      return { success: false, message: 'শিক্ষার্থী পাওয়া যায়নি' };
    }

    localStorage.setItem('sms_students', JSON.stringify(updated));
    invalidateStudentCache();
    window.dispatchEvent(new Event('storage'));
    listeners.forEach((fn) => fn());
    const syncedStipendStudent = updated.find((s) => s.id === studentId);
    if (syncedStipendStudent) {
      import('./firebaseSyncService').then(({ firebaseSyncService }) => {
        firebaseSyncService.syncStudent(syncedStipendStudent).catch(() => {});
      }).catch(() => {});
    }

    return {
      success: true,
      message: isStipend ? 'শিক্ষার্থীকে উপবৃত্তি প্রাপ্ত হিসেবে চিহ্নিত করা হয়েছে' : 'উপবৃত্তি সুবিধা বাতিল করা হয়েছে'
    };
  },

  /**
   * Archives a student with Transfer Certificate (TC) status while preserving ALL personal info,
   * immutable studentUid, photo, marks, attendance history, certificates, and financial ledgers.
   */
  issueStudentTC: (
    studentId: string,
    payload: IssueStudentTcInput = {},
  ): { success: boolean; message: string; student?: Student } => {
    if (typeof window === 'undefined') {
      return { success: false, message: 'ব্রাউজার এনভায়রনমেন্ট পাওয়া যায়নি।' };
    }
    const all = studentService.getAllStudents();
    const idx = all.findIndex((s) => s.id === studentId);
    if (idx === -1) {
      return { success: false, message: 'শিক্ষার্থী পাওয়া যায়নি।' };
    }

    const current = all[idx];
    const todayIso = new Date().toISOString().slice(0, 10);
    const tcDate = (payload.tcDate || todayIso).trim();
    const issuedBy = (payload.issuedBy || 'প্রধান শিক্ষক').trim();
    const issuedAt = new Date().toISOString();

    const updatedStudent: Student = {
      ...current,
      status: 'tc_issued',
      tcDate,
      tcIssuedBy: issuedBy,
      tcIssuedAt: issuedAt,
      ...(payload.tcReason !== undefined ? { tcReason: payload.tcReason.trim() } : {}),
      ...(payload.tcRefNo !== undefined ? { tcRefNo: payload.tcRefNo.trim() } : {}),
      ...(payload.tcDestinationSchool !== undefined
        ? { tcDestinationSchool: payload.tcDestinationSchool.trim() }
        : {}),
      ...(payload.tcCertificateId !== undefined
        ? { tcCertificateId: payload.tcCertificateId.trim() }
        : {}),
      ...(current.isStipend || current.stipendStatus === 'Active'
        ? { isStipend: false, stipendStatus: 'Suspended' as const }
        : {}),
    };

    const nextList = [...all];
    nextList[idx] = updatedStudent;
    markStudentIdsPendingSyncSync([updatedStudent.id]);
    localStorage.setItem('sms_students', JSON.stringify(nextList));
    invalidateStudentCache();

    auditTrailService.addLog({
      action: 'ISSUE_STUDENT_TC',
      category: 'STUDENT',
      details: `শিক্ষার্থী '${updatedStudent.name}' (রোল: ${updatedStudent.roll}, শ্রেণি: ${updatedStudent.grade}, UID: ${updatedStudent.studentUid || '—'}) কে টিসি (TC) আর্কাইভে স্থানান্তর করা হয়েছে। কার্যকর তারিখ: ${tcDate}${updatedStudent.tcReason ? `, কারণ: ${updatedStudent.tcReason}` : ''}।`,
      performedBy: issuedBy,
      status: 'SUCCESS',
    });

    syncQueueService.enqueue('student', updatedStudent.id, 'UPDATE', updatedStudent).catch(() => {});
    import('./firebaseSyncService')
      .then(({ firebaseSyncService }) => {
        firebaseSyncService.syncStudent(updatedStudent).catch(() => {});
      })
      .catch(() => {});

    window.dispatchEvent(new Event('storage'));
    listeners.forEach((fn) => fn());

    return {
      success: true,
      message: `${updatedStudent.name}-এর সকল তথ্য সংরক্ষণ রেখে টিসি আর্কাইভে স্থানান্তর করা হয়েছে। রোল কল ও নম্বর এন্ট্রিতে তার নাম আর আসবে না।`,
      student: updatedStudent,
    };
  },

  /**
   * Reinstates a previously TC-issued student back to active operational status
   * without erasing historical TC metadata/certificate links.
   */
  reinstateStudentFromTC: (
    studentId: string,
    reason?: string,
    performedBy: string = 'অ্যাডমিন',
  ): { success: boolean; message: string; student?: Student } => {
    if (typeof window === 'undefined') {
      return { success: false, message: 'ব্রাউজার এনভায়রনমেন্ট পাওয়া যায়নি।' };
    }
    const all = studentService.getAllStudents();
    const idx = all.findIndex((s) => s.id === studentId);
    if (idx === -1) {
      return { success: false, message: 'শিক্ষার্থী পাওয়া যায়নি।' };
    }

    const current = all[idx];
    const updatedStudent: Student = {
      ...current,
      status: 'active',
      tcReinstatedAt: new Date().toISOString(),
      ...(reason?.trim() ? { tcReinstatedReason: reason.trim() } : {}),
    };

    const nextList = [...all];
    nextList[idx] = updatedStudent;
    markStudentIdsPendingSyncSync([updatedStudent.id]);
    localStorage.setItem('sms_students', JSON.stringify(nextList));
    invalidateStudentCache();

    auditTrailService.addLog({
      action: 'REINSTATE_STUDENT_FROM_TC',
      category: 'STUDENT',
      details: `টিসি আর্কাইভ থেকে শিক্ষার্থী '${updatedStudent.name}' (রোল: ${updatedStudent.roll}, শ্রেণি: ${updatedStudent.grade}) কে পুনরায় সক্রিয় করা হয়েছে।${reason?.trim() ? ` কারণ: ${reason.trim()}` : ''}`,
      performedBy,
      status: 'SUCCESS',
    });

    syncQueueService.enqueue('student', updatedStudent.id, 'UPDATE', updatedStudent).catch(() => {});
    import('./firebaseSyncService')
      .then(({ firebaseSyncService }) => {
        firebaseSyncService.syncStudent(updatedStudent).catch(() => {});
      })
      .catch(() => {});

    window.dispatchEvent(new Event('storage'));
    listeners.forEach((fn) => fn());

    return {
      success: true,
      message: `${updatedStudent.name} কে সফলভাবে পুনরায় সক্রিয় তালিকায় ফিরিয়ে আনা হয়েছে।`,
      student: updatedStudent,
    };
  },

  subscribe: (fn: () => void) => {
    listeners.push(fn);
    return () => {
      const idx = listeners.indexOf(fn);
      if (idx > -1) listeners.splice(idx, 1);
    };
  }
};

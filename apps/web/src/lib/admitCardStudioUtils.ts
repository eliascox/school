/**
 * Pure Utilities for the Admit Card Split-Pane Print Studio (`/dashboard/exam/admit-card`).
 * Supports 4 press-grade A4 layouts, strict single-language (Bangla OR English) output,
 * per-student curriculum & routine-synced subject lists (Group + Religion + 4th Subject),
 * bidirectional sync with Exam Routine Builder (`sms_exam_routines_v1`),
 * and Duplex Back-Part Routine printing (`front_only` | `front_and_back` | `back_only`).
 */

import type { SchoolSettings } from '@/services/settingsService';
import {
  getEnglishAddress,
  getEnglishPrincipalTitleFromSettings,
  getEnglishSchoolName,
} from '@/services/settingsService';
import type { Student } from '@/services/studentService';
import {
  getStudentReligion,
  getSubjectReligion,
  isReligionSubject,
  type ReligionType,
} from '@/lib/religionUtils';
import { getActiveCurriculumSubjects } from '@/lib/curriculumUtils';
import {
  type ExamRoutineEntry,
  generateAutoFilledExamRoutine,
  getStoredExamRoutine,
  saveStoredExamRoutine,
} from '@/lib/examRoutineUtils';
import { toAsciiDigits, toBanglaDigits } from '@/lib/omr/omrTemplates';
import {
  RANK_GRADE_BN_MAP,
  RANK_GRADE_EN_MAP,
  getRankGroupEn,
  normalizeRankGrade,
  normalizeRankGroupAndSection,
  type RankStudentBase,
  summarizeAvailableScopes,
} from '@/lib/rankResultUtils';

export type AdmitCardLayoutId =
  | 'a5_two_per_a4'
  | 'compact_four_per_a4'
  | 'single_full_a4'
  | 'two_col_grid';

export type AdmitDocLang = 'bn' | 'en';
export type AdmitGradeId = '6th' | '7th' | '8th' | '9th' | '10th';
export type AdmitGroupBn = 'সাধারণ' | 'বিজ্ঞান' | 'মানবিক' | 'ব্যবসায় শিক্ষা';
export type AdmitPrintSideMode = 'front_only' | 'front_and_back' | 'back_only';
export type AdmitFrontSubjectMode = 'none' | 'compact_two_col' | 'full_table';
export type AdmitBadgeOrder = 'exam_above_badge' | 'badge_above_exam';

export interface AdmitLayoutMeta {
  id: AdmitCardLayoutId;
  cardsPerPage: 1 | 2 | 4;
  orientation: 'portrait' | 'landscape';
  labelBn: string;
  shortDescBn: string;
  labelEn: string;
  shortDescEn: string;
  supportsRoutine: boolean;
}

export const ADMIT_LAYOUT_PRESETS: Record<AdmitCardLayoutId, AdmitLayoutMeta> = {
  a5_two_per_a4: {
    id: 'a5_two_per_a4',
    cardsPerPage: 2,
    orientation: 'portrait',
    labelBn: '২টি / A4 (A5×২)',
    shortDescBn: 'স্ট্যান্ডার্ড পোর্ট্রেট, মাঝখানে কাটিং লাইন',
    labelEn: '2 / A4 (A5×2)',
    shortDescEn: 'Standard portrait with center cut line',
    supportsRoutine: true,
  },
  compact_four_per_a4: {
    id: 'compact_four_per_a4',
    cardsPerPage: 4,
    orientation: 'portrait',
    labelBn: '৪টি / A4 (সাশ্রয়ী ২×২)',
    shortDescBn: '৫০% কাগজ সাশ্রয়ী কমপ্যাক্ট গ্রিড',
    labelEn: '4 / A4 (Compact 2×2)',
    shortDescEn: 'Eco-friendly compact 4-card grid',
    supportsRoutine: false,
  },
  single_full_a4: {
    id: 'single_full_a4',
    cardsPerPage: 1,
    orientation: 'portrait',
    labelBn: '১টি / A4 (রুটিনসহ)',
    shortDescBn: 'পূর্ণাঙ্গ বোর্ড স্টাইল + পরীক্ষার রুটিন',
    labelEn: '1 / A4 (Full + Routine)',
    shortDescEn: 'Full board-style page with exam schedule',
    supportsRoutine: true,
  },
  two_col_grid: {
    id: 'two_col_grid',
    cardsPerPage: 2,
    orientation: 'landscape',
    labelBn: '২-কলাম (ল্যান্ডস্কেপ)',
    shortDescBn: 'A4 আড়াআড়ি পাশাপাশি ২টি প্রবেশপত্র',
    labelEn: '2-Col (Landscape)',
    shortDescEn: 'Side-by-side 2 cards on A4 landscape',
    supportsRoutine: true,
  },
};

export interface AdmitCardDesignOptions {
  showBorder: boolean;
  showCutGuide: boolean;
  showWatermark: boolean;
  inkSaver: boolean;
  showQr: boolean;
  showRoutine: boolean;
  frontSubjectMode: AdmitFrontSubjectMode;
  printSideMode: AdmitPrintSideMode;
  badgeOrder: AdmitBadgeOrder;
  duplexMirrorHorizontal: boolean;
  showDayColumn: boolean;
  showInvigilatorSignOnBack: boolean;
  showInstructions: boolean;
  sessionYear: string;
}

export const DEFAULT_ADMIT_DESIGN_OPTIONS: AdmitCardDesignOptions = {
  showBorder: true,
  showCutGuide: true,
  showWatermark: true,
  inkSaver: false,
  showQr: true,
  showRoutine: true,
  frontSubjectMode: 'compact_two_col',
  printSideMode: 'front_only',
  badgeOrder: 'exam_above_badge',
  duplexMirrorHorizontal: true,
  showDayColumn: true,
  showInvigilatorSignOnBack: true,
  showInstructions: true,
  sessionYear: '2026',
};

export interface AdmitScheduleEntry {
  id: string;
  subjectCode: string;
  subjectNameBn: string;
  subjectNameEn: string;
  examDate: string; // DD/MM/YYYY or YYYY-MM-DD
  examTime: string;
  dayBn?: string;
  dayEn?: string;
  isOptional?: boolean;
}

export interface AdmitCardStudent {
  id: string;
  studentUid?: string;
  roll: string;
  name: string;
  nameEn?: string;
  fatherName: string;
  motherName: string;
  regNo: string;
  gradeKey: AdmitGradeId;
  section: string;
  groupBn: AdmitGroupBn;
  religion: ReligionType;
  optionalSubject?: string;
  photoUrl?: string;
  isSample?: boolean;
}

const SCHEDULE_STORAGE_KEY = 'sms_admit_schedule_v1';

const EN_WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const BN_WEEKDAYS = ['রবিবার', 'সোমবার', 'মঙ্গলবার', 'বুধবার', 'বৃহস্পতিবার', 'শুক্রবার', 'শনিবার'];

/**
 * Normalizes minor casing/spacing typos in English school names and addresses
 * (e.g., "Baraitali High school" -> "Baraitali High School", "Cox' s Bzar." -> "Cox's Bazar.")
 * without altering custom acronyms like "BHS", "EIIN", "SSC".
 */
export function normalizeEnglishInstitutionText(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  return trimmed
    .replace(/Cox['’`]\s*s\s+B(?:a)?zar/gi, "Cox's Bazar")
    .replace(/\bhigh\s+school\b/gi, 'High School')
    .replace(/\bsecondary\s+school\b/gi, 'Secondary School')
    .replace(/\bgirls\s+school\b/gi, 'Girls School')
    .replace(/\bmodel\s+school\b/gi, 'Model School')
    .replace(/\bschool\s+and\s+college\b/gi, 'School & College')
    .replace(/\bmadrasah\b/gi, 'Madrasah')
    .replace(/\s+,/g, ',')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function parseDateToUtc(rawDate: string): Date | null {
  const ascii = toAsciiDigits(rawDate || '').trim();
  const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(ascii);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return Number.isNaN(dt.getTime()) ? null : dt;
  }
  const dmyMatch = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(ascii);
  if (dmyMatch) {
    const d = Number(dmyMatch[1]);
    const m = Number(dmyMatch[2]);
    const y = Number(dmyMatch[3]);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return Number.isNaN(dt.getTime()) ? null : dt;
  }
  return null;
}

export function formatDisplayDateDmy(rawDate: string): string {
  const dt = parseDateToUtc(rawDate);
  if (!dt) return rawDate || '';
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = dt.getUTCFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

export function formatDateToIso(rawDate: string): string {
  const dt = parseDateToUtc(rawDate);
  if (!dt) return '';
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = dt.getUTCFullYear();
  return `${yyyy}-${mm}-${dd}`;
}

export function getWeekdayFromDate(rawDate: string): { bn: string; en: string } {
  const dt = parseDateToUtc(rawDate);
  if (!dt) return { bn: '', en: '' };
  const idx = dt.getUTCDay();
  return { bn: BN_WEEKDAYS[idx] || '', en: EN_WEEKDAYS[idx] || '' };
}

export function formatAdmitExamTitle(rawTitle: string, lang: AdmitDocLang): string {
  const clean = (rawTitle || '').trim();
  if (!clean) {
    return lang === 'en' ? 'Annual Examination 2026' : 'বার্ষিক পরীক্ষা ২০২৬';
  }

  const lower = clean.toLowerCase();
  const yearMatch = toAsciiDigits(clean).match(/\b(20\d{2})\b/);
  const year = yearMatch ? yearMatch[1] : '2026';

  if (lang === 'en') {
    const parenEn = clean.match(/\(([A-Za-z0-9\s\-&./]+)\)/);
    if (parenEn?.[1]) {
      const inner = parenEn[1].trim();
      return inner.includes(year) ? inner : `${inner} ${year}`;
    }
    if (clean.includes('অর্ধ-বার্ষিক') || clean.includes('অর্ধবার্ষিক') || lower.includes('half')) {
      return `Half-Yearly Examination ${year}`;
    }
    if (clean.includes('প্রাক-নির্বাচনী') || lower.includes('pre-test') || lower.includes('pre-selection')) {
      return `Pre-Test Examination ${year}`;
    }
    if (clean.includes('নির্বাচনী') || lower.includes('test exam')) {
      return `Test Examination ${year}`;
    }
    if (clean.includes('১ম সাময়িক') || clean.includes('১ম সাময়িক') || lower.includes('1st terminal')) {
      return `1st Terminal Examination ${year}`;
    }
    if (clean.includes('২য় সাময়িক') || clean.includes('২য় সাময়িক') || lower.includes('2nd terminal')) {
      return `2nd Terminal Examination ${year}`;
    }
    if (clean.includes('মডেল টেস্ট') || lower.includes('model test')) {
      return `Model Test Examination ${year}`;
    }
    if (clean.includes('বার্ষিক') || lower.includes('annual')) {
      return `Annual Examination ${year}`;
    }
    return toAsciiDigits(clean);
  }

  // Strict Bangla mode: strip English parentheticals & translate known English titles
  const stripped = clean.replace(/\s*\([A-Za-z0-9\s\-&./]+\)/g, '').trim();
  const yearBn = toBanglaDigits(year);
  if (/[\u0980-\u09FF]/.test(stripped)) {
    return toBanglaDigits(stripped);
  }
  if (lower.includes('half')) return `অর্ধ-বার্ষিক পরীক্ষা ${yearBn}`;
  if (lower.includes('pre-test') || lower.includes('pre-selection')) {
    return `প্রাক-নির্বাচনী পরীক্ষা ${yearBn}`;
  }
  if (lower.includes('test exam')) return `নির্বাচনী (টেস্ট) পরীক্ষা ${yearBn}`;
  if (lower.includes('1st terminal')) return `১ম সাময়িক পরীক্ষা ${yearBn}`;
  if (lower.includes('2nd terminal')) return `২য় সাময়িক পরীক্ষা ${yearBn}`;
  if (lower.includes('model test')) return `মডেল টেস্ট পরীক্ষা ${yearBn}`;
  if (lower.includes('annual')) return `বার্ষিক পরীক্ষা ${yearBn}`;
  return toBanglaDigits(stripped);
}

export function formatAdmitDigits(val: string | number, lang: AdmitDocLang): string {
  return lang === 'bn' ? toBanglaDigits(val) : toAsciiDigits(val);
}

export function formatAdmitGradeLabel(gradeKey: AdmitGradeId, lang: AdmitDocLang): string {
  return lang === 'en' ? RANK_GRADE_EN_MAP[gradeKey] : RANK_GRADE_BN_MAP[gradeKey];
}

export function formatAdmitSectionOrGroup(
  gradeKey: AdmitGradeId,
  section: string,
  groupBn: AdmitGroupBn,
  lang: AdmitDocLang,
): string {
  const is9or10 = gradeKey === '9th' || gradeKey === '10th';
  if (is9or10) {
    if (lang === 'en') return getRankGroupEn(groupBn);
    if (groupBn === 'বিজ্ঞান') return 'বিজ্ঞান বিভাগ';
    if (groupBn === 'মানবিক') return 'মানবিক বিভাগ';
    if (groupBn === 'ব্যবসায় শিক্ষা') return 'ব্যবসায় শিক্ষা বিভাগ';
    return 'সাধারণ';
  }
  const cleanSec = normalizeRankGroupAndSection(gradeKey, section, groupBn).sectionNorm;
  if (lang === 'en') return `Section ${cleanSec}`;
  const secBn = cleanSec === 'A' ? 'ক (A)' : cleanSec === 'B' ? 'খ (B)' : cleanSec === 'C' ? 'গ (C)' : cleanSec;
  return `শাখা ${secBn}`;
}

export function formatAdmitReligion(religion: ReligionType, lang: AdmitDocLang): string {
  if (lang === 'en') {
    if (religion === 'Muslim') return 'Islam';
    if (religion === 'Hindu') return 'Hinduism';
    if (religion === 'Christian') return 'Christianity';
    if (religion === 'Buddhist') return 'Buddhism';
    return religion || 'Islam';
  }
  if (religion === 'Muslim') return 'ইসলাম';
  if (religion === 'Hindu') return 'হিন্দু';
  if (religion === 'Christian') return 'খ্রিস্টান';
  if (religion === 'Buddhist') return 'বৌদ্ধ';
  return 'ইসলাম';
}

export function getAdmitInstitutionHeader(
  settings: Partial<SchoolSettings> | null | undefined,
  lang: AdmitDocLang,
): {
  schoolName: string;
  address: string;
  metaLine: string;
  principalTitle: string;
  classTeacherTitle: string;
} {
  const eiinRaw = (settings?.eiin || '').trim();
  const estdRaw = (settings?.estdYear || '').trim();

  if (lang === 'en') {
    const parts: string[] = [];
    if (eiinRaw) parts.push(`EIIN: ${toAsciiDigits(eiinRaw)}`);
    if (estdRaw) parts.push(`Estd: ${toAsciiDigits(estdRaw)}`);
    return {
      schoolName: normalizeEnglishInstitutionText(getEnglishSchoolName(settings, 'Smart School')),
      address: normalizeEnglishInstitutionText(getEnglishAddress(settings, '')),
      metaLine: parts.join(' • '),
      principalTitle: getEnglishPrincipalTitleFromSettings(settings, 'Headmaster'),
      classTeacherTitle: 'Class Teacher',
    };
  }

  const parts: string[] = [];
  if (eiinRaw) parts.push(`ইআইআইএন: ${toBanglaDigits(eiinRaw)}`);
  if (estdRaw) parts.push(`স্থাপিত: ${toBanglaDigits(estdRaw)} খ্রি.`);
  return {
    schoolName: (settings?.schoolName || '').trim() || 'শিক্ষা প্রতিষ্ঠান',
    address: (settings?.address || '').trim(),
    metaLine: parts.join(' • '),
    principalTitle: (settings?.principalTitle || '').trim() || 'প্রধান শিক্ষক',
    classTeacherTitle: (settings?.classTeacherTitle || '').trim() || 'শ্রেণি শিক্ষক',
  };
}

export interface AdmitDocLabels {
  badgeTitle: string;
  backBadgeTitle: string;
  qrLabel: string;
  photoLabel: string;
  uploadPhotoHint: string;
  changePhotoHint: string;
  studentName: string;
  fatherName: string;
  motherName: string;
  classLabel: string;
  sectionOrGroup: string;
  rollNo: string;
  regNo: string;
  religion: string;
  session: string;
  optionalTag: string;
  subjectsHeading: string;
  routineHeading: string;
  colSl: string;
  colDate: string;
  colDay: string;
  colSubject: string;
  colCode: string;
  colTime: string;
  colInvigilator: string;
  instructionsHeading: string;
  instructions: string[];
  sigExaminee: string;
  cutGuideText: string;
  frontPageTag: string;
  backPageTag: string;
}

export function getAdmitDocLabels(lang: AdmitDocLang): AdmitDocLabels {
  if (lang === 'en') {
    return {
      badgeTitle: 'ADMIT CARD',
      backBadgeTitle: 'EXAMINATION ROUTINE & HALL RULES',
      qrLabel: 'VERIFY QR',
      photoLabel: 'PHOTO',
      uploadPhotoHint: 'Upload Photo',
      changePhotoHint: 'Change',
      studentName: "Examinee's Name",
      fatherName: "Father's Name",
      motherName: "Mother's Name",
      classLabel: 'Class',
      sectionOrGroup: 'Section / Group',
      rollNo: 'Roll No.',
      regNo: 'Student ID / Reg.',
      religion: 'Religion',
      session: 'Session',
      optionalTag: '4th',
      subjectsHeading: "EXAMINEE'S REGISTERED SUBJECTS & SCHEDULE",
      routineHeading: 'EXAMINATION SCHEDULE',
      colSl: 'SL',
      colDate: 'Date',
      colDay: 'Day',
      colSubject: 'Subject Name',
      colCode: 'Code',
      colTime: 'Time',
      colInvigilator: 'Invigilator Sign',
      instructionsHeading: 'INSTRUCTIONS FOR EXAMINEES',
      instructions: [
        '1. Arrive at the examination hall at least 15 minutes before the exam starts.',
        '2. No examinee will be allowed to sit without the original Admit Card.',
        '3. Mobile phones and unauthorized electronic devices are strictly prohibited.',
        '4. Write your Roll and Student ID / Registration numbers accurately on the answer script.',
      ],
      sigExaminee: "Examinee's Signature",
      cutGuideText: 'CUT ALONG THIS LINE',
      frontPageTag: 'Front Side (Admit Card)',
      backPageTag: 'Back Side (Exam Routine)',
    };
  }

  return {
    badgeTitle: 'প্রবেশপত্র',
    backBadgeTitle: 'পরীক্ষার সময়সূচি ও কক্ষ নির্দেশাবলী',
    qrLabel: 'যাচাই কিউআর',
    photoLabel: 'পরীক্ষার্থীর ছবি',
    uploadPhotoHint: 'পাসপোর্ট ছবি',
    changePhotoHint: 'ছবি পরিবর্তন',
    studentName: 'পরীক্ষার্থীর নাম',
    fatherName: 'পিতার নাম',
    motherName: 'মাতার নাম',
    classLabel: 'শ্রেণি',
    sectionOrGroup: 'শাখা / বিভাগ',
    rollNo: 'রোল নম্বর',
    regNo: 'ইউনিক আইডি / রেজিঃ',
    religion: 'ধর্ম',
    session: 'শিক্ষাবর্ষ',
    optionalTag: '৪র্থ',
    subjectsHeading: 'পরীক্ষার্থীর পঠিত বিষয়সমূহ ও সময়সূচি',
    routineHeading: 'পরীক্ষার সময়সূচি',
    colSl: 'ক্রম',
    colDate: 'তারিখ',
    colDay: 'বার',
    colSubject: 'বিষয়ের নাম',
    colCode: 'কোড',
    colTime: 'সময়',
    colInvigilator: 'কক্ষ পরিদর্শকের স্বাক্ষর',
    instructionsHeading: 'পরীক্ষার্থীদের জন্য আবশ্যকীয় নির্দেশাবলী',
    instructions: [
      '১. পরীক্ষা শুরুর অন্তত ১৫ মিনিট পূর্বে নির্ধারিত আসনে বসতে হবে।',
      '২. মূল প্রবেশপত্র ছাড়া কোনোভাবেই পরীক্ষায় অংশগ্রহণ করা যাবে না।',
      '৩. পরীক্ষা কক্ষে মোবাইল ফোন বা ডিজিটাল ডিভাইস আনা সম্পূর্ণ নিষিদ্ধ।',
      '৪. উত্তরপত্রে রোল ও ইউনিক আইডি / রেজিস্ট্রেশন নম্বর নির্ভুলভাবে পূরণ করতে হবে।',
    ],
    sigExaminee: 'পরীক্ষার্থীর স্বাক্ষর',
    cutGuideText: 'কাটার স্থান',
    frontPageTag: 'সামনের অংশ (প্রবেশপত্র)',
    backPageTag: 'ব্যাকপার্ট (পরীক্ষার রুটিন)',
  };
}

export function buildAdmitQrPayload(params: {
  student: AdmitCardStudent;
  schoolName: string;
  examTitle: string;
  sessionYear: string;
  lang: AdmitDocLang;
}): string {
  const { student, schoolName, examTitle, sessionYear, lang } = params;
  const gradeLabel = formatAdmitGradeLabel(student.gradeKey, lang);
  const secLabel = formatAdmitSectionOrGroup(
    student.gradeKey,
    student.section,
    student.groupBn,
    lang,
  );
  const roll = formatAdmitDigits(student.roll, lang);
  const uidOrReg = formatAdmitDigits(student.studentUid || student.regNo, lang);
  const yr = formatAdmitDigits(sessionYear, lang);

  if (lang === 'en') {
    return [
      `${schoolName} - Admit Card`,
      `Name: ${student.nameEn || student.name}`,
      `Roll: ${roll}`,
      `ID/Reg: ${uidOrReg}`,
      `Class: ${gradeLabel}`,
      `Section/Group: ${secLabel}`,
      `Exam: ${examTitle}`,
      `Session: ${yr}`,
      `Status: Verified Examinee`,
    ].join('\n');
  }

  return [
    `${schoolName} - প্রবেশপত্র`,
    `নাম: ${student.name}`,
    `রোল: ${roll}`,
    `আইডি/রেজিঃ: ${uidOrReg}`,
    `শ্রেণি: ${gradeLabel}`,
    `শাখা/বিভাগ: ${secLabel}`,
    `পরীক্ষা: ${examTitle}`,
    `শিক্ষাবর্ষ: ${yr}`,
    `স্ট্যাটাস: যাচাইকৃত পরীক্ষার্থী`,
  ].join('\n');
}

export function filterAndNormalizeAdmitStudents(params: {
  allStudents: Student[];
  grade: AdmitGradeId;
  section: string;
  groupBn: AdmitGroupBn;
  photoMap: Record<string, string>;
  sessionYear: string;
}): AdmitCardStudent[] {
  const { allStudents, grade, section, groupBn, photoMap, sessionYear } = params;
  const is9or10 = grade === '9th' || grade === '10th';

  const matched = allStudents.filter((st) => {
    const g = normalizeRankGrade(st.grade || st.gradeBn);
    if (g !== grade) return false;
    const { groupBn: normGroup, sectionNorm } = normalizeRankGroupAndSection(
      g,
      st.section || st.branch,
      st.group,
    );
    if (is9or10) {
      return normGroup === groupBn;
    }
    return sectionNorm.toLowerCase() === section.toLowerCase();
  });

  const sorted = [...matched].sort((a, b) => {
    const rA = parseInt(toAsciiDigits(a.roll || '0'), 10);
    const rB = parseInt(toAsciiDigits(b.roll || '0'), 10);
    if (!Number.isNaN(rA) && !Number.isNaN(rB) && rA !== rB) return rA - rB;
    return String(a.roll || '').localeCompare(String(b.roll || ''));
  });

  return sorted.map((st, idx) => {
    const rollStr = String(st.roll || idx + 1).trim();
    const gradeKeyNorm = (st.grade || st.gradeBn || grade).toLowerCase().replace(/[^a-z0-9]/g, '');
    const photoUrl =
      st.photo ||
      (st as unknown as { photoUrl?: string }).photoUrl ||
      photoMap[st.id] ||
      (rollStr ? photoMap[`${gradeKeyNorm}_${rollStr}`] : '') ||
      (rollStr ? photoMap[rollStr] : '') ||
      '';
    const studentUid = (st.studentUid || '').trim();
    const rawReg =
      studentUid ||
      (st as unknown as { registrationNo?: string; regNo?: string }).registrationNo ||
      (st as unknown as { regNo?: string }).regNo ||
      `${toAsciiDigits(sessionYear)}-${toAsciiDigits(rollStr).padStart(3, '0')}`;
    const { sectionNorm } = normalizeRankGroupAndSection(
      grade,
      st.section || st.branch,
      st.group,
    );

    return {
      id: st.id || `st-${grade}-${rollStr}-${idx}`,
      ...(studentUid ? { studentUid } : {}),
      roll: rollStr,
      name: st.name || 'শিক্ষার্থী',
      nameEn: (st as unknown as { nameEn?: string }).nameEn,
      fatherName: st.fatherName || st.guardian || '—',
      motherName: st.motherName || '—',
      regNo: rawReg,
      gradeKey: grade,
      section: is9or10 ? section : sectionNorm,
      groupBn: is9or10 ? groupBn : 'সাধারণ',
      religion: getStudentReligion(st),
      optionalSubject: st.optionalSubject || '',
      photoUrl,
    };
  });
}

export function paginateAdmitStudents(
  students: AdmitCardStudent[],
  layoutId: AdmitCardLayoutId,
): AdmitCardStudent[][] {
  const perPage = ADMIT_LAYOUT_PRESETS[layoutId]?.cardsPerPage || 2;
  if (students.length === 0) return [];
  const pages: AdmitCardStudent[][] = [];
  for (let i = 0; i < students.length; i += perPage) {
    pages.push(students.slice(i, i + perPage));
  }
  return pages;
}

/**
 * Mirrors horizontal columns on the back side of multi-column sheets (`two_col_grid`, `compact_four_per_a4`)
 * so that when an A4 sheet is flipped along its long edge for duplex printing,
 * every student's Back Routine lands directly behind their Front Admit Card!
 */
export function mirrorCardsForDuplexBack<T>(
  pageCards: T[],
  layoutId: AdmitCardLayoutId,
  mirrorHorizontal = true,
): Array<T | null> {
  if (!mirrorHorizontal) {
    return [...pageCards];
  }
  if (layoutId === 'two_col_grid') {
    const c0 = pageCards[0] ?? null;
    const c1 = pageCards[1] ?? null;
    return [c1, c0];
  }
  if (layoutId === 'compact_four_per_a4') {
    const c0 = pageCards[0] ?? null;
    const c1 = pageCards[1] ?? null;
    const c2 = pageCards[2] ?? null;
    const c3 = pageCards[3] ?? null;
    return [c1, c0, c3, c2];
  }
  // Portrait vertical stack (`single_full_a4`, `a5_two_per_a4`): top stays top, bottom stays bottom on long-edge flip
  return [...pageCards];
}

export function summarizeAdmitScopes(allStudents: Student[]) {
  const mapped: RankStudentBase[] = allStudents.map((st, idx) => {
    const g = normalizeRankGrade(st.grade || st.gradeBn);
    const { groupBn, sectionNorm } = normalizeRankGroupAndSection(
      g,
      st.section || st.branch,
      st.group,
    );
    return {
      id: st.id || `st-${idx}`,
      roll: st.roll || String(idx + 1),
      name: st.name || '',
      grade: g,
      gradeBn: RANK_GRADE_BN_MAP[g],
      section: sectionNorm,
      group: groupBn,
      optionalSubject: st.optionalSubject || '',
      religion: getStudentReligion(st),
    };
  });
  return summarizeAvailableScopes(mapped);
}

export function buildSampleAdmitStudents(
  grade: AdmitGradeId,
  section: string,
  groupBn: AdmitGroupBn,
  sessionYear: string,
): AdmitCardStudent[] {
  const yr = toAsciiDigits(sessionYear || '2026').slice(-2);
  const cc = grade.replace(/\D/g, '').padStart(2, '0');
  const isUpper = grade === '9th' || grade === '10th';
  return [
    {
      id: 'sample-admit-1',
      studentUid: `${yr}${cc}001`,
      roll: '01',
      name: 'তানভীর আহমেদ চৌধুরী',
      nameEn: 'Tanvir Ahmed Chowdhury',
      fatherName: 'মোঃ সাইফুল ইসলাম চৌধুরী',
      motherName: 'নাসরিন সুলতানা',
      regNo: `${yr}${cc}001`,
      gradeKey: grade,
      section,
      groupBn: isUpper ? groupBn : 'সাধারণ',
      religion: 'Muslim',
      optionalSubject: isUpper ? 'উচ্চতর গণিত' : '',
      isSample: true,
    },
    {
      id: 'sample-admit-2',
      studentUid: `${yr}${cc}002`,
      roll: '02',
      name: 'নুসরাত জাহান মীম',
      nameEn: 'Nusrat Jahan Mim',
      fatherName: 'মোঃ কামরুল হাসান',
      motherName: 'ফাতেমা আক্তার',
      regNo: `${yr}${cc}002`,
      gradeKey: grade,
      section,
      groupBn: isUpper ? groupBn : 'সাধারণ',
      religion: 'Muslim',
      optionalSubject: isUpper ? 'কৃষি শিক্ষা' : '',
      isSample: true,
    },
  ];
}

const SUBJECT_EN_MAP: Array<[string, string]> = [
  ['বাংলাদেশ ও বিশ্ব', 'Bangladesh & Global Studies'],
  ['বাংলা ১ম', 'Bangla 1st Paper'],
  ['বাংলা ২', 'Bangla 2nd Paper'],
  ['বাংলা', 'Bangla'],
  ['ইংরেজি ১ম', 'English 1st Paper'],
  ['ইংরেজি ২', 'English 2nd Paper'],
  ['ইংরেজি', 'English'],
  ['উচ্চতর গণিত', 'Higher Mathematics'],
  ['সাধারণ গণিত', 'General Mathematics'],
  ['গণিত', 'Mathematics'],
  ['পদার্থ', 'Physics'],
  ['রসায়ন', 'Chemistry'],
  ['রসায়ন', 'Chemistry'],
  ['জীববিজ্ঞান', 'Biology'],
  ['বিজ্ঞান', 'General Science'],
  ['তথ্য ও যোগাযোগ', 'ICT'],
  ['ডিজিটাল প্রযুক্তি', 'Digital Technology'],
  ['হিসাববিজ্ঞান', 'Accounting'],
  ['ব্যবসায় উদ্যোগ', 'Business Entrepreneurship'],
  ['ফিন্যান্স', 'Finance & Banking'],
  ['ইতিহাস', 'History of Bangladesh & World Civilization'],
  ['ভূগোল', 'Geography & Environment'],
  ['পৌরনীতি', 'Civics & Citizenship'],
  ['অর্থনীতি', 'Economics'],
  ['কৃষি', 'Agriculture Studies'],
  ['গার্হস্থ্য', 'Home Science'],
  ['ইসলাম', 'Islam & Moral Education'],
  ['হিন্দু', 'Hindu Religion & Moral Education'],
  ['বৌদ্ধ', 'Buddhist Religion & Moral Education'],
  ['খ্রিস্ট', 'Christian Religion & Moral Education'],
  ['খ্রিষ্ট', 'Christian Religion & Moral Education'],
  ['ধর্ম', 'Religion & Moral Education'],
];

export function resolveSubjectNames(rawName: string): { bn: string; en: string } {
  const clean = (rawName || '').trim();
  const parenEn = clean.match(/\(([A-Za-z0-9\s\-&./]+)\)/)?.[1]?.trim();
  const bnOnly = clean.replace(/\s*\([A-Za-z0-9\s\-&./]+\)/g, '').trim() || clean;
  if (parenEn) return { bn: bnOnly, en: parenEn };

  for (const [needle, en] of SUBJECT_EN_MAP) {
    if (bnOnly.includes(needle)) {
      return { bn: bnOnly, en };
    }
  }
  return { bn: bnOnly, en: bnOnly };
}

export function resolveFaithSubjectByReligion(religion: ReligionType): {
  code: string;
  bn: string;
  en: string;
} {
  if (religion === 'Hindu') {
    return {
      code: '112',
      bn: 'হিন্দু ধর্ম ও নৈতিক শিক্ষা',
      en: 'Hindu Religion & Moral Education',
    };
  }
  if (religion === 'Buddhist') {
    return {
      code: '113',
      bn: 'বৌদ্ধ ধর্ম ও নৈতিক শিক্ষা',
      en: 'Buddhist Religion & Moral Education',
    };
  }
  if (religion === 'Christian') {
    return {
      code: '114',
      bn: 'খ্রিস্টধর্ম ও নৈতিক শিক্ষা',
      en: 'Christian Religion & Moral Education',
    };
  }
  return {
    code: '111',
    bn: 'ইসলাম ও নৈতিক শিক্ষা',
    en: 'Islam & Moral Education',
  };
}

export function buildAutoFilledAdmitSchedule(
  subjects: Array<{ code: string; name: string }>,
  startDateIso = '2026-11-15',
  examTime = '10:00 AM - 01:00 PM',
  gapDays = 0,
): AdmitScheduleEntry[] {
  const generated = generateAutoFilledExamRoutine({
    subjects: subjects.slice(0, 14).map((s) => ({ name: s.name, code: s.code })),
    startDate: startDateIso,
    skipWeekdays: [5, 6],
    gapDays,
  });

  if (generated.length > 0) {
    return generated.map((g, idx) => {
      const names = resolveSubjectNames(g.subjectName);
      const dmy = formatDisplayDateDmy(g.examDate);
      const wd = getWeekdayFromDate(g.examDate);
      return {
        id: `sched-${g.subjectCode || idx}-${idx}`,
        subjectCode: String(g.subjectCode || 101 + idx),
        subjectNameBn: names.bn,
        subjectNameEn: names.en,
        examDate: dmy,
        examTime,
        dayBn: wd.bn,
        dayEn: wd.en,
      };
    });
  }

  return buildDefaultExamSchedule(subjects, startDateIso);
}

export function buildDefaultExamSchedule(
  subjects: Array<{ code: string; name: string }>,
  startDateIso = '2026-11-15',
): AdmitScheduleEntry[] {
  const baseDate = new Date(`${startDateIso}T00:00:00Z`);
  const validBase = Number.isNaN(baseDate.getTime())
    ? new Date('2026-11-15T00:00:00Z')
    : baseDate;

  const cursor = new Date(validBase.getTime());
  return subjects.slice(0, 14).map((sub, idx) => {
    let guard = 0;
    while ([5, 6].includes(cursor.getUTCDay()) && guard < 14) {
      cursor.setUTCDate(cursor.getUTCDate() + 1);
      guard += 1;
    }
    const yyyy = cursor.getUTCFullYear();
    const mm = String(cursor.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(cursor.getUTCDate()).padStart(2, '0');
    const dmy = `${dd}/${mm}/${yyyy}`;
    const wd = getWeekdayFromDate(`${yyyy}-${mm}-${dd}`);
    const names = resolveSubjectNames(sub.name);
    cursor.setUTCDate(cursor.getUTCDate() + 1);

    return {
      id: `sched-${sub.code || idx}-${idx}`,
      subjectCode: String(sub.code || 101 + idx),
      subjectNameBn: names.bn,
      subjectNameEn: names.en,
      examDate: dmy,
      examTime: '10:00 AM - 01:00 PM',
      dayBn: wd.bn,
      dayEn: wd.en,
    };
  });
}

function scheduleScopeKey(examTitle: string, grade: AdmitGradeId, groupBn: AdmitGroupBn): string {
  const is9or10 = grade === '9th' || grade === '10th';
  return `${examTitle.trim().toLowerCase()}__${grade}__${is9or10 ? groupBn : 'gen'}`;
}

function convertStoredExamRoutineToAdmitSchedule(
  routineEntries: ExamRoutineEntry[],
): AdmitScheduleEntry[] {
  return routineEntries.map((r, idx) => {
    const names = resolveSubjectNames(r.subjectName);
    const dmy = formatDisplayDateDmy(r.examDate);
    const wd = getWeekdayFromDate(r.examDate);
    return {
      id: r.id || `er-${idx}`,
      subjectCode: String(r.subjectCode || 101 + idx),
      subjectNameBn: names.bn,
      subjectNameEn: names.en,
      examDate: dmy,
      examTime: r.startTime && r.endTime ? `${r.startTime} - ${r.endTime}` : r.startTime || '10:00 AM',
      dayBn: r.dayLabelBn || wd.bn,
      dayEn: wd.en,
    };
  });
}

export function loadExamSchedule(
  examTitle: string,
  grade: AdmitGradeId,
  groupBn: AdmitGroupBn,
  fallbackSubjects: Array<{ code: string; name: string }>,
): AdmitScheduleEntry[] {
  if (typeof window !== 'undefined') {
    try {
      const raw = localStorage.getItem(SCHEDULE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, AdmitScheduleEntry[]>;
        const key = scheduleScopeKey(examTitle, grade, groupBn);
        if (Array.isArray(parsed[key]) && parsed[key].length > 0) {
          return parsed[key].map((entry) => {
            const wd = getWeekdayFromDate(entry.examDate);
            const healedEn =
              (entry.subjectCode === '150' || entry.subjectNameBn?.includes('বাংলাদেশ')) &&
              (!entry.subjectNameEn || entry.subjectNameEn === 'Bangla')
                ? 'Bangladesh & Global Studies'
                : entry.subjectNameEn;
            return {
              ...entry,
              subjectNameEn: healedEn,
              dayBn: entry.dayBn || wd.bn,
              dayEn: entry.dayEn || wd.en,
            };
          });
        }
      }

      // Bidirectional fallback: pull from shared Exam Routine Builder (`sms_exam_routines_v1`) if present!
      const sharedRoutine = getStoredExamRoutine(examTitle, grade);
      if (sharedRoutine.length > 0) {
        return convertStoredExamRoutineToAdmitSchedule(sharedRoutine);
      }
    } catch {
      // ignore storage read error
    }
  }
  return buildDefaultExamSchedule(fallbackSubjects);
}

export function saveExamSchedule(
  examTitle: string,
  grade: AdmitGradeId,
  groupBn: AdmitGroupBn,
  entries: AdmitScheduleEntry[],
): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = localStorage.getItem(SCHEDULE_STORAGE_KEY);
    const parsed: Record<string, AdmitScheduleEntry[]> = raw ? JSON.parse(raw) : {};
    const key = scheduleScopeKey(examTitle, grade, groupBn);
    const enriched = entries.map((e) => {
      const wd = getWeekdayFromDate(e.examDate);
      return {
        ...e,
        dayBn: wd.bn || e.dayBn || '',
        dayEn: wd.en || e.dayEn || '',
      };
    });
    parsed[key] = enriched;
    localStorage.setItem(SCHEDULE_STORAGE_KEY, JSON.stringify(parsed));

    // Also mirror to shared Exam Routine storage (`sms_exam_routines_v1`) so `/student` & attendance sheets stay in sync!
    const routineMirror: ExamRoutineEntry[] = enriched.map((e, idx) => {
      const iso = formatDateToIso(e.examDate) || e.examDate;
      const parts = e.examTime.split('-').map((p) => p.trim());
      return {
        id: e.id || `ER-${idx + 1}`,
        subjectCode: e.subjectCode,
        subjectName: e.subjectNameBn,
        examDate: iso,
        dayLabelBn: e.dayBn || getWeekdayFromDate(iso).bn,
        startTime: parts[0] || '10:00 AM',
        endTime: parts[1] || '01:00 PM',
      };
    });
    saveStoredExamRoutine(examTitle, grade, routineMirror);
  } catch {
    // ignore storage write error
  }
}

const KNOWN_OPTIONAL_KEYWORDS = [
  'কৃষি',
  'agriculture',
  'গার্হস্থ্য',
  'home science',
  'উচ্চতর গণিত',
  'higher math',
];

function matchesOptionalChoice(entry: AdmitScheduleEntry, optionalSubjectRaw?: string): boolean {
  const opt = (optionalSubjectRaw || '').trim().toLowerCase();
  if (!opt) return false;
  const hay = `${entry.subjectCode} ${entry.subjectNameBn} ${entry.subjectNameEn}`.toLowerCase();
  if (opt.includes('উচ্চতর') || opt.includes('higher') || opt.includes('126')) {
    return hay.includes('উচ্চতর') || hay.includes('higher') || entry.subjectCode === '126';
  }
  if (opt.includes('কৃষি') || opt.includes('agri') || opt.includes('134')) {
    return hay.includes('কৃষি') || hay.includes('agri') || entry.subjectCode === '134';
  }
  if (opt.includes('গার্হস্থ্য') || opt.includes('home') || opt.includes('151')) {
    return hay.includes('গার্হস্থ্য') || hay.includes('home') || entry.subjectCode === '151';
  }
  if (opt.includes('জীব') || opt.includes('bio') || opt.includes('138')) {
    return hay.includes('জীব') || hay.includes('bio') || entry.subjectCode === '138';
  }
  return hay.includes(opt);
}

/**
 * Resolves the exact personalized list of Exam Routine subjects for a specific student:
 * 1. Substitutes the Religion subject slot with the student's actual faith (`111` Islam, `112` Hindu, `113` Buddhist, `114` Christian)
 *    and skips conflicting religion rows if multiple faiths exist in the master schedule.
 * 2. In Class 9–10, tags the student's chosen `optionalSubject` (`[4th]` / `[৪র্থ]`) and excludes unchosen optional-only subjects
 *    (e.g., if student chose Higher Math as 4th subject, excludes Agriculture Studies / Home Science).
 * 3. Sorts entries chronologically by `examDate` while preserving custom rows cleanly.
 */
export function resolveStudentAdmitSchedule(
  student: Pick<AdmitCardStudent, 'gradeKey' | 'groupBn' | 'religion' | 'optionalSubject'>,
  masterSchedule: AdmitScheduleEntry[],
): AdmitScheduleEntry[] {
  if (!Array.isArray(masterSchedule) || masterSchedule.length === 0) return [];

  const isUpper = student.gradeKey === '9th' || student.gradeKey === '10th';
  const faith = resolveFaithSubjectByReligion(student.religion);
  const studentCurr = getActiveCurriculumSubjects(
    student.gradeKey,
    isUpper ? student.groupBn : 'সাধারণ',
    student.optionalSubject,
    student.religion,
  );
  const currCodeSet = new Set(studentCurr.map((c) => toAsciiDigits(c.code).trim()));

  let religionPlaced = false;
  const resolved: AdmitScheduleEntry[] = [];

  for (const row of masterSchedule) {
    const codeClean = toAsciiDigits(row.subjectCode).trim();
    const combinedText = `${codeClean} ${row.subjectNameBn} ${row.subjectNameEn}`;

    // 1. Religion slot handling: collapse to the student's exact faith on the matching exam date
    if (isReligionSubject(combinedText) || ['111', '112', '113', '114'].includes(codeClean)) {
      const rowRel = getSubjectReligion(combinedText);
      // If master schedule has separate rows per religion, prefer exact match; otherwise map generic religion slot
      const exactFaithExistsInMaster = masterSchedule.some((r) => {
        const rc = toAsciiDigits(r.subjectCode).trim();
        return rc === faith.code || getSubjectReligion(`${r.subjectNameBn} ${r.subjectNameEn}`) === student.religion;
      });
      if (exactFaithExistsInMaster) {
        const isThisExact =
          codeClean === faith.code || (rowRel && rowRel === student.religion);
        if (!isThisExact || religionPlaced) continue;
      } else if (religionPlaced) {
        continue;
      }

      religionPlaced = true;
      const wd = getWeekdayFromDate(row.examDate);
      resolved.push({
        ...row,
        subjectCode: faith.code,
        subjectNameBn: faith.bn,
        subjectNameEn: faith.en,
        dayBn: row.dayBn || wd.bn,
        dayEn: row.dayEn || wd.en,
        isOptional: false,
      });
      continue;
    }

    // 2. Class 9-10 Optional / Elective filtering
    const isChosenOpt = isUpper && matchesOptionalChoice(row, student.optionalSubject);
    if (isUpper && student.optionalSubject) {
      const low = combinedText.toLowerCase();
      const looksStrictlyElective =
        (low.includes('কৃষি') || low.includes('agriculture') || codeClean === '134') ||
        (low.includes('গার্হস্থ্য') || low.includes('home science') || codeClean === '151') ||
        ((student.groupBn !== 'বিজ্ঞান') && (low.includes('উচ্চতর গণিত') || low.includes('higher math') || codeClean === '126'));

      if (looksStrictlyElective && !isChosenOpt && !currCodeSet.has(codeClean)) {
        continue;
      }
      // In Science, if Higher Math exists in schedule alongside Agriculture/Home Science, exclude unchosen optional
      if (
        student.groupBn === 'বিজ্ঞান' &&
        KNOWN_OPTIONAL_KEYWORDS.some((kw) => low.includes(kw)) &&
        !isChosenOpt &&
        (low.includes('কৃষি') || low.includes('agriculture') || low.includes('গার্হস্থ্য') || low.includes('home science'))
      ) {
        continue;
      }
    }

    const wd = getWeekdayFromDate(row.examDate);
    const healedNameEn =
      (codeClean === '150' || row.subjectNameBn?.includes('বাংলাদেশ')) &&
      (!row.subjectNameEn || row.subjectNameEn === 'Bangla')
        ? 'Bangladesh & Global Studies'
        : row.subjectNameEn;
    resolved.push({
      ...row,
      subjectNameEn: healedNameEn,
      dayBn: row.dayBn || wd.bn,
      dayEn: row.dayEn || wd.en,
      isOptional: Boolean(row.isOptional || isChosenOpt),
    });
  }

  // If student has an explicit 4th subject in Class 9-10 that wasn't in masterSchedule yet, append it safely
  if (
    isUpper &&
    student.optionalSubject &&
    student.optionalSubject.trim() &&
    student.optionalSubject.trim() !== 'প্রযোজ্য নয়' &&
    !resolved.some((r) => matchesOptionalChoice(r, student.optionalSubject))
  ) {
    const optNames = resolveSubjectNames(student.optionalSubject);
    const optCode =
      optNames.bn.includes('উচ্চতর') ? '126' :
      optNames.bn.includes('কৃষি') ? '134' :
      optNames.bn.includes('গার্হস্থ্য') ? '151' :
      optNames.bn.includes('জীব') ? '138' : 'OPT';
    resolved.push({
      id: `sched-opt-${optCode}`,
      subjectCode: optCode,
      subjectNameBn: optNames.bn,
      subjectNameEn: optNames.en,
      examDate: '—',
      examTime: resolved[0]?.examTime || '10:00 AM',
      dayBn: '',
      dayEn: '',
      isOptional: true,
    });
  }

  // Sort chronologically by parsed examDate when valid dates exist, keeping undated rows at the end
  return resolved.sort((a, b) => {
    const da = parseDateToUtc(a.examDate);
    const db = parseDateToUtc(b.examDate);
    if (da && db) return da.getTime() - db.getTime();
    if (da && !db) return -1;
    if (!da && db) return 1;
    return 0;
  });
}

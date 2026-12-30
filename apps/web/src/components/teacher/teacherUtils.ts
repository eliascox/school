import { getActiveCurriculumSubjects } from '@/lib/curriculumUtils';
import { isReligionSubject } from '@/lib/religionUtils';
import type {
  ClassTeacherAssignment,
  SubjectAssignment,
  TeacherRecord,
} from '@/services/teacherRBACService';

export type TeacherTab =
  | 'teachers'
  | 'assignments'
  | 'class_teachers'
  | 'permission_test'
  | 'leave_applications'
  | 'audit_trail';

export type TeacherDirectoryFilter =
  | 'all'
  | 'teachers_only'
  | 'staff_only'
  | 'active'
  | 'inactive'
  | 'class_teacher'
  | 'must_change_password';

export interface DynamicConfiguredSubject {
  code: string;
  name: string;
  category: string;
}

export interface TeacherDirectoryCounts {
  all: number;
  teachersOnly: number;
  staffOnly: number;
  active: number;
  inactive: number;
  classTeacher: number;
  mustChangePassword: number;
}

export const TEACHER_DESIGNATION_PRESETS: string[] = [
  'প্রধান শিক্ষক',
  'সহকারী প্রধান শিক্ষক',
  'সিনিয়র শিক্ষক',
  'সহকারী শিক্ষক',
  'সহকারী শিক্ষক (বাংলা)',
  'সহকারী শিক্ষক (ইংরেজি)',
  'সহকারী শিক্ষক (গণিত)',
  'সহকারী শিক্ষক (বিজ্ঞান)',
  'সহকারী শিক্ষক (সমাজবিজ্ঞান)',
  'সহকারী শিক্ষক (ব্যবসায় শিক্ষা)',
  'সহকারী শিক্ষক (ধর্ম)',
  'সহকারী শিক্ষক (আইসিটি)',
  'সহকারী শিক্ষক (শারীরিক শিক্ষা)',
  'সহকারী শিক্ষক (কৃষি শিক্ষা)',
  'সহকারী শিক্ষক (ধর্ম ও নৈতিক শিক্ষা)',
];

export const STAFF_DESIGNATION_PRESETS: string[] = [
  'হিসাবরক্ষক',
  'অফিস সহকারী কাম কম্পিউটার অপারেটর',
  'অফিস সহকারী',
  'সহকারী গ্রন্থাগারিক',
  'ল্যাব সহকারী',
  'অফিস সহায়ক (পিয়ন)',
  'দপ্তরি',
  'নৈশপ্রহরী',
  'আয়া',
  'মালি',
  'পরিচ্ছন্নতাকর্মী',
];

const OFFICE_STAFF_DESIGNATION_KEYWORDS = [
  'অফিস',
  'সহকারী কাম',
  'ক্লার্ক',
  'পিয়ন',
  'পিয়ন',
  'সহায়ক',
  'সহায়ক',
  'দপ্তরি',
  'নৈশপ্রহরী',
  'প্রহরী',
  'গার্ড',
  'আয়া',
  'আয়া',
  'মালি',
  'পরিচ্ছন্নতা',
  'হিসাবরক্ষক',
  'কম্পিউটার অপারেটর',
  'ল্যাব সহকারী',
  'গ্রন্থাগারিক',
  'staff',
  'clerk',
  'office',
  'peon',
  'guard',
  'accountant',
  'librarian',
  'cleaner',
];

export function getEffectiveStaffCategory(
  t: Pick<TeacherRecord, 'staffCategory' | 'designation'>
): 'teacher' | 'staff' {
  if (t.staffCategory === 'staff' || t.staffCategory === 'teacher') {
    return t.staffCategory;
  }
  const lower = String(t.designation ?? '').toLowerCase();
  return OFFICE_STAFF_DESIGNATION_KEYWORDS.some((kw) => lower.includes(kw)) ? 'staff' : 'teacher';
}

export const BLOOD_GROUP_OPTIONS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

export function hasBengaliDigits(value: string): boolean {
  return /[০-৯]/.test(String(value || ''));
}

const CLASS_LABEL_MAP_BN: Record<string, string> = {
  '6th': '৬ষ্ঠ শ্রেণি',
  '7th': '৭ম শ্রেণি',
  '8th': '৮ম শ্রেণি',
  '9th': '৯ম শ্রেণি',
  '10th': '১০ম শ্রেণি',
};

const CLASS_SHORT_MAP_BN: Record<string, string> = {
  '6th': '৬ষ্ঠ',
  '7th': '৭ম',
  '8th': '৮ম',
  '9th': '৯ম',
  '10th': '১০ম',
};

/**
 * Converts Bengali digits (০-৯) into ASCII digits (0-9) for reliable search & parsing.
 */
export function toAsciiDigits(value: string): string {
  return String(value ?? '').replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)));
}

/**
 * Converts ASCII digits (0-9) into Bengali digits (০-৯) for executive display.
 */
export function toBanglaDigits(value: string | number): string {
  return String(value ?? '').replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

/**
 * Generates an easy-to-communicate 8-character temporary teacher password
 * avoiding ambiguous characters (0/O, 1/l/I).
 */
export function generateSecureTeacherPassword(length = 8): string {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz';
  const digits = '23456789';
  const all = letters + digits;
  const targetLen = Math.max(6, length);
  let out = 'T';
  for (let i = 1; i < targetLen - 2; i++) {
    out += all.charAt(Math.floor(Math.random() * all.length));
  }
  out += digits.charAt(Math.floor(Math.random() * digits.length));
  out += digits.charAt(Math.floor(Math.random() * digits.length));
  return out;
}

/**
 * Institutional seniority ranking for Bangladeshi secondary schools:
 * 1. প্রধান শিক্ষক / অধ্যক্ষ
 * 2. সহকারী প্রধান শিক্ষক / উপাধ্যক্ষ
 * 3. সিনিয়র / জ্যেষ্ঠ শিক্ষক
 * 4. সহকারী শিক্ষক
 * 5. গ্রন্থাগারিক / অফিস স্টাফ / অন্যান্য
 */
export function getDesignationSeniorityRank(designation?: string): number {
  const d = String(designation ?? '').trim().toLowerCase();
  if (!d) return 50;
  if (
    (d.includes('সহকারী প্রধান') || d.includes('উপাধ্যক্ষ') || d.includes('assistant head') || d.includes('vice principal'))
  ) {
    return 2;
  }
  if (d.includes('প্রধান শিক্ষক') || d.includes('অধ্যক্ষ') || d.includes('principal') || d.includes('headmaster')) {
    return 1;
  }
  if (d.includes('সিনিয়র') || d.includes('সিনিয়র') || d.includes('জ্যেষ্ঠ') || d.includes('senior')) {
    return 3;
  }
  if (d.includes('সহকারী শিক্ষক') || d.includes('assistant teacher') || d.includes('শিক্ষক') || d.includes('প্রভাষক') || d.includes('lecturer')) {
    return 4;
  }
  if (d.includes('গ্রন্থাগারিক') || d.includes('librarian')) {
    return 5;
  }
  if (d.includes('হিসাবরক্ষক') || d.includes('অফিস সহকারী') || d.includes('অপারেটর') || d.includes('ল্যাব')) {
    return 6;
  }
  if (d.includes('দপ্তরি') || d.includes('পিয়ন') || d.includes('সহায়ক') || d.includes('নৈশপ্রহরী') || d.includes('আয়া') || d.includes('মালি')) {
    return 7;
  }
  return 8;
}

export function isTeacherActiveStatus(status?: string): boolean {
  const s = String(status ?? '').trim().toLowerCase();
  return !['inactive', 'disabled', 'suspended', 'terminated', 'resigned', 'archived'].includes(s);
}

/**
 * Sorts teachers by institutional seniority (Active first -> Designation rank -> Name A-Z).
 */
export function sortTeachersExecutive(teachers: TeacherRecord[]): TeacherRecord[] {
  return [...teachers].sort((a, b) => {
    const activeA = isTeacherActiveStatus(a.status) ? 0 : 1;
    const activeB = isTeacherActiveStatus(b.status) ? 0 : 1;
    if (activeA !== activeB) return activeA - activeB;

    const rankA = getDesignationSeniorityRank(a.designation);
    const rankB = getDesignationSeniorityRank(b.designation);
    if (rankA !== rankB) return rankA - rankB;

    return (a.name || '').localeCompare(b.name || '', 'bn', {
      numeric: true,
      sensitivity: 'base',
    });
  });
}

/**
 * Formats class or class-section IDs into natural Bangla labels.
 * Examples:
 * - '8th-A' -> '৮ম শ্রেণি — শাখা A'
 * - '9th'   -> '৯ম শ্রেণি'
 */
export function formatClassSectionLabelBn(classId: string): string {
  const raw = String(classId ?? '').trim();
  if (!raw) return '';
  const parts = raw.split('-').map((p) => p.trim()).filter(Boolean);
  const baseKey = parts[0] || raw;
  const section = parts.slice(1).join('-');
  const baseLabel = CLASS_LABEL_MAP_BN[baseKey] || baseKey;
  if (section) {
    return `${baseLabel} — শাখা ${section}`;
  }
  return baseLabel;
}

/**
 * Compact Bangla class badge formatter (e.g. '8th' -> '৮ম', '8th-A' -> '৮ম (A)').
 */
export function formatClassShortLabelBn(classId: string): string {
  const raw = String(classId ?? '').trim();
  if (!raw) return '';
  const parts = raw.split('-').map((p) => p.trim()).filter(Boolean);
  const baseKey = parts[0] || raw;
  const section = parts.slice(1).join('-');
  const shortBase = CLASS_SHORT_MAP_BN[baseKey] || baseKey;
  return section ? `${shortBase} (${section})` : shortBase;
}

/**
 * Computes inline filter pill counts for the Teacher Directory.
 */
export function computeTeacherDirectoryCounts(
  teachers: TeacherRecord[],
  classTeachers: ClassTeacherAssignment[]
): TeacherDirectoryCounts {
  const ctTeacherIds = new Set(classTeachers.map((ct) => ct.teacherId));
  let teachersOnly = 0;
  let staffOnly = 0;
  let active = 0;
  let inactive = 0;
  let classTeacher = 0;
  let mustChangePassword = 0;

  for (const t of teachers) {
    if (getEffectiveStaffCategory(t) === 'staff') staffOnly++;
    else teachersOnly++;
    if (isTeacherActiveStatus(t.status)) active++;
    else inactive++;
    if (ctTeacherIds.has(t.id)) classTeacher++;
    if (t.mustChangePassword && t.passwordHash) mustChangePassword++;
  }

  return {
    all: teachers.length,
    teachersOnly,
    staffOnly,
    active,
    inactive,
    classTeacher,
    mustChangePassword,
  };
}

/**
 * Filters teachers by status/role pill, optional designation, and unified search query
 * (supports Bangla/English digits for phone/ID/indexNo, designation, qualification, assigned subjects, and class teacher roles).
 */
export function filterTeacherDirectory(
  teachers: TeacherRecord[],
  subjectAssignments: SubjectAssignment[],
  classTeachers: ClassTeacherAssignment[],
  options: { query?: string; filter?: TeacherDirectoryFilter; designation?: string } = {}
): TeacherRecord[] {
  const filter = options.filter || 'all';
  const designationFilter = (options.designation || 'all').trim();
  const rawQuery = (options.query || '').trim();
  const normalizedQuery = toAsciiDigits(rawQuery).toLowerCase();
  const rawLower = rawQuery.toLowerCase();

  const ctMap = new Map<string, ClassTeacherAssignment[]>();
  for (const ct of classTeachers) {
    const list = ctMap.get(ct.teacherId) || [];
    list.push(ct);
    ctMap.set(ct.teacherId, list);
  }

  const subMap = new Map<string, SubjectAssignment[]>();
  for (const sa of subjectAssignments) {
    const list = subMap.get(sa.teacherId) || [];
    list.push(sa);
    subMap.set(sa.teacherId, list);
  }

  return teachers.filter((t) => {
    const active = isTeacherActiveStatus(t.status);
    if (filter === 'teachers_only' && getEffectiveStaffCategory(t) !== 'teacher') return false;
    if (filter === 'staff_only' && getEffectiveStaffCategory(t) !== 'staff') return false;
    if (filter === 'active' && !active) return false;
    if (filter === 'inactive' && active) return false;
    if (filter === 'class_teacher' && !ctMap.has(t.id)) return false;
    if (filter === 'must_change_password' && (!t.mustChangePassword || !t.passwordHash)) return false;
    if (designationFilter && designationFilter !== 'all' && t.designation !== designationFilter) {
      return false;
    }

    if (!rawQuery) return true;

    const teacherSubs = subMap.get(t.id) || [];
    const teacherCTs = ctMap.get(t.id) || [];

    const haystackParts = [
      t.name,
      t.id,
      t.phone,
      toAsciiDigits(t.phone),
      t.designation,
      t.qualification || '',
      t.indexNo || '',
      toAsciiDigits(t.indexNo || ''),
      t.email || '',
      t.subjectSpecialty || '',
      ...teacherSubs.flatMap((sa) => [
        sa.subjectId,
        sa.classId,
        formatClassSectionLabelBn(sa.classId),
      ]),
      ...teacherCTs.flatMap((ct) => [ct.classId, formatClassSectionLabelBn(ct.classId)]),
    ];

    const haystack = haystackParts.join(' ').toLowerCase();
    const asciiHaystack = toAsciiDigits(haystack);

    return haystack.includes(rawLower) || asciiHaystack.includes(normalizedQuery);
  });
}

/**
 * Loads deduplicated active NCTB curriculum subjects for a class/group,
 * splitting generic religion subjects into Islam & Hindu assignments.
 */
export function getDynamicConfiguredSubjects(
  gradeStr: string,
  group: string = 'all',
  isMounted: boolean = false
): DynamicConfiguredSubject[] {
  const normalized = toAsciiDigits(gradeStr);
  const gradeNum = parseInt(normalized.replace(/\D/g, ''), 10) || 8;

  if (!isMounted && typeof window === 'undefined') return [];

  const groupsToLoad =
    gradeNum >= 9 && group === 'all'
      ? ['science', 'humanities', 'commerce']
      : [gradeNum >= 9 ? group : 'সাধারণ'];

  const seen = new Set<string>();
  const combined: DynamicConfiguredSubject[] = [];

  for (const grp of groupsToLoad) {
    for (const sub of getActiveCurriculumSubjects(gradeStr, grp)) {
      if (seen.has(sub.name)) continue;
      seen.add(sub.name);
      const isRel = isReligionSubject(`${sub.code} ${sub.name}`);
      if (isRel) {
        const relOptions: Array<{ code: string; name: string }> = [
          { code: '111', name: 'ইসলাম ও নৈতিক শিক্ষা' },
          { code: '112', name: 'হিন্দুধর্ম ও নৈতিক শিক্ষা' },
        ];
        for (const relOpt of relOptions) {
          if (!seen.has(relOpt.name)) {
            seen.add(relOpt.name);
            combined.push({ code: relOpt.code, name: relOpt.name, category: sub.category || 'আবশ্যিক' });
          }
        }
      } else {
        combined.push({ code: sub.code, name: sub.name, category: sub.group || sub.category || 'সাধারণ' });
      }
    }
  }

  return combined;
}

export const TEACHER_MODAL_DRAFT_STORAGE_KEY = 'sms_teacher_modal_draft_v1';

export interface TeacherModalDraftSnapshot {
  mode: 'add' | 'edit';
  addForm?: Record<string, any>;
  editData?: Record<string, any>;
  savedAt?: number;
}

/**
 * Persists open Add/Edit Teacher modal state in sessionStorage so opening native
 * OS/mobile file pickers (camera/gallery for photo or signature) never loses user input
 * even if the mobile browser/WebView reloads the page on resume.
 */
export function writeTeacherModalDraft(draft: TeacherModalDraftSnapshot): void {
  if (typeof sessionStorage === 'undefined') return;
  const payload: TeacherModalDraftSnapshot = {
    ...draft,
    savedAt: Date.now(),
  };
  try {
    sessionStorage.setItem(TEACHER_MODAL_DRAFT_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Fallback if huge avatar exceeds sessionStorage quota: keep all text fields + signature!
    try {
      const slim: TeacherModalDraftSnapshot = {
        ...payload,
        ...(payload.addForm ? { addForm: { ...payload.addForm, photoUrl: '' } } : {}),
        ...(payload.editData ? { editData: { ...payload.editData, photoUrl: '' } } : {}),
      };
      sessionStorage.setItem(TEACHER_MODAL_DRAFT_STORAGE_KEY, JSON.stringify(slim));
    } catch {}
  }
}

export function readTeacherModalDraft(): TeacherModalDraftSnapshot | null {
  if (typeof sessionStorage === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(TEACHER_MODAL_DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as TeacherModalDraftSnapshot;
    if (!parsed || (parsed.mode !== 'add' && parsed.mode !== 'edit')) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearTeacherModalDraft(): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.removeItem(TEACHER_MODAL_DRAFT_STORAGE_KEY);
  } catch {}
}


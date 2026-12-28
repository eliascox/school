import type { ClassItem } from '@/services/classSectionService';
import type { RoutineSlot, TeacherSlotAvailability } from '@/services/routineService';

export type RoutineTabId =
  | 'class_grid'
  | 'master_grid'
  | 'teacher_view'
  | 'substitution'
  | 'setup';

export type RoutinePrintMode =
  | 'current_class'
  | 'all_classes'
  | 'current_teacher'
  | 'all_teachers'
  | 'master_day'
  | 'master_week'
  | 'substitution';

export interface ClassOption {
  classId: string;
  grade: string;
  gradeNumber: number;
  branch: string;
  label: string;
  shortLabel: string;
  defaultRoom: string;
}

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

export const GRADE_NUM_MAP: Record<number, string> = {
  6: '6th',
  7: '7th',
  8: '8th',
  9: '9th',
  10: '10th',
};

const GRADE_LABEL_BN: Record<string, string> = {
  '6th': '৬ষ্ঠ শ্রেণি',
  '7th': '৭ম শ্রেণি',
  '8th': '৮ম শ্রেণি',
  '9th': '৯ম শ্রেণি',
  '10th': '১০ম শ্রেণি',
};

const GRADE_SHORT_BN: Record<string, string> = {
  '6th': '৬ষ্ঠ',
  '7th': '৭ম',
  '8th': '৮ম',
  '9th': '৯ম',
  '10th': '১০ম',
};

const BRANCH_LABEL_BN: Record<string, string> = {
  A: 'ক শাখা',
  B: 'খ শাখা',
  C: 'গ শাখা',
  Science: 'বিজ্ঞান',
  Humanities: 'মানবিক',
  Commerce: 'ব্যবসায় শিক্ষা',
};

export function toBanglaDigits(value: string | number | null | undefined): string {
  return String(value ?? '').replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

export function toAsciiDigits(value: string | number | null | undefined): string {
  return String(value ?? '').replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)));
}

export type RoutineCanonicalGroup =
  | 'বিজ্ঞান'
  | 'মানবিক'
  | 'ব্যবসায় শিক্ষা'
  | 'সাধারণ';

export function normalizeBanglaGroupText(text?: string | null): string {
  return String(text || '')
    .replace(/য়/g, 'য়')
    .replace(/\u09AF\u09BC/g, 'য়')
    .trim();
}

export function normalizeBranch(secName: string): string {
  const s = String(secName || '').trim();
  const norm = normalizeBanglaGroupText(s).toLowerCase();
  // Always check explicit Class 9-10 group keywords BEFORE generic "Section A/B/C"
  // so "Section A (বিজ্ঞান)" maps to "Science" instead of "A".
  if (/science|বিজ্ঞান/i.test(norm)) return 'Science';
  if (/humanities|arts|মানবিক/i.test(norm)) return 'Humanities';
  if (/commerce|business|ব্যবসায়|ব্যবসায়/i.test(norm)) return 'Commerce';
  if (/section\s*a|ক\s*শাখা/i.test(s) || s === 'A') return 'A';
  if (/section\s*b|খ\s*শাখা/i.test(s) || s === 'B') return 'B';
  if (/section\s*c|গ\s*শাখা/i.test(s) || s === 'C') return 'C';
  return s || 'A';
}

export function branchToGroup(branch: string): RoutineCanonicalGroup {
  const norm = normalizeBanglaGroupText(branch).toLowerCase();
  if (/science|বিজ্ঞান/i.test(norm)) return 'বিজ্ঞান';
  if (/commerce|business|ব্যবসায়|ব্যবসায়/i.test(norm)) return 'ব্যবসায় শিক্ষা';
  if (/humanities|arts|মানবিক/i.test(norm)) return 'মানবিক';
  return 'সাধারণ';
}

export function resolveClassGroupForRoutine(
  classOption?: Pick<ClassOption, 'grade' | 'branch' | 'label'> | null
): RoutineCanonicalGroup {
  if (!classOption) return 'সাধারণ';
  const combined = `${classOption.branch || ''} ${classOption.label || ''}`;
  return branchToGroup(combined);
}

export function getRoutineSubjectGroupBadge(
  group?: string,
  category?: string
): {
  labelBn: string;
  chipClass: string;
  accentBorderClass: string;
  dotClass: string;
} {
  const normGrp = normalizeBanglaGroupText(group || '').toLowerCase();
  const cat = String(category || '').trim();
  const isElective = cat === '৪র্থ বিষয়' || cat === 'ঐচ্ছিক' || cat === '4th Subject';

  if (/science|বিজ্ঞান/i.test(normGrp)) {
    return {
      labelBn: isElective ? 'বিজ্ঞান • ৪র্থ' : 'বিজ্ঞান',
      chipClass:
        'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/70',
      accentBorderClass: 'border-l-emerald-500',
      dotClass: 'bg-emerald-500',
    };
  }
  if (/humanities|arts|মানবিক/i.test(normGrp)) {
    return {
      labelBn: isElective ? 'মানবিক • ৪র্থ' : 'মানবিক',
      chipClass:
        'bg-violet-50 dark:bg-violet-950/50 text-violet-800 dark:text-violet-300 border-violet-200 dark:border-violet-800/70',
      accentBorderClass: 'border-l-violet-500',
      dotClass: 'bg-violet-500',
    };
  }
  if (/commerce|business|ব্যবসায়|ব্যবসায়/i.test(normGrp)) {
    return {
      labelBn: isElective ? 'ব্যবসায় • ৪র্থ' : 'ব্যবসায় শিক্ষা',
      chipClass:
        'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800/70',
      accentBorderClass: 'border-l-amber-500',
      dotClass: 'bg-amber-500',
    };
  }
  if (isElective) {
    return {
      labelBn: '৪র্থ / ঐচ্ছিক',
      chipClass:
        'bg-sky-50 dark:bg-sky-950/50 text-sky-800 dark:text-sky-300 border-sky-200 dark:border-sky-800/70',
      accentBorderClass: 'border-l-sky-500',
      dotClass: 'bg-sky-500',
    };
  }
  return {
    labelBn: 'আবশ্যিক',
    chipClass:
      'bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700',
    accentBorderClass: 'border-l-slate-300 dark:border-l-slate-600',
    dotClass: 'bg-slate-400',
  };
}

export function formatBranchLabelBn(branch: string): string {
  const clean = normalizeBranch(branch);
  return BRANCH_LABEL_BN[clean] || branch || 'ক শাখা';
}

export function formatClassIdBn(classId: string, classOptions?: ClassOption[]): string {
  if (classOptions) {
    const found = classOptions.find((o) => o.classId === classId);
    if (found) return found.label;
  }
  const parts = String(classId || '').split('-');
  const grade = parts[0] || classId;
  const branch = parts.slice(1).join('-');
  const gBn = GRADE_LABEL_BN[grade] || grade;
  if (!branch) return gBn;
  return `${gBn} — ${formatBranchLabelBn(branch)}`;
}

/**
 * Builds an ordered list of all Class + Section options across Grades 6–10
 * from `classSectionService` merged with any existing routine slots.
 */
export function buildClassOptions(classes: ClassItem[], routines: RoutineSlot[]): ClassOption[] {
  const map = new Map<string, ClassOption>();

  for (const c of classes) {
    const gradeNum = Number(c.gradeNumber) || parseInt(String(c.id).replace(/\D/g, ''), 10) || 6;
    const grade = GRADE_NUM_MAP[gradeNum] || `${gradeNum}th`;
    const gradeBn = c.nameBn || GRADE_LABEL_BN[grade] || c.name;
    const shortGrade = GRADE_SHORT_BN[grade] || gradeBn;

    if (c.sections && c.sections.length > 0) {
      for (const sec of c.sections) {
        const branch = normalizeBranch(sec.name);
        const classId = `${grade}-${branch}`;
        const branchBn = formatBranchLabelBn(branch);
        if (!map.has(classId)) {
          map.set(classId, {
            classId,
            grade,
            gradeNumber: gradeNum,
            branch,
            label: `${gradeBn} — ${branchBn}`,
            shortLabel: `${shortGrade} (${branchBn})`,
            defaultRoom: (sec.room || '').replace(/^রুম\s*/i, '').trim() || '১০১',
          });
        }
      }
    } else {
      const classId = `${grade}-A`;
      if (!map.has(classId)) {
        map.set(classId, {
          classId,
          grade,
          gradeNumber: gradeNum,
          branch: 'A',
          label: `${gradeBn} — ক শাখা`,
          shortLabel: `${shortGrade} (ক শাখা)`,
          defaultRoom: '১০১',
        });
      }
    }
  }

  for (const slot of routines) {
    if (!map.has(slot.classId)) {
      const gradeNum = parseInt(String(slot.grade || slot.classId).replace(/\D/g, ''), 10) || 6;
      const grade = slot.grade || GRADE_NUM_MAP[gradeNum] || `${gradeNum}th`;
      const branch = slot.branch || normalizeBranch(slot.classId.split('-')[1] || 'A');
      const gradeBn = GRADE_LABEL_BN[grade] || grade;
      const shortGrade = GRADE_SHORT_BN[grade] || grade;
      const branchBn = formatBranchLabelBn(branch);
      map.set(slot.classId, {
        classId: slot.classId,
        grade,
        gradeNumber: gradeNum,
        branch,
        label: `${gradeBn} — ${branchBn}`,
        shortLabel: `${shortGrade} (${branchBn})`,
        defaultRoom: slot.roomNo || '১০১',
      });
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    if (a.gradeNumber !== b.gradeNumber) return a.gradeNumber - b.gradeNumber;
    return a.classId.localeCompare(b.classId);
  });
}

export interface TeacherCandidateFilterOptions {
  query?: string;
  freeOnly?: boolean;
  assignedOnly?: boolean;
  targetGrade?: string;
  targetSubject?: string;
}

/**
 * Checks whether a teacher has an RBAC subject assignment matching the target grade/subject.
 */
export function isTeacherAssignedForContext(
  candidate: TeacherSlotAvailability,
  targetGrade?: string,
  targetSubject?: string
): boolean {
  const gNorm = (targetGrade || '').trim().toLowerCase();
  const sNorm = (targetSubject || '').trim().toLowerCase();
  if (candidate.assignedSubjects.length === 0) return false;

  return candidate.assignedSubjects.some((sa) => {
    const saGrade = (sa.classId || '').trim().toLowerCase();
    const saSub = (sa.subjectId || '').trim().toLowerCase();
    const gradeMatch = !gNorm || saGrade === gNorm || saGrade.startsWith(gNorm);
    const subjectMatch =
      !sNorm || saSub === sNorm || saSub.includes(sNorm) || sNorm.includes(saSub);
    return gradeMatch && subjectMatch;
  });
}

/**
 * Filters and ranks teacher candidates inside the Routine Slot Editor:
 * - Free-only toggle ("শুধু এই পিরিয়ডে ফ্রি")
 * - Assigned-only toggle ("বিষয়ভিত্তিক নির্ধারিত শিক্ষক")
 * - Bilingual search across name, designation, phone, and assigned subjects
 * - Ranks assigned + free teachers first, followed by other free teachers, then busy teachers.
 */
export function filterTeacherCandidates(
  candidates: TeacherSlotAvailability[],
  options: TeacherCandidateFilterOptions = {}
): TeacherSlotAvailability[] {
  const rawQ = (options.query || '').trim();
  const qLower = rawQ.toLowerCase();
  const qAscii = toAsciiDigits(rawQ).toLowerCase();

  const filtered = candidates.filter((c) => {
    if (options.freeOnly && !c.isFree) return false;

    if (options.assignedOnly) {
      const assignedMatch = isTeacherAssignedForContext(
        c,
        options.targetGrade,
        options.targetSubject
      );
      if (!assignedMatch) return false;
    }

    if (!rawQ) return true;

    const haystack = [
      c.teacher.name,
      c.teacher.id,
      c.teacher.designation,
      c.teacher.phone,
      toAsciiDigits(c.teacher.phone),
      ...c.assignedSubjects.map((sa) => `${sa.classId} ${sa.subjectId}`),
    ]
      .join(' ')
      .toLowerCase();

    return haystack.includes(qLower) || toAsciiDigits(haystack).includes(qAscii);
  });

  return [...filtered].sort((a, b) => {
    const aAssigned = isTeacherAssignedForContext(a, options.targetGrade, options.targetSubject) ? 1 : 0;
    const bAssigned = isTeacherAssignedForContext(b, options.targetGrade, options.targetSubject) ? 1 : 0;
    if (a.isFree !== b.isFree) return a.isFree ? -1 : 1;
    if (aAssigned !== bAssigned) return bAssigned - aAssigned;
    return a.dayLoad - b.dayLoad;
  });
}

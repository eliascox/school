export type ExamRoutineGradeKey = '6th' | '7th' | '8th' | '9th' | '10th';

export interface ExamRoutineEntry {
  id: string;
  subjectName: string;
  subjectCode?: string;
  examDate: string; // YYYY-MM-DD
  dayLabelBn: string;
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  note?: string;
}

export interface AutoFillExamRoutineOptions {
  subjects: Array<{ name: string; code?: string }>;
  startDate: string; // YYYY-MM-DD
  startTime?: string; // default '10:00'
  endTime?: string; // default '13:00'
  /** JS weekday numbers to skip: 5 = Friday, 6 = Saturday */
  skipWeekdays?: number[];
  /** Gap days between consecutive exams (0 = next valid day, 1 = 1 study gap day) */
  gapDays?: number;
}

export const EXAM_ROUTINES_STORAGE_KEY = 'sms_exam_routines_v1';

const BN_WEEKDAYS = [
  'রবিবার',
  'সোমবার',
  'মঙ্গলবার',
  'বুধবার',
  'বৃহস্পতিবার',
  'শুক্রবার',
  'শনিবার',
];

function parseIsoUtcDate(isoDate: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDate || '').trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const d = new Date(Date.UTC(year, month - 1, day));
  if (
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() !== month - 1 ||
    d.getUTCDate() !== day
  ) {
    return null;
  }
  return d;
}

function formatIsoUtcDate(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getBanglaWeekdayLabel(isoDate: string): string {
  const d = parseIsoUtcDate(isoDate);
  if (!d) return '';
  return BN_WEEKDAYS[d.getUTCDay()] || '';
}

export function isSkippedWeekday(isoDate: string, skipWeekdays: number[] = [5, 6]): boolean {
  const d = parseIsoUtcDate(isoDate);
  if (!d) return false;
  return skipWeekdays.includes(d.getUTCDay());
}

/**
 * Auto-fills sequential exam dates starting from `startDate`, automatically skipping
 * configured weekend days (Friday=5 and Saturday=6 by default in Bangladesh).
 */
export function generateAutoFilledExamRoutine(
  options: AutoFillExamRoutineOptions,
): ExamRoutineEntry[] {
  const baseDate = parseIsoUtcDate(options.startDate);
  if (!baseDate || !Array.isArray(options.subjects) || options.subjects.length === 0) {
    return [];
  }

  const startTime = options.startTime?.trim() || '10:00';
  const endTime = options.endTime?.trim() || '13:00';
  const skipWeekdays = options.skipWeekdays ?? [5, 6];
  const gapDays = Math.max(0, Math.min(7, Math.floor(options.gapDays ?? 0)));

  const cursor = new Date(baseDate.getTime());
  const entries: ExamRoutineEntry[] = [];

  for (let i = 0; i < options.subjects.length; i++) {
    // Advance past skipped weekdays safely (guard against infinite loop if all 7 days skipped)
    let guard = 0;
    while (skipWeekdays.includes(cursor.getUTCDay()) && guard < 14) {
      cursor.setUTCDate(cursor.getUTCDate() + 1);
      guard++;
    }

    const iso = formatIsoUtcDate(cursor);
    const subj = options.subjects[i];
    entries.push({
      id: `ER-${i + 1}-${subj.code || subj.name.slice(0, 6)}`,
      subjectName: subj.name,
      subjectCode: subj.code || '',
      examDate: iso,
      dayLabelBn: BN_WEEKDAYS[cursor.getUTCDay()] || '',
      startTime,
      endTime,
      note: '',
    });

    // Move to next exam date (+1 day plus configured study gap days)
    cursor.setUTCDate(cursor.getUTCDate() + 1 + gapDays);
  }

  return entries;
}

export function buildExamRoutineStorageKey(examTitle: string, grade: string): string {
  return `${String(examTitle || '').trim().toLowerCase()}__${String(grade || '').trim().toLowerCase()}`;
}

export function loadAllExamRoutines(): Record<string, ExamRoutineEntry[]> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(EXAM_ROUTINES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, ExamRoutineEntry[]>) : {};
  } catch {
    return {};
  }
}

export function getStoredExamRoutine(examTitle: string, grade: string): ExamRoutineEntry[] {
  const all = loadAllExamRoutines();
  return all[buildExamRoutineStorageKey(examTitle, grade)] || [];
}

export function saveStoredExamRoutine(
  examTitle: string,
  grade: string,
  entries: ExamRoutineEntry[],
): void {
  if (typeof window === 'undefined') return;
  try {
    const all = loadAllExamRoutines();
    all[buildExamRoutineStorageKey(examTitle, grade)] = entries;
    localStorage.setItem(EXAM_ROUTINES_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Ignore storage quota errors
  }
}

export function copyExamRoutineToGrade(
  examTitle: string,
  sourceEntries: ExamRoutineEntry[],
  targetGrade: string,
): ExamRoutineEntry[] {
  const cloned = sourceEntries.map((item, idx) => ({
    ...item,
    id: `ER-CP-${targetGrade}-${idx + 1}`,
  }));
  saveStoredExamRoutine(examTitle, targetGrade, cloned);
  return cloned;
}

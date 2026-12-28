export type ExamRoutineGradeKey = '6th' | '7th' | '8th' | '9th' | '10th';
export type ExamRoutineShift = 'morning' | 'afternoon';

export interface ExamRoutineEntry {
  id: string;
  subjectName: string;
  subjectCode?: string;
  examDate: string; // YYYY-MM-DD
  dayLabelBn: string;
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  shift?: ExamRoutineShift;
  note?: string;
}

export interface AutoFillExamRoutineOptions {
  subjects: Array<{ name: string; code?: string; shift?: ExamRoutineShift }>;
  startDate: string; // YYYY-MM-DD
  startTime?: string; // default '10:00'
  endTime?: string; // default '13:00'
  afternoonStartTime?: string; // default '14:00'
  afternoonEndTime?: string; // default '17:00'
  /** JS weekday numbers to skip: 5 = Friday, 6 = Saturday */
  skipWeekdays?: number[];
  /** Gap days between consecutive exams (0 = next valid day, 1 = 1 study gap day) */
  gapDays?: number;
}

export const EXAM_ROUTINES_STORAGE_KEY = 'sms_exam_routines_v1';

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

const BN_WEEKDAYS = [
  'রবিবার',
  'সোমবার',
  'মঙ্গলবার',
  'বুধবার',
  'বৃহস্পতিবার',
  'শুক্রবার',
  'শনিবার',
];

function toBnDigits(value: string | number): string {
  return String(value).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

function parseTimeToMinutes(hhmm?: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '').trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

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

export function inferExamRoutineShift(startTime?: string): ExamRoutineShift {
  const mins = parseTimeToMinutes(startTime);
  if (mins !== null && mins >= 12 * 60 + 30) {
    return 'afternoon';
  }
  return 'morning';
}

export function resolveEntryShift(entry: Pick<ExamRoutineEntry, 'shift' | 'startTime'>): ExamRoutineShift {
  return entry.shift === 'afternoon' || entry.shift === 'morning'
    ? entry.shift
    : inferExamRoutineShift(entry.startTime);
}

export function formatExamDateBn(isoDate: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDate || '').trim());
  if (!m) return toBnDigits(isoDate || '');
  return `${toBnDigits(m[3])}/${toBnDigits(m[2])}/${toBnDigits(m[1])}`;
}

function formatClock12Bn(hhmm: string): string {
  const mins = parseTimeToMinutes(hhmm);
  if (mins === null) return toBnDigits(hhmm || '');
  const h24 = Math.floor(mins / 60);
  const min = mins % 60;
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${toBnDigits(String(h12).padStart(2, '0'))}:${toBnDigits(String(min).padStart(2, '0'))}`;
}

export function formatExamTimeRangeBn(
  startTime: string,
  endTime: string,
  shift?: ExamRoutineShift,
): string {
  const effectiveShift = shift || inferExamRoutineShift(startTime);
  const prefix = effectiveShift === 'afternoon' ? 'বিকাল' : 'সকাল';
  return `${prefix} ${formatClock12Bn(startTime)} – ${formatClock12Bn(endTime)}`;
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
 * Respects per-subject morning/afternoon shift presets.
 */
export function generateAutoFilledExamRoutine(
  options: AutoFillExamRoutineOptions,
): ExamRoutineEntry[] {
  const baseDate = parseIsoUtcDate(options.startDate);
  if (!baseDate || !Array.isArray(options.subjects) || options.subjects.length === 0) {
    return [];
  }

  const morningStart = options.startTime?.trim() || '10:00';
  const morningEnd = options.endTime?.trim() || '13:00';
  const afternoonStart = options.afternoonStartTime?.trim() || '14:00';
  const afternoonEnd = options.afternoonEndTime?.trim() || '17:00';
  const skipWeekdays = options.skipWeekdays ?? [5, 6];
  const gapDays = Math.max(0, Math.min(7, Math.floor(options.gapDays ?? 0)));

  const cursor = new Date(baseDate.getTime());
  const entries: ExamRoutineEntry[] = [];

  for (let i = 0; i < options.subjects.length; i++) {
    let guard = 0;
    while (skipWeekdays.includes(cursor.getUTCDay()) && guard < 14) {
      cursor.setUTCDate(cursor.getUTCDate() + 1);
      guard++;
    }

    const iso = formatIsoUtcDate(cursor);
    const subj = options.subjects[i];
    const shift: ExamRoutineShift = subj.shift === 'afternoon' ? 'afternoon' : 'morning';
    entries.push({
      id: `ER-${i + 1}-${subj.code || subj.name.slice(0, 6)}`,
      subjectName: subj.name,
      subjectCode: subj.code || '',
      examDate: iso,
      dayLabelBn: BN_WEEKDAYS[cursor.getUTCDay()] || '',
      startTime: shift === 'afternoon' ? afternoonStart : morningStart,
      endTime: shift === 'afternoon' ? afternoonEnd : morningEnd,
      shift,
      note: '',
    });

    cursor.setUTCDate(cursor.getUTCDate() + 1 + gapDays);
  }

  return entries;
}

/**
 * Reorders exam routine entries via drag-and-drop or up/down buttons.
 * - `moveWithDate: true` (default): moves subject together with its date, weekday, shift, and time.
 * - `moveWithDate: false`: moves the subject (and its shift/time preference) while keeping each row's date slot fixed.
 */
export function reorderExamRoutineEntries(
  entries: ExamRoutineEntry[],
  fromIndex: number,
  toIndex: number,
  options?: { moveWithDate?: boolean },
): ExamRoutineEntry[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= entries.length ||
    toIndex >= entries.length ||
    fromIndex === toIndex
  ) {
    return entries;
  }

  const moveWithDate = options?.moveWithDate !== false;
  const next = [...entries];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);

  if (moveWithDate) {
    return next;
  }

  // Keep original row date & weekday slots fixed while subjects move into them
  return next.map((row, idx) => ({
    ...row,
    examDate: entries[idx].examDate,
    dayLabelBn: entries[idx].dayLabelBn,
  }));
}

/**
 * Reassigns sequential exam dates to the existing row order (skipping Fri/Sat + gapDays),
 * while preserving each row's individual morning/afternoon shift, custom times, and notes.
 */
export function reflowExamRoutineDates(
  entries: ExamRoutineEntry[],
  options: {
    startDate: string;
    skipWeekdays?: number[];
    gapDays?: number;
  },
): ExamRoutineEntry[] {
  const baseDate = parseIsoUtcDate(options.startDate);
  if (!baseDate || entries.length === 0) return entries;

  const skipWeekdays = options.skipWeekdays ?? [5, 6];
  const gapDays = Math.max(0, Math.min(7, Math.floor(options.gapDays ?? 0)));
  const cursor = new Date(baseDate.getTime());

  return entries.map((row) => {
    let guard = 0;
    while (skipWeekdays.includes(cursor.getUTCDay()) && guard < 14) {
      cursor.setUTCDate(cursor.getUTCDate() + 1);
      guard++;
    }
    const iso = formatIsoUtcDate(cursor);
    const updated: ExamRoutineEntry = {
      ...row,
      examDate: iso,
      dayLabelBn: BN_WEEKDAYS[cursor.getUTCDay()] || '',
    };
    cursor.setUTCDate(cursor.getUTCDate() + 1 + gapDays);
    return updated;
  });
}

/**
 * Detects duplicate/overlapping exam time conflicts on the same date.
 * Importantly, 1 Morning + 1 Afternoon exam on the same date do NOT conflict.
 */
export function findExamRoutineSlotConflicts(entries: ExamRoutineEntry[]): Set<string> {
  const conflictIds = new Set<string>();
  const byDate = new Map<string, ExamRoutineEntry[]>();

  for (const row of entries) {
    if (!row.examDate) continue;
    const list = byDate.get(row.examDate) || [];
    list.push(row);
    byDate.set(row.examDate, list);
  }

  for (const rows of byDate.values()) {
    if (rows.length < 2) continue;
    for (let i = 0; i < rows.length; i++) {
      for (let j = i + 1; j < rows.length; j++) {
        const a = rows[i];
        const b = rows[j];
        const aShift = resolveEntryShift(a);
        const bShift = resolveEntryShift(b);
        const aStart = parseTimeToMinutes(a.startTime);
        const aEnd = parseTimeToMinutes(a.endTime);
        const bStart = parseTimeToMinutes(b.startTime);
        const bEnd = parseTimeToMinutes(b.endTime);

        const timesOverlap =
          aStart !== null && aEnd !== null && bStart !== null && bEnd !== null
            ? aStart < bEnd && bStart < aEnd
            : aShift === bShift;

        if (timesOverlap || aShift === bShift) {
          conflictIds.add(a.id);
          conflictIds.add(b.id);
        }
      }
    }
  }

  return conflictIds;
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

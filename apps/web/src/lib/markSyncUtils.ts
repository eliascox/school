/**
 * Mark-entry storage-key helpers.
 *
 * Classes 6-8 have no science/humanities/commerce group: their marks are
 * saved only under group 'সাধারণ' (and ''). A stale snapshot under a
 * science-group key must never shadow the real marks.
 */

export const GENERAL_GROUP = 'সাধারণ';
export const STALE_GROUPS_6_TO_8 = ['science', 'humanities', 'commerce'];

export function isClass9or10Grade(grade: string): boolean {
  return grade === '9th' || grade === '10th';
}

/** Groups the mark-entry page actually saves under, in preference order. */
export function saveGroupsForGrade(grade: string, selectedGroup: string): string[] {
  if (!isClass9or10Grade(grade)) return [GENERAL_GROUP, ''];
  const bn =
    selectedGroup === 'science'
      ? 'বিজ্ঞান'
      : selectedGroup === 'humanities'
        ? 'মানবিক'
        : selectedGroup === 'commerce'
          ? 'ব্যবসায় শিক্ষা'
          : selectedGroup;
  return Array.from(new Set([selectedGroup, bn, '']));
}

/** Group value to put in a sync-queue payload (matches the save keys). */
export function enqueueGroupForGrade(grade: string, selectedGroup: string): string {
  return isClass9or10Grade(grade) ? selectedGroup : GENERAL_GROUP;
}

export function markStorageKey(
  exam: string,
  grade: string,
  branch: string,
  group: string,
  ident: string,
): string {
  return `sms_marks_${exam}_${grade}_${branch}_${group}_${ident}`;
}

/** All keys a replay/load should consider, real save keys first. */
export function candidateMarkKeys(
  exam: string,
  grade: string,
  branch: string,
  selectedGroup: string,
  idents: string[],
): string[] {
  const groups = isClass9or10Grade(grade)
    ? saveGroupsForGrade(grade, selectedGroup)
    : [GENERAL_GROUP, '', ...STALE_GROUPS_6_TO_8];
  const keys: string[] = [];
  for (const ident of idents) {
    if (!ident) continue;
    for (const group of groups) keys.push(markStorageKey(exam, grade, branch, group, ident));
  }
  return Array.from(new Set(keys));
}

export function isStaleGroupMarkKey(key: string, grade: string): boolean {
  if (isClass9or10Grade(grade)) return false;
  return STALE_GROUPS_6_TO_8.some((g) => key.includes(`_${grade}_`) && key.includes(`_${g}_`));
}

export interface MarkRowLike {
  id?: string;
  roll?: string;
  written?: number;
  mcq?: number;
  practical?: number;
  total?: number;
}

export function rowMarkSum(row: MarkRowLike | undefined | null): number {
  if (!row) return 0;
  const parts = [row.written, row.mcq, row.practical].map((v) =>
    typeof v === 'number' && Number.isFinite(v) ? v : 0,
  );
  const sum = parts.reduce((a, b) => a + b, 0);
  return sum > 0 ? sum : typeof row.total === 'number' ? row.total : 0;
}

/**
 * Merge mark rows from several candidate snapshots. Per student the row
 * with the higher non-zero marks wins, so a stale all-zero/partial
 * snapshot can never shadow real marks. Earlier lists win ties, so pass
 * the real save-key snapshot first.
 */
export function mergeMarkRows<T extends MarkRowLike>(lists: T[][]): Map<string, T> {
  const byKey = new Map<string, T>();
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const row of list) {
      if (!row) continue;
      for (const id of [row.roll, row.id]) {
        if (!id) continue;
        const key = String(id);
        const existing = byKey.get(key);
        if (!existing || rowMarkSum(row) > rowMarkSum(existing)) {
          byKey.set(key, row);
        }
      }
    }
  }
  return byKey;
}

export function marksValueSum(value: string | null | undefined): number {
  if (!value) return 0;
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) return 0;
    return parsed.reduce((acc: number, r: MarkRowLike) => acc + rowMarkSum(r), 0);
  } catch {
    return 0;
  }
}

/**
 * Decide whether a pulled cloud mark value may overwrite the local one.
 * Local wins when it was saved after the cloud copy, or when the cloud
 * copy is all-zero while local holds real marks (older/empty snapshot).
 */
export function shouldApplyCloudMark(args: {
  localValue: string | null;
  cloudValue: string;
  localSavedAt?: number;
  cloudSavedAt?: number;
}): boolean {
  const { localValue, cloudValue, localSavedAt, cloudSavedAt } = args;
  if (!localValue) return true;
  if (localValue === cloudValue) return true;
  if (
    typeof localSavedAt === 'number' &&
    typeof cloudSavedAt === 'number' &&
    localSavedAt > cloudSavedAt
  ) {
    return false;
  }
  if (marksValueSum(cloudValue) === 0 && marksValueSum(localValue) > 0) return false;
  return true;
}

export const MARK_SAVED_AT_KEY = 'sms_marks_saved_at';

export function readMarkSavedAt(): Record<string, number> {
  try {
    const raw = localStorage.getItem(MARK_SAVED_AT_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function stampMarkKeysSaved(keys: string[], at: number = Date.now()): void {
  try {
    const map = readMarkSavedAt();
    keys.forEach((k) => {
      map[k] = at;
    });
    localStorage.setItem(MARK_SAVED_AT_KEY, JSON.stringify(map));
  } catch {}
}

const BENGALI_DIGITS = '০১২৩৪৫৬৭৮৯';

/**
 * Normalize a roll for matching: Bengali digits -> English, drop leading
 * zeros and any non-digit noise. Excel turns a quoted "01" roll into 1
 * when a CSV template is edited and re-saved, so exact string matching
 * silently dropped rolls 1-9 in bulk import while 10+ matched.
 * Returns '' when there is no usable roll number.
 */
export function normalizeRollNumber(roll: unknown): string {
  if (roll === null || roll === undefined) return '';
  const en = String(roll).replace(/[০-৯]/g, (d) => String(BENGALI_DIGITS.indexOf(d)));
  const digits = en.replace(/[^0-9]/g, '');
  if (!digits) return '';
  return String(parseInt(digits, 10));
}

export function rollsMatch(a: unknown, b: unknown): boolean {
  const na = normalizeRollNumber(a);
  return na !== '' && na === normalizeRollNumber(b);
}

/** Minimal RFC-4180 CSV parser: quoted fields, embedded commas/newlines, BOM. */
export function parseCsvRows(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += ch;
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field); field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  return rows.map((r) => r.map((c) => c.trim()));
}

/**
 * Mark-entry storage-key helpers.
 *
 * Classes 6-8 have no science/humanities/commerce group: their marks are
 * saved only under group 'সাধারণ' (and ''). A stale snapshot under a
 * science-group key must never shadow the real marks.
 */

import {
  type MarkSpecialStatus,
  normalizeMarkSpecialStatus,
} from '@/lib/markStatusUtils';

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

/**
 * Canonical groups for new local + Cloud Firestore mark writes.
 * Omits the redundant empty-group ('') duplicate while keeping both English and
 * Bengali group tokens for Classes 9-10 and 'সাধারণ' for Classes 6-8 so all readers hit O(1).
 */
export function canonicalGroupsForGrade(grade: string, selectedGroup: string): string[] {
  if (!isClass9or10Grade(grade)) return [GENERAL_GROUP];
  const normalized =
    selectedGroup === 'বিজ্ঞান'
      ? 'science'
      : selectedGroup === 'মানবিক'
        ? 'humanities'
        : selectedGroup === 'ব্যবসায় শিক্ষা' || selectedGroup === 'ব্যবসায় শিক্ষা'
          ? 'commerce'
          : selectedGroup || 'science';
  const bn =
    normalized === 'science'
      ? 'বিজ্ঞান'
      : normalized === 'humanities'
        ? 'মানবিক'
        : normalized === 'commerce'
          ? 'ব্যবসায় শিক্ষা'
          : normalized;
  return Array.from(new Set([normalized, bn].filter(Boolean)));
}

/**
 * Build canonical `sms_marks_*` keys for a single subject (2-4 keys instead of 57+ alias copies).
 * Read-time synonym resolution in `getUniversalStudentMark` & `candidateMarkKeys` already maps
 * every legacy code/name alias without duplicating 50+ full-class blobs in Firestore.
 */
export function canonicalMarkKeysForSubject(params: {
  exam: string;
  grade: string;
  branch: string;
  selectedGroup: string;
  subjectCode?: string;
  subjectName?: string;
  fallbackIdent?: string;
}): string[] {
  const { exam, grade, branch, selectedGroup, subjectCode, subjectName, fallbackIdent } = params;
  const groups = canonicalGroupsForGrade(grade, selectedGroup);
  const idents = Array.from(
    new Set(
      [subjectCode, subjectName, fallbackIdent]
        .map((s) => (typeof s === 'string' ? s.trim() : ''))
        .filter(Boolean),
    ),
  );
  const keys: string[] = [];
  for (const gp of groups) {
    for (const ident of idents) {
      keys.push(markStorageKey(exam, grade, branch, gp, ident));
    }
  }
  return Array.from(new Set(keys));
}

function fnv1aHex64(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code & 0xff;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

/**
 * Encodes a `sms_marks_*` or `sms_attendance_*` storageKey into a Firestore-safe ASCII docId.
 * Backward-compatible with existing `encodeURIComponent(k).replace(/\./g, '%2E')` for all keys
 * whose encoded form is <= 1,200 ASCII bytes (Firestore limit is 1,500 bytes; server limit is 1,400).
 * Deterministically bounds extreme keys > 1,200 bytes via FNV suffix while preserving full `storageKey` field.
 */
export function safeFirestoreStorageDocId(storageKey: string): string {
  const encoded = encodeURIComponent(storageKey).replace(/\./g, '%2E');
  if (encoded.length <= 1200) return encoded;
  return `${encoded.slice(0, 240)}__h_${fnv1aHex64(storageKey)}`;
}

function isQuotaExceededError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; code?: number; message?: string };
  return (
    e.name === 'QuotaExceededError' ||
    e.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    e.code === 22 ||
    e.code === 1014 ||
    String(e.message || '').toLowerCase().includes('quota')
  );
}

/**
 * Frees redundant empty-group (`__`) duplicate `sms_marks_*` keys in localStorage
 * when legacy 57x alias explosion exhausted the browser's 5 MB Web Storage quota.
 */
export function pruneRedundantLocalMarkAliases(preserveKeys: Set<string> = new Set()): number {
  if (typeof localStorage === 'undefined') return 0;
  const toRemove: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!k || !k.startsWith('sms_marks_') || k === MARK_SAVED_AT_KEY || preserveKeys.has(k)) {
      continue;
    }
    if (k.includes('__')) {
      toRemove.push(k);
    }
  }
  for (const k of toRemove) {
    try {
      localStorage.removeItem(k);
    } catch {}
  }
  return toRemove.length;
}

/**
 * Writes canonical mark keys to localStorage safely without throwing `QuotaExceededError`,
 * and removes any stale redundant alias keys for the same subject so lowered/edited marks
 * are never shadowed by old duplicate alias snapshots.
 */
export function writeCanonicalSubjectMarksToStorage(params: {
  canonicalKeys: string[];
  allCandidateKeysForSubject?: string[];
  jsonValue: string;
}): { writtenKeys: string[]; removedAliasKeys: string[] } {
  const { canonicalKeys, allCandidateKeysForSubject = [], jsonValue } = params;
  if (typeof localStorage === 'undefined') {
    return { writtenKeys: [], removedAliasKeys: [] };
  }

  const canonicalSet = new Set(canonicalKeys);
  const removedAliasKeys: string[] = [];

  // Remove stale non-canonical alias copies of THIS subject first to free quota & prevent shadowing
  for (const candidate of allCandidateKeysForSubject) {
    if (!canonicalSet.has(candidate)) {
      try {
        if (localStorage.getItem(candidate) !== null) {
          localStorage.removeItem(candidate);
          removedAliasKeys.push(candidate);
        }
      } catch {}
    }
  }

  const writtenKeys: string[] = [];
  let prunedOnce = false;
  for (const key of canonicalKeys) {
    try {
      localStorage.setItem(key, jsonValue);
      writtenKeys.push(key);
    } catch (err) {
      if (!prunedOnce && isQuotaExceededError(err)) {
        prunedOnce = true;
        pruneRedundantLocalMarkAliases(canonicalSet);
        try {
          localStorage.setItem(key, jsonValue);
          writtenKeys.push(key);
        } catch {}
      }
    }
  }

  if (writtenKeys.length > 0) {
    stampMarkKeysSaved(writtenKeys);
  }

  return { writtenKeys, removedAliasKeys };
}

export const STANDARD_BENGALI_EXAM_TITLES = [
  'অর্ধ-বার্ষিক পরীক্ষা ২০২৬',
  'বার্ষিক পরীক্ষা ২০২৬',
  'এসএসসি প্রাক-নির্বাচনী ২০২৬',
  '১ম টিউটোরিয়াল পরীক্ষা ২০২৬',
] as const;

/**
 * Resolves the unified list of exam titles strictly from Exam Setup (`sms_exam_setup`),
 * keeping active exams first without injecting stale `sms_marks_*` ghost titles or
 * unconfigured fallback exam names.
 */
export function resolveUnifiedExamOptions(
  configuredTitles: string[] = [],
  _currentSelection?: string,
): string[] {
  const cleanedConfigured = Array.from(
    new Set(configuredTitles.map((t) => t?.trim()).filter((t): t is string => Boolean(t))),
  );
  if (cleanedConfigured.length > 0) {
    return cleanedConfigured;
  }

  if (typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem('sms_exam_setup');
      if (raw) {
        const parsed = JSON.parse(raw);
        const rawList: unknown[] = Array.isArray(parsed)
          ? parsed
          : Array.isArray(parsed?.exams)
            ? parsed.exams
            : [];
        const activeFirst: string[] = [];
        const inactiveNext: string[] = [];
        const explicitActive =
          typeof parsed?.activeExam === 'string' ? parsed.activeExam.trim() : '';
        if (explicitActive) activeFirst.push(explicitActive);

        for (const item of rawList) {
          if (typeof item === 'string' && item.trim()) {
            activeFirst.push(item.trim());
          } else if (item && typeof item === 'object') {
            const obj = item as {
              title?: string;
              name?: string;
              isActive?: boolean;
              isDefault?: boolean;
            };
            const title = String(obj.title ?? obj.name ?? '').trim();
            if (!title) continue;
            if (obj.isActive === false) {
              inactiveNext.push(title);
            } else if (obj.isDefault) {
              activeFirst.unshift(title);
            } else {
              activeFirst.push(title);
            }
          }
        }

        const deduped = Array.from(new Set([...activeFirst, ...inactiveNext]));
        if (deduped.length > 0) {
          return deduped;
        }
      }
    } catch {}
  }

  return [STANDARD_BENGALI_EXAM_TITLES[0]];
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
  written?: number | string;
  cq?: number | string;
  mcq?: number | string;
  practical?: number | string;
  total?: number | string;
  writtenStatus?: MarkSpecialStatus | null;
  cqStatus?: MarkSpecialStatus | null;
  mcqStatus?: MarkSpecialStatus | null;
  practicalStatus?: MarkSpecialStatus | null;
  totalStatus?: MarkSpecialStatus | null;
}

export function rowHasSpecialStatus(row: MarkRowLike | undefined | null): boolean {
  if (!row) return false;
  return Boolean(
    normalizeMarkSpecialStatus(row.writtenStatus) ||
      normalizeMarkSpecialStatus(row.cqStatus) ||
      normalizeMarkSpecialStatus(row.mcqStatus) ||
      normalizeMarkSpecialStatus(row.practicalStatus) ||
      normalizeMarkSpecialStatus(row.totalStatus) ||
      (typeof row.written === 'string' && normalizeMarkSpecialStatus(row.written)) ||
      (typeof row.cq === 'string' && normalizeMarkSpecialStatus(row.cq)) ||
      (typeof row.mcq === 'string' && normalizeMarkSpecialStatus(row.mcq)) ||
      (typeof row.practical === 'string' && normalizeMarkSpecialStatus(row.practical)) ||
      (typeof row.total === 'string' && normalizeMarkSpecialStatus(row.total)),
  );
}

export function rowMarkSum(row: MarkRowLike | undefined | null): number {
  if (!row) return 0;
  const parts = [row.written ?? row.cq, row.mcq, row.practical].map((v) =>
    typeof v === 'number' && Number.isFinite(v) ? v : 0,
  );
  const sum = parts.reduce((a, b) => a + b, 0);
  return sum > 0 ? sum : typeof row.total === 'number' && Number.isFinite(row.total) ? row.total : 0;
}

/**
 * Merge mark rows from several candidate snapshots. Per student the row
 * with the higher non-zero marks wins, while explicit 'A' (Absent) or 'M' (Missing)
 * statuses from canonical save keys (passed first) are strictly preserved so stale
 * alias snapshots can never overwrite an intentional 'A' or 'M'.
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
        if (!existing) {
          byKey.set(key, row);
          continue;
        }
        if (rowHasSpecialStatus(existing)) {
          // Canonical snapshot already carries an explicit 'A' or 'M'; never overwrite with stale alias
          continue;
        }
        const incomingSum = rowMarkSum(row);
        const existingSum = rowMarkSum(existing);
        if (incomingSum > existingSum || (existingSum === 0 && rowHasSpecialStatus(row))) {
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

export function marksValueHasSpecialStatus(value: string | null | undefined): boolean {
  if (!value) return false;
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) return false;
    return parsed.some((r: MarkRowLike) => rowHasSpecialStatus(r));
  } catch {
    return false;
  }
}

/**
 * Decide whether a pulled cloud mark value may overwrite the local one.
 * Local wins when it was saved after the cloud copy, or when the cloud
 * copy is completely empty (all-zero and no 'A'/'M' status) while local holds
 * real marks or 'A'/'M' statuses.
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
  const cloudHasSignal = marksValueSum(cloudValue) > 0 || marksValueHasSpecialStatus(cloudValue);
  const localHasSignal = marksValueSum(localValue) > 0 || marksValueHasSpecialStatus(localValue);
  if (!cloudHasSignal && localHasSignal) return false;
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

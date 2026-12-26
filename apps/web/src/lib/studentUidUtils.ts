/**
 * Permanent Unique Student ID (`YYCCRRR`) Utilities
 * Example: `2606001` => Entry Year `26` (2026) + Entry Class `06` (6th) + 3-digit Roll/Serial `001`.
 *
 * Key Guarantees:
 * - Current `roll` remains intact and continues to change on promotion/merit ranking.
 * - `studentUid` is assigned ONCE and remains permanent forever (even after promotion 6th -> 10th).
 * - Internal `Student.id` (`STD-...`) is NEVER overwritten, preserving all foreign references.
 * - Collision-free: if two students share the same year + class + roll (e.g., 9th Science roll 01
 *   and 9th Humanities roll 01), the first gets `2609001` and the next gets the next free offset
 *   (`2609101`, `2609201`, or next available 3-digit slot inside `2609XXX`).
 */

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

function toAscii(raw: unknown): string {
  return String(raw ?? '')
    .replace(/[০-৯]/g, (d) => BN_TO_EN[d] || d)
    .trim();
}

export function normalizeStudentUid(raw: unknown): string {
  return toAscii(raw).replace(/[\s-]+/g, '').toUpperCase();
}

export function isValidStudentUid(raw: unknown): boolean {
  const clean = normalizeStudentUid(raw);
  return /^\d{7,9}$/.test(clean) || /^[A-Z]{2,5}\d{6,8}$/.test(clean);
}

export function extractSessionTwoDigits(sessionRaw?: unknown, fallbackYear = 2026): string {
  const digits = toAscii(sessionRaw).replace(/\D/g, '');
  if (digits.length >= 4) {
    return digits.slice(2, 4); // "2026" -> "26"
  }
  if (digits.length === 2) {
    return digits;
  }
  return String(fallbackYear).slice(-2).padStart(2, '0');
}

export function extractGradeTwoDigits(gradeRaw?: unknown): string {
  const s = toAscii(gradeRaw).toLowerCase();
  if (s.includes('10') || s.includes('দশম') || s.includes('ten') || s.includes('ssc')) return '10';
  if (s.includes('9') || s.includes('নবম') || s.includes('nine')) return '09';
  if (s.includes('8') || s.includes('অষ্টম') || s.includes('eight')) return '08';
  if (s.includes('7') || s.includes('সপ্তম') || s.includes('seven')) return '07';
  if (s.includes('6') || s.includes('ষষ্ঠ') || s.includes('six')) return '06';
  const num = parseInt(s.replace(/\D/g, ''), 10);
  if (Number.isFinite(num) && num >= 1 && num <= 12) {
    return String(num).padStart(2, '0');
  }
  return '06';
}

export function formatStudentUid(
  sessionYear: unknown,
  grade: unknown,
  rollOrSerial: number | string,
): string {
  const yy = extractSessionTwoDigits(sessionYear);
  const cc = extractGradeTwoDigits(grade);
  const rawNum = parseInt(toAscii(rollOrSerial).replace(/\D/g, ''), 10);
  const num = Number.isFinite(rawNum) && rawNum > 0 ? rawNum : 1;
  const rrr = String(Math.min(num, 999)).padStart(3, '0');
  return `${yy}${cc}${rrr}`;
}

export interface StudentUidBackfillCandidate {
  id: string;
  name?: string;
  grade?: string;
  section?: string;
  branch?: string;
  group?: string;
  roll?: string | number;
  session?: string;
  studentUid?: string;
}

export interface StudentUidAssignment {
  id: string;
  name: string;
  grade: string;
  section: string;
  group: string;
  roll: string;
  previousUid: string;
  assignedUid: string;
  collisionResolved: boolean;
  keptExisting: boolean;
}

export interface StudentUidBackfillPlan {
  totalStudents: number;
  alreadyAssignedCount: number;
  newlyAssignedCount: number;
  collisionResolvedCount: number;
  duplicateExistingCount: number;
  assignments: StudentUidAssignment[];
}

const GRADE_SORT_ORDER: Record<string, number> = {
  '06': 1,
  '07': 2,
  '08': 3,
  '09': 4,
  '10': 5,
};

function groupSortPriority(groupRaw?: string, sectionRaw?: string): number {
  const g = String(groupRaw || sectionRaw || '').toLowerCase();
  if (g.includes('sci') || g.includes('বিজ্ঞান') || g === 'a') return 0;
  if (g.includes('hum') || g.includes('মানবিক') || g === 'b') return 1;
  if (g.includes('bus') || g.includes('com') || g.includes('ব্যবস') || g === 'c') return 2;
  return 3;
}

function allocateCollisionFreeUid(
  yy: string,
  cc: string,
  desiredRoll: number,
  used: Set<string>,
): { uid: string; collisionResolved: boolean } {
  const prefix = `${yy}${cc}`;
  const clamped = Number.isFinite(desiredRoll) && desiredRoll > 0 ? Math.min(desiredRoll, 999) : 1;
  const preferred = `${prefix}${String(clamped).padStart(3, '0')}`;
  if (!used.has(preferred)) {
    used.add(preferred);
    return { uid: preferred, collisionResolved: false };
  }

  // Try +100, +200, ... offsets first so roll "01" stays visually recognizable (e.g. 2609101, 2609201)
  for (let band = 1; band <= 9; band += 1) {
    const candidateNum = clamped + band * 100;
    if (candidateNum <= 999) {
      const candidate = `${prefix}${String(candidateNum).padStart(3, '0')}`;
      if (!used.has(candidate)) {
        used.add(candidate);
        return { uid: candidate, collisionResolved: true };
      }
    }
  }

  // Final guaranteed fallback: scan 001..999 for any free slot
  for (let n = 1; n <= 999; n += 1) {
    const candidate = `${prefix}${String(n).padStart(3, '0')}`;
    if (!used.has(candidate)) {
      used.add(candidate);
      return { uid: candidate, collisionResolved: true };
    }
  }

  // Ultra-safe overflow beyond 999 students in a single class-year (4 digits)
  let overflow = 1000;
  while (used.has(`${prefix}${overflow}`)) overflow += 1;
  const uid = `${prefix}${overflow}`;
  used.add(uid);
  return { uid, collisionResolved: true };
}

/**
 * Generates a single collision-free `YYCCRRR` Student UID against existing UIDs.
 */
export function generateNextStudentUid(params: {
  session?: unknown;
  grade?: unknown;
  roll?: unknown;
  existingUids: Iterable<string>;
}): string {
  const used = new Set<string>();
  for (const u of params.existingUids) {
    const clean = normalizeStudentUid(u);
    if (clean) used.add(clean);
  }
  const yy = extractSessionTwoDigits(params.session);
  const cc = extractGradeTwoDigits(params.grade);
  const rollNum = parseInt(toAscii(params.roll).replace(/\D/g, ''), 10) || 1;
  return allocateCollisionFreeUid(yy, cc, rollNum, used).uid;
}

/**
 * Pure Dry-Run Backfill Planner:
 * - Preserves EVERY existing `studentUid` untouched (immutable once issued).
 * - Assigns `YYCCRRR` (`2606001`) deterministically in class -> section/group -> roll order.
 * - Guarantees ZERO duplicate UIDs across the entire roster.
 */
export function buildStudentUidBackfillPlan(
  students: StudentUidBackfillCandidate[],
  options?: { defaultSessionYear?: string },
): StudentUidBackfillPlan {
  const used = new Set<string>();
  let duplicateExistingCount = 0;
  let alreadyAssignedCount = 0;

  // Pass 1: reserve all valid existing UIDs so we never overwrite or collide with them
  const existingSeen = new Map<string, string>();
  for (const st of students) {
    const clean = normalizeStudentUid(st.studentUid);
    if (!clean) continue;
    if (used.has(clean)) {
      duplicateExistingCount += 1;
    } else {
      used.add(clean);
      existingSeen.set(st.id, clean);
      alreadyAssignedCount += 1;
    }
  }

  // Deterministic order: class (06..10) -> group/section (Science/A, Humanities/B, Commerce/C) -> roll ascending
  const ordered = [...students].sort((a, b) => {
    const ga = GRADE_SORT_ORDER[extractGradeTwoDigits(a.grade)] ?? 99;
    const gb = GRADE_SORT_ORDER[extractGradeTwoDigits(b.grade)] ?? 99;
    if (ga !== gb) return ga - gb;

    const pa = groupSortPriority(a.group, a.section || a.branch);
    const pb = groupSortPriority(b.group, b.section || b.branch);
    if (pa !== pb) return pa - pb;

    const ra = parseInt(toAscii(a.roll).replace(/\D/g, ''), 10) || 9999;
    const rb = parseInt(toAscii(b.roll).replace(/\D/g, ''), 10) || 9999;
    if (ra !== rb) return ra - rb;

    return String(a.name || '').localeCompare(String(b.name || ''));
  });

  const assignments: StudentUidAssignment[] = [];
  let newlyAssignedCount = 0;
  let collisionResolvedCount = 0;

  for (const st of ordered) {
    const kept = existingSeen.get(st.id);
    if (kept) {
      assignments.push({
        id: st.id,
        name: String(st.name || ''),
        grade: String(st.grade || ''),
        section: String(st.section || st.branch || 'A'),
        group: String(st.group || 'সাধারণ'),
        roll: String(st.roll || ''),
        previousUid: kept,
        assignedUid: kept,
        collisionResolved: false,
        keptExisting: true,
      });
      continue;
    }

    const yy = extractSessionTwoDigits(st.session || options?.defaultSessionYear || '2026');
    const cc = extractGradeTwoDigits(st.grade);
    const rollNum = parseInt(toAscii(st.roll).replace(/\D/g, ''), 10) || 1;
    const allocated = allocateCollisionFreeUid(yy, cc, rollNum, used);
    if (allocated.collisionResolved) collisionResolvedCount += 1;
    newlyAssignedCount += 1;

    assignments.push({
      id: st.id,
      name: String(st.name || ''),
      grade: String(st.grade || ''),
      section: String(st.section || st.branch || 'A'),
      group: String(st.group || 'সাধারণ'),
      roll: String(st.roll || ''),
      previousUid: String(st.studentUid || ''),
      assignedUid: allocated.uid,
      collisionResolved: allocated.collisionResolved,
      keptExisting: false,
    });
  }

  return {
    totalStudents: students.length,
    alreadyAssignedCount,
    newlyAssignedCount,
    collisionResolvedCount,
    duplicateExistingCount,
    assignments,
  };
}

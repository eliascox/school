/**
 * Pure, isomorphic utilities for Result-Day Supabase Load Optimization:
 * 1. Deterministic publish-version tokens (auto-busts CDN, Storage snapshots, and client cache on republish/marks edit)
 * 2. Privacy-safe pre-computed cohort result snapshots (NO mobile, NID, DOB, or base64 photo)
 * 3. In-memory result_views write batcher (flushes every N views or T ms instead of 1 DB write per view)
 * 4. Client sessionStorage result cache & CDN-clean GET query URL builder
 */

export const SNAPSHOT_SCHEMA_VERSION = 1;
export const RESULT_CLIENT_CACHE_TTL_MS = 10 * 60_000;
export const RESULT_VIEW_BATCH_FLUSH_COUNT = 25;
export const RESULT_VIEW_BATCH_FLUSH_INTERVAL_MS = 60_000;

const CLIENT_CACHE_PREFIX = 'sms_pub_result_cache_v1::';
const MAX_CLIENT_CACHE_ENTRIES = 15;

const BN_TO_EN_DIGITS: Record<string, string> = {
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

export function normalizeSnapshotRollDigits(val: unknown): string {
  return String(val ?? '')
    .trim()
    .replace(/[০-৯]/g, (d) => BN_TO_EN_DIGITS[d] || d)
    .replace(/^0+(\d)/, '$1');
}

/**
 * Deterministic 64-bit FNV-1a (dual 32-bit) hex digest — zero Node crypto dependency
 * so the exact same version token runs identically in both Vercel serverless and browser.
 */
function deterministicHexHash12(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const part1 = (h1 >>> 0).toString(36).padStart(7, '0');
  const part2 = (h2 >>> 0).toString(36).padStart(7, '0');
  return `${part1}${part2}`.slice(0, 12);
}

function stableSerialize(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value !== 'object') return String(value);
  if (Array.isArray(value)) {
    return `[${value.map((v) => stableSerialize(v)).join(',')}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
    a.localeCompare(b),
  );
  return `{${entries.map(([k, v]) => `${k}:${stableSerialize(v)}`).join(',')}}`;
}

/**
 * Computes a short URL-safe version token representing the exact published state of an exam
 * plus the latest exam_marks timestamp. Any publish toggle, threshold change, special approval,
 * online-marksheet toggle, or mark edit changes this token automatically.
 */
export function computeExamPublishVersionToken(
  exam: Record<string, unknown> | null | undefined,
  marksUpdatedAt: string = '',
): string {
  if (!exam || typeof exam !== 'object') return 'v0';
  const fingerprint = [
    String(exam.id || ''),
    String(exam.title || exam.name || ''),
    String(exam.isPublished ?? exam.resultPublished ?? ''),
    String(exam.publishedAt || ''),
    String(exam.publishScheduledAt || ''),
    String(exam.updatedAt || ''),
    String(exam.publishMaxFailCount ?? ''),
    String(exam.showOnlineMarksheet ?? ''),
    stableSerialize(exam.scopePublishMaxFailMap),
    stableSerialize(exam.specialConsideredMap),
    String(marksUpdatedAt || '').trim(),
  ].join('|');
  return `v${deterministicHexHash12(fingerprint)}`;
}

/**
 * Strictly sanitizes a student record for public result responses & Storage snapshots.
 * NEVER includes mobile/phone numbers, NID, DOB, birthRegNo, addresses, passwords, or base64 photos.
 */
export function sanitizePublicResultStudent(
  st: Record<string, unknown>,
): Record<string, unknown> {
  return {
    id: st.id,
    name: st.name,
    nameEn: st.nameEn || '',
    roll: st.roll,
    grade: st.grade,
    gradeBn: st.gradeBn || '',
    section: st.section || st.branch || 'A',
    branch: st.branch || st.section || 'A',
    group: st.group || 'সাধারণ',
    optionalSubject: st.optionalSubject || '',
    fatherName: st.fatherName || st.guardian || '',
    fatherNameEn: st.fatherNameEn || '',
    motherName: st.motherName || '',
    motherNameEn: st.motherNameEn || '',
    session: st.session || '',
    registrationNo: st.registrationNo || '',
    sscRoll: st.sscRoll || '',
    photo: '',
    gender: st.gender || '',
    religion: st.religion || '',
  };
}

export interface PublishedCohortSnapshotStudent {
  student: Record<string, unknown>;
  rollNorm: string;
  sectionNorm: string;
  withheld: boolean;
  meritPosition: number | null;
  meritTier: string;
  totalClassStudents: number;
  isSpeciallyApproved: boolean;
  sectionHasMissing: boolean;
  markEntries: Record<string, string>;
}

export interface PublishedCohortResultSnapshot {
  schemaVersion: number;
  snapshotVersion: string;
  generatedAt: string;
  examId: string;
  examTitle: string;
  gradeKey: string;
  scopeKey: string;
  groupKey: string;
  sectionNorm: string;
  showOnlineMarksheet: boolean;
  totalClassStudents: number;
  hasAnyMissingInCohort: boolean;
  missingSections: string[];
  curriculumSubjects: unknown[] | null;
  byRoll: Record<string, PublishedCohortSnapshotStudent>;
}

export function buildCohortSnapshotStoragePath(params: {
  examIdOrTitle: string;
  gradeKey: string;
  groupKey: string;
  isClass9or10: boolean;
  snapshotVersion: string;
}): string {
  const examHash = deterministicHexHash12(
    String(params.examIdOrTitle || 'exam').trim().toLowerCase(),
  );
  const safeGrade = String(params.gradeKey || 'unknown')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '_');
  const scopePart = params.isClass9or10
    ? String(params.groupKey || 'general')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_-]/g, '_')
    : 'all';
  const safeVer = String(params.snapshotVersion || 'v0')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 24);
  return `result_snapshots/v${SNAPSHOT_SCHEMA_VERSION}/${examHash}_${safeGrade}_${scopePart}_${safeVer}.json`;
}

export interface BuildCohortSnapshotEntryInput {
  student: Record<string, unknown>;
  sectionNorm: string;
  withheld: boolean;
  meritPosition: number | null;
  meritTier: string;
  totalClassStudents: number;
  isSpeciallyApproved: boolean;
  sectionHasMissing: boolean;
  markEntries: Record<string, string>;
}

export function buildCohortResultSnapshot(params: {
  snapshotVersion: string;
  examId: string;
  examTitle: string;
  gradeKey: string;
  scopeKey: string;
  groupKey: string;
  sectionNorm: string;
  showOnlineMarksheet: boolean;
  curriculumSubjects: unknown[] | null;
  entries: BuildCohortSnapshotEntryInput[];
  hasAnyMissingInCohort?: boolean;
  missingSections?: string[];
  generatedAt?: string;
}): PublishedCohortResultSnapshot {
  const missingSet = new Set(
    (params.missingSections || []).map((s) => String(s || '').trim().toUpperCase()).filter(Boolean),
  );
  const byRoll: Record<string, PublishedCohortSnapshotStudent> = {};
  const cohortHasGlobalMissing = Boolean(params.hasAnyMissingInCohort);

  if (!cohortHasGlobalMissing) {
    for (const entry of params.entries) {
      const rollNorm = normalizeSnapshotRollDigits(entry.student?.roll);
      if (!rollNorm || byRoll[rollNorm]) continue;
      const secNorm = String(entry.sectionNorm || entry.student?.section || entry.student?.branch || 'A')
        .trim()
        .toUpperCase();
      const isMissingSec = Boolean(entry.sectionHasMissing || missingSet.has(secNorm));
      const isWithheld = Boolean(entry.withheld || entry.meritTier === 'withheld');
      byRoll[rollNorm] = {
        student: sanitizePublicResultStudent(entry.student),
        rollNorm,
        sectionNorm: secNorm,
        withheld: isWithheld,
        meritPosition: isWithheld || isMissingSec ? null : entry.meritPosition,
        meritTier: isWithheld ? 'withheld' : entry.meritTier,
        totalClassStudents: Math.max(0, Number(entry.totalClassStudents || 0)),
        isSpeciallyApproved: !isWithheld && Boolean(entry.isSpeciallyApproved),
        sectionHasMissing: isMissingSec,
        // Privacy defense-in-depth: NEVER store subject marks for withheld or missing-script entries!
        markEntries: isWithheld || isMissingSec ? {} : { ...entry.markEntries },
      };
    }
  }

  return {
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    snapshotVersion: params.snapshotVersion,
    generatedAt: params.generatedAt || new Date().toISOString(),
    examId: params.examId,
    examTitle: params.examTitle,
    gradeKey: params.gradeKey,
    scopeKey: params.scopeKey,
    groupKey: params.groupKey,
    sectionNorm: params.sectionNorm,
    showOnlineMarksheet: Boolean(params.showOnlineMarksheet),
    totalClassStudents: params.entries.length,
    hasAnyMissingInCohort: cohortHasGlobalMissing,
    missingSections: Array.from(missingSet),
    curriculumSubjects: Array.isArray(params.curriculumSubjects) ? params.curriculumSubjects : null,
    byRoll,
  };
}

export function lookupStudentFromCohortSnapshot(
  snapshot: PublishedCohortResultSnapshot | null | undefined,
  rawRoll: unknown,
): PublishedCohortSnapshotStudent | null {
  if (!snapshot || !snapshot.byRoll || typeof snapshot.byRoll !== 'object') return null;
  const rollNorm = normalizeSnapshotRollDigits(rawRoll);
  if (!rollNorm) return null;
  return snapshot.byRoll[rollNorm] || null;
}

// =============================================================================
// Batched Result View Counter Aggregator (Solution 2)
// =============================================================================

export interface ResultViewEventInput {
  examKey: string;
  isUniqueVisitor?: boolean;
  isWithheld?: boolean;
}

export interface ResultViewCounterBatcher {
  record: (event: ResultViewEventInput, nowMs?: number) => void;
  shouldFlush: (nowMs?: number) => boolean;
  takePending: () => Record<string, number>;
  requeue: (deltas: Record<string, number>, nowMs?: number) => void;
  getPendingCount: () => number;
  reset: () => void;
}

export function createResultViewCounterBatcher(options?: {
  flushThreshold?: number;
  flushIntervalMs?: number;
  maxBufferedViews?: number;
}): ResultViewCounterBatcher {
  const flushThreshold = Math.max(1, options?.flushThreshold ?? RESULT_VIEW_BATCH_FLUSH_COUNT);
  const flushIntervalMs = Math.max(1000, options?.flushIntervalMs ?? RESULT_VIEW_BATCH_FLUSH_INTERVAL_MS);
  const maxBufferedViews = Math.max(flushThreshold, options?.maxBufferedViews ?? 10_000);

  let pending: Record<string, number> = {};
  let pendingTotal = 0;
  let firstPendingAtMs = 0;

  const addCounter = (key: string, delta: number) => {
    const clean = Math.trunc(Number(delta));
    if (!key || !Number.isFinite(clean) || clean === 0) return;
    pending[key] = (pending[key] || 0) + clean;
  };

  return {
    record(event, nowMs = Date.now()) {
      if (pendingTotal >= maxBufferedViews) return;
      const cleanExamKey = String(event.examKey || 'default_exam').trim() || 'default_exam';
      if (pendingTotal === 0) firstPendingAtMs = nowMs;
      pendingTotal += 1;
      addCounter('totalViews', 1);
      addCounter(`perExam.${cleanExamKey}`, 1);
      if (event.isUniqueVisitor) addCounter('uniqueVisitors', 1);
      if (event.isWithheld) {
        addCounter('withheldViews', 1);
      } else {
        addCounter('eligibleViews', 1);
      }
    },

    shouldFlush(nowMs = Date.now()) {
      if (pendingTotal <= 0) return false;
      if (pendingTotal >= flushThreshold) return true;
      return firstPendingAtMs > 0 && nowMs - firstPendingAtMs >= flushIntervalMs;
    },

    takePending() {
      const drained = pending;
      pending = {};
      pendingTotal = 0;
      firstPendingAtMs = 0;
      return drained;
    },

    requeue(deltas, nowMs = Date.now()) {
      if (!deltas || typeof deltas !== 'object') return;
      const addedTotal = Math.max(0, Math.trunc(Number(deltas.totalViews || 0)));
      if (addedTotal <= 0 || pendingTotal + addedTotal > maxBufferedViews) return;
      if (pendingTotal === 0) firstPendingAtMs = nowMs;
      pendingTotal += addedTotal;
      for (const [k, v] of Object.entries(deltas)) {
        addCounter(k, v);
      }
    },

    getPendingCount() {
      return pendingTotal;
    },

    reset() {
      pending = {};
      pendingTotal = 0;
      firstPendingAtMs = 0;
    },
  };
}

// =============================================================================
// Client sessionStorage Result Cache & CDN-Clean GET URL Builder (Solutions 1 & 4)
// =============================================================================

export interface StorageLike {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function getDefaultSessionStorage(): StorageLike | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function buildPublicResultQueryUrl(
  baseApiUrl: string,
  params: {
    exam: string;
    grade: string;
    group?: string;
    roll: string;
    version?: string;
  },
): string {
  const cleanRoll = normalizeSnapshotRollDigits(params.roll);
  const query = new URLSearchParams();
  query.set('exam', String(params.exam || '').trim());
  query.set('grade', String(params.grade || '').trim());
  if (params.group && (params.grade === '9th' || params.grade === '10th')) {
    query.set('group', String(params.group).trim());
  }
  query.set('roll', cleanRoll);
  if (params.version && String(params.version).trim()) {
    query.set('v', String(params.version).trim());
  }
  const sep = baseApiUrl.includes('?') ? '&' : '?';
  return `${baseApiUrl}${sep}${query.toString()}`;
}

export function buildClientResultCacheKey(params: {
  exam: string;
  grade: string;
  group?: string;
  roll: string;
  version?: string;
}): string {
  const cleanExam = String(params.exam || '').trim().toLowerCase();
  const cleanGrade = String(params.grade || '').trim().toLowerCase();
  const cleanGroup =
    cleanGrade === '9th' || cleanGrade === '10th'
      ? String(params.group || 'general').trim().toLowerCase()
      : 'general';
  const cleanRoll = normalizeSnapshotRollDigits(params.roll);
  const cleanVer = String(params.version || 'v0').trim();
  return `${CLIENT_CACHE_PREFIX}${cleanExam}::${cleanGrade}::${cleanGroup}::${cleanRoll}::${cleanVer}`;
}

export function readCachedPublicResult<T = Record<string, unknown>>(
  key: string,
  ttlMs: number = RESULT_CLIENT_CACHE_TTL_MS,
  storage?: StorageLike | null,
  nowMs: number = Date.now(),
): T | null {
  const store = storage === undefined ? getDefaultSessionStorage() : storage;
  if (!store || !key) return null;
  try {
    const raw = store.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { cachedAtMs?: number; payload?: T };
    if (
      !parsed ||
      typeof parsed.cachedAtMs !== 'number' ||
      nowMs - parsed.cachedAtMs > ttlMs ||
      parsed.payload === undefined
    ) {
      store.removeItem(key);
      return null;
    }
    return parsed.payload;
  } catch {
    return null;
  }
}

export function writeCachedPublicResult<T = Record<string, unknown>>(
  key: string,
  payload: T,
  storage?: StorageLike | null,
  nowMs: number = Date.now(),
): void {
  const store = storage === undefined ? getDefaultSessionStorage() : storage;
  if (!store || !key) return;
  try {
    const existingKeys: Array<{ key: string; cachedAtMs: number }> = [];
    for (let i = 0; i < store.length; i++) {
      const k = store.key(i);
      if (!k || !k.startsWith(CLIENT_CACHE_PREFIX)) continue;
      let ts = 0;
      try {
        const parsed = JSON.parse(store.getItem(k) || '{}') as { cachedAtMs?: number };
        ts = typeof parsed.cachedAtMs === 'number' ? parsed.cachedAtMs : 0;
      } catch {
        ts = 0;
      }
      existingKeys.push({ key: k, cachedAtMs: ts });
    }
    if (existingKeys.length >= MAX_CLIENT_CACHE_ENTRIES) {
      existingKeys.sort((a, b) => a.cachedAtMs - b.cachedAtMs);
      const toRemove = existingKeys.slice(0, existingKeys.length - MAX_CLIENT_CACHE_ENTRIES + 1);
      for (const item of toRemove) {
        if (item.key !== key) store.removeItem(item.key);
      }
    }
    store.setItem(key, JSON.stringify({ cachedAtMs: nowMs, payload }));
  } catch {
    // Ignore storage quota / private browsing errors gracefully
  }
}

export function clearCachedPublicResults(storage?: StorageLike | null): void {
  const store = storage === undefined ? getDefaultSessionStorage() : storage;
  if (!store) return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < store.length; i++) {
      const k = store.key(i);
      if (k && k.startsWith(CLIENT_CACHE_PREFIX)) keys.push(k);
    }
    for (const k of keys) store.removeItem(k);
  } catch {
    // Ignore
  }
}

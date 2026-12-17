/**
 * Shared Unified Merit Ranking Engine across Rank-Result, Marksheet Studio, and Online Result Portal.
 * Priority Order:
 *   1. Passed students (by GPA -> GPA Excl. 4th -> Total Marks -> % -> Roll)
 *   2. Regularly published failed tiers within `publishMaxFailCount` (by Failed Count asc: 1 -> 2 -> 3..., within each tier by Total Marks desc -> % -> Roll)
 *   3. Specially Approved students (`specialConsideredIds`) in exact chronological approval order (M+1, M+2...)
 *   4. Unapproved students beyond `publishMaxFailCount` -> `withheld` (`meritPosition = null`)
 */

import { toAsciiDigits } from '@/lib/omr/omrTemplates';

export type MeritTieBreakerMode = 'gpa_first' | 'marks_first';
export type UnifiedMeritTier = 'passed' | 'failed_tier' | 'special_approved' | 'withheld';

export interface UnifiedMeritInput {
  id: string;
  roll: string;
  hasFailed: boolean;
  failedCount: number;
  finalGPA: number;
  gpaWithout4th: number;
  totalObtained: number;
  totalFull: number;
  obtainedPercentage?: number;
  isConsidered?: boolean;
}

export interface UnifiedMeritOptions {
  /** Max failed compulsory subjects allowed to be published/ranked; null/undefined = unlimited */
  publishMaxFailCount?: number | null;
  /** Ordered student IDs granted Special Approval in chronological order */
  specialConsideredIds?: string[];
  /** Tie-breaker priority among passed students */
  tieBreaker?: MeritTieBreakerMode;
}

export type UnifiedMeritResultItem<T extends UnifiedMeritInput> = T & {
  meritPosition: number | null;
  meritTier: UnifiedMeritTier;
  isSpeciallyApproved: boolean;
};

export function parseMeritRollNumber(roll: string | number | null | undefined): number {
  const ascii = toAsciiDigits(String(roll ?? '')).replace(/\D/g, '');
  if (!ascii) return Number.MAX_SAFE_INTEGER;
  const num = parseInt(ascii, 10);
  return Number.isFinite(num) ? num : Number.MAX_SAFE_INTEGER;
}

function getEffectivePercentage(st: UnifiedMeritInput): number {
  if (typeof st.obtainedPercentage === 'number' && Number.isFinite(st.obtainedPercentage)) {
    return st.obtainedPercentage;
  }
  return st.totalFull > 0 ? Number(((st.totalObtained / st.totalFull) * 100).toFixed(2)) : 0;
}

function comparePassed(
  a: UnifiedMeritInput,
  b: UnifiedMeritInput,
  tieBreaker: MeritTieBreakerMode,
): number {
  const aPct = getEffectivePercentage(a);
  const bPct = getEffectivePercentage(b);
  if (tieBreaker === 'marks_first') {
    if (b.totalObtained !== a.totalObtained) return b.totalObtained - a.totalObtained;
    if (b.finalGPA !== a.finalGPA) return b.finalGPA - a.finalGPA;
    if (b.gpaWithout4th !== a.gpaWithout4th) return b.gpaWithout4th - a.gpaWithout4th;
    if (bPct !== aPct) return bPct - aPct;
    return parseMeritRollNumber(a.roll) - parseMeritRollNumber(b.roll);
  }
  if (b.finalGPA !== a.finalGPA) return b.finalGPA - a.finalGPA;
  if (b.gpaWithout4th !== a.gpaWithout4th) return b.gpaWithout4th - a.gpaWithout4th;
  if (b.totalObtained !== a.totalObtained) return b.totalObtained - a.totalObtained;
  if (bPct !== aPct) return bPct - aPct;
  return parseMeritRollNumber(a.roll) - parseMeritRollNumber(b.roll);
}

function normalizeSortFailCount(st: UnifiedMeritInput): number {
  return st.failedCount > 0 ? st.failedCount : 999;
}

export function computeUnifiedMeritRanking<T extends UnifiedMeritInput>(
  students: T[],
  options: UnifiedMeritOptions = {},
): {
  ranked: UnifiedMeritResultItem<T>[];
  meritById: Map<string, number | null>;
  tierById: Map<string, UnifiedMeritTier>;
} {
  const tieBreaker: MeritTieBreakerMode = options.tieBreaker || 'gpa_first';
  const rawLimit = options.publishMaxFailCount;
  const maxFailLimit =
    typeof rawLimit === 'number' && Number.isFinite(rawLimit) && rawLimit >= 0
      ? Math.floor(rawLimit)
      : null;

  const approvalOrder = new Map<string, number>();
  (options.specialConsideredIds || []).forEach((id) => {
    const clean = String(id || '').trim();
    if (clean && !approvalOrder.has(clean)) {
      approvalOrder.set(clean, approvalOrder.size);
    }
  });

  const passed: T[] = [];
  const failedEligible: T[] = [];
  const specialApproved: T[] = [];
  const withheld: T[] = [];

  for (const st of students) {
    const isApproved = Boolean(st.isConsidered || approvalOrder.has(st.id));

    if (!st.hasFailed && st.totalFull > 0) {
      passed.push(st);
      continue;
    }

    if (st.hasFailed && isApproved) {
      specialApproved.push(st);
      continue;
    }

    const fails = normalizeSortFailCount(st);
    const allowedRegular =
      st.hasFailed && (maxFailLimit === null || fails <= maxFailLimit);
    if (allowedRegular) {
      failedEligible.push(st);
    } else {
      withheld.push(st);
    }
  }

  passed.sort((a, b) => comparePassed(a, b, tieBreaker));

  failedEligible.sort((a, b) => {
    const fa = normalizeSortFailCount(a);
    const fb = normalizeSortFailCount(b);
    if (fa !== fb) return fa - fb;
    if (b.totalObtained !== a.totalObtained) return b.totalObtained - a.totalObtained;
    const pctDiff = getEffectivePercentage(b) - getEffectivePercentage(a);
    if (pctDiff !== 0) return pctDiff;
    return parseMeritRollNumber(a.roll) - parseMeritRollNumber(b.roll);
  });

  specialApproved.sort((a, b) => {
    const oa = approvalOrder.has(a.id) ? approvalOrder.get(a.id)! : Number.MAX_SAFE_INTEGER;
    const ob = approvalOrder.has(b.id) ? approvalOrder.get(b.id)! : Number.MAX_SAFE_INTEGER;
    if (oa !== ob) return oa - ob;
    const fa = normalizeSortFailCount(a);
    const fb = normalizeSortFailCount(b);
    if (fa !== fb) return fa - fb;
    if (b.totalObtained !== a.totalObtained) return b.totalObtained - a.totalObtained;
    return parseMeritRollNumber(a.roll) - parseMeritRollNumber(b.roll);
  });

  withheld.sort((a, b) => parseMeritRollNumber(a.roll) - parseMeritRollNumber(b.roll));

  const ranked: UnifiedMeritResultItem<T>[] = [];
  const meritById = new Map<string, number | null>();
  const tierById = new Map<string, UnifiedMeritTier>();

  let nextMerit = 1;

  for (const st of passed) {
    const pos = nextMerit++;
    meritById.set(st.id, pos);
    tierById.set(st.id, 'passed');
    ranked.push({
      ...st,
      meritPosition: pos,
      meritTier: 'passed',
      isSpeciallyApproved: false,
    });
  }

  for (const st of failedEligible) {
    const pos = nextMerit++;
    meritById.set(st.id, pos);
    tierById.set(st.id, 'failed_tier');
    ranked.push({
      ...st,
      meritPosition: pos,
      meritTier: 'failed_tier',
      isSpeciallyApproved: false,
    });
  }

  for (const st of specialApproved) {
    const pos = nextMerit++;
    meritById.set(st.id, pos);
    tierById.set(st.id, 'special_approved');
    ranked.push({
      ...st,
      meritPosition: pos,
      meritTier: 'special_approved',
      isSpeciallyApproved: true,
    });
  }

  for (const st of withheld) {
    meritById.set(st.id, null);
    tierById.set(st.id, 'withheld');
    ranked.push({
      ...st,
      meritPosition: null,
      meritTier: 'withheld',
      isSpeciallyApproved: false,
    });
  }

  return { ranked, meritById, tierById };
}

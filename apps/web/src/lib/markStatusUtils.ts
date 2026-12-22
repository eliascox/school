/**
 * Special Mark Status Utilities ('A' = Absent / অনুপস্থিত, 'M' = Missing Script / খাতা মিসিং).
 *
 * Semantics:
 * - 'A' (Absent): Numeric value is 0, counts as failed/absent for compulsory components/subjects,
 *   triggers a pre-result informational warning listing absent rolls & subjects, does NOT block publish.
 * - 'M' (Missing Script): Numeric value is 0, flags missing script in red, triggers a critical
 *   pre-result warning listing missing rolls & subjects, and STRICTLY BLOCKS result publication
 *   until every 'M' cell is replaced with 0 or another valid numeric mark (0..max).
 */

export type MarkSpecialStatus = 'A' | 'M';
export type OptionalMarkStatus = MarkSpecialStatus | null | undefined;

export interface ParsedMarkCellInput {
  status: MarkSpecialStatus | null;
  numeric: number;
  isBlank: boolean;
  wasClamped: boolean;
}

const BN_DIGIT_CHARS = '০১২৩৪৫৬৭৮৯';

export function toAsciiMarkText(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  return String(raw).replace(/[০-৯]/g, (d) => String(BN_DIGIT_CHARS.indexOf(d)));
}

/**
 * Normalizes a stored status token (`'A'` | `'M'` | `null`).
 */
export function normalizeMarkSpecialStatus(raw: unknown): MarkSpecialStatus | null {
  if (raw === null || raw === undefined) return null;
  const clean = String(raw).trim().toUpperCase();
  if (
    clean === 'A' ||
    clean === 'ABS' ||
    clean === 'ABSENT' ||
    clean === 'অনুপস্থিত' ||
    clean === 'অনু' ||
    clean === 'অনু.'
  ) {
    return 'A';
  }
  if (
    clean === 'M' ||
    clean === 'MIS' ||
    clean === 'MISSING' ||
    clean === 'মিসিং' ||
    clean === 'খাতা মিসিং'
  ) {
    return 'M';
  }
  return null;
}

/**
 * Parses user input from a mark entry cell (keyboard typing or CSV import).
 *
 * Smart replacement ergonomics:
 * - If a cell previously held `'M'` or `'A'` and the user types `'0'` or `'45'` without clearing first
 *   (producing `'M0'`, `'0M'`, `'A0'`, `'M45'`), the digit immediately replaces `'M'`/`'A'`!
 * - If a cell previously held numeric `0` and the user types `'A'` or `'M'` without clearing first
 *   (producing `'0A'`, `'A0'`, `'0M'`, `'M0'`), the letter `'A'`/`'M'` immediately takes effect!
 * - If a cell previously held `'M'` and the user types `'A'` (`'MA'`), it switches to `'A'` (and vice versa).
 */
export function parseMarkCellInput(
  raw: unknown,
  maxAllowed: number,
  previousStatus?: OptionalMarkStatus,
): ParsedMarkCellInput {
  const safeMax = Math.max(0, Number.isFinite(maxAllowed) ? maxAllowed : 100);
  if (raw === null || raw === undefined) {
    return { status: null, numeric: 0, isBlank: true, wasClamped: false };
  }
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) {
      return { status: null, numeric: 0, isBlank: false, wasClamped: false };
    }
    const clampedNum = Math.min(safeMax, Math.max(0, Math.round(raw)));
    return {
      status: null,
      numeric: clampedNum,
      isBlank: false,
      wasClamped: raw > safeMax || raw < 0,
    };
  }

  const ascii = toAsciiMarkText(raw).trim();
  if (!ascii) {
    return { status: null, numeric: 0, isBlank: true, wasClamped: false };
  }

  const directStatus = normalizeMarkSpecialStatus(ascii);
  if (directStatus) {
    return { status: directStatus, numeric: 0, isBlank: false, wasClamped: false };
  }

  const prev = normalizeMarkSpecialStatus(previousStatus);
  const upper = ascii.toUpperCase();
  const hasA = upper.includes('A') || ascii.includes('অনু');
  const hasM = upper.includes('M') || ascii.includes('মিসিং');
  const digitsMatch = ascii.replace(/[^0-9]/g, '');

  // Switching directly between 'A' and 'M' without digits
  if (!digitsMatch && hasA && hasM) {
    if (prev === 'A') return { status: 'M', numeric: 0, isBlank: false, wasClamped: false };
    if (prev === 'M') return { status: 'A', numeric: 0, isBlank: false, wasClamped: false };
    const lastA = upper.lastIndexOf('A');
    const lastM = upper.lastIndexOf('M');
    return {
      status: lastM > lastA ? 'M' : 'A',
      numeric: 0,
      isBlank: false,
      wasClamped: false,
    };
  }

  // Previous state was 'A' or 'M', and user typed digits (e.g. 'M0' or 'M45') -> replace 'M'/'A' with digits!
  if (prev && digitsMatch.length > 0) {
    // Unless user ALSO typed the opposite status letter last
    if (prev === 'M' && hasA && !hasM) {
      return { status: 'A', numeric: 0, isBlank: false, wasClamped: false };
    }
    if (prev === 'A' && hasM && !hasA) {
      return { status: 'M', numeric: 0, isBlank: false, wasClamped: false };
    }
    const parsedDigits = parseInt(digitsMatch, 10) || 0;
    const clampedDigits = Math.min(safeMax, Math.max(0, parsedDigits));
    return {
      status: null,
      numeric: clampedDigits,
      isBlank: false,
      wasClamped: parsedDigits > safeMax,
    };
  }

  // Previous state was numeric (e.g. '0'), and user typed 'A' or 'M' (producing '0A', '0M', etc.)
  if (!prev && (hasA || hasM)) {
    const chosen: MarkSpecialStatus =
      hasA && hasM
        ? upper.lastIndexOf('M') > upper.lastIndexOf('A')
          ? 'M'
          : 'A'
        : hasM
          ? 'M'
          : 'A';
    return { status: chosen, numeric: 0, isBlank: false, wasClamped: false };
  }

  if (digitsMatch.length > 0) {
    const parsedNum = parseInt(digitsMatch, 10) || 0;
    const clampedNum = Math.min(safeMax, Math.max(0, parsedNum));
    return {
      status: null,
      numeric: clampedNum,
      isBlank: false,
      wasClamped: parsedNum > safeMax,
    };
  }

  return { status: null, numeric: 0, isBlank: true, wasClamped: false };
}

/**
 * Formats a mark value for display inside an `<input type="text">` box.
 */
export function formatMarkInputDisplay(
  numeric: number | undefined,
  status?: OptionalMarkStatus,
  options?: { blankWhenZero?: boolean },
): string {
  const norm = normalizeMarkSpecialStatus(status);
  if (norm) return norm;
  const num = typeof numeric === 'number' && Number.isFinite(numeric) ? numeric : 0;
  if (options?.blankWhenZero && num === 0) return '';
  return String(num);
}

/**
 * Computes aggregate `totalStatus`, `hasAbsent`, and `hasMissing` across enabled components of a subject.
 */
export function summarizeSubjectComponentStatuses(
  parts: Array<{ enabled: boolean; status?: OptionalMarkStatus; numeric?: number }>,
  explicitTotalStatus?: OptionalMarkStatus,
): {
  totalStatus: MarkSpecialStatus | null;
  hasAbsent: boolean;
  hasMissing: boolean;
} {
  const activeParts = parts.filter((p) => p.enabled);
  const normExplicit = normalizeMarkSpecialStatus(explicitTotalStatus);

  let anyAbsent = normExplicit === 'A';
  let anyMissing = normExplicit === 'M';

  for (const p of activeParts) {
    const st = normalizeMarkSpecialStatus(p.status);
    if (st === 'A') anyAbsent = true;
    if (st === 'M') anyMissing = true;
  }

  if (activeParts.length === 0) {
    return {
      totalStatus: normExplicit,
      hasAbsent: anyAbsent,
      hasMissing: anyMissing,
    };
  }

  const allMissing = activeParts.every((p) => normalizeMarkSpecialStatus(p.status) === 'M');
  const allAbsent = activeParts.every((p) => normalizeMarkSpecialStatus(p.status) === 'A');

  let totalStatus: MarkSpecialStatus | null = null;
  if (allMissing || (normExplicit === 'M' && activeParts.every((p) => (p.numeric || 0) === 0))) {
    totalStatus = 'M';
  } else if (
    !anyMissing &&
    (allAbsent || (normExplicit === 'A' && activeParts.every((p) => (p.numeric || 0) === 0)))
  ) {
    totalStatus = 'A';
  }

  return {
    totalStatus,
    hasAbsent: anyAbsent,
    hasMissing: anyMissing,
  };
}

/**
 * Formats a calculated total badge text for Mark Entry / Bulk Entry / Tabulation total cells.
 * Examples:
 * - All parts 'M' (total=0, hasMissing) -> 'M'
 * - CQ=42, MCQ='M' (total=42, hasMissing) -> '42 (M)'
 * - All parts 'A' (total=0, totalStatus='A') -> 'A'
 * - CQ=45, MCQ='A' (total=45, hasAbsent) -> '45 (A)'
 * - Normal numeric -> '72'
 */
export function formatTotalWithSpecialStatus(
  totalNumeric: number,
  meta: {
    totalStatus?: OptionalMarkStatus;
    hasAbsent?: boolean;
    hasMissing?: boolean;
  },
  digitFormatter: (val: string | number) => string = (v) => String(v),
): string {
  const normTotal = normalizeMarkSpecialStatus(meta.totalStatus);
  if (normTotal === 'M' || (meta.hasMissing && totalNumeric === 0)) {
    return 'M';
  }
  if (meta.hasMissing) {
    return `${digitFormatter(totalNumeric)} (M)`;
  }
  if (normTotal === 'A' || (meta.hasAbsent && totalNumeric === 0)) {
    return 'A';
  }
  if (meta.hasAbsent && totalNumeric > 0) {
    return `${digitFormatter(totalNumeric)} (A)`;
  }
  return digitFormatter(totalNumeric);
}

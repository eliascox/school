import { toBanglaDigits, toEnglishDigits } from '@/lib/certificateEngine';

export interface ParsedPadDateBoxes {
  day: string;
  month: string;
  year: string;
}

const MONTH_NAME_MAP: Record<string, number> = {
  // Bengali months
  'জানুয়ারি': 1,
  'জানুয়ারি': 1,
  'ফেব্রুয়ারি': 2,
  'ফেব্রুয়ারি': 2,
  'মার্চ': 3,
  'এপ্রিল': 4,
  'মে': 5,
  'জুন': 6,
  'জুলাই': 7,
  'আগস্ট': 8,
  'সেপ্টেম্বর': 9,
  'অক্টোবর': 10,
  'নভেম্বর': 11,
  'ডিসেম্বর': 12,
  // English months (full & short)
  january: 1,
  jan: 1,
  february: 2,
  feb: 2,
  march: 3,
  mar: 3,
  april: 4,
  apr: 4,
  may: 5,
  june: 6,
  jun: 6,
  july: 7,
  jul: 7,
  august: 8,
  aug: 8,
  september: 9,
  sep: 9,
  sept: 9,
  october: 10,
  oct: 10,
  november: 11,
  nov: 11,
  december: 12,
  dec: 12,
};

/**
 * Remove leading "স্মারক নং:", "সূত্র:", or "Ref No:" prefixes when placing the
 * reference code right next to a pre-printed "সূত্র:" label on an official pad.
 */
export function cleanRefNoForPad(rawRef?: string): string {
  if (!rawRef) return '';
  return rawRef
    .replace(/^(?:স্মারক\s*নং|সূত্র|নং|ref\.?\s*no\.?|sl\.?\s*no\.?|memo\s*no\.?)\s*[:ঃ._-]*\s*/i, '')
    .trim();
}

/**
 * Parse ISO dates, DD/MM/YYYY, or localized strings ("১১ নভেম্বর ২০২৬ খ্রি.", "19 Nov 2026")
 * into discrete 2-digit day, 2-digit month, and 4-digit year values for boxed date headers.
 */
export function parsePadDateBoxes(
  rawDate?: string,
  lang: 'bn' | 'en' = 'bn',
): ParsedPadDateBoxes {
  const formatOut = (d: number, m: number, y: number): ParsedPadDateBoxes => {
    const dd = String(Math.max(1, Math.min(31, d))).padStart(2, '0');
    const mm = String(Math.max(1, Math.min(12, m))).padStart(2, '0');
    const yyyy = String(y).padStart(4, '0');
    return lang === 'en'
      ? { day: dd, month: mm, year: yyyy }
      : {
          day: toBanglaDigits(dd),
          month: toBanglaDigits(mm),
          year: toBanglaDigits(yyyy),
        };
  };

  if (rawDate && rawDate.trim()) {
    const cleaned = toEnglishDigits(rawDate)
      .replace(/খ্রি\.?|xri\.?/gi, '')
      .replace(/,/g, ' ')
      .trim();

    // 1. ISO YYYY-MM-DD or YYYY/MM/DD
    const isoMatch = cleaned.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
    if (isoMatch) {
      return formatOut(Number(isoMatch[3]), Number(isoMatch[2]), Number(isoMatch[1]));
    }

    // 2. Numeric DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY
    const dmyMatch = cleaned.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
    if (dmyMatch) {
      const yNum = Number(dmyMatch[3]);
      const fullYear = yNum < 100 ? 2000 + yNum : yNum;
      return formatOut(Number(dmyMatch[1]), Number(dmyMatch[2]), fullYear);
    }

    // 3. Localized strings like "11 নভেম্বর 2026" or "19 Nov 2026"
    const tokens = cleaned.split(/\s+/).filter(Boolean);
    let foundMonth: number | undefined;
    let foundDay: number | undefined;
    let foundYear: number | undefined;

    for (const token of tokens) {
      const low = token.toLowerCase();
      if (MONTH_NAME_MAP[token]) {
        foundMonth = MONTH_NAME_MAP[token];
        continue;
      }
      if (MONTH_NAME_MAP[low]) {
        foundMonth = MONTH_NAME_MAP[low];
        continue;
      }
      const digitsOnly = token.replace(/\D/g, '');
      if (!digitsOnly) continue;
      const num = Number(digitsOnly);
      if (digitsOnly.length === 4 && num >= 1900 && num <= 2199) {
        foundYear = num;
      } else if (foundDay === undefined && num >= 1 && num <= 31) {
        foundDay = num;
      }
    }

    if (foundDay && foundMonth && foundYear) {
      return formatOut(foundDay, foundMonth, foundYear);
    }

    const nativeParsed = new Date(cleaned);
    if (!Number.isNaN(nativeParsed.getTime())) {
      return formatOut(
        nativeParsed.getDate(),
        nativeParsed.getMonth() + 1,
        nativeParsed.getFullYear(),
      );
    }
  }

  const now = new Date();
  return formatOut(now.getDate(), now.getMonth() + 1, now.getFullYear());
}

const ORDINAL_MONTHS_EN = [
  '',
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function getOrdinalSuffix(day: number): string {
  if (day >= 11 && day <= 13) return 'th';
  const mod = day % 10;
  if (mod === 1) return 'st';
  if (mod === 2) return 'nd';
  if (mod === 3) return 'rd';
  return 'th';
}

/**
 * Format DOB cleanly in classic testimonial ordinal style: e.g. "25th September 2009".
 */
export function formatDobOrdinalEn(dobStr?: string): string {
  if (!dobStr || !dobStr.trim()) return '';
  const cleaned = toEnglishDigits(dobStr).trim();
  let day = 0;
  let month = 0;
  let year = 0;

  const iso = cleaned.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (iso) {
    year = Number(iso[1]);
    month = Number(iso[2]);
    day = Number(iso[3]);
  } else {
    const dmy = cleaned.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
    if (dmy) {
      day = Number(dmy[1]);
      month = Number(dmy[2]);
      year = Number(dmy[3]);
    }
  }

  if (day >= 1 && day <= 31 && month >= 1 && month <= 12 && year >= 1900) {
    return `${day}${getOrdinalSuffix(day)} ${ORDINAL_MONTHS_EN[month]} ${year}`;
  }
  return cleaned;
}

export interface PadHeaderPrintBoxConfig {
  placement?: 'pad_header_boxes' | 'inline_below' | 'hide_ref_date';
  refTopMm: number;
  refLeftMm: number;
  dateTopMm: number;
  dateLeftMm: number;
  dayWidthMm: number;
  monthWidthMm: number;
  yearWidthMm: number;
  boxHeightMm: number;
  boxGapMm: number;
  fontSizePx?: number;
}

/**
 * Single source of truth for deciding whether to place Ref/Date inside the
 * uploaded pad's pre-printed boxes, inline above the body, or hidden altogether.
 */
export function resolvePadHeaderDisplayMode(
  hasUploadedPad: boolean,
  placement?: 'pad_header_boxes' | 'inline_below' | 'hide_ref_date',
): { showHeaderBoxes: boolean; showInlineMeta: boolean } {
  const mode = placement || 'pad_header_boxes';
  if (mode === 'hide_ref_date') {
    return { showHeaderBoxes: false, showInlineMeta: false };
  }
  if (hasUploadedPad && mode === 'pad_header_boxes') {
    return { showHeaderBoxes: true, showInlineMeta: false };
  }
  return { showHeaderBoxes: false, showInlineMeta: true };
}

function escapePrintHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Generates mm-calibrated absolute-positioned HTML placing the Ref No next to
 * pre-printed "সূত্র:" and the DD / MM / YYYY digits inside pre-printed date boxes
 * on A4 (210mm × 297mm) official school pads for clean print/PDF parity.
 */
export function buildPadHeaderPrintHtml(
  config: PadHeaderPrintBoxConfig,
  refNo?: string,
  rawDate?: string,
  lang: 'bn' | 'en' = 'bn',
): string {
  const cleanRef = cleanRefNoForPad(refNo);
  const { day, month, year } = parsePadDateBoxes(rawDate, lang);

  const dayLeftMm = config.dateLeftMm;
  const monthLeftMm = dayLeftMm + config.dayWidthMm + config.boxGapMm;
  const yearLeftMm = monthLeftMm + config.monthWidthMm + config.boxGapMm;
  const fontSizePx = config.fontSizePx || 12.5;

  const refBlock = cleanRef
    ? `<div style="position:absolute;top:${config.refTopMm}mm;left:${config.refLeftMm}mm;height:${config.boxHeightMm}mm;display:flex;align-items:center;font-size:${fontSizePx}px;font-weight:700;color:#0f172a;font-family:'BanglaNumerals','Noto Sans Bengali','Hind Siliguri','Plus Jakarta Sans',monospace;letter-spacing:0.015em;white-space:nowrap;">${escapePrintHtml(cleanRef)}</div>`
    : '';

  const dateCells = [
    { leftMm: dayLeftMm, widthMm: config.dayWidthMm, value: day },
    { leftMm: monthLeftMm, widthMm: config.monthWidthMm, value: month },
    { leftMm: yearLeftMm, widthMm: config.yearWidthMm, value: year },
  ]
    .map(
      (cell) =>
        `<div style="position:absolute;top:${config.dateTopMm}mm;left:${cell.leftMm}mm;width:${cell.widthMm}mm;height:${config.boxHeightMm}mm;display:flex;align-items:center;justify-content:center;font-size:${fontSizePx}px;font-weight:800;color:#0f172a;font-family:'BanglaNumerals','Noto Sans Bengali','Hind Siliguri','Plus Jakarta Sans',monospace;font-variant-numeric:tabular-nums;letter-spacing:0.02em;">${escapePrintHtml(cell.value)}</div>`,
    )
    .join('');

  return `<div class="pad-header-boxes-overlay" style="position:absolute;inset:0;pointer-events:none;z-index:18;">${refBlock}${dateCells}</div>`;
}

import { toBanglaDigits, toEnglishDigits } from '@/lib/certificateEngine';
import {
  AutoPadDesignConfig,
  DEFAULT_AUTO_PAD_CONFIG,
  DEFAULT_PAD_HEADER_FIELDS,
  PadHeaderFieldsConfig,
  SchoolSettings,
  getEnglishAddress,
  getEnglishSchoolName,
  transliterateBnInstitutionTextToEn,
} from '@/services/settingsService';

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
 * reference code right next to a pre-printed "সূত্র:" / "Ref:" label on an official pad.
 * When `lang === 'en'`, also normalizes common Bengali institutional prefixes & digits to English.
 */
export function cleanRefNoForPad(rawRef?: string, lang: 'bn' | 'en' = 'bn'): string {
  if (!rawRef) return '';
  let cleaned = rawRef
    .replace(/^(?:স্মারক\s*নং|সূত্র|নং|ref\.?\s*no\.?|ref\.?|sl\.?\s*no\.?|memo\s*no\.?)\s*[:ঃ._-]*\s*/i, '')
    .trim();

  if (lang === 'en') {
    cleaned = toEnglishDigits(cleaned)
      .replace(/ব\.?\s*উ\.?\s*বি\.?/g, 'BHS')
      .replace(/নোটিশ/g, 'NOTICE')
      .replace(/ফলাফল/g, 'RESULT')
      .replace(/সনদ|প্রত্যয়ন|প্রত্যয়ন/g, 'CERT')
      .replace(/প্রশংসাপত্র/g, 'TESTIMONIAL');
    if (/[\u0980-\u09FF]/.test(cleaned)) {
      cleaned = transliterateBnInstitutionTextToEn(cleaned, cleaned).toUpperCase();
    }
  }
  return cleaned;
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
  const cleanRef = cleanRefNoForPad(refNo, lang);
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

export type EffectivePadSource = 'auto' | 'uploaded' | 'preprinted';

export function getMergedAutoPadConfig(settings?: SchoolSettings | null): AutoPadDesignConfig {
  return {
    ...DEFAULT_AUTO_PAD_CONFIG,
    ...(settings?.autoPadConfig || {}),
  };
}

/**
 * Resolves which pad source should render on an A4 sheet:
 * - Explicit `'preprinted'` -> `'preprinted'` (blank header/watermark for physical pad paper)
 * - Explicit `'auto'` -> `'auto'` (vector-generated institutional letterhead)
 * - In `'en'` mode, if only a Bengali scanned pad image is uploaded (no `uploadedPadTemplateUrlEn`),
 *   automatically switches to `'auto'` so the pad letterhead renders cleanly in English!
 * - `'uploaded'` with valid `uploadedPadTemplateUrl` -> `'uploaded'`
 * - Fallback when no image/PDF pad is uploaded -> `'auto'` (never shows broken/missing pad banner!)
 */
export function resolveEffectivePadSource(
  settings?: SchoolSettings | null,
  overrideMode?: 'auto_pad' | 'full_pad' | 'preprinted' | 'blank_pad',
  hasValidUploadedImage?: boolean,
  lang: 'bn' | 'en' = 'bn',
): EffectivePadSource {
  if (overrideMode === 'preprinted') return 'preprinted';
  if (overrideMode === 'auto_pad') return 'auto';

  const hasDedicatedEnUpload = Boolean(settings?.uploadedPadTemplateUrlEn?.trim());
  if (lang === 'en' && !hasDedicatedEnUpload) {
    const prefEn = settings?.activePadMode;
    if (prefEn === 'preprinted' && overrideMode !== 'blank_pad' && overrideMode !== 'full_pad') {
      return 'preprinted';
    }
    return 'auto';
  }

  const uploadedReady =
    hasValidUploadedImage !== undefined
      ? hasValidUploadedImage
      : Boolean(
          (lang === 'en'
            ? settings?.uploadedPadTemplateUrlEn?.trim()
            : settings?.uploadedPadTemplateUrl?.trim()),
        );

  const pref = settings?.activePadMode;
  if (pref === 'preprinted' && overrideMode !== 'blank_pad' && overrideMode !== 'full_pad') {
    return 'preprinted';
  }
  if (pref === 'auto') {
    return 'auto';
  }
  if (pref === 'uploaded' && uploadedReady) {
    return 'uploaded';
  }
  return uploadedReady ? 'uploaded' : 'auto';
}

export interface ResolvedAutoPadStrings {
  title: string;
  addressLine: string;
  codeLine: string;
  emailLine: string;
  phoneLine: string;
  refLabel: string;
  dateLabel: string;
}

export function resolveAutoPadStrings(
  settings?: SchoolSettings | null,
  fallbackSchoolName = 'বরইতলী উচ্চ বিদ্যালয়',
  lang: 'bn' | 'en' = 'bn',
): ResolvedAutoPadStrings {
  const cfg = getMergedAutoPadConfig(settings);

  if (lang === 'en') {
    const fallbackEn = /[\u0980-\u09FF]/.test(fallbackSchoolName)
      ? transliterateBnInstitutionTextToEn(fallbackSchoolName, 'Baraitali High School')
      : fallbackSchoolName || 'Baraitali High School';

    const customEnTitle =
      cfg.titleTextEn?.trim() ||
      (cfg.titleText?.trim() && !/[\u0980-\u09FF]/.test(cfg.titleText)
        ? cfg.titleText.trim()
        : '');
    const title = customEnTitle || getEnglishSchoolName(settings, fallbackEn);

    const customEnAddr =
      cfg.addressLineEn?.trim() ||
      (cfg.addressLine?.trim() && !/[\u0980-\u09FF]/.test(cfg.addressLine)
        ? cfg.addressLine.trim()
        : '');
    const addressLine =
      customEnAddr ||
      getEnglishAddress(
        settings,
        cfg.addressLine?.trim()
          ? transliterateBnInstitutionTextToEn(cfg.addressLine, '')
          : '',
      );

    const codeRaw = toEnglishDigits(
      (cfg.schoolCode?.trim() || settings?.schoolCode?.trim() || '').replace(/বিদ্যাল[য়য়]\s*কোড\s*[:ঃ-]?\s*/g, ''),
    ).trim();
    const eiinRaw = toEnglishDigits(
      (cfg.eiinText?.trim() || settings?.eiin?.trim() || '').replace(/^(?:ইআইআইএন|eiin)\s*[:ঃ-]?\s*/i, ''),
    ).trim();
    const estdRaw = toEnglishDigits(
      (cfg.estdText?.trim() || settings?.estdYear?.trim() || '')
        .replace(/^(?:স্থাপিত|estd\.?)\s*[:ঃ-]?\s*/i, '')
        .replace(/খ্রি[:ঃ.]?/g, ''),
    ).trim();

    const codePartsEn: string[] = [];
    if (codeRaw) {
      codePartsEn.push(/^school\s*code/i.test(codeRaw) ? codeRaw : `School Code: ${codeRaw}`);
    }
    if (eiinRaw) {
      codePartsEn.push(/^eiin/i.test(eiinRaw) ? eiinRaw : `EIIN: ${eiinRaw}`);
    }
    if (estdRaw) {
      codePartsEn.push(/^estd/i.test(estdRaw) ? estdRaw : `Estd: ${estdRaw}`);
    }

    const emailRaw = (cfg.emailText?.trim() || settings?.email?.trim() || '')
      .replace(/^ইমেইল\s*[:ঃ-]?\s*/g, '')
      .trim();
    const emailLine = emailRaw
      ? /^e-?mail/i.test(emailRaw)
        ? emailRaw
        : `E-mail: ${emailRaw}`
      : '';

    const phoneRaw = toEnglishDigits(
      (cfg.phoneText?.trim() || settings?.phone?.trim() || '').replace(/^(?:মোবাইল|ফোন)\s*[:ঃ-]?\s*/g, ''),
    ).trim();
    const phoneLine = phoneRaw
      ? /^(?:phone|mobile|cell|tel)/i.test(phoneRaw)
        ? phoneRaw
        : `Mobile: ${phoneRaw}`
      : '';

    const rawRefEn = cfg.refLabelEn?.trim() || cfg.refLabel?.trim() || '';
    const refLabel =
      rawRefEn && !/[\u0980-\u09FF]/.test(rawRefEn) ? rawRefEn : 'Ref:';

    const rawDateEn = cfg.dateLabelEn?.trim() || cfg.dateLabel?.trim() || '';
    const dateLabel =
      rawDateEn && !/[\u0980-\u09FF]/.test(rawDateEn) ? rawDateEn : 'Date:';

    return {
      title,
      addressLine,
      codeLine: codePartsEn.join(', '),
      emailLine,
      phoneLine,
      refLabel,
      dateLabel,
    };
  }

  const title =
    cfg.titleText?.trim() ||
    settings?.schoolName?.trim() ||
    fallbackSchoolName;

  const rawAddr = cfg.addressLine?.trim() || settings?.address?.trim() || '';
  const addressLine = rawAddr;

  const codeRaw = cfg.schoolCode?.trim() || settings?.schoolCode?.trim() || '';
  const eiinRaw = cfg.eiinText?.trim() || settings?.eiin?.trim() || '';
  const estdRaw = cfg.estdText?.trim() || settings?.estdYear?.trim() || '';

  const codeParts: string[] = [];
  if (codeRaw) {
    codeParts.push(
      codeRaw.includes('কোড') ? codeRaw : `বিদ্যালয় কোড: ${toBanglaDigits(codeRaw)}`,
    );
  }
  if (eiinRaw) {
    codeParts.push(
      /eiin/i.test(eiinRaw) ? eiinRaw : `EIIN:${toEnglishDigits(eiinRaw)}`,
    );
  }
  if (estdRaw) {
    const cleanEstd = toBanglaDigits(estdRaw);
    codeParts.push(
      cleanEstd.includes('স্থাপিত')
        ? cleanEstd
        : `স্থাপিত: ${cleanEstd}${cleanEstd.includes('খ্রি') ? '' : ' খ্রি:'}`,
    );
  }

  const emailRaw = cfg.emailText?.trim() || settings?.email?.trim() || '';
  const emailLine = emailRaw
    ? /^e-?mail/i.test(emailRaw) || emailRaw.includes('ইমেইল')
      ? emailRaw
      : `E-mail: ${emailRaw}`
    : '';

  const phoneRaw = cfg.phoneText?.trim() || settings?.phone?.trim() || '';
  const phoneLine = phoneRaw
    ? phoneRaw.includes('মোবাইল') || /phone|mobile/i.test(phoneRaw)
      ? phoneRaw
      : `মোবাইল: ${toBanglaDigits(phoneRaw)}`
    : '';

  return {
    title,
    addressLine,
    codeLine: codeParts.join(', '),
    emailLine,
    phoneLine,
    refLabel: cfg.refLabel?.trim() || 'সূত্র:',
    dateLabel: cfg.dateLabel?.trim() || 'তারিখ:',
  };
}

/**
 * Generates pure HTML string for the vector Auto Official Pad background (header + double rule +
 * সূত্র:/Ref: + তারিখ:/Date: 3 rounded boxes + centered watermark) for popup print windows.
 */
export function buildAutoPadBackgroundPrintHtml(
  settings?: SchoolSettings | null,
  headerConfig?: PadHeaderFieldsConfig,
  safeLogoSrc = '',
  fallbackSchoolName = 'বরইতলী উচ্চ বিদ্যালয়',
  lang: 'bn' | 'en' = 'bn',
): string {
  const cfg = getMergedAutoPadConfig(settings);
  const hf = { ...DEFAULT_PAD_HEADER_FIELDS, ...(headerConfig || settings?.padHeaderFields || {}) };
  const text = resolveAutoPadStrings(settings, fallbackSchoolName, lang);

  const dayLeftMm = hf.dateLeftMm;
  const monthLeftMm = dayLeftMm + hf.dayWidthMm + hf.boxGapMm;
  const yearLeftMm = monthLeftMm + hf.monthWidthMm + hf.boxGapMm;
  const ruleTopMm = Math.max(32, +(hf.dateTopMm - 2.6).toFixed(1));
  const labelTopMm = hf.dateTopMm;
  const refLabelLeftMm = Math.max(8, +(hf.refLeftMm - 15).toFixed(1));
  const dateLabelLeftMm = Math.max(80, +(hf.dateLeftMm - 15.5).toFixed(1));

  const logoHtml =
    cfg.showLogo && safeLogoSrc
      ? `<img src="${safeLogoSrc}" alt="" style="position:absolute;top:${cfg.logoTopMm}mm;left:${cfg.logoLeftMm}mm;width:${cfg.logoSizeMm}mm;height:${cfg.logoSizeMm}mm;object-fit:contain;" />`
      : '';

  const linesHtml = [
    text.addressLine,
    text.codeLine,
    text.emailLine,
    text.phoneLine,
  ]
    .filter(Boolean)
    .map(
      (line) =>
        `<div style="font-size:12.5px;font-weight:600;color:#0f172a;line-height:1.38;">${escapePrintHtml(line)}</div>`,
    )
    .join('');

  const ruleInset = cfg.ruleFullBleed ? '0mm' : '12mm';
  const doubleRuleHtml = cfg.showDoubleRule
    ? `<div style="position:absolute;top:${ruleTopMm}mm;left:${ruleInset};right:${ruleInset};height:3.2px;border-top:1.5px solid #0f172a;border-bottom:1px solid #0f172a;"></div>`
    : '';

  const refLabelHtml =
    hf.placement !== 'hide_ref_date'
      ? `<div style="position:absolute;top:${labelTopMm}mm;left:${refLabelLeftMm}mm;height:${hf.boxHeightMm}mm;display:flex;align-items:center;font-size:13px;font-weight:700;color:#0f172a;">${escapePrintHtml(text.refLabel)}</div>`
      : '';

  const dateBoxesHtml =
    hf.placement !== 'hide_ref_date' && cfg.showDateBoxes
      ? `<div style="position:absolute;top:${labelTopMm}mm;left:${dateLabelLeftMm}mm;height:${hf.boxHeightMm}mm;display:flex;align-items:center;font-size:13px;font-weight:700;color:#0f172a;">${escapePrintHtml(text.dateLabel)}</div>` +
        [
          { left: dayLeftMm, width: hf.dayWidthMm },
          { left: monthLeftMm, width: hf.monthWidthMm },
          { left: yearLeftMm, width: hf.yearWidthMm },
        ]
          .map(
            (b) =>
              `<div style="position:absolute;top:${hf.dateTopMm}mm;left:${b.left}mm;width:${b.width}mm;height:${hf.boxHeightMm}mm;border:1.15px solid #1e293b;border-radius:2.5px;background:transparent;"></div>`,
          )
          .join('')
      : '';

  const watermarkHtml =
    cfg.showWatermark && safeLogoSrc
      ? `<div style="position:absolute;top:54%;left:50%;transform:translate(-50%,-50%);width:${cfg.watermarkSizeMm}mm;height:${cfg.watermarkSizeMm}mm;opacity:${cfg.watermarkOpacity};pointer-events:none;z-index:1;"><img src="${safeLogoSrc}" alt="" style="width:100%;height:100%;object-fit:contain;" /></div>`
      : '';

  const padFontFamily =
    lang === 'en'
      ? "'Plus Jakarta Sans', 'Georgia', 'Times New Roman', serif"
      : "'BanglaNumerals', 'Hind Siliguri', 'Noto Sans Bengali', serif";

  return `<div class="auto-official-pad-bg" style="position:absolute;inset:0;pointer-events:none;z-index:1;font-family:${padFontFamily};">
    ${logoHtml}
    <div style="position:absolute;top:8.5mm;left:18mm;right:18mm;text-align:center;">
      <div style="font-size:${cfg.titleSizePx}px;font-weight:900;color:${escapePrintHtml(cfg.titleColor)};line-height:1.18;letter-spacing:-0.01em;">${escapePrintHtml(text.title)}</div>
      <div style="margin-top:2px;">${linesHtml}</div>
    </div>
    ${doubleRuleHtml}
    ${refLabelHtml}
    ${dateBoxesHtml}
    ${watermarkHtml}
  </div>`;
}

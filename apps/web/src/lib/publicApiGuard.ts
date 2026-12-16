import type { NextRequest } from 'next/server';

interface RateBucket {
  count: number;
  resetAt: number;
}

const publicRateBuckets = new Map<string, RateBucket>();
const MAX_TRACKED_BUCKETS = 4000;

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

const EN_TO_BN_DIGITS: Record<string, string> = {
  '0': '০',
  '1': '১',
  '2': '২',
  '3': '৩',
  '4': '৪',
  '5': '৫',
  '6': '৬',
  '7': '৭',
  '8': '৮',
  '9': '৯',
};

function toAsciiDigitsLocal(input: string): string {
  return input.replace(/[০-৯]/g, (d) => BN_TO_EN_DIGITS[d] || d);
}

function toBanglaDigitsLocal(input: string): string {
  return input.replace(/[0-9]/g, (d) => EN_TO_BN_DIGITS[d] || d);
}

export function getPublicClientIp(req: NextRequest): string {
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) {
    const first = fwd.split(',')[0]?.trim();
    if (first) return first;
  }
  const realIp = req.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp;
  return '127.0.0.1';
}

export function enforcePublicRateLimit(
  bucketKey: string,
  maxRequests: number,
  windowMs: number,
  nowMs: number = Date.now()
): { allowed: boolean; remaining: number; retryAfterSec: number } {
  if (publicRateBuckets.size > MAX_TRACKED_BUCKETS) {
    for (const [k, v] of publicRateBuckets.entries()) {
      if (v.resetAt <= nowMs) publicRateBuckets.delete(k);
    }
    if (publicRateBuckets.size > MAX_TRACKED_BUCKETS) {
      publicRateBuckets.clear();
    }
  }

  const existing = publicRateBuckets.get(bucketKey);
  if (!existing || existing.resetAt <= nowMs) {
    publicRateBuckets.set(bucketKey, { count: 1, resetAt: nowMs + windowMs });
    return {
      allowed: true,
      remaining: Math.max(0, maxRequests - 1),
      retryAfterSec: Math.ceil(windowMs / 1000),
    };
  }

  if (existing.count >= maxRequests) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - nowMs) / 1000)),
    };
  }

  existing.count += 1;
  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - existing.count),
    retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - nowMs) / 1000)),
  };
}

export function resetPublicRateLimitsForTests(): void {
  publicRateBuckets.clear();
}

/**
 * Masks Bangladeshi phone numbers for unauthenticated tracking responses
 * (e.g. "01812345678" -> "018******78") so bots cannot harvest phone directories.
 */
export function maskPublicPhone(raw: unknown): string {
  const digits = toAsciiDigitsLocal(String(raw ?? '')).replace(/\D/g, '');
  const normalized = digits.startsWith('8801') && digits.length === 13 ? digits.slice(2) : digits;
  if (normalized.length < 7) return '';
  return `${normalized.slice(0, 3)}${'*'.repeat(Math.max(4, normalized.length - 5))}${normalized.slice(-2)}`;
}

const PUBLIC_SCHOOL_SETTINGS_ALLOWLIST = new Set<string>([
  'schoolName',
  'schoolNameEn',
  'schoolLogo',
  'schoolPhoto',
  'address',
  'addressEn',
  'eiin',
  'estdYear',
  'principalName',
  'principalNameEn',
  'principalTitle',
  'principalTitleEn',
  'classTeacherTitle',
  'guardianTitle',
  'phone',
  'email',
  'website',
  'showClassSelection',
  'showSectionSelection',
  'showRollInput',
  'language',
  'theme',
  'onlineAdmissionEnabled',
  'committeeMembers',
  'updatedAt',
]);

/**
 * Strips private institutional stationery assets (`uploadedPadTemplateUrl`, `principalSignature`,
 * `customBorderPng`, `customBorders`, `padMargins`, `padHeaderFields`, `apiBackendUrl`) from
 * public settings responses, preventing letterhead forgery and cutting ~152 KB of dead payload.
 */
export function sanitizePublicSchoolSettings(
  settingsDoc: Record<string, unknown> | null | undefined
): Record<string, unknown> | null {
  if (!settingsDoc || typeof settingsDoc !== 'object') return null;

  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(settingsDoc)) {
    if (!PUBLIC_SCHOOL_SETTINGS_ALLOWLIST.has(key)) continue;
    if (key === 'committeeMembers' && Array.isArray(value)) {
      clean.committeeMembers = value.map((member, idx) => {
        const m = member && typeof member === 'object' ? (member as Record<string, unknown>) : {};
        return {
          id: String(m.id || `cm-${idx + 1}`),
          name: String(m.name || '').trim(),
          role: String(m.role || m.designation || '').trim(),
          designation: String(m.designation || m.role || '').trim(),
          photo: typeof m.photo === 'string' ? m.photo : '',
        };
      });
      continue;
    }
    clean[key] = value;
  }
  return clean;
}

/**
 * Eliminates duplicate base64 `data:image/...` logo blobs inside `landingConfig.header` and
 * `landingConfig.seo` when `settings.schoolLogo` already carries the logo (~98 KB saved!).
 */
export function deduplicatePublicLandingAssets(
  landing: Record<string, unknown> | null,
  cleanSettings: Record<string, unknown> | null
): Record<string, unknown> | null {
  if (!landing || typeof landing !== 'object') return landing;

  const next = { ...landing };
  const settingsLogo =
    typeof cleanSettings?.schoolLogo === 'string' ? cleanSettings.schoolLogo.trim() : '';
  const hasInlineSettingsLogo = settingsLogo.startsWith('data:image/') && settingsLogo.length > 512;

  if (next.header && typeof next.header === 'object') {
    const hdr = { ...(next.header as Record<string, unknown>) };
    const hdrLogo = typeof hdr.logoUrl === 'string' ? hdr.logoUrl.trim() : '';
    if (hasInlineSettingsLogo && hdrLogo === settingsLogo) {
      // Client `mergeCloudSettingsIntoLandingConfig` & `PublicNavbar` automatically read `settings.schoolLogo`
      hdr.logoUrl = '';
    }
    next.header = hdr;
  }

  if (next.seo && typeof next.seo === 'object') {
    const seo = { ...(next.seo as Record<string, unknown>) };
    const ogImg = typeof seo.ogImage === 'string' ? seo.ogImage.trim() : '';
    if (ogImg.startsWith('data:image/') && ogImg.length > 512) {
      // Social crawlers reject `data:` URIs and client pages use static OG image metadata
      seo.ogImage = '/school-campus.jpg';
    }
    next.seo = seo;
  }

  return next;
}

const PUBLIC_VERIFIED_CERT_ALLOWLIST = new Set<string>([
  'id',
  'verificationCode',
  'type',
  'title',
  'customTitle',
  'refNo',
  'issueDate',
  'status',
  'studentName',
  'studentNameEn',
  'recipientName',
  'recipientNameEn',
  'fatherName',
  'fatherNameEn',
  'motherName',
  'motherNameEn',
  'roll',
  'grade',
  'gradeBn',
  'section',
  'group',
  'session',
  'boardRoll',
  'boardReg',
  'passingYear',
  'gpa',
  'gradeLetter',
  'gpaScale',
  'examType',
  'boardName',
  'studyPeriod',
  'currentlyStudying',
  'isAlumni',
  'achievementTitle',
  'cancelledAt',
  'cancellationReason',
  'revokedAt',
  'revokedReason',
  'createdDate',
]);

/**
 * Projects a certificate or SSC testimonial document down to safe public verification fields,
 * stripping birth registration numbers, home addresses, guardian phone numbers, and internal audit logs.
 */
export function sanitizeVerifiedCertificate(
  doc: Record<string, unknown>
): Record<string, unknown> {
  const safe: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(doc)) {
    if (PUBLIC_VERIFIED_CERT_ALLOWLIST.has(key) && value !== undefined) {
      safe[key] = value;
    }
  }
  return safe;
}

const PUBLIC_VERIFIED_RECEIPT_ALLOWLIST = new Set<string>([
  'id',
  'receiptId',
  'invoiceNo',
  'invoiceId',
  'provider',
  'paymentMethod',
  'method',
  'studentName',
  'roll',
  'grade',
  'section',
  'amount',
  'paidAmount',
  'totalPaid',
  'trxId',
  'status',
  'mode',
  'monthsPaid',
  'extraFeeIds',
  'month',
  'year',
  'date',
  'paidAt',
  'createdAt',
  'verifiedAt',
]);

/**
 * Projects a fee payment transaction down to safe receipt verification fields,
 * stripping internal HMAC `signature`, phone numbers, and staff notes.
 */
export function sanitizeVerifiedReceipt(
  doc: Record<string, unknown>
): Record<string, unknown> {
  const safe: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(doc)) {
    if (PUBLIC_VERIFIED_RECEIPT_ALLOWLIST.has(key) && value !== undefined) {
      safe[key] = value;
    }
  }
  return safe;
}

const BILINGUAL_EXAM_STEMS: Array<[string, string[]]> = [
  ['annual', ['annual examination', 'বার্ষিক পরীক্ষা']],
  ['বার্ষিক', ['annual examination', 'বার্ষিক পরীক্ষা']],
  ['half-yearly', ['half-yearly examination', 'half yearly examination', 'অর্ধ-বার্ষিক পরীক্ষা', 'অর্ধবার্ষিক পরীক্ষা']],
  ['half yearly', ['half-yearly examination', 'half yearly examination', 'অর্ধ-বার্ষিক পরীক্ষা', 'অর্ধবার্ষিক পরীক্ষা']],
  ['অর্ধ-বার্ষিক', ['half-yearly examination', 'half yearly examination', 'অর্ধ-বার্ষিক পরীক্ষা', 'অর্ধবার্ষিক পরীক্ষা']],
  ['অর্ধবার্ষিক', ['half-yearly examination', 'half yearly examination', 'অর্ধ-বার্ষিক পরীক্ষা', 'অর্ধবার্ষিক পরীক্ষা']],
  ['1st terminal', ['1st terminal examination', '১ম সাময়িক পরীক্ষা', '১ম সাময়িক পরীক্ষা']],
  ['১ম সাময়িক', ['1st terminal examination', '১ম সাময়িক পরীক্ষা', '১ম সাময়িক পরীক্ষা']],
  ['১ম সাময়িক', ['1st terminal examination', '১ম সাময়িক পরীক্ষা', '১ম সাময়িক পরীক্ষা']],
  ['2nd terminal', ['2nd terminal examination', '২য় সাময়িক পরীক্ষা', '২য় সাময়িক পরীক্ষা']],
  ['২য় সাময়িক', ['2nd terminal examination', '২য় সাময়িক পরীক্ষা', '২য় সাময়িক পরীক্ষা']],
  ['২য় সাময়িক', ['2nd terminal examination', '২য় সাময়িক পরীক্ষা', '২য় সাময়িক পরীক্ষা']],
  ['model test', ['model test examination', 'model test', 'মডেল টেস্ট পরীক্ষা', 'মডেল টেস্ট']],
  ['মডেল টেস্ট', ['model test examination', 'model test', 'মডেল টেস্ট পরীক্ষা', 'মডেল টেস্ট']],
  ['pre-selection', ['ssc pre-selection examination', 'প্রাক-নির্বাচনী পরীক্ষা', 'এসএসসি প্রাক-নির্বাচনী']],
  ['প্রাক-নির্বাচনী', ['ssc pre-selection examination', 'প্রাক-নির্বাচনী পরীক্ষা', 'এসএসসি প্রাক-নির্বাচনী']],
  ['test examination', ['test examination', 'নির্বাচনী পরীক্ষা']],
  ['নির্বাচনী', ['test examination', 'নির্বাচনী পরীক্ষা']],
];

/**
 * Expands any Bangla or English exam title/ID into lowercase bilingual tokens
 * (including year variants like 2026 / ২০২৬) so marks saved in either language match reliably.
 */
export function expandBilingualExamTokens(rawInputs: Array<string | undefined | null>): string[] {
  const tokens = new Set<string>();

  for (const item of rawInputs) {
    const clean = String(item || '').trim().toLowerCase();
    if (!clean) continue;
    tokens.add(clean);

    const stripped = clean.replace(/\([^)]*\)/g, '').trim();
    if (stripped) tokens.add(stripped);

    const asciiYearMatch = toAsciiDigitsLocal(clean).match(/\b(20\d{2})\b/);
    const asciiYear = asciiYearMatch ? asciiYearMatch[1] : '';
    const bnYear = asciiYear ? toBanglaDigitsLocal(asciiYear) : '';

    for (const [needle, stems] of BILINGUAL_EXAM_STEMS) {
      if (clean.includes(needle)) {
        // Guard: don't match 'নির্বাচনী' inside 'প্রাক-নির্বাচনী' as plain 'test examination'
        if (needle === 'নির্বাচনী' && clean.includes('প্রাক-নির্বাচনী')) continue;
        for (const stem of stems) {
          tokens.add(stem);
          if (asciiYear) {
            tokens.add(`${stem} ${asciiYear}`);
            tokens.add(`${stem} - ${asciiYear}`);
          }
          if (bnYear) {
            tokens.add(`${stem} ${bnYear}`);
            tokens.add(`${stem} - ${bnYear}`);
          }
        }
      }
    }
  }

  return Array.from(tokens).filter(Boolean);
}

const SCIENCE_KEY_TOKENS = ['_বিজ্ঞান_', '_science_'];
const HUMANITIES_KEY_TOKENS = ['_মানবিক_', '_humanities_', '_arts_'];
const BUSINESS_KEY_TOKENS = ['_ব্যবসায় শিক্ষা_', '_ব্যবসায় শিক্ষা_', '_ব্যবসায়_', '_commerce_', '_business_'];

/**
 * Ensures a `sms_marks_*` storageKey belongs to the target student's grade, section (6th–8th),
 * and group (9th–10th), preventing Roll 1 of Humanities or Section B from colliding with Roll 1 of Science or Section A.
 */
export function isMarkStorageKeyCompatibleWithStudent(params: {
  storageKey: string;
  targetGrade: string;
  studentSection?: string;
  targetGroup?: string;
}): boolean {
  const keyLower = params.storageKey.toLowerCase();
  const gradeLower = params.targetGrade.toLowerCase();
  if (!gradeLower) return false;

  const gradeToken = `_${gradeLower}_`;
  const gradeIdx = keyLower.indexOf(gradeToken);
  if (gradeIdx === -1) return false;

  const isClass9or10 = gradeLower === '9th' || gradeLower === '10th';

  if (isClass9or10) {
    const grp = (params.targetGroup || '').toLowerCase();
    const isSci = grp === 'science' || grp.includes('sci') || grp.includes('বিজ্ঞান');
    const isHum = grp === 'humanities' || grp.includes('hum') || grp.includes('arts') || grp.includes('মানবিক');
    const isBus = grp === 'business' || grp.includes('bus') || grp.includes('com') || grp.includes('ব্যবস');

    if (isSci) {
      if (HUMANITIES_KEY_TOKENS.some((t) => keyLower.includes(t))) return false;
      if (BUSINESS_KEY_TOKENS.some((t) => keyLower.includes(t))) return false;
    } else if (isHum) {
      if (SCIENCE_KEY_TOKENS.some((t) => keyLower.includes(t))) return false;
      if (BUSINESS_KEY_TOKENS.some((t) => keyLower.includes(t))) return false;
    } else if (isBus) {
      if (SCIENCE_KEY_TOKENS.some((t) => keyLower.includes(t))) return false;
      if (HUMANITIES_KEY_TOKENS.some((t) => keyLower.includes(t))) return false;
    }
    return true;
  }

  // Class 6th–8th: verify branch/section token immediately after `_${grade}_` if it is A/B/C/D
  const studentSec = String(params.studentSection || '').trim().toLowerCase();
  if (['a', 'b', 'c', 'd'].includes(studentSec)) {
    const afterGrade = keyLower.slice(gradeIdx + gradeToken.length);
    const nextSeg = afterGrade.split('_')[0] || '';
    if (['a', 'b', 'c', 'd'].includes(nextSeg) && nextSeg !== studentSec) {
      return false;
    }
  }

  return true;
}

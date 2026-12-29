export type AddressLanguage = 'bn' | 'en';

export interface StructuredAddressParts {
  village: string;
  postOffice: string;
  upazila: string;
  district: string;
}

export interface StudentStructuredAddressFields {
  village?: string;
  postOffice?: string;
  upazila?: string;
  district?: string;
  permanentVillage?: string;
  permanentPostOffice?: string;
  permanentUpazila?: string;
  permanentDistrict?: string;
  currentAddress?: string;
  permanentAddress?: string;
}

export interface StudentAddressPatch {
  village: string;
  postOffice: string;
  upazila: string;
  district: string;
  permanentVillage: string;
  permanentPostOffice: string;
  permanentUpazila: string;
  permanentDistrict: string;
  currentAddress: string;
  permanentAddress: string;
}

export const DEFAULT_STUDENT_ADDRESS_BN: Readonly<StructuredAddressParts> = {
  village: '',
  postOffice: 'বরইতলী-4741',
  upazila: 'চকরিয়া',
  district: 'কক্সবাজার',
};

export const DEFAULT_STUDENT_ADDRESS_EN: Readonly<StructuredAddressParts> = {
  village: '',
  postOffice: 'Baraitali-4741',
  upazila: 'Chakaria',
  district: "Cox's Bazar",
};

/** Default preset for Bengali-first forms (all fields remain freely editable). */
export const DEFAULT_STUDENT_ADDRESS: Readonly<StructuredAddressParts> = DEFAULT_STUDENT_ADDRESS_BN;

export function getDefaultStudentAddress(lang: AddressLanguage = 'bn'): Readonly<StructuredAddressParts> {
  return lang === 'en' ? DEFAULT_STUDENT_ADDRESS_EN : DEFAULT_STUDENT_ADDRESS_BN;
}

export function createDefaultAddressParts(lang: AddressLanguage = 'bn'): StructuredAddressParts {
  const preset = getDefaultStudentAddress(lang);
  return {
    village: preset.village,
    postOffice: preset.postOffice,
    upazila: preset.upazila,
    district: preset.district,
  };
}

export function createEmptyAddressParts(): StructuredAddressParts {
  return {
    village: '',
    postOffice: '',
    upazila: '',
    district: '',
  };
}

function normalizeForMatch(value: string): string {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[`’']/g, "'")
    .replace(/য়/g, 'য়')
    .replace(/\s+/g, ' ');
}

function isDefaultPostOffice(value: string): boolean {
  const n = normalizeForMatch(value);
  return n === normalizeForMatch(DEFAULT_STUDENT_ADDRESS_BN.postOffice) ||
    n === normalizeForMatch(DEFAULT_STUDENT_ADDRESS_EN.postOffice) ||
    n === 'বরইতলী-৪৭৪১';
}

function isDefaultUpazila(value: string): boolean {
  const n = normalizeForMatch(value);
  return (
    n === normalizeForMatch(DEFAULT_STUDENT_ADDRESS_BN.upazila) ||
    n === normalizeForMatch(DEFAULT_STUDENT_ADDRESS_EN.upazila) ||
    n === 'চকরিয়া' ||
    n === 'চকরিয়া'
  );
}

function isDefaultDistrict(value: string): boolean {
  const n = normalizeForMatch(value);
  return (
    n === normalizeForMatch(DEFAULT_STUDENT_ADDRESS_BN.district) ||
    n === normalizeForMatch(DEFAULT_STUDENT_ADDRESS_EN.district) ||
    n === "cox's bazar" ||
    n === 'coxs bazar'
  );
}

/**
 * When UI language toggles between Bengali and English, update ONLY untouched default values
 * so custom user-entered values are never overwritten.
 */
export function syncUntouchedAddressDefaultsForLang(
  parts: StructuredAddressParts,
  targetLang: AddressLanguage
): StructuredAddressParts {
  const target = getDefaultStudentAddress(targetLang);
  return {
    village: parts.village,
    postOffice: isDefaultPostOffice(parts.postOffice) ? target.postOffice : parts.postOffice,
    upazila: isDefaultUpazila(parts.upazila) ? target.upazila : parts.upazila,
    district: isDefaultDistrict(parts.district) ? target.district : parts.district,
  };
}

/**
 * Apply default Post Office, Upazila, and District while preserving any village already typed.
 */
export function applyAddressDefaultsKeepingVillage(
  parts: StructuredAddressParts,
  lang: AddressLanguage = 'bn'
): StructuredAddressParts {
  const preset = getDefaultStudentAddress(lang);
  return {
    village: parts.village,
    postOffice: preset.postOffice,
    upazila: preset.upazila,
    district: preset.district,
  };
}

export function trimAddressParts(parts: Partial<StructuredAddressParts>): StructuredAddressParts {
  return {
    village: String(parts.village ?? '').trim(),
    postOffice: String(parts.postOffice ?? '').trim(),
    upazila: String(parts.upazila ?? '').trim(),
    district: String(parts.district ?? '').trim(),
  };
}

export function hasAnyAddressPart(parts: Partial<StructuredAddressParts>): boolean {
  const clean = trimAddressParts(parts);
  return Boolean(clean.village || clean.postOffice || clean.upazila || clean.district);
}

export function areAddressPartsEqual(
  a: Partial<StructuredAddressParts>,
  b: Partial<StructuredAddressParts>
): boolean {
  const ca = trimAddressParts(a);
  const cb = trimAddressParts(b);
  return (
    ca.village === cb.village &&
    ca.postOffice === cb.postOffice &&
    ca.upazila === cb.upazila &&
    ca.district === cb.district
  );
}

/**
 * Composes a clean, compact single-line address string compatible with ID cards,
 * print tables, Excel/Word exports, and `certificateEngine.parseAddressParts`.
 */
export function formatStructuredAddress(parts: Partial<StructuredAddressParts>): string {
  const clean = trimAddressParts(parts);
  return [clean.village, clean.postOffice, clean.upazila, clean.district]
    .filter(Boolean)
    .join(', ');
}

/**
 * Formats address with human-readable labels for A4 admission forms and student profiles.
 */
export function formatLabeledAddress(
  parts: Partial<StructuredAddressParts>,
  lang: AddressLanguage = 'bn'
): string {
  const clean = trimAddressParts(parts);
  const segments: string[] = [];
  if (lang === 'en') {
    if (clean.village) segments.push(`Village: ${clean.village}`);
    if (clean.postOffice) segments.push(`Post Office: ${clean.postOffice}`);
    if (clean.upazila) segments.push(`Upazila: ${clean.upazila}`);
    if (clean.district) segments.push(`District: ${clean.district}`);
  } else {
    if (clean.village) segments.push(`গ্রাম: ${clean.village}`);
    if (clean.postOffice) segments.push(`ডাকঘর: ${clean.postOffice}`);
    if (clean.upazila) segments.push(`উপজেলা: ${clean.upazila}`);
    if (clean.district) segments.push(`জেলা: ${clean.district}`);
  }
  return segments.join(', ');
}

/**
 * Parses a legacy single-string address into structured parts without corrupting custom locations.
 */
export function parseStructuredAddress(
  rawAddress?: string,
  options?: { lang?: AddressLanguage; applyDefaultsWhenEmpty?: boolean }
): StructuredAddressParts {
  const lang = options?.lang ?? 'bn';
  const applyDefaults = options?.applyDefaultsWhenEmpty ?? false;
  const defaults = getDefaultStudentAddress(lang);
  const raw = String(rawAddress || '').trim();

  if (!raw) {
    return applyDefaults ? createDefaultAddressParts(lang) : createEmptyAddressParts();
  }

  // 1. Check for explicitly labeled Bengali/English segments first (segment-anchored to avoid উপজেলা/জেলা substring collision)
  const rawSegments = raw
    .split(/[,،;|]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const hasExplicitLabels = rawSegments.some((seg) =>
    /^(?:গ্রাম|ডাকঘর|পোস্ট\s*অফিস|উপজেলা|থানা|জেলা|vill(?:age)?|p\.?\s*o\.?|post\s*office|upazil+a|dist(?:rict)?)\s*[:ঃ.]/i.test(
      seg
    )
  );
  if (hasExplicitLabels) {
    let village = '';
    let postOffice = '';
    let upazila = '';
    let district = '';

    for (const seg of rawSegments) {
      if (!village && /^(?:গ্রাম|vill(?:age)?)\s*[:ঃ.]/i.test(seg)) {
        village = seg.replace(/^(?:গ্রাম|vill(?:age)?)\s*[:ঃ.]?\s*/i, '').trim();
      } else if (!postOffice && /^(?:ডাকঘর|পোস্ট\s*অফিস|p\.?\s*o\.?|post\s*office)\s*[:ঃ.]/i.test(seg)) {
        postOffice = seg
          .replace(/^(?:ডাকঘর|পোস্ট\s*অফিস|p\.?\s*o\.?|post\s*office)\s*[:ঃ.]?\s*/i, '')
          .trim();
      } else if (!upazila && /^(?:উপজেলা|থানা|upazil+a)\s*[:ঃ.]/i.test(seg)) {
        upazila = seg.replace(/^(?:উপজেলা|থানা|upazil+a)\s*[:ঃ.]?\s*/i, '').trim();
      } else if (!district && /^(?:জেলা|dist(?:rict)?)\s*[:ঃ.]/i.test(seg)) {
        district = seg.replace(/^(?:জেলা|dist(?:rict)?)\s*[:ঃ.]?\s*/i, '').trim();
      }
    }

    if (village || postOffice || upazila || district) {
      const upazilaMatchesChakaria = !upazila || isDefaultUpazila(upazila);
      return {
        village,
        postOffice: postOffice || (applyDefaults && upazilaMatchesChakaria ? defaults.postOffice : ''),
        upazila: upazila || (applyDefaults ? defaults.upazila : ''),
        district: district || (applyDefaults ? defaults.district : ''),
      };
    }
  }

  // 2. Fallback: comma/semicolon-separated legacy address string
  const stripped = raw
    .replace(/গ্রাম\s*[:ঃ]?\s*/gi, '')
    .replace(/ডাকঘর\s*[:ঃ]?\s*/gi, '')
    .replace(/পোস্ট\s*অফিস\s*[:ঃ]?\s*/gi, '')
    .replace(/উপজেলা\s*[:ঃ]?\s*/gi, '')
    .replace(/জেলা\s*[:ঃ]?\s*/gi, '')
    .replace(/vill(?:age)?\s*[:.]?\s*/gi, '')
    .replace(/post\s*office\s*[:.]?\s*/gi, '')
    .replace(/p\.?\s*o\.?\s*[:.]?\s*/gi, '')
    .replace(/upazil+a\s*[:.]?\s*/gi, '')
    .replace(/dist(?:rict)?\s*[:.]?\s*/gi, '');

  const parts = stripped
    .split(/[,،;|]+/)
    .map((p) => p.trim())
    .filter(Boolean);

  if (parts.length >= 4) {
    return {
      village: parts[0],
      postOffice: parts[1],
      upazila: parts[2],
      district: parts.slice(3).join(', '),
    };
  }
  if (parts.length === 3) {
    const upazila = parts[1];
    return {
      village: parts[0],
      postOffice: applyDefaults && isDefaultUpazila(upazila) ? defaults.postOffice : '',
      upazila,
      district: parts[2],
    };
  }
  if (parts.length === 2) {
    const upazila = parts[1];
    return {
      village: parts[0],
      postOffice: applyDefaults && isDefaultUpazila(upazila) ? defaults.postOffice : '',
      upazila,
      district: applyDefaults ? defaults.district : '',
    };
  }
  return {
    village: parts[0] || '',
    postOffice: applyDefaults ? defaults.postOffice : '',
    upazila: applyDefaults ? defaults.upazila : '',
    district: applyDefaults ? defaults.district : '',
  };
}

/**
 * Hydrates editable Present + Permanent structured address state from a Student or
 * OnlineApplicationRecord, prioritizing explicit structured fields and gracefully parsing legacy strings.
 */
export function extractStudentAddressState(
  record?: StudentStructuredAddressFields | null,
  options?: { lang?: AddressLanguage; applyDefaultsWhenEmpty?: boolean }
): {
  present: StructuredAddressParts;
  permanent: StructuredAddressParts;
  isSameAddress: boolean;
} {
  const lang = options?.lang ?? 'bn';
  const applyDefaultsWhenEmpty = options?.applyDefaultsWhenEmpty ?? true;

  if (!record) {
    const def = applyDefaultsWhenEmpty ? createDefaultAddressParts(lang) : createEmptyAddressParts();
    return {
      present: { ...def },
      permanent: { ...def },
      isSameAddress: true,
    };
  }

  const explicitPresent: StructuredAddressParts = {
    village: String(record.village ?? '').trim(),
    postOffice: String(record.postOffice ?? '').trim(),
    upazila: String(record.upazila ?? '').trim(),
    district: String(record.district ?? '').trim(),
  };
  const hasExplicitPresent = hasAnyAddressPart(explicitPresent);
  const present = hasExplicitPresent
    ? explicitPresent
    : parseStructuredAddress(record.currentAddress, { lang, applyDefaultsWhenEmpty });

  const explicitPermanent: StructuredAddressParts = {
    village: String(record.permanentVillage ?? '').trim(),
    postOffice: String(record.permanentPostOffice ?? '').trim(),
    upazila: String(record.permanentUpazila ?? '').trim(),
    district: String(record.permanentDistrict ?? '').trim(),
  };
  const hasExplicitPermanent = hasAnyAddressPart(explicitPermanent);

  let permanent: StructuredAddressParts;
  if (hasExplicitPermanent) {
    permanent = explicitPermanent;
  } else if (
    record.permanentAddress &&
    record.permanentAddress.trim() &&
    record.permanentAddress.trim() !== (record.currentAddress || '').trim()
  ) {
    permanent = parseStructuredAddress(record.permanentAddress, { lang, applyDefaultsWhenEmpty });
  } else {
    permanent = { ...present };
  }

  const isSameAddress = areAddressPartsEqual(present, permanent);

  return {
    present,
    permanent: isSameAddress ? { ...present } : permanent,
    isSameAddress,
  };
}

/**
 * Builds the canonical patch written into Student / OnlineApplicationRecord objects
 * so both structured fields and single-string legacy addresses stay permanently in sync.
 */
export function buildAddressPatch(
  present: Partial<StructuredAddressParts>,
  permanent: Partial<StructuredAddressParts>,
  isSameAddress: boolean
): StudentAddressPatch {
  const cleanPresent = trimAddressParts(present);
  const cleanPermanent = isSameAddress ? { ...cleanPresent } : trimAddressParts(permanent);

  return {
    village: cleanPresent.village,
    postOffice: cleanPresent.postOffice,
    upazila: cleanPresent.upazila,
    district: cleanPresent.district,
    permanentVillage: cleanPermanent.village,
    permanentPostOffice: cleanPermanent.postOffice,
    permanentUpazila: cleanPermanent.upazila,
    permanentDistrict: cleanPermanent.district,
    currentAddress: formatStructuredAddress(cleanPresent),
    permanentAddress: formatStructuredAddress(cleanPermanent),
  };
}

/**
 * Formats a student/application address for display on OfficialAdmissionForm & StudentProfileView.
 */
export function resolveDisplayAddress(
  record: StudentStructuredAddressFields | undefined | null,
  kind: 'present' | 'permanent',
  lang: AddressLanguage = 'bn'
): string {
  if (!record) return '—';

  if (kind === 'present') {
    const parts: StructuredAddressParts = {
      village: String(record.village ?? '').trim(),
      postOffice: String(record.postOffice ?? '').trim(),
      upazila: String(record.upazila ?? '').trim(),
      district: String(record.district ?? '').trim(),
    };
    if (hasAnyAddressPart(parts)) {
      return formatLabeledAddress(parts, lang) || '—';
    }
    return String(record.currentAddress || '').trim() || '—';
  }

  const permParts: StructuredAddressParts = {
    village: String(record.permanentVillage ?? '').trim(),
    postOffice: String(record.permanentPostOffice ?? '').trim(),
    upazila: String(record.permanentUpazila ?? '').trim(),
    district: String(record.permanentDistrict ?? '').trim(),
  };
  if (hasAnyAddressPart(permParts)) {
    return formatLabeledAddress(permParts, lang) || '—';
  }
  const rawPerm = String(record.permanentAddress || '').trim();
  if (rawPerm) return rawPerm;

  // Fallback to present address
  return resolveDisplayAddress(record, 'present', lang);
}

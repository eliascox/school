import type { SeatPlanEntry } from '@/services/examSeatPlanService';
import {
  type BenchSeatingPattern,
  type CustomBenchSlotMap,
  type GenderOverflowPolicy,
  formatSeatGradeShort,
  normalizeSeatGradeKey,
  toBanglaDigits,
} from '@/lib/seatPlanUtils';

export type SeatPlanPrintSurface =
  | 'sticker'
  | 'hall_map'
  | 'door_notice'
  | 'top_sheet'
  | 'display_board';

export interface SeatPlanCustomField {
  id: string;
  label: string;
  /** Fixed value (e.g. "১০৬১৮৪") or empty string "" to render a pen fill-in line ("____________") */
  value: string;
  enabled: boolean;
  surfaces: SeatPlanPrintSurface[];
}

export interface SeatPlanTemplateConfig {
  id: string;
  name: string;
  description?: string;
  seatsPerBench: 1 | 2 | 3;
  benchPattern: BenchSeatingPattern;
  genderOverflowPolicy: GenderOverflowPolicy;
  customBenchSlots: CustomBenchSlotMap;
  defaultCols: number;
  defaultRows: number;
  showSchoolLogo: boolean;
  showBuildingName: boolean;
  showStudentName: boolean;
  showStudentUid: boolean;
  showGroupOrSection: boolean;
  showGenderBadge: boolean;
  showBenchPositionLabel: boolean;
  venueOrCenterLabel: string;
  examShiftOrTimeText: string;
  specialInstructionFooter: string;
  leftSignatureTitle: string;
  rightSignatureTitle: string;
  customFields: SeatPlanCustomField[];
  updatedAt: string;
}

export const ACTIVE_SEAT_TEMPLATE_STORAGE_KEY = 'sms_seat_plan_active_template_v1';
export const SAVED_SEAT_PRESETS_STORAGE_KEY = 'sms_seat_plan_saved_presets_v1';

export const SEAT_PRINT_SURFACE_LABELS: Record<SeatPlanPrintSurface, string> = {
  sticker: 'স্টিকার',
  hall_map: 'হল ম্যাপ',
  door_notice: 'দরজার নোটিশ',
  top_sheet: 'হাজিরা শিট',
  display_board: 'ডিসপ্লে বোর্ড',
};

export const QUICK_CUSTOM_FIELD_SUGGESTIONS: Array<{
  label: string;
  defaultValue: string;
  surfaces: SeatPlanPrintSurface[];
}> = [
  {
    label: 'কেন্দ্র কোড',
    defaultValue: '১০৬১৮৪',
    surfaces: ['sticker', 'hall_map', 'door_notice', 'top_sheet', 'display_board'],
  },
  {
    label: 'পরীক্ষার সময়',
    defaultValue: 'সকাল ১০:০০ – দুপুর ১:০০',
    surfaces: ['door_notice', 'top_sheet', 'display_board'],
  },
  {
    label: 'বিষয় কোড',
    defaultValue: '',
    surfaces: ['top_sheet', 'door_notice'],
  },
  {
    label: 'খাতার ক্রমিক',
    defaultValue: '',
    surfaces: ['sticker', 'top_sheet'],
  },
  {
    label: 'ভবন / তলা',
    defaultValue: 'মূল ভবন (২য় তলা)',
    surfaces: ['door_notice', 'display_board', 'hall_map'],
  },
  {
    label: 'কক্ষ পরিদর্শক',
    defaultValue: '',
    surfaces: ['hall_map', 'door_notice'],
  },
];

const BASE_TEMPLATE_FLAGS = {
  defaultCols: 3,
  defaultRows: 7,
  showSchoolLogo: true,
  showBuildingName: true,
  showStudentName: true,
  showStudentUid: true,
  showGroupOrSection: true,
  showGenderBadge: true,
  showBenchPositionLabel: true,
  venueOrCenterLabel: '',
  examShiftOrTimeText: '',
  specialInstructionFooter: '',
  leftSignatureTitle: '',
  rightSignatureTitle: '',
};

export const BUILT_IN_SEAT_PLAN_PRESETS: SeatPlanTemplateConfig[] = [
  {
    id: 'preset-3seat-sandwich-aba',
    name: 'বেঞ্চে ৩ জন স্যান্ডউইচ (A–B–A)',
    description: 'এক শ্রেণির ২ পাশে ২ জন এবং মাঝখানে অন্য শ্রেণির ১ জন + খালি বেঞ্চে স্মার্ট ছাত্র/ছাত্রী সমন্বয়',
    seatsPerBench: 3,
    benchPattern: 'sandwich_aba',
    genderOverflowPolicy: 'smart_separate_benches',
    customBenchSlots: { L: 'auto_a', M: 'auto_b', R: 'auto_a' },
    ...BASE_TEMPLATE_FLAGS,
    customFields: [],
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'preset-2seat-standard-ab',
    name: 'বেঞ্চে ২ জন অ্যান্টি-চিট (A–B)',
    description: 'প্রতি বেঞ্চে বামে ও ডানে ২টি ভিন্ন শ্রেণি + খালি বেঞ্চে স্মার্ট ছাত্র/ছাত্রী সমন্বয়',
    seatsPerBench: 2,
    benchPattern: 'alternate_ab',
    genderOverflowPolicy: 'smart_separate_benches',
    customBenchSlots: { L: 'auto_a', R: 'auto_b' },
    ...BASE_TEMPLATE_FLAGS,
    customFields: [],
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'preset-3seat-distinct-abc',
    name: 'বেঞ্চে ৩ জন ভিন্ন শ্রেণি (A–B–C)',
    description: 'প্রতি বেঞ্চে ৩টি ভিন্ন শ্রেণি (২ শ্রেণি বাকি থাকলে স্বয়ংক্রিয় A–B–A)',
    seatsPerBench: 3,
    benchPattern: 'distinct_abc',
    genderOverflowPolicy: 'smart_separate_benches',
    customBenchSlots: { L: 'auto_a', M: 'auto_b', R: 'auto_c' },
    ...BASE_TEMPLATE_FLAGS,
    customFields: [],
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'preset-board-custom-fields',
    name: 'বোর্ড স্ট্যান্ডার্ড নমুনা (কাস্টম ফিল্ডসহ)',
    description: '৩-আসন A–B–A স্যান্ডউইচ + কেন্দ্র কোড, সময়, বিষয় কোড ও বিশেষ নির্দেশনা ফুটার',
    seatsPerBench: 3,
    benchPattern: 'sandwich_aba',
    genderOverflowPolicy: 'smart_separate_benches',
    customBenchSlots: { L: 'auto_a', M: 'auto_b', R: 'auto_a' },
    ...BASE_TEMPLATE_FLAGS,
    venueOrCenterLabel: 'মূল পরীক্ষা কেন্দ্র',
    examShiftOrTimeText: 'সময়: সকাল ১০:০০ – দুপুর ১:০০',
    specialInstructionFooter:
      'পরীক্ষা শুরুর ১৫ মিনিট পূর্বে নির্ধারিত আসনে বসতে হবে। মোবাইল বা ইলেকট্রনিক ডিভাইস বহন সম্পূর্ণ নিষিদ্ধ।',
    customFields: [
      {
        id: 'cf-board-center',
        label: 'কেন্দ্র কোড',
        value: '১০৬১৮৪',
        enabled: true,
        surfaces: ['sticker', 'hall_map', 'door_notice', 'top_sheet', 'display_board'],
      },
      {
        id: 'cf-board-subj',
        label: 'বিষয় কোড',
        value: '',
        enabled: true,
        surfaces: ['top_sheet', 'door_notice'],
      },
    ],
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'preset-1seat-single',
    name: 'বেঞ্চে ১ জন একক আসন (A)',
    description: 'প্রতি বেঞ্চে ১ জন করে পরীক্ষার্থী (সর্বোচ্চ দূরত্ব)',
    seatsPerBench: 1,
    benchPattern: 'single_a',
    genderOverflowPolicy: 'smart_separate_benches',
    customBenchSlots: { L: 'auto_a' },
    ...BASE_TEMPLATE_FLAGS,
    customFields: [],
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

export function getDefaultSeatPlanTemplate(): SeatPlanTemplateConfig {
  return {
    ...BUILT_IN_SEAT_PLAN_PRESETS[0],
    customBenchSlots: { ...BUILT_IN_SEAT_PLAN_PRESETS[0].customBenchSlots },
    customFields: [],
  };
}

function triggerSeatTemplateCloudSync() {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event('storage'));
  import('@/services/firebaseSyncService')
    .then(({ firebaseSyncService }) =>
      firebaseSyncService.syncExamSeatPlansToCloud().catch(() => {})
    )
    .catch(() => {});
}

export function normalizeSeatPlanTemplate(
  raw?: Partial<SeatPlanTemplateConfig> | null
): SeatPlanTemplateConfig {
  const def = getDefaultSeatPlanTemplate();
  if (!raw || typeof raw !== 'object') return def;
  const seats: 1 | 2 | 3 =
    raw.seatsPerBench === 1 || raw.seatsPerBench === 2 || raw.seatsPerBench === 3
      ? raw.seatsPerBench
      : def.seatsPerBench;

  return {
    ...def,
    ...raw,
    seatsPerBench: seats,
    benchPattern: raw.benchPattern || def.benchPattern,
    genderOverflowPolicy: raw.genderOverflowPolicy || def.genderOverflowPolicy,
    customBenchSlots: {
      ...def.customBenchSlots,
      ...(raw.customBenchSlots || {}),
    },
    customFields: Array.isArray(raw.customFields)
      ? raw.customFields
          .filter((f) => f && typeof f.label === 'string' && f.label.trim().length > 0)
          .map((f, idx) => ({
            id: f.id || `cf-${idx + 1}`,
            label: f.label.trim(),
            value: typeof f.value === 'string' ? f.value : '',
            enabled: f.enabled !== false,
            surfaces:
              Array.isArray(f.surfaces) && f.surfaces.length > 0
                ? f.surfaces
                : ['sticker', 'hall_map', 'door_notice', 'top_sheet'],
          }))
      : [],
  };
}

export function getActiveSeatPlanTemplate(): SeatPlanTemplateConfig {
  if (typeof localStorage === 'undefined') return getDefaultSeatPlanTemplate();
  try {
    const raw = localStorage.getItem(ACTIVE_SEAT_TEMPLATE_STORAGE_KEY);
    if (!raw) return getDefaultSeatPlanTemplate();
    return normalizeSeatPlanTemplate(JSON.parse(raw));
  } catch {
    return getDefaultSeatPlanTemplate();
  }
}

export function saveActiveSeatPlanTemplate(
  config: SeatPlanTemplateConfig
): SeatPlanTemplateConfig {
  const normalized = normalizeSeatPlanTemplate({
    ...config,
    updatedAt: new Date().toISOString(),
  });
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(ACTIVE_SEAT_TEMPLATE_STORAGE_KEY, JSON.stringify(normalized));
      triggerSeatTemplateCloudSync();
    } catch {}
  }
  return normalized;
}

export function getSavedSeatPlanPresets(): SeatPlanTemplateConfig[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(SAVED_SEAT_PRESETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((item) => normalizeSeatPlanTemplate(item));
  } catch {
    return [];
  }
}

export function saveNamedSeatPlanPreset(
  name: string,
  config: SeatPlanTemplateConfig
): SeatPlanTemplateConfig[] {
  const cleanName = name.trim() || 'কাস্টম নমুনা সেটআপ';
  const existing = getSavedSeatPlanPresets();
  const preset: SeatPlanTemplateConfig = normalizeSeatPlanTemplate({
    ...config,
    id: `custom-preset-${Date.now()}`,
    name: cleanName,
    updatedAt: new Date().toISOString(),
  });
  const next = [preset, ...existing.filter((p) => p.name !== cleanName)].slice(0, 20);
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(SAVED_SEAT_PRESETS_STORAGE_KEY, JSON.stringify(next));
      triggerSeatTemplateCloudSync();
    } catch {}
  }
  return next;
}

export function deleteSavedSeatPlanPreset(id: string): SeatPlanTemplateConfig[] {
  const next = getSavedSeatPlanPresets().filter((p) => p.id !== id);
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(SAVED_SEAT_PRESETS_STORAGE_KEY, JSON.stringify(next));
      triggerSeatTemplateCloudSync();
    } catch {}
  }
  return next;
}

export function formatCustomFieldDisplay(
  field: Partial<SeatPlanCustomField> & Pick<SeatPlanCustomField, 'label' | 'value'>,
  blankPlaceholder: string = '____________'
): string {
  const label = (field.label || '').trim();
  const val = (field.value || '').trim();
  if (!label) return val || blankPlaceholder;
  return `${label}: ${val || blankPlaceholder}`;
}

export function getCustomFieldsForSurface(
  template: SeatPlanTemplateConfig | null | undefined,
  surface: SeatPlanPrintSurface
): SeatPlanCustomField[] {
  if (!template || !Array.isArray(template.customFields)) return [];
  return template.customFields.filter(
    (f) => f.enabled !== false && Array.isArray(f.surfaces) && f.surfaces.includes(surface)
  );
}

/**
 * Generates realistic non-destructive sample bench entries (`কক্ষ ১০১ · নমুনা`)
 * so the user can visually inspect 3-seat sandwich (`A-B-A`), `A-B-C`, custom slots,
 * and custom fields before or without overwriting their real saved seat plan.
 */
export function buildSamplePreviewBenchEntries(
  config: SeatPlanTemplateConfig,
  selectedClassKeys?: string[],
  examTitle: string = 'বার্ষিক পরীক্ষা (নমুনা প্রিভিউ)'
): SeatPlanEntry[] {
  const rawKeys =
    selectedClassKeys && selectedClassKeys.length > 0
      ? selectedClassKeys
      : ['6th', '8th', '7th'];

  const parseClassSpec = (specKey: string) => {
    const [gradePart, groupPart] = specKey.split('::');
    const gradeKey = normalizeSeatGradeKey(gradePart);
    const grade = gradeKey === 'other' ? '6th' : gradeKey;
    const group = groupPart || 'সাধারণ';
    return { grade, group, label: formatSeatGradeShort(grade) };
  };

  const classA = parseClassSpec(rawKeys[0] || '6th');
  const classB = parseClassSpec(rawKeys[1] || (classA.grade === '6th' ? '8th' : '6th'));
  const classC = parseClassSpec(
    rawKeys[2] || (classA.grade !== '7th' && classB.grade !== '7th' ? '7th' : '9th::বিজ্ঞান')
  );

  const resolveSlotClass = (pos: 'L' | 'M' | 'R') => {
    if (config.benchPattern === 'custom_slots') {
      const custom = config.customBenchSlots?.[pos];
      if (custom && !custom.startsWith('auto')) {
        return parseClassSpec(custom);
      }
    }
    if (config.seatsPerBench === 1) return classA;
    if (config.seatsPerBench === 2) {
      return pos === 'L' ? classA : config.benchPattern === 'sequential' ? classA : classB;
    }
    if (config.benchPattern === 'sequential') return classA;
    if (config.benchPattern === 'distinct_abc') {
      return pos === 'L' ? classA : pos === 'M' ? classB : rawKeys.length >= 3 ? classC : classA;
    }
    // Default sandwich_aba -> L = Class A, M = Class B, R = Class A
    return pos === 'M' ? classB : classA;
  };

  const positions: Array<'L' | 'M' | 'R'> =
    config.seatsPerBench === 1
      ? ['L']
      : config.seatsPerBench === 2
        ? ['L', 'R']
        : ['L', 'M', 'R'];

  const maleNames = [
    'তানভীর আহমেদ',
    'সাকিব আল হাসান',
    'রাফি উদ্দিন',
    'মাহমুদুল হাসান',
    'নাহিদুল ইসলাম',
    'আরিফুল হক',
  ];
  const femaleNames = [
    'নুসরাত জাহান',
    'তাসনিম আক্তার',
    'সুমাইয়া ইসলাম',
    'ফারিহা তাবাসসুম',
    'মালিহা রহমান',
    'জান্নাতুল ফেরদৌস',
    'সাদিয়া আফরিন',
    'মেহজাবিন চৌধুরী',
    'রুবাইয়া সুলতানা',
    'তাহমিনা হক',
    'আয়েশা সিদ্দিকা',
    'নাদিয়া সুলতানা',
  ];

  const rollCounters = new Map<string, number>();
  const entries: SeatPlanEntry[] = [];
  let benchNo = 1;
  let maleIdx = 0;
  let femaleIdx = 0;

  // Build 3 columns x 2 rows = 6 sample benches (Col 1 = Boys, Col 2 = Girls, Col 3 = Boys overflow / Girls)
  for (let col = 1; col <= 3; col++) {
    const isBoysCol = col === 1;
    const gender = isBoysCol ? 'male' : 'female';
    for (let row = 1; row <= 2; row++) {
      for (const pos of positions) {
        const cls = resolveSlotClass(pos);
        const key = `${cls.grade}::${cls.group}`;
        const nextRoll = (rollCounters.get(key) || 0) + 1;
        rollCounters.set(key, nextRoll);
        const studentName = isBoysCol
          ? maleNames[maleIdx++ % maleNames.length]
          : femaleNames[femaleIdx++ % femaleNames.length];

        entries.push({
          id: `SAMPLE-SEAT-B${benchNo}-${pos}`,
          examId: 'SAMPLE-PREVIEW',
          examTitle,
          roomId: 'sample-room-101',
          roomNo: '১০১',
          roomName: 'কক্ষ নং ১০১ (নমুনা প্রিভিউ)',
          benchNo,
          rowIndex: row,
          colIndex: col,
          seatPosition: pos,
          studentId: `SAMPLE-STD-${benchNo}-${pos}`,
          studentName,
          roll: String(nextRoll).padStart(2, '0'),
          grade: cls.grade,
          section: 'A',
          group: cls.group,
          gender,
          columnLabel: `সারি ${toBanglaDigits(col)} (${isBoysCol ? 'ছাত্র' : 'ছাত্রী'})`,
        });
      }
      benchNo += 1;
    }
  }

  return entries;
}

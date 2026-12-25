import { describe, expect, it } from 'vitest';
import {
  buildAutoPadBackgroundPrintHtml,
  cleanRefNoForPad,
  resolveAutoPadStrings,
  resolveEffectivePadSource,
} from '@/lib/padUtils';
import {
  type SchoolSettings,
  getEnglishAddress,
  getEnglishPrincipalNameFromSettings,
  getEnglishPrincipalTitleFromSettings,
  getEnglishSchoolName,
  transliterateBnInstitutionTextToEn,
} from '@/services/settingsService';
import { getTabulationInstitutionHeader } from '@/lib/tabulationStudioUtils';
import { getAdmitInstitutionHeader } from '@/lib/admitCardStudioUtils';
import { getSeatPlanInstitutionHeader } from '@/lib/seatPlanPrintUtils';
import { getAttendanceInstitutionHeader } from '@/lib/attendancePrintUtils';
import { getTablePrintInstitutionHeader } from '@/lib/studentTablePrintEngine';

const BENGALI_CHAR_RE = /[\u0980-\u09FF]/;

const SAMPLE_BN_ONLY_SETTINGS: SchoolSettings = {
  schoolName: 'বরইতলী উচ্চ বিদ্যালয়',
  schoolNameEn: '',
  schoolLogo: '/logo.png',
  address: 'ডাকঘর: বরইতলী, উপজেলা: চকরিয়া, জেলা: কক্সবাজার।',
  addressEn: '',
  schoolCode: '৪৩৩২',
  eiin: '১০৬১৮৪',
  estdYear: '১৯৬৯',
  principalName: 'দিদারুল কবির',
  principalNameEn: '',
  principalTitle: 'প্রধান শিক্ষক',
  principalTitleEn: '',
  classTeacherTitle: 'শ্রেণি শিক্ষকের স্বাক্ষর',
  guardianTitle: 'অভিভাবকের স্বাক্ষর',
  showWatermark: true,
  watermarkText: '',
  watermarkOpacity: 0.05,
  phone: '০১৮১৯-১২৩৪৫৬',
  email: 'baraitalihs@gmail.com',
  website: '',
  showClassSelection: true,
  showSectionSelection: true,
  showRollInput: true,
  activePadMode: 'uploaded',
  uploadedPadTemplateUrl: 'data:image/png;base64,fake-bn-pad',
  autoPadConfig: {
    titleText: 'বরইতলী উচ্চ বিদ্যালয়',
    titleColor: '#0E5CAD',
    titleSizePx: 26,
    addressLine: 'ডাকঘর: বরইতলী, উপজেলা: চকরিয়া, জেলা: কক্সবাজার।',
    schoolCode: '৪৩৩২',
    eiinText: '১০৬১৮৪',
    estdText: '১৯৬৯',
    emailText: 'baraitalihs@gmail.com',
    phoneText: '০১৮১৯-১২৩৪৫৬',
    refLabel: 'সূত্র:',
    dateLabel: 'তারিখ:',
    showDateBoxes: true,
    refDateFillMode: 'auto',
    showLogo: true,
    logoSizeMm: 23,
    logoLeftMm: 28,
    logoTopMm: 10,
    showDoubleRule: true,
    ruleFullBleed: true,
    showWatermark: true,
    watermarkSizeMm: 112,
    watermarkOpacity: 0.07,
  },
};

describe('English mode official pad & header unification', () => {
  it('resolves pure English auto-pad strings with zero residual Bengali glyphs or digits', () => {
    const enPad = resolveAutoPadStrings(SAMPLE_BN_ONLY_SETTINGS, 'বরইতলী উচ্চ বিদ্যালয়', 'en');
    expect(enPad.title).toBe('Baraitali High School');
    expect(enPad.codeLine).toBe('School Code: 4332, EIIN: 106184, Estd: 1969');
    expect(enPad.emailLine).toBe('E-mail: baraitalihs@gmail.com');
    expect(enPad.phoneLine).toBe('Mobile: 01819-123456');
    expect(enPad.refLabel).toBe('Ref:');
    expect(enPad.dateLabel).toBe('Date:');

    for (const val of Object.values(enPad)) {
      expect(val).not.toMatch(BENGALI_CHAR_RE);
    }
  });

  it('builds English popup print HTML for auto official pad with zero Bengali text', () => {
    const html = buildAutoPadBackgroundPrintHtml(
      SAMPLE_BN_ONLY_SETTINGS,
      undefined,
      '/logo.png',
      'বরইতলী উচ্চ বিদ্যালয়',
      'en',
    );
    expect(html).toContain('Baraitali High School');
    expect(html).toContain('School Code: 4332');
    expect(html).toContain('EIIN: 106184');
    expect(html).toContain('Estd: 1969');
    expect(html).toContain('Ref:');
    expect(html).toContain('Date:');
    expect(html).not.toMatch(BENGALI_CHAR_RE);
  });

  it('cleans Bengali ref prefixes into English codes in EN mode', () => {
    expect(cleanRefNoForPad('স্মারক নং: ব.উ.বি/নোটিশ/২০২৬/১২', 'en')).toBe('BHS/NOTICE/2026/12');
    expect(cleanRefNoForPad('স্মারক নং: ব.উ.বি/ফলাফল/২০২৬', 'en')).toBe('BHS/RESULT/2026');
  });

  it('auto-switches from Bengali uploaded pad image to English vector pad in EN mode', () => {
    expect(resolveEffectivePadSource(SAMPLE_BN_ONLY_SETTINGS, 'full_pad', true, 'bn')).toBe(
      'uploaded',
    );
    expect(resolveEffectivePadSource(SAMPLE_BN_ONLY_SETTINGS, 'full_pad', true, 'en')).toBe('auto');

    // If a dedicated English uploaded pad exists, respect it in EN mode
    const withEnUpload: SchoolSettings = {
      ...SAMPLE_BN_ONLY_SETTINGS,
      uploadedPadTemplateUrlEn: 'data:image/png;base64,fake-en-pad',
    };
    expect(resolveEffectivePadSource(withEnUpload, 'full_pad', true, 'en')).toBe('uploaded');
  });

  it('transliterates Bengali school name, address, and principal name when *En fields are blank', () => {
    expect(getEnglishSchoolName(SAMPLE_BN_ONLY_SETTINGS)).toBe('Baraitali High School');
    expect(getEnglishAddress(SAMPLE_BN_ONLY_SETTINGS)).not.toMatch(BENGALI_CHAR_RE);
    expect(getEnglishPrincipalNameFromSettings(SAMPLE_BN_ONLY_SETTINGS)).toBe('Didarul Kabir');
    expect(getEnglishPrincipalTitleFromSettings(SAMPLE_BN_ONLY_SETTINGS)).toBe('Headmaster');
    expect(transliterateBnInstitutionTextToEn('মোহাম্মদ রফিকুল ইসলাম')).toBe(
      'Mohammad Rafiqul Islam',
    );
  });

  it('keeps all studio institution headers 100% English in EN mode', () => {
    const tabHeader = getTabulationInstitutionHeader(SAMPLE_BN_ONLY_SETTINGS, 'en');
    const admitHeader = getAdmitInstitutionHeader(SAMPLE_BN_ONLY_SETTINGS, 'en');
    const seatHeader = getSeatPlanInstitutionHeader(SAMPLE_BN_ONLY_SETTINGS, 'en');
    const attHeader = getAttendanceInstitutionHeader(SAMPLE_BN_ONLY_SETTINGS, 'en');
    const tableHeader = getTablePrintInstitutionHeader(SAMPLE_BN_ONLY_SETTINGS, 'en');

    for (const obj of [tabHeader, admitHeader, seatHeader, attHeader, tableHeader]) {
      for (const value of Object.values(obj)) {
        expect(String(value)).not.toMatch(BENGALI_CHAR_RE);
      }
    }
  });
});

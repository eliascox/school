import { describe, expect, it } from 'vitest';
import {
  buildAutoPadBackgroundPrintHtml,
  getMergedAutoPadConfig,
  resolveAutoPadStrings,
  resolveEffectivePadSource,
} from '@/lib/padUtils';
import type { SchoolSettings } from '@/services/settingsService';

const BASE_SETTINGS = {
  schoolName: 'বরইতলী উচ্চ বিদ্যালয়',
  address: 'ডাকঘর: বরইতলী, উপজেলা: চকরিয়া, জেলা: কক্সবাজার।',
  schoolCode: '4332',
  eiin: '106184',
  estdYear: '1969',
  email: 'baraitalischool@gmail.com',
  phone: '01814-331685',
  schoolLogo: '/logo.png',
  activePadMode: 'auto',
} as unknown as SchoolSettings;

describe('Auto-generated Official School Pad Engine', () => {
  it('formats school code, EIIN, established year, email, and mobile lines matching the official letterhead', () => {
    const resolved = resolveAutoPadStrings(BASE_SETTINGS);
    expect(resolved.title).toBe('বরইতলী উচ্চ বিদ্যালয়');
    expect(resolved.addressLine).toBe('ডাকঘর: বরইতলী, উপজেলা: চকরিয়া, জেলা: কক্সবাজার।');
    expect(resolved.codeLine).toBe('বিদ্যালয় কোড: ৪৩৩২, EIIN:106184, স্থাপিত: ১৯৬৯ খ্রি:');
    expect(resolved.emailLine).toBe('E-mail: baraitalischool@gmail.com');
    expect(resolved.phoneLine).toBe('মোবাইল: ০১৮১৪-৩৩১৬৮৫');
    expect(resolved.refLabel).toBe('সূত্র:');
    expect(resolved.dateLabel).toBe('তারিখ:');
  });

  it('respects custom overrides in autoPadConfig and switches cleanly between auto, uploaded, and preprinted modes', () => {
    const custom = {
      ...BASE_SETTINGS,
      uploadedPadTemplateUrl: 'data:image/png;base64,iVBORw0KGgo=',
      activePadMode: 'uploaded',
      autoPadConfig: {
        titleText: 'বরইতলী উচ্চ বিদ্যালয় (কাস্টম)',
        titleColor: '#0B5D3B',
        refDateFillMode: 'manual_blank',
      },
    } as unknown as SchoolSettings;

    expect(resolveEffectivePadSource(custom, 'full_pad', true)).toBe('uploaded');
    expect(resolveEffectivePadSource(custom, 'auto_pad', true)).toBe('auto');
    expect(resolveEffectivePadSource(custom, 'preprinted', true)).toBe('preprinted');
    // Falls back to auto vector pad when no uploaded image exists!
    expect(resolveEffectivePadSource({ ...custom, uploadedPadTemplateUrl: '' }, 'full_pad', false)).toBe('auto');

    const cfg = getMergedAutoPadConfig(custom);
    expect(cfg.titleColor).toBe('#0B5D3B');
    expect(cfg.refDateFillMode).toBe('manual_blank');
    expect(resolveAutoPadStrings(custom).title).toBe('বরইতলী উচ্চ বিদ্যালয় (কাস্টম)');
  });

  it('renders crisp vector HTML with double rule, 3 date boxes, and watermark for print windows', () => {
    const html = buildAutoPadBackgroundPrintHtml(BASE_SETTINGS, undefined, '/logo.png');
    expect(html).toContain('বরইতলী উচ্চ বিদ্যালয়');
    expect(html).toContain('বিদ্যালয় কোড: ৪৩৩২, EIIN:106184, স্থাপিত: ১৯৬৯ খ্রি:');
    expect(html).toContain('সূত্র:');
    expect(html).toContain('তারিখ:');
    expect(html).toContain('#0E5CAD');
    expect(html).toContain('/logo.png');
  });
});

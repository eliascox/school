import { beforeEach, describe, it, expect } from 'vitest';

const store: Record<string, string> = {};
const mockStorage = {
  getItem: (k: string) => store[k] ?? null,
  setItem: (k: string, v: string) => {
    store[k] = String(v);
  },
  removeItem: (k: string) => {
    delete store[k];
  },
  clear: () => {
    for (const k of Object.keys(store)) delete store[k];
  },
  get length() {
    return Object.keys(store).length;
  },
  key: (i: number) => Object.keys(store)[i] ?? null,
};
if (typeof (globalThis as any).localStorage === 'undefined') {
  (globalThis as any).localStorage = mockStorage;
}
if (typeof (globalThis as any).window === 'undefined') {
  (globalThis as any).window = {
    localStorage: mockStorage,
    dispatchEvent: () => true,
    addEventListener: () => {},
    removeEventListener: () => {},
  };
}

import {
  normalizeRollDigits,
  parseLocalizedInt,
  toBanglaDigits,
  formatPortalClassName,
  formatPortalGroupName,
  pickDefaultExamTitle,
  buildResultShareUrl,
  normalizePublishMaxFailCount,
  evaluatePublicResultVisibility,
  formatPublishRuleLabelBn,
  formatWithheldThresholdTextBn,
} from '@/lib/resultPortalUtils';
import { examService } from '@/services/examService';

describe('resultPortalUtils', () => {
  it('normalizes Bangla and English roll digits cleanly', () => {
    expect(normalizeRollDigits(' ০১৫ ')).toBe('015');
    expect(normalizeRollDigits('104')).toBe('104');
    expect(toBanglaDigits('GPA 5.00 (2026)')).toBe('GPA ৫.০০ (২০২৬)');
  });

  it('parses localized Bengali and English numbers for Founded year and passing rate without resetting to 0', () => {
    expect(parseLocalizedInt('১৯৬৯', 0)).toBe(1969);
    expect(parseLocalizedInt('১৯৬৯ খ্রি.', 0)).toBe(1969);
    expect(parseLocalizedInt('1969', 0)).toBe(1969);
    expect(parseLocalizedInt('৯৫%', 100)).toBe(95);
    expect(parseLocalizedInt('', 0)).toBe(0);
    expect(parseLocalizedInt(undefined, 100)).toBe(100);
  });

  it('formats class and group labels in both Bangla and English', () => {
    expect(formatPortalClassName('9th', 'bn')).toBe('৯ম শ্রেণি');
    expect(formatPortalClassName('9th', 'en')).toBe('Class 9');
    expect(formatPortalGroupName('বিজ্ঞান', 'en')).toBe('Science');
    expect(formatPortalGroupName('Business Studies', 'bn')).toBe('ব্যবসায় শিক্ষা');
  });

  it('prefers published exam by default while respecting explicit URL exam match', () => {
    const exams = [
      { id: '1', title: 'Annual Examination 2026', date: '', status: 'Upcoming', isActive: true, isPublished: false },
      { id: '2', title: 'Half-Yearly Examination 2026', date: '', status: 'Completed', isActive: true, isPublished: true },
    ];
    expect(pickDefaultExamTitle(exams, '')).toBe('Half-Yearly Examination 2026');
    expect(pickDefaultExamTitle(exams, 'Annual Examination 2026')).toBe('Annual Examination 2026');
  });

  it('builds shareable result URL including group only for classes 9 and 10', () => {
    const url9 = buildResultShareUrl('https://school.edu.bd/', {
      exam: 'Annual Examination 2026',
      grade: '9th',
      group: 'Science',
      roll: '০৭',
    });
    expect(url9).toContain('/result/?');
    expect(url9).toContain('grade=9th');
    expect(url9).toContain('group=Science');
    expect(url9).toContain('roll=07');

    const url6 = buildResultShareUrl('https://school.edu.bd', {
      exam: 'Annual Examination 2026',
      grade: '6th',
      group: 'Science',
      roll: '12',
    });
    expect(url6).not.toContain('group=');
    expect(url6).toContain('roll=12');
  });

  describe('custom fail-count online result publication thresholds (অপেক্ষামান / Withheld)', () => {
    beforeEach(() => {
      localStorage.clear();
    });

    it('normalizes Bangla & English max-fail counts and preserves 0 vs unlimited (null)', () => {
      expect(normalizePublishMaxFailCount(null)).toBeNull();
      expect(normalizePublishMaxFailCount(undefined)).toBeNull();
      expect(normalizePublishMaxFailCount('')).toBeNull();
      expect(normalizePublishMaxFailCount(-1)).toBeNull();
      expect(normalizePublishMaxFailCount(0)).toBe(0);
      expect(normalizePublishMaxFailCount('0')).toBe(0);
      expect(normalizePublishMaxFailCount('২')).toBe(2);
      expect(normalizePublishMaxFailCount('3')).toBe(3);
    });

    it('evaluates full-result vs অপেক্ষামান visibility for all-pass, +1 fail, +2 fail, and custom counts', () => {
      // 1. Unlimited (null) — everyone published sees full result
      expect(evaluatePublicResultVisibility(0, null).isWithheld).toBe(false);
      expect(evaluatePublicResultVisibility(5, null).isWithheld).toBe(false);

      // 2. All Pass Only (0) — 0 passes, 1+ withheld ("অপেক্ষামান")
      expect(evaluatePublicResultVisibility(0, 0).isWithheld).toBe(false);
      expect(evaluatePublicResultVisibility(1, 0).isWithheld).toBe(true);
      expect(evaluatePublicResultVisibility(3, 0).isWithheld).toBe(true);

      // 3. Pass + 1 Fail (1) — 0,1 visible; 2+ withheld
      expect(evaluatePublicResultVisibility(0, 1).isWithheld).toBe(false);
      expect(evaluatePublicResultVisibility(1, 1).isWithheld).toBe(false);
      expect(evaluatePublicResultVisibility(2, 1).isWithheld).toBe(true);

      // 4. Pass + 2 Fails (2) — 0,1,2 visible; 3+ withheld ("অপেক্ষামান")
      expect(evaluatePublicResultVisibility(0, 2).isWithheld).toBe(false);
      expect(evaluatePublicResultVisibility(2, 2).isWithheld).toBe(false);
      expect(evaluatePublicResultVisibility(3, 2).isWithheld).toBe(true);

      // 5. Custom limit (e.g. 4) — 0..4 visible; 5+ withheld
      expect(evaluatePublicResultVisibility(4, 4).isWithheld).toBe(false);
      expect(evaluatePublicResultVisibility(5, 4).isWithheld).toBe(true);

      expect(formatPublishRuleLabelBn(0)).toBe('শুধুমাত্র সকল বিষয়ে পাস');
      expect(formatPublishRuleLabelBn(2)).toBe('পাস + সর্বোচ্চ ২ বিষয়ে ফেল');
      expect(formatWithheldThresholdTextBn(2)).toContain('৩+ বিষয়ে ফেল');
    });

    it('persists and resolves per-exam publishMaxFailCount in examService across Bangla/English titles', () => {
      const created = examService.addExam({
        title: 'বার্ষিক পরীক্ষা ২০২৬',
        date: '২০ নভেম্বর ২০২৬',
        isActive: true,
        isPublished: true,
        publishMaxFailCount: 2,
      });

      expect(created.publishMaxFailCount).toBe(2);
      expect(examService.isExamResultPublished('বার্ষিক পরীক্ষা ২০২৬')).toBe(true);
      expect(examService.getExamPublishMaxFailCount('বার্ষিক পরীক্ষা ২০২৬')).toBe(2);
      expect(examService.getExamPublishMaxFailCount('Annual Examination 2026')).toBe(2);

      // Change to All-Pass-Only (0)
      examService.setResultPublishMaxFailCount(created.id, 0);
      expect(examService.getExamPublishMaxFailCount('বার্ষিক পরীক্ষা ২০২৬')).toBe(0);

      // Change back to Unlimited (null)
      examService.setResultPublishMaxFailCount(created.id, null);
      expect(examService.getExamPublishMaxFailCount('বার্ষিক পরীক্ষা ২০২৬')).toBeNull();
    });
  });
});

import { beforeEach, describe, it, expect, vi } from 'vitest';
import crypto from 'crypto';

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
  safeExamViewKey,
  normalizeResultViewStats,
  resolveOnlineRankBadgeMeta,
} from '@/lib/resultPortalUtils';
import { incrementFirestoreCountersAdmin } from '@/lib/firebaseServerAdmin';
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

  describe('online result view counter helpers & atomic Firestore increment', () => {
    it('builds safe Firestore map keys for ASCII and Bangla-only exam identifiers', () => {
      expect(safeExamViewKey('exam_annual_2026')).toBe('exam_annual_2026');
      expect(safeExamViewKey('Annual.Exam/2026 [Live]')).toBe('Annual_Exam_2026_Live');
      expect(safeExamViewKey('বার্ষিক পরীক্ষা ২০২৬')).toMatch(/^exam_[0-9a-f]+$/);
      expect(safeExamViewKey('')).toBe('default_exam');
    });

    it('normalizes raw result_views document safely with non-negative counts', () => {
      expect(normalizeResultViewStats(null)).toEqual({
        totalViews: 0,
        uniqueVisitors: 0,
        eligibleViews: 0,
        withheldViews: 0,
        perExam: {},
        lastViewedAt: null,
      });

      expect(
        normalizeResultViewStats({
          totalViews: 145,
          uniqueVisitors: 92,
          eligibleViews: '120',
          withheldViews: 25,
          perExam: { annual_2026: 145, broken: -5 },
          lastViewedAt: '2026-12-17T10:00:00Z',
        })
      ).toEqual({
        totalViews: 145,
        uniqueVisitors: 92,
        eligibleViews: 120,
        withheldViews: 25,
        perExam: { annual_2026: 145, broken: 0 },
        lastViewedAt: '2026-12-17T10:00:00Z',
      });
    });

    it('sends atomic Firestore documents:commit fieldTransforms in incrementFirestoreCountersAdmin', async () => {
      const { privateKey } = crypto.generateKeyPairSync('rsa', {
        modulusLength: 2048,
        privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
        publicKeyEncoding: { type: 'spki', format: 'pem' },
      });

      const prevSa = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
      process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({
        project_id: 'demo-school-project',
        client_email: 'sa@demo-school-project.iam.gserviceaccount.com',
        private_key: privateKey,
      });

      const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
      const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('oauth2.googleapis.com/token')) {
          return new Response(
            JSON.stringify({ access_token: 'mock-access-token', expires_in: 3600 }),
            { status: 200 }
          );
        }
        const body = init?.body ? JSON.parse(String(init.body)) : {};
        calls.push({ url, body });
        return new Response(JSON.stringify({ writeResults: [{}] }), { status: 200 });
      });

      try {
        const result = await incrementFirestoreCountersAdmin(
          'academic_data',
          'result_views',
          { totalViews: 1, uniqueVisitors: 1, 'perExam.exam_1': 1 },
          ['lastViewedAt', 'updatedAt'],
          mockFetch as unknown as typeof fetch
        );

        expect(result.ok).toBe(true);
        const commitCall = calls.find((c) => c.url.includes(':commit'));
        expect(commitCall).toBeDefined();
        expect(commitCall?.url).toContain('demo-school-project');
        const writes = commitCall?.body.writes as Array<Record<string, unknown>>;
        expect(writes).toHaveLength(1);
        const transform = writes[0].transform as {
          document: string;
          fieldTransforms: Array<Record<string, unknown>>;
        };
        expect(transform.document).toBe(
          'projects/demo-school-project/databases/(default)/documents/academic_data/result_views'
        );
        expect(transform.fieldTransforms).toEqual(
          expect.arrayContaining([
            { fieldPath: 'totalViews', increment: { integerValue: '1' } },
            { fieldPath: 'uniqueVisitors', increment: { integerValue: '1' } },
            { fieldPath: 'perExam.exam_1', increment: { integerValue: '1' } },
            { fieldPath: 'lastViewedAt', setToServerValue: 'REQUEST_TIME' },
            { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
          ])
        );
      } finally {
        if (prevSa === undefined) {
          delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
        } else {
          process.env.FIREBASE_SERVICE_ACCOUNT_JSON = prevSa;
        }
      }
    });
  });

  describe('resolveOnlineRankBadgeMeta', () => {
    it('returns মেধাক্রম when student passed and tiered বিবেচনা labels when failed', () => {
      expect(
        resolveOnlineRankBadgeMeta({ isPassed: true, failedCount: 0, lang: 'bn' })
      ).toEqual({
        title: 'মেধাক্রম',
        subtitle: 'শ্রেণি ও বিভাগ ভিত্তিক অবস্থান',
        isConsideration: false,
      });

      expect(
        resolveOnlineRankBadgeMeta({ isPassed: false, failedCount: 1, lang: 'bn' })
      ).toEqual({
        title: '১ম বিবেচনা',
        subtitle: '১ বিষয়ে অকৃতকার্য — বিশেষ বিবেচনা',
        isConsideration: true,
      });

      expect(
        resolveOnlineRankBadgeMeta({ isPassed: false, failedCount: 2, lang: 'bn' })
      ).toEqual({
        title: '২য় বিবেচনা',
        subtitle: '২ বিষয়ে অকৃতকার্য — বিশেষ বিবেচনা',
        isConsideration: true,
      });

      expect(
        resolveOnlineRankBadgeMeta({
          isPassed: false,
          failedCount: 3,
          isSpeciallyApproved: true,
          lang: 'bn',
        })
      ).toEqual({
        title: 'বিশেষ বিবেচনা',
        subtitle: '৩ বিষয়ে অকৃতকার্য — বিশেষ অনুমোদিত',
        isConsideration: true,
      });

      expect(
        resolveOnlineRankBadgeMeta({
          isPassed: false,
          failedCount: 5,
          isSpeciallyApproved: true,
          lang: 'bn',
        }).title
      ).toBe('বিশেষ বিবেচনা');

      expect(
        resolveOnlineRankBadgeMeta({ isPassed: false, failedCount: 0, lang: 'bn' }).title
      ).toBe('বিশেষ বিবেচনা');
    });

    it('supports English labels for passed and consideration states', () => {
      expect(
        resolveOnlineRankBadgeMeta({ isPassed: true, failedCount: 0, lang: 'en' }).title
      ).toBe('Merit Position');
      expect(
        resolveOnlineRankBadgeMeta({ isPassed: false, failedCount: 1, lang: 'en' }).title
      ).toBe('1st Consideration');
      expect(
        resolveOnlineRankBadgeMeta({ isPassed: false, failedCount: 2, lang: 'en' }).title
      ).toBe('2nd Consideration');
      expect(
        resolveOnlineRankBadgeMeta({ isPassed: false, failedCount: 3, lang: 'en' }).title
      ).toBe('Special Consideration');
    });
  });
});

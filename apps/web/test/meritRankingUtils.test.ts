import { beforeEach, describe, expect, it } from 'vitest';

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
if (typeof (globalThis as unknown as { localStorage?: Storage }).localStorage === 'undefined') {
  (globalThis as unknown as { localStorage: Storage }).localStorage = mockStorage as unknown as Storage;
}
if (typeof (globalThis as unknown as { window?: unknown }).window === 'undefined') {
  (globalThis as unknown as { window: unknown }).window = {
    localStorage: mockStorage,
    dispatchEvent: () => true,
    addEventListener: () => {},
    removeEventListener: () => {},
  };
}

import { computeUnifiedMeritRanking, type UnifiedMeritInput } from '@/lib/meritRankingUtils';
import {
  buildClassPublicationOverview,
  examService,
  resolveScopedPublishMaxFailCount,
} from '@/services/examService';
import { resultService } from '@/services/resultService';
import {
  generateStudentMarksheetData,
  getStudentsForClassSectionGroup,
} from '@/components/OfficialMarksheetSheet';

describe('unified Merit Ranking, Online Marksheet Switch & Class 6-8 Agriculture omission', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('ranks Passed (by GPA) -> 1-Fail (by Total Marks) -> 2-Fail (by Total Marks) -> Special Approval (chronological approval order)', () => {
    const cohort: UnifiedMeritInput[] = [
      // 2-Fail with higher total vs lower total
      { id: 'f2-low', roll: '01', hasFailed: true, failedCount: 2, finalGPA: 0, gpaWithout4th: 0, totalObtained: 540, totalFull: 1000 },
      { id: 'f2-high', roll: '02', hasFailed: true, failedCount: 2, finalGPA: 0, gpaWithout4th: 0, totalObtained: 610, totalFull: 1000 },
      // 1-Fail with higher total vs lower total
      { id: 'f1-low', roll: '03', hasFailed: true, failedCount: 1, finalGPA: 0, gpaWithout4th: 0, totalObtained: 640, totalFull: 1000 },
      { id: 'f1-high', roll: '04', hasFailed: true, failedCount: 1, finalGPA: 0, gpaWithout4th: 0, totalObtained: 710, totalFull: 1000 },
      // 3-Fail (beyond limit 2): one NOT approved, two approved in order [sp-first, sp-second]
      { id: 'f3-withheld', roll: '05', hasFailed: true, failedCount: 3, finalGPA: 0, gpaWithout4th: 0, totalObtained: 520, totalFull: 1000 },
      { id: 'sp-second', roll: '06', hasFailed: true, failedCount: 3, finalGPA: 0, gpaWithout4th: 0, totalObtained: 590, totalFull: 1000 },
      { id: 'sp-first', roll: '07', hasFailed: true, failedCount: 4, finalGPA: 0, gpaWithout4th: 0, totalObtained: 410, totalFull: 1000 },
      // Passed
      { id: 'p-1', roll: '08', hasFailed: false, failedCount: 0, finalGPA: 5.0, gpaWithout4th: 4.8, totalObtained: 910, totalFull: 1000 },
      { id: 'p-2', roll: '09', hasFailed: false, failedCount: 0, finalGPA: 4.5, gpaWithout4th: 4.4, totalObtained: 820, totalFull: 1000 },
    ];

    // Special approvals clicked in order: sp-first FIRST (even with 4 fails & 410 marks), then sp-second SECOND
    const res = computeUnifiedMeritRanking(cohort, {
      publishMaxFailCount: 2,
      specialConsideredIds: ['sp-first', 'sp-second'],
    });

    expect(res.ranked.map((r) => [r.id, r.meritPosition, r.meritTier])).toEqual([
      ['p-1', 1, 'passed'],
      ['p-2', 2, 'passed'],
      ['f1-high', 3, 'failed_tier'],
      ['f1-low', 4, 'failed_tier'],
      ['f2-high', 5, 'failed_tier'],
      ['f2-low', 6, 'failed_tier'],
      ['sp-first', 7, 'special_approved'],
      ['sp-second', 8, 'special_approved'],
      ['f3-withheld', null, 'withheld'],
    ]);
  });

  it('defaults showOnlineMarksheet to OFF (false) and preserves Special Approval order in examService', () => {
    const ex = examService.addExam({
      title: 'বার্ষিক পরীক্ষা ২০২৬',
      isActive: true,
      isPublished: true,
      publishMaxFailCount: 2,
    });

    // Default MUST be false (summary only on /result)
    expect(examService.isOnlineMarksheetEnabled('বার্ষিক পরীক্ষা ২০২৬')).toBe(false);

    examService.setOnlineMarksheetEnabled(ex.id, true);
    expect(examService.isOnlineMarksheetEnabled('Annual Examination 2026')).toBe(true);

    examService.setOnlineMarksheetEnabled(ex.id, false);
    expect(examService.isOnlineMarksheetEnabled('বার্ষিক পরীক্ষা ২০২৬')).toBe(false);

    // Special approval preserves exact click order
    examService.toggleSpecialConsideredStudent('বার্ষিক পরীক্ষা ২০২৬', '9th', 'A', 'বিজ্ঞান', 'STD-12');
    examService.toggleSpecialConsideredStudent('বার্ষিক পরীক্ষা ২০২৬', '9th', 'Science', 'বিজ্ঞান', 'STD-03');
    expect(examService.getSpecialConsideredIds('Annual Examination 2026', '9th', 'Science', 'বিজ্ঞান')).toEqual([
      'STD-12',
      'STD-03',
    ]);
  });

  it('never includes Agricultural Studies or false F in Class 6-8 results and marksheets when absent from curriculum', () => {
    localStorage.setItem(
      'sms_students',
      JSON.stringify([
        {
          id: 'STD-8-01',
          roll: '01',
          name: 'তানিশা সুলতানা',
          grade: '8th',
          section: 'A',
          group: 'সাধারণ',
          religion: 'ইসলাম',
          // Even if imported student row still carried legacy 'কৃষি শিক্ষা'
          optionalSubject: 'কৃষি শিক্ষা',
        },
      ]),
    );

    const students = getStudentsForClassSectionGroup('8th', 'A', 'সাধারণ');
    expect(students).toHaveLength(1);

    const sheet = generateStudentMarksheetData(students[0], {
      selectedExam: 'বার্ষিক পরীক্ষা ২০২৬',
      selectedGrade: '8th',
      selectedBranch: 'A',
    });
    expect(sheet.optionalSubject).toBeNull();
    expect(sheet.subjects.some((s) => s.code === '134' || s.name.includes('কৃষি'))).toBe(false);
    // Standard 6-8 totalFull (9 subjects = 850 or 750 depending on 102/108 50-mark papers = 750, NOT +100 Agri!)
    expect(sheet.totalFull).toBe(750);

    const evalRes = resultService.calculateStudentResult({
      examId: 'বার্ষিক পরীক্ষা ২০২৬',
      student: students[0],
      grade: '8th',
      branch: 'A',
      group: 'সাধারণ',
    });
    expect(evalRes?.optionalSubjectMark).toBeUndefined();
    expect(evalRes?.totalFullMarks).toBe(750);
  });

  it('keeps approved 1-fail students in the 01-fail tier and ranks custom thresholds (3, 4, 5+) strictly by fail count ascending then total marks descending', () => {
    const cohort: UnifiedMeritInput[] = [
      { id: 'p-1', roll: '01', hasFailed: false, failedCount: 0, finalGPA: 5.0, gpaWithout4th: 4.9, totalObtained: 950, totalFull: 1000 },
      { id: 'f1-approved-high', roll: '02', hasFailed: true, failedCount: 1, finalGPA: 0, gpaWithout4th: 0, totalObtained: 720, totalFull: 1000 },
      { id: 'f1-low', roll: '03', hasFailed: true, failedCount: 1, finalGPA: 0, gpaWithout4th: 0, totalObtained: 680, totalFull: 1000 },
      { id: 'f2-high', roll: '04', hasFailed: true, failedCount: 2, finalGPA: 0, gpaWithout4th: 0, totalObtained: 760, totalFull: 1000 },
      { id: 'f3-high', roll: '05', hasFailed: true, failedCount: 3, finalGPA: 0, gpaWithout4th: 0, totalObtained: 790, totalFull: 1000 },
      { id: 'f3-low', roll: '06', hasFailed: true, failedCount: 3, finalGPA: 0, gpaWithout4th: 0, totalObtained: 540, totalFull: 1000 },
      { id: 'f4-withheld', roll: '07', hasFailed: true, failedCount: 4, finalGPA: 0, gpaWithout4th: 0, totalObtained: 510, totalFull: 1000 },
      { id: 'f5-special', roll: '08', hasFailed: true, failedCount: 5, finalGPA: 0, gpaWithout4th: 0, totalObtained: 400, totalFull: 1000 },
    ];

    const res3 = computeUnifiedMeritRanking(cohort, {
      publishMaxFailCount: 3,
      specialConsideredIds: ['f1-approved-high', 'f5-special'],
    });

    expect(res3.ranked.map((r) => [r.id, r.meritPosition, r.meritTier])).toEqual([
      ['p-1', 1, 'passed'],
      ['f1-approved-high', 2, 'failed_tier'],
      ['f1-low', 3, 'failed_tier'],
      ['f2-high', 4, 'failed_tier'],
      ['f3-high', 5, 'failed_tier'],
      ['f3-low', 6, 'failed_tier'],
      ['f5-special', 7, 'special_approved'],
      ['f4-withheld', null, 'withheld'],
    ]);
  });

  it('publishes and unpublishes by exam title via publishExamResultByTitleOrId (including custom fail limits)', () => {
    const published = examService.publishExamResultByTitleOrId('বার্ষিক পরীক্ষা ২০২৬', true, 3);
    expect(published?.title).toBe('বার্ষিক পরীক্ষা ২০২৬');
    expect(published?.isPublished).toBe(true);
    expect(examService.isExamResultPublished('Annual Examination 2026')).toBe(true);
    expect(examService.isExamResultPublished('অর্ধ-বার্ষিক পরীক্ষা ২০২৬')).toBe(false);
    expect(examService.getExamPublishMaxFailCount('বার্ষিক পরীক্ষা ২০২৬')).toBe(3);

    examService.publishExamResultByTitleOrId('বার্ষিক পরীক্ষা ২০২৬', true, 4);
    expect(examService.getExamPublishMaxFailCount('Annual Examination 2026')).toBe(4);

    examService.publishExamResultByTitleOrId('বার্ষিক পরীক্ষা ২০২৬', false);
    expect(examService.isExamResultPublished('বার্ষিক পরীক্ষা ২০২৬')).toBe(false);
    expect(examService.getExamPublishMaxFailCount('বার্ষিক পরীক্ষা ২০২৬')).toBe(4);
  });

  it('supports independent per-class/group allowed fail counts without forcing 5 fails across all classes', () => {
    // Publish Class 6 Section A with 5 allowed fails ONLY (applyToAllClasses: false)
    examService.publishExamResultByTitleOrId('বার্ষিক পরীক্ষা ২০২৬', true, 5, {
      scope: { grade: '6th', branchOrSection: 'A', group: 'সাধারণ' },
      applyToAllClasses: false,
    });

    // Class 6 Section A gets 5, while unconfigured Class 10 Science safely defaults to 0 (pass-only)
    expect(
      examService.getExamPublishMaxFailCount('বার্ষিক পরীক্ষা ২০২৬', {
        grade: '6th',
        branchOrSection: 'A',
        group: 'সাধারণ',
      }),
    ).toBe(5);
    expect(
      examService.getExamPublishMaxFailCount('বার্ষিক পরীক্ষা ২০২৬', {
        grade: '10th',
        branchOrSection: 'Science',
        group: 'বিজ্ঞান',
      }),
    ).toBe(0);

    // Prepare Class 8 Section A with 2 allowed fails and Class 9 Humanities with 1 allowed fail
    examService.savePreparedScopeRankRule(
      'বার্ষিক পরীক্ষা ২০২৬',
      { grade: '8th', branchOrSection: 'A', group: 'সাধারণ' },
      2,
    );
    examService.setScopePublishMaxFailCount(
      'বার্ষিক পরীক্ষা ২০২৬',
      { grade: '9th', branchOrSection: 'মানবিক', group: 'মানবিক' },
      1,
    );

    expect(
      examService.getExamPublishMaxFailCount('Annual Examination 2026', {
        grade: '8th',
        branchOrSection: 'A',
        group: 'সাধারণ',
      }),
    ).toBe(2);
    expect(
      examService.getExamPublishMaxFailCount('Annual Examination 2026', {
        grade: '9th',
        branchOrSection: 'Humanities',
        group: 'মানবিক',
      }),
    ).toBe(1);
    expect(
      examService.getExamPublishMaxFailCount('Annual Examination 2026', {
        grade: '6th',
        branchOrSection: 'A',
        group: 'সাধারণ',
      }),
    ).toBe(5);

    const examRec = examService.getExamByTitleOrId('বার্ষিক পরীক্ষা ২০২৬');
    expect(
      resolveScopedPublishMaxFailCount(examRec, {
        grade: '6th',
        branchOrSection: 'A',
        group: 'সাধারণ',
      }),
    ).toBe(5);
    expect(
      resolveScopedPublishMaxFailCount(examRec, {
        grade: '9th',
        branchOrSection: 'Humanities',
        group: 'মানবিক',
      }),
    ).toBe(1);

    // Resetting Class 9 Humanities override returns it to the exam-wide default (0)
    examService.setScopePublishMaxFailCount(
      'বার্ষিক পরীক্ষা ২০২৬',
      { grade: '9th', branchOrSection: 'মানবিক', group: 'মানবিক' },
      'inherit',
    );
    expect(
      examService.getExamPublishMaxFailCount('বার্ষিক পরীক্ষা ২০২৬', {
        grade: '9th',
        branchOrSection: 'Humanities',
        group: 'মানবিক',
      }),
    ).toBe(0);

    // Toggling Online Marksheet by bilingual title works seamlessly while keeping class scope rules intact
    examService.setOnlineMarksheetEnabledByTitleOrId('Annual Examination 2026', true);
    expect(examService.isOnlineMarksheetEnabled('বার্ষিক পরীক্ষা ২০২৬')).toBe(true);
    expect(
      examService.getExamPublishMaxFailCount('বার্ষিক পরীক্ষা ২০২৬', {
        grade: '6th',
        branchOrSection: 'A',
        group: 'সাধারণ',
      }),
    ).toBe(5);
    examService.setOnlineMarksheetEnabledByTitleOrId('বার্ষিক পরীক্ষা ২০২৬', false);
    expect(examService.isOnlineMarksheetEnabled('Annual Examination 2026')).toBe(false);

    // Class-wise publication overview shows exact subject counts per class (both published & draft)
    const sampleScopes = [
      { grade: '6th' as const, section: 'A', group: 'সাধারণ' as const, count: 81, labelBn: '৬ষ্ঠ · শাখা A' },
      { grade: '8th' as const, section: 'A', group: 'সাধারণ' as const, count: 89, labelBn: '৮ম · শাখা A' },
      { grade: '10th' as const, section: 'Science', group: 'বিজ্ঞান' as const, count: 42, labelBn: '১০ম · বিজ্ঞান' },
    ];
    const publishedOverview = examService.getClassPublicationOverview(
      'বার্ষিক পরীক্ষা ২০২৬',
      sampleScopes,
    );
    expect(
      publishedOverview.map((it) => [it.shortScopeBn, it.visualState, it.ruleBadgeBn]),
    ).toEqual([
      ['৬ষ্ঠ (A)', 'published_custom', '+৫ ফেল'],
      ['৮ম (A)', 'published_custom', '+২ ফেল'],
      ['১০ম বিজ্ঞান', 'published_default', 'সকল পাস'],
    ]);

    // When exam is unpublished, prepared classes show 'প্রস্তুত (...)' while untouched classes show 'অপ্রকাশিত'
    const draftOverview = buildClassPublicationOverview(
      {
        isPublished: false,
        publishMaxFailCount: 0,
        scopePublishMaxFailMap: { '8th__A': 4 },
        scopeRankPreparedMap: { '8th__A': true },
      },
      sampleScopes,
    );
    expect(
      draftOverview.map((it) => [it.shortScopeBn, it.visualState, it.ruleBadgeBn]),
    ).toEqual([
      ['৬ষ্ঠ (A)', 'unpublished', 'অপ্রকাশিত'],
      ['৮ম (A)', 'prepared_draft', 'প্রস্তুত (+৪ ফেল)'],
      ['১০ম বিজ্ঞান', 'unpublished', 'অপ্রকাশিত'],
    ]);
  });
});

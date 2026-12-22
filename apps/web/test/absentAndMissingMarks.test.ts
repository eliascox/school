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

import {
  formatMarkInputDisplay,
  formatTotalWithSpecialStatus,
  parseMarkCellInput,
  summarizeSubjectComponentStatuses,
} from '@/lib/markStatusUtils';
import {
  getUniversalStudentMark,
  invalidateMarkStorageCache,
} from '@/lib/markStorageUtils';
import {
  type MarkRowLike,
  mergeMarkRows,
  shouldApplyCloudMark,
} from '@/lib/markSyncUtils';
import { auditExamAbsentAndMissing } from '@/lib/examReadinessAudit';
import { examService } from '@/services/examService';
import { resultService } from '@/services/resultService';
import { buildTabulationRow, formatTabulationSubColCell } from '@/lib/tabulationStudioUtils';

describe('Absent (A) and Missing Script (M) Marks Lifecycle & Strict Publish Guard', () => {
  beforeEach(() => {
    localStorage.clear();
    invalidateMarkStorageCache();
  });

  it('parses A/a, M/m, Bengali/English digits, and allows replacing M with 0 or any digit in 1 keystroke', () => {
    expect(parseMarkCellInput('A', 70)).toEqual({
      status: 'A',
      numeric: 0,
      isBlank: false,
      wasClamped: false,
    });
    expect(parseMarkCellInput('m', 30)).toEqual({
      status: 'M',
      numeric: 0,
      isBlank: false,
      wasClamped: false,
    });

    // Typing 'A' or 'M' into a cell currently holding '0'
    expect(parseMarkCellInput('0A', 70, null).status).toBe('A');
    expect(parseMarkCellInput('0m', 70, null).status).toBe('M');

    // Replacing 'M' with '0' or '০' or '48' without pre-clearing
    const replacedWithZero = parseMarkCellInput('M0', 70, 'M');
    expect(replacedWithZero).toEqual({
      status: null,
      numeric: 0,
      isBlank: false,
      wasClamped: false,
    });
    const replacedWithBnZero = parseMarkCellInput('M০', 70, 'M');
    expect(replacedWithBnZero).toEqual({
      status: null,
      numeric: 0,
      isBlank: false,
      wasClamped: false,
    });
    const replacedWithScore = parseMarkCellInput('M৪৮', 70, 'M');
    expect(replacedWithScore).toEqual({
      status: null,
      numeric: 48,
      isBlank: false,
      wasClamped: false,
    });

    expect(formatMarkInputDisplay(0, 'A')).toBe('A');
    expect(formatMarkInputDisplay(0, 'M')).toBe('M');
    expect(formatMarkInputDisplay(0, null)).toBe('0');
  });

  it('preserves canonical A and M rows during mergeMarkRows and cloud sync without shadowing by stale aliases', () => {
    const canonicalList: MarkRowLike[] = [
      { id: 's1', roll: '01', written: 0, mcq: 0, practical: 0, total: 0, writtenStatus: 'A' },
      { id: 's5', roll: '05', written: 0, mcq: 0, practical: 0, total: 0, writtenStatus: 'M' },
    ];
    const staleAliasList: MarkRowLike[] = [
      { id: 's1', roll: '01', written: 55, mcq: 20, practical: 0, total: 75 },
      { id: 's5', roll: '05', written: 40, mcq: 15, practical: 0, total: 55 },
    ];

    const merged = mergeMarkRows([canonicalList, staleAliasList]);
    expect(merged.get('01')?.writtenStatus).toBe('A');
    expect(merged.get('01')?.total).toBe(0);
    expect(merged.get('05')?.writtenStatus).toBe('M');
    expect(merged.get('05')?.total).toBe(0);

    // Cloud payload carrying 'M' or 'A' (numeric sum 0) must be recognized as valid signal
    const cloudWithM = JSON.stringify(canonicalList);
    const localOldNumeric = JSON.stringify(staleAliasList);
    expect(
      shouldApplyCloudMark({
        localValue: localOldNumeric,
        cloudValue: cloudWithM,
        localSavedAt: 1000,
        cloudSavedAt: 2000,
      }),
    ).toBe(true);
  });

  it('retrieves A & M via getUniversalStudentMark, evaluates M as failed, and formats Tabulation cells cleanly', () => {
    const examTitle = 'বার্ষিক পরীক্ষা ২০২৬';
    localStorage.setItem(
      `sms_marks_${examTitle}_8th_A_সাধারণ_গণিত`,
      JSON.stringify([
        { id: 'st-1', roll: '01', name: 'রহিম', written: 0, mcq: 0, practical: 0, total: 0, writtenStatus: 'A', totalStatus: 'A' },
        { id: 'st-5', roll: '05', name: 'করিম', written: 0, mcq: 0, practical: 0, total: 0, writtenStatus: 'M', totalStatus: 'M' },
      ]),
    );
    invalidateMarkStorageCache();

    const m1 = getUniversalStudentMark({
      exam: examTitle,
      grade: '8th',
      branch: 'A',
      group: 'সাধারণ',
      subjectCodeOrName: 'গণিত',
      studentRoll: '01',
      studentId: 'st-1',
    });
    expect(m1.hasAbsent).toBe(true);
    expect(m1.cqStatus).toBe('A');

    const m5 = getUniversalStudentMark({
      exam: examTitle,
      grade: '8th',
      branch: 'A',
      group: 'সাধারণ',
      subjectCodeOrName: 'গণিত',
      studentRoll: '05',
      studentId: 'st-5',
    });
    expect(m5.hasMissing).toBe(true);
    expect(m5.cqStatus).toBe('M');

    const eval5 = resultService.calculateStudentResult({
      examId: examTitle,
      student: { id: 'st-5', roll: '05', name: 'করিম', religion: 'Muslim' },
      grade: '8th',
      branch: 'A',
      group: 'সাধারণ',
    });
    expect(eval5?.hasMissingMarks).toBe(true);
    expect(eval5?.isPassed).toBe(false);

    const tabRow = buildTabulationRow(
      {
        id: 'st-5',
        roll: '05',
        name: 'করিম',
        gradeKey: '8th',
        sectionNorm: 'A',
        groupBn: 'সাধারণ',
        optionalSubject: '',
        religion: 'Muslim',
      },
      eval5,
      [{ code: '109', name: 'গণিত', fullMarks: 100, cqFull: 100, mcqFull: 0 }],
    );
    const mathCell = Object.values(tabRow.subjectMarksMap).find((c) => c.hasMissing);
    expect(mathCell).toBeDefined();
    expect(formatTabulationSubColCell(mathCell!, 'tot', 'bn')).toEqual({
      text: 'M',
      specialStatus: 'M',
    });
  });

  it('generates Absent (01, 02) & Missing (05, 06) warnings and STRICTLY BLOCKS publish until every M is replaced with 0 or digits', () => {
    const examTitle = 'বার্ষিক পরীক্ষা ২০২৬';
    const students = [
      { id: 'st-1', roll: '01', name: 'আদনান', grade: '8th', section: 'A', group: 'সাধারণ', religion: 'Muslim' },
      { id: 'st-2', roll: '02', name: 'তানভীর', grade: '8th', section: 'A', group: 'সাধারণ', religion: 'Muslim' },
      { id: 'st-5', roll: '05', name: 'রাফি', grade: '8th', section: 'A', group: 'সাধারণ', religion: 'Muslim' },
      { id: 'st-6', roll: '06', name: 'সাকিব', grade: '8th', section: 'A', group: 'সাধারণ', religion: 'Muslim' },
    ];
    localStorage.setItem('sms_students', JSON.stringify(students));

    // Roll 01 & 02 are Absent ('A') in গণিত; Roll 05 & 06 have Missing Script ('M') in বিজ্ঞান
    localStorage.setItem(
      `sms_marks_${examTitle}_8th_A_সাধারণ_গণিত`,
      JSON.stringify([
        { id: 'st-1', roll: '01', name: 'আদনান', written: 0, mcq: 0, practical: 0, total: 0, writtenStatus: 'A', totalStatus: 'A' },
        { id: 'st-2', roll: '02', name: 'তানভীর', written: 0, mcq: 0, practical: 0, total: 0, writtenStatus: 'A', totalStatus: 'A' },
        { id: 'st-5', roll: '05', name: 'রাফি', written: 65, mcq: 0, practical: 0, total: 65 },
        { id: 'st-6', roll: '06', name: 'সাকিব', written: 70, mcq: 0, practical: 0, total: 70 },
      ]),
    );
    localStorage.setItem(
      `sms_marks_${examTitle}_8th_A_সাধারণ_বিজ্ঞান`,
      JSON.stringify([
        { id: 'st-1', roll: '01', name: 'আদনান', written: 60, mcq: 0, practical: 0, total: 60 },
        { id: 'st-2', roll: '02', name: 'তানভীর', written: 62, mcq: 0, practical: 0, total: 62 },
        { id: 'st-5', roll: '05', name: 'রাফি', written: 0, mcq: 0, practical: 0, total: 0, writtenStatus: 'M', totalStatus: 'M' },
        { id: 'st-6', roll: '06', name: 'সাকিব', written: 0, mcq: 0, practical: 0, total: 0, writtenStatus: 'M', totalStatus: 'M' },
      ]),
    );
    invalidateMarkStorageCache();

    const exam = examService.addExam({
      title: examTitle,
      isActive: true,
      isPublished: false,
    });

    const auditBefore = auditExamAbsentAndMissing({
      examTitle,
      students,
      scope: { grade: '8th', branchOrSection: 'A', group: 'সাধারণ' },
    });

    expect(auditBefore.hasAbsent).toBe(true);
    expect(auditBefore.absentStudents.map((s) => s.rollBn)).toEqual(['০১', '০২']);
    expect(auditBefore.absentWarningTextBn).toContain('০১, ০২');

    expect(auditBefore.hasMissing).toBe(true);
    expect(auditBefore.canPublish).toBe(false);
    expect(auditBefore.missingStudents.map((s) => s.rollBn)).toEqual(['০৫', '০৬']);
    expect(auditBefore.missingBlockerTextBn).toContain('০৫, ০৬');

    // Attempt 1: Publish via publishExamResultByTitleOrId MUST BE BLOCKED while 'M' exists!
    const blockedRes = examService.publishExamResultByTitleOrId(examTitle, true, 2, {
      scope: { grade: '8th', branchOrSection: 'A', group: 'সাধারণ' },
    });
    expect(blockedRes).toBeNull();
    expect(examService.isExamResultPublished(examTitle)).toBe(false);

    // Attempt 2: Toggle publish via Exam Management card MUST ALSO BE BLOCKED while 'M' exists!
    expect(examService.toggleResultPublished(exam.id)).toBe(false);
    expect(examService.isExamResultPublished(examTitle)).toBe(false);

    // Now replace Roll 05's 'M' with 0 and Roll 06's 'M' with 45 (while Roll 01 & 02 keep 'A')
    localStorage.setItem(
      `sms_marks_${examTitle}_8th_A_সাধারণ_বিজ্ঞান`,
      JSON.stringify([
        { id: 'st-1', roll: '01', name: 'আদনান', written: 60, mcq: 0, practical: 0, total: 60 },
        { id: 'st-2', roll: '02', name: 'তানভীর', written: 62, mcq: 0, practical: 0, total: 62 },
        { id: 'st-5', roll: '05', name: 'রাফি', written: 0, mcq: 0, practical: 0, total: 0 },
        { id: 'st-6', roll: '06', name: 'সাকিব', written: 45, mcq: 0, practical: 0, total: 45 },
      ]),
    );
    invalidateMarkStorageCache();

    const auditAfter = auditExamAbsentAndMissing({
      examTitle,
      students,
      scope: { grade: '8th', branchOrSection: 'A', group: 'সাধারণ' },
    });
    expect(auditAfter.hasMissing).toBe(false);
    expect(auditAfter.canPublish).toBe(true);
    // Absent ('A') warning still reports Roll 01, 02 without blocking publication
    expect(auditAfter.hasAbsent).toBe(true);
    expect(auditAfter.absentStudents.map((s) => s.rollBn)).toEqual(['০১', '০২']);

    // Publish NOW succeeds cleanly!
    const publishedRes = examService.publishExamResultByTitleOrId(examTitle, true, 2, {
      scope: { grade: '8th', branchOrSection: 'A', group: 'সাধারণ' },
    });
    expect(publishedRes?.isPublished).toBe(true);
    expect(examService.isExamResultPublished(examTitle)).toBe(true);
  });

  it('formats mixed multi-part totals (e.g. CQ=42 + MCQ=M -> "42 (M)", CQ=45 + MCQ=A -> "45 (A)")', () => {
    const metaMissing = summarizeSubjectComponentStatuses([
      { enabled: true, status: null, numeric: 42 },
      { enabled: true, status: 'M', numeric: 0 },
    ]);
    expect(metaMissing.hasMissing).toBe(true);
    expect(formatTotalWithSpecialStatus(42, metaMissing)).toBe('42 (M)');

    const metaAllAbsent = summarizeSubjectComponentStatuses([
      { enabled: true, status: 'A', numeric: 0 },
      { enabled: true, status: 'A', numeric: 0 },
    ]);
    expect(metaAllAbsent.totalStatus).toBe('A');
    expect(formatTotalWithSpecialStatus(0, metaAllAbsent)).toBe('A');
  });
});

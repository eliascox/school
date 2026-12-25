import { describe, it, expect, beforeEach } from 'vitest';

const store: Record<string, string> = {};
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => store[k] ?? null,
  setItem: (k: string, v: string) => {
    store[k] = v;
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
(globalThis as unknown as { window: unknown }).window = {
  ...globalThis,
  dispatchEvent: () => true,
  addEventListener: () => {},
  removeEventListener: () => {},
};

import {
  findMaxRollInTargetScope,
  computeLatePromotionRollMap,
  computeMeritSyncedRollMap,
  detectDuplicateRollsInScope,
  type StudentPromotionItem,
} from '@/lib/promotionUtils';
import { studentService } from '@/services/studentService';

describe('late / special consideration & application promotion auto-roll engine', () => {
  beforeEach(() => {
    localStorage.clear();
    studentService.invalidateCache();
  });

  it('finds max roll in 2027 target class/section while ignoring old 2026 students in that class', () => {
    const allStudents = [
      // Old 2026 Class 7 students with higher rolls must NOT pollute 2027 roll sequence
      { id: 'old-7-99', grade: '7th', section: 'A', session: '২০২৬', roll: '99' },
      { id: 'old-7-88', grade: '7th', section: 'A', session: '2026', roll: '88' },
      // Promoted 2027 Class 7 Section A students (01..65)
      { id: 'new-7-01', grade: '7th', section: 'A', session: '২০২৭', roll: '01' },
      { id: 'new-7-65', grade: '7th', section: 'A', session: '2027', roll: '৬৫' },
      // Promoted 2027 Class 7 Section B student (01..12)
      { id: 'new-7-b12', grade: '7th', section: 'B', session: '২০২৭', roll: '12' },
    ];

    expect(
      findMaxRollInTargetScope(allStudents, '7th', '২০২৭', { section: 'A' }),
    ).toBe(65);
    expect(
      findMaxRollInTargetScope(allStudents, '7th', '২০২৭', { section: 'B' }),
    ).toBe(12);
    expect(
      findMaxRollInTargetScope(allStudents, '7th', '২০২৭', { section: 'C' }),
    ).toBe(0);
  });

  it('assigns 66, 67... for late promotions in Section A and keeps Section B / Group sequences isolated', () => {
    const allStudents = Array.from({ length: 65 }, (_, idx) => ({
      id: `p7-a-${idx + 1}`,
      grade: '7th',
      section: 'A',
      group: 'সাধারণ',
      session: '২০২৭',
      roll: String(idx + 1).padStart(2, '0'),
    }));
    allStudents.push({
      id: 'p7-b-10',
      grade: '7th',
      section: 'B',
      group: 'সাধারণ',
      session: '২০২৭',
      roll: '10',
    });

    const lateCandidates: StudentPromotionItem[] = [
      {
        id: 'late-a-low',
        roll: '22',
        name: 'Late Applicant Low Marks',
        grade: '6th',
        section: 'A',
        group: 'সাধারণ',
        gpa: '0.00',
        status: 'Fail',
        hasMarks: true,
        failedCount: 3,
        totalObtained: 210,
        selected: true,
      },
      {
        id: 'late-a-better',
        roll: '12',
        name: 'Late Applicant Better Marks',
        grade: '6th',
        section: 'A',
        group: 'সাধারণ',
        gpa: '0.00',
        status: 'Fail',
        hasMarks: true,
        failedCount: 2,
        totalObtained: 310,
        selected: true,
      },
      {
        id: 'late-b-one',
        roll: '08',
        name: 'Late Section B Student',
        grade: '6th',
        section: 'A',
        group: 'সাধারণ',
        gpa: '0.00',
        status: 'Fail',
        hasMarks: true,
        failedCount: 2,
        totalObtained: 290,
        selected: true,
      },
    ];

    const rollMap = computeLatePromotionRollMap(
      allStudents,
      lateCandidates,
      '7th',
      '২০২৭',
      {
        sectionOverrides: { 'late-b-one': 'B' },
      },
    );

    expect(rollMap['late-a-better']).toBe('66');
    expect(rollMap['late-a-low']).toBe('67');
    expect(rollMap['late-b-one']).toBe('11');
  });

  it('guards computeMeritSyncedRollMap against resetting to 01 when targetSession already has promoted students', () => {
    const existing2027 = [
      { id: 's1', grade: '7th', section: 'A', session: '২০২৭', roll: '01' },
      { id: 's2', grade: '7th', section: 'A', session: '২০২৭', roll: '02' },
    ];
    const remainingCandidate: StudentPromotionItem[] = [
      {
        id: 'rem-1',
        roll: '01',
        name: 'Remaining Student',
        grade: '6th',
        section: 'A',
        group: 'সাধারণ',
        gpa: '3.50',
        status: 'Pass',
        hasMarks: true,
        selected: true,
      },
    ];

    // Merit mode offsets to 03 instead of colliding with 01
    const meritMap = computeMeritSyncedRollMap(remainingCandidate, 'merit', '7th', {
      existingTargetStudents: existing2027,
      targetSession: '২০২৭',
    });
    expect(meritMap['rem-1']).toBe('03');

    // Keep mode also shifts roll 01 -> 03 because 01 & 02 are already taken in 2027 Class 7 Section A
    const keepMap = computeMeritSyncedRollMap(remainingCandidate, 'keep', '7th', {
      existingTargetStudents: existing2027,
      targetSession: '২০২৭',
    });
    expect(keepMap['rem-1']).toBe('03');
  });

  it('detects duplicate rolls in target scope before execution', () => {
    const existing = [
      { id: 'ex-1', grade: '9th', group: 'বিজ্ঞান', session: '২০২৭', roll: '01' },
    ];

    const dup = detectDuplicateRollsInScope(existing, '9th', '২০২৭', [
      { studentId: 'cand-1', newRoll: '01', group: 'বিজ্ঞান' },
    ]);
    expect(dup.hasDuplicates).toBe(true);
    expect(dup.conflicts[0].roll).toBe('01');

    // Different group (মানবিক) with roll 01 is valid and NOT a duplicate!
    const cleanOtherGroup = detectDuplicateRollsInScope(existing, '9th', '২০২৭', [
      { studentId: 'cand-2', newRoll: '01', group: 'মানবিক' },
    ]);
    expect(cleanOtherGroup.hasDuplicates).toBe(false);
  });

  it('persists promotionType, promotionReason, promotionRefNo, promotionApprovedBy and cleans them on Undo rollback', () => {
    const st = studentService.addStudent({
      id: 'LATE-ST-12',
      name: 'আবেদনকারী শিক্ষার্থী',
      grade: '6th',
      roll: '12',
      section: 'A',
      group: 'সাধারণ',
      session: '২০২৬',
    });

    const res = studentService.promoteStudents(
      [st.id],
      '7th',
      '২০২৭',
      undefined,
      { [st.id]: '66' },
      { [st.id]: { section: 'A', group: 'সাধারণ' } },
      {
        promotionType: 'application',
        promotionReason: 'অভিভাবকের লিখিত আবেদন ও প্রধান শিক্ষকের অনুমোদন',
        promotionRefNo: 'আব-২৭/০৪',
        promotionApprovedBy: 'প্রধান শিক্ষক',
      },
    );

    expect(res.success).toBe(true);
    const promoted = studentService.getAllStudents().find((s) => s.id === st.id);
    expect(promoted?.grade).toBe('7th');
    expect(promoted?.session).toBe('২০২৭');
    expect(promoted?.roll).toBe('66');
    expect(promoted?.prevRoll).toBe('12');
    expect(promoted?.promotionType).toBe('application');
    expect(promoted?.promotionReason).toBe('অভিভাবকের লিখিত আবেদন ও প্রধান শিক্ষকের অনুমোদন');
    expect(promoted?.promotionRefNo).toBe('আব-২৭/০৪');
    expect(promoted?.promotionApprovedBy).toBe('প্রধান শিক্ষক');

    // Undo rollback restores original 2026 Class 6 roll 12 and clears promotion metadata
    const undo = studentService.rollbackPromotionBatch(res.rollbackSnapshots);
    expect(undo.success).toBe(true);

    const restored = studentService.getAllStudents().find((s) => s.id === st.id);
    expect(restored?.grade).toBe('6th');
    expect(restored?.session).toBe('২০২৬');
    expect(restored?.roll).toBe('12');
    expect(restored?.promotionType).toBeUndefined();
    expect(restored?.promotionReason).toBeUndefined();
    expect(restored?.promotionRefNo).toBeUndefined();
    expect(restored?.promotionApprovedBy).toBeUndefined();
    expect(restored?.promotedAt).toBeUndefined();
  });
});

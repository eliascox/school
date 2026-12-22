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
  buildSafeStagedBatch,
  computeMeritSyncedRollMap,
  detectTargetClassCollision,
  type StudentPromotionItem,
} from '@/lib/promotionUtils';
import { studentService } from '@/services/studentService';
import { promotionSyncService } from '@/services/promotionSyncService';

describe('merit-synced & collision-free promotion engine', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('detects Class 6 → 7 collision when Class 7 still holds 2026 students and clears once 7th moves out', () => {
    const students = [
      { id: 's6', grade: '6th', session: '২০২৬' },
      { id: 's7a', grade: '7th', session: '২০২৬' },
      { id: 's7b', grade: '7th', session: '2026' },
    ];

    const blocked = detectTargetClassCollision(students, '6th', '7th', '২০২৬', '২০২৭');
    expect(blocked.hasCollision).toBe(true);
    expect(blocked.blockingCount).toBe(2);
    expect(blocked.recommendedPreviousGrade).toBe('7th');

    const cleared = detectTargetClassCollision(
      [{ grade: '6th', session: '২০২৬' }],
      '6th',
      '7th',
      '২০২৬',
      '২০২৭',
    );
    expect(cleared.hasCollision).toBe(false);
    expect(cleared.blockingCount).toBe(0);
  });

  it('assigns merit-synced rolls strictly from meritPosition and isolates Section A vs Section B', () => {
    const items: StudentPromotionItem[] = [
      {
        id: 'a-special',
        roll: '15',
        name: 'A Special',
        grade: '6th',
        section: 'A',
        group: 'সাধারণ',
        gpa: '0.00',
        status: 'Fail',
        hasMarks: true,
        failedCount: 3,
        meritPosition: 3,
        meritTier: 'special_approved',
        isApprovedByMeritList: true,
        isSpeciallyApproved: true,
        selected: true,
      },
      {
        id: 'a-fail1',
        roll: '09',
        name: 'A Fail1',
        grade: '6th',
        section: 'A',
        group: 'সাধারণ',
        gpa: '0.00',
        status: 'Fail',
        hasMarks: true,
        failedCount: 1,
        meritPosition: 2,
        meritTier: 'failed_tier',
        isApprovedByMeritList: true,
        selected: true,
      },
      {
        id: 'a-pass',
        roll: '04',
        name: 'A Pass',
        grade: '6th',
        section: 'A',
        group: 'সাধারণ',
        gpa: '5.00',
        status: 'Pass',
        hasMarks: true,
        meritPosition: 1,
        meritTier: 'passed',
        isApprovedByMeritList: true,
        selected: true,
      },
      {
        id: 'b-pass',
        roll: '07',
        name: 'B Pass',
        grade: '6th',
        section: 'B',
        group: 'সাধারণ',
        gpa: '4.50',
        status: 'Pass',
        hasMarks: true,
        meritPosition: 1,
        meritTier: 'passed',
        isApprovedByMeritList: true,
        selected: true,
      },
      {
        id: 'a-withheld',
        roll: '12',
        name: 'A Withheld',
        grade: '6th',
        section: 'A',
        group: 'সাধারণ',
        gpa: '0.00',
        status: 'Fail',
        hasMarks: true,
        failedCount: 6,
        meritPosition: null,
        meritTier: 'withheld',
        isApprovedByMeritList: false,
        selected: false,
      },
    ];

    const rollMap = computeMeritSyncedRollMap(items, 'merit', '7th');
    expect(rollMap['a-pass']).toBe('01');
    expect(rollMap['a-fail1']).toBe('02');
    expect(rollMap['a-special']).toBe('03');
    expect(rollMap['b-pass']).toBe('01'); // Separate sequence for Section B!
    expect(rollMap['a-withheld']).toBeUndefined();
  });

  it('prevents cross-session overwrite in studentService dedupe and supports exact 1-click rollback', () => {
    const old7 = studentService.addStudent({
      id: 'OLD-7-01',
      name: 'Old Class 7 Roll 01',
      grade: '7th',
      roll: '01',
      section: 'A',
      group: 'সাধারণ',
      session: '২০২৬',
    });
    const st6 = studentService.addStudent({
      id: 'NEW-6-05',
      name: 'Class 6 Promoted Roll 01',
      grade: '6th',
      roll: '05',
      section: 'A',
      group: 'সাধারণ',
      session: '২০২৬',
    });

    const promoRes = studentService.promoteStudents([st6.id], '7th', '২০২৭', undefined, {
      [st6.id]: '01',
    });
    expect(promoRes.success).toBe(true);
    expect(promoRes.rollbackSnapshots).toHaveLength(1);

    // Filter by session keeps 2026 Class 7 and 2027 Class 7 completely isolated!
    const only2026Class7 = studentService.getStudentsByFilter('7th', 'A', undefined, '২০২৬');
    const only2027Class7 = studentService.getStudentsByFilter('7th', 'A', undefined, '২০২৭');
    expect(only2026Class7.map((s) => s.id)).toEqual([old7.id]);
    expect(only2027Class7.map((s) => s.id)).toEqual([st6.id]);

    // Rollback restores exact previous grade, roll, and session
    const undoRes = studentService.rollbackPromotionBatch(promoRes.rollbackSnapshots);
    expect(undoRes.success).toBe(true);

    const restored6 = studentService.getAllStudents().find((s) => s.id === st6.id);
    expect(restored6?.grade).toBe('6th');
    expect(restored6?.roll).toBe('05');
    expect(restored6?.session).toBe('২০২৬');
    expect(restored6?.prevGrade).toBeUndefined();
  });

  it('persists and manages staged 2027 batches without touching active student records', () => {
    const sample: StudentPromotionItem = {
      id: 'ST-6-1',
      roll: '05',
      name: 'Test Six',
      grade: '6th',
      section: 'A',
      group: 'সাধারণ',
      gpa: '5.00',
      status: 'Pass',
      hasMarks: true,
      meritPosition: 1,
      meritTier: 'passed',
      selected: true,
    };
    const batch = buildSafeStagedBatch({
      examTitle: 'Annual Exam 2026',
      fromGrade: '6th',
      toGrade: '৭ম শ্রেণি (7th)',
      sourceSession: '২০২৬',
      targetSession: '২০২৭',
      rollMode: 'merit',
      selectedStudents: [sample],
      rollPreviewMap: { 'ST-6-1': '01' },
    });

    promotionSyncService.saveStagedBatch(batch);
    const loaded = promotionSyncService.getStagedBatchForGrade('6th');
    expect(loaded?.entries).toHaveLength(1);
    expect(loaded?.entries[0].newRoll).toBe('01');

    promotionSyncService.removeStagedBatch(batch.id);
    expect(promotionSyncService.getStagedBatchForGrade('6th')).toBeNull();
  });
});

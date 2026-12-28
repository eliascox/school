import { describe, it, expect, beforeEach, vi } from 'vitest';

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

import { studentService } from '@/services/studentService';
import { supabaseSyncService } from '@/services/supabaseSyncService';
import {
  countStudentsForSession,
  DEFAULT_ACADEMIC_SESSIONS,
} from '@/lib/academicSessionUtils';
import { detectDesyncedPromotionLogs } from '@/lib/promotionUtils';

describe('2027 promotion session persistence & cloud realtime race protection', () => {
  beforeEach(() => {
    localStorage.clear();
    studentService.invalidateCache();
    vi.restoreAllMocks();
  });

  it('updates session to ২০২৭, updates gradeBn to target class, and counts promoted students under 2027 session', () => {
    const s1 = studentService.addStudent({
      id: 'PROMO-27-1',
      studentUid: '2606001',
      name: 'তৌফিকা নাজনীন',
      grade: '6th',
      gradeBn: '৬ষ্ঠ শ্রেণি',
      section: 'A',
      group: 'সাধারণ',
      session: '২০২৬',
      roll: '05',
    });
    const s2 = studentService.addStudent({
      id: 'STAY-26-2',
      studentUid: '2606002',
      name: 'অকৃতকার্য শিক্ষার্থী',
      grade: '6th',
      gradeBn: '৬ষ্ঠ শ্রেণি',
      section: 'A',
      group: 'সাধারণ',
      session: '২০২৬',
      roll: '12',
    });

    const res = studentService.promoteStudents([s1.id], '7th', '২০২৭', undefined, {
      [s1.id]: '01',
    });
    expect(res.success).toBe(true);

    const all = studentService.getAllStudents();
    const promoted = all.find((s) => s.id === s1.id)!;
    const stayed = all.find((s) => s.id === s2.id)!;

    expect(promoted.session).toBe('২০২৭');
    expect(promoted.grade).toBe('7th');
    expect(promoted.gradeBn).toBe('৭ম শ্রেণি');
    expect(promoted.roll).toBe('01');
    expect(promoted.studentUid).toBe('2606001');

    expect(stayed.session).toBe('২০২৬');
    expect(stayed.grade).toBe('6th');

    const ses2026 = DEFAULT_ACADEMIC_SESSIONS.find((s) => s.year === 2026)!;
    const ses2027 = DEFAULT_ACADEMIC_SESSIONS.find((s) => s.year === 2027)!;
    expect(countStudentsForSession(all, ses2027)).toBe(1);
    expect(countStudentsForSession(all, ses2026)).toBe(1);
  });

  it('does NOT strip studentUid, prevGrade, prevSession, or promotionType when serializing promoted students to cloud', async () => {
    const capturedBatches: Array<Array<{ docId: string; data: Record<string, unknown> }>> = [];
    vi.spyOn(
      supabaseSyncService as unknown as {
        uploadCollectionDocs: (
          col: string,
          entries: Array<{ docId: string; data: Record<string, unknown> }>,
        ) => Promise<number>;
      },
      'uploadCollectionDocs',
    ).mockImplementation(async (_col, entries) => {
      capturedBatches.push(entries);
      return entries.length;
    });

    const st = studentService.addStudent({
      id: 'SYNC-UID-1',
      studentUid: '2608001',
      name: 'নুসাইবা ইয়াকিন',
      grade: '8th',
      section: 'A',
      group: 'সাধারণ',
      session: '২০২৬',
      roll: '01',
    });

    studentService.promoteStudents([st.id], '9th', '২০২৭', 'সাধারণ', { [st.id]: '01' });
    const promoted = studentService.getAllStudents().find((s) => s.id === st.id)!;

    await supabaseSyncService.syncStudentsBatchToCloud([promoted]);
    expect(capturedBatches.length).toBeGreaterThan(0);

    const latestBatch = capturedBatches[capturedBatches.length - 1];
    const uploadedDoc = latestBatch.find((item) => item.docId === st.id)!;
    expect(uploadedDoc.data.session).toBe('২০২৭');
    expect(uploadedDoc.data.grade).toBe('9th');
    expect(uploadedDoc.data.studentUid).toBe('2608001');
    expect(uploadedDoc.data.prevGrade).toBe('8th');
    expect(uploadedDoc.data.prevSession).toBe('২০২৬');
    expect(uploadedDoc.data.promotionType).toBe('regular');
  });

  it('prevents stale 2026 cloud bootstrap pull from overwriting locally promoted 2027 students while sync is in-flight or pending', () => {
    const st = studentService.addStudent({
      id: 'RACE-ST-01',
      studentUid: '2606010',
      name: 'রাফিয়া বিনতে আশেক',
      grade: '6th',
      section: 'A',
      group: 'সাধারণ',
      session: '২০২৬',
      roll: '10',
    });

    // User promotes student locally to 7th (২০২৭)
    studentService.promoteStudents([st.id], '7th', '২০২৭', undefined, { [st.id]: '02' });

    // Simulate stale 2026 cloud bootstrap payload arriving 700ms later BEFORE cloud students table updated
    const staleCloudStudents = [
      {
        id: 'RACE-ST-01',
        studentUid: '2606010',
        name: 'রাফিয়া বিনতে আশেক',
        grade: '6th',
        section: 'A',
        group: 'সাধারণ',
        session: '২০২৬',
        roll: '10',
      },
    ];

    const merged = (
      supabaseSyncService as unknown as {
        mergeCloudStudentsPreservingLocalPending: (cloud: unknown[]) => Array<{
          id: string;
          grade: string;
          session?: string;
          roll: string;
        }>;
      }
    ).mergeCloudStudentsPreservingLocalPending(staleCloudStudents);

    const survivor = merged.find((s) => s.id === 'RACE-ST-01')!;
    expect(survivor.session).toBe('২০২৭');
    expect(survivor.grade).toBe('7th');
    expect(survivor.roll).toBe('02');
  });

  it('detects desynced active promotion logs whose students are still stuck in 2026 instead of 2027', () => {
    const logs = [
      {
        id: 'LOG-STUCK-6',
        fromGradeKey: '6th',
        toGradeKey: '7th',
        fromGrade: '৬ষ্ঠ',
        toGrade: '৭ম শ্রেণি (7th)',
        session: '২০২৭',
        sourceSession: '২০২৬',
        promotedIds: ['s1', 's2'],
      },
      {
        id: 'LOG-GOOD-7',
        fromGradeKey: '7th',
        toGradeKey: '8th',
        fromGrade: '৭ম',
        toGrade: '৮ম শ্রেণি (8th)',
        session: '২০২৭',
        sourceSession: '২০২৬',
        promotedIds: ['s3'],
      },
      {
        id: 'LOG-ROLLEDBACK',
        fromGradeKey: '8th',
        toGradeKey: '9th',
        session: '২০২৭',
        promotedIds: ['s4'],
        rolledBackAt: '28/12/2026',
      },
    ];

    const students = [
      { id: 's1', grade: '6th', session: '২০২৬', roll: '01' },
      { id: 's2', grade: '7th', session: '২০২৭', roll: '01' },
      { id: 's3', grade: '8th', session: '২০২৭', roll: '01' },
      { id: 's4', grade: '8th', session: '২০২৬', roll: '01' },
    ];

    const desynced = detectDesyncedPromotionLogs(logs, students);
    expect(desynced).toHaveLength(1);
    expect(desynced[0].logId).toBe('LOG-STUCK-6');
    expect(desynced[0].stuckStudentIds).toEqual(['s1']);
  });
});

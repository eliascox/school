import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const mockGetDocAdmin = vi.fn();
const mockListColAdmin = vi.fn();
const mockIsSaConfigured = vi.fn(() => true);

vi.mock('../src/lib/firebaseServerAdmin', () => ({
  getFirestoreDocumentAdmin: (...args: unknown[]) => mockGetDocAdmin(...args),
  listFirestoreCollectionAdmin: (...args: unknown[]) => mockListColAdmin(...args),
  isServiceAccountConfigured: () => mockIsSaConfigured(),
}));

import {
  computeBestStudentsFromRecords,
  pickPublishedExamForBestStudents,
} from '@/lib/bestStudentsUtils';

describe('bestStudentsUtils & /api/public/school-data bestStudents auto-sync', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsSaConfigured.mockReturnValue(true);
  });

  it('prefers active published exam and never picks unpublished exams', () => {
    expect(
      pickPublishedExamForBestStudents([
        { id: 'ex-1', title: 'Half Yearly 2026', isActive: false, resultPublished: false },
        { id: 'ex-2', title: 'Annual Examination 2026', isActive: true, resultPublished: true },
      ])?.title
    ).toBe('Annual Examination 2026');

    expect(
      pickPublishedExamForBestStudents([
        { id: 'ex-1', title: 'Draft Exam', isActive: true, resultPublished: false },
      ])
    ).toBeNull();
  });

  it('picks real highest-GPA passed student per class (not Roll 01 with fake GPA 5.00)', () => {
    const students = [
      { id: 'st-6-1', name: 'Redeta Anjum Rohe', roll: '01', grade: '6th', section: 'A', session: '2026' },
      { id: 'st-6-2', name: 'Md. Sifat Hasan', roll: '07', grade: '6th', section: 'A', session: '2026' },
      { id: 'st-7-1', name: 'Towfika Najrin Safa', roll: '01', grade: '7th', section: 'A', session: '2026' },
      { id: 'st-7-2', name: 'Tasnim Akter', roll: '03', grade: '7th', section: 'A', session: '2026' },
    ];

    const exams = [
      { id: 'EX-ANN-2026', title: 'Annual Examination 2026', isActive: true, resultPublished: true },
    ];

    const subjects6to8 = [
      { key: 'বাংলা ১ম পত্র', full: 100 },
      { key: 'বাংলা ২য় পত্র', full: 50 },
      { key: 'English 1st Paper', full: 100 },
      { key: 'English 2nd Paper', full: 50 },
      { key: 'গণিত', full: 100, isMath: true },
      { key: 'বিজ্ঞান', full: 100 },
      { key: 'বাংলাদেশ ও বিশ্বপরিচয়', full: 100 },
      { key: 'ইসলাম ধর্ম ও নৈতিক শিক্ষা', full: 100 },
      { key: 'তথ্য ও যোগাযোগ প্রযুক্তি', full: 50, isIct: true },
    ];

    const buildRow = (
      sub: (typeof subjects6to8)[number],
      id: string,
      roll: string,
      name: string,
      pct: number
    ) => {
      const total = Math.round((sub.full * pct) / 100);
      if (sub.isMath) {
        const cq = Math.round((70 * pct) / 100);
        const ca = Math.round((30 * pct) / 100);
        return { id, studentId: id, roll, name, cq, written: cq, ca, total: cq + ca };
      }
      if (sub.isIct) {
        const cq = Math.round((25 * pct) / 100);
        const practical = Math.round((25 * pct) / 100);
        return { id, studentId: id, roll, name, cq, written: cq, practical, total: cq + practical };
      }
      return { id, studentId: id, roll, name, cq: total, written: total, total };
    };

    const markEntries: Record<string, string> = {};
    for (const sub of subjects6to8) {
      // Class 6: Roll 01 gets 55% (GPA 3.00), Roll 07 gets 85% (GPA 5.00)
      markEntries[`sms_marks_Annual Examination 2026_6th_A_সাধারণ_${sub.key}`] = JSON.stringify([
        buildRow(sub, 'st-6-1', '01', 'Redeta Anjum Rohe', 55),
        buildRow(sub, 'st-6-2', '07', 'Md. Sifat Hasan', 85),
      ]);
      // Class 7: Roll 01 gets 25% (Fail), Roll 03 gets 72% (GPA 4.00)
      markEntries[`sms_marks_Annual Examination 2026_7th_A_সাধারণ_${sub.key}`] = JSON.stringify([
        buildRow(sub, 'st-7-1', '01', 'Towfika Najrin Safa', 25),
        buildRow(sub, 'st-7-2', '03', 'Tasnim Akter', 72),
      ]);
    }

    const best = computeBestStudentsFromRecords({
      students,
      exams,
      markEntries,
      perClassLimit: 2,
    });

    // First card for 6th is Md. Sifat Hasan (Roll 07, GPA 5.00), First card for 7th is Tasnim Akter (Roll 03, GPA 4.00)
    expect(best[0]).toMatchObject({
      id: 'st-6-2',
      name: 'Md. Sifat Hasan',
      class: '৬ষ্ঠ শ্রেণি',
      roll: '০৭',
      gpa: 'জিপিএ ৫.০০',
      meritPosition: 1,
    });

    expect(best[1]).toMatchObject({
      id: 'st-7-2',
      name: 'Tasnim Akter',
      class: '৭ম শ্রেণি',
      roll: '০৩',
      gpa: 'জিপিএ ৪.০০',
      meritPosition: 1,
    });

    // Class 6 Roll 01 (passed with 3.00) is #2, while Class 7 Roll 01 (failed with 25) is excluded
    expect(best.some((b) => b.id === 'st-6-1' && b.gpa === 'জিপিএ ৩.০০' && b.meritPosition === 2)).toBe(true);
    expect(best.some((b) => b.id === 'st-7-1')).toBe(false);
  });

  it('returns empty list when no published exam or marks exist instead of inventing GPA 5.00', () => {
    const res = computeBestStudentsFromRecords({
      students: [{ id: 's1', name: 'Roll One', roll: '01', grade: '6th', section: 'A' }],
      exams: [{ id: 'e1', title: 'Annual Examination 2026', resultPublished: false }],
      markEntries: {},
    });
    expect(res).toEqual([]);
  });

  it('GET /api/public/school-data computes real auto-synced bestStudents from published exam marks without PII', async () => {
    const { GET } = await import('../src/app/api/public/[endpoint]/route');
    const ctx = { params: Promise.resolve({ endpoint: 'school-data' }) };

    mockGetDocAdmin.mockImplementation(async (col: string, docId: string) => {
      if (col === 'settings' && docId === 'general') return { schoolName: 'বরইতলী উচ্চ বিদ্যালয়' };
      if (col === 'landing_page' && docId === 'published') return { hero: { title: 'Test' }, achievers: { students: [] } };
      if (col === 'academic_data' && docId === 'exam_setup') {
        return {
          exams: [{ id: 'ex-1', title: 'Annual Examination 2026', isActive: true, resultPublished: true }],
        };
      }
      return null;
    });

    const subjects6: Array<{ key: string; full: number; isMath?: boolean; isIct?: boolean }> = [
      { key: 'বাংলা ১ম পত্র', full: 100 },
      { key: 'বাংলা ২য় পত্র', full: 50 },
      { key: 'English 1st Paper', full: 100 },
      { key: 'English 2nd Paper', full: 50 },
      { key: 'গণিত', full: 100, isMath: true },
      { key: 'বিজ্ঞান', full: 100 },
      { key: 'বাংলাদেশ ও বিশ্বপরিচয়', full: 100 },
      { key: 'ইসলাম ধর্ম ও নৈতিক শিক্ষা', full: 100 },
      { key: 'তথ্য ও যোগাযোগ প্রযুক্তি', full: 50, isIct: true },
    ];

    const makeRow = (sub: (typeof subjects6)[number], id: string, roll: string, name: string, pct: number) => {
      const total = Math.round((sub.full * pct) / 100);
      if (sub.isMath) {
        const cq = Math.round((70 * pct) / 100);
        const ca = Math.round((30 * pct) / 100);
        return { id, studentId: id, roll, name, cq, written: cq, ca, total: cq + ca };
      }
      if (sub.isIct) {
        const cq = Math.round((25 * pct) / 100);
        const practical = Math.round((25 * pct) / 100);
        return { id, studentId: id, roll, name, cq, written: cq, practical, total: cq + practical };
      }
      return { id, studentId: id, roll, name, cq: total, written: total, total };
    };

    mockListColAdmin.mockImplementation(async (col: string) => {
      if (col === 'students') {
        return [
          {
            id: 'st-6-1',
            name: 'রোল এক',
            roll: '01',
            grade: '6th',
            section: 'A',
            mobile: '01700000001',
            fatherNid: '1234567890',
          },
          {
            id: 'st-6-2',
            name: 'সেরা শিক্ষার্থী',
            roll: '05',
            grade: '6th',
            section: 'A',
            mobile: '01700000005',
            fatherNid: '9999999999',
          },
        ];
      }
      if (col === 'exam_marks') {
        return subjects6.map((sub, i) => ({
          id: `m-${i}`,
          storageKey: `sms_marks_Annual Examination 2026_6th_A_সাধারণ_${sub.key}`,
          value: JSON.stringify([
            makeRow(sub, 'st-6-1', '01', 'রোল এক', 52),
            makeRow(sub, 'st-6-2', '05', 'সেরা শিক্ষার্থী', 76),
          ]),
        }));
      }
      return [];
    });

    const res = await GET(new NextRequest('https://baraitalihs.vercel.app/api/public/school-data'), ctx);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(Array.isArray(body.bestStudents)).toBe(true);
    expect(body.bestStudents.length).toBeGreaterThanOrEqual(2);
    expect(body.bestStudents[0].name).toBe('সেরা শিক্ষার্থী');
    expect(body.bestStudents[0].gpa).toBe('জিপিএ ৪.০০');
    expect(body.bestStudents[0].roll).toBe('০৫');
    expect(body.bestStudents[0].mobile).toBeUndefined();
    expect(body.bestStudents[0].fatherNid).toBeUndefined();
  });
});

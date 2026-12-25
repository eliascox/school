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
  sanitizeStudentForPortal,
  validateQrJoinSubmission,
  verifyStudentPortalPasscode,
} from '@/lib/studentPortalUtils';
import {
  computeCombinedMultiExamResults,
  normalizeExamWeights,
} from '@/lib/combinedExamResultUtils';
import {
  resolveExamAttendanceSubjects,
  sortAttendanceRowsByRoll,
} from '@/lib/examAttendanceSheetUtils';
import { saveStoredExamRoutine } from '@/lib/examRoutineUtils';
import type { StudentExamResult } from '@/services/resultService';

describe('Phase 3: /student, /join, Combined Multi-Exam & Exam Attendance Sheets', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('rejects weak default PINs (1234) and verifies guardian mobile last-4 digits or DOB securely', () => {
    const student = {
      id: 'ST-1',
      name: 'রহিম উদ্দিন',
      roll: '01',
      grade: '8th',
      mobile: '01812349876',
      dob: '2012-04-19',
      appPin: '1234', // Weak default PIN must NOT grant access!
    };

    expect(verifyStudentPortalPasscode(student, '1234').verified).toBe(false);
    expect(verifyStudentPortalPasscode(student, '9876').verified).toBe(true);
    expect(verifyStudentPortalPasscode(student, '৯৮৭৬').verified).toBe(true);
    expect(verifyStudentPortalPasscode(student, '2012-04-19').verified).toBe(true);
    expect(verifyStudentPortalPasscode(student, '0000').verified).toBe(false);

    // Record without any mobile/DOB/birthRegNo must reject unverified guesses
    expect(
      verifyStudentPortalPasscode({ id: 'ST-2', name: 'Test', mobile: '01800000000' }, '0000'),
    ).toEqual({ verified: false, reason: 'no_verifier_on_record' });

    const sanitized = sanitizeStudentForPortal(student);
    expect(sanitized.maskedMobile).toBe('018******76');
  });

  it('validates /join QR self-registration and forces status="pending" for admin approval queue', () => {
    const badPhone = validateQrJoinSubmission({
      name: 'সাবরিনা',
      grade: '6th',
      fatherName: 'করিম সাহেব',
      mobile: '12345',
    });
    expect(badPhone.valid).toBe(false);

    const wrongKey = validateQrJoinSubmission(
      {
        name: 'সাবরিনা',
        grade: '6th',
        fatherName: 'করিম সাহেব',
        mobile: '01712345678',
        qrKey: 'WRONG',
      },
      { expectedQrKey: 'BHS2026', joinEnabled: true },
    );
    expect(wrongKey.valid).toBe(false);

    const ok = validateQrJoinSubmission(
      {
        name: 'সাবরিনা আক্তার',
        grade: '9th',
        group: 'বিজ্ঞান',
        fatherName: 'করিম সাহেব',
        mobile: '+8801712-345678',
        qrKey: 'BHS2026',
      },
      { expectedQrKey: 'BHS2026', joinEnabled: true },
    );
    expect(ok.valid).toBe(true);
    expect(ok.record?.status).toBe('pending');
    expect(ok.record?.source).toBe('qr_join');
    expect(ok.record?.mobile).toBe('01712345678');
  });

  it('computes weighted 40% + 60% Combined Multi-Exam GPA and unified merit positions without mutating single exams', () => {
    const norm = normalizeExamWeights([
      { examTitle: 'Half-Yearly', weightPct: 40 },
      { examTitle: 'Annual', weightPct: 60 },
    ]);
    expect(norm.map((n) => n.factor)).toEqual([0.4, 0.6]);

    const makeMockResult = (examId: string, studentId: string, math: number, eng: number): StudentExamResult => ({
      examId,
      studentId,
      studentRoll: studentId === 'S1' ? '02' : '01',
      studentName: studentId,
      grade: '8th',
      branch: 'A',
      group: 'সাধারণ',
      totalObtainedMarks: math + eng,
      totalFullMarks: 200,
      gpaWithout4th: 4.5,
      bonusGP: 0,
      gpa: 4.5,
      letterGrade: 'A',
      isPassed: math >= 33 && eng >= 33,
      failedCount: (math < 33 ? 1 : 0) + (eng < 33 ? 1 : 0),
      failedSubjects: [],
      subjectMarks: {
        math: {
          subjectCode: '109',
          subjectName: 'গণিত',
          fullMarks: 100,
          totalMarks: math,
          letterGrade: math >= 80 ? 'A+' : 'A',
          gradePoint: math >= 80 ? 5 : 4,
        },
        eng: {
          subjectCode: '107',
          subjectName: 'ইংরেজি',
          fullMarks: 100,
          totalMarks: eng,
          letterGrade: eng >= 80 ? 'A+' : 'A',
          gradePoint: eng >= 80 ? 5 : 4,
        },
      },
    });

    const out = computeCombinedMultiExamResults({
      students: [
        { id: 'S1', roll: '02', name: 'Topper', grade: '8th', section: 'A', group: 'সাধারণ' },
        { id: 'S2', roll: '01', name: 'Second', grade: '8th', section: 'A', group: 'সাধারণ' },
      ],
      terms: [
        { examTitle: 'Half-Yearly', weightPct: 40 },
        { examTitle: 'Annual', weightPct: 60 },
      ],
      evaluateExam: (examTitle, st) => {
        if (st.id === 'S1') {
          return examTitle === 'Half-Yearly'
            ? makeMockResult(examTitle, 'S1', 80, 80)
            : makeMockResult(examTitle, 'S1', 90, 90);
        }
        return examTitle === 'Half-Yearly'
          ? makeMockResult(examTitle, 'S2', 70, 70)
          : makeMockResult(examTitle, 'S2', 75, 75);
      },
    });

    expect(out.passedCount).toBe(2);
    expect(out.rows[0].id).toBe('S1');
    expect(out.rows[0].meritPosition).toBe(1);
    expect(out.rows[0].weightedObtained).toBe(172); // 160*0.4 + 180*0.6 = 64 + 108 = 172
    expect(out.rows[0].finalGPA).toBe(5);
    expect(out.rows[0].letterGrade).toBe('A+');
    expect(out.rows[1].id).toBe('S2');
    expect(out.rows[1].meritPosition).toBe(2);
  });

  it('resolves exam attendance signature columns from stored exam routine and sorts examinees by roll', () => {
    saveStoredExamRoutine('বার্ষিক পরীক্ষা ২০২৬', '8th', [
      {
        id: '1',
        subjectName: 'বাংলা ১ম পত্র',
        subjectCode: '101',
        examDate: '2026-12-01',
        dayLabelBn: 'মঙ্গলবার',
        startTime: '10:00',
        endTime: '13:00',
      },
    ]);

    const cols = resolveExamAttendanceSubjects({
      examTitle: 'বার্ষিক পরীক্ষা ২০২৬',
      grade: '8th',
    });
    expect(cols).toHaveLength(1);
    expect(cols[0].examDate).toBe('2026-12-01');

    const sorted = sortAttendanceRowsByRoll([
      { id: '2', roll: '10', name: 'B', section: 'A', group: 'সাধারণ' },
      { id: '1', roll: '02', name: 'A', section: 'A', group: 'সাধারণ' },
    ]);
    expect(sorted.map((s) => s.roll)).toEqual(['02', '10']);
  });
});

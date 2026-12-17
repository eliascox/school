import { describe, it, expect, beforeEach } from 'vitest';

// Polyfill browser localStorage/window for Node Vitest environment
const memStore: Record<string, string> = {};
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => (k in memStore ? memStore[k] : null),
  setItem: (k: string, v: string) => {
    memStore[k] = String(v);
  },
  removeItem: (k: string) => {
    delete memStore[k];
  },
  clear: () => {
    for (const k of Object.keys(memStore)) delete memStore[k];
  },
  get length() {
    return Object.keys(memStore).length;
  },
  key: (i: number) => Object.keys(memStore)[i] ?? null,
};
(globalThis as unknown as { window: unknown }).window = globalThis;

import {
  buildMarksheetEvaluationMeta,
  buildMarksheetQrPayload,
  evaluateClassMarksheetsWithMerit,
  filterMarksheetBatchStudents,
  filterMarksheetDirectory,
  formatMeritPositionBn,
  formatMeritPositionEn,
  generateQrSvgPath,
  normalizeMarksheetRollNumber,
  resolveBranchForGradeAndGroup,
  resolveMarksheetHeaderIdentity,
  resolveStudentAttendanceSummary,
} from '@/lib/marksheetStudioUtils';
import {
  StudentProfile,
  getStudentsForClassSectionGroup,
} from '@/components/OfficialMarksheetSheet';

function makeProfile(overrides: Partial<StudentProfile>): StudentProfile {
  return {
    id: overrides.id || 'st-1',
    roll: overrides.roll || '01',
    name: overrides.name || 'Student',
    grade: overrides.grade || '9th',
    gradeBn: overrides.gradeBn || '৯ম শ্রেণি',
    section: overrides.section || 'Science',
    group: overrides.group || 'বিজ্ঞান',
    fatherName: overrides.fatherName || 'Father',
    motherName: overrides.motherName || 'Mother',
    session: overrides.session || '2026',
    optionalSubject: overrides.optionalSubject || 'উচ্চতর গণিত',
  };
}

describe('marksheetStudioUtils — Auto-Sync Group/Branch, Merit Position, Selective Batch & QR', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('auto-syncs Class 9–10 groups with canonical branches and loads students without section mismatch', () => {
    expect(resolveBranchForGradeAndGroup('9th', 'A', 'বিজ্ঞান')).toEqual({
      normalizedBranch: 'Science',
      normalizedGroupBn: 'বিজ্ঞান',
    });
    expect(resolveBranchForGradeAndGroup('10th', 'A', 'মানবিক')).toEqual({
      normalizedBranch: 'Humanities',
      normalizedGroupBn: 'মানবিক',
    });
    expect(resolveBranchForGradeAndGroup('9th', 'A', 'ব্যবসায় শিক্ষা')).toEqual({
      normalizedBranch: 'Commerce',
      normalizedGroupBn: 'ব্যবসায় শিক্ষা',
    });
    expect(resolveBranchForGradeAndGroup('8th', 'B', 'বিজ্ঞান')).toEqual({
      normalizedBranch: 'B',
      normalizedGroupBn: 'সাধারণ',
    });

    // Store Class 9 students with mixed section/branch formats and Bengali rolls
    localStorage.setItem(
      'sms_students',
      JSON.stringify([
        { id: 's-10', roll: '১০', name: 'সাকিব', grade: '9th', section: 'Science', group: 'বিজ্ঞান' },
        { id: 's-02', roll: '০২', name: 'আরিফ', grade: '9th', section: 'A', group: 'বিজ্ঞান' },
        { id: 'h-01', roll: '০১', name: 'মাহি', grade: '9th', section: 'Humanities', group: 'মানবিক' },
      ]),
    );

    const sciStudents = getStudentsForClassSectionGroup('9th', 'Science', 'বিজ্ঞান');
    // Both 'Science' and legacy 'A' Science students are found and sorted numerically (2 before 10)!
    expect(sciStudents.map((s) => s.id)).toEqual(['s-02', 's-10']);
    expect(sciStudents.every((s) => s.section === 'Science' && s.group === 'বিজ্ঞান')).toBe(true);

    const humStudents = getStudentsForClassSectionGroup('9th', 'Humanities', 'মানবিক');
    expect(humStudents.map((s) => s.id)).toEqual(['h-01']);
  });

  it('computes TRUE Merit Position among passed students and supports all 4 selective batch print modes', () => {
    expect(normalizeMarksheetRollNumber('১৫')).toBe(15);
    expect(formatMeritPositionEn(1)).toBe('1st');
    expect(formatMeritPositionEn(2)).toBe('2nd');
    expect(formatMeritPositionEn(3)).toBe('3rd');
    expect(formatMeritPositionEn(11)).toBe('11th');
    expect(formatMeritPositionEn(21)).toBe('21st');
    expect(formatMeritPositionBn(1)).toBe('১ম');
    expect(formatMeritPositionBn(4)).toBe('৪র্থ');

    const profiles = [
      makeProfile({ id: 'st-01', roll: '০১', name: 'নাফিস' }),
      makeProfile({ id: 'st-05', roll: '০৫', name: 'তাসনিম' }),
      makeProfile({ id: 'st-12', roll: '১২', name: 'রাফি' }),
      makeProfile({ id: 'st-25', roll: '২৫', name: 'মাহিন' }),
    ];

    const fakeMarksById: Record<
      string,
      { totalObtained: number; totalFull: number; gpaWithout4th: number; finalGPA: number; overallGrade: string; hasFailed: boolean }
    > = {
      'st-01': { totalObtained: 620, totalFull: 1200, gpaWithout4th: 0, finalGPA: 0, overallGrade: 'F', hasFailed: true },
      'st-05': { totalObtained: 1040, totalFull: 1200, gpaWithout4th: 4.9, finalGPA: 5.0, overallGrade: 'A+', hasFailed: false },
      'st-12': { totalObtained: 1080, totalFull: 1200, gpaWithout4th: 5.0, finalGPA: 5.0, overallGrade: 'A+', hasFailed: false },
      'st-25': { totalObtained: 880, totalFull: 1200, gpaWithout4th: 4.2, finalGPA: 4.5, overallGrade: 'A', hasFailed: false },
    };

    const evaluated = evaluateClassMarksheetsWithMerit(
      profiles,
      (st) => fakeMarksById[st.id],
      {
        selectedExam: 'অর্ধ-বার্ষিক পরীক্ষা ২০২৬',
        selectedGrade: '9th',
        selectedBranch: 'Science',
        publishMaxFailCount: 0,
      },
    );

    // Verify TRUE Merit Positions computed strictly among 100% passed students when limit = 0!
    const byId = new Map(evaluated.map((it) => [it.student.id, it]));
    expect(byId.get('st-12')?.meritPosition).toBe(1); // GPA 5.00, w/o 4th 5.00, 1080
    expect(byId.get('st-05')?.meritPosition).toBe(2); // GPA 5.00, w/o 4th 4.90, 1040
    expect(byId.get('st-25')?.meritPosition).toBe(3); // GPA 4.50
    expect(byId.get('st-01')?.meritPosition).toBeNull(); // Beyond publishMaxFailCount = 0 -> null

    // When failed tiers (up to 1 fail) are also published, st-01 continues sequentially as 4th merit
    const evaluatedWith1Fail = evaluateClassMarksheetsWithMerit(
      profiles,
      (st) => fakeMarksById[st.id],
      {
        selectedExam: 'অর্ধ-বার্ষিক পরীক্ষা ২০২৬',
        selectedGrade: '9th',
        selectedBranch: 'Science',
        publishMaxFailCount: 1,
      },
    );
    const byIdWithFail = new Map(evaluatedWith1Fail.map((it) => [it.student.id, it]));
    expect(byIdWithFail.get('st-01')?.meritPosition).toBe(4);

    // Directory search by ASCII roll "12" finds Bengali roll "১২" and preserves meritPosition = 1
    const dirSearch = filterMarksheetDirectory(evaluated, { searchQuery: '12', statusFilter: 'all' });
    expect(dirSearch).toHaveLength(1);
    expect(dirSearch[0].student.id).toBe('st-12');
    expect(dirSearch[0].meritPosition).toBe(1);

    // Batch Mode 1: Selected only
    expect(
      filterMarksheetBatchStudents(evaluated, { mode: 'selected', selectedIds: ['st-05', 'st-25'] }).map(
        (i) => i.student.id,
      ),
    ).toEqual(['st-05', 'st-25']);

    // Batch Mode 2: Passed only
    expect(
      filterMarksheetBatchStudents(evaluated, { mode: 'passed_only', selectedIds: [] }).map(
        (i) => i.student.id,
      ),
    ).toEqual(['st-05', 'st-12', 'st-25']);

    // Batch Mode 3: Roll Range (Bangla numerals ১ to ১৫ -> rolls 1, 5, 12)
    expect(
      filterMarksheetBatchStudents(evaluated, {
        mode: 'roll_range',
        selectedIds: [],
        rollFrom: '১',
        rollTo: '১৫',
      }).map((i) => i.student.id),
    ).toEqual(['st-01', 'st-05', 'st-12']);

    // Batch Mode 4: Full class
    expect(
      filterMarksheetBatchStudents(evaluated, { mode: 'all', selectedIds: [] }),
    ).toHaveLength(4);
  });

  it('generates synchronous vector QR code SVG paths for immediate print', () => {
    const payload = buildMarksheetQrPayload({
      eiin: '106285',
      examName: 'Annual Examination 2026',
      grade: '9th',
      roll: '০৫',
      studentName: 'Tasnim Akter',
      gpa: '5.00',
      gradeLetter: 'A+',
      meritPosition: 1,
    });
    expect(payload).toContain('EIIN:106285');
    expect(payload).toContain('ROLL:05');
    expect(payload).toContain('MERIT:1st');

    const qrSvg = generateQrSvgPath(payload);
    expect(qrSvg).not.toBeNull();
    expect(qrSvg!.size).toBeGreaterThanOrEqual(21);
    expect(qrSvg!.path.length).toBeGreaterThan(100);
  });

  it('resolves 4-line server-synced marksheet header in Bangla and English without fake Bangladesh/1969/EIIN--- defaults', () => {
    const emptyBn = resolveMarksheetHeaderIdentity({}, 'bn');
    expect(emptyBn.hasServerData).toBe(false);
    expect(emptyBn.schoolName).toBe('');
    expect(emptyBn.address).toBe('');
    expect(emptyBn.metaLine).toBe('');
    expect(emptyBn.phoneDisplay).toBe('');

    const emptyEn = resolveMarksheetHeaderIdentity({}, 'en');
    expect(emptyEn.address).toBe('');
    expect(emptyEn.metaLine).toBe('');

    const liveSettings = {
      schoolName: 'বরইতলী উচ্চ বিদ্যালয়',
      schoolNameEn: 'Baraitali High School',
      address: 'বরইতলী, চকরিয়া, কক্সবাজার।',
      addressEn: "Baraitoli, Chakaria, Cox's Bazar",
      estdYear: '1996',
      eiin: '106184',
      phone: '01812-345678',
    };

    const bnHeader = resolveMarksheetHeaderIdentity(liveSettings, 'bn');
    expect(bnHeader.hasServerData).toBe(true);
    expect(bnHeader.schoolName).toBe('বরইতলী উচ্চ বিদ্যালয়');
    expect(bnHeader.address).toBe('বরইতলী, চকরিয়া, কক্সবাজার।');
    expect(bnHeader.metaLine).toBe('স্থাপিত: ১৯৯৬, EIIN: 106184');
    expect(bnHeader.mobileLabel).toBe('মোবাইল নম্বর:');
    expect(bnHeader.phoneDisplay).toBe('01812-345678');

    const enHeader = resolveMarksheetHeaderIdentity(liveSettings, 'en');
    expect(enHeader.schoolName).toBe('BARAITALI HIGH SCHOOL');
    expect(enHeader.address).toBe("Baraitoli, Chakaria, Cox's Bazar");
    expect(enHeader.metaLine).toBe('Estd: 1996  |  EIIN: 106184');
    expect(enHeader.mobileLabel).toBe('Mobile:');
    expect(enHeader.phoneDisplay).toBe('01812-345678');
  });

  it('builds authentic evaluation meta (passed, failed, pending) and reads real attendance without inventing fake days', () => {
    const pending = buildMarksheetEvaluationMeta({
      grade: '9th',
      hasFailed: true,
      finalGPA: 0,
      overallGrade: 'F',
      totalObtained: 0,
      hasEnteredAnyMarks: false,
    });
    expect(pending.statusCode).toBe('pending');
    expect(pending.isBlankRemarkLines).toBe(true);

    const passedAPlus = buildMarksheetEvaluationMeta({
      grade: '9th',
      hasFailed: false,
      finalGPA: 5.0,
      overallGrade: 'A+',
      totalObtained: 1060,
      hasEnteredAnyMarks: true,
    });
    expect(passedAPlus.statusCode).toBe('passed');
    expect(passedAPlus.promotionLabelEn).toBe('Promoted to Class Ten (10th)');
    expect(passedAPlus.teacherRemarkEn).toContain('Outstanding');

    const failed = buildMarksheetEvaluationMeta({
      grade: '8th',
      hasFailed: true,
      finalGPA: 0,
      overallGrade: 'F',
      totalObtained: 420,
      hasEnteredAnyMarks: true,
      failedCount: 2,
    });
    expect(failed.statusCode).toBe('failed');
    expect(failed.statusLabelEn).toContain('2 Subjects');

    const noAtt = resolveStudentAttendanceSummary({ studentId: 'st-999', roll: '99', grade: '9th' });
    expect(noAtt.hasRecordedData).toBe(false);
    expect(noAtt.totalWorkingDays).toBeNull();

    localStorage.setItem(
      'sms_attendance_2026-11-01_9th-Science',
      JSON.stringify([{ id: 'st-01', roll: '01', status: 'Present' }]),
    );
    localStorage.setItem(
      'sms_attendance_2026-11-02_9th-Science',
      JSON.stringify([{ id: 'st-01', roll: '01', status: 'Absent' }]),
    );
    const liveAtt = resolveStudentAttendanceSummary({ studentId: 'st-01', roll: '01', grade: '9th' });
    expect(liveAtt.hasRecordedData).toBe(true);
    expect(liveAtt.totalWorkingDays).toBe(2);
    expect(liveAtt.presentDays).toBe(1);
    expect(liveAtt.absentDays).toBe(1);
    expect(liveAtt.attendancePercent).toBe(50);
  });
});

import { beforeEach, describe, expect, it } from 'vitest';

const store: Record<string, string> = {};

(globalThis as any).localStorage = {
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

(globalThis as any).window = {
  ...globalThis,
  localStorage: (globalThis as any).localStorage,
  dispatchEvent: () => true,
  addEventListener: () => {},
  removeEventListener: () => {},
};

import {
  generateStudentMarksheetData,
  getStudentsForClassSectionGroup,
} from '@/components/OfficialMarksheetSheet';
import { invalidateMarkStorageCache } from '@/lib/markStorageUtils';
import {
  candidateMarkKeys,
  canonicalMarkKeysForSubject,
  writeCanonicalSubjectMarksToStorage,
} from '@/lib/markSyncUtils';
import {
  HINDU_RELIGION_SUBJECT_NAME,
  MUSLIM_RELIGION_SUBJECT_NAME,
  getReligionSubjectKeys,
} from '@/lib/religionUtils';
import { resultService } from '@/services/resultService';
import {
  DEFAULT_TABULATION_COLUMNS,
  buildTabulationExcelRows,
  buildTabulationRow,
  type TabulationSubjectSpec,
} from '@/lib/tabulationStudioUtils';
import { getActiveCurriculumSubjects } from '@/lib/curriculumUtils';

describe('Religion Marks Isolation, Exact Naming, and Marksheet Sync (Muslim & Hindu)', () => {
  beforeEach(() => {
    localStorage.clear();
    invalidateMarkStorageCache();
  });

  it('strictly isolates Muslim (111) and Hindu (112) keys during bulk save so saving Hindu never wipes Muslim marks and both add into Marksheet totals', () => {
    const exam = 'অর্ধ-বার্ষিক পরীক্ষা ২০২৬';

    // Seed both a Muslim student and a Hindu student (with a non-surname name so religion MUST come from student.religion!)
    localStorage.setItem(
      'sms_students',
      JSON.stringify([
        {
          id: 'STD-6-M1',
          roll: '01',
          name: 'রাফিউল ইসলাম',
          grade: '6th',
          gradeBn: '৬ষ্ঠ শ্রেণি',
          section: 'A',
          branch: 'A',
          group: 'সাধারণ',
          religion: 'ইসলাম',
          fatherName: 'শফিকুল ইসলাম',
          motherName: 'সালমা আক্তার',
          session: '২০২৬',
          optionalSubject: 'কৃষি শিক্ষা',
        },
        {
          id: 'STD-6-H1',
          roll: '02',
          name: 'অনিমেষ আলো',
          grade: '6th',
          gradeBn: '৬ষ্ঠ শ্রেণি',
          section: 'A',
          branch: 'A',
          group: 'সাধারণ',
          religion: 'হিন্দু',
          fatherName: 'সুমিত কুমার',
          motherName: 'সীমা দেবী',
          session: '২০২৬',
          optionalSubject: 'কৃষি শিক্ষা',
        },
      ]),
    );

    // Verify getStudentsForClassSectionGroup preserves `religion`!
    const cohort = getStudentsForClassSectionGroup('6th', 'A', 'সাধারণ');
    expect(cohort.length).toBe(2);
    const muslimProfile = cohort.find((s) => s.id === 'STD-6-M1')!;
    const hinduProfile = cohort.find((s) => s.id === 'STD-6-H1')!;
    expect(muslimProfile.religion).toBe('ইসলাম');
    expect(hinduProfile.religion).toBe('হিন্দু');

    // Simulate Bulk Entry saving Muslim bucket (111) FIRST, then Hindu bucket (112) SECOND
    const muslimAliases = getReligionSubjectKeys('Muslim');
    writeCanonicalSubjectMarksToStorage({
      canonicalKeys: canonicalMarkKeysForSubject({
        exam,
        grade: '6th',
        branch: 'A',
        selectedGroup: 'সাধারণ',
        subjectCode: '111',
        subjectName: MUSLIM_RELIGION_SUBJECT_NAME,
      }),
      allCandidateKeysForSubject: candidateMarkKeys(exam, '6th', 'A', 'সাধারণ', [
        '111',
        MUSLIM_RELIGION_SUBJECT_NAME,
        ...muslimAliases.names,
        ...muslimAliases.codes,
      ]),
      jsonValue: JSON.stringify([
        { id: 'STD-6-M1', roll: '01', name: 'রাফিউল ইসলাম', religion: 'Muslim', written: 84, mcq: 0, practical: 0, total: 84 },
      ]),
    });

    const hinduAliases = getReligionSubjectKeys('Hindu');
    writeCanonicalSubjectMarksToStorage({
      canonicalKeys: canonicalMarkKeysForSubject({
        exam,
        grade: '6th',
        branch: 'A',
        selectedGroup: 'সাধারণ',
        subjectCode: '112',
        subjectName: HINDU_RELIGION_SUBJECT_NAME,
      }),
      allCandidateKeysForSubject: candidateMarkKeys(exam, '6th', 'A', 'সাধারণ', [
        '112',
        HINDU_RELIGION_SUBJECT_NAME,
        ...hinduAliases.names,
        ...hinduAliases.codes,
      ]),
      jsonValue: JSON.stringify([
        { id: 'STD-6-H1', roll: '02', name: 'অনিমেষ আলো', religion: 'Hindu', written: 91, mcq: 0, practical: 0, total: 91 },
      ]),
    });

    invalidateMarkStorageCache();

    // 1. Muslim Marksheet: shows "ইসলাম ধর্ম ও নৈতিক শিক্ষা" (111) with 84 marks added to totalObtained
    const muslimSheet = generateStudentMarksheetData(muslimProfile, {
      selectedExam: exam,
      selectedGrade: '6th',
      selectedBranch: 'A',
    });
    const muslimRelRow = muslimSheet.subjects.find((s) => s.code === '111');
    expect(muslimRelRow).toBeDefined();
    expect(muslimRelRow?.name).toBe('ইসলাম ধর্ম ও নৈতিক শিক্ষা');
    expect(muslimRelRow?.totalMarks).toBe(84);
    expect(muslimRelRow?.letterGrade).toBe('A+');
    expect(muslimSheet.totalObtained).toBe(84);
    expect(muslimSheet.subjects.some((s) => s.code === '112')).toBe(false);

    // 2. Hindu Marksheet: shows "হিন্দু ধর্ম ও নৈতিক শিক্ষা" (112) with 91 marks added to totalObtained
    const hinduSheet = generateStudentMarksheetData(hinduProfile, {
      selectedExam: exam,
      selectedGrade: '6th',
      selectedBranch: 'A',
    });
    const hinduRelRow = hinduSheet.subjects.find((s) => s.code === '112');
    expect(hinduRelRow).toBeDefined();
    expect(hinduRelRow?.name).toBe('হিন্দু ধর্ম ও নৈতিক শিক্ষা');
    expect(hinduRelRow?.totalMarks).toBe(91);
    expect(hinduRelRow?.letterGrade).toBe('A+');
    expect(hinduSheet.totalObtained).toBe(91);
    expect(hinduSheet.subjects.some((s) => s.code === '111')).toBe(false);

    // 3. resultService matches identically for Tabulation / Rank Result / Analytics
    const muslimRes = resultService.calculateStudentResult({
      examId: exam,
      student: muslimProfile,
      grade: '6th',
      branch: 'A',
    });
    expect(muslimRes?.subjectMarks['111']?.subjectName).toBe('ইসলাম ধর্ম ও নৈতিক শিক্ষা');
    expect(muslimRes?.subjectMarks['111']?.totalMarks).toBe(84);

    const hinduRes = resultService.calculateStudentResult({
      examId: exam,
      student: hinduProfile,
      grade: '6th',
      branch: 'A',
    });
    expect(hinduRes?.subjectMarks['112']?.subjectName).toBe('হিন্দু ধর্ম ও নৈতিক শিক্ষা');
    expect(hinduRes?.subjectMarks['112']?.totalMarks).toBe(91);

    // 4. Tabulation Sheet maps Hindu (112) & Muslim (111) onto the unified Religion column (111) cleanly!
    const classSubjects: TabulationSubjectSpec[] = getActiveCurriculumSubjects('6th', 'সাধারণ').map(
      (s) => ({
        code: s.code,
        name: s.name,
        fullMarks: s.fullMarks || 100,
        cqFull: s.cq ?? 0,
        mcqFull: s.mcq ?? 0,
        practicalFull: s.practical ?? 0,
        caFull: s.ca ?? 0,
        isJointPass: Boolean(s.isJointPass),
        jointPairCode: s.jointPairCode,
        category: s.category,
      }),
    );
    const relCol = classSubjects.find((s) => s.code === '111')!;
    expect(relCol).toBeDefined();

    const hinduTabRow = buildTabulationRow(
      {
        id: hinduProfile.id,
        roll: hinduProfile.roll,
        name: hinduProfile.name,
        gradeKey: '6th',
        sectionNorm: 'A',
        groupBn: 'সাধারণ',
        optionalSubject: hinduProfile.optionalSubject,
        religion: 'Hindu',
      },
      hinduRes,
      classSubjects,
    );
    expect(hinduTabRow.subjectMarksMap[relCol.code]?.total).toBe(91);
    expect(hinduTabRow.subjectMarksMap[relCol.code]?.grade).toBe('A+');
    expect(hinduTabRow.totalObtained).toBe(91);

    const excelRows = buildTabulationExcelRows({
      rows: [hinduTabRow],
      subjects: classSubjects,
      lang: 'bn',
      columns: DEFAULT_TABULATION_COLUMNS,
    });
    expect(excelRows.length).toBe(1);
    expect(Object.values(excelRows[0]).some((v) => String(v).includes('৯১') || v === 91)).toBe(true);
  });

  it('does not allow a stale zero-mark sheet to shadow real non-zero religion marks saved under legacy aliases', () => {
    const exam = 'অর্ধ-বার্ষিক পরীক্ষা ২০২৬';

    // Stale 0-mark sheet under canonical key + real 78 mark under legacy alias key
    localStorage.setItem(
      `sms_marks_${exam}_8th_A_সাধারণ_ধর্ম ও নৈতিক শিক্ষা`,
      JSON.stringify([{ id: 'STD-8-M1', roll: '03', written: 0, total: 0 }]),
    );
    localStorage.setItem(
      `sms_marks_${exam}_8th_A_সাধারণ_ইসলাম ও নৈতিক শিক্ষা`,
      JSON.stringify([{ id: 'STD-8-M1', roll: '03', written: 78, total: 78 }]),
    );

    const sheet = generateStudentMarksheetData(
      {
        id: 'STD-8-M1',
        roll: '03',
        name: 'সাব্বির হোসেন',
        grade: '8th',
        gradeBn: '৮ম শ্রেণি',
        section: 'A',
        group: 'সাধারণ',
        religion: 'ইসলাম',
        fatherName: 'আবুল হোসেন',
        motherName: 'রাহেলা বেগম',
        session: '২০২৬',
        optionalSubject: 'কৃষি শিক্ষা',
      },
      { selectedExam: exam, selectedGrade: '8th', selectedBranch: 'A' },
    );

    const relRow = sheet.subjects.find((s) => s.code === '111');
    expect(relRow?.name).toBe('ইসলাম ধর্ম ও নৈতিক শিক্ষা');
    expect(relRow?.totalMarks).toBe(78);
    expect(sheet.totalObtained).toBe(78);
  });
});

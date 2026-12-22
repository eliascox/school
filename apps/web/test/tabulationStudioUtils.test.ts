import React from 'react';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { TabulationSheetView } from '../src/components/exam/TabulationSheetView';
import {
  DEFAULT_TABULATION_COLUMNS,
  TABULATION_PAPER_SPECS,
  assignTabulationMeritPositions,
  buildSampleTabulationRows,
  buildTabulationExcelRows,
  buildTabulationWordHtml,
  computeComponentFailFlags,
  computeTabulationSummary,
  filterTabulationStudents,
  filterVisibleTabulationSubjects,
  formatTabulationResultCell,
  formatTabulationSubjectName,
  getSubjectHeaderTone,
  getTabulationDocLabels,
  hasEnteredTabulationMark,
  resolveSubjectSubColumns,
  type TabulationRow,
} from '../src/lib/tabulationStudioUtils';
import type { Student } from '../src/services/studentService';

describe('tabulationStudioUtils — Phase 3 Master Tabulation Sheet Studio', () => {
  it('REGRESSION: includes Class 9-10 students regardless of whether raw section is "A" or "Science"', () => {
    const mockStudents = [
      { id: 'c9-1', roll: '12', name: 'রাফি', grade: '9th', section: 'A', group: 'বিজ্ঞান', religion: 'ইসলাম' },
      { id: 'c9-2', roll: '2', name: 'সাদিয়া', grade: '৯ম শ্রেণি', section: 'Science', group: 'Science', religion: 'ইসলাম' },
      { id: 'c9-3', roll: '1', name: 'করিম', grade: '9th', section: 'A', group: 'মানবিক', religion: 'ইসলাম' },
      { id: 'c8-1', roll: '5', name: 'মীম', grade: '8th', section: 'A', group: 'সাধারণ', religion: 'হিন্দু' },
      { id: 'c8-2', roll: '6', name: 'সাকিব', grade: '8th', section: 'B', group: 'সাধারণ', religion: 'ইসলাম' },
    ] as unknown as Student[];

    // Previously the legacy filter rejected c9-1 because section='A' !== selectedBranch='Science'
    const sci9 = filterTabulationStudents({
      allStudents: mockStudents,
      grade: '9th',
      section: 'Science',
      groupBn: 'বিজ্ঞান',
    });
    expect(sci9.map((s) => s.id)).toEqual(['c9-2', 'c9-1']); // roll 2 then roll 12

    const hum9 = filterTabulationStudents({
      allStudents: mockStudents,
      grade: '9th',
      section: 'Humanities',
      groupBn: 'মানবিক',
    });
    expect(hum9.map((s) => s.id)).toEqual(['c9-3']);

    // Class 8 still separates Section A vs B cleanly
    const sec8A = filterTabulationStudents({
      allStudents: mockStudents,
      grade: '8th',
      section: 'A',
      groupBn: 'সাধারণ',
    });
    expect(sec8A.map((s) => s.id)).toEqual(['c8-1']);
  });

  it('assigns merit ranks strictly to passed students while keeping roll order in the tabulation sheet', () => {
    const subjects = [
      { code: '101', name: 'বাংলা ১ম পত্র', fullMarks: 100 },
      { code: '107', name: 'ইংরেজি ১ম পত্র', fullMarks: 100 },
    ];
    const rows = buildSampleTabulationRows('9th', 'Science', 'বিজ্ঞান', subjects);
    const ranked = assignTabulationMeritPositions(rows);

    expect(ranked.map((r) => r.roll)).toEqual(['01', '02', '03', '04']);
    expect(ranked[0].meritPosition).toBe(1);
    expect(ranked[1].meritPosition).toBe(2);
    expect(ranked[2].meritPosition).toBe(3);
    expect(ranked[3].meritPosition).toBeNull(); // Failed student has no merit rank

    const stats = computeTabulationSummary(ranked);
    expect(stats.total).toBe(4);
    expect(stats.passed).toBe(3);
    expect(stats.failed).toBe(1);
    expect(stats.aPlus).toBe(1);
    expect(stats.passRate).toBeCloseTo(75, 1);
  });

  it('enforces strict single-language subject names & labels (zero cross-language mixing)', () => {
    expect(formatTabulationSubjectName('বাংলা ১ম পত্র (Bangla 1st)', 'bn')).toBe('বাংলা ১');
    expect(formatTabulationSubjectName('English 1st Paper', 'bn', '107')).toBe('ইং ১ম');
    expect(formatTabulationSubjectName('English 2nd Paper', 'bn', '108')).toBe('ইং ২য়');
    expect(formatTabulationSubjectName('English 1st Paper', 'bn')).toBe('ইং ১ম');
    expect(formatTabulationSubjectName('English 2nd Paper', 'bn')).toBe('ইং ২য়');
    expect(formatTabulationSubjectName('ইংরেজি ১ম পত্র', 'bn')).toBe('ইং ১ম');
    expect(formatTabulationSubjectName('ইংরেজি ২য় পত্র', 'bn')).toBe('ইং ২য়');
    expect(formatTabulationSubjectName('English 1st Paper', 'en', '107')).toBe('Eng 1st');
    expect(formatTabulationSubjectName('English 2nd Paper', 'en', '108')).toBe('Eng 2nd');
    expect(formatTabulationSubjectName('তথ্য ও যোগাযোগ প্রযুক্তি (ICT)', 'bn')).toBe('তথ্যপ্রযুক্তি');
    expect(formatTabulationSubjectName('বাংলা ১ম পত্র', 'en')).toBe('Ban 1st');
    expect(formatTabulationSubjectName('পদার্থবিজ্ঞান', 'en')).toBe('Physics');

    const bnLabels = getTabulationDocLabels('bn');
    const enLabels = getTabulationDocLabels('en');
    expect(Object.values(bnLabels).join(' ')).not.toMatch(/[A-Za-z]/);
    expect(Object.values(enLabels).join(' ')).not.toMatch(/[\u0980-\u09FF]/);
  });

  it('supports A4, Legal, and A3 Landscape paper specs and builds clean Excel rows', () => {
    expect(TABULATION_PAPER_SPECS.a4.cssPageSize).toBe('A4 landscape');
    expect(TABULATION_PAPER_SPECS.legal.cssPageSize).toBe('legal landscape');
    expect(TABULATION_PAPER_SPECS.a3.cssPageSize).toBe('A3 landscape');

    const subjects = [
      { code: '101', name: 'বাংলা ১ম পত্র', fullMarks: 100 },
      { code: '109', name: 'সাধারণ গণিত', fullMarks: 100 },
    ];
    const rows = buildSampleTabulationRows('8th', 'A', 'সাধারণ', subjects);
    const excelEn = buildTabulationExcelRows({
      rows,
      subjects,
      lang: 'en',
      columns: { ...DEFAULT_TABULATION_COLUMNS, showBreakdown: true },
    });

    expect(excelEn).toHaveLength(4);
    expect(excelEn[0]['Roll']).toBe('01');
    expect(excelEn[0]['Merit']).toBe('1st');
    expect(excelEn[0]['Result']).toBe('PASS');
    expect(String(excelEn[0]['Ban 1st (100)'])).toContain('CQ:');
  });

  it('pinpoints exact CQ, MCQ, Practical, and Total fail flags while honoring NCTB joint-pass rules', () => {
    const mathSpec = { code: '109', name: 'সাধারণ গণিত', fullMarks: 100, cqFull: 70, mcqFull: 30, practicalFull: 0 };
    const phySpec = { code: '136', name: 'পদার্থবিজ্ঞান', fullMarks: 100, cqFull: 50, mcqFull: 25, practicalFull: 25 };
    const ban1Spec = { code: '101', name: 'বাংলা ১ম পত্র', fullMarks: 100, cqFull: 70, mcqFull: 30, isJointPass: true, jointPairCode: '102' };

    // 1. MCQ fail even with passing total (45 + 7 = 52)
    const mcqFail = computeComponentFailFlags(
      { cq: 45, mcq: 7, totalMarks: 52, letterGrade: 'F', isPassed: false, failedComponents: ['MCQ (7/10)'], fullMarks: 100 },
      mathSpec,
    );
    expect(mcqFail).toEqual({
      cqFailed: false,
      mcqFailed: true,
      practicalFailed: false,
      caFailed: false,
      totalFailed: true,
    });

    // 2. Practical fail on Physics
    const prFail = computeComponentFailFlags(
      { cq: 32, mcq: 16, practical: 5, totalMarks: 53, letterGrade: 'F', isPassed: false, failedComponents: ['Practical (5/8)'], fullMarks: 100 },
      phySpec,
    );
    expect(prFail.practicalFailed).toBe(true);
    expect(prFail.cqFailed).toBe(false);
    expect(prFail.mcqFailed).toBe(false);
    expect(prFail.totalFailed).toBe(true);

    // 3. NCTB Joint-Pass Bangla 1st PASSED jointly (even if paper 1 CQ=20 < 23, pair passed!)
    const jointPassOk = computeComponentFailFlags(
      { cq: 20, mcq: 18, totalMarks: 38, letterGrade: 'B', isPassed: true, isJointPass: true, failedComponents: [], fullMarks: 100 },
      ban1Spec,
    );
    expect(jointPassOk.cqFailed).toBe(false);
    expect(jointPassOk.totalFailed).toBe(false);

    // 4. NCTB Joint-Pass Bangla 1st FAILED jointly — pinpoints CQ fail on paper 1
    const jointPassFail = computeComponentFailFlags(
      { cq: 15, mcq: 16, totalMarks: 31, letterGrade: 'F', isPassed: false, isJointPass: true, failedComponents: ['CQ (35/46)'], fullMarks: 100 },
      ban1Spec,
    );
    expect(jointPassFail.cqFailed).toBe(true);
    expect(jointPassFail.mcqFailed).toBe(false);
    expect(jointPassFail.totalFailed).toBe(true);
  });

  it('resolves smart subject sub-columns, paired header tones, FAIL(N) labels, and styled Word HTML export', () => {
    const math = { code: '109', name: 'সাধারণ গণিত', fullMarks: 100, cqFull: 70, mcqFull: 30, practicalFull: 0 };
    const physics = { code: '136', name: 'পদার্থবিজ্ঞান', fullMarks: 100, cqFull: 50, mcqFull: 25, practicalFull: 25 };
    const ict = { code: '154', name: 'তথ্য ও যোগাযোগ প্রযুক্তি', fullMarks: 50, cqFull: 0, mcqFull: 25, practicalFull: 25 };
    const eng1 = { code: '107', name: 'ইংরেজি ১ম পত্র', fullMarks: 100, cqFull: 100, mcqFull: 0, practicalFull: 0 };
    const agri = { code: '134', name: 'কৃষি শিক্ষা', fullMarks: 100, cqFull: 50, mcqFull: 25, practicalFull: 25, isOptional: true };

    expect(resolveSubjectSubColumns(math, DEFAULT_TABULATION_COLUMNS)).toEqual(['cq', 'mcq', 'tot']);
    expect(resolveSubjectSubColumns(physics, DEFAULT_TABULATION_COLUMNS)).toEqual(['cq', 'mcq', 'practical', 'tot']);
    expect(resolveSubjectSubColumns(ict, DEFAULT_TABULATION_COLUMNS)).toEqual(['mcq', 'practical', 'tot']);
    expect(resolveSubjectSubColumns(eng1, DEFAULT_TABULATION_COLUMNS)).toEqual(['tot']);
    expect(
      resolveSubjectSubColumns(physics, { showCq: false, showMcq: false, showPractical: false }),
    ).toEqual(['tot']);

    expect(getSubjectHeaderTone({ code: '101', name: 'বাংলা ১ম পত্র', fullMarks: 100 })).toBe('bangla');
    expect(getSubjectHeaderTone(eng1)).toBe('english');
    expect(getSubjectHeaderTone(agri)).toBe('optional');
    expect(getSubjectHeaderTone(math)).toBe('default');

    expect(formatTabulationResultCell({ hasFailed: false, failedCount: 0 }, 'en')).toBe('PASS');
    expect(formatTabulationResultCell({ hasFailed: true, failedCount: 3 }, 'en')).toBe('FAIL (3)');
    expect(formatTabulationResultCell({ hasFailed: true, failedCount: 2 }, 'bn')).toBe('অকৃতকার্য (২)');

    const sampleSubjects = [
      { code: '101', name: 'বাংলা ১ম পত্র', fullMarks: 100, cqFull: 70, mcqFull: 30 },
      eng1,
      math,
      physics,
      ict,
      agri,
    ];
    const rows = buildSampleTabulationRows('10th', 'Science', 'বিজ্ঞান', sampleSubjects);
    const summary = computeTabulationSummary(rows);
    const wordHtml = buildTabulationWordHtml({
      rows,
      subjects: sampleSubjects,
      summary,
      settings: { schoolName: 'বরইতলী উচ্চ বিদ্যালয়', schoolNameEn: 'Baraitali High School' },
      examTitle: 'Pre Test Examination 2026',
      grade: '10th',
      section: 'Science',
      groupBn: 'বিজ্ঞান',
      lang: 'en',
      columns: DEFAULT_TABULATION_COLUMNS,
      paperSize: 'a4',
    });

    expect(wordHtml).toContain('TABULATION SHEET');
    expect(wordHtml).toContain('#fee2e2'); // Red component fail shading
    expect(wordHtml).toContain('#ede9fe'); // Bangla paired lavender header tint
    expect(wordHtml).toContain('FAIL (');
  });

  it('hides unentered Science optional subjects across UI table, Excel, and Word unless at least one student has marks entered', () => {
    const scienceSubjects = [
      { code: '101', name: 'বাংলা ১ম পত্র', fullMarks: 100, cqFull: 70, mcqFull: 30 },
      { code: '107', name: 'English 1st Paper', fullMarks: 100, cqFull: 100, mcqFull: 0 },
      { code: '108', name: 'English 2nd Paper', fullMarks: 100, cqFull: 100, mcqFull: 0 },
      { code: '136', name: 'পদার্থবিজ্ঞান', fullMarks: 100, cqFull: 50, mcqFull: 25, practicalFull: 25 },
      { code: '126', name: 'উচ্চতর গণিত (Higher Math)', fullMarks: 100, cqFull: 50, mcqFull: 25, practicalFull: 25, isOptional: true, category: '৪র্থ বিষয়' },
      { code: '134', name: 'কৃষি শিক্ষা (Agricultural Science)', fullMarks: 100, cqFull: 50, mcqFull: 25, practicalFull: 25, isOptional: true, category: '৪র্থ বিষয়' },
    ];

    expect(hasEnteredTabulationMark(undefined)).toBe(false);
    expect(hasEnteredTabulationMark({ total: 0, cq: 0, mcq: 0, practical: 0, grade: 'F', point: 0, hasMarks: true })).toBe(false);
    expect(hasEnteredTabulationMark({ total: 45, cq: 25, mcq: 20, grade: 'C', point: 2, hasMarks: true })).toBe(true);

    // Real students where neither 126 nor 134 has any mark > 0 (e.g., 126 has Bulk-Save-All 0/0/0/0 placeholder)
    const rowsWithoutOptional: TabulationRow[] = [
      {
        id: 'sci-1',
        roll: '01',
        name: 'আরিফুল ইসলাম',
        gradeKey: '9th',
        sectionNorm: 'Science',
        groupBn: 'বিজ্ঞান',
        optionalSubject: 'উচ্চতর গণিত',
        religion: 'Muslim',
        subjectMarksMap: {
          '101': { total: 75, cq: 52, mcq: 23, grade: 'A', point: 4, hasMarks: true, isPassed: true },
          '107': { total: 68, cq: 68, grade: 'A-', point: 3.5, hasMarks: true, isPassed: true },
          '108': { total: 70, cq: 70, grade: 'A', point: 4, hasMarks: true, isPassed: true },
          '136': { total: 82, cq: 42, mcq: 20, practical: 20, grade: 'A+', point: 5, hasMarks: true, isPassed: true },
          '126': { total: 0, cq: 0, mcq: 0, practical: 0, grade: 'F', point: 0, hasMarks: true, isOptional: true },
        },
        totalObtained: 295,
        totalFull: 400,
        gpaWithout4th: 4.17,
        bonusGP: 0,
        finalGPA: 4.17,
        overallGrade: 'A',
        hasFailed: false,
        failedCount: 0,
        meritPosition: 1,
      },
    ];

    const visibleNoOpt = filterVisibleTabulationSubjects(scienceSubjects, DEFAULT_TABULATION_COLUMNS, rowsWithoutOptional);
    expect(visibleNoOpt.map((s) => s.code)).toEqual(['101', '107', '108', '136']);

    const excelNoOpt = buildTabulationExcelRows({
      rows: rowsWithoutOptional,
      subjects: scienceSubjects,
      lang: 'bn',
      columns: DEFAULT_TABULATION_COLUMNS,
    });
    expect(Object.keys(excelNoOpt[0]).join(' | ')).toContain('ইং ১ম');
    expect(Object.keys(excelNoOpt[0]).join(' | ')).toContain('ইং ২য়');
    expect(Object.keys(excelNoOpt[0]).join(' | ')).not.toContain('উ. গণিত');
    expect(Object.keys(excelNoOpt[0]).join(' | ')).not.toContain('কৃষি');

    const htmlNoOpt = renderToStaticMarkup(
      React.createElement(TabulationSheetView, {
        rows: rowsWithoutOptional,
        subjects: scienceSubjects,
        summary: computeTabulationSummary(rowsWithoutOptional),
        settings: null,
        selectedExam: 'বার্ষিক পরীক্ষা ২০২৬',
        selectedGrade: '9th',
        selectedSection: 'Science',
        selectedGroup: 'বিজ্ঞান',
        docLang: 'bn',
        columns: DEFAULT_TABULATION_COLUMNS,
        zoomPercent: 92,
        onEnableSamplePreview: () => {},
      }),
    );
    expect(htmlNoOpt).toContain('ইং ১ম');
    expect(htmlNoOpt).toContain('ইং ২য়');
    expect(htmlNoOpt).not.toContain('উ. গণিত');
    expect(htmlNoOpt).not.toContain('কৃষি');
    // Name column shrinks tightly to longest student name with compact trailing padding (no wide auto-stretch gap)
    expect(htmlNoOpt).toContain('w-px whitespace-nowrap');
    expect(htmlNoOpt).not.toContain('min-w-[125px]');

    const wordNoOpt = buildTabulationWordHtml({
      rows: rowsWithoutOptional,
      subjects: scienceSubjects,
      summary: computeTabulationSummary(rowsWithoutOptional),
      settings: { schoolName: 'বরইতলী উচ্চ বিদ্যালয়' },
      examTitle: 'বার্ষিক পরীক্ষা ২০২৬',
      grade: '9th',
      section: 'Science',
      groupBn: 'বিজ্ঞান',
      lang: 'bn',
      columns: DEFAULT_TABULATION_COLUMNS,
      paperSize: 'a4',
    });
    expect(wordNoOpt).toContain('ইং ১ম');
    expect(wordNoOpt).toContain('ইং ২য়');
    expect(wordNoOpt).not.toContain('উ. গণিত');
    expect(wordNoOpt).not.toContain('কৃষি');

    // Now add entered mark for 126 (Higher Math) while leaving 134 (Agri) unentered -> 126 appears, 134 stays hidden
    const rowsWithHigherMath: TabulationRow[] = [
      {
        ...rowsWithoutOptional[0],
        subjectMarksMap: {
          ...rowsWithoutOptional[0].subjectMarksMap,
          '126': { total: 88, cq: 44, mcq: 22, practical: 22, grade: 'A+', point: 5, hasMarks: true, isOptional: true, isPassed: true },
        },
      },
    ];
    expect(filterVisibleTabulationSubjects(scienceSubjects, DEFAULT_TABULATION_COLUMNS, rowsWithHigherMath).map((s) => s.code)).toEqual([
      '101', '107', '108', '136', '126',
    ]);
    // Respects explicit showOptionalSubject: false toggle even when marks exist
    expect(
      filterVisibleTabulationSubjects(scienceSubjects, { showOptionalSubject: false }, rowsWithHigherMath).map((s) => s.code),
    ).toEqual(['101', '107', '108', '136']);
  });

  it('auto-populates prepared unified ranks into Tabulation Sheet rows (Passed -> 1..N fails by total marks -> Special Approval) while keeping roll order', () => {
    const makeTabRow = (
      id: string,
      roll: string,
      hasFailed: boolean,
      failedCount: number,
      finalGPA: number,
      totalObtained: number,
    ): TabulationRow => ({
      id,
      roll,
      name: `Student ${roll}`,
      gradeKey: '6th',
      sectionNorm: 'A',
      groupBn: 'সাধারণ',
      optionalSubject: '',
      religion: 'Muslim',
      subjectMarksMap: {},
      totalObtained,
      totalFull: 750,
      gpaWithout4th: finalGPA,
      bonusGP: 0,
      finalGPA,
      overallGrade: hasFailed ? 'F' : 'A',
      hasFailed,
      failedCount,
      meritPosition: null,
    });

    const rowsInRollOrder: TabulationRow[] = [
      makeTabRow('r01-f2', '01', true, 2, 0, 410),
      makeTabRow('r02-p2', '02', false, 0, 4.5, 580),
      makeTabRow('r03-f5', '03', true, 5, 0, 320),
      makeTabRow('r04-f1', '04', true, 1, 0, 470),
      makeTabRow('r05-p1', '05', false, 0, 5.0, 660),
      makeTabRow('r06-f6-withheld', '06', true, 6, 0, 290),
      makeTabRow('r07-f7-special', '07', true, 7, 0, 250),
    ];

    // Class 6 Section A prepared with maxFail = 5 and special approval for r07-f7-special
    const synced = assignTabulationMeritPositions(rowsInRollOrder, undefined, {
      useUnifiedMerit: true,
      publishMaxFailCount: 5,
      specialConsideredIds: ['r07-f7-special'],
    });

    // Strictly preserves roll-ascending order 01..07 while auto-populating exact prepared merit ranks!
    expect(synced.map((r) => [r.roll, r.meritPosition, r.meritTier])).toEqual([
      ['01', 4, 'failed_tier'], // 2-fail (after 2 passed + 1-fail)
      ['02', 2, 'passed'], // 2nd passed (GPA 4.5)
      ['03', 5, 'failed_tier'], // 5-fail (within limit 5!)
      ['04', 3, 'failed_tier'], // 1-fail (immediately after 2 passed)
      ['05', 1, 'passed'], // 1st passed (GPA 5.0)
      ['06', null, 'withheld'], // 6-fail > 5 and not specially approved -> '—'
      ['07', 6, 'special_approved'], // 7-fail specially approved -> sequential rank 6
    ]);
  });
});

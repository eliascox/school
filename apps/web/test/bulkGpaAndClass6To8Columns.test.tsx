import React from 'react';
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  evaluateBulkStudentRow,
  matchBulkCsvHeaderToSubject,
  resolveSubjectComponentFlags,
} from '@/lib/bulkMarkEvaluator';
import { calculateGradeAndPoint, resultService } from '@/services/resultService';
import { DEFAULT_CURRICULUM_DATA } from '@/services/curriculumService';
import { getActiveCurriculumSubjects } from '@/lib/curriculumUtils';
import {
  generateStudentMarksheetData,
  MarksheetSheetCard,
} from '@/components/OfficialMarksheetSheet';

describe('Unified NCTB GPA Engine & Class 6–8 Column Suppression', () => {
  it('reproduces Class 9 Commerce Roll 01 (598 marks) with 100% GPA parity across Bulk Entry, ResultService, and Marksheet — even with un-taken Economics (141 ঐচ্ছিক) and English joint pass', () => {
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
    };
    (globalThis as any).window = {
      dispatchEvent: () => true,
      localStorage: (globalThis as any).localStorage,
    };

    // Seed full DEFAULT_CURRICULUM_DATA (which includes 141 অর্থনীতি as 'ঐচ্ছিক' and 134 কৃষি শিক্ষা as '৪র্থ বিষয়')
    store['sms_curriculum_subjects'] = JSON.stringify(DEFAULT_CURRICULUM_DATA);

    const commerceSubjects = getActiveCurriculumSubjects('9th', 'commerce');
    // Confirm Economics (141) is in the raw class subject list so we prove it does NOT falsely fail the student
    expect(commerceSubjects.some((s) => s.code === '141')).toBe(true);

    // Exact Roll 01 (Taspia Jannat) breakdown summing to 598:
    // Left 5 papers = 241: Bangla 1st (38+17=55), Bangla 2nd (32+16=48), English 1st (52), English 2nd (30 -> <33 individually, combined 82/200 joint pass!), Math (40+16=56)
    // Right 7 papers = 357: ICT (0+20+20=40), Religion (28+21=49), General Science (35+17=52), Accounting (35+12=47), Business Ent (40+13=53), Finance (41+10=51), Agriculture 4th (30+15+20=65)
    // Un-taken Economics (141): 0
    const breakdown: Record<string, { cq: number; mcq: number; practical: number; total: number }> = {
      '101': { cq: 38, mcq: 17, practical: 0, total: 55 },
      '102': { cq: 32, mcq: 16, practical: 0, total: 48 },
      '107': { cq: 52, mcq: 0, practical: 0, total: 52 },
      '108': { cq: 30, mcq: 0, practical: 0, total: 30 },
      '109': { cq: 40, mcq: 16, practical: 0, total: 56 },
      '154': { cq: 0, mcq: 20, practical: 20, total: 40 },
      '111': { cq: 28, mcq: 21, practical: 0, total: 49 },
      '127': { cq: 35, mcq: 17, practical: 0, total: 52 },
      '146': { cq: 35, mcq: 12, practical: 0, total: 47 },
      '143': { cq: 40, mcq: 13, practical: 0, total: 53 },
      '152': { cq: 41, mcq: 10, practical: 0, total: 51 },
      '134': { cq: 30, mcq: 15, practical: 20, total: 65 },
      '141': { cq: 0, mcq: 0, practical: 0, total: 0 },
    };
    const marks: Record<string, number> = {};
    for (const [code, bd] of Object.entries(breakdown)) {
      marks[code] = bd.total;
      if (bd.total > 0) {
        store[`sms_marks_Annual Examination 2026_9th_Commerce_ব্যবসায় শিক্ষা_${code}`] = JSON.stringify([
          {
            id: 'st-01',
            roll: '01',
            name: 'Taspia Jannat',
            written: bd.cq,
            mcq: bd.mcq,
            practical: bd.practical,
            total: bd.total,
          },
        ]);
      }
    }

    const bulkEval = evaluateBulkStudentRow({
      grade: '9th',
      groupBn: 'ব্যবসায় শিক্ষা',
      optionalSubject: 'কৃষি শিক্ষা',
      subjects: commerceSubjects,
      marks,
      subjectBreakdown: breakdown,
      passMode: 'curriculum',
    });

    const student = {
      id: 'st-01',
      roll: '01',
      name: 'Taspia Jannat',
      grade: '9th',
      gradeBn: '৯ম শ্রেণি',
      section: 'Commerce',
      group: 'ব্যবসায় শিক্ষা',
      religion: 'Muslim',
      fatherName: 'Father',
      motherName: 'Mother',
      session: '2026',
      optionalSubject: 'কৃষি শিক্ষা',
    };

    const serviceRes = resultService.calculateStudentResult({
      examId: 'Annual Examination 2026',
      student,
      grade: '9th',
      branch: 'Commerce',
      group: 'ব্যবসায় শিক্ষা',
    });

    const sheetRes = generateStudentMarksheetData(student, {
      selectedExam: 'Annual Examination 2026',
      selectedGrade: '9th',
      selectedBranch: 'Commerce',
    });

    expect(bulkEval.totalObtained).toBe(598);
    expect(bulkEval.hasFailed).toBe(false);
    expect(bulkEval.bonusGP).toBe(1.5); // 65 in Agri -> A- (3.50) -> +1.50 bonus
    // Compulsory 9 units:
    // Bangla (103/200 = 51.5% -> B 3.0), English (82/200 = 41% -> C 2.0), Math (56 -> B 3.0),
    // ICT (40/50 = 80% -> A+ 5.0), Religion (49 -> C 2.0), GenSci (52 -> B 3.0),
    // Accounting (47 -> C 2.0), BusEnt (53 -> B 3.0), Finance (51 -> B 3.0)
    // Sum = 26.0 / 9 = 2.89; with +1.50 bonus = 27.5 / 9 = 3.06 (B)
    expect(bulkEval.gpaWithout4th).toBe(2.89);
    expect(bulkEval.gpa).toBe(3.06);
    expect(bulkEval.grade).toBe('B');

    // 100% parity with ResultService and OfficialMarksheetSheet
    expect(serviceRes?.isPassed).toBe(true);
    expect(serviceRes?.totalObtainedMarks).toBe(598);
    expect(serviceRes?.gpa).toBe(bulkEval.gpa);
    expect(serviceRes?.letterGrade).toBe(bulkEval.grade);

    expect(sheetRes.hasFailed).toBe(false);
    expect(sheetRes.totalObtained).toBe(598);
    expect(sheetRes.finalGPA).toBe(bulkEval.gpa);
    expect(sheetRes.overallGrade).toBe(bulkEval.grade);
  });

  it('enforces CQ/MCQ component-wise 33% fail in Bulk Entry breakdown mode', () => {
    const subjects = getActiveCurriculumSubjects('9th', 'commerce').filter((s) => s.code !== '141');
    const breakdown: Record<string, { cq: number; mcq: number; practical: number; total: number }> = {};
    const marks: Record<string, number> = {};
    for (const s of subjects) {
      if (s.code === '154') {
        breakdown[s.code] = { cq: 0, mcq: 20, practical: 20, total: 40 };
      } else if (s.code === '107' || s.code === '108') {
        breakdown[s.code] = { cq: 60, mcq: 0, practical: 0, total: 60 };
      } else if (s.code === '146') {
        // Accounting: CQ = 35, MCQ = 4 (< 10 FAIL!), total = 39 (>= 33)
        breakdown[s.code] = { cq: 35, mcq: 4, practical: 0, total: 39 };
      } else if (s.code === '134') {
        breakdown[s.code] = { cq: 30, mcq: 15, practical: 20, total: 65 };
      } else {
        breakdown[s.code] = { cq: 45, mcq: 20, practical: 0, total: 65 };
      }
      marks[s.code] = breakdown[s.code].total;
    }

    const strictEval = evaluateBulkStudentRow({
      grade: '9th',
      groupBn: 'ব্যবসায় শিক্ষা',
      optionalSubject: 'কৃষি শিক্ষা',
      subjects,
      marks,
      subjectBreakdown: breakdown,
      passMode: 'curriculum',
    });
    expect(strictEval.hasFailed).toBe(true);
    expect(strictEval.gpa).toBe(0.0);
    expect(strictEval.grade).toBe('F');
  });

  it('aligns exact NCTB 80/70/60/50/40/33% boundaries on 150- and 200-mark joint subjects', () => {
    expect(calculateGradeAndPoint(159, 200)).toEqual({ letterGrade: 'A', gradePoint: 4.0 });
    expect(calculateGradeAndPoint(160, 200)).toEqual({ letterGrade: 'A+', gradePoint: 5.0 });
    expect(calculateGradeAndPoint(65, 200)).toEqual({ letterGrade: 'F', gradePoint: 0.0 });
    expect(calculateGradeAndPoint(66, 200)).toEqual({ letterGrade: 'D', gradePoint: 1.0 });
    expect(calculateGradeAndPoint(16.5, 50)).toEqual({ letterGrade: 'D', gradePoint: 1.0 });
  });

  it('omits bogus CQ flag on Class 9–10 ICT (MCQ 25 + Pr 25) and marks written-only Class 6–8 subjects as single-part', () => {
    const ict9 = resolveSubjectComponentFlags({ code: '154', name: 'ICT', fullMarks: 50, cq: 0, mcq: 25, practical: 25 });
    expect(ict9).toMatchObject({
      hasCq: false,
      hasMcq: true,
      hasPr: true,
      cqMax: 0,
      mcqMax: 25,
      prMax: 25,
      activeParts: 2,
      isMultiPart: true,
    });

    const bangla8 = resolveSubjectComponentFlags({ code: '101', name: 'বাংলা ১ম পত্র', fullMarks: 100, cq: 100, mcq: 0, practical: 0, ca: 0 });
    expect(bangla8).toMatchObject({
      hasCq: true,
      hasMcq: false,
      hasPr: false,
      cqMax: 100,
      activeParts: 1,
      isMultiPart: false,
    });
  });

  it('matches CSV headers across Bengali/English aliases and য়/য় while blocking বিজ্ঞান vs হিসাববিজ্ঞান collisions', () => {
    const b1 = { code: '101', name: 'বাংলা ১ম পত্র (সাহিত্য)', nameEn: 'Bangla 1st Paper' };
    const b2 = { code: '102', name: 'বাংলা ২য় পত্র (ব্যাকরণ ও রচনা)', nameEn: 'Bangla 2nd Paper' };
    const e1 = { code: '107', name: 'English 1st Paper', nameBn: 'ইংরেজি ১ম পত্র' };
    const genSci = { code: '127', name: 'সাধারণ বিজ্ঞান (General Science)', nameEn: 'Science' };
    const acc = { code: '146', name: 'হিসাববিজ্ঞান (Accounting)', nameEn: 'Accounting' };
    const phy = { code: '136', name: 'পদার্থবিজ্ঞান (Physics)', nameEn: 'Physics' };

    expect(matchBulkCsvHeaderToSubject('বাংলা ১ম পত্র (CQ)', b1)).toBe('cq');
    expect(matchBulkCsvHeaderToSubject('বাংলা ২য় পত্র (MCQ)', b2)).toBe('mcq');
    expect(matchBulkCsvHeaderToSubject('ইংরেজি ১ম পত্র (CQ)', e1)).toBe('cq');
    expect(matchBulkCsvHeaderToSubject('বিজ্ঞান (CQ)', genSci)).toBe('cq');

    // Zero cross-subject collision
    expect(matchBulkCsvHeaderToSubject('হিসাববিজ্ঞান (CQ)', genSci)).toBeNull();
    expect(matchBulkCsvHeaderToSubject('পদার্থবিজ্ঞান (CQ)', genSci)).toBeNull();
    expect(matchBulkCsvHeaderToSubject('বিজ্ঞান (CQ)', acc)).toBeNull();
    expect(matchBulkCsvHeaderToSubject('বিজ্ঞান (CQ)', phy)).toBeNull();
    expect(matchBulkCsvHeaderToSubject('বাংলা ১ম পত্র (CQ)', b2)).toBeNull();
  });

  it('omits empty MCQ and Prac/CA columns on Class 6–8 Official A4 Marksheet while keeping them on Class 9–10', () => {
    const mkSub = (name: string, full: number, cq: number, mcq = 0, prac = 0) => ({
      code: name,
      name,
      fullMarks: full,
      cq,
      mcq,
      practical: prac,
      ca: 0,
      totalMarks: cq + mcq + prac,
      letterGrade: 'A',
      gradePoint: 4.0,
      isPassed: true,
      hasEnteredMarks: true,
    });

    const class8Data = {
      subjects: [
        mkSub('Bangla 1st Paper', 100, 77),
        mkSub('Mathematics', 100, 56),
        mkSub('ICT', 50, 44),
      ],
      optionalSubject: { ...mkSub('Agricultural Studies', 100, 0), hasEnteredMarks: false },
      totalObtained: 177,
      totalFull: 350,
      totalCq: 177,
      totalMcq: 0,
      totalPrac: 0,
      gpaWithout4th: 4.0,
      bonusGP: 0,
      finalGPA: 4.0,
      overallGrade: 'A',
      hasFailed: false,
    };

    const class8Html = renderToStaticMarkup(
      React.createElement(MarksheetSheetCard, {
        student: {
          id: 'c8',
          roll: '01',
          name: 'Tanisha Sultana Shimran',
          grade: '8th',
          gradeBn: '৮ম শ্রেণি',
          section: 'A',
          group: 'সাধারণ',
          fatherName: 'Md.Saiful Alam',
          motherName: 'Anisa Akter',
          session: '2026',
          optionalSubject: 'কৃষি শিক্ষা',
        },
        settings: { schoolName: 'বরইতলী উচ্চ বিদ্যালয়', eiin: '106184' },
        examName: 'Annual Examination 2026',
        data: class8Data,
      }),
    );

    expect(class8Html).not.toContain('>MCQ</th>');
    expect(class8Html).not.toContain('>Prac/CA</th>');
    expect(class8Html).toContain('>CQ</th>');
    expect(class8Html).toContain('>Obtained</th>');

    const class9Html = renderToStaticMarkup(
      React.createElement(MarksheetSheetCard, {
        student: {
          id: 'c9',
          roll: '01',
          name: 'Taspia Jannat',
          grade: '9th',
          gradeBn: '৯ম শ্রেণি',
          section: 'Commerce',
          group: 'ব্যবসায় শিক্ষা',
          fatherName: 'Father',
          motherName: 'Mother',
          session: '2026',
          optionalSubject: 'কৃষি শিক্ষা',
        },
        settings: { schoolName: 'বরইতলী উচ্চ বিদ্যালয়', eiin: '106184' },
        examName: 'Annual Examination 2026',
        data: class8Data,
      }),
    );

    expect(class9Html).toContain('>MCQ</th>');
    expect(class9Html).toContain('>Prac/CA</th>');
  });
});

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

import { examService } from '@/services/examService';
import { classSectionService } from '@/services/classSectionService';
import {
  getConfiguredGroupsForGrade,
  getConfiguredSectionsForGrade,
  getSyncedExamSetup,
  resolveSyncedExamSelection,
} from '@/lib/academicSetupSync';
import {
  buildBulkClassCurriculumRows,
  buildBulkFieldGuideRows,
  buildBulkStudentSampleRows,
} from '@/lib/studentBulkTemplateBuilder';
import { getActiveCurriculumSubjects } from '@/lib/curriculumUtils';
import { normalizeStudentRow } from '@/services/studentBulkImportEngine';

const FORBIDDEN_9_10_TERMS = [
  'উচ্চতর গণিত',
  'higher math',
  'জীববিজ্ঞান',
  'biology',
  'পৌরনীতি',
  'civics',
  'পদার্থবিজ্ঞান',
  'physics',
  'রসায়ন',
  'chemistry',
  'হিসাববিজ্ঞান',
  'accounting',
  'ফিন্যান্স',
  'finance',
  'ব্যবসায় উদ্যোগ',
  'entrepreneurship',
  'বিশ্বসভ্যতা',
  'অর্থনীতি',
  'economics',
];

describe('Academic Setup Sync (Exams & Sections) and Grade-Specific Bulk Import Templates', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('keeps Class 6, 7, and 8 bulk sample rows, curriculum sheets, and field guides 100% free of Class 9–10 subjects, streams, and SSC columns', () => {
    for (const grade of ['6th', '7th', '8th'] as const) {
      for (const lang of ['bn', 'en'] as const) {
        const sampleRows = buildBulkStudentSampleRows(grade, lang);
        expect(sampleRows.length).toBe(4);

        const serializedRows = JSON.stringify(sampleRows).toLowerCase();
        for (const forbidden of FORBIDDEN_9_10_TERMS) {
          expect(serializedRows).not.toContain(forbidden.toLowerCase());
        }

        // No 9-10 group/stream or SSC columns in Class 6-8 templates
        const headers = Object.keys(sampleRows[0]);
        expect(headers).not.toContain('বিভাগ');
        expect(headers).not.toContain('Group');
        expect(headers).not.toContain('রেজিস্ট্রেশন নম্বর');
        expect(headers).not.toContain('Registration Number');
        expect(headers).not.toContain('এসএসসি রোল');
        expect(headers).not.toContain('SSC Roll');

        // Default Class 6-8 setup only has Section A -> every sample row uses Section A
        sampleRows.forEach((row) => {
          const sec = row['শাখা'] || row['Section'];
          expect(sec).toBe('A');
        });

        // Curriculum sheet for Class 6-8 contains zero 9-10 subjects
        const currRows = buildBulkClassCurriculumRows(grade, lang);
        expect(currRows.length).toBeGreaterThanOrEqual(9);
        const serializedCurr = JSON.stringify(currRows).toLowerCase();
        for (const forbidden of FORBIDDEN_9_10_TERMS) {
          expect(serializedCurr).not.toContain(forbidden.toLowerCase());
        }
      }

      const guideRows = buildBulkFieldGuideRows(grade);
      const serializedGuide = JSON.stringify(guideRows).toLowerCase();
      for (const forbidden of FORBIDDEN_9_10_TERMS) {
        expect(serializedGuide).not.toContain(forbidden.toLowerCase());
      }
      expect(guideRows.some((g) => g.field === 'SSC Roll')).toBe(false);
      expect(guideRows.some((g) => g.field === 'Registration Number')).toBe(false);
      expect(guideRows.some((g) => g.field === 'Group')).toBe(false);
    }
  });

  it('round-trip parses Class 6 Bengali & English sample rows cleanly and strips any accidental 9–10 subjects on Class 6 upload', () => {
    const bnSample = buildBulkStudentSampleRows('6th', 'bn');
    const parsedBn = bnSample.map((r, i) => normalizeStudentRow(r, i, '6th'));
    expect(parsedBn[0].grade).toBe('6th');
    expect(parsedBn[0].group).toBe('সাধারণ');
    expect(parsedBn[0].section).toBe('A');
    expect(parsedBn[0].optionalSubject).toBe('কৃষি শিক্ষা');
    expect(parsedBn[0].registrationNo).toBe('');
    expect(parsedBn[0].sscRoll).toBe('');

    const enSample = buildBulkStudentSampleRows('6th', 'en');
    const parsedEn = enSample.map((r, i) => normalizeStudentRow(r, i, '6th'));
    expect(parsedEn[0].grade).toBe('6th');
    expect(parsedEn[0].group).toBe('সাধারণ');
    expect(parsedEn[0].section).toBe('A');
    expect(parsedEn[0].optionalSubject).toBe('কৃষি শিক্ষা');

    // Even if an external file passes "Higher Mathematics" and "Section B (খ শাখা)" for Class 6
    const dirtyRow = normalizeStudentRow(
      {
        Roll: '05',
        Class: 'Class 6',
        Section: 'Section B (খ শাখা)',
        'Student Name': 'Test Student',
        'Registration Number': '2115684399',
        'SSC Roll': '106199',
        'Optional Subject': 'Higher Mathematics',
      },
      0,
      '6th',
    );
    expect(dirtyRow.section).toBe('B');
    expect(dirtyRow.optionalSubject).toBe('কৃষি শিক্ষা');
    expect(dirtyRow.registrationNo).toBe('');
    expect(dirtyRow.sscRoll).toBe('');
  });

  it('guards getActiveCurriculumSubjects for Classes 6–8 against polluted 9–10 stream subjects in storage', () => {
    localStorage.setItem(
      'sms_curriculum_subjects',
      JSON.stringify([
        {
          id: 'c1',
          code: '101',
          name: 'বাংলা ১ম পত্র',
          grade: '6th',
          group: 'সাধারণ',
          cq: 100,
          fullMarks: 100,
          passMarks: 33,
          category: 'আবশ্যিক',
        },
        {
          id: 'c2',
          code: '126',
          name: 'উচ্চতর গণিত',
          grade: '6th',
          group: 'সাধারণ',
          cq: 50,
          mcq: 25,
          practical: 25,
          fullMarks: 100,
          passMarks: 33,
          category: '৪র্থ বিষয়',
        },
        {
          id: 'c3',
          code: '136',
          name: 'পদার্থবিজ্ঞান',
          grade: '6th',
          group: 'বিজ্ঞান',
          cq: 50,
          mcq: 25,
          practical: 25,
          fullMarks: 100,
          passMarks: 33,
          category: 'আবশ্যিক',
        },
      ]),
    );

    const subjects6 = getActiveCurriculumSubjects('6th', 'সাধারণ');
    expect(subjects6.map((s) => s.code)).toContain('101');
    expect(subjects6.map((s) => s.code)).not.toContain('126');
    expect(subjects6.map((s) => s.code)).not.toContain('136');
  });

  it('syncs exam options strictly from Exam Setup, defaults to the Active exam, and allows switching among configured exams', () => {
    // Reading when empty does NOT pollute localStorage with unwanted English exams
    const initialSnap = getSyncedExamSetup();
    expect(localStorage.getItem('sms_exam_setup')).toBeNull();
    expect(initialSnap.defaultActiveExam).toBe('অর্ধ-বার্ষিক পরীক্ষা ২০২৬');

    // Add ghost marks in localStorage to ensure they NEVER leak into exam dropdowns
    localStorage.setItem('sms_marks_অবাঞ্ছিত পুরাতন পরীক্ষা ২০২৫_6th_A_সাধারণ_101', '[]');

    localStorage.setItem(
      'sms_exam_setup',
      JSON.stringify([
        {
          id: 'ex-1',
          title: '১ম সাময়িক পরীক্ষা ২০২৬',
          date: 'মার্চ ২০২৬',
          status: 'সম্পন্ন (Completed)',
          isActive: false,
        },
        {
          id: 'ex-2',
          title: 'বার্ষিক পরীক্ষা ২০২৬',
          date: 'নভেম্বর ২০২৬',
          status: 'চলমান (Ongoing)',
          isActive: true,
        },
        {
          id: 'ex-3',
          title: 'মডেল টেস্ট ২০২৬',
          date: 'ডিসেম্বর ২০২৬',
          status: 'আসন্ন (Upcoming)',
          isActive: true,
        },
      ]),
    );

    const snap = getSyncedExamSetup();
    // Active exams come first, defaultActiveExam is the primary active exam
    expect(snap.defaultActiveExam).toBe('বার্ষিক পরীক্ষা ২০২৬');
    expect(snap.examOptions).toEqual([
      'বার্ষিক পরীক্ষা ২০২৬',
      'মডেল টেস্ট ২০২৬',
      '১ম সাময়িক পরীক্ষা ২০২৬',
    ]);
    expect(snap.examOptions).not.toContain('অবাঞ্ছিত পুরাতন পরীক্ষা ২০২৫');
    expect(snap.examOptions).not.toContain('Annual Examination 2026');

    // Switching default active exam via examService updates defaultActiveExam immediately
    examService.setDefaultActiveExam('ex-3');
    const afterPin = getSyncedExamSetup();
    expect(afterPin.defaultActiveExam).toBe('মডেল টেস্ট ২০২৬');
    expect(afterPin.examOptions[0]).toBe('মডেল টেস্ট ২০২৬');

    // User can still switch to another configured exam from Exam Setup, while stale deleted exams reset to defaultActiveExam
    expect(resolveSyncedExamSelection('১ম সাময়িক পরীক্ষা ২০২৬')).toBe('১ম সাময়িক পরীক্ষা ২০২৬');
    expect(resolveSyncedExamSelection('মুছে ফেলা পরীক্ষা')).toBe('মডেল টেস্ট ২০২৬');
  });

  it('syncs configured sections and groups directly from Class & Section Setup across grades', () => {
    // Default Class 6 only has Section A (ক শাখা)
    const initialSec6 = getConfiguredSectionsForGrade('6th');
    expect(initialSec6.map((s) => s.value)).toEqual(['A']);
    expect(initialSec6[0].label).toBe('Section A (ক শাখা)');

    // Admin adds Section B (খ শাখা) to Class 6 in Class & Section Setup
    const created = classSectionService.addSection('cls-6', {
      name: 'Section B (খ শাখা)',
      room: 'রুম ১০২',
      capacity: 50,
    });
    const updatedSec6 = getConfiguredSectionsForGrade('6th');
    expect(updatedSec6.map((s) => s.value)).toEqual(['A', 'B']);

    // Bulk template for Class 6 immediately uses both configured sections A and B
    const sampleRowsWithB = buildBulkStudentSampleRows('6th', 'bn');
    expect(sampleRowsWithB.map((r) => r['শাখা'])).toEqual(['A', 'A', 'B', 'B']);

    // Deleting Section B removes it everywhere
    classSectionService.deleteSection('cls-6', created.id);
    expect(getConfiguredSectionsForGrade('6th').map((s) => s.value)).toEqual(['A']);

    // Class 9 groups come from Class & Section Setup
    expect(getConfiguredGroupsForGrade('9th').map((g) => g.groupBn)).toEqual([
      'বিজ্ঞান',
      'মানবিক',
      'ব্যবসায় শিক্ষা',
    ]);
  });
});

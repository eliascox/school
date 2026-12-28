import { beforeEach, describe, expect, it } from 'vitest';

const store: Record<string, string> = {};
Object.defineProperty(globalThis, 'localStorage', {
  value: {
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
  },
  configurable: true,
});
Object.defineProperty(globalThis, 'window', {
  value: { dispatchEvent: () => true },
  configurable: true,
});

import {
  buildClassOptions,
  normalizeBranch,
  resolveClassGroupForRoutine,
} from '@/components/routine/routineHelpers';
import { getRoutineSubjectsForClassGroup } from '@/lib/curriculumUtils';
import { DEFAULT_CLASSES } from '@/lib/classesSectionUtils';
import type { RoutineSlot } from '@/services/routineService';

describe('Class 9-10 group-wise subjects for Class Routine', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('normalizes Section A (বিজ্ঞান), Section B (মানবিক), Section C (ব্যবসায়) to exact group branches', () => {
    expect(normalizeBranch('Section A (বিজ্ঞান)')).toBe('Science');
    expect(normalizeBranch('Section B (মানবিক)')).toBe('Humanities');
    expect(normalizeBranch('Section C (ব্যবসায়)')).toBe('Commerce');
    expect(normalizeBranch('Section C (ব্যবসায় শিক্ষা)')).toBe('Commerce');
    expect(normalizeBranch('Section A (ক শাখা)')).toBe('A');
    expect(normalizeBranch('Section B (খ শাখা)')).toBe('B');
  });

  it('returns ALL Science subjects (including Physics, Chemistry, Biology, Higher Math, Agriculture, BGS) without truncating at 8', () => {
    const subjects = getRoutineSubjectsForClassGroup('9th', 'বিজ্ঞান');
    const codes = subjects.map((s) => s.code);

    expect(codes).toContain('150'); // BGS
    expect(codes).toContain('136'); // Physics
    expect(codes).toContain('137'); // Chemistry
    expect(codes).toContain('138'); // Biology
    expect(codes).toContain('126'); // Higher Math
    expect(codes).toContain('134'); // Agriculture Studies
    expect(codes).toContain('101'); // Bangla 1st
    expect(codes).toContain('109'); // General Math
    expect(codes).toContain('111'); // Islam Religion
    expect(codes).toContain('112'); // Hindu Religion
  });

  it('returns ALL Humanities subjects (History, Geography, Civics, Economics, Agriculture, General Science)', () => {
    const subjects = getRoutineSubjectsForClassGroup('9th', 'মানবিক');
    const codes = subjects.map((s) => s.code);

    expect(codes).toContain('127'); // General Science
    expect(codes).toContain('153'); // History
    expect(codes).toContain('110'); // Geography
    expect(codes).toContain('140'); // Civics
    expect(codes).toContain('141'); // Economics
    expect(codes).toContain('134'); // Agriculture
  });

  it('returns ALL Commerce / Business Studies subjects for BOTH Unicode spellings (ব্যবসায় and ব্যবসায়)', () => {
    for (const label of ['ব্যবসায় শিক্ষা', 'ব্যবসায় শিক্ষা', 'Commerce']) {
      const subjects = getRoutineSubjectsForClassGroup('10th', label);
      const codes = subjects.map((s) => s.code);

      expect(codes).toContain('127'); // General Science
      expect(codes).toContain('146'); // Accounting
      expect(codes).toContain('143'); // Business Ent.
      expect(codes).toContain('152'); // Finance & Banking
      expect(codes).toContain('134'); // Agriculture
      expect(codes).toContain('141'); // Economics
      expect(codes).not.toContain('136'); // Must NOT leak Physics into Commerce
      expect(codes).not.toContain('153'); // Must NOT leak History into Commerce
    }
  });

  it('returns combined group-tagged subjects when group is সাধারণ or all', () => {
    const subjects = getRoutineSubjectsForClassGroup('9th', 'all');
    const codes = new Set(subjects.map((s) => s.code));
    expect(codes.has('136')).toBe(true); // Science Physics
    expect(codes.has('153')).toBe(true); // Humanities History
    expect(codes.has('146')).toBe(true); // Commerce Accounting
  });

  it('preserves legacy 9th-A routine slots and resolves proper group labels from DEFAULT_CLASSES', () => {
    const legacySlot: RoutineSlot = {
      id: 'ROT-9th-A-Sunday-P1',
      classId: '9th-A',
      grade: '9th',
      branch: 'A',
      day: 'Sunday',
      dayBn: 'রবিবার',
      periodNo: 1,
      subject: 'পদার্থবিজ্ঞান',
      teacherId: 'TCH-1',
      teacherName: 'শিক্ষক',
      roomNo: '৩০১',
    };

    const options = buildClassOptions(DEFAULT_CLASSES, [legacySlot]);
    expect(options.some((o) => o.classId === '9th-Science')).toBe(true);
    expect(options.some((o) => o.classId === '9th-Humanities')).toBe(true);
    expect(options.some((o) => o.classId === '9th-Commerce')).toBe(true);
    // Legacy saved slot must NOT disappear
    expect(options.some((o) => o.classId === '9th-A')).toBe(true);

    const sciOpt = options.find((o) => o.classId === '9th-Science')!;
    const humOpt = options.find((o) => o.classId === '9th-Humanities')!;
    const comOpt = options.find((o) => o.classId === '9th-Commerce')!;
    const legacyOpt = options.find((o) => o.classId === '9th-A')!;
    expect(resolveClassGroupForRoutine(sciOpt)).toBe('বিজ্ঞান');
    expect(resolveClassGroupForRoutine(humOpt)).toBe('মানবিক');
    expect(resolveClassGroupForRoutine(comOpt)).toBe('ব্যবসায় শিক্ষা');
    expect(resolveClassGroupForRoutine(legacyOpt)).toBe('সাধারণ');
  });
});

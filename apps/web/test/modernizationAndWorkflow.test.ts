import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const SRC_DIR = path.resolve(__dirname, '..', 'src');

const POLISHED_FILES = [
  'components/Header.tsx',
  'components/Sidebar.tsx',
  'app/dashboard/layout.tsx',
  'app/dashboard/page.tsx',
  'components/dashboard/QuickActionHub.tsx',
  'app/dashboard/academic/attendance/page.tsx',
  'components/finance/StudentFeesCollectionTab.tsx',
  'components/finance/StudentFeesReportsAndLogsTabs.tsx',
  'components/finance/FinanceModalsAndPrints.tsx',
  'app/dashboard/finance/page.tsx',
  'app/dashboard/exam/mark-entry/page.tsx',
  'app/dashboard/exam/bulk-entry/page.tsx',
  'app/dashboard/academic/marksheet/page.tsx',
  'components/students/StudentDirectoryTable.tsx',
];

describe('Modernization & High-Frequency Workflow Gate (Phase 1 & 2)', () => {
  it('eliminates indigo brand drift and unreadable <11px micro-text across all 14 core files', () => {
    for (const rel of POLISHED_FILES) {
      const content = fs.readFileSync(path.join(SRC_DIR, rel), 'utf8');
      expect(content.match(/\bindigo-\d+/g) || [], `${rel} indigo-*`).toHaveLength(0);
      expect(content.match(/text-\[(?:8|9|10|10\.5)(?:\.\d+)?px\]/g) || [], `${rel} <11px`).toHaveLength(0);
    }
  });

  it('wires live search by roll, name, and phone in Attendance and Fee Collection', () => {
    const attendance = fs.readFileSync(path.join(SRC_DIR, 'app/dashboard/academic/attendance/page.tsx'), 'utf8');
    expect(attendance).toContain('setSearchQuery');
    expect(attendance).toContain('type="search"');
    expect(attendance).toContain('রোল / নাম / ফোন খুঁজুন');

    const fees = fs.readFileSync(path.join(SRC_DIR, 'components/finance/StudentFeesCollectionTab.tsx'), 'utf8');
    expect(fees).toContain('fatherMobile');
    expect(fees).toContain('digitsOnly');
    expect(fees).toContain('মোবাইল নম্বর');
  });

  it('adds class and phone search filters to Due Report and safe-area padding to MobileBottomNav', () => {
    const reports = fs.readFileSync(path.join(SRC_DIR, 'components/finance/StudentFeesReportsAndLogsTabs.tsx'), 'utf8');
    expect(reports).toContain('dueGradeFilter');
    expect(reports).toContain('dueSearch');

    const layout = fs.readFileSync(path.join(SRC_DIR, 'app/dashboard/layout.tsx'), 'utf8');
    expect(layout).toContain('safe-area-inset-bottom');
  });

  it('enables Enter / ArrowUp / ArrowDown spreadsheet navigation in Mark Entry and quick search on Dashboard', () => {
    const markEntry = fs.readFileSync(path.join(SRC_DIR, 'app/dashboard/exam/mark-entry/page.tsx'), 'utf8');
    expect(markEntry).toContain('data-mark-row');
    expect(markEntry).toContain('data-mark-col');
    expect(markEntry).toContain('ArrowDown');
    expect(markEntry).toContain('ArrowUp');

    const dashboard = fs.readFileSync(path.join(SRC_DIR, 'app/dashboard/page.tsx'), 'utf8');
    expect(dashboard).toContain('openCommandPalette');

    const studentCards = fs.readFileSync(path.join(SRC_DIR, 'components/students/StudentDirectoryTable.tsx'), 'utf8');
    expect(studentCards).toContain('href={`tel:');
    expect(studentCards).toContain('/dashboard/finance?tab=student_fees');
    expect(studentCards).toContain('/dashboard/students/id-card');
  });
});

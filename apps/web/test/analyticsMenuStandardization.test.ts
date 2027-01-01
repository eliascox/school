import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildClassDemographics,
  buildGroupStreams,
  exportAnalyticsRowsToCsv,
  filterAnalyticsStudents,
  getDashboardClassOrder,
  resolveAvailableAnalyticsSessions,
} from '@/lib/dashboardAnalyticsUtils';
import { ADMIN_NAV_SECTIONS, isNavHrefActive } from '@/config/navigationConfig';
import type { Student } from '@/services/studentService';

const SRC_DIR = path.resolve(__dirname, '..', 'src');

function makeStudent(overrides: Partial<Student>): Student {
  return {
    id: overrides.id || 'ST-1',
    name: overrides.name || 'শিক্ষার্থী',
    roll: overrides.roll || '1',
    grade: overrides.grade || '6th',
    section: overrides.section || 'A',
    branch: overrides.branch || overrides.section || 'A',
    group: overrides.group || 'সাধারণ',
    gender: overrides.gender || 'পুরুষ',
    religion: overrides.religion || 'ইসলাম',
    guardian: overrides.guardian || 'অভিভাবক',
    mobile: overrides.mobile || '01700000000',
    session: overrides.session || '2026',
    status: overrides.status || 'active',
    ...overrides,
  };
}

describe('Analytics Menu, Submenus, Data Accuracy & Accessibility Standardization', () => {
  it('filters students accurately by session (ASCII/Bangla), TC exclusion, grade, section, and group', () => {
    const pool: Student[] = [
      makeStudent({ id: 'S1', session: '2026', grade: '6th', section: 'A', status: 'active' }),
      makeStudent({ id: 'S2', session: '২০২৬', grade: '6th', section: 'B', status: 'active' }),
      makeStudent({ id: 'S3', session: '2026', grade: '6th', section: 'A', status: 'tc_issued' }),
      makeStudent({ id: 'S4', session: '2027', grade: '7th', section: 'A', status: 'active' }),
      makeStudent({ id: 'S5', session: '2026', grade: '9th', group: 'বিজ্ঞান', status: 'active' }),
      makeStudent({ id: 'S6', session: '2026', grade: '9th', group: 'সাধারণ', status: 'active' }),
      makeStudent({ id: 'S7', session: '', grade: '6th', section: 'A', status: 'active' }),
    ];

    // Default excludes TC and filters to 2026 (including legacy untagged student when matching active session)
    const active2026 = filterAnalyticsStudents(pool, {
      session: '2026',
      activeSessionYear: '2026',
      includeTc: false,
    });
    expect(active2026.map((s) => s.id)).toEqual(['S1', 'S2', 'S5', 'S6', 'S7']);

    // Including TC brings S3 back
    const withTc = filterAnalyticsStudents(pool, {
      session: '2026',
      activeSessionYear: '2026',
      includeTc: true,
    });
    expect(withTc.map((s) => s.id)).toContain('S3');

    // Switching to 2027 shows only 2027 cohort (no untagged 2026 student leak)
    const only2027 = filterAnalyticsStudents(pool, {
      session: '2027',
      activeSessionYear: '2026',
      includeTc: false,
    });
    expect(only2027.map((s) => s.id)).toEqual(['S4']);

    // Grade + Section + Group filters
    const filtered9Sci = filterAnalyticsStudents(pool, {
      session: 'all',
      grade: '9th',
      group: 'science',
      includeTc: false,
    });
    expect(filtered9Sci.map((s) => s.id)).toEqual(['S5']);

    const sessions = resolveAvailableAnalyticsSessions(pool, '2026');
    expect(sessions).toContain('2026');
    expect(sessions).toContain('2027');
  });

  it('counts ALL religion buckets accurately without dropping Buddhist, Christian, Other, or Unspecified students', () => {
    const classOrder = getDashboardClassOrder('bn');
    const pool: Student[] = [
      makeStudent({ id: 'R1', grade: '6th', religion: 'ইসলাম' }),
      makeStudent({ id: 'R2', grade: '6th', religion: 'হিন্দু' }),
      makeStudent({ id: 'R3', grade: '6th', religion: 'বৌদ্ধ' }),
      makeStudent({ id: 'R4', grade: '6th', religion: 'খ্রিস্টান' }),
      makeStudent({ id: 'R5', grade: '6th', religion: 'অন্যান্য' }),
      makeStudent({ id: 'R6', grade: '6th', religion: '' }),
    ];

    const demo = buildClassDemographics(pool, classOrder);
    const c6 = demo.find((d) => d.gradeKey === '6th')!;
    expect(c6.total).toBe(6);
    expect(c6.muslim).toBe(1);
    expect(c6.hindu).toBe(1);
    expect(c6.buddhist).toBe(1);
    expect(c6.christian).toBe(1);
    expect(c6.other).toBe(1);
    expect(c6.unspecified).toBe(1);
    expect(
      c6.muslim + c6.hindu + c6.buddhist + c6.christian + c6.other + c6.unspecified,
    ).toBe(c6.total);
  });

  it('never leaks general or unassigned 9th/10th students into the Science group bucket', () => {
    const pool: Student[] = [
      makeStudent({ id: 'G1', grade: '9th', group: 'বিজ্ঞান', gender: 'পুরুষ' }),
      makeStudent({ id: 'G2', grade: '9th', group: 'মানবিক', gender: 'নারী' }),
      makeStudent({ id: 'G3', grade: '9th', group: 'ব্যবসায় শিক্ষা', gender: 'পুরুষ' }),
      makeStudent({ id: 'G4', grade: '9th', group: 'সাধারণ', gender: 'নারী' }),
      makeStudent({ id: 'G5', grade: '9th', group: '', gender: 'পুরুষ' }),
    ];

    const streams = buildGroupStreams(pool, 'bn');
    const c9 = streams.find((s) => s.gradeKey === '9th')!;
    expect(c9.scienceTotal).toBe(1);
    expect(c9.humanitiesTotal).toBe(1);
    expect(c9.commerceTotal).toBe(1);
    expect(c9.generalTotal).toBe(1);
    expect(c9.unassignedTotal).toBe(1);
    expect(c9.total).toBe(5);
  });

  it('exports analytics subject rows as UTF-8 BOM CSV with escaped quotes', () => {
    const csv = exportAnalyticsRowsToCsv([
      {
        gradeLabel: '৬ষ্ঠ',
        subjectName: 'বাংলা "১ম"',
        assessedCount: 50,
        passCount: 45,
        failCount: 5,
        passRate: 90,
        avgMarks: 72,
      },
    ]);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('"বাংলা ""১ম"""');
    expect(csv).toContain('90');
  });

  it('defines 4 analytics submenus in navigationConfig with active tab matching', () => {
    const overviewSection = ADMIN_NAV_SECTIONS.find((s) => s.id === 'overview')!;
    const analyticsItem = overviewSection.items.find((i) => i.id === 'analytics')!;
    expect(analyticsItem.subItems).toHaveLength(4);
    expect(analyticsItem.subItems?.map((s) => s.href)).toEqual([
      '/dashboard/analytics?tab=overview',
      '/dashboard/analytics?tab=performance',
      '/dashboard/analytics?tab=attendance',
      '/dashboard/analytics?tab=demographics',
    ]);

    expect(
      isNavHrefActive('/dashboard/analytics?tab=overview', '/dashboard/analytics/', new URLSearchParams()),
    ).toBe(true);
    expect(
      isNavHrefActive('/dashboard/analytics?tab=performance', '/dashboard/analytics/', new URLSearchParams('tab=performance')),
    ).toBe(true);
    expect(
      isNavHrefActive('/dashboard/analytics?tab=overview', '/dashboard/analytics/', new URLSearchParams('tab=attendance')),
    ).toBe(false);
  });

  it('uses school brand green (#0B5D3B/emerald) with zero indigo drift, accessible labels, and keyboard chart support', () => {
    const filesToCheck = [
      'app/dashboard/analytics/page.tsx',
      'components/dashboard/AnalyticsFilterBar.tsx',
      'components/dashboard/SubjectPerformanceHeatmap.tsx',
      'components/dashboard/MonthlyAttendanceChart.tsx',
      'components/dashboard/DemographicsDonutChart.tsx',
      'components/dashboard/ClassEnrollmentChart.tsx',
    ];

    for (const rel of filesToCheck) {
      const fullPath = path.join(SRC_DIR, rel);
      expect(fs.existsSync(fullPath)).toBe(true);
      const src = fs.readFileSync(fullPath, 'utf8');
      expect(src, `${rel} should not contain indigo-* classes`).not.toMatch(/\bindigo-\d+/);
    }

    const heatmapSrc = fs.readFileSync(
      path.join(SRC_DIR, 'components/dashboard/SubjectPerformanceHeatmap.tsx'),
      'utf8',
    );
    expect(heatmapSrc).toContain('htmlFor=');
    expect(heatmapSrc).toContain('table');
    expect(heatmapSrc).not.toContain('{cell.gradeLabel} শ্রেণি');

    const attChartSrc = fs.readFileSync(
      path.join(SRC_DIR, 'components/dashboard/MonthlyAttendanceChart.tsx'),
      'utf8',
    );
    expect(attChartSrc).toContain('tabIndex={0}');
    expect(attChartSrc).toContain('onFocus=');
    expect(attChartSrc).toContain('sr-only');

    const filterSrc = fs.readFileSync(
      path.join(SRC_DIR, 'components/dashboard/AnalyticsFilterBar.tsx'),
      'utf8',
    );
    expect(filterSrc).toContain('@container');
    expect(filterSrc).toContain('FormSelect');
    expect(filterSrc).toContain('FormInput');
  });
});

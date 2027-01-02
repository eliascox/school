import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildAnalyticsHubCsv,
  buildAnalyticsRedirectHref,
  buildAttendanceHeatmapAndChronicFlags,
  buildEarlyWarningItems,
  buildSubjectCohortMatrix,
  computeExamGradeDistributionSnapshot,
  computeFeeCollectionMetrics,
  formatBdtCurrency,
  formatDhakaDate,
  parseAnalyticsHubTab,
} from '@/lib/analyticsHubUtils';
import { getDashboardClassOrder } from '@/lib/dashboardAnalyticsUtils';
import { ADMIN_NAV_SECTIONS } from '@/config/navigationConfig';

const SRC_DIR = path.resolve(__dirname, '..', 'src');

function makeMemoryStorage(entries: Record<string, string>) {
  const keys = Object.keys(entries);
  return {
    get length() {
      return keys.length;
    },
    key(i: number) {
      return keys[i] ?? null;
    },
    getItem(k: string) {
      return entries[k] ?? null;
    },
  };
}

describe('Glance-to-Decision Dashboard & Unified 4-Tab Analytics Hub', () => {
  it('maps legacy analytics tabs and builds canonical #analytics-hub redirect URLs', () => {
    expect(parseAnalyticsHubTab(null)).toBe('overview');
    expect(parseAnalyticsHubTab('overview')).toBe('overview');
    expect(parseAnalyticsHubTab('performance')).toBe('subject');
    expect(parseAnalyticsHubTab('subject')).toBe('subject');
    expect(parseAnalyticsHubTab('attendance')).toBe('attendance');
    expect(parseAnalyticsHubTab('demographics')).toBe('streams');
    expect(parseAnalyticsHubTab('streams')).toBe('streams');

    expect(buildAnalyticsRedirectHref('performance')).toBe('/dashboard?analytics=subject#analytics-hub');
    expect(buildAnalyticsRedirectHref('demographics')).toBe('/dashboard?analytics=streams#analytics-hub');
    expect(buildAnalyticsRedirectHref(undefined)).toBe('/dashboard?analytics=overview#analytics-hub');
  });

  it('formats BDT currency with BD lakh-crore grouping and formats dates in Asia/Dhaka', () => {
    expect(formatBdtCurrency(2731500, 'en')).toBe('৳27,31,500');
    expect(formatBdtCurrency(2731500, 'bn')).toBe('৳২৭,৩১,৫০০');
    expect(formatBdtCurrency(0, 'en')).toBe('৳0');

    const dateEn = formatDhakaDate('2027-01-01T12:00:00Z', 'en');
    expect(dateEn).toContain('2027');
    const dateBn = formatDhakaDate('2027-01-01T12:00:00Z', 'bn');
    expect(dateBn.length).toBeGreaterThan(5);

    expect(computeFeeCollectionMetrics(25000, 75000)).toEqual({
      totalBilled: 100000,
      collectionRatePct: 25,
    });
  });

  it('computes Day×Class attendance heatmap and flags chronic absenteeism (>=10% or >=3 consecutive)', () => {
    const store = makeMemoryStorage({
      'sms_attendance_2027-01-01_9th-Science': JSON.stringify([
        { id: 'S1', name: 'রহিম', roll: '01', grade: '9th', branch: 'Science', mobile: '01711111111', status: 'Absent' },
        { id: 'S2', name: 'করিম', roll: '02', grade: '9th', branch: 'Science', mobile: '01722222222', status: 'Present' },
      ]),
      'sms_attendance_2027-01-02_9th-Science': JSON.stringify([
        { id: 'S1', name: 'রহিম', roll: '01', grade: '9th', branch: 'Science', mobile: '01711111111', status: 'Absent' },
        { id: 'S2', name: 'করিম', roll: '02', grade: '9th', branch: 'Science', mobile: '01722222222', status: 'Present' },
      ]),
      'sms_attendance_2027-01-03_9th-Science': JSON.stringify([
        { id: 'S1', name: 'রহিম', roll: '01', grade: '9th', branch: 'Science', mobile: '01711111111', status: 'Absent' },
        { id: 'S2', name: 'করিম', roll: '02', grade: '9th', branch: 'Science', mobile: '01722222222', status: 'Present' },
      ]),
    });

    const snap = buildAttendanceHeatmapAndChronicFlags({
      allowedStudentIds: new Set(['S1', 'S2']),
      dateRange: '7d',
      todayStr: '2027-01-03',
      storage: store,
    });

    expect(snap.dates).toEqual(['2027-01-01', '2027-01-02', '2027-01-03']);
    expect(snap.cellsByDateGrade['2027-01-03::9th'].rate).toBe(50);
    expect(snap.chronicAbsentees).toHaveLength(1);
    expect(snap.chronicAbsentees[0].studentId).toBe('S1');
    expect(snap.chronicAbsentees[0].maxConsecutiveAbsent).toBe(3);
    expect(snap.chronicAbsentees[0].absenceRatePct).toBe(100);
  });

  it('builds Class×Subject Cohort Matrix, Early-Warning signals, and UTF-8 BOM CSV exports', () => {
    const grades = getDashboardClassOrder('en');
    const matrix = buildSubjectCohortMatrix(
      [
        {
          gradeKey: '9th',
          gradeLabel: 'Class 9',
          subjectName: 'Physics',
          assessedCount: 40,
          passCount: 34,
          failCount: 6,
          passRate: 85,
          avgMarks: 71,
        },
      ],
      grades,
    );
    expect(matrix.subjects).toEqual(['Physics']);
    expect(matrix.lookup['9th::Physics'].passRate).toBe(85);

    const warnings = buildEarlyWarningItems({
      lang: 'bn',
      failedStudentsCount: 5,
      appearedCount: 50,
      lowAttendanceClasses: [{ gradeLabel: '৯ম শ্রেণি', rate: 72 }],
      chronicAbsentCount: 2,
      totalDue: 50000,
      studentsWithDueCount: 12,
    });
    expect(warnings.map((w) => w.id)).toEqual(['warn-fails', 'warn-chronic', 'warn-dues']);

    const exported = buildAnalyticsHubCsv({
      tab: 'subject',
      lang: 'bn',
      subjectRows: [matrix.lookup['9th::Physics']],
      attendanceItems: [],
      demographics: [],
      groupStats: [],
    });
    expect(exported.csv.startsWith('\uFEFF')).toBe(true);
    expect(exported.csv).toContain('"Physics"');
  });

  it('removes Analytics & Heatmap from Sidebar, reconciles 324 vs 326 student counts, and keeps clean redirects', () => {
    const overviewSection = ADMIN_NAV_SECTIONS.find((s) => s.id === 'overview')!;
    expect(overviewSection.items.find((i) => i.id === 'analytics')).toBeUndefined();

    const sidebar = fs.readFileSync(path.join(SRC_DIR, 'components/Sidebar.tsx'), 'utf8');
    expect(sidebar).toContain('studentService.getActiveStudents()');

    const dashboard = fs.readFileSync(path.join(SRC_DIR, 'app/dashboard/page.tsx'), 'utf8');
    expect(dashboard).not.toContain('openCommandPalette');
    expect(dashboard).not.toContain('border-t-[3px]');
    expect(dashboard).toContain('archivedOrTcCount');
    expect(dashboard).toContain('DashboardAnalyticsHub');
    expect(dashboard).toContain('handleScrollToAnalytics');

    const dashAnalytics = fs.readFileSync(path.join(SRC_DIR, 'app/dashboard/analytics/page.tsx'), 'utf8');
    expect(dashAnalytics).toContain('buildAnalyticsRedirectHref');

    const rootAnalytics = fs.readFileSync(path.join(SRC_DIR, 'app/analytics/page.tsx'), 'utf8');
    expect(rootAnalytics).toContain('buildAnalyticsRedirectHref');
  });

  it('completely removes all Ask AI files, imports, UI triggers, and dead CSS while keeping on-demand grade distribution', () => {
    expect(fs.existsSync(path.join(SRC_DIR, 'components/dashboard/AskSchoolAiDrawer.tsx'))).toBe(false);
    expect(fs.existsSync(path.join(SRC_DIR, 'lib/askSchoolReportAdapter.ts'))).toBe(false);

    const filesToCheck = [
      'app/dashboard/page.tsx',
      'components/dashboard/DashboardAnalyticsHub.tsx',
      'components/dashboard/GradeDistributionChart.tsx',
      'app/globals.css',
    ];
    for (const rel of filesToCheck) {
      const content = fs.readFileSync(path.join(SRC_DIR, rel), 'utf8');
      expect(content).not.toContain('AskSchoolAiDrawer');
      expect(content).not.toContain('askSchoolReportAdapter');
      expect(content).not.toContain('ask-ai-printing');
      expect(content).not.toContain('onOpenAskAi');
      expect(content).not.toContain('Ask AI');
    }

    const emptySnap = computeExamGradeDistributionSnapshot([], 'Barshik 2027');
    expect(emptySnap.examTitle).toBe('Barshik 2027');
    expect(emptySnap.appeared).toBe(0);
    expect(emptySnap.grades['A+']).toBe(0);
  });
});

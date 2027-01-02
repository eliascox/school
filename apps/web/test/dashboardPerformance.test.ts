import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const SRC_DIR = path.resolve(__dirname, '..', 'src');

describe('Dashboard Performance & Non-Blocking Paint Gate', () => {
  it('lazy-loads DashboardAnalyticsHub and contains zero Ask AI modules', () => {
    const dash = fs.readFileSync(path.join(SRC_DIR, 'app/dashboard/page.tsx'), 'utf8');
    expect(dash).toContain('dynamic(');
    expect(dash).toContain("import('@/components/dashboard/DashboardAnalyticsHub')");
    expect(dash).toContain('ssr: false');
    expect(dash).not.toContain('AskSchoolAiDrawer');
    expect(dash).not.toContain('askSchoolReportAdapter');
    expect(dash).not.toContain('getExamGradeDistributionSnapshot');
  });

  it('defers lightweight fee stats to idle time and runs grade distribution strictly on-demand', () => {
    const dash = fs.readFileSync(path.join(SRC_DIR, 'app/dashboard/page.tsx'), 'utf8');
    expect(dash).toContain('requestIdleCallback');
    expect(dash).toContain('scheduleDebouncedRefresh');
    expect(dash).not.toContain('computeExamGradeDistributionSnapshot');

    const hub = fs.readFileSync(
      path.join(SRC_DIR, 'components/dashboard/DashboardAnalyticsHub.tsx'),
      'utf8',
    );
    expect(hub).toContain('handleComputeGradeSnapshot');
    expect(hub).toContain('computeExamGradeDistributionSnapshot');
    expect(hub).toContain('gradeComputed');
  });

  it('uses single-pass today attendance scan and cv-auto for smooth 60fps scrolling', () => {
    const dash = fs.readFileSync(path.join(SRC_DIR, 'app/dashboard/page.tsx'), 'utf8');
    expect(dash).toContain('const todayAttKeys: string[] = [];');
    expect(dash).toContain('cv-auto');
  });
});

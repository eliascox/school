import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const SRC_DIR = path.resolve(__dirname, '..', 'src');

describe('Dashboard Performance & Non-Blocking Paint Gate', () => {
  it('lazy-loads AskSchoolAiDrawer and mounts it only when opened', () => {
    const dash = fs.readFileSync(path.join(SRC_DIR, 'app/dashboard/page.tsx'), 'utf8');
    expect(dash).toContain("dynamic(");
    expect(dash).toContain("import('@/components/dashboard/AskSchoolAiDrawer')");
    expect(dash).toContain('{ ssr: false }');
    expect(dash).toContain('{askAiOpen && (');
  });

  it('defers heavy grade snapshot and fee ledger stats to idle time with debounced refresh', () => {
    const dash = fs.readFileSync(path.join(SRC_DIR, 'app/dashboard/page.tsx'), 'utf8');
    expect(dash).toContain('requestIdleCallback');
    expect(dash).toContain("import('@/lib/askSchoolReportAdapter')");
    expect(dash).toContain('scheduleDebouncedRefresh');
    // Must not call synchronous getExamGradeDistributionSnapshot() inside render/useMemo
    expect(dash).not.toContain('return getExamGradeDistributionSnapshot()');
  });

  it('uses single-pass today attendance scan and cv-auto for smooth 60fps scrolling', () => {
    const dash = fs.readFileSync(path.join(SRC_DIR, 'app/dashboard/page.tsx'), 'utf8');
    expect(dash).toContain('const todayAttKeys: string[] = [];');
    expect(dash).toContain('cv-auto');
  });
});

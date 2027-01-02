import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const WEB_DIR = path.resolve(__dirname, '..');
const SRC_DIR = path.join(WEB_DIR, 'src');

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
    expect(hub).toContain('IntersectionObserver');
    expect(hub).toContain("dynamic(");
  });

  it('uses single-pass today attendance scan and cv-auto for smooth 60fps scrolling', () => {
    const dash = fs.readFileSync(path.join(SRC_DIR, 'app/dashboard/page.tsx'), 'utf8');
    expect(dash).toContain('const todayAttKeys: string[] = [];');
    expect(dash).toContain('cv-auto');
  });

  it('code-splits all heavy Finance tabs and debounces storage/subscription refreshes', () => {
    const fin = fs.readFileSync(path.join(SRC_DIR, 'app/dashboard/finance/page.tsx'), 'utf8');
    expect(fin).toContain('dynamic(');
    expect(fin).toContain("import('@/components/finance/PayrollAndExpensesTabs')");
    expect(fin).toContain("import('@/components/finance/CashBankAndWaiversTabs')");
    expect(fin).toContain("import('@/components/finance/FinanceReportsTab')");
    expect(fin).toContain("import('@/components/finance/FinanceModalsAndPrints')");
    expect(fin).toContain('scheduleLoadAllData');
    expect(fin).toContain('(showVoucherModal || isPrintModalOpen) && (');
  });

  it('lazy-loads CommandPalette in shell, optimizes lucide-react imports, and eliminates empty-queue polling', () => {
    const layout = fs.readFileSync(path.join(SRC_DIR, 'app/dashboard/layout.tsx'), 'utf8');
    expect(layout).toContain('CommandPaletteLauncher');
    expect(layout).not.toContain("import CommandPalette from '@/components/CommandPalette'");

    const header = fs.readFileSync(path.join(SRC_DIR, 'components/Header.tsx'), 'utf8');
    expect(header).toContain("from '@/lib/commandPaletteEvents'");

    const nextCfg = fs.readFileSync(path.join(WEB_DIR, 'next.config.ts'), 'utf8');
    expect(nextCfg).toContain("optimizePackageImports: ['lucide-react']");
    expect(nextCfg).toContain('compress: true');

    const syncQueue = fs.readFileSync(path.join(SRC_DIR, 'services/syncQueueService.ts'), 'utf8');
    expect(syncQueue).toContain('if (!hasCentralApi && pendingCount === 0)');

    const bootstrap = fs.readFileSync(
      path.join(SRC_DIR, 'lib/apiHandlers/workspaceBootstrapHandler.ts'),
      'utf8',
    );
    // Single parallel wave with warmCacheOpts on role-scoped collections too
    expect(bootstrap).toContain("listFirestoreCollectionAdmin('payroll_records', warmCacheOpts)");
    expect(bootstrap).not.toContain('// Wave 2:');
  });
});

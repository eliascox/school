import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const SRC_DIR = path.resolve(__dirname, '..', 'src');

describe('Enterprise UI-Design & Webdesign-Review Standards (Landing Page & Dashboard)', () => {
  it('defines semantic brand & spacing design tokens and balanced heading typography in globals.css', () => {
    const css = fs.readFileSync(path.join(SRC_DIR, 'app', 'globals.css'), 'utf8');
    expect(css).toContain('--brand-primary:');
    expect(css).toContain('--brand-accent:');
    expect(css).toContain('--spacing-section-desktop:');
    expect(css).toContain('text-wrap: balance');
  });

  it('delivers all 5 above-the-fold conversion elements and 44x44px touch targets in PublicHero, PublicNoticeTicker, and PublicFooter', () => {
    const hero = fs.readFileSync(path.join(SRC_DIR, 'components', 'public', 'PublicHero.tsx'), 'utf8');
    expect(hero).toContain('<h1');
    expect(hero).toContain("'/admission'");
    expect(hero).toContain('অনলাইন ভর্তি আবেদন করুন');
    expect(hero).toContain("'/result'");
    expect(hero).toContain('primaryCta');
    expect(hero).toContain('EIIN');
    expect(hero).not.toContain('min-h-[36px]');
    expect(hero).not.toContain('min-w-[32px]');

    const ticker = fs.readFileSync(
      path.join(SRC_DIR, 'components', 'public', 'PublicNoticeTicker.tsx'),
      'utf8'
    );
    expect(ticker).not.toContain('min-h-[36px]');
    expect(ticker).toContain('min-h-[44px]');

    const footer = fs.readFileSync(
      path.join(SRC_DIR, 'components', 'public', 'PublicFooter.tsx'),
      'utf8'
    );
    expect(footer).not.toContain('min-h-[40px]');
    expect(footer).toContain('min-h-[44px]');
  });

  it('enforces single visible h1 across dashboard shell (Header owns h1, Sidebar uses non-h1 brand label) and 44px mobile touch targets', () => {
    const sidebar = fs.readFileSync(path.join(SRC_DIR, 'components', 'Sidebar.tsx'), 'utf8');
    expect(sidebar).not.toContain('<h1');
    expect(sidebar).toContain('#0B5D3B');

    const header = fs.readFileSync(path.join(SRC_DIR, 'components', 'Header.tsx'), 'utf8');
    expect(header).toContain('<h1');
    expect(header).toContain('min-w-[44px] min-h-[44px]');
    expect(header).toContain('#0B5D3B');

    const layout = fs.readFileSync(path.join(SRC_DIR, 'app', 'dashboard', 'layout.tsx'), 'utf8');
    expect(layout).toContain('min-h-[44px]');
    expect(layout).toContain('aria-current=');
    expect(layout).toContain('#0B5D3B');
  });

  it('delivers a clean Executive Overview without BANBEIS/button clutter, integrates unified Analytics Hub, and keeps 60-30-10 brand hierarchy', () => {
    const dashboard = fs.readFileSync(path.join(SRC_DIR, 'app', 'dashboard', 'page.tsx'), 'utf8');
    expect(dashboard).toContain('DashboardAnalyticsHub');
    expect(dashboard).toContain('tabular-nums');
    expect(dashboard).toContain('#0B5D3B');
    expect(dashboard).toContain('min-h-[44px]');
    expect(dashboard).not.toContain('ExecutiveExportBar');
    expect(dashboard).not.toContain('BANBEIS');
    expect(dashboard).not.toContain('role="tablist"');

    // Only one h1 in dashboard/page.tsx (the institutional title)
    const h1Matches = dashboard.match(/<h1\b/g) || [];
    expect(h1Matches.length).toBeLessThanOrEqual(1);

    const analyticsHub = fs.readFileSync(
      path.join(SRC_DIR, 'components', 'dashboard', 'DashboardAnalyticsHub.tsx'),
      'utf8'
    );
    expect(analyticsHub).toContain('SubjectPerformanceHeatmap');
    expect(analyticsHub).toContain('MonthlyAttendanceChart');
    expect(analyticsHub).toContain('DemographicsDonutChart');
    expect(analyticsHub).toContain('ClassEnrollmentChart');

    const quickActions = fs.readFileSync(
      path.join(SRC_DIR, 'components', 'dashboard', 'QuickActionHub.tsx'),
      'utf8'
    );
    expect(quickActions).toContain('#0B5D3B');
    expect(quickActions).not.toContain('hover:border-indigo-300');
  });
});

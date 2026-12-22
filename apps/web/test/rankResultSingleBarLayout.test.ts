import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const webRoot = path.resolve(__dirname, '..');
const read = (relPath: string) => fs.readFileSync(path.join(webRoot, relPath), 'utf8');

describe('rank-result single-bar command dock & 3-tab settings consolidation', () => {
  const dockSrc = read('src/components/exam/RankResultTopCommandDock.tsx');
  const popoverSrc = read('src/components/exam/RankResultSettingsPopover.tsx');
  const pageSrc = read('src/app/dashboard/exam/rank-result/page.tsx');

  it('uses a single h-14 sticky bar with overflow isolated away from the settings popover slot', () => {
    expect(dockSrc).toContain('sticky top-0 z-30 h-14');
    expect(dockSrc).toContain('@container');
    expect(dockSrc).toContain('overflow-x-auto no-scrollbar');
    expect(dockSrc).toContain('{settingsSlot}');
    expect(dockSrc).not.toContain('TIER A:');
    expect(dockSrc).not.toContain('TIER B:');
    expect(dockSrc).not.toContain('ROW 1:');
    expect(dockSrc).not.toContain('শ্রেণিভিত্তিক ফলাফল প্রকাশ ও অনুমোদিত বিষয় চিত্র:');
  });

  it('consolidates rules, print/layout, and portal/export tools into 3 accessible tabs', () => {
    expect(popoverSrc).toContain('role="dialog"');
    expect(popoverSrc).toContain('role="tablist"');
    expect(popoverSrc).toContain("id: 'rules', label: 'র‍্যাংক ও প্রকাশ'");
    expect(popoverSrc).toContain("id: 'print', label: 'প্রিন্ট ও লেআউট'");
    expect(popoverSrc).toContain("id: 'tools', label: 'পোর্টাল ও টুলস'");

    // Critical publish, rule, export, and portal controls must remain wired
    expect(popoverSrc).toContain('শ্রেণিভিত্তিক প্রকাশ চিত্র');
    expect(popoverSrc).toContain('র‍্যাংক প্রস্তুত');
    expect(popoverSrc).toContain('জেনারেট ও পাবলিশ');
    expect(popoverSrc).toContain('অনলাইন অফিশিয়াল মার্কশিট');
    expect(popoverSrc).toContain('Excel (.xlsx) ডাউনলোড');
    expect(popoverSrc).toContain('ফাঁকা স্কুল প্যাড প্রিন্ট');
    expect(popoverSrc).toContain('কাস্টম ফেল:');
    expect(popoverSrc).toContain('বিস্তারিত চিপ');
    expect(popoverSrc).toContain("e.key === 'Escape'");
  });

  it('removes the duplicate h-13 action bar in page.tsx while preserving readiness blocker alerts', () => {
    expect(pageSrc).not.toContain('SLIM STICKY WORKSPACE ACTION BAR (h-13');
    expect(pageSrc).toContain('<RankResultTopCommandDock');
    expect(pageSrc).toContain('<RankResultSettingsPopover');
    expect(pageSrc).toContain('<ExamReadinessAlertBanner');
    expect(pageSrc).toContain('classReadinessReport.hasMissing || schoolReadinessReport.hasMissing');
  });
});

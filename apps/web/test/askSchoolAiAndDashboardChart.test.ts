import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildReportCsvContent,
  getQuickPromptChips,
  runAskSchoolReport,
} from '@/lib/askSchoolReportAdapter';

const SRC_DIR = path.resolve(__dirname, '..', 'src');

describe('Ask SchoolPro AI Report Chat & Interactive Grade Distribution Chart', () => {
  it('provides bilingual quick prompt suggestion chips', () => {
    const bn = getQuickPromptChips('bn');
    const en = getQuickPromptChips('en');
    expect(bn.length).toBeGreaterThanOrEqual(5);
    expect(en.length).toBeGreaterThanOrEqual(5);
    expect(bn.some((p) => p.includes('অনুপস্থিত'))).toBe(true);
    expect(en.some((p) => p.toLowerCase().includes('absent'))).toBe(true);
  });

  it('returns honest local_school_db structured reports with trace steps and zero fake AI claims', async () => {
    const absentBn = await runAskSchoolReport('আজকের অনুপস্থিত শিক্ষার্থী কারা?', { lang: 'bn' });
    expect(absentBn.source).toBe('local_school_db');
    expect(absentBn.sourceLabel).toContain('Local Report Engine');
    expect(absentBn.traceSteps.length).toBeGreaterThan(0);

    const failClass9 = await runAskSchoolReport('Class 9 Science fail list', { lang: 'en' });
    expect(failClass9.source).toBe('local_school_db');
    expect(failClass9.title).toContain('Class 9');

    const feeDue = await runAskSchoolReport('বকেয়া ফি সারসংক্ষেপ', { lang: 'bn' });
    expect(feeDue.source).toBe('local_school_db');
    expect(feeDue.metrics?.length).toBe(3);

    const gradeDist = await runAskSchoolReport('Show grade distribution', { lang: 'en' });
    expect(gradeDist.table?.columns).toEqual(['Grade', 'Students', 'Share %']);
  });

  it('builds Excel-friendly UTF-8 BOM CSV with proper escaping', () => {
    const csv = buildReportCsvContent({
      columns: ['নাম', 'মন্তব্য'],
      rows: [['করিম', 'রোল "০১"']],
      csvFilename: 'test.csv',
    });
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('"নাম","মন্তব্য"');
    expect(csv).toContain('"রোল ""০১"""');
  });

  it('enforces clean brand green, zero emojis, zero indigo-*, and WCAG dialog/tooltip/print wiring', () => {
    const files = [
      'components/dashboard/AskSchoolAiDrawer.tsx',
      'components/dashboard/GradeDistributionChart.tsx',
      'components/dashboard/AttendanceTrendChart.tsx',
      'app/dashboard/page.tsx',
    ];
    for (const rel of files) {
      const src = fs.readFileSync(path.join(SRC_DIR, rel), 'utf8');
      expect(src.match(/\bindigo-\d+/g) || [], `${rel} indigo`).toHaveLength(0);
      expect(src.match(/text-\[(?:8|9|10|10\.5)(?:\.\d+)?px\]/g) || [], `${rel} <11px`).toHaveLength(0);
      expect(src, `${rel} emoji`).not.toMatch(/[📸📷🚀🔔✨🎉🏆]/u);
    }

    const drawer = fs.readFileSync(path.join(SRC_DIR, 'components/dashboard/AskSchoolAiDrawer.tsx'), 'utf8');
    expect(drawer).toContain('role="dialog"');
    expect(drawer).toContain('aria-modal="true"');
    expect(drawer).toContain('Escape');
    expect(drawer).toContain('Stop');
    expect(drawer).toContain('Retry');
    expect(drawer).toContain('downloadReportCsv');
    expect(drawer).toContain('ask-ai-print-target');

    const css = fs.readFileSync(path.join(SRC_DIR, 'app/globals.css'), 'utf8');
    expect(css).toContain('ask-ai-printing');
    expect(css).toContain('table-header-group');
  });
});

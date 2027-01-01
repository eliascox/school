import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const SRC_DIR = path.resolve(__dirname, '..', 'src');

const STUDENTS_MENU_FILES = [
  'app/dashboard/students/page.tsx',
  'app/dashboard/admission/page.tsx',
  'app/dashboard/students/bulk-import/page.tsx',
  'app/dashboard/academic/promotion/page.tsx',
  'app/dashboard/alumni/page.tsx',
  'app/admission/page.tsx',
  'app/join/page.tsx',
  'components/students/StudentDirectoryTable.tsx',
  'components/students/StudentEditFormView.tsx',
  'components/students/StudentModals.tsx',
  'components/students/StudentTcModal.tsx',
  'components/students/StudentUidBackfillModal.tsx',
  'components/students/StudentTableCustomizerRail.tsx',
  'components/students/StudentPrintControlRail.tsx',
  'components/students/IdCardControlRail.tsx',
  'components/students/IdCardCustomTemplateModal.tsx',
  'components/StudentBulkImportPanel.tsx',
  'components/AddressFieldsGroup.tsx',
  'components/student-portal/StudentPortalLoginCard.tsx',
];

describe('Students Menu Submenus Forms Standardization & WCAG 2.1 AA Gate', () => {
  it('eliminates all indigo-* brand drift across all 19 Students menu form files', () => {
    for (const rel of STUDENTS_MENU_FILES) {
      const fullPath = path.join(SRC_DIR, rel);
      const src = fs.readFileSync(fullPath, 'utf8');
      expect(src, `${rel} should not contain indigo-* classes`).not.toMatch(/\bindigo-\d+/);
    }
  });

  it('upgrades tiny screen-form text-[10px]/text-[10.5px] labels to readable >= 11px', () => {
    for (const rel of STUDENTS_MENU_FILES) {
      const fullPath = path.join(SRC_DIR, rel);
      const src = fs.readFileSync(fullPath, 'utf8');
      expect(src, `${rel} should not contain text-[10px] or text-[10.5px]`).not.toMatch(
        /text-\[10(?:\.5)?px\]/,
      );
    }
  });

  it('wires full htmlFor label bindings, brand focus rings, and mobile inputMode on /join QR form', () => {
    const src = fs.readFileSync(path.join(SRC_DIR, 'app/join/page.tsx'), 'utf8');
    const labels = (src.match(/<label\b/g) || []).length;
    const htmlFor = (src.match(/htmlFor=/g) || []).length;
    expect(htmlFor).toBeGreaterThanOrEqual(labels);
    expect(src).toMatch(/inputMode="tel"|inputMode="numeric"/);
    expect(src).toMatch(/form-input|form-select|focus:border-\[#0B5D3B\]/);
  });

  it('wires full htmlFor label bindings and autoComplete on StudentPortalLoginCard', () => {
    const src = fs.readFileSync(
      path.join(SRC_DIR, 'components/student-portal/StudentPortalLoginCard.tsx'),
      'utf8',
    );
    const labels = (src.match(/<label\b/g) || []).length;
    const htmlFor = (src.match(/htmlFor=/g) || []).length;
    expect(htmlFor).toBeGreaterThanOrEqual(labels);
    expect(src).toContain('autoComplete=');
  });

  it('makes StudentTcModal WCAG 2.1 AA accessible with useAccessibleModal, role=dialog, and aria-modal', () => {
    const src = fs.readFileSync(
      path.join(SRC_DIR, 'components/students/StudentTcModal.tsx'),
      'utf8',
    );
    expect(src).toContain('useAccessibleModal');
    expect(src).toContain('role="dialog"');
    expect(src).toContain('aria-modal="true"');
    expect(src).toContain('aria-labelledby=');
  });

  it('ensures IdCardControlRail, IdCardCustomTemplateModal, and StudentPrintControlRail bind labels cleanly', () => {
    for (const rel of [
      'components/students/IdCardControlRail.tsx',
      'components/students/IdCardCustomTemplateModal.tsx',
      'components/students/StudentPrintControlRail.tsx',
    ]) {
      const src = fs.readFileSync(path.join(SRC_DIR, rel), 'utf8');
      const labels = (src.match(/<label\b/g) || []).length;
      const htmlFor = (src.match(/htmlFor=/g) || []).length;
      expect(htmlFor, `${rel} htmlFor coverage`).toBeGreaterThanOrEqual(labels - 1);
    }
  });
});

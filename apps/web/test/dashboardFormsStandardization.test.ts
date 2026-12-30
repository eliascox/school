import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const SRC_DIR = path.resolve(__dirname, '..', 'src');

function walkTsx(dir: string, acc: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkTsx(full, acc);
    else if (entry.name.endsWith('.tsx')) acc.push(full);
  }
  return acc;
}

describe('Dashboard Submenu Forms Standardization & WCAG 2.1 AA Gate', () => {
  it('defines unified Tailwind v4 brand form tokens, custom select chevron, and :user-invalid / aria-invalid rules in globals.css', () => {
    const css = fs.readFileSync(path.join(SRC_DIR, 'app', 'globals.css'), 'utf8');
    expect(css).toContain('.form-input');
    expect(css).toContain('.form-select');
    expect(css).toContain('.form-textarea');
    expect(css).toContain('.form-label');
    expect(css).toContain('.form-error');
    expect(css).toContain('.form-btn-primary');
    expect(css).toContain('.dashboard-forms-scope');
    expect(css).toContain(':user-invalid');
    expect(css).toContain('aria-invalid="true"');
    expect(css).toContain('#0B5D3B');
    expect(css).toContain('#34d399');
  });

  it('exports reusable accessible FormControls primitives with automatic useId() label binding and useAccessibleModal shell', () => {
    const controls = fs.readFileSync(
      path.join(SRC_DIR, 'components', 'ui', 'FormControls.tsx'),
      'utf8'
    );
    expect(controls).toContain('export function FormSection');
    expect(controls).toContain('export function FormGrid');
    expect(controls).toContain('export function FormField');
    expect(controls).toContain('export const FormInput');
    expect(controls).toContain('export const FormSelect');
    expect(controls).toContain('export const FormTextarea');
    expect(controls).toContain('export function FormActionBar');
    expect(controls).toContain('export function FormModalShell');
    expect(controls).toContain('useId()');
    expect(controls).toContain('aria-invalid');
    expect(controls).toContain('aria-describedby');
    expect(controls).toContain('useAccessibleModal');
  });

  it('applies dashboard-forms-scope inside dashboard/layout.tsx and upgrades settingsShared FormInput with real htmlFor binding', () => {
    const layout = fs.readFileSync(
      path.join(SRC_DIR, 'app', 'dashboard', 'layout.tsx'),
      'utf8'
    );
    expect(layout).toContain('dashboard-forms-scope');

    const settingsShared = fs.readFileSync(
      path.join(SRC_DIR, 'components', 'settings', 'settingsShared.tsx'),
      'utf8'
    );
    expect(settingsShared).toContain('useId()');
    expect(settingsShared).toContain('htmlFor={inputId}');
    expect(settingsShared).toContain('className={`form-input');
  });

  it('maintains zero duplicate generated df-* IDs and >= 68% label-to-input htmlFor coverage across dashboard forms', () => {
    const excludeRe = /[\\/](public|mobile-app|student-portal|teacher-portal)[\\/]/;
    const files = [
      ...walkTsx(path.join(SRC_DIR, 'app', 'dashboard')),
      ...walkTsx(path.join(SRC_DIR, 'components')),
    ].filter((f) => !excludeRe.test(f));

    const seenIds = new Set<string>();
    const duplicates: string[] = [];
    let labels = 0;
    let htmlFor = 0;

    for (const file of files) {
      const src = fs.readFileSync(file, 'utf8');
      if (!/<(input|select|textarea)\b/.test(src)) continue;
      labels += (src.match(/<label\b/g) || []).length;
      htmlFor += (src.match(/htmlFor=/g) || []).length;
      for (const m of src.matchAll(/\bid="(df-[^"]+)"/g)) {
        if (seenIds.has(m[1])) duplicates.push(m[1]);
        seenIds.add(m[1]);
      }
    }

    expect(duplicates).toEqual([]);
    expect(seenIds.size).toBeGreaterThan(450);
    expect(htmlFor / labels).toBeGreaterThanOrEqual(0.68);
  });

  it('aligns StudentEditFormView with school brand green (#0B5D3B) and sticky FormActionBar styling', () => {
    const src = fs.readFileSync(
      path.join(SRC_DIR, 'components', 'students', 'StudentEditFormView.tsx'),
      'utf8'
    );
    expect(src).toContain('form-btn-primary');
    expect(src).toContain('#0B5D3B');
    expect(src).not.toContain('focus:ring-indigo-500');
    expect(src).not.toContain('bg-indigo-600');
  });
});

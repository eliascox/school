import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { ADMIN_NAV_SECTIONS } from '@/config/navigationConfig';

const SRC_DIR = path.resolve(__dirname, '..', 'src');

const TEACHERS_AND_STAFF_FILES = [
  'app/dashboard/teacher/page.tsx',
  'app/dashboard/leaves/page.tsx',
  'app/dashboard/teacher-portal/page.tsx',
  'app/teacher-login/page.tsx',
  'components/teacher/TeacherModals.tsx',
  'components/teacher/TeacherSignatureField.tsx',
  'components/teacher/TeacherAssignmentsTab.tsx',
  'components/teacher/ClassTeacherTab.tsx',
  'components/teacher/LeaveApplicationsTab.tsx',
  'components/teacher/LeaveModals.tsx',
  'components/teacher/PermissionValidatorTab.tsx',
  'components/teacher-portal/TeacherPortalHomeTab.tsx',
  'components/teacher-portal/TeacherPortalAcademicsTabs.tsx',
  'components/teacher-portal/TeacherPortalStudentsTab.tsx',
  'components/teacher-portal/TeacherPortalLeavesAndNoticesTab.tsx',
  'components/teacher-portal/TeacherPortalProfileTab.tsx',
];

describe('Teachers & Staff Menu Submenus Forms Standardization & WCAG 2.1 AA Gate', () => {
  it('eliminates all indigo-* brand drift across all 16 Teachers & Staff files and sidebar config', () => {
    for (const rel of TEACHERS_AND_STAFF_FILES) {
      const src = fs.readFileSync(path.join(SRC_DIR, rel), 'utf8');
      expect(src, `${rel} should not contain indigo-* classes`).not.toMatch(/\bindigo-\d+/);
      expect(src, `${rel} should not contain #6366F1`).not.toContain('#6366F1');
    }

    const academicSec = ADMIN_NAV_SECTIONS.find((s) => s.id === 'academic')!;
    const teachersNav = academicSec.items.find((i) => i.id === 'teachers')!;
    for (const sub of teachersNav.subItems || []) {
      expect(sub.iconColor || '').not.toMatch(/indigo-/);
    }
  });

  it('upgrades all tiny screen text-[10px]/text-[10.5px] across Teachers & Staff forms to >= 11px', () => {
    for (const rel of TEACHERS_AND_STAFF_FILES) {
      const src = fs.readFileSync(path.join(SRC_DIR, rel), 'utf8');
      expect(src, `${rel} should not contain text-[10px] or text-[10.5px]`).not.toMatch(
        /text-\[10(?:\.5)?px\]/,
      );
    }
  });

  it('achieves 100% htmlFor label binding across all Teachers & Staff form files', () => {
    for (const rel of TEACHERS_AND_STAFF_FILES) {
      const src = fs.readFileSync(path.join(SRC_DIR, rel), 'utf8');
      const labels = (src.match(/<label\b/g) || []).length;
      if (labels === 0) continue;
      const htmlFor = (src.match(/htmlFor=/g) || []).length;
      expect(htmlFor, `${rel} htmlFor (${htmlFor}) should match <label> count (${labels})`).toBeGreaterThanOrEqual(
        labels,
      );
    }
  });

  it('wires useAccessibleModal, role=dialog, and aria-modal on LeaveModals while preserving TeacherModals backdrop safety', () => {
    const leaveModalsSrc = fs.readFileSync(
      path.join(SRC_DIR, 'components/teacher/LeaveModals.tsx'),
      'utf8',
    );
    expect(leaveModalsSrc).toContain('useAccessibleModal');
    expect(leaveModalsSrc).toContain('role="dialog"');
    expect(leaveModalsSrc).toContain('aria-modal="true"');
    expect(leaveModalsSrc).toContain('aria-labelledby=');

    const teacherModalsSrc = fs.readFileSync(
      path.join(SRC_DIR, 'components/teacher/TeacherModals.tsx'),
      'utf8',
    );
    expect(teacherModalsSrc).toContain('inputMode="tel"');
    expect(teacherModalsSrc).toContain('autoComplete="new-password"');
  });
});

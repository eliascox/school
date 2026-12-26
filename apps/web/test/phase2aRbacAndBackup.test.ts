import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ROLE_PERMISSIONS,
  getEffectivePermissions,
  hasGranularPermission,
  normalizePermissionList,
  TOTAL_PERMISSION_COUNT,
} from '@/lib/granularRbac';
import {
  buildBackupManifest,
  validateSchoolBackupSnapshot,
} from '@/lib/backupVerificationUtils';

describe('Phase 2A Granular RBAC Matrix', () => {
  it('always grants super_admin every permission regardless of custom array', () => {
    expect(TOTAL_PERMISSION_COUNT).toBeGreaterThanOrEqual(31);
    expect(hasGranularPermission('super_admin', [], 'users_manage')).toBe(true);
    expect(hasGranularPermission('super_admin', [], 'online_publish')).toBe(true);
    expect(getEffectivePermissions('super_admin', []).length).toBe(TOTAL_PERMISSION_COUNT);
  });

  it('falls back safely to default role preset when custom permissions are absent', () => {
    expect(hasGranularPermission('admin', undefined, 'students_edit')).toBe(true);
    expect(hasGranularPermission('admin', undefined, 'users_manage')).toBe(false);
    expect(hasGranularPermission('teacher', undefined, 'exam_mark_input')).toBe(true);
    expect(hasGranularPermission('teacher', undefined, 'online_publish')).toBe(false);
    expect(DEFAULT_ROLE_PERMISSIONS.accounts).toContain('dashboard_view');
  });

  it('enforces explicit custom permissions and strips unknown keys', () => {
    const cleaned = normalizePermissionList(['exam_mark_input', 'FAKE_PERM', 'exam_mark_input']);
    expect(cleaned).toEqual(['exam_mark_input']);
    expect(hasGranularPermission('admin', cleaned, 'exam_mark_input')).toBe(true);
    expect(hasGranularPermission('admin', cleaned, 'online_publish')).toBe(false);
    expect(hasGranularPermission('admin', cleaned, 'students_delete')).toBe(false);
  });
});

describe('Phase 2A Backup Manifest & Dry-Run Verification', () => {
  it('builds deterministic manifest and validates schoolpro_v2 backup cleanly', () => {
    const snapshot = {
      sms_students: [{ id: '1' }, { id: '2' }],
      sms_teachers: [{ id: 't1' }],
      sms_settings: { schoolName: 'Baraitali High School' },
    };
    const manifest = buildBackupManifest(snapshot, '2.0');
    expect(manifest.totalCollections).toBe(3);
    expect(manifest.totalRecords).toBe(4);
    expect(manifest.checksum).toHaveLength(8);

    const report = validateSchoolBackupSnapshot({
      format: 'schoolpro_backup_v2',
      createdAt: manifest.createdAt,
      data: snapshot,
    });
    expect(report.valid).toBe(true);
    expect(report.formatDetected).toBe('schoolpro_v2');
    expect(report.errors).toEqual([]);
    expect(report.checksum).toBe(manifest.checksum);
  });

  it('detects corrupt, empty, or unknown backup files without throwing', () => {
    expect(validateSchoolBackupSnapshot(null).valid).toBe(false);
    expect(validateSchoolBackupSnapshot({ data: {} }).valid).toBe(false);
    expect(validateSchoolBackupSnapshot({ foo: [] }).valid).toBe(false);

    const noStudents = validateSchoolBackupSnapshot({
      sms_notices: [{ id: 'n1' }],
    });
    expect(noStudents.warnings.length).toBeGreaterThan(0);
  });
});

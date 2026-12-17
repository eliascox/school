import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const MIGRATION_PATH = path.resolve(
  __dirname,
  '../../../supabase/migrations/20261217000001_initial_school_schema.sql'
);

const REQUIRED_TABLES = [
  'settings',
  'landing_page',
  'students',
  'teachers',
  'staff_accounts',
  'classes',
  'notices',
  'exam_setup',
  'curriculum_subjects',
  'academic_data',
  'exam_marks',
  'attendance_records',
  'certificates',
  'online_applications',
  'result_views',
  'sms_logs',
  'audit_logs',
  'sms_gateway',
  'otp_challenges',
  'workspace_config',
  'fee_invoices',
  'fee_ledgers',
  'payroll_records',
  'expense_records',
  'ledger_records',
  'stipend_students',
  'fee_payment_transactions',
  'teacher_leaves',
  'ssc_testimonials',
  'class_routines',
  'routine_substitutions',
  'exam_seat_plans',
  'homework_assignments',
  'library_books',
  'library_loans',
  'transport_routes',
  'hostel_allocations',
  'alumni_archive',
  'fcm_tokens',
  'system_health',
] as const;

describe('Supabase PostgreSQL Migration & 4-Role RLS Invariants', () => {
  it('defines all 40 school tables with RLS enabled on every public table', () => {
    expect(fs.existsSync(MIGRATION_PATH)).toBe(true);
    const sql = fs.readFileSync(MIGRATION_PATH, 'utf8');

    for (const table of REQUIRED_TABLES) {
      expect(sql).toMatch(new RegExp(`create\\s+table\\s+if\\s+not\\s+exists\\s+public\\.${table}\\b`, 'i'));
      expect(sql).toMatch(
        new RegExp(`alter\\s+table\\s+public\\.${table}\\s+enable\\s+row\\s+level\\s+security\\s*;`, 'i')
      );
    }
  });

  it('enforces Supabase security rules: app_metadata only, no auth.role(), select-wrapped RLS, and storage upsert policies', () => {
    const sql = fs.readFileSync(MIGRATION_PATH, 'utf8');

    // Never authorize from user-editable user_metadata
    expect(sql).not.toMatch(/user_metadata|raw_user_meta_data/i);
    expect(sql).toMatch(/app_metadata/i);

    // Never use deprecated auth.role()
    expect(sql).not.toMatch(/auth\.role\s*\(/i);

    // Indexed columns for instant /result, /admission, and /verify lookups
    expect(sql).toMatch(/idx_students_grade_group_roll/i);
    expect(sql).toMatch(/idx_exam_marks_grade_scope/i);
    expect(sql).toMatch(/idx_online_apps_app_id/i);
    expect(sql).toMatch(/idx_online_apps_mobile/i);
    expect(sql).toMatch(/idx_certificates_verification_code/i);

    // Storage bucket + INSERT/SELECT/UPDATE policies for upsert support
    expect(sql).toMatch(/school-assets/);
    expect(sql).toMatch(/on\s+storage\.objects\s+for\s+select/i);
    expect(sql).toMatch(/on\s+storage\.objects\s+for\s+insert/i);
    expect(sql).toMatch(/on\s+storage\.objects\s+for\s+update/i);

    // Atomic server RPCs locked down from public/anon/authenticated direct execution
    expect(sql).toMatch(/increment_result_view_counters/i);
    expect(sql).toMatch(/get_public_student_counts/i);
    expect(sql).toMatch(/revoke\s+execute\s+on\s+function\s+public\.increment_result_view_counters/i);
  });
});

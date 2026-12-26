-- =============================================================================
-- Phase 2A Additive SQL Migration (Result-Freeze Safe, 100% Idempotent)
-- Safe to run multiple times in Supabase SQL Editor.
-- Does NOT modify, drop, or lock `exam_marks`, `exam_setup`, or `students`.
-- =============================================================================

-- 1. Granular Bilingual RBAC Permissions per Staff Account
CREATE TABLE IF NOT EXISTS public.user_permissions (
  staff_id TEXT NOT NULL,
  permission_key TEXT NOT NULL,
  granted_by TEXT DEFAULT 'super_admin',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (staff_id, permission_key)
);

CREATE INDEX IF NOT EXISTS idx_user_permissions_staff_id
  ON public.user_permissions (staff_id);

ALTER TABLE public.user_permissions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS user_permissions_service_role_all ON public.user_permissions;
CREATE POLICY user_permissions_service_role_all
  ON public.user_permissions
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- 2. Multi-Session Student Enrollment History (Schema Ready for 2025 / 2026 / 2027)
-- Additive table: does NOT alter existing `public.students`.
CREATE TABLE IF NOT EXISTS public.student_enrollments (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL,
  session_year TEXT NOT NULL,
  grade_key TEXT NOT NULL,
  section_norm TEXT NOT NULL DEFAULT 'A',
  group_key TEXT NOT NULL DEFAULT 'general',
  roll_norm TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'promoted', 'repeated', 'transferred', 'graduated')),
  promoted_from_id TEXT,
  meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (student_id, session_year)
);

CREATE INDEX IF NOT EXISTS idx_student_enrollments_session_grade
  ON public.student_enrollments (session_year, grade_key, section_norm, group_key);

CREATE INDEX IF NOT EXISTS idx_student_enrollments_student_id
  ON public.student_enrollments (student_id);

ALTER TABLE public.student_enrollments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS student_enrollments_service_role_all ON public.student_enrollments;
CREATE POLICY student_enrollments_service_role_all
  ON public.student_enrollments
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- 3. Atomic Fee Receipt Number Generator (Prevents Duplicate Receipts Across PCs)
CREATE SEQUENCE IF NOT EXISTS public.fee_receipt_seq START 1001 INCREMENT 1;

CREATE OR REPLACE FUNCTION public.next_fee_receipt_no(
  p_prefix TEXT DEFAULT 'RCP'
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_seq BIGINT;
  v_year TEXT;
  v_clean_prefix TEXT;
BEGIN
  v_seq := nextval('public.fee_receipt_seq');
  v_year := to_char(now(), 'YYYY');
  v_clean_prefix := upper(regexp_replace(coalesce(p_prefix, 'RCP'), '[^A-Za-z0-9]', '', 'g'));
  IF v_clean_prefix = '' THEN
    v_clean_prefix := 'RCP';
  END IF;
  RETURN v_clean_prefix || '-' || v_year || '-' || lpad(v_seq::TEXT, 5, '0');
END;
$$;

REVOKE ALL ON FUNCTION public.next_fee_receipt_no(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.next_fee_receipt_no(TEXT) TO service_role;

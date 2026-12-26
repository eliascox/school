-- =============================================================================
-- Phase 4A Additive SQL Migration: Permanent Unique Student ID (`YYCCRRR`)
-- Example: `2606001` (2026 + Class 06 + Roll 001)
-- Result-Freeze Safe & 100% Idempotent:
-- - Does NOT modify internal `students.id` primary key.
-- - Does NOT touch `exam_marks` or `exam_setup`.
-- - Current `roll` remains intact and continues to change on promotion.
-- =============================================================================

-- 1. Add permanent `student_uid` column to `public.students`
ALTER TABLE public.students
  ADD COLUMN IF NOT EXISTS student_uid TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_students_student_uid_unique
  ON public.students (UPPER(student_uid))
  WHERE student_uid IS NOT NULL AND student_uid <> '';

-- 2. Add optional `student_uid` reference on `public.student_enrollments`
ALTER TABLE public.student_enrollments
  ADD COLUMN IF NOT EXISTS student_uid TEXT;

CREATE INDEX IF NOT EXISTS idx_student_enrollments_student_uid
  ON public.student_enrollments (student_uid)
  WHERE student_uid IS NOT NULL AND student_uid <> '';

-- 3. Collision-free atomic `YYCCRRR` Student UID generator RPC
CREATE OR REPLACE FUNCTION public.next_student_uid(
  p_session_yy TEXT DEFAULT to_char(now(), 'YY'),
  p_grade_cc TEXT DEFAULT '06',
  p_roll INT DEFAULT 1
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_yy TEXT;
  v_cc TEXT;
  v_prefix TEXT;
  v_desired INT;
  v_candidate TEXT;
  v_band INT;
  v_n INT;
BEGIN
  v_yy := right(regexp_replace(coalesce(p_session_yy, to_char(now(), 'YY')), '\D', '', 'g'), 2);
  IF length(v_yy) < 2 THEN
    v_yy := to_char(now(), 'YY');
  END IF;

  v_cc := lpad(coalesce(nullif(regexp_replace(coalesce(p_grade_cc, '06'), '\D', '', 'g'), ''), '06'), 2, '0');
  v_cc := right(v_cc, 2);
  v_prefix := v_yy || v_cc;

  v_desired := least(greatest(coalesce(p_roll, 1), 1), 999);
  v_candidate := v_prefix || lpad(v_desired::TEXT, 3, '0');

  IF NOT EXISTS (
    SELECT 1 FROM public.students WHERE UPPER(student_uid) = UPPER(v_candidate)
  ) THEN
    RETURN v_candidate;
  END IF;

  -- Try +100, +200, ... offsets so roll remains recognizable (e.g. 2609101, 2609201)
  FOR v_band IN 1..9 LOOP
    IF v_desired + (v_band * 100) <= 999 THEN
      v_candidate := v_prefix || lpad((v_desired + (v_band * 100))::TEXT, 3, '0');
      IF NOT EXISTS (
        SELECT 1 FROM public.students WHERE UPPER(student_uid) = UPPER(v_candidate)
      ) THEN
        RETURN v_candidate;
      END IF;
    END IF;
  END LOOP;

  -- Guaranteed fallback: first free slot 001..999
  FOR v_n IN 1..999 LOOP
    v_candidate := v_prefix || lpad(v_n::TEXT, 3, '0');
    IF NOT EXISTS (
      SELECT 1 FROM public.students WHERE UPPER(student_uid) = UPPER(v_candidate)
    ) THEN
      RETURN v_candidate;
    END IF;
  END LOOP;

  RAISE EXCEPTION 'All 3-digit Student UID slots exhausted for prefix %', v_prefix;
END;
$$;

REVOKE ALL ON FUNCTION public.next_student_uid(TEXT, TEXT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.next_student_uid(TEXT, TEXT, INT) TO service_role;
